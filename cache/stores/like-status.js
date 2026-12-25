import cacheManager from '../core/manager.js';
import { updatePostLists } from '../post-lists.js';
import likeIcon from '@/utils/likeIcon.js';

const NS_LIKE = cacheManager.namespace('like:status', { persistent: true, maxItems: 2000 });
const LIKE_TTL_MS = 10 * 60 * 1000;

function getLikeIconModule() {
  return likeIcon && typeof likeIcon.getLikeIcon === 'function'
    ? likeIcon
    : { getLikeIcon: () => '/static/images/icons/like.png' };
}

function getLikeStatus(postId) {
  if (!postId) return null;

  const cached = NS_LIKE.get(postId);
  if (!cached) return null;

  return {
    votes: cached.votes,
    isVoted: cached.isVoted,
    likeIcon: getLikeIconModule().getLikeIcon(cached.votes, cached.isVoted)
  };
}

function updateLikeStatus(postId, votes, isVoted, { syncLists = false, icon } = {}) {
  if (!postId) return;

  NS_LIKE.set(
    postId,
    {
      votes,
      isVoted,
      updatedAt: Date.now()
    },
    { ttlMs: LIKE_TTL_MS }
  );
  if (syncLists) {
    const likeIcon = icon ?? getLikeIconModule().getLikeIcon(votes, isVoted);
    applyListStatuses(new Map([[postId, { votes, isVoted, likeIcon }]]));
  }
}

function getBatchLikeStatus(postIds) {
  if (!Array.isArray(postIds) || postIds.length === 0) return {};

  const result = {};
  postIds.forEach((postId) => {
    const status = getLikeStatus(postId);
    if (status) {
      result[postId] = status;
    }
  });
  return result;
}

function batchUpdateLikeStatus(statusMap) {
  if (!statusMap || typeof statusMap !== 'object') return;

  Object.entries(statusMap).forEach(([postId, status]) => {
    if (status && typeof status.votes === 'number') {
      updateLikeStatus(postId, status.votes, !!status.isVoted);
    }
  });
}

function clearLikeStatus(postId) {
  if (!postId) return;
  NS_LIKE.delete(postId);
}

function clearAllLikeStatus() {
  NS_LIKE.clear();
}

function applyListStatuses(statuses) {
  if (!statuses.size) return { updated: 0, errors: [] };

  let updated = 0;
  const errors = updatePostLists(post => {
    const status = statuses.get(post._id) || statuses.get(post.id);
    if (!status || (post.votes === status.votes && post.isVoted === status.isVoted &&
        post.likeIcon === status.likeIcon)) return post;
    updated++;
    return { ...post, ...status };
  }, { includeMyLikes: true });
  return { updated, errors };
}

function syncToListCaches(postIds = []) {
  const statuses = new Map();
  if (Array.isArray(postIds)) {
    for (const id of new Set(postIds)) {
      const status = getLikeStatus(id);
      if (status) statuses.set(id, status);
    }
  }
  return applyListStatuses(statuses);
}

function preloadFromPosts(posts) {
  if (!Array.isArray(posts) || posts.length === 0) return;

  posts.forEach((post) => {
    const postId = post?._id || post?.id;
    if (postId && typeof post.votes === 'number' && !NS_LIKE.get(postId)) {
      NS_LIKE.set(
        postId,
        {
          votes: post.votes,
          isVoted: !!post.isVoted,
          updatedAt: Date.now()
        },
        { ttlMs: LIKE_TTL_MS }
      );
    }
  });
}

function getStats() {
  return {
    size: NS_LIKE.keys().length,
    keys: NS_LIKE.keys()
  };
}

const likeStatusCache = {
  getLikeStatus,
  updateLikeStatus,
  getBatchLikeStatus,
  batchUpdateLikeStatus,
  clearLikeStatus,
  clearAllLikeStatus,
  syncToListCaches,
  preloadFromPosts,
  getStats,
  LIKE_TTL_MS
};

export {
  likeStatusCache,
  getLikeStatus,
  updateLikeStatus,
  getBatchLikeStatus,
  batchUpdateLikeStatus,
  clearLikeStatus,
  clearAllLikeStatus,
  syncToListCaches,
  preloadFromPosts,
  getStats,
  LIKE_TTL_MS
};

export default likeStatusCache;
