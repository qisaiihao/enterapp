import cacheManager from '@/cache/core/manager.js';
import { buildCacheKey } from './cache-key-builder.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';
import { withFeedTimeout } from '@/utils/asyncTimeout.js';
import { filterExpiredPublicPosts } from '@/utils/postVisibility.js';

// 通用帖子列表缓存：TTL 90s + SWR 45s
const TTL_MS = 90 * 1000;
const SWR_MS = 45 * 1000;

const ns = cacheManager.namespace('posts:list', { persistent: true, maxItems: 256 });

function buildCloudParams({ page, pageSize, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous, author, randomPoems, excludePostIds }) {
  return {
    skip: page * pageSize,
    limit: pageSize,
    isPoem,
    isOriginal,
    isDiscussion,
    tag,
    excludeAnonymous,
    author,
    ...(randomPoems ? { randomPoems: true, excludePostIds: excludePostIds || [] } : {})
  };
}

/**
 * 获取帖子列表（带缓存）
 */
export async function getPostList({
  page = 0,
  pageSize = 10,
  isPoem,
  isOriginal,
  isDiscussion,
  tag,
  excludeAnonymous,
  author,
  randomPoems = false,
  excludePostIds,
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  timeoutMs,
  silent = isPoem === true
} = {}) {
  const fetchPosts = async () => {
    const result = await withFeedTimeout(callCloudAndUnwrap(
      'getPostList',
      buildCloudParams({ page, pageSize, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous, author, randomPoems, excludePostIds }),
      { pageTag: 'post-list', context, timeoutMs, silent, deferPostImages: isPoem === true },
      '加载帖子失败'
    ), timeoutMs);
    return result.posts || [];
  };

  if (randomPoems) return filterExpiredPublicPosts(await fetchPosts());

  const authorSuffix = author ? `:author:${author}` : '';
  const key = buildCacheKey({ page, pageSize, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous }) + authorSuffix;
  if (forceRefresh && page === 0) ns.delete(key);

  return ns.getOrFetch(
    key,
    fetchPosts,
    {
      ttlMs: TTL_MS,
      swrMs: SWR_MS,
      requireTtl: true,
      onBackgroundUpdate
    }
  ).then(filterExpiredPublicPosts);
}

/**
 * 清除帖子列表缓存
 */
export function invalidatePostList({ page, pageSize = 10, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous } = {}) {
  if (typeof page === 'number') {
    const key = buildCacheKey({ page, pageSize, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous });
    ns.delete(key);
    return;
  }

  const prefix = buildCacheKey({ page: 0, pageSize, isPoem, isOriginal, isDiscussion, tag, excludeAnonymous });
  const prefixWithoutPage = prefix.replace(/^page:\d+:size:/, '');
  const keys = ns.keys();
  keys.forEach((k) => {
    if (k.includes(prefixWithoutPage)) {
      ns.delete(k);
    }
  });
}

/**
 * 清除所有帖子列表缓存
 */
export function invalidateAllPostList() {
  ns.clear();
}
