import { invalidateFavoriteCaches } from '@/cache/favorites.js';

export const EVENTS = {
  AVATAR_UPDATED: 'avatar-updated',
  APP_BACKGROUND_UPDATED: 'app-background-updated',
  POST_CREATED: 'post-created',
  POST_UPDATED: 'post-updated', // { postId }
  FAVORITE_CHANGED: 'favorite-changed', // { userId, postId?, favored }
  LIKE_CHANGED: 'like-changed', // { postId, votes, isLiked, pageTag?, cacheSynced? }
  COMMENT_LIKE_CHANGED: 'comment-like-changed', // { postId, commentId, likes, liked }
  COMMENT_COUNT_CHANGED: 'comment-count-changed', // { postId, commentCount }
  // 消息未读数变化（统一驱动各处小红点即时更新）
  UNREAD_CHANGED: 'unread-changed', // { count?, delta? }
  POST_VISIBILITY_CHANGED: 'post-visibility-changed', // { postId, isHidden }
  POST_RECOMMENDATION_CHANGED: 'post-recommendation-changed', // { postId, recommendationDisabled }
};

export function emitAvatarUpdated(userId, avatar = {}) {
  try { if (userId && uni && uni.$emit) uni.$emit(EVENTS.AVATAR_UPDATED, { ...avatar, userId }); } catch (_) {}
}

export function emitAppBackgroundUpdated(payload = {}) {
  try {
    if (typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.APP_BACKGROUND_UPDATED, payload || {});
    }
  } catch (_) {}
}

export function emitPostCreated(userId, postId) {
  try { if (userId && uni && uni.$emit) uni.$emit(EVENTS.POST_CREATED, postId ? { userId, postId } : { userId }); } catch (_) {}
}

export function emitPostUpdated(postId) {
  try {
    if (postId && typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.POST_UPDATED, { postId });
    }
  } catch (_) {}
}

export function emitFavoriteChanged(payload = {}) {
  if (!payload.userId) return;
  invalidateFavoriteCaches(payload);
  try { if (typeof uni !== 'undefined' && uni.$emit) uni.$emit(EVENTS.FAVORITE_CHANGED, payload); } catch (_) {}
}

export function emitLikeChanged({ postId, votes, isLiked, pageTag, cacheSynced }) {
  try {
    if (postId && typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.LIKE_CHANGED, { postId, votes, isLiked: !!isLiked, pageTag, cacheSynced: !!cacheSynced });
    }
  } catch (_) {}
}

export function emitCommentLikeChanged({ postId, commentId, likes, liked }) {
  try {
    if (commentId && typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.COMMENT_LIKE_CHANGED, { postId, commentId, likes, liked: !!liked });
    }
  } catch (_) {}
}

export function emitCommentCountChanged({ postId, commentCount }) {
  try {
    if (postId && typeof uni !== 'undefined' && uni.$emit) {
      const count = typeof commentCount === 'number' ? commentCount : 0;
      uni.$emit(EVENTS.COMMENT_COUNT_CHANGED, { postId, commentCount: count });
    }
  } catch (_) {}
}

// 未读消息数变化：允许直接传绝对值或增量
export function emitUnreadChanged({ count, delta, refresh } = {}) {
  try {
    if (typeof uni !== 'undefined' && uni.$emit) {
      const payload = {};
      if (typeof count === 'number') payload.count = count;
      if (typeof delta === 'number') payload.delta = delta;
      if (refresh) payload.refresh = true;
      if (refresh || 'count' in payload || 'delta' in payload) {
        uni.$emit(EVENTS.UNREAD_CHANGED, payload);
      }
    }
  } catch (_) {}
}

export default {
  EVENTS,
  emitAvatarUpdated,
  emitAppBackgroundUpdated,
  emitPostCreated,
  emitPostUpdated,
  emitFavoriteChanged,
  emitLikeChanged,
  emitCommentLikeChanged,
  emitCommentCountChanged,
  emitUnreadChanged,
  emitPostVisibilityChanged,
  emitPostRecommendationChanged,
};



export function emitPostVisibilityChanged({ postId, isHidden }) {
  try {
    if (postId && typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.POST_VISIBILITY_CHANGED, { postId, isHidden: !!isHidden });
    }
  } catch (_) {}
}

export function emitPostRecommendationChanged({ postId, recommendationDisabled } = {}) {
  if (!postId || typeof recommendationDisabled !== 'boolean') return;
  try {
    if (typeof uni !== 'undefined' && uni.$emit) {
      uni.$emit(EVENTS.POST_RECOMMENDATION_CHANGED, { postId, recommendationDisabled });
    }
  } catch (_) {}
}
