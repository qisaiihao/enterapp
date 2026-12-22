const { createPostsDatabase, withPostResponse, resolveOwner, canViewPost } = require('./_lib/posts');
const { moderateBeforeWrite } = require('./_lib/moderation-gate');
const { queueModerationReview } = require('./_lib/moderation-review');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database());
const _ = db.command;

function uniqueCloudFileIds(values = []) {
  return [...new Set(
    values.filter((value) => typeof value === 'string' && value.startsWith('cloud://'))
  )];
}

async function buildTempUrlMap(fileIds = []) {
  const validFileIds = uniqueCloudFileIds(fileIds);
  if (!validFileIds.length) {
    return new Map();
  }

  try {
    const result = await cloud.getTempFileURL({ fileList: validFileIds });
    const urlMap = new Map();
    (result.fileList || []).forEach((item) => {
      if (item && item.status === 0 && item.fileID && item.tempFileURL) {
        urlMap.set(item.fileID, item.tempFileURL);
      }
    });
    return urlMap;
  } catch (error) {
    console.error('buildTempUrlMap error', error);
    return new Map();
  }
}

function mapTempUrls(values = [], urlMap = new Map()) {
  if (!Array.isArray(values) || values.length === 0) {
    return [];
  }
  return values.map((value) => urlMap.get(value) || value);
}

async function findById(db, table, id) {
  try {
    return (await db.collection(table).doc(id).get()).data;
  } catch (error) {
    if (/document.*(does not exist|not exist)|record not found/i.test(error.errMsg || error.message)) return null;
    throw error;
  }
}

async function readTarget(source, postId, parentId, viewer) {
  const post = await findById(source, 'posts', postId);
  if (!post || post.isDeleted) return { error: { success: false, code: 'POST_NOT_FOUND', message: '帖子不存在' } };
  if (!await canViewPost(db, post, viewer, resolveOwner(post))) {
    return { error: { success: false, code: 'POST_HIDDEN', message: '该内容已隐藏' } };
  }
  const parent = parentId ? await findById(source, 'comments', parentId) : null;
  if (parentId && (!parent || parent.isDeleted || parent.postId !== postId)) {
    return { error: { success: false, code: 'COMMENT_NOT_FOUND', message: '回复的评论不存在' } };
  }
  return { post, parent };
}

function replay(previous, data) {
  if (previous._openid !== data._openid || previous.postId !== data.postId ||
      previous.parentId !== data.parentId || previous.content !== data.content ||
      previous.isAnonymous !== data.isAnonymous || previous.isDeleted ||
      JSON.stringify(previous.imageUrls) !== JSON.stringify(data.imageUrls) ||
      JSON.stringify(previous.originalImageUrls) !== JSON.stringify(data.originalImageUrls)) {
    return { error: { success: false, code: 'COMMENT_CONFLICT', message: '提交内容已变化，请重新发送' } };
  }
  return { comment: previous, replayed: true };
}

async function saveComment(data, id) {
  try {
    return await db.runTransaction(async tx => {
      // 同一事务中顺序读写，避免 CloudBase TransactionBusy。
      const target = await readTarget(tx, data.postId, data.parentId, data._openid);
      if (target.error) return target;
      const comment = id ? { ...data, _id: id } : data;
      const added = await tx.collection('comments').add({ data: comment });
      await tx.collection('posts').doc(data.postId).update({ data: { commentCount: _.inc(1) } });
      return { ...target, comment: { ...data, _id: added._id }, replayed: false };
    });
  } catch (error) {
    // 两个相同的在途请求由评论主键裁决。写入后丢失应答时也可取回已提交的评论。
    const previous = id && await findById(db, 'comments', id);
    if (!previous) throw error;
    return replay(previous, data);
  }
}

