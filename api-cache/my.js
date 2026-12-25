import cacheManager from '@/cache/core/manager.js';
import fileUrlCache from '@/_utils/file-url-cache';
import { normalizeAppBackgroundMode } from '@/utils/appBackground.js';
import { getOpenid } from '@/utils/app-state.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';
import { captureFavoriteRead, staleFavoriteError, rememberFavoriteRows } from '@/cache/favorites.js';
import avatarCache from '@/cache/stores/avatar.js';
import { withTimeout } from '@/utils/asyncTimeout.js';

// 我的资料缓存
const nsMyInfo = cacheManager.namespace('me:info', { persistent: true, maxItems: 8 });
const PROFILE_TTL_MS = 30 * 60 * 1000;
const PROFILE_SWR_MS = 5 * 60 * 1000;
// 展示快照与网络缓存分开：刷新失败仍可先显示上次成功的数据。
const nsProfileDisplay = cacheManager.namespace('me:display:v1', { persistent: true, maxItems: 40 });
const nsFollowerCount = cacheManager.namespace('me:followers', { persistent: true, maxItems: 8 });
const DISPLAY_TTL_MS = 24 * 60 * 60 * 1000;
const FOLLOWER_TTL_MS = 60 * 1000;
let infoRevision = 0;
let postsRevision = 0;
let followerRevision = 0;
let profilePreload = null;

export function isMyProfilePreloading(pageSize) {
  return !!profilePreload && profilePreload.userId === getOpenid() && profilePreload.pageSize === pageSize &&
    profilePreload.infoRevision === infoRevision && profilePreload.postsRevision === postsRevision;
}

// 仅在已登录用户首次点击「我」时启动，用与页面相同的首批请求同时填充两份缓存。
export async function prefetchMyProfile(context, pageSize = 5) {
  const userId = getOpenid();
  if (!userId || isMyProfilePreloading(pageSize)) return;
  const { refreshedAt } = getCachedMyProfile({ pageSize });
  if (refreshedAt && Date.now() - refreshedAt < 60000) return;
  const firstPage = { preload: true };
  const posts = getMyPosts({ pageSize, context, firstPage, forceRefresh: true });
  const header = getMyInfo(context, { firstPage, forceRefresh: true });
  const task = { userId, pageSize, infoRevision, postsRevision };
  profilePreload = task;
  try {
    await Promise.all([posts, header]);
  } finally {
    if (profilePreload === task) profilePreload = null;
  }
}

function displayKey(kind, userId, pageSize = 10, originalOnly = false) {
  return `${kind}:user:${userId}${kind === 'posts' ? `:size:${pageSize}:original:${originalOnly ? 1 : 0}` : ''}`;
}

export function getCachedMyProfile({ pageSize = 10, originalOnly = false } = {}) {
  const userId = getOpenid();
  if (!userId) return {};
  const headerKey = displayKey('header', userId);
  const header = nsProfileDisplay.get(headerKey);
  if (header?.value && 'password' in header.value) {
    delete header.value.password;
    nsProfileDisplay.update(headerKey, () => header);
  }
  const posts = nsProfileDisplay.get(displayKey('posts', userId, pageSize, originalOnly));
  const followers = nsProfileDisplay.get(displayKey('followers', userId));
  return {
    userId,
    userInfo: header && header.userId === userId ? header.value : undefined,
    posts: posts && posts.userId === userId ? posts.value : undefined,
    followerCount: followers && followers.userId === userId ? followers.value : undefined,
    refreshedAt: header && posts && header.userId === userId && posts.userId === userId
      ? Math.min(header.fetchedAt, posts.fetchedAt) : 0
  };
}

function rememberProfileDisplay(kind, userId, value, pageSize, originalOnly) {
  if (!userId || userId !== getOpenid()) return;
  nsProfileDisplay.set(displayKey(kind, userId, pageSize, originalOnly), {
    userId, value, fetchedAt: Date.now()
  }, { ttlMs: DISPLAY_TTL_MS });
}

