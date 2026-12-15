import { shallowReactive } from 'vue';
import { captureFavoriteSession, knownFavoriteIds } from '@/cache/favorites.js';

// 保持分页数据为已确认状态。请求进行中只改变展示，失败时去掉遮盖即可恢复最新顺序。
const pending = shallowReactive(new Map());

function currentPage() {
  return typeof getCurrentPages === 'function' ? getCurrentPages().slice(-1)[0] : null;
}

export function beginFavoriteChange(action, { postId, folderId, favoriteId }) {
  const session = captureFavoriteSession();
  if (!session.userId || !postId || !(action === 'add' ? folderId : favoriteId)) return null;
  const key = JSON.stringify([session.userId, action, action === 'add' ? [postId, folderId] : favoriteId]);
  if (pending.get(key)?.session.isCurrent()) return null;

  const page = currentPage();
  const change = { session, action, postId, favoriteId };
  pending.set(key, change);
  return {
    isCurrent: session.isCurrent,
    canNotify: () => session.isCurrent() && currentPage() === page,
    finish() {
      if (pending.get(key) === change) pending.delete(key);
    }
  };
}

export function visibleFavoriteRows(rows) {
  const removed = new Set();
  for (const change of pending.values()) {
    if (change.action === 'remove' && change.session.isCurrent()) removed.add(change.favoriteId);
  }
  return removed.size ? rows.filter(row => !removed.has(row.favoriteId)) : rows;
}

export function favoriteActive(postId, fallback = false) {
  if (!postId) return false;
  const removed = new Set();
  for (const change of pending.values()) {
    if (change.postId !== postId || !change.session.isCurrent()) continue;
    if (change.action === 'add') return true;
    removed.add(change.favoriteId);
  }
  return (!removed.size && !!fallback) || knownFavoriteIds(postId).some(id => !removed.has(id));
}
