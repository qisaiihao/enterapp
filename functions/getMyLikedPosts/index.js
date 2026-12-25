const { createPostsDatabase, withPostResponse, resolveOwner } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;
const MAX_BATCH = 100;
const fields = {
  _id: true, _openid: true, title: true, content: true, createTime: true, votes: true, commentCount: true,
  imageUrl: true, imageUrls: true, originalImageUrl: true, originalImageUrls: true,
  authorName: true, authorAvatar: true, authorNameSnapshot: true, authorAvatarSnapshot: true,
  anonymousAuthorName: true
};

function decodeCursor(cursor) {
  if (!cursor || typeof cursor.id !== 'string' || !cursor.id || cursor.id.length > 128 ||
      !Number.isFinite(cursor.createTime)) return null;
  const time = new Date(cursor.createTime);
  if (!Number.isFinite(time.getTime())) return null;
  return { id: cursor.id, time: cursor.numeric === true ? cursor.createTime : time };
}

function encodeCursor(vote) {
  const numeric = typeof vote.createTime === 'number';
  const createTime = numeric ? vote.createTime : new Date(vote.createTime).getTime();
  if (!Number.isFinite(createTime) || !vote._id) throw Error('INVALID_VOTE_POSITION');
  return { createTime, id: vote._id, ...(numeric ? { numeric: true } : {}) };
}

async function readVotes(scope, boundary, limit) {
  const filter = boundary ? _.and([scope, _.or([
    { createTime: _.lt(boundary.time) },
    { createTime: boundary.time, _id: _.lt(boundary.id) }
  ])]) : scope;
  const result = await db.collection('votes_log').where(filter)
    .orderBy('createTime', 'desc').orderBy('_id', 'desc')
    .field({ _id: true, postId: true, createTime: true }).limit(limit).get();
  return result.data;
}

// 只核对本批候选是否在上页及之前出现过，不要求客户端携带整段已读历史。
async function alreadyReturned(scope, cursor, ids) {
  if (!cursor || !ids.length) return new Set();
  const result = await db.collection('votes_log').aggregate().match(_.and([
    { ...scope, postId: _.in(ids) },
    _.or([{ createTime: _.gt(cursor.time) }, { createTime: cursor.time, _id: _.gte(cursor.id) }])
  ])).group({ _id: '$postId', count: _.aggregate.sum(1) }).limit(ids.length).end();
  return new Set(result.list.map(row => row._id));
}

async function readVisible(openid, ids, idsOnly) {
  if (!ids.length) return new Map();
  const result = await db.collection('posts').where({
    _id: _.in(ids), isHidden: _.nin([true, 'true']), isDeleted: _.nin([true, 'true']),
    $or: [{ auditStatus: _.exists(false) }, { auditStatus: _.in([null, '', 'approved']) }]
  }).field(idsOnly ? { _id: true, _openid: true } : fields).limit(ids.length).get();
  const authors = [...new Set(result.data.map(resolveOwner).filter(Boolean))];
  const blocked = new Set();
  if (authors.length) {
    const rows = await db.collection('blocks').where({ blockerId: openid, blockedId: _.in(authors) })
      .field({ blockedId: true }).limit(MAX_BATCH).get();
    rows.data.forEach(row => blocked.add(row.blockedId));
  }
  return new Map(result.data.filter(post => !blocked.has(resolveOwner(post))).map(post => [post._id, post]));
}

async function readPage(openid, cursor, skip, limit) {
  const scope = { _openid: openid, type: 'post' };
  const seen = new Set();
  const posts = [];
  let after = cursor;
  let last;
  let size = Math.min(MAX_BATCH, Math.max(10, skip + limit + 1));
  for (;;) {
    const votes = await readVotes(scope, after, size);
    if (!votes.length) break;
    const fresh = votes.filter(row => {
      if (!row.postId || seen.has(row.postId)) return false;
      seen.add(row.postId);
      return true;
    });
    const ids = fresh.map(row => row.postId);
    const [visible, earlier] = await Promise.all([
      readVisible(openid, ids, skip >= ids.length), alreadyReturned(scope, cursor, ids)
    ]);
    for (const vote of fresh) {
      const post = visible.get(vote.postId);
      if (!post || earlier.has(vote.postId)) continue;
      // 老客户端的偏移量按可展示的帖子计算。带游标的请求从上一页末尾直接续读。
      if (skip > 0) { skip--; continue; }
      if (posts.length === limit) return { posts, hasMore: true, nextCursor: encodeCursor(last) };
      post.authorName = post.authorName || '匿名用户';
      post.commentCount = post.commentCount || 0;
      post.isVoted = true;
      posts.push(post);
      last = vote;
    }
    if (votes.length < size) break;
    const next = encodeCursor(votes[votes.length - 1]);
    if (after && after.id === next.id) throw Error('VOTE_CURSOR_STALLED');
    after = decodeCursor(next);
    size = Math.min(MAX_BATCH, size * 2);
  }
  return { posts, hasMore: false, nextCursor: null };
}

async function resolveImages(posts) {
  const keys = ['imageUrl', 'imageUrls', 'originalImageUrl', 'originalImageUrls', 'authorAvatar', 'authorAvatarSnapshot', 'poemBgImage'];
  const files = new Set();
  for (const post of posts) for (const key of keys) {
    const values = Array.isArray(post[key]) ? post[key] : [post[key]];
    for (const value of values) if (typeof value === 'string' && value.startsWith('cloud://')) files.add(value);
  }
  const ids = [...files];
  if (!ids.length) return;
  const urls = new Map();
  const batches = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  await Promise.all(batches.map(async fileList => {
    try {
      const result = await cloud.getTempFileURL({ fileList });
      for (const file of result.fileList) {
        if (file.status === 0 && file.tempFileURL) urls.set(file.fileID, file.tempFileURL);
      }
    } catch (error) {
      // 换链失败时原样保留文件 ID，仍展示帖子文字。
      console.warn('[getMyLikedPosts] 图片暂不可用', error.errCode || error.code);
    }
  }));
  const replace = value => urls.get(value) || value;
  for (const post of posts) for (const key of keys) {
    post[key] = Array.isArray(post[key]) ? post[key].map(replace) : replace(post[key]);
  }
}

exports.main = withPostResponse(async (event = {}) => {
  const openid = cloud.getWXContext().OPENID || event.openid;
  if (!openid) return { success: false, message: '无法获取用户 openid，请重新登录', code: 'NO_OPENID' };
  const cursor = decodeCursor(event.cursor);
  if (event.cursor != null && !cursor) return { success: false, code: 'INVALID_CURSOR', message: '请刷新点赞列表' };
  const limit = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(event.limit) || 5)));
  const skip = cursor ? 0 : Math.max(0, Math.floor(Number(event.skip) || 0));
  try {
    const page = await readPage(openid, cursor, skip, limit);
    await resolveImages(page.posts);
    return { success: true, ...page };
  } catch (error) {
    console.error('[getMyLikedPosts] 读取失败', error.errCode || error.code || error.name);
    return { success: false, message: '加载点赞列表失败，请重试' };
  }
});
