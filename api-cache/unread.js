import cacheManager from '@/cache/core/manager';
import { emitUnreadChanged } from '@/utils/events.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';

const ns = cacheManager.namespace('unread', { persistent: false, maxItems: 64 });
const KEY = 'count';

export async function getUnreadCount(context) {
  return ns.getOrFetch(
    KEY,
    async () => {
      const result = await callCloudAndUnwrap(
        'getUnreadMessageCount',
        {},
        { pageTag: 'unread', context, injectOpenId: true, silent: true },
        '获取未读数失败'
      );
      return result.count || 0;
    },
    { ttlMs: 30 * 1000, swrMs: 30 * 1000 }
  );
}

export function invalidateUnread({ refresh = true } = {}) {
  ns.delete(KEY);
  // 消息页和反馈页共享角标的账号校验与在途任务。
  if (refresh) emitUnreadChanged({ refresh: true });
}

export function updateUnreadCache(next) {
  try {
    if (typeof next === 'function') {
      ns.update(KEY, (v) => {
        const base = typeof v === 'number' ? v : 0;
        let n = next(base);
        n = typeof n === 'number' ? n : base;
        if (n < 0) n = 0;
        return n | 0;
      });
      return;
    }
    if (typeof next === 'number') {
      const n = next < 0 ? 0 : (next | 0);
      ns.set(KEY, n, { ttlMs: 30 * 1000 });
    }
  } catch (_) {}
}

export function getCachedUnreadCount() {
  const v = ns.get(KEY);
  return typeof v === 'number' ? v : 0;
}
