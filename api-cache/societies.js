import { cloudCall } from '@/utils/cloudCall.js';
import { unwrapResult } from './_shared/cloud-wrapper.js';
import { getCurrentUserId } from '@/utils/auth.js';
import { waitForLoginReady } from '@/utils/app-state.js';
import { requireLogin } from '@/utils/authHelper.js';
import fileUrlCache from '@/cache/core/file-url.js';
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import cacheManager from '@/cache/core/manager.js';

// 诗社和发布分包同时收到登录失效时，共用一个弹窗，只保留尚未完成的任务。
const prompts = cacheManager.namespace('societies:prompts', { persistent: false });
function promptLogin() {
  const pending = prompts.get('login');
  if (pending) return pending;
  const task = requireLogin({ content: '需要登录后才能使用诗社功能' }).finally(() => {
    if (prompts.get('login') === task) prompts.delete('login');
  });
  prompts.set('login', task);
  return task;
}

async function hydrate(result) {
  const entries = [result.society, ...(result.societies || []), result.profile, ...(result.members || []), ...(result.managers || []), ...(result.applications || []), ...(result.requests || []), ...(result.hosts || []), ...(result.records || [])].filter(Boolean);
  const ids = [...new Set(entries.map(row => row.avatarUrl).filter(url => typeof url === 'string' && url.startsWith('cloud://')))];
  if (ids.length) {
    const urls = await fileUrlCache.getTempUrls(ids);
    entries.forEach(row => { if (urls[row.avatarUrl]) { row.avatarFileId = row.avatarUrl; row.avatarUrl = urls[row.avatarUrl]; } });
  }
  const media = [...(result.events || []), ...(result.calls || []), ...(result.records || []), ...(result.item ? [result.item, ...(result.item.guests || [])] : [])];
  const mediaIds = [...new Set(media.flatMap(row => [row.coverImage, row.avatarUrl]).filter(url => typeof url === 'string' && url.startsWith('cloud://')))];
  if (mediaIds.length) { const urls = await fileUrlCache.getTempUrls(mediaIds); media.forEach(row => { for (const key of ['coverImage', 'avatarUrl']) if (urls[row[key]]) { row[key + 'FileId'] = row[key]; row[key] = urls[row[key]]; } }); }
  const notices = (result.notifications || []).filter(row => typeof row.societyAvatar === 'string' && row.societyAvatar.startsWith('cloud://'));
  const noticeAvatars = [...new Set(notices.map(row => row.societyAvatar))];
  if (noticeAvatars.length) {
    const urls = await fileUrlCache.getTempUrls(noticeAvatars);
    notices.forEach(row => { if (urls[row.societyAvatar]) { row.societyAvatarFileId = row.societyAvatar; row.societyAvatar = urls[row.societyAvatar]; } });
  }
  await hydrateTempUrls(result.works || []);
  await hydrateTempUrls(result.events || []);
  await hydrateTempUrls(result.calls || []);
  if (result.item) {
    await hydrateTempUrls([result.item]);
    const avatar = result.item.societyAvatar;
    if (typeof avatar === 'string' && avatar.startsWith('cloud://')) {
      const urls = await fileUrlCache.getTempUrls([avatar]);
      result.item.societyAvatar = urls[avatar] || avatar;
    }
  }
  return result;
}

// 与 societyManager 的公开操作一致。访客的微信 openid 可能与退出前相同。
const publicActions = new Set(['home', 'list', 'detail', 'profile', 'opportunity', 'publicMembers',
  'memberDirectory', 'callList', 'societyWorks', 'societyContent']);

// Personal data is deliberately not persisted in the shared list cache.
export async function societyRequest(action, payload = {}, context, { showLoginPrompt = true } = {}) {
  if (!getCurrentUserId()) await waitForLoginReady();
  const actor = getCurrentUserId();
  if (!actor && !publicActions.has(action)) {
    if (showLoginPrompt) promptLogin().catch(() => {});
    throw Object.assign(new Error('请先登录'), { code: 'AUTH_REQUIRED' });
  }
  // reviewJoin is idempotent for the same request revision and decision. A lost
  // response or transient service failure can therefore be retried once safely.
  const attempts = action === 'reviewJoin' ? 2 : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response;
    try {
      response = await cloudCall('societyManager', { ...payload, action },
        { context, pageTag: `societies:${action}`, requireAuth: false, timeoutMs: ['saveContent', 'updateSociety'].includes(action) ? 310000 : undefined, silent: true });
    } catch (cause) {
      // Never surface SDK messages, which may include request details.
      const code = /^[A-Z][A-Z0-9_]{1,47}$/.test(cause?.code || '') ? cause.code : 'CLOUD_CALL_FAILED';
      const failure = new Error(`诗社服务调用失败（${code}）`);
      failure.code = code;
      if (actor !== getCurrentUserId()) throw new Error('账号已切换，请刷新页面');
      if (attempt < attempts && !['NO_OPENID', 'TCB_AUTH_FAILED'].includes(code)) continue;
      throw failure;
    }
    if (actor !== getCurrentUserId()) throw new Error('账号已切换，请刷新页面');
    try {
      const result = unwrapResult(response, '诗社服务暂时不可用，请稍后重试');
      const hydrated = await hydrate(result);
      if (actor !== getCurrentUserId()) throw new Error('账号已切换，请刷新页面');
      return hydrated;
    } catch (error) {
      error.code = error.result?.code || error.code;
      if (error.result) console.warn(`[societies:${action}] service rejected request: ${error.code || 'UNKNOWN'}`);
      if (attempt < attempts && error.code === 'SERVICE_ERROR') continue;
      if (error.code === 'AUTH_REQUIRED' && showLoginPrompt) promptLogin().catch(() => {});
      if (error.code === 'SERVICE_ERROR') error.message = `诗社服务处理失败（${error.code}）`;
      throw error;
    }
  }
}

export async function societyFileUrls(fileIds = []) { return fileUrlCache.getTempUrls(fileIds); }
