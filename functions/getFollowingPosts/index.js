const initStarted = Date.now();
const resolveFeedMedia = require('./_lib/posts/feed-media');
const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const { signatureFields } = require('./_lib/posts/signatures');
const watchRead = require('./_lib/posts/slow-read');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;

const readBlockedUsers = require('./_lib/get-blocked-user-ids');

const FOLLOW_BATCH = 100;
const initMs = Date.now() - initStarted;
let firstCall = true;

async function readFollowing(openid, filterByUserId, timing) {
  if (filterByUserId) {
    if (typeof filterByUserId !== 'string') return [];
    const { data } = await db.collection('follows')
      .where({ followerId: openid, followedId: filterByUserId })
      .field({ followedId: true }).limit(1).get();
    timing.followReads++;
    return data.length ? [filterByUserId] : [];
  }
  const ids = new Set();
  let after;
  for (;;) {
    const where = { followerId: openid };
    if (after) where._id = _.gt(after);
    const { data } = await db.collection('follows').where(where)
      .orderBy('_id', 'asc').field({ _id: true, followedId: true }).limit(FOLLOW_BATCH).get();
    timing.followReads++;
    for (const row of data) if (typeof row.followedId === 'string' && row.followedId) ids.add(row.followedId);
    if (data.length < FOLLOW_BATCH) break;
    after = data[data.length - 1]._id;
  }
  return Array.from(ids);
}

// Some legacy posts have no createTime. They follow all dated posts, with
// the same descending ID order as the database. Old clients still send skip.
function cursorWhere(cursor) {
  if (!cursor || typeof cursor.id !== 'string' || !cursor.id) return null;
  const olderId = _.lt(cursor.id);
  if (cursor.createTime === null) return { $or: [
    { createTime: _.exists(false), _id: olderId }, { createTime: null, _id: olderId }
  ] };
  const time = new Date(cursor.createTime);
  if (!Number.isFinite(time.getTime())) return null;
  return { $or: [
    { createTime: _.lt(time) }, { createTime: time, _id: olderId },
    { createTime: _.exists(false) }, { createTime: null }
  ] };
}

function batches(ids) {
  const parts = [];
  for (let i = 0; i < ids.length; i += FOLLOW_BATCH) parts.push(ids.slice(i, i + FOLLOW_BATCH));
  return parts;
}

// All author batches share one database ordering. A page bigger than a single
// SDK read continues from its last key rather than reapplying the global skip.
async function readWindow(conditions, cursor, skip, size) {
  const posts = [];
  while (posts.length < size) {
    const take = Math.min(FOLLOW_BATCH, size - posts.length);
    const where = cursor ? { $and: [conditions, cursor] } : conditions;
    const { data } = await db.collection('posts').where(where)
      .orderBy('createTime', 'desc').orderBy('_id', 'desc')
      .skip(cursor ? 0 : skip).limit(take).get();
    posts.push(...data);
    if (data.length < take || posts.length === size) break;
    const last = posts[posts.length - 1];
    cursor = cursorWhere({ id: last._id, createTime: last.createTime == null ? null : last.createTime });
    if (!cursor) throw new Error('INVALID_POST_CURSOR');
  }
  return posts;
}

async function readPageVotes(openid, posts) {
  try {
    const ids = new Set();
    for (const page of batches(posts.map(post => post._id))) {
      const result = await db.collection('votes_log')
        .where({ _openid: openid, postId: _.in(page), type: 'post' })
        .field({ postId: true }).limit(FOLLOW_BATCH).get();
      for (const row of result.data) ids.add(row.postId);
    }
    return ids;
  } catch (error) {
    console.error('Failed to read page votes:', error);
    return new Set();
  }
}

