import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';
import { captureFavoriteSession, staleFavoriteError } from '@/cache/favorites.js';
import { clearCachedAdminFlag } from '@/utils/admin.js';

const pending = new Map();

// 独立于普通收藏。只合并同一会话中对同一首诗的并发操作，不广播 favorite-changed。
export async function setWeeklyCandidate(postId, included, context) {
  const session = captureFavoriteSession();
  if (!session.userId || !postId) throw new Error('请登录后重新打开作品');
  const key = JSON.stringify([session.userId, postId]);
  if (pending.get(key)?.isCurrent()) return null;
  pending.set(key, session);
  let result;
  try {
    result = await callCloudAndUnwrap('adminManager', {
      action: 'setWeeklyCandidate', postId, included, openid: session.userId
    }, { context, pageTag: 'weekly-candidate', requireAuth: true, silent: true }, '候选操作失败，请重试');
  } catch (error) {
    if (!session.isCurrent()) throw staleFavoriteError();
    if (error.message === 'permission denied') {
      clearCachedAdminFlag();
      throw new Error('当前账号没有周刊管理权限');
    }
    throw error;
  } finally {
    if (pending.get(key) === session) pending.delete(key);
  }
  if (!session.isCurrent()) throw staleFavoriteError();
  return result;
}
