'use strict';

const { isAnonymousPost } = require('./schema');

function isPoemCard(post) {
  // 活动列表也使用诗歌卡片展示从普通入口加入的纯文字原创投稿。
  return post.isPoem || post.isSeries || post.publishMode === 'poem' ||
    (post.joinedActivityId && !post.isDiscussion && post.publishMode !== 'discussion' &&
      !post.imageUrl && !(post.imageUrls && post.imageUrls.length));
}

function canSign(post) {
  return !isAnonymousPost(post) && !(isPoemCard(post) && (post.isOriginal === false || post.isOriginal === 'false'));
}

// 只在读视图合并用户设置。没有调过位置的账号保留旧帖的独立版式，空字符串表示用户已删除签名。
function signatureFields(post, author) {
  if (!canSign(post)) return { authorSignature: '', signatureLayout: null };
  if (author && author._openid && author._openid !== post._openid) author = null;
  const layout = author && isPoemCard(post) && author.signatureLayout;
  return {
    authorSignature: author && typeof author.signatureUrl === 'string' ? author.signatureUrl : post.authorSignature || '',
    signatureLayout: layout || post.signatureLayout || null
  };
}

// 对已分页的帖子按作者去重批量读取，旧帖即使带有图片快照，也必须使用新位置。
async function applyAuthorSignatures(db, posts) {
  const ids = [...new Set(posts.filter(post => canSign(post) && post._openid &&
    (isPoemCard(post) || !post.authorSignature)).map(post => post._openid))];
  const authors = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    try {
      const result = await db.collection('users').where({ _openid: db.command.in(batch) })
        .field({ _openid: true, signatureUrl: true, signatureLayout: true }).limit(batch.length).get();
      for (const author of result.data) authors.set(author._openid, author);
    } catch (error) {
      console.warn('读取作者签名失败，保留帖子快照', error.code || error.name);
    }
  }
  for (const post of posts) Object.assign(post, signatureFields(post, authors.get(post._openid)));
}

module.exports = { isPoemCard, signatureFields, applyAuthorSignatures };
