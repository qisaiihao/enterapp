'use strict';

const watchRead = require('../_lib/posts/slow-read');
const NORMAL_POST_BOOST_MS = 24 * 60 * 60 * 1000;

async function rankedHomePosts(query, { skip = 0, limit }) {
  const result = await watchRead('posts.rank', query.addFields({
    homeSortTime: {
      $add: [
        { $ifNull: ['$createTime', new Date(0)] },
        { $cond: [
          { $and: [
            { $ne: [{ $ifNull: ['$isPoem', false] }, true] },
            { $ne: [{ $ifNull: ['$isDiscussion', false] }, true] }
          ] },
          NORMAL_POST_BOOST_MS,
          0
        ] }
      ]
    }
  }).sort({ homeSortTime: -1, createTime: -1, _id: -1 }).skip(skip).limit(limit).end());
  return (result.list || []).map(({ homeSortTime, ...post }) => post);
}

function validPostIds(ids) {
  return Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128) : [];
}

async function sampleHomePosts(query, { limit }) {
  const result = await watchRead('posts.sample', query.sample({ size: limit }).end());
  return result.list || [];
}

function homePostCandidates(db, baseFilter, { limit, excludePostIds, previousPostIds }) {
  const size = Math.min(50, Math.max(1, Math.floor(Number(limit) || 10)));
  const used = new Set(validPostIds(excludePostIds));
  const previous = validPostIds(previousPostIds).slice(0, 10);
  const query = (repeatPreviousOnly = false, extraExcludeIds = []) => {
    const ids = [...new Set(repeatPreviousOnly ? used : [...used, ...previous, ...extraExcludeIds])];
    // 仅基础条件需要按两种帖子结构展开，排除列表在同一聚合内只发送一份。
    const posts = db.collection('posts').aggregate().match(baseFilter);
    const conditions = [];
    if (repeatPreviousOnly) conditions.push({ _id: { $in: previous } });
    for (let index = 0; index < ids.length; index += 100) {
      conditions.push({ _id: { $nin: ids.slice(index, index + 100) } });
    }
    return conditions.length ? posts.match({ $and: conditions }) : posts;
  };
  const fillFromPrevious = async (posts, selectPosts) => {
    const missing = size - posts.length;
    if (missing <= 0 || !previous.length) return posts;
    posts.forEach(post => used.add(post._id));
    const repeats = await selectPosts(query(true), { limit: missing });
    return posts.concat(repeats);
  };
  return { size, used, query, fillFromPrevious };
}

async function randomHomePosts(db, baseFilter, options) {
  const { size, query, fillFromPrevious } = homePostCandidates(db, baseFilter, options);
  const posts = await sampleHomePosts(query(), { limit: size });
  return fillFromPrevious(posts, sampleHomePosts);
}

async function mixedHomePosts(db, baseFilter, options) {
  const initial = homePostCandidates(db, baseFilter, options);
  const { size } = initial;
  const groups = Math.floor(size / 10);
  const latestSize = size - groups * 4;
  const timings = options.timings;
  const start = Date.now();
  const [rankedPosts, history, blocked] = await Promise.all([
    rankedHomePosts(initial.query(), { limit: latestSize }).then(rows => {
      timings.rankMs = Date.now() - start;
      return rows;
    }),
    groups ? options.loadLikedPostIds() : null,
    options.loadBlockedUsers()
  ]);

  // 时间位和屏蔽关系并行读取。筛掉作者后，后续所有推荐、补位和回填都使用相同范围。
  const { used, query, fillFromPrevious } = blocked.length ? homePostCandidates(db, {
    $and: [baseFilter, { _openid: db.command.nin(blocked), realAuthorOpenid: db.command.nin(blocked) }]
  }, options) : initial;
  let latest = rankedPosts;
  if (blocked.length && latest.some(post => blocked.includes(post._openid) || blocked.includes(post.realAuthorOpenid))) {
    timings.reranked = true;
    latest = await rankedHomePosts(query(), { limit: latestSize });
  }
  if (latest.length < latestSize || !groups) return fillFromPrevious(latest, rankedHomePosts);
  const liked = validPostIds(history.ids);
  latest.forEach(post => used.add(post._id));

  const hot = [], samples = [];
  const selectionStart = Date.now();
  // 历史截断时先多取一批候选，与时间位一起核对点赞。只在未取足时再查一轮。
  const verify = !history.complete;
  for (let round = 0; round < (verify ? 2 : 1); round++) {
    const hotSize = hot.length === groups ? 0 : verify ? groups * 4 : groups;
    const sampleSize = verify ? groups * 8 : groups * 4;
    const [ranked, drawn] = await Promise.all([
      hotSize ? watchRead('posts.hot', query(false, liked).match({ votes: db.command.gt(0) })
        .sort({ votes: -1, createTime: -1, _id: -1 }).limit(hotSize).end())
        .then(result => result.list || [])
        .catch(() => { timings.hotFailed = true; return []; }) : [],
      sampleHomePosts(query(false, liked), { limit: sampleSize })
        .catch(() => { timings.sampleFailed = true; return []; })
    ]);
    timings.candidates = (timings.candidates || 0) + ranked.length + drawn.length;
    let voted;
    if (verify) {
      voted = await options.verifyVotes([...(round ? [] : latest), ...ranked, ...drawn]);
      if (!voted) break;
      for (const id of voted) liked.push(id);
    }
    for (const post of ranked) {
      if (hot.length === groups) break;
      if (!voted || !voted.has(post._id)) {
        hot.push(post);
        used.add(post._id);
      }
    }
    for (const post of drawn) {
      if (!used.has(post._id) && (!voted || !voted.has(post._id))) samples.push(post);
    }
    if (hot.length === groups && samples.length >= groups * 3) break;
  }
  const random = [];
  for (const post of samples) {
    if (random.length === groups * 3) break;
    if (!used.has(post._id)) {
      random.push(post);
      used.add(post._id);
    }
  }
  timings.picksMs = Date.now() - selectionStart;
  timings.recommended = hot.length + random.length;

  const missing = size - latest.length - hot.length - random.length;
  if (missing > 0) latest.push(...await rankedHomePosts(query(), { limit: missing }));

  const posts = [];
  for (let group = 0; group < groups; group++) {
    const start = group * 6;
    const sample = group * 3;
    posts.push(latest[start], latest[start + 1], random[sample], latest[start + 2], hot[group],
      latest[start + 3], random[sample + 1], latest[start + 4], random[sample + 2], latest[start + 5]);
  }
  return fillFromPrevious(posts.concat(latest.slice(groups * 6)).filter(Boolean), rankedHomePosts);
}

module.exports = { rankedHomePosts, mixedHomePosts, randomHomePosts };
