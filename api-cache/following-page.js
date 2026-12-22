import { getOpenid } from '@/utils/app-state.js';
import { cloudCall } from '@/utils/cloudCall.js';
import { withFeedTimeout } from '@/utils/asyncTimeout.js';
import { filterExpiredPublicPosts } from '@/utils/postVisibility.js';

function pagePrefix(page, pageSize) {
  return `page:${page}:size:${pageSize}:viewer:${getOpenid()}:`;
}

// 主页和诗歌广场各有独立命名空间，缓存一页时同时保存服务端的下一页判断。
export async function readFollowingPage(ns, poems, {
  page = 0, pageSize = 10, context, forceRefresh = false, onBackgroundUpdate, filterByUserId,
  preload = false, onSource
} = {}) {
  const viewer = getOpenid();
  const firstPage = !poems && page === 0 && !filterByUserId;
  const visited = 'visited:' + viewer;
  // 只有实际读过关注首页的账号才预取。预取本身不延长使用记录。
  if (preload && (!viewer || !firstPage || !ns.get(visited))) return;
  const key = pagePrefix(page, pageSize) + (filterByUserId || '');
  if (forceRefresh && page === 0) ns.delete(key);
  const visible = data => ({ posts: filterExpiredPublicPosts(data.posts), hasMore: data.hasMore });
  const data = await ns.getOrFetch(key, async () => {
    if (viewer !== getOpenid()) return { posts: [], hasMore: false };
    const version = ns.getVersion(key);
    const response = await withFeedTimeout(cloudCall('getFollowingPosts', {
      skip: page * pageSize, limit: pageSize, includeTotal: false,
      ...(poems ? { isPoem: true, isOriginal: true, excludeAnonymous: true } : {}),
      ...(filterByUserId ? { filterByUserId } : {})
    }, {
      pageTag: poems ? 'poems' : 'following', context, requireAuth: true, deferPostImages: true, silent: true
    }));
    if (viewer !== getOpenid() || version !== ns.getVersion(key)) {
      return { posts: [], hasMore: false };
    }
    const result = response?.result;
    if (!result?.success) throw new Error(result?.error?.message || result?.message || '加载关注内容失败');
    return { posts: result.posts || [], hasMore: result.hasMore === true };
  }, {
    ttlMs: poems ? 75000 : 60000, swrMs: 30000, onSource,
    onBackgroundUpdate: onBackgroundUpdate && (next => {
      if (viewer === getOpenid()) return onBackgroundUpdate(visible(next));
    })
  });
  if (viewer !== getOpenid()) return { posts: [], hasMore: false };
  const result = visible(data);
  if (firstPage && viewer && !preload) {
    if (result.posts.length) ns.set(visited, true, { ttlMs: 7 * 86400000 });
    else ns.delete(visited);
  }
  return result;
}

export function invalidateFollowingPage(ns, { page, pageSize = 10 } = {}) {
  if (typeof page !== 'number') return ns.clear();
  const prefix = pagePrefix(page, pageSize);
  for (const key of ns.keys()) if (key.startsWith(prefix)) ns.delete(key);
}
