'use strict';

const { createHash } = require('crypto');
const { insertPublishedPost } = require('./_lib/posts');
const { moderationReviewId } = require('./_lib/moderation-review');

const COLLECTION = 'poem_publish_receipts';
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');

async function readReceipt(ref) {
  try {
    return (await ref.get()).data;
  } catch (error) {
    if (/document.*(does not exist|not exist)|record not found/i.test(error.errMsg || error.message)) return null;
    throw error;
  }
}

// 同一账号同一次投稿，客户端未收到回包也只能生成一篇作品。
// 只在真实审核和禁发检查之后调用。一次决定进入复核的请求，重试不得改投公开写入。
async function commitPoem(db, requestId, submission, author) {
  const { openid, audit, data: post } = submission;
  if (typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{12,96}$/.test(requestId) || !post.isPoem ||
      (post.visibility && post.visibility !== 'public')) {
    throw new Error('发布标识无效');
  }
  const key = digest([openid, requestId]);
  // 服务端实时填充的昵称、头像和时间戳会变化。只比较实际投递的作品与发布选项。
  const fingerprint = digest([post.title, post.content, post.isOriginal, post.isAnonymous, post.visibility,
    author, post.anonymousAuthorName, post.tags, post.highlightLines, post.highlightSentence, post.backgroundColor,
    post.textColor, post.poemFontSize, post.poemVertical, post.poemTextStyles, post.joinedActivityId,
    post.creationDate, post.creationLocation, post.showCreationDate, post.showCreationLocation,
    post.imageUrls, post.originalImageUrls, post.isSeries, post.seriesBlocks]);
  const commit = () => db.runTransaction(async tx => {
    const ref = tx.collection(COLLECTION).doc(key);
    const prior = await readReceipt(ref);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new Error('发布标识已用于其他内容');
      return { replay: true, postId: prior.postId, review: prior.review, reviewId: prior.reviewId };
    }
    const receipt = { fingerprint, createdAt: new Date() };
    if (!audit.success || !audit.passed) {
      receipt.reviewId = moderationReviewId(submission);
      receipt.review = {
        success: false, passed: false, code: audit.code, suggestion: audit.suggestion || 'Review',
        requestId: audit.requestId || '', failedType: audit.failedType || '', message: audit.message || ''
      };
    } else {
      const saved = await insertPublishedPost(tx, post, { inTransaction: true });
      receipt.postId = saved._id;
    }
    await ref.set({ data: receipt });
    return receipt;
  });
  try {
    return await commit();
  } catch (error) {
    const message = String(error.errMsg || error.message);
    if (error.errCode !== -502005 && !/collection.*(does not exist|not exist)|DATABASE_COLLECTION_NOT_EXIST/i.test(message)) throw error;
    try {
      await db.createCollection(COLLECTION);
    } catch (createError) {
      if (createError.errCode !== -501001 && !/already exists|collection exists|duplicate/i.test(createError.errMsg || createError.message)) throw createError;
    }
    return commit();
  }
}

module.exports = { commitPoem };
