const { createPostsDatabase, withPostResponse, resolveOwner, canViewPost } = require('./_lib/posts');
const { isPoemCard, signatureFields } = require('./_lib/posts/signatures');
const { URL } = require('url');
// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database());

const SIGNATURE_BUCKET = '636c-cloud1-5gb0pbyl400845f5-1378788263';
const SIGNATURE_FILE_PREFIX = `cloud://cloud1-5gb0pbyl400845f5.${SIGNATURE_BUCKET}/`;
const SIGNATURE_PATH = /^user_signatures\/[\w.-]+\.(?:png|jpe?g|webp)$/i;
const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;
const PNG_HEADER = Buffer.from('89504e470d0a1a0a', 'hex');

function getSignatureFileId(source) {
  if (typeof source !== 'string') return '';
  let path;
  if (source.startsWith(SIGNATURE_FILE_PREFIX)) {
    path = source.slice(SIGNATURE_FILE_PREFIX.length);
  } else {
    try {
      // 旧记录可能保存了临时 HTTPS 链接，按存储桶和路径还原文件 ID。
      const url = new URL(source);
      const cosSuffix = url.hostname.slice(SIGNATURE_BUCKET.length);
      if (url.protocol !== 'https:' || !url.hostname.startsWith(SIGNATURE_BUCKET) ||
          (cosSuffix !== '.tcb.qcloud.la' && !/^\.cos\.[a-z0-9-]+\.myqcloud\.com$/.test(cosSuffix))) return '';
      path = decodeURIComponent(url.pathname.slice(1));
    } catch (_) {
      return '';
    }
  }
  return SIGNATURE_PATH.test(path) ? SIGNATURE_FILE_PREFIX + path : '';
}

async function getCardSignature(source) {
  const fileID = getSignatureFileId(source);
  if (!fileID) return { success: true, signatureDataUrl: '' };

  const { fileContent } = await cloud.downloadFile({ fileID });
  if (!Buffer.isBuffer(fileContent) || fileContent.length > MAX_SIGNATURE_BYTES) {
    return { success: true, signatureDataUrl: '' };
  }

  let mime;
  if (fileContent.slice(0, 8).equals(PNG_HEADER)) mime = 'image/png';
  else if (fileContent.slice(0, 3).toString('hex') === 'ffd8ff') mime = 'image/jpeg';
  else if (fileContent.toString('ascii', 0, 4) === 'RIFF' && fileContent.toString('ascii', 8, 12) === 'WEBP') mime = 'image/webp';

  return { success: true, signatureDataUrl: mime ? `data:${mime};base64,${fileContent.toString('base64')}` : '' };
}

async function readPost(postId) {
  try {
    return (await db.collection('posts').doc(postId).get()).data;
  } catch (error) {
    // 只把帖子本身缺失归为删除，不能因网络故障或关联数据缺失而清除客户端缓存。
    const code = error && (error.errCode || error.code);
    const message = String(error && (error.errMsg || error.message) || error);
    if (code === 'DATABASE_DOCUMENT_NOT_EXIST' || /document(?: with _id .+)? (?:does not exist|not exists?|not found)/i.test(message)) {
      return null;
    }
    throw error;
  }
}

async function readAuthor(post) {
  if (post.isAnonymous || !post._openid) return {};
  const result = await db.collection('users').where({ _openid: post._openid })
    .field({ nickName: true, avatarUrl: true, signatureUrl: true, signatureLayout: true }).limit(1).get();
  return result.data[0] || {};
}

async function prepareDisplayPost(post) {
  const needsAuthor = !post.authorName || !post.authorAvatar || !post.authorSignature ||
    (isPoemCard(post) && post.isOriginal);
  const author = needsAuthor ? await readAuthor(post) : {};
  const display = {
    ...post,
    authorName: post.authorName || author.nickName || '匿名用户',
    authorAvatar: post.authorAvatar || author.avatarUrl || '',
    ...signatureFields(post, author)
  };

  // toPostView 已补齐新旧格式及原图数组。同一图片常同时用于首图、背景和原图，只换链一次。
  const fields = ['imageUrl', 'originalImageUrl', 'imageUrls', 'originalImageUrls',
    'poemBgImage', 'authorAvatar', 'authorSignature'];
  const fileIDs = new Set();
  for (const field of fields) {
    const value = display[field];
    for (const url of Array.isArray(value) ? value : [value]) {
      if (typeof url === 'string' && url.startsWith('cloud://')) fileIDs.add(url);
    }
  }
  if (!fileIDs.size) return display;
  let links;
  try {
    links = await cloud.getTempFileURL({ fileList: [...fileIDs] });
  } catch (error) {
    // 与单个文件换链失败时一致，保留原始文件 ID，客户端仍可显示正文并重试链接。
    console.warn('[getPostDetail] 图片链接暂不可用', error && error.errCode);
    return display;
  }
  const urls = new Map();
  for (const item of links.fileList || []) {
    if (item.status === 0 && item.tempFileURL) urls.set(item.fileID, item.tempFileURL);
  }
  const replace = url => urls.get(url) || url;
  for (const field of fields) {
    const value = display[field];
    display[field] = Array.isArray(value) ? value.map(replace) : replace(value);
  }
  return display;
}

async function readCommentCount(post) {
  if (post.commentCount != null) return post.commentCount;
  const { total } = await db.collection('comments').where({ postId: post._id }).count();
  try {
    // 只补齐仍然缺失的计数，避免覆盖统计期间产生的新评论。
    await db.collection('posts').where({
      _id: post._id,
      commentCount: post.commentCount === undefined ? db.command.exists(false) : null
    }).update({ data: { commentCount: total } });
  } catch (error) {
    console.error('更新commentCount字段失败:', error);
  }
  return total;
}

// 云函数入口函数
exports.main = async (event, context) => {
  const wxCtxOpenid = cloud.getWXContext().OPENID;
  const signatureOnly = event.action === 'getCardSignature';
  const openid = signatureOnly ? (wxCtxOpenid || event.openid) : (event.openid || wxCtxOpenid);
  const { postId } = event;
  if (!openid) return { success: false, message: '无法获取用户 openid，请重新登录', code: 'NO_OPENID' };
  if (!postId) return { success: false, message: 'Post ID is required.' };

  try {
    const post = await readPost(postId);
    if (!post || post.isDeleted) return { success: false, code: 'POST_NOT_FOUND', message: 'Post not found.' };
    const owner = resolveOwner(post);
    if (!await canViewPost(db, post, openid, owner)) {
      return { success: false, code: 'POST_HIDDEN', message: '该内容已隐藏' };
    }

    if (signatureOnly) {
      if (!post.isPoem || !post.isOriginal || post.isAnonymous) return { success: true, signatureDataUrl: '' };
      if (post.authorSignature && !getSignatureFileId(post.authorSignature)) return { success: true, signatureDataUrl: '' };
      return await getCardSignature(signatureFields(post, await readAuthor(post)).authorSignature);
    }

    // 鉴权通过后，作者及图片处理、当前用户点赞、旧帖评论计数互不依赖。
    const [display, vote, commentCount] = await Promise.all([
      prepareDisplayPost(post),
      db.collection('votes_log').where({ _openid: openid, postId, type: 'post' })
        .field({ _id: true }).limit(1).get(),
      readCommentCount(post)
    ]);
    return {
      post: { ...display, isAuthor: owner === openid, isVoted: vote.data.length > 0 },
      commentCount,
      success: true
    };
  } catch (error) {
    console.error(error);
    return { success: false, error };
  }
};

exports.main = withPostResponse(exports.main);