export async function getMyInfo(context, { forceRefresh = false, firstPage } = {}) {
  const userId = getOpenid();
  const key = `user:${userId}`;
  if (forceRefresh) {
    infoRevision += 1;
    nsMyInfo.delete(key);
  }
  const revision = infoRevision;
  let fetched = false;
  const user = await nsMyInfo.getOrFetch(
    key,
    async () => {
      const result = await (firstPage?.request || callCloudAndUnwrap(
        'getMyProfileData',
        { onlyProfile: true, ...(userId ? { openid: userId } : {}) },
        { pageTag: 'me:info', context, injectOpenId: true },
        '获取个人资料失败'
      ));
      let user = { ...(result.userInfo || result.profile || result.data || {}), ...(userId ? { _openid: userId } : {}) };

      delete user.password;
      // 同一轮交给文件缓存合批，头像与背景互不等待，单张失败保留原值。
      await Promise.all(['avatarUrl', 'appBackgroundUrl'].map(async field => {
        const id = user[field];
        if (typeof id !== 'string' || !id.startsWith('cloud://')) return;
        try {
          const url = await fileUrlCache.getTempUrl(id);
          const ver = field === 'avatarUrl' && (user.updatedAt || user.updateTime || user._updateTime);
          user[field] = ver ? `${url}?v=${encodeURIComponent(ver)}` : url;
        } catch (_) {}
      }));

      if (user) {
        user.appBackgroundMode = normalizeAppBackgroundMode(user.appBackgroundMode, user.appBackgroundUrl);
      }

      if (userId !== getOpenid()) throw new Error('个人资料账号已切换');
      fetched = true;
      return user;
    },
    { ttlMs: PROFILE_TTL_MS, swrMs: PROFILE_SWR_MS }
  );
  if (userId !== getOpenid()) throw new Error('个人资料账号已切换');
  if (user && 'password' in user) {
    delete user.password;
    nsMyInfo.update(key, () => user);
  }
  // 必须在读取缓存/网络之后合并：包含返回主页 onShow 强刷和保存前的迟到响应。
  // 云文件链接按文件 ID 复用，不为头像再次查询用户资料。
  while (userId && userId === getOpenid()) {
    const saved = avatarCache.getSavedAvatar(userId);
    if (!saved) break;
    const avatarFileID = saved.avatarUrl.startsWith('cloud://') ? saved.avatarUrl : '';
    let avatarUrl = saved.avatarUrl;
    try { if (avatarFileID) avatarUrl = await fileUrlCache.getTempUrl(avatarFileID); } catch (_) {}
    if (saved !== avatarCache.getSavedAvatar(userId)) continue;
    if (userId !== getOpenid()) break;
    // 同步修正已读取的缓存，确认记录过期后也不能重新读出此前缓存的旧头像。
    nsMyInfo.update(key, cached => ({ ...cached, avatarFileID, avatarUrl }));
    const confirmedUser = { ...user, avatarFileID, avatarUrl };
    if (fetched && revision === infoRevision) rememberProfileDisplay('header', userId, confirmedUser);
    return confirmedUser;
  }
  if (fetched && revision === infoRevision) rememberProfileDisplay('header', userId, user);
  return user;
}

export function invalidateMyInfo() {
  infoRevision += 1;
  nsMyInfo.delete('me');
  const userId = getOpenid();
  nsMyInfo.delete(`user:${userId}`);
  nsProfileDisplay.delete(displayKey('header', userId));
}

export async function getMyFollowerCount(context, { forceRefresh = false } = {}) {
  const userId = getOpenid();
  if (!userId) throw new Error('无法获取用户openid');
  const key = `user:${userId}`;
  if (forceRefresh) {
    followerRevision += 1;
    nsFollowerCount.delete(key);
  }
  const revision = followerRevision;
  return nsFollowerCount.getOrFetch(key, async () => {
    const result = await callCloudAndUnwrap('follow', {
      action: 'getFollowCounts', openid: userId
    }, { pageTag: 'profile:follower-count', context, requireAuth: true }, '获取粉丝数量失败');
    if (userId !== getOpenid()) throw new Error('粉丝数量账号已切换');
    const total = typeof result.followerCount === 'number' ? result.followerCount : 0;
    if (revision === followerRevision) rememberProfileDisplay('followers', userId, total);
    return total;
  }, { ttlMs: FOLLOWER_TTL_MS });
}

