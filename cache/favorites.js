import cacheManager from './core/manager.js';
import { getActiveAccountId, getOpenid } from '@/utils/app-state.js';

// 内存令牌随账号缓存一起清理，阻止 A -> B -> A 后的旧请求写回页面。
const state = cacheManager.namespace('favorites:state');
const records = cacheManager.namespace('favorites:records', { maxItems: 256 });
const recordKey = (userId, postId) => JSON.stringify([userId, postId]);
const recordTTL = { ttlMs: 5 * 60 * 1000 };

// 一篇帖子可以同时存在于多个收藏夹。只记住本次会话实际读到的记录。
export function knownFavoriteIds(postId, userId = getOpenid()) {
  return records.get(recordKey(userId, postId)) || [];
}

export function rememberFavoriteRows(rows, userId = getOpenid()) {
  if (!userId || !Array.isArray(rows)) return;
  for (const row of rows) {
    const postId = row?.postId || row?._id;
    if (!postId || !row.favoriteId) continue;
    const ids = knownFavoriteIds(postId, userId);
    if (!ids.includes(row.favoriteId)) records.set(recordKey(userId, postId), [...ids, row.favoriteId], recordTTL);
  }
}
function token(key) {
  let value = state.get(key);
  if (!value) { value = {}; state.set(key, value); }
  return value;
}

export function captureFavoriteSession() {
  const userId = getActiveAccountId();
  const session = token(`session:${userId}`);
  return { userId, isCurrent: () => getActiveAccountId() === userId && state.get(`session:${userId}`) === session };
}

export function captureFavoriteRead(userId = getOpenid() || '', scope = 'items') {
  const session = captureFavoriteSession();
  const key = `revision:${scope}:${userId}`;
  const revision = token(key);
  return () => session.isCurrent() && state.get(key) === revision;
}

export function staleFavoriteError() {
  const error = new Error('收藏数据已变化');
  error.code = 'FAVORITE_STALE';
  return error;
}

export function invalidateFavoriteCaches({ userId, postId, favoriteId, kind } = {}) {
  if (!userId) return;
  state.set(`revision:folders:${userId}`, {});
  if (kind === 'folder-created' || kind === 'folder-updated' || kind === 'folder-reordered') return;
  state.set(`revision:items:${userId}`, {});
  // 分页删除会移动后续页边界，因此该用户全部收藏页都失效。
  cacheManager.namespace(`userFavorites:${userId}`, { persistent: true }).clear();
  const mine = cacheManager.namespace('me:favorites', { persistent: true });
  mine.keys().forEach(key => {
    if (key.startsWith(`user:${userId}:`) || key.startsWith('page:')) mine.delete(key);
  });
  if (userId !== getOpenid()) return;
  if (kind === 'added') rememberFavoriteRows([{ postId, favoriteId }], userId);
  if (kind === 'removed' && postId) {
    records.set(recordKey(userId, postId), knownFavoriteIds(postId, userId).filter(id => id !== favoriteId), recordTTL);
  }
  if (kind === 'folder-deleted') records.clear();

  // 列表目前没有收藏状态查询。只失效实际带收藏状态的记录，不重拉整个首页。
  Object.keys(cacheManager.getStats()).filter(name => name.startsWith('posts:')).forEach(name => {
    const ns = cacheManager.namespace(name);
    ns.keys().forEach(key => {
      const value = ns.get(key);
      const rows = Array.isArray(value) ? value : [value && value.post];
      if (rows.some(post => post && (!postId || post._id === postId) && 'isFavorited' in post)) ns.delete(key);
      if (name === 'posts:detail') {
        let id = key;
        try { id = JSON.parse(key)[0]; } catch (_) {}
        if (!postId || id === postId) ns.delete(key);
      }
    });
  });
}
