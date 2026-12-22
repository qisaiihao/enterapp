import cacheManager from '@/cache/core/manager';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';
import { getOpenid } from '@/utils/app-state.js';

// 关注用户列表：TTL 5分钟 + SWR 2分钟
const TTL_MS = 5 * 60 * 1000;
const SWR_MS = 2 * 60 * 1000;

// 使用独立的 following:users 命名空间
const ns = cacheManager.namespace('following:users', { persistent: true, maxItems: 32 });

/**
 * 获取关注用户列表（按最近发帖时间排序）
 * @param {Object} options
 * @param {number} options.limit - 最大数量
 * @param {Object} options.context - 页面上下文
 * @param {boolean} options.forceRefresh - 是否强制刷新
 * @param {Function} options.onBackgroundUpdate - SWR后台更新回调
 */
export async function getFollowingUsers({
  limit = 50,
  context,
  forceRefresh = false,
  onBackgroundUpdate
} = {}) {
  const viewer = getOpenid();
  if (!viewer) return [];
  const key = `user:${viewer}:limit:${limit}`;
  if (forceRefresh) ns.delete(key);
  const list = await ns.getOrFetch(key, async () => {
    const result = await callCloudAndUnwrap(
      'getFollowingUsersWithUpdate', { limit },
      { pageTag: 'following', context, requireAuth: true },
      '获取关注用户列表失败'
    );
    if (viewer !== getOpenid()) throw new Error('关注列表账号已切换');
    return result.users || [];
  }, {
    ttlMs: TTL_MS, swrMs: SWR_MS,
    onBackgroundUpdate: users => {
      if (viewer === getOpenid() && onBackgroundUpdate) onBackgroundUpdate(users);
    }
  });
  return viewer === getOpenid() ? list : [];
}

/**
 * 清除关注用户列表缓存
 */
export function invalidateFollowingUsers() {
  ns.clear();
  console.log('🔍 [following-users] 清除所有缓存');
}

export default {
  getFollowingUsers,
  invalidateFollowingUsers
};
