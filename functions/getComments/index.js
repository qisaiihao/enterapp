const { createPostsDatabase, withPostResponse, resolveOwner, canViewPost } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database());
const _ = db.command;
const MAX_PREVIEW_POSTS = 3;
const MAX_PREVIEW_COMMENTS = 3;
const THREAD_LIMIT = 100; // 旧客户端及周刊保持原来的首批范围
const MAX_PAGE_SIZE = 50;
const DEFAULT_AVATAR = '/static/images/avatar.png';

const postFields = {
  _id: true, _openid: true, realAuthorOpenid: true, isAnonymous: true, commentCount: true,
  visibility: true, visibilitySocietyId: true, hideAt: true, isHidden: true, isDeleted: true, auditStatus: true
};

// 先过滤公开范围再关联。每个帖子的排序和条数限制都在自己的子查询内。
async function loadPublicThreads(ids, preview, weekly) {
  const scope = {
    _id: _.in(ids), isHidden: _.neq(true), isDeleted: _.neq(true),
    $or: [{ visibility: _.exists(false) }, { visibility: 'public' }]
  };
  const match = { $expr: { $eq: ['$postId', '$$threadId'] } };
  if (preview) {
    scope.$and = [{ $or: [
      { auditStatus: _.exists(false) }, { auditStatus: null }, { auditStatus: '' }, { auditStatus: 'approved' }
    ] }];
    if (!weekly) match.$or = [{ parentId: { $exists: false } }, { parentId: null }, { parentId: '' }];
  }
  const pipeline = [
    { $match: match },
    { $sort: { createTime: 1 } },
    { $limit: preview && !weekly ? MAX_PREVIEW_COMMENTS : THREAD_LIMIT }
  ];
  if (preview) pipeline.push({ $project: {
    _id: 1, _openid: 1, postId: 1, content: 1, createTime: 1, likes: 1, parentId: 1,
    isAnonymous: 1, authorDeleted: 1, imageUrls: 1, originalImageUrls: 1, hasImages: 1
  } });
  const { list } = await db.collection('posts').aggregate()
    .match(scope)
    .lookup({
      from: 'comments',
      let: { threadId: preview && !weekly ? { $cond: [{ $eq: ['$commentCount', 0] }, '', '$_id'] } : '$_id' },
      pipeline,
      as: 'comments'
    })
    .project({ ...postFields, comments: true })
    .end();
  const byId = new Map(list.map(post => [post._id, post]));
  return ids.map(id => byId.get(id)).filter(Boolean);
}

// 游标指向最后一条已返回的原始记录，删除该记录后仍可继续翻页。
function pageFilter(postId, cursor) {
  if (cursor == null) return { postId };
  if (cursor.postId !== postId || typeof cursor.id !== 'string' || !cursor.id.trim() || cursor.id.length > 128) return null;
  let time = cursor.createTime;
  if (typeof time === 'string') {
    const date = new Date(time);
    if (!Number.isFinite(+date) || date.toISOString() !== time) return null;
    time = date;
  } else if (!Number.isFinite(time)) return null;
  return _.or([
    { postId, createTime: _.gt(time) },
    { postId, createTime: time, _id: _.gt(cursor.id) }
  ]);
}

async function loadThread(postId, openid, page) {
  const result = await db.collection('posts').where({ _id: postId }).field(postFields).get();
  const post = result.data[0];
  if (!post || post.isDeleted) return { success: false, code: 'POST_NOT_FOUND', message: '帖子不存在' };
  if (!await canViewPost(db, post, openid, resolveOwner(post))) {
    return { success: false, code: 'POST_HIDDEN', message: '该内容已隐藏' };
  }
  let query = db.collection('comments').where(page ? page.filter : { postId }).orderBy('createTime', 'asc');
  if (page) query = query.orderBy('_id', 'asc').limit(page.size + 1);
  const { data } = await query.get();
  if (page && data.length > page.size) {
    data.pop();
    const last = data[data.length - 1];
    page.nextCursor = { postId, id: last._id, createTime: typeof last.createTime === 'number'
      ? last.createTime : new Date(last.createTime).toISOString() };
  }
  return { success: true, post: { ...post, comments: data } };
}

function maskComments(post) {
  for (const comment of post.comments) {
    if (post.isAnonymous || comment.isAnonymous || comment._openid === '123456') {
      comment.isAnonymous = true;
      comment.anonymousAuthorName = '匿名用户';
      comment.replyToAuthorName = '匿名用户';
    }
  }
}

async function resolveMedia(comments) {
  const ids = new Set();
  const collect = id => {
    if (typeof id === 'string' && id.startsWith('cloud://')) ids.add(id);
  };
  for (const comment of comments) {
    collect(comment.authorAvatar);
    if (Array.isArray(comment.imageUrls)) comment.imageUrls.forEach(collect);
    if (Array.isArray(comment.originalImageUrls)) comment.originalImageUrls.forEach(collect);
  }
  if (!ids.size) return;
  const urls = new Map();
  const files = [...ids];
  const batches = [];
  for (let i = 0; i < files.length; i += 50) batches.push(files.slice(i, i + 50));
  await Promise.all(batches.map(async fileList => {
    try {
      const result = await cloud.getTempFileURL({ fileList });
      for (const item of result.fileList) {
        if (item.status === 0 && item.tempFileURL) urls.set(item.fileID, item.tempFileURL);
      }
    } catch (error) {
      // 保留原文件 ID，图片服务暂时失败时仍返回评论文字。
      console.warn('getComments media unavailable', error.errCode || error.code);
    }
  }));
  const resolve = id => urls.get(id) || id;
  for (const comment of comments) {
    comment.authorAvatar = resolve(comment.authorAvatar);
    if (Array.isArray(comment.imageUrls)) comment.imageUrls = comment.imageUrls.map(resolve);
    if (Array.isArray(comment.originalImageUrls)) comment.originalImageUrls = comment.originalImageUrls.map(resolve);
  }
}

