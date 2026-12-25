const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
// 云函数 likeComment 的入口文件 (已更新)
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database({ throwOnNotFound: false }));

async function notifyCommentAuthor(openid, post, comment) {
  const recipient = comment.isAnonymous ? (comment.realAuthorOpenid || comment._openid) : comment._openid;
  if (!recipient || recipient === openid || recipient === '123456') return;
  const result = await db.collection('users').where({ _openid: openid })
    .field({ nickName: true, avatarUrl: true }).limit(1).get();
  const user = result.data[0];
  const name = user ? user.nickName : '微信用户';
  await db.collection('messages').add({
    data: {
      fromUserId: openid,
      fromUserName: name,
      fromUserAvatar: user ? user.avatarUrl : '',
      toUserId: recipient,
      type: 'like',
      postId: post._id,
      postTitle: post.title || '无标题',
      commentId: comment._id,
      contentType: 'comment',
      content: `${name} 点赞了你的评论`,
      isRead: false,
      createTime: new Date()
    }
  });
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  const { commentId, postId, isLiked } = event;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  if (!commentId || !postId) {
    return { success: false, message: '缺少评论ID或帖子ID' };
  }

  try {
    const committed = await db.runTransaction(async tx => {
      const { data: post } = await tx.collection('posts').doc(postId).get();
      if (!post || post.isDeleted) {
        return { success: false, code: 'POST_NOT_FOUND', message: '帖子不存在' };
      }
      const commentRef = tx.collection('comments').doc(commentId);
      const { data: comment } = await commentRef.get();
      if (!comment || comment.isDeleted || comment.postId !== postId) {
        return { success: false, code: 'COMMENT_NOT_FOUND', message: '评论不存在' };
      }

      // 兼容历史随机 ID。和帖子点赞一样，先在事务内读目标，冲突重试时再查旧赞。
      const existing = await db.collection('votes_log').where({
        _openid: openid, commentId, type: 'comment'
      }).limit(1).get();
      const prior = existing.data[0];
      const previousLikes = Math.max(0, Number(comment.likes) || 0);
      // 新客户端传入期望状态，重试不反转结果。旧客户端未传布尔值时继续切换。
      if (typeof isLiked === 'boolean' && isLiked === Boolean(prior)) {
        return { success: true, likes: previousLikes };
      }
      const likes = Math.max(0, previousLikes + (prior ? -1 : 1));
      if (prior) {
        await tx.collection('votes_log').doc(prior._id).remove();
      } else {
        await tx.collection('votes_log').add({
          data: { _openid: openid, commentId, postId, type: 'comment', createTime: new Date() }
        });
      }
      await commentRef.update({ data: { likes } });
      return { success: true, likes, notify: !prior, post, comment };
    });
    if (!committed.success) return committed;
    if (committed.notify) {
      await notifyCommentAuthor(openid, committed.post, committed.comment)
        .catch(error => console.error('创建评论点赞消息失败:', error));
    }
    return { success: true, likes: committed.likes };

  } catch (e) {
    console.error('likeComment error', e);
    return { success: false, message: '操作失败', error: e.toString() };
  }
};
exports.main = withPostResponse(exports.main);
