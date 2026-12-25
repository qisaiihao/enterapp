import cacheManager from '@/cache/core/manager.js';
import { cloudCall } from '@/utils/cloudCall.js';
import { normalizeActivityNoticeLink } from '@/utils/activityNoticeLink.js';
import { withTimeout } from '@/utils/asyncTimeout.js';

const NOTICE_TTL_MS = 60 * 1000;
const NOTICE_SWR_MS = 30 * 1000;

const noticeNs = cacheManager.namespace('activities:notices', { persistent: true, maxItems: 16 });

function getSuccessResult(res) {
  const result = res && res.result ? res.result : null;
  if (!result || !result.success) return null;
  return result;
}

function normalizeNotice(item = {}) {
  const value = item.value || item._id || '';
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!value || !title) return null;
  return {
    value,
    kicker: item.kicker || '公告',
    title,
    summary: item.summary || '',
    mark: item.mark || '',
    image: item.image || '',
    linkUrl: normalizeActivityNoticeLink(item.linkUrl),
    tone: item.tone || 'default',
    sortWeight: Number(item.sortWeight) || 0
  };
}

async function fetchActivityNotices({ limit, context, silent, timeoutMs } = {}) {
  const request = cloudCall(
    'getRecentActivities',
    {
      noticeOnly: true,
      noticeLimit: limit
    },
    { pageTag: 'activities:notices', context, injectOpenId: false, silent, timeoutMs }
  );

  const res = timeoutMs ? await withTimeout(request, timeoutMs) : await request;
  const result = getSuccessResult(res);
  if (!result || !Array.isArray(result.notices)) throw new Error('加载活动公告失败');
  const notices = result.notices
    .map(normalizeNotice)
    .filter(Boolean);

  return { notices };
}

function noticeLimit(limit) {
  return Math.min(10, Math.max(1, Number(limit) || 6));
}

export function peekActivityNotices(limit = 6) {
  const cached = noticeNs.get(`limit:${noticeLimit(limit)}`, { requireTtl: true });
  return Array.isArray(cached?.notices) ? cached.notices : [];
}

export async function getActivityNotices({
  limit = 6,
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  silent = false,
  timeoutMs
} = {}) {
  const safeLimit = noticeLimit(limit);
  const key = `limit:${safeLimit}`;
  const fetcher = () => fetchActivityNotices({ limit: safeLimit, context, silent, timeoutMs });

  if (forceRefresh) {
    noticeNs.delete(key);
  }

  return noticeNs.getOrFetch(
    key,
    fetcher,
    {
      ttlMs: NOTICE_TTL_MS,
      swrMs: NOTICE_SWR_MS,
      onBackgroundUpdate
    }
  );
}

export function invalidateActivityNotices() {
  noticeNs.clear();
}

export default {
  getActivityNotices,
  invalidateActivityNotices
};
