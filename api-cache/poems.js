import cacheManager from '@/cache/core/manager.js';
import { buildCacheKey } from './cache-key-builder.js';
import { cloudCall } from '@/utils/cloudCall.js';
import { getPostList } from './post-list.js';
import { withFeedTimeout } from '@/utils/asyncTimeout.js';
import { filterExpiredPublicPosts } from '@/utils/postVisibility.js';

// 诗歌相关API缓存：TTL 75s + SWR 30s (诗歌更新频率适中)
const TTL_MS = 75 * 1000;
const SWR_MS = 30 * 1000;
export const ORIGINAL_POEMS_PAGE_SIZE = 10;

// 开屏和广场使用完全相同的分页参数与缓存键。
export function peekOriginalPoems() {
  const key = buildCacheKey({ page: 0, pageSize: ORIGINAL_POEMS_PAGE_SIZE, isPoem: true, isOriginal: true });
  return filterExpiredPublicPosts(cacheManager.namespace('posts:list', { persistent: true, maxItems: 256 }).get(key, { requireTtl: true }));
}

export function getOriginalPoemsVersion() {
  const key = buildCacheKey({ page: 0, pageSize: ORIGINAL_POEMS_PAGE_SIZE, isPoem: true, isOriginal: true });
  return cacheManager.namespace('posts:list', { persistent: true, maxItems: 256 }).getVersion(key);
}

export function peekMountainPoems({ pageSize = 10, filterByPoet } = {}) {
  const key = buildCacheKey({ page: 0, pageSize, isPoem: true, isOriginal: false, excludeAnonymous: true })
    + (filterByPoet ? `:author:${filterByPoet}` : '');
  return filterExpiredPublicPosts(cacheManager.namespace('posts:list', { persistent: true, maxItems: 256 }).get(key, { requireTtl: true }));
}

// 使用独立的 poems:following 命名空间
const followingNs = cacheManager.namespace('poems:following', { persistent: true, maxItems: 128 });

/**
 * 获取关注用户的诗歌帖子列表
 * @param {Object} options
 * @param {number} options.page - 页码，从0开始
 * @param {number} options.pageSize - 每页数量
 * @param {Object} options.context - 页面上下文
 * @param {boolean} options.forceRefresh - 是否强制刷新（跳过缓存）
 * @param {Function} options.onBackgroundUpdate - SWR后台更新完成回调
 * @param {string} options.filterByUserId - 筛选特定用户的诗歌
 */
async function getFollowingPoems({
  page = 0,
  pageSize = 10,
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  filterByUserId
} = {}) {
  // 构建缓存键（添加用户筛选）
  const userSuffix = filterByUserId ? `:user:${filterByUserId}` : '';
  const key = buildCacheKey({ page, pageSize }) + userSuffix;

  // 强刷也走同一缓存句柄，取消关注或切换账号时才能阻止迟到的旧请求重新写入。
  if (forceRefresh && page === 0) followingNs.delete(key);
  return followingNs.getOrFetch(
    key,
    async () => {
      console.log('🔍 [poems] 缓存未命中，调用云函数 - key:', key);
      const cloudParams = {
        skip: page * pageSize,
        limit: pageSize,
        excludeAnonymous: true,
        isPoem: true,
        isOriginal: true
      };
      if (filterByUserId) {
        cloudParams.filterByUserId = filterByUserId;
      }
      const res = await withFeedTimeout(cloudCall(
        'getFollowingPosts',
        cloudParams,
        { pageTag: 'poems', context, requireAuth: true, deferPostImages: true, silent: true }
      ));
      console.log('🔍 [poems] 云函数返回 - success:', res?.result?.success, 'posts数量:', res?.result?.posts?.length);
      if (res && res.result && res.result.success) {
        return res.result.posts || [];
      }
      throw new Error(res?.result?.error?.message || res?.result?.message || '加载关注诗歌失败');
    },
    { 
      ttlMs: TTL_MS, 
      swrMs: SWR_MS,
      onBackgroundUpdate
    }
  ).then(filterExpiredPublicPosts);
}

/**
 * 清除关注用户诗歌缓存
 * @param {Object} options
 * @param {number} options.page - 页码，如果指定则只清除该页的缓存
 * @param {number} options.pageSize - 每页数量
 */
function invalidateFollowingPoems({ page, pageSize = 10 } = {}) {
  if (typeof page === 'number') {
    // 清除特定页的缓存
    const key = buildCacheKey({ page, pageSize });
    followingNs.delete(key);
    console.log(`🔍 [poems] 清除关注诗歌缓存 - key: ${key}`);
  } else {
    // 清除所有缓存
    followingNs.clear();
    console.log(`🔍 [poems] 清除所有关注诗歌缓存`);
  }
}

/**
 * 获取原创诗歌（默认按时间倒序，或全随机抽取）
 * 使用通用的 post-list 缓存，但提供更语义化的接口
 * @param {Object} options
 * @param {number} options.page - 页码，从0开始
 * @param {number} options.pageSize - 每页数量
 * @param {boolean} options.randomPoems - 全随机抽取
 * @param {Object} options.context - 页面上下文
 * @param {boolean} options.forceRefresh - 是否强制刷新（跳过缓存）
 * @param {Function} options.onBackgroundUpdate - SWR后台更新完成回调
 */
async function getOriginalPoems({
  page = 0,
  pageSize = ORIGINAL_POEMS_PAGE_SIZE,
  randomPoems = false,
  excludePostIds = [],
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  timeoutMs,
  silent
} = {}) {
  return getPostList({
    page,
    pageSize,
    isPoem: true,
    isOriginal: true,
    randomPoems,
    ...(randomPoems ? { excludePostIds } : {}),
    context,
    forceRefresh,
    onBackgroundUpdate,
    timeoutMs,
    silent
  });
}

/**
 * 获取山诗（非原创诗歌）
 * 使用通用的 post-list 缓存，但提供更语义化的接口
 * @param {Object} options
 * @param {number} options.page - 页码，从0开始
 * @param {number} options.pageSize - 每页数量
 * @param {Object} options.context - 页面上下文
 * @param {boolean} options.forceRefresh - 是否强制刷新（跳过缓存）
 * @param {Function} options.onBackgroundUpdate - SWR后台更新完成回调
 * @param {string} options.filterByPoet - 按诗人筛选
 */
async function getMountainPoems({
  page = 0,
  pageSize = 10,
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  filterByPoet,
  timeoutMs,
  silent
} = {}) {
  return getPostList({
    page,
    pageSize,
    isPoem: true,
    isOriginal: false,
    excludeAnonymous: true,
    author: filterByPoet,
    context,
    forceRefresh,
    onBackgroundUpdate,
    timeoutMs,
    silent
  });
}

export {
  getFollowingPoems,
  invalidateFollowingPoems,
  getOriginalPoems,
  getMountainPoems
};

export default {
  ORIGINAL_POEMS_PAGE_SIZE,
  peekOriginalPoems,
  getOriginalPoemsVersion,
  peekMountainPoems,
  getFollowingPoems,
  invalidateFollowingPoems,
  getOriginalPoems,
  getMountainPoems
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ORIGINAL_POEMS_PAGE_SIZE,
    peekOriginalPoems,
    getOriginalPoemsVersion,
    peekMountainPoems,
    getFollowingPoems,
    invalidateFollowingPoems,
    getOriginalPoems,
    getMountainPoems
  };
}
