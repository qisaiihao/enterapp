/**
 * 关注状态缓存存储
 * 
 * 命名空间: follow:<userId>
 * TTL: 1小时
 * 持久化: 是
 */
import cacheManager from '../core/manager';
import { cloudCall } from '@/utils/cloudCall.js';
import { getOpenid } from '@/utils/app-state.js';
import { createCachedBatchReader } from '../core/batch-reader.js';

const FOLLOW_TTL_MS = 60 * 60 * 1000; // 1小时
// 只在当前登录会话保存进行中的写入，退出账号时随缓存清空。
const changes = cacheManager.namespace('follow:pending');
const changeKey = (viewer, target) => JSON.stringify([viewer, target]);

function nsFollow(currentUserId) {
  return cacheManager.namespace(`follow:${currentUserId}`, { persistent: true, maxItems: 4000 });
}

class FollowCache {
  constructor() {
    this.reader = createCachedBatchReader({
      namespace: nsFollow,
      ttlMs: FOLLOW_TTL_MS,
      fetchBatch: async (ids, currentUserId) => {
        const single = ids.length === 1;
        const res = await this.callCloudFunction(single ? 'follow' : 'getBatchFollowStatus', single
          ? { action: 'checkFollow', targetOpenid: ids[0], openid: currentUserId }
          : { currentUserId, targetUserIds: ids, openid: currentUserId });
        if (!res.result?.success) throw new Error('获取关注状态失败');
        const statuses = single ? [{
          targetUserId: ids[0], isFollowing: res.result.isFollowing,
          isFollowedByAuthor: res.result.isFollower, isMutualFollow: res.result.isMutual
        }] : res.result.followStatuses;
        return Object.fromEntries((statuses || []).filter(status => ids.includes(status?.targetUserId)).map(status => [status.targetUserId, {
          isFollowing: !!status.isFollowing,
          isFollowedByAuthor: !!status.isFollowedByAuthor,
          isMutualFollow: !!status.isMutualFollow,
          lastUpdated: Date.now()
        }]));
      }
    });
  }

  callCloudFunction(name, data = {}) {
    return cloudCall(name, data, { pageTag: 'followCache', requireAuth: true });
  }

  getFollowStatus(currentUserId, targetUserId) {
    if (!currentUserId || !targetUserId || currentUserId === targetUserId) return Promise.resolve(null);
    return this.getBatchFollowStatus(currentUserId, [targetUserId]).then(values => values[targetUserId] || null);
  }

  // 保留旧方法名，所有读取共用同一进行中请求，不再使用定时器轮询。
  waitForFollowLoad(currentUserId, targetUserId) {
    return this.getFollowStatus(currentUserId, targetUserId);
  }

  loadFollowStatus(currentUserId, targetUserId) {
    return this.getFollowStatus(currentUserId, targetUserId);
  }

  getBatchFollowStatus(currentUserId, targetUserIds) {
    if (!currentUserId) return Promise.resolve({});
    const ids = (Array.isArray(targetUserIds) ? targetUserIds : []).filter(id => id && id !== currentUserId);
    const toRead = ids.filter(id => !this.pendingStatus(currentUserId, id));
    return this.reader.readMany(toRead, currentUserId).then(values => {
      // 关注操作可能比批量查询先返回，不能让旧查询还原按钮。
      const cache = nsFollow(currentUserId);
      for (const id of ids) {
        const status = this.pendingStatus(currentUserId, id) || cache.get(id);
        if (status) values[id] = status;
      }
      return values;
    });
  }

  preloadFollowStatusFromPosts(posts, currentUserId) {
    if (!posts || posts.length === 0 || !currentUserId) return;
    const targetUserIds = [...new Set(posts.map((p) => p._openid).filter((id) => id && id !== currentUserId))];
    if (targetUserIds.length === 0) return;
    setTimeout(() => this.getBatchFollowStatus(currentUserId, targetUserIds), 100);
  }

  updateFollowStatus(currentUserId, targetUserId, followData) {
    if (!currentUserId || !targetUserId || !followData) return false;
    try {
      nsFollow(currentUserId).set(targetUserId, { ...followData, lastUpdated: Date.now() }, { ttlMs: FOLLOW_TTL_MS });
      return true;
    } catch (e) {
      return false;
    }
  }

  pendingStatus(userId, targetUserId) {
    return changes.get(changeKey(userId, targetUserId)) || null;
  }

  // 云端接口是“切换”，同一用户只能有一个进行中的请求，失败后由用户主动重试。
  async toggleFollowStatus(userId, targetUserId, before, context) {
    if (!userId || !targetUserId || userId === targetUserId || userId !== getOpenid()) return null;
    const key = changeKey(userId, targetUserId);
    if (changes.get(key)) return null;
    const previous = before || nsFollow(userId).get(targetUserId) || {};
    const followed = !!(previous.isFollowedByAuthor || previous.isMutualFollow);
    const status = (isFollowing, isFollowedByAuthor = followed) => ({
      isFollowing, isFollowedByAuthor, isMutualFollow: isFollowing && isFollowedByAuthor
    });
    const optimistic = { ...status(!previous.isFollowing), pending: true };
    changes.set(key, optimistic);
    const notify = (phase, value) => {
      try { uni.$emit('follow-changed', { userId, targetUserId, phase, ...value }); }
      catch (error) { console.warn('同步关注状态失败', error); }
    };
    notify('pending', optimistic);
    let result;
    try {
      const response = await cloudCall('follow', {
        action: 'toggleFollow', targetOpenid: targetUserId, openid: userId
      }, { context, pageTag: 'followCache', requireAuth: true, silent: true });
      result = response.result || response;
    } catch (_) {
      result = null;
    }
    if (changes.get(key) !== optimistic) return null;
    changes.delete(key);
    if (userId !== getOpenid()) return null;
    if (!result?.success || typeof result.isFollowing !== 'boolean') {
      notify('rollback', status(!!previous.isFollowing));
      return false;
    }
    // 旧云函数只返回 isFollowing。沿用已知的反向关注关系，避免误清互关标记。
    const next = status(result.isFollowing, result.isFollower ?? followed);
    this.updateFollowStatus(userId, targetUserId, next);
    cacheManager.namespace('following:posts').clear();
    cacheManager.namespace('following:users').clear();
    cacheManager.namespace('poems:following').clear();
    notify('confirmed', next);
    return next;
  }

  clearUserFollowCache(userId) {
    if (!userId) return false;
    try {
      nsFollow(userId).clear();
      return true;
    } catch (e) {
      return false;
    }
  }

  clearAllFollowCache() {
    try {
      // 冷缓存请求尚未生成持久索引，也必须失效。
      Object.keys(cacheManager.getStats()).filter(name => name.startsWith('follow:')).forEach(name => {
        cacheManager.namespace(name).clear();
      });
      const info = typeof uni !== 'undefined' ? uni.getStorageInfoSync?.() : null;
      const keys = info?.keys || [];
      keys.forEach((k) => {
        if (typeof k === 'string' && k.startsWith('__cm__:follow:') && k.endsWith(':__keys__')) {
          const ns = k.substring('__cm__:'.length, k.length - ':__keys__'.length);
          try { cacheManager.namespace(ns, { persistent: true }).clear(); } catch (_) {}
        }
      });
      return true;
    } catch (e) {
      return false;
    }
  }
}

const followCache = new FollowCache();

export { followCache };
export default followCache;