async function attachAuthors(comments) {
  const ids = new Set();
  for (const comment of comments) {
    if (!comment.isAnonymous && !comment.authorDeleted && comment._openid) ids.add(comment._openid);
  }
  const users = ids.size ? await db.collection('users').where({ _openid: _.in([...ids]) })
    .field({ _openid: true, nickName: true, avatarUrl: true }).get() : { data: [] };
  const byId = new Map(users.data.map(user => [user._openid, user]));
  for (const comment of comments) {
    if (comment.isAnonymous || comment.authorDeleted) {
      comment.authorName = comment.isAnonymous ? '匿名用户' : '已注销用户';
      comment.authorAvatar = DEFAULT_AVATAR;
    } else {
      const user = byId.get(comment._openid);
      comment.authorName = user && user.nickName || '匿名用户';
      comment.authorAvatar = user && user.avatarUrl || '';
    }
  }
  await resolveMedia(comments);
}

async function attachViewerState(comments, openid) {
  const result = await db.collection('votes_log').where({
    _openid: openid, commentId: _.in(comments.map(comment => comment._id)), type: 'comment'
  }).field({ commentId: true }).get();
  const liked = new Set(result.data.map(row => row.commentId));
  for (const comment of comments) {
    comment.liked = liked.has(comment._id);
    comment.likes = comment.likes || 0;
    // 在 withPostResponse 隐去匿名身份之前计算本人权限。
    comment.canDelete = comment._openid === openid;
  }
}

function threads(comments) {
  const replies = new Map();
  for (const comment of comments) {
    if (!comment.parentId) continue;
    if (!replies.has(comment.parentId)) replies.set(comment.parentId, []);
    replies.get(comment.parentId).push(comment);
  }
  return comments.filter(comment => !comment.parentId)
    .map(comment => ({ ...comment, replies: replies.get(comment._id) || [] }));
}

function totalComments(post, comments) {
  // 单次查询可能受服务端条数上限影响，不能用已读条数覆盖更大的总数。
  return Math.max(Number(post.commentCount) || 0, comments.length);
}

exports.main = withPostResponse(async (event = {}) => {
  const openid = cloud.getWXContext().OPENID || event.openid;
  if (typeof openid !== 'string' || !openid.trim()) {
    return { success: false, code: 'NO_OPENID', message: '无法获取用户 openid，请重新登录' };
  }

  const preview = event.previewPostIds !== undefined;
  const weekly = preview && event.previewMode === 'weekly';
  const requested = preview ? event.previewPostIds : [event.postId];
  if (!Array.isArray(requested) || !requested.length || requested.length > MAX_PREVIEW_POSTS ||
      requested.some(id => typeof id !== 'string' || !id.trim() || id.length > 128)) {
    return { success: false, message: preview ? '无效的预览帖子列表' : 'Post ID is required.' };
  }

  try {
    const ids = [...new Set(requested)];
    let page;
    if (!preview && (event.pageSize !== undefined || event.cursor !== undefined)) {
      const filter = pageFilter(ids[0], event.cursor);
      if (!filter || !Number.isInteger(event.pageSize) || event.pageSize < 1 || event.pageSize > MAX_PAGE_SIZE) {
        return { success: false, code: 'INVALID_PAGE', message: '无效的评论分页参数' };
      }
      page = { filter, size: event.pageSize, nextCursor: null };
    }
    const visible = page ? [] : await loadPublicThreads(ids, preview, weekly);
    if (!preview && !visible.length) {
      const result = await loadThread(ids[0], openid, page);
      if (!result.success) return result;
      visible.push(result.post);
    }
    if (weekly) {
      // 周刊沿用详情首批的范围，先保留总数，再只为可展示的三条评论补作者和图片。
      for (const post of visible) {
        post.commentCount = post.comments.length ? totalComments(post, post.comments) : 0;
        post.comments = post.comments
          .filter(item => !item.parentId && (String(item.content || '').trim() || (item.imageUrls && item.imageUrls.length)))
          .slice(-MAX_PREVIEW_COMMENTS).reverse();
      }
    }
    visible.forEach(maskComments);
    const comments = [].concat(...visible.map(post => post.comments));
    if (comments.length) {
      // 同批帖子共享一次作者、一次点赞查询，两者并行。
      await Promise.all([attachAuthors(comments), attachViewerState(comments, openid)]);
    }
    if (!preview) {
      if (page) {
        const roots = threads(comments);
        const idsOnPage = new Set(roots.map(row => row._id));
        return {
          success: true, comments: roots, postIsAnonymous: !!visible[0].isAnonymous,
          detachedReplies: comments.filter(row => row.parentId && !idsOnPage.has(row.parentId)),
          commentCount: totalComments(visible[0], comments),
          hasMore: Boolean(page.nextCursor), nextCursor: page.nextCursor
        };
      }
      return {
        success: true, comments: threads(comments),
        commentCount: comments.length ? totalComments(visible[0], comments) : 0
      };
    }
    const previews = visible.map(post => ({
      postId: post._id,
      isAnonymous: post.isAnonymous,
      comments: threads(post.comments),
      commentCount: totalComments(post, post.comments)
    }));
    return weekly ? { success: true, previewMode: 'weekly', previews } : { success: true, previews };
  } catch (error) {
    console.error('getComments error', error);
    return { success: false, message: 'Failed to get comments.', error: error.toString() };
  }
});
