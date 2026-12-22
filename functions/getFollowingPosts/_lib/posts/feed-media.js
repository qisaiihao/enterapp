'use strict';

// 旧客户端直接显示 HTTPS 地址。只让按时返回的结果修改帖子，保留原图 ID 供重试。
module.exports = async function resolveFeedMedia(cloud, posts, timing, remainingMs, includeImages) {
  const files = new Set();
  const collect = value => {
    if (typeof value === 'string' && value.startsWith('cloud://')) files.add(value);
  };
  for (const post of posts) {
    collect(post.authorAvatar);
    collect(post.authorSignature);
    if (includeImages) {
      collect(post.imageUrl);
      collect(post.originalImageUrl);
      collect(post.poemBgImage);
      post.imageUrls.forEach(collect);
      post.originalImageUrls.forEach(collect);
    }
  }
  if (!files.size) return;

  const budget = Math.min(800, remainingMs);
  const urls = new Map();
  timing.mediaFiles = files.size;
  let timer;
  try {
    const response = budget > 0 && await Promise.race([
      cloud.getTempFileURL({ fileList: Array.from(files) }),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), budget); })
    ]);
    if (!response) timing.mediaTimeout = true;
    else {
      for (const item of response.fileList) {
        if (item.status === 0 && item.tempFileURL) urls.set(item.fileID, item.tempFileURL);
      }
      if (urls.size < files.size) timing.mediaFailed = true;
    }
  } catch (error) {
    timing.mediaFailed = true;
  } finally {
    clearTimeout(timer);
  }

  const convert = url => urls.get(url) || url;
  for (const post of posts) {
    if (files.has(post.authorAvatar)) post.authorAvatar = urls.get(post.authorAvatar) || '/static/images/avatar.png';
    if (files.has(post.authorSignature)) post.authorSignature = urls.get(post.authorSignature) || '';
    if (includeImages) {
      for (const key of ['imageUrl', 'originalImageUrl', 'poemBgImage']) {
        if (post[key]) post[key] = convert(post[key]);
      }
      post.imageUrls = post.imageUrls.map(convert);
      post.originalImageUrls = post.originalImageUrls.map(convert);
    }
  }
};
