import cacheManager from '@/cache/core/manager.js';
import { getOpenid } from '@/utils/app-state.js';
import { normalizePost } from '@/utils/postNormalizer.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';

// 只在当前会话内传递展示数据。详情权限仍由 getPostDetail 确认。
const staged = cacheManager.namespace('detail:staged', { maxItems: 2 });
const snapshots = cacheManager.namespace('detail:comments', { maxItems: 24 });
const readers = cacheManager.namespace('detail:reading', { maxItems: 12 });
const keyFor = (id, user = getOpenid()) => JSON.stringify([user, id]);
const ttlMs = 60 * 1000;

export function isPublicPreview(post) {
  return !!post?._id && !post.isHidden && !post.isDeleted &&
    (post.visibility === undefined || post.visibility === 'public') &&
    (!post.auditStatus || post.auditStatus === 'approved');
}

export function stagePostPreview(post) {
  if (!isPublicPreview(post) || !getOpenid()) return;
  const preview = normalizePost(post, { withTime: false });
  delete preview.isAuthor;
  staged.set(keyFor(post._id), preview, { ttlMs: 8000 });
}

export function takePostPreview(postId) {
  const key = keyFor(postId);
  const post = staged.get(key);
  staged.delete(key);
  return post;
}

export function peekCommentPreview(post) {
  if (!isPublicPreview(post)) return;
  const snapshot = snapshots.get(keyFor(post._id));
  if (snapshot && snapshot.anonymous === !!post.isAnonymous) return snapshot;
}

// 详情刷新和增删赞可能交错，旧响应不能让已失效的评论重新入缓存。
export function beginCommentRefresh(postId) {
  const user = getOpenid();
  const key = keyFor(postId, user);
  const token = {};
  readers.set(key, token, { ttlMs });
  return (post, result) => {
    if (!user || user !== getOpenid() || readers.get(key) !== token ||
        post?._id !== postId || !isPublicPreview(post)) return;
    snapshots.set(key, { ...result, anonymous: !!post.isAnonymous }, { ttlMs });
  };
}

export function invalidateCommentPreview(postId) {
  const key = keyFor(postId);
  readers.delete(key);
  snapshots.delete(key);
}

export function invalidateDetailPreview(postId) {
  staged.delete(keyFor(postId));
  invalidateCommentPreview(postId);
}

// 单次最多三帖，每分钟最多四批。旧云函数不支持批量时暂停预取。
let nextBatchAt = 0;
const pendingPreviews = new Map();

export function pendingCommentPreview(postId) {
  return pendingPreviews.get(keyFor(postId));
}

const batches = [];
export async function prefetchVisibleComments(posts) {
  const now = Date.now();
  if (pendingPreviews.size || now < nextBatchAt || !Array.isArray(posts)) return;
  while (batches.length && now - batches[0] >= 60000) batches.shift();
  if (batches.length >= 4) return;
  const user = getOpenid();
  if (!user) return;
  const targets = new Map();
  for (const post of posts) {
    if (!isPublicPreview(post) || !(post.commentCount > 0) || snapshots.get(keyFor(post._id, user)) !== undefined) continue;
    targets.set(post._id, !!post.isAnonymous);
    if (targets.size === 3) break;
  }
  if (!targets.size) return;
  const previewPostIds = [...targets.keys()];
  batches.push(now);
  nextBatchAt = now + 2500;
  try {
    const request = callCloudAndUnwrap('getComments', { previewPostIds }, {
      pageTag: 'feed-preview', injectOpenId: true, silent: true, timeoutMs: 5000
    });
    // getOrFetch 会在完整评论写入、失效或切换账号后丢弃旧批次的结果。
    for (const id of previewPostIds) {
      const key = keyFor(id, user);
      const pending = snapshots.getOrFetch(key, async () => {
        const { previews } = await request;
        if (!Array.isArray(previews)) throw new Error('Unsupported comment preview');
        const row = previews.find(item => item?.postId === id);
        if (user !== getOpenid() || !Array.isArray(row?.comments) || !!row.isAnonymous !== targets.get(id)) return null;
        return { ...row, anonymous: targets.get(id) };
      }, { ttlMs });
      pendingPreviews.set(key, pending);
    }
    await Promise.all(pendingPreviews.values());
  } catch (error) {
    nextBatchAt = Date.now() + (error?.result || error?.message === 'Unsupported comment preview' ? 300000 : 30000);
  } finally {
    pendingPreviews.clear();
  }
}
