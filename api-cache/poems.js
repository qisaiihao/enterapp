import cacheManager from '@/cache/core/manager.js';
import { buildCacheKey } from './cache-key-builder.js';
import { getPostList } from './post-list.js';
import { readFollowingPage, invalidateFollowingPage } from '@/api-cache/following-page.js';
import { filterExpiredPublicPosts } from '@/utils/postVisibility.js';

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

const followingNs = cacheManager.namespace('poems:following', { persistent: true, maxItems: 128 });

function getFollowingPoems(options) {
  return readFollowingPage(followingNs, true, options);
}

function invalidateFollowingPoems(options) {
  invalidateFollowingPage(followingNs, options);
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
