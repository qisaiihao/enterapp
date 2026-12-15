import { contentAudit } from '@/api-cache/publish.js';
import { getOpenid } from './app-state.js';
import { emitPostCreated } from './events.js';
import { uploadFileCompat } from './upload-compat.js';
import { persistFile, resolveFile, removeFile } from './collage/storage.js';
import { withTimeout } from './asyncTimeout.js';

// 只存提交所需的快照，不保留页面实例、编辑器状态或临时 blob URL。
const storageKey = user => 'poem-outbox-v1:' + user;
const running = new Map();
const results = new Map();
const UPLOAD_TIMEOUT = 120000;
const PUBLISH_TIMEOUT = 90000;

// 总进度按阶段估算，传输阶段在缩略图和原图之间均分。审核没有细分进度，等待真实回包。
function uploadProgress(completed, total, fraction = 0) {
  return total ? 5 + Math.floor(80 * (completed + fraction) / total) : 50;
}

function reportProgress(user, id, attempt, value) {
  if (running.get(id) !== attempt || !Number.isFinite(value) || value <= attempt.progress) return;
  attempt.progress = value;
  // 仅更新数字，避免进度回调反复序列化整份作品、写磁盘或重新加载配图。
  try {
    if (user === getOpenid()) uni.$emit('poem-outbox-progress', { id, progress: value });
  } catch (_) {}
}

function read(user) {
  const saved = uni.getStorageSync(storageKey(user));
  return Array.isArray(saved) ? saved : [];
}

function changed(user) {
  try {
    if (user === getOpenid()) uni.$emit('poem-outbox-changed');
  } catch (error) { console.error('刷新发布进度失败', error); }
}

function write(user, items) {
  uni.setStorageSync(storageKey(user), items);
  // 部分端存储写满只记录日志，离开编辑器前必须确认新任务确实写入。
  const saved = read(user);
  if (saved.length !== items.length || saved.some((row, i) => row.id !== items[i].id || row.state !== items[i].state)) {
    throw new Error('保存发布记录失败');
  }
  changed(user);
}

function checkAccount(user) {
  if (!user || user !== getOpenid()) throw new Error('登录账号已变化');
}

// 微信端 saveFile 会移走临时文件。使用独立副本，存储不足时编辑器仍能使用原图。
function copyImage(path, name) {
  // #ifdef MP-WEIXIN
  if (typeof wx !== 'undefined' && wx.getFileSystemManager && wx.env?.USER_DATA_PATH) {
    const destPath = wx.env.USER_DATA_PATH + '/' + name + '.jpg';
    return new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({
      srcPath: path, destPath, success: () => resolve(destPath), fail: reject
    }));
  }
  // #endif
  return persistFile(path);
}

async function release(files) {
  for (const ref of new Set(files.flatMap(file => [file.preview, file.original]))) {
    // #ifdef MP-WEIXIN
    if (typeof wx !== 'undefined' && wx.env?.USER_DATA_PATH && ref.startsWith(wx.env.USER_DATA_PATH + '/poem-')) {
      await new Promise(resolve => wx.getFileSystemManager().unlink({ filePath: ref, complete: resolve }));
      continue;
    }
    // #endif
    try { await removeFile(ref); } catch (_) {}
  }
}

async function keepImages(images, id) {
  const copies = new Map();
  const keep = async path => {
    if (!path) throw new Error('请重新选择图片');
    if (!copies.has(path)) copies.set(path, await copyImage(path, id + '-' + copies.size));
    return copies.get(path);
  };
  try {
    const files = [];
    for (const image of images) {
      const preview = await keep(image.compressedPath || image.previewUrl || image.originalPath);
      const original = image.needCompression ? await keep(image.originalPath) : preview;
      files.push({ preview, original });
    }
    return files;
  } catch (error) {
    await release(Array.from(copies.values(), ref => ({ preview: ref, original: ref })));
    throw error;
  }
}

export async function queuePoem(payload, images, draftKey) {
  const user = getOpenid();
  checkAccount(user);
  const snapshot = JSON.parse(JSON.stringify(payload));
  const existing = draftKey && read(user).find(item => item.draftKey === draftKey);
  if (existing) return existing.id;
  const id = 'poem-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  const files = await keepImages(images, id);
  try {
    checkAccount(user);
    const item = { id, draftKey, payload: snapshot, files, state: 'ready' };
    const previous = read(user);
    const duplicate = draftKey && previous.find(entry => entry.draftKey === draftKey);
    if (duplicate) {
      await release(files);
      return duplicate.id;
    }
    write(user, [item, ...previous]);
  } catch (error) {
    await release(files);
    throw error;
  }
  // 任务存好才允许离开编辑页。上传及发布不依赖页面是否还存在。
  run(user, id);
  return id;
}

function update(user, item) {
  write(user, read(user).map(saved => saved.id === item.id ? item : saved));
}

async function upload(user, ref, name, onProgress) {
  const filePath = await resolveFile(ref);
  checkAccount(user);
  const result = await uploadFileCompat({
    filePath, cloudPath: 'post_images/' + name + '.jpg', pageTag: 'poem-outbox', requireAuth: true, onProgress
  });
  if (!result?.fileID) throw new Error('图片上传失败');
  return result.fileID;
}

function notifyPublished(user, payload, postId) {
  if (user !== getOpenid()) return;
  try {
    for (const page of ['Index', 'Profile', 'Poem', 'Mountain']) uni.setStorageSync('shouldRefresh' + page, true);
    if (payload.joinActivityId) {
      uni.setStorageSync('shouldRefreshActivityList', true);
      uni.setStorageSync('shouldRefreshActivityDetailId', payload.joinActivityId);
    }
  } catch (_) {}
  emitPostCreated(user, postId);
}