async function notifyAuthor({ post, parent, comment, replayed }) {
  if (replayed || comment.isAnonymous) return;
  const recipient = parent ? (parent.realAuthorOpenid || parent._openid) : resolveOwner(post);
  if (!recipient || recipient === comment._openid) return;
  const contentType = post.isDiscussion ? 'discussion' : post.isPoem ? (post.isOriginal ? 'original' : 'non-original') : 'post';
  const label = { discussion: '讨论', original: '原创诗歌', 'non-original': '诗歌', post: '帖子' }[contentType];
  const sender = comment.authorName || '微信用户';
  await db.collection('messages').add({ data: {
    fromUserId: comment._openid, fromUserName: sender, fromUserAvatar: comment.authorAvatar,
    toUserId: recipient, type: 'comment', postId: comment.postId, postTitle: post.title || '无标题',
    contentType, isReply: !!parent, content: parent ? sender + ' 回复了你的评论' : sender + ' 评论了你的' + label,
    commentId: comment._id, isRead: false, createTime: new Date()
  } });
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;

  if (!openid) {
    return {
      success: false,
      message: 'Failed to get user openid, please login again.',
      code: 'NO_OPENID'
    };
  }

  const {
    postId,
    content = '',
    parentId,
    replyToAuthorName,
    imageUrls = [],
    originalImageUrls = [],
    isAnonymous = false
  } = event;

  const trimmedContent = (content || '').trim();
  const sanitizedImageUrls = Array.isArray(imageUrls) ? imageUrls.filter(Boolean) : [];
  let sanitizedOriginalImageUrls = Array.isArray(originalImageUrls) ? originalImageUrls.filter(Boolean) : [];

  if (sanitizedOriginalImageUrls.length === 0 && sanitizedImageUrls.length > 0) {
    sanitizedOriginalImageUrls = sanitizedImageUrls.slice();
  }

  const hasContent = trimmedContent.length > 0;
  const hasImages = sanitizedImageUrls.length > 0;

  if (!postId) {
    return { success: false, message: 'Post ID is required.' };
  }
  if (!hasContent && !hasImages) {
    return { success: false, message: 'Comment content or images are required.' };
  }

  if (event.requestId && (typeof event.requestId !== 'string' || !/^[a-zA-Z0-9_-]{12,48}$/.test(event.requestId))) {
    return { success: false, code: 'INVALID_REQUEST_ID', message: '请重新发送' };
  }
  const id = event.requestId ? 'c_' + event.requestId : '';
  const started = Date.now();
  try {
    const previous = id && event.retry ? await findById(db, 'comments', id) : null;
    // 资料读取和外部审核相互独立。可见性及回复归属在提交前用最新数据判定。
    const auditStart = Date.now();
    let auditMs = 0;
    const [userResult, moderationFailure] = await Promise.all([
      db.collection('users').where({ _openid: openid }).field({ nickName: true, avatarUrl: true }).limit(1).get(),
      previous ? null : moderateBeforeWrite(cloud, {
        content: trimmedContent, images: sanitizedOriginalImageUrls
      }).then(result => {
        auditMs = Date.now() - auditStart;
        return result;
      })
    ]);
    const user = userResult.data[0];
    const createTime = new Date();

    const commentData = {
      _openid: openid,
      postId,
      content: trimmedContent,
      likes: 0,
      createTime,
      imageUrls: sanitizedImageUrls,
      originalImageUrls: sanitizedOriginalImageUrls,
      hasImages,
      isAnonymous,
      authorName: isAnonymous ? '匿名用户' : (user ? user.nickName : '微信用户'),
      authorAvatar: isAnonymous ? '/static/images/avatar.png' : (user ? user.avatarUrl : ''),
      realAuthorOpenid: isAnonymous ? openid : null
    };

    if (parentId) {
      commentData.parentId = parentId;
      if (replyToAuthorName) {
        commentData.replyToAuthorName = replyToAuthorName;
      }
    }

    if (moderationFailure || previous) {
      if (moderationFailure && !['CONTENT_BLOCKED', 'REVIEW_REQUIRED'].includes(moderationFailure.code)) return moderationFailure;
      const current = await readTarget(db, postId, parentId, openid);
      if (current.error) return current.error;
    }
    if (moderationFailure) {
      return await queueModerationReview(db, {
        openid, source: 'addComment', kind: 'comment', audit: moderationFailure,
        data: commentData, postId
      });
    }

    // 审核期间可能删除或隐藏原帖。提交时读取最新归属，通知复用本次读取。
    const writeStart = Date.now();
    const saved = previous ? replay(previous, commentData) : await saveComment(commentData, id);
    if (saved.error) return saved.error;
    const savedAt = Date.now();
    const returnComment = {
      ...saved.comment, parentId: saved.comment.parentId || null,
      replyToAuthorName: saved.comment.replyToAuthorName || null, liked: false, canDelete: true, replies: []
    };
    let notifyMs, mediaMs;
    const [urlMap] = await Promise.all([
      buildTempUrlMap([returnComment.authorAvatar, ...returnComment.imageUrls, ...returnComment.originalImageUrls])
        .then(map => { mediaMs = Date.now() - savedAt; return map; }),
      notifyAuthor(saved).catch(error => console.error('[addComment] notify failed', error.code || error.name))
        .then(() => { notifyMs = Date.now() - savedAt; })
    ]);
    console.log('[addComment] saved', {
      reply: !!parentId, images: sanitizedImageUrls.length, replayed: saved.replayed,
      prepareMs: writeStart - started, auditMs, writeMs: savedAt - writeStart,
      notifyMs, mediaMs, notifyWaitMs: Math.max(0, notifyMs - mediaMs), totalMs: Date.now() - started
    });

    if (urlMap.size > 0) {
      if (returnComment.authorAvatar) {
        returnComment.authorAvatar = urlMap.get(returnComment.authorAvatar) || returnComment.authorAvatar;
      }
      returnComment.imageUrls = mapTempUrls(returnComment.imageUrls, urlMap);
      returnComment.originalImageUrls = mapTempUrls(returnComment.originalImageUrls, urlMap);
    }

    return {
      success: true,
      message: 'Comment added successfully.',
      commentId: returnComment._id,
      replayed: saved.replayed,
      comment: returnComment
    };
  } catch (error) {
    console.error('addComment error', error);
    return {
      success: false,
      message: 'Failed to add comment.',
      error: error.toString()
    };
  }
};

exports.main = withPostResponse(exports.main);
