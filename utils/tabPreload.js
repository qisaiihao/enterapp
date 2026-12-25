import { getPoetList } from '@/api-cache/poet.js';
import { getMountainPoems } from '@/api-cache/poems.js';
import { getHomePosts } from '@/api-cache/home-posts.js';
import { getOpenid } from '@/utils/app-state.js';
import { warmPoetAvatars } from '@/utils/poetAvatarPreload.js';
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import { withTimeout } from '@/utils/asyncTimeout.js';

let scheduled = false;
const REQUEST_TIMEOUT_MS = 8000;

async function runBackgroundPreload(account) {
  const isCurrent = () => getOpenid() === account;
  const options = { silent: true, timeoutMs: REQUEST_TIMEOUT_MS };
  if (!isCurrent()) return;
  async function preload(load, warm) {
    if (!isCurrent()) return;
    try {
      const data = await withTimeout(load(), REQUEST_TIMEOUT_MS);
      if (isCurrent()) await withTimeout(warm(data), REQUEST_TIMEOUT_MS);
    } catch (_) {
      // 后台预热失败时由对应页面正常加载。
    }
  }
  // 只预热地址缓存，不改写持久列表。
  const warmPosts = posts => hydrateTempUrls(posts.filter(Boolean).map(post => ({ ...post })));
  let normalOnly = false;
  try { normalOnly = uni.getStorageSync('homeShowNormalPostsOnly') === true; } catch (_) {}
  const firstPage = { page: 0, pageSize: 10, ...options };
  // 三组数据互不依赖，慢请求不应推迟其他标签页的首批预取。
  await Promise.all([
    preload(() => getPoetList({ limit: 50, ...options }), poets => warmPoetAvatars(poets, isCurrent)),
    preload(() => getMountainPoems(firstPage), warmPosts),
    preload(() => getHomePosts({ ...firstPage,
      ...(normalOnly ? { isPoem: false, isDiscussion: false } : {}) }), warmPosts)
  ]);
}

/** 广场首屏加载结束后调用。只调度，不返回需要页面等待的 Promise。 */
export function scheduleTabPreload() {
  if (scheduled) return;
  const account = getOpenid();
  if (!account) return;
  scheduled = true;
  // 留出首帧渲染时间；不持有页面实例，切换页面后仍可继续。
  setTimeout(() => { runBackgroundPreload(account).catch(() => {}); }, 800);
}