async function run(user, id) {
  if (running.has(id)) return;
  const item = read(user).find(entry => entry.id === id);
  if (!item) return;
  const total = item.files.reduce((count, file) => count + (file.original === file.preview ? 1 : 2), 0);
  let completed = 0;
  const attempt = { progress: uploadProgress(0, total) };
  running.set(id, attempt);
  const transfer = async (ref, name) => {
    const index = completed;
    const onProgress = percent => {
      if (index !== completed || !Number.isFinite(percent)) return;
      const fraction = Math.min(100, Math.max(0, percent)) / 100;
      reportProgress(user, id, attempt, uploadProgress(index, total, fraction));
    };
    return withTimeout(upload(user, ref, name, onProgress), UPLOAD_TIMEOUT, '图片上传超时');
  };
  let postId;
  let review = false;
  try {
    checkAccount(user);
    // 每张图上传完成即记下 fileID。失败重试沿用已上传的文件和同一个发布请求标识。
    for (const [i, file] of item.files.entries()) {
      const separate = file.original !== file.preview;
      if (file.originalId) {
        completed += separate ? 2 : 1;
        continue;
      }
      if (file.previewId) completed++;
      attempt.progress = uploadProgress(completed, total);
      item.state = 'uploading';
      update(user, item);
      if (!file.previewId) {
        file.previewId = await transfer(file.preview, id + '-' + i);
        completed++;
        attempt.progress = uploadProgress(completed, total);
        if (separate) update(user, item);
      }
      file.originalId = separate ? await transfer(file.original, id + '-' + i + '-original') : file.previewId;
      if (separate) completed++;
      attempt.progress = uploadProgress(completed, total);
      update(user, item);
    }
    checkAccount(user);
    attempt.progress = uploadProgress(total, total);
    item.state = 'publishing';
    update(user, item);
    const result = await withTimeout(contentAudit({
      ...item.payload, poemRequestId: id, openid: user,
      fileIDs: item.files.map(file => file.previewId),
      originalFileIDs: item.files.map(file => file.originalId)
    }, { silent: true, pageTag: 'poem-outbox', timeoutMs: PUBLISH_TIMEOUT }), PUBLISH_TIMEOUT, '发布超时');
    if (!result?.postId || result.reviewQueued || result.success === false) {
      throw Object.assign(new Error('发布未确认'), { result });
    }
    postId = result.postId;
  } catch (error) {
    const result = error?.result;
    if (result?.reviewQueued) review = true;
    else if (result?.code === 'REVIEW_ALREADY_APPROVED' && result.resultPostId) postId = result.resultPostId;
    else {
      item.message = error?.code === 'TIMEOUT' ? error.message + '，作品已保留'
        : result?.message || (item.state === 'uploading' ? '图片上传失败' : '发布未确认，请检查网络');
      item.state = 'failed';
    }
  } finally {
    running.delete(id);
  }

  if (!postId && !review) {
    try { update(user, item); } catch (_) { changed(user); }
    return;
  }

  // 成功和转人工审核都不再自动提交；状态卡只在本人当前会话显示。
  const summary = { ...previewOf(item), state: review ? 'review' : 'published', postId, progress: review ? null : 100 };
  results.set(user, [summary, ...(results.get(user) || [])].slice(0, 5));
  if (postId) notifyPublished(user, item.payload, postId);
  try {
    write(user, read(user).filter(saved => saved.id !== id));
    await release(item.files);
  } catch (_) { changed(user); }
}

function previewOf({ id, payload }) {
  const { title, content = '', isAnonymous, poemFontSize, poemTextStyles, poemVertical } = payload;
  return {
    id, title: title || content.trim().split('\n')[0] || '无题',
    excerpt: content.slice(0, 320), isAnonymous: !!isAnonymous,
    poemFontSize, poemVertical, poemTextStyles: (poemTextStyles || []).filter(style => style.start < 320)
  };
}

export function poemOutboxRows() {
  const user = getOpenid();
  if (!user) return [];
  const finished = results.get(user) || [];
  const rows = read(user).filter(item => !finished.some(entry => entry.id === item.id)).map(item => ({
    ...previewOf(item), imageRef: item.files[0]?.preview, progress: running.get(item.id)?.progress,
    state: running.has(item.id) ? item.state : 'failed',
    message: item.message || '上次发布中断，作品已保留'
  }));
  return rows.concat(finished);
}

export function retryPoem(id) {
  const user = getOpenid();
  if (user) return run(user, id);
}

export function savedPoemText(id) {
  const user = getOpenid();
  const payload = user && read(user).find(item => item.id === id)?.payload;
  if (!payload) return '';
  const content = payload.isSeries && payload.seriesBlocks?.length
    ? payload.seriesBlocks.map(block => [block.subtitle, block.content].filter(Boolean).join('\n')).join('\n\n')
    : payload.content;
  return [payload.title, content].filter(Boolean).join('\n\n');
}

export function dismissPoem(id) {
  const user = getOpenid();
  if (!user || running.has(id)) return;
  const items = read(user);
  const removed = items.find(item => item.id === id);
  results.set(user, (results.get(user) || []).filter(item => item.id !== id));
  if (!removed) return changed(user);
  write(user, items.filter(item => item.id !== id));
  return release(removed.files);
}
