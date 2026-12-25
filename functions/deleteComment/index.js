const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database({ throwOnNotFound: false }));
const _ = db.command;
const BATCH = 8;

async function findReplies(root) {
  if (root.parentId || !root.postId) return [];
  // wx-server-sdk 2.6.3 的事务只支持 doc，查询只用来找候选 ID。
  const { data } = await db.collection('comments')
    .where({ postId: root.postId, parentId: root._id })
    .field({ _id: true }).limit(BATCH).get();
  return data.map(row => row._id);
}

async function readReplies(tx, root, ids) {
  const rows = [];
  for (const id of ids) {
    const { data } = await tx.collection('comments').doc(id).get();
    if (!data) continue;
    if (data.parentId !== root._id || data.postId !== root.postId) throw new Error('REPLY_CHANGED');
    rows.push(data);
  }
  return rows;
}

function checkOwner(root, openid, postId) {
  if (!root || (postId && root.postId !== postId)) return { success: false, message: '评论不存在' };
  if (root._openid !== openid) return { success: false, message: '无权删除该评论' };
}

// 先关闭回复、点赞入口。保留原评论作为重试依据，直到该批关联记录清理完毕。
async function prepareBatch(commentId, openid, postId) {
  return db.runTransaction(async tx => {
    const { data: root } = await tx.collection('comments').doc(commentId).get();
    const error = checkOwner(root, openid, postId);
    if (error) return { error };

    const ids = await findReplies(root);
    const replies = await readReplies(tx, root, ids);
    for (const row of [root, ...replies]) {
      if (row.isDeleted === true) continue;
      const result = await tx.collection('comments').doc(row._id).update({ data: { isDeleted: true } });
      if (result.stats.updated !== 1) throw new Error('COMMENT_NOT_CLOSED');
    }
    // 仅在最后一批一起处理主评论，每次从剩余回复的第一页继续。
    return { root, replies, finish: ids.length < BATCH };
  });
}

async function cleanRelations(batch) {
  const rows = batch.finish ? [batch.root, ...batch.replies] : batch.replies;
  if (!rows.length) return;
  const ids = rows.map(row => row._id);
  const related = { commentId: _.in(ids), type: 'comment' };
  // 兼容尚未保存 postId 的历史通知和点赞。
  const filter = batch.root.postId ? _.or([
    { ...related, postId: batch.root.postId }, { ...related, postId: _.exists(false) },
    { ...related, postId: null }, { ...related, postId: '' }
  ]) : related;
  for (const table of ['votes_log', 'messages']) {
    let removed;
    do {
      const result = await db.collection(table).where(filter).remove();
      removed = result.stats.removed;
    } while (removed > 0);
  }

  const files = new Set();
  for (const row of rows) {
    for (const urls of [row.imageUrls, row.originalImageUrls]) {
      if (Array.isArray(urls)) urls.forEach(id => { if (id) files.add(id); });
    }
  }
  const fileList = Array.from(files);
  for (let i = 0; i < fileList.length; i += 50) {
    try {
      await cloud.deleteFile({ fileList: fileList.slice(i, i + 50) });
    } catch (error) {
      console.error('删除评论图片失败:', error);
    }
  }
}

async function commitBatch(batch, openid) {
  return db.runTransaction(async tx => {
    const { _id, postId } = batch.root;
    const { data: root } = await tx.collection('comments').doc(_id).get();
    if (!root) return { done: true, removed: 0 };
    if (checkOwner(root, openid, postId) || root.postId !== postId ||
        root.parentId !== batch.root.parentId || root.isDeleted !== true) throw new Error('COMMENT_CHANGED');

    // 与 addComment 共用帖子文档。读取后若有回复抢先提交，帖子写入冲突会让事务重跑。
    const postRef = postId && tx.collection('posts').doc(postId);
    const post = postRef && (await postRef.get()).data;
    const rows = await readReplies(tx, root, batch.replies.map(row => row._id));
    if (rows.some(row => row.isDeleted !== true)) throw new Error('REPLY_CHANGED');
    const ids = rows.map(row => row._id);
    // 再查一次，避免准备阶段已在途的回复变为孤儿。
    const done = batch.finish && (await findReplies(root)).every(id => ids.includes(id));
    if (done) ids.push(_id);
    if (!ids.length) return { done: false, removed: 0 };

    if (post) {
      const { total } = await db.collection('comments').where({ postId }).count();
      if (!Number.isSafeInteger(total) || total < ids.length) throw new Error('COMMENT_COUNT_UNAVAILABLE');
      const commentCount = total - ids.length;
      const result = await postRef.update({ data: { commentCount } });
      if (result.stats.updated !== 1 && post.commentCount !== commentCount) throw new Error('COMMENT_COUNT_NOT_UPDATED');
    }
    for (const id of ids) {
      const result = await tx.collection('comments').doc(id).remove();
      if (result.stats.removed !== 1) throw new Error('COMMENT_NOT_REMOVED');
    }
    return { done, removed: ids.length };
  });
}

exports.main = withPostResponse(async (event) => {
  const { commentId } = event;
  const openid = cloud.getWXContext().OPENID || event.openid;
  if (!openid) return { success: false, message: '无法获取用户 openid，请重新登录', code: 'NO_OPENID' };
  if (typeof commentId !== 'string' || !commentId.trim()) return { success: false, message: '缺少评论ID' };

  try {
    let deletedCount = 0;
    let postId = event.postId;
    for (;;) {
      const batch = await prepareBatch(commentId, openid, postId);
      if (batch.error) return batch.error;
      postId = batch.root.postId;
      await cleanRelations(batch);
      const result = await commitBatch(batch, openid);
      deletedCount += result.removed;
      if (result.done) return { success: true, deletedCount };
    }
  } catch (error) {
    console.error('deleteComment error:', error);
    return { success: false, message: '删除失败', error: error.toString() };
  }
});