// 我的帖子分页：按账号、分页和原创筛选隔离，缓存 60 秒；主动刷新跳过缓存。
function nsMyPosts() {
  return cacheManager.namespace('me:posts', { persistent: true, maxItems: 200 });
}

export async function getMyPosts({ page = 0, pageSize = 10, originalOnly = false, context, forceRefresh = false, firstPage }) {
  const openid = getOpenid();
  if (forceRefresh) postsRevision += 1;
  const revision = postsRevision;
  const fetchPosts = async () => {
    const preload = firstPage?.preload;
    const cloudRequest = callCloudAndUnwrap(
      'getMyProfileData',
      { skip: page * pageSize, limit: pageSize, originalOnly, ...(openid ? { openid } : {}) },
      { pageTag: 'me:posts', context, injectOpenId: true, ...(preload ? { silent: true, timeoutMs: 8000 } : {}) },
      '获取我的帖子失败'
    );
    const request = preload ? withTimeout(cloudRequest, 8000) : cloudRequest;
    if (firstPage) firstPage.request = request;
    const result = await request;
    if (openid !== getOpenid()) throw new Error('帖子账号已切换');
    const posts = result.posts || [];
    if (page === 0 && revision === postsRevision) rememberProfileDisplay('posts', openid, posts, pageSize, originalOnly);
    return posts;
  };
  // 身份未就绪时不建立可被其他账号复用的缓存。
  if (!openid) return fetchPosts();
  const ns = nsMyPosts();
  const key = `page:${page}:size:${pageSize}:user:${openid}:original:${originalOnly ? 1 : 0}`;
  if (forceRefresh) ns.delete(key);
  return ns.getOrFetch(key, fetchPosts, { ttlMs: 60 * 1000 });
}

export function invalidateMyPosts(page, pageSize = 10) {
  postsRevision += 1;
  const ns = nsMyPosts();
  const userId = getOpenid();
  if (typeof page !== 'number' || page === 0) {
    nsProfileDisplay.keys().filter(key => key.startsWith(`posts:user:${userId}:`)).forEach(key => nsProfileDisplay.delete(key));
  }
  if (typeof page === 'number') {
    const prefix = `page:${page}:size:${pageSize}`;
    ns.keys().filter(key => key === prefix || key.startsWith(`${prefix}:`)).forEach(key => ns.delete(key));
    return;
  }
  ns.clear();
}

// 我的收藏分页
function nsFavorites() {
  return cacheManager.namespace('me:favorites', { persistent: true, maxItems: 200 });
}

export async function getMyFavorites({ page = 0, pageSize = 10, context }) {
  const ns = nsFavorites();
  const userId = getOpenid();
  const current = captureFavoriteRead();
  const key = `user:${userId}:page:${page}:size:${pageSize}`;
  const favorites = await ns.getOrFetch(
    key,
    async () => {
      const result = await callCloudAndUnwrap(
        'getMyProfileData',
        {
          action: 'getAllFavorites',
          skip: page * pageSize,
          limit: pageSize
        },
        { pageTag: 'me:favorites', context, injectOpenId: true },
        '获取收藏失败'
      );
      return result.favorites || [];
    },
    { ttlMs: 60 * 1000, swrMs: 0 }
  );
  if (!current()) throw staleFavoriteError();
  rememberFavoriteRows(favorites);
  return favorites;
}

export function invalidateMyFavorites(page, pageSize = 10) {
  const ns = nsFavorites();
  if (typeof page === 'number') {
    ns.delete(`user:${getOpenid()}:page:${page}:size:${pageSize}`);
    return;
  }
  ns.clear();
}
