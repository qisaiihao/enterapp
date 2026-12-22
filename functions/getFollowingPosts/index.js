const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const watchRead = require('./_lib/posts/slow-read');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;

const readBlockedUsers = require('./_lib/get-blocked-user-ids');

async function readPageVotes(openid, posts) {
  if (!posts.length) return new Set();
  try {
    const result = await db.collection('votes_log')
      .where({ _openid: openid, postId: _.in(posts.map(post => post._id)), type: 'post' })
      .field({ postId: true })
      .get();
    return new Set(result.data.map(vote => vote.postId));
  } catch (error) {
    console.error('获取点赞状态失败:', error);
    return new Set();
  }
}

const FOLLOW_BATCH = 100;
let firstCall = true;

async function readFollowing(openid, author, timing) {
  const ids = new Set();
  const match = { followerId: openid };
  if (author) match.followedId = author;
  for (let offset = 0; ; offset += FOLLOW_BATCH) {
    const query = db.collection('follows').where(match);
    const page = author ? query.limit(1) : query.orderBy('createTime', 'desc')
      .orderBy('_id', 'desc').skip(offset).limit(FOLLOW_BATCH);
    const { data } = await page.field({ followedId: true }).get();
    timing.followReads++;
    for (const row of data) if (row.followedId) ids.add(row.followedId);
    if (author || data.length < FOLLOW_BATCH) break;
  }
  return Array.from(ids);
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
  const limit = Math.max(1, Math.floor(Number(event.limit) || 10));
  const includeTotal = event.includeTotal !== false;
  const start = Date.now();
  const timing = { first: firstCall, version: String(event.clientVersion || '').slice(0, 32),
    mode: isPoem ? 'poems' : 'all', author: !!filterByUserId, page: skip ? 'more' : 'first',
    includeTotal, followReads: 0, ok: false };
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
    const ids = follows.filter(id => !blocked.has(id));
    timing.authors = ids.length;
    if (!ids.length) {
      timing.ok = true;
      return { success: true, posts: [], hasMore: false, ...(includeTotal ? { total: 0 } : {}) };
    }

    // 将作者条件按组放在同一个查询中，所有作者共用排序和分页。
    const groups = [];
    for (let i = 0; i < ids.length; i += FOLLOW_BATCH) {
      groups.push({ _openid: _.in(ids.slice(i, i + FOLLOW_BATCH)) });
    }
    const conditions = {
      ...(groups.length === 1 ? groups[0] : { $or: groups }),
      isAnonymous: _.nin([true, 'true']), auditStatus: 'approved',
      isHidden: _.neq(true), isDeleted: _.neq(true), isActivityPost: _.neq(true)
    };
    if (blockedUserIds.length) conditions.realAuthorOpenid = _.nin(blockedUserIds);
    if (isPoem !== undefined) conditions.isPoem = isPoem;
    if (isOriginal !== undefined) conditions.isOriginal = isOriginal === true ? true : _.neq(true);

    const query = () => db.collection('posts').where(conditions);
    const [page, count] = await Promise.all([
      timed('posts.page', query().orderBy('createTime', 'desc').orderBy('_id', 'desc')
        .skip(skip).limit(includeTotal ? limit : limit + 1).get()),
      includeTotal ? timed('posts.count', query().count()) : null
    ]);
    const hasMore = includeTotal ? skip + page.data.length < count.total : page.data.length > limit;
    const filteredPosts = page.data.slice(0, limit);
    const authorIds = [...new Set(filteredPosts.map(post => post._openid))];
    const [authorsRes, votedIds] = await Promise.all([
      authorIds.length ? timed('users.authors', db.collection('users')
        .where({ _openid: _.in(authorIds) })
        .field({ _openid: true, nickName: true, avatarUrl: true, signatureUrl: true })
        .get()) : { data: [] },
      timed('votes.page', readPageVotes(openid, filteredPosts))
    ]);
    const authorMap = new Map(authorsRes.data.map(author => [author._openid, author]));
    const posts = filteredPosts.map(post => {
      const author = authorMap.get(post._openid) || {};
      return {
        ...post,
        authorName: author.nickName || '微信用户',
        authorAvatar: author.avatarUrl || '',
        authorSignature: post.isAnonymous ? '' : (author.signatureUrl || ''),
        isAnonymous: post.isAnonymous || false,
        isVoted: votedIds.has(post._id)
      };
    });

    if (event.rawImages !== true) await timed('media.urls', enrichCloudUrls(posts));
    timing.ok = true;
    timing.posts = posts.length;
    return { success: true, posts, hasMore, ...(includeTotal ? { total: count.total } : {}) };
  } catch (error) {
    timing.error = error.code || error.name;
    return { success: false, message: '获取帖子失败', error: error.message };
  } finally {
    console.log('[getFollowingPosts]', JSON.stringify({ ...timing, ms: Date.now() - start }));
  }
};

// 处理头像URL和签名URL
async function enrichCloudUrls(list) {
  // 收集所有需要转换的 cloud:// URLs
  const fileIDs = new Set();
  
  list.forEach(post => {
    if (post.authorAvatar && post.authorAvatar.startsWith('cloud://')) {
      fileIDs.add(post.authorAvatar);
    }
    if (post.authorSignature && post.authorSignature.startsWith('cloud://')) {
      fileIDs.add(post.authorSignature);
    }
  });

  if (fileIDs.size === 0) {
    return;
  }

  try {
    const tempUrls = await cloud.getTempFileURL({ fileList: Array.from(fileIDs) });
    const urlMap = new Map();

    tempUrls.fileList.forEach(file => {
      if (file.status === 0) {
        urlMap.set(file.fileID, file.tempFileURL);
      }
    });

    list.forEach(post => {
      if (post.authorAvatar && urlMap.has(post.authorAvatar)) {
        post.authorAvatar = urlMap.get(post.authorAvatar);
      }
      if (post.authorSignature && urlMap.has(post.authorSignature)) {
        post.authorSignature = urlMap.get(post.authorSignature);
      }
    });
  } catch (error) {
    console.error('处理云文件URL失败:', error);
  }
}

exports.main = withPostResponse(exports.main);
