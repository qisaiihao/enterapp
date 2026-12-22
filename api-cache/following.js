import cacheManager from '@/cache/core/manager';
import { callActionAndUnwrap } from './_shared/cloud-wrapper.js';
import { readFollowingPage, invalidateFollowingPage } from '@/api-cache/following-page.js';

const ns = cacheManager.namespace('following:posts', { persistent: true, maxItems: 128 });

function getFollowingPosts(options) {
  return readFollowingPage(ns, false, options);
}

function invalidateFollowingPosts(options) {
  invalidateFollowingPage(ns, options);
}

/**
 * 查询关注状态
 * @param {string} targetOpenid
 * @param {Object} options
 */
function checkFollowStatus(targetOpenid, options = {}) {
  if (!targetOpenid) {
    return Promise.reject(new Error('目标用户ID不能为空'));
  }

  return callActionAndUnwrap({
    functionName: 'follow',
    action: 'checkFollow',
    payload: { targetOpenid },
    pageTag: options.pageTag || 'post-detail',
    context: options.context,
    requireAuth: true,
    fallbackMessage: options.fallbackMessage || '查询失败'
  }).then((result) => ({
    success: true,
    isFollowing: !!result.isFollowing,
    isFollower: !!result.isFollower,
    isMutual: !!result.isMutual
  }));
}

/**
 * 切换关注/取消关注
 * @param {string} targetOpenid
 * @param {boolean} isFollow
 * @param {Object} options
 */
function toggleFollowStatus(targetOpenid, isFollow, options = {}) {
  if (!targetOpenid) {
    return Promise.reject(new Error('目标用户ID不能为空'));
  }

  return callActionAndUnwrap({
    functionName: 'follow',
    action: isFollow ? 'follow' : 'unfollow',
    payload: { targetOpenid },
    pageTag: options.pageTag || 'post-detail',
    context: options.context,
    requireAuth: true,
    fallbackMessage: options.fallbackMessage || '操作失败'
  }).then((result) => ({
    success: true,
    isFollowing: !!result.isFollowing,
    isMutual: !!result.isMutual
  }));
}

function toggleFollow(targetOpenid, options = {}) {
  if (!targetOpenid) {
    return Promise.reject(new Error('目标用户ID不能为空'));
  }

  return callActionAndUnwrap({
    functionName: 'follow',
    action: 'toggleFollow',
    payload: { targetOpenid },
    pageTag: options.pageTag || 'messages',
    context: options.context,
    requireAuth: true,
    fallbackMessage: options.fallbackMessage || '操作失败'
  }).then((result) => ({
    success: true,
    isFollowing: !!result.isFollowing,
    isMutual: !!result.isMutual
  }));
}

export {
  getFollowingPosts,
  invalidateFollowingPosts,
  checkFollowStatus,
  toggleFollowStatus,
  toggleFollow
};

export default {
  getFollowingPosts,
  invalidateFollowingPosts,
  checkFollowStatus,
  toggleFollowStatus,
  toggleFollow
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getFollowingPosts,
    invalidateFollowingPosts,
    checkFollowStatus,
    toggleFollowStatus,
    toggleFollow
  };
}
