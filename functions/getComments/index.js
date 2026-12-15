const { createPostsDatabase, withPostResponse, resolveOwner, canViewPost } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database());
const _ = db.command;
const MAX_PREVIEW_POSTS = 3;
const MAX_PREVIEW_COMMENTS = 3;
const DEFAULT_AVATAR = '/static/images/avatar.png';

async function loadPosts(ids) {
  // 评论可见性与匿名判断只需要元数据，不读取正文、组诗和图片。
  const { data } = await db.collection('posts').where({ _id: _.in(ids) }).field({
    _id: true, _openid: true, realAuthorOpenid: true, isAnonymous: true, commentCount: true,
    visibility: true, visibilitySocietyId: true, hideAt: true, isHidden: true, isDeleted: true, auditStatus: true
  }).get();
  return new Map(data.map(post => [post._id, post]));
}

function isPublicPreview(post) {
  // 即使当前用户有权阅读，也不预取仅自己可见、诗社或定时隐藏的内容。
  return post && !post.isHidden && !post.isDeleted &&
    (post.visibility === undefined || post.visibility === 'public') &&
    (!post.auditStatus || post.auditStatus === 'approved');
}

async function loadComments(post, preview) {
  const postId = post._id;
  if (preview && post.commentCount === 0) return [];
  const filter = preview
    ? _.and([{ postId }, _.or([{ parentId: _.exists(false) }, { parentId: null }, { parentId: '' }])])
    : { postId };
  let query = db.collection('comments').where(filter).orderBy('createTime', 'asc');
  if (preview) {
    query = query.limit(MAX_PREVIEW_COMMENTS).field({
      _id: true, _openid: true, postId: true, content: true, createTime: true, likes: true,
      isAnonymous: true, authorDeleted: true, imageUrls: true, originalImageUrls: true, hasImages: true
    });
  }
  const { data } = await query.get();
  for (const comment of data) {
    if (post.isAnonymous || comment.isAnonymous || comment._openid === '123456') {
      comment.isAnonymous = true;
      comment.anonymousAuthorName = '匿名用户';
      comment.replyToAuthorName = '匿名用户';
    }
  }
  return data;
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
  const requested = preview ? event.previewPostIds : [event.postId];
  if (!Array.isArray(requested) || !requested.length || requested.length > MAX_PREVIEW_POSTS ||
      requested.some(id => typeof id !== 'string' || !id.trim() || id.length > 128)) {
    return { success: false, message: preview ? '无效的预览帖子列表' : 'Post ID is required.' };
  }

  try {
    const ids = [...new Set(requested)];
    const posts = await loadPosts(ids);
    const selected = ids.map(id => posts.get(id));
    if (!preview) {
      const post = selected[0];
      if (!post || post.isDeleted) return { success: false, code: 'POST_NOT_FOUND', message: '帖子不存在' };
      if (!await canViewPost(db, post, openid, resolveOwner(post))) {
        return { success: false, code: 'POST_HIDDEN', message: '该内容已隐藏' };
      }
    }

    // 每帖在数据库侧单独限制条数，防止热门帖挤掉同批其他帖的首评。
    const visible = preview ? selected.filter(isPublicPreview) : selected;
    const groups = await Promise.all(visible.map(post => loadComments(post, preview)));
    const comments = [].concat(...groups);
    if (comments.length) {
      // 同批帖子共享一次作者、一次点赞查询，两者并行。
      await Promise.all([attachAuthors(comments), attachViewerState(comments, openid)]);
    }
    if (!preview) {
      return {
        success: true, comments: threads(comments),
        commentCount: comments.length ? totalComments(selected[0], comments) : 0
      };
    }
    const previews = visible.map((post, index) => ({
      postId: post._id,
      isAnonymous: post.isAnonymous,
      comments: threads(groups[index]),
      commentCount: totalComments(post, groups[index])
    }));
    return { success: true, previews };
  } catch (error) {
    console.error('getComments error', error);
    return { success: false, message: 'Failed to get comments.', error: error.toString() };
  }
});