async function readAuthors(ids) {
  const profiles = new Map();
  for (const page of batches(ids)) {
    const result = await db.collection('users').where({ _openid: _.in(page) })
      .field({ _openid: true, nickName: true, avatarUrl: true, signatureUrl: true, signatureLayout: true })
      .limit(FOLLOW_BATCH).get();
    for (const row of result.data) profiles.set(row._openid, row);
  }
  return profiles;
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  // 与 getPostList/vote 保持一致：优先使用前端注入的 event.openid，
  // 在某些运行环境（如 App/H5 通过 uniCloud）下，wxContext.OPENID 可能不可用或为空，
  // 这会导致后续点赞状态查询用错 openid，从而初始显示“未点赞”。
  const openid = event.openid || wxContext.OPENID;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  const { isPoem, isOriginal, filterByUserId } = event;
  const skip = Math.max(0, Math.floor(Number(event.skip) || 0));
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(event.limit) || 10)));
  const cursor = cursorWhere(event.cursor);
  const includeTotal = event.includeTotal !== false;
  const start = Date.now();
  const timing = { first: firstCall, initMs: firstCall ? initMs : undefined, version: String(event.clientVersion || '').slice(0, 32),
    mode: isPoem ? 'poems' : 'all', author: !!filterByUserId, page: skip || cursor ? 'more' : 'first',
    includeTotal, rawImages: event.rawImages === true, followReads: 0, ok: false };
  firstCall = false;
  async function timed(operation, request) {
    const begin = Date.now();
    try {
      return await watchRead(operation, request);
    } finally {
      timing[operation] = Date.now() - begin;
    }
  }

  try {
    const [blockedUserIds, follows] = await Promise.all([
      timed('blocks.list', readBlockedUsers(openid, db)),
      timed('follows.list', readFollowing(openid, filterByUserId, timing))
    ]);
    const blocked = new Set(blockedUserIds);
    const ids = follows.filter(id => id !== '123456' && !blocked.has(id));
    timing.authors = ids.length;
    if (!ids.length) {
      timing.ok = true;
      return { success: true, posts: [], hasMore: false, ...(includeTotal ? { total: 0 } : {}) };
    }

    // 将作者条件按组放在同一个查询中，所有作者共用排序和分页。
    const groups = batches(ids).map(group => ({ _openid: _.in(group) }));
    const conditions = {
      ...(groups.length === 1 ? groups[0] : { $or: groups }),
      isAnonymous: _.nin([true, 'true']), auditStatus: 'approved',
      recommendationDisabled: _.neq(true),
      isHidden: _.neq(true), isDeleted: _.neq(true), isActivityPost: _.neq(true)
    };
    if (blockedUserIds.length) {
      conditions.$and = batches(blockedUserIds).map(group => ({ realAuthorOpenid: _.nin(group) }));
    }
    if (isPoem !== undefined) conditions.isPoem = isPoem;
    if (isOriginal !== undefined) conditions.isOriginal = isOriginal === true ? true : _.neq(true);

    const lookAhead = !includeTotal || !!cursor;
    const [page, count] = await Promise.all([
      timed('posts.page', readWindow(conditions, cursor, skip, limit + (lookAhead ? 1 : 0))),
      includeTotal ? timed('posts.count', db.collection('posts').where(conditions).count()) : null
    ]);
    const hasMore = lookAhead ? page.length > limit : skip + page.length < count.total;
    const filteredPosts = page.slice(0, limit).filter(post => !post.isAnonymous && !blocked.has(post.realAuthorOpenid));
    const authorIds = [...new Set(filteredPosts.map(post => post._openid))];
    const [authorMap, votedIds] = await Promise.all([
      timed('users.authors', readAuthors(authorIds)),
      timed('votes.page', readPageVotes(openid, filteredPosts))
    ]);
    const posts = filteredPosts.map(post => {
      const author = authorMap.get(post._openid) || {};
      return {
        ...post,
        authorName: author.nickName || '微信用户',
        authorAvatar: author.avatarUrl || '',
        ...signatureFields(post, author),
        isAnonymous: post.isAnonymous || false,
        isVoted: votedIds.has(post._id)
      };
    });

    if (event.rawImages !== true) {
      // 3 秒执行上限内，给序列化和返回正文留出时间。
      const remainingMs = 2400 - (Date.now() - start);
      await timed('media.urls', resolveFeedMedia(cloud, posts, timing, remainingMs, false));
    }
    timing.ok = true;
    timing.posts = posts.length;
    const last = posts[posts.length - 1];
    const nextCursor = hasMore && last
      ? { id: last._id, createTime: last.createTime == null ? null : last.createTime } : null;
    return { success: true, posts, hasMore, nextCursor, ...(includeTotal ? { total: count.total } : {}) };
  } catch (error) {
    timing.error = error.code || error.name;
    return { success: false, message: '获取帖子失败', error: error.message };
  } finally {
    console.log('[getFollowingPosts]', JSON.stringify({ ...timing, ms: Date.now() - start }));
  }
};

exports.main = withPostResponse(exports.main);
