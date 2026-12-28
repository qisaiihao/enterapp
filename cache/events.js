import { EVENTS } from '@/utils/events.js';
import cacheManager from './core/manager.js';
import { updatePostLists } from './post-lists.js';
import likeStatusCache from './stores/like-status.js';
import { updateCommentLikeCache, persistToStorage } from '@/utils/commentLikeStatusSync.js';
import { invalidateHomePosts } from '@/api-cache/home-posts.js';
import { invalidatePostList } from '@/api-cache/post-list.js';
import { clearDiscoverCache } from '@/api-cache/discover.js';
import { invalidateUserInfo, invalidateUserPosts } from '@/api-cache/user-profile.js';
import { invalidatePostDetail, syncPostDetailCommentCount } from '@/api-cache/post.js';
import { updateUnreadCache } from '@/api-cache/unread.js';
import { setRefreshFlag } from '@/utils/refresh-flags.js';

function invalidateRecommendationFeeds({ postId, recommendationDisabled } = {}) {
  if (!postId || typeof recommendationDisabled !== 'boolean') return;
  // 禁用与恢复都会移动分页边界。只清公开列表，保留作者主页、他人主页和收藏。
  const names = new Set([
    'posts:list', 'posts:discover', 'posts:collage', 'discussion:posts', 'poem:content-reco',
    'following:posts', 'following:users', 'poems:following', 'poet:list', 'weekly:content',
    'activities:list', 'activities:detail', 'tags', 'search'
  ]);
  cacheManager.clearMatchingNamespaces(name =>
    names.has(name) || name.startsWith('poetPosts:') || name.startsWith('activities:posts:'));
  // 复用屏蔽后的刷新流程，分别通知常驻首页和原创/读诗页，避免相互消费标记。
  setRefreshFlag('shouldRefreshBlockedFeeds');
  setRefreshFlag('shouldRefreshBlockedPoems');
  invalidatePostDetail(postId);
  // 首页「我」和主页搜索会复用个人作品、收藏分页，只同步标记。
  updatePostLists(post => (post.postId || post._id) === postId && post.recommendationDisabled !== recommendationDisabled
    ? { ...post, recommendationDisabled } : post, { includeMyFavorites: true });
}

export function setupCacheEventBridges() {
  try {
    const g = typeof globalThis !== 'undefined' ? globalThis : window;
    if (g.__CACHE_EVENTS_BRIDGED__) return;
    if (typeof uni === 'undefined' || typeof uni.$on !== 'function') return;

    uni.$on(EVENTS.POST_CREATED, () => {
      try {
        invalidateHomePosts({});
        invalidatePostList({});
        clearDiscoverCache();
        cacheManager.namespace('me:posts').clear();
      } catch (_) {}
    });

    uni.$on(EVENTS.POST_UPDATED, () => {
      cacheManager.namespace('me:posts').clear();
    });

    uni.$on(EVENTS.POST_RECOMMENDATION_CHANGED, invalidateRecommendationFeeds);

    uni.$on(EVENTS.AVATAR_UPDATED, (payload = {}) => {
      const uid = payload.userId || payload.userID || payload.uid;
      if (!uid) return;

      try {
        invalidateUserInfo(uid);
        invalidateUserPosts(uid);
        invalidateHomePosts({});
        invalidatePostList({});
        clearDiscoverCache();
      } catch (_) {}
    });

    uni.$on(EVENTS.LIKE_CHANGED, (payload = {}) => {
      const { postId, votes, isLiked } = payload;
      if (!postId || payload.cacheSynced) return;

      try {
        likeStatusCache.updateLikeStatus(postId, votes, isLiked, { syncLists: true });
      } catch (_) {}
    });

    uni.$on(EVENTS.COMMENT_LIKE_CHANGED, (payload = {}) => {
      const { commentId, likes, liked } = payload;
      if (!commentId) return;

      try {
        updateCommentLikeCache(commentId, likes, liked);
        persistToStorage(commentId, likes, liked);
      } catch (_) {}
    });

    uni.$on(EVENTS.COMMENT_COUNT_CHANGED, (payload = {}) => {
      const { postId, commentCount } = payload;
      if (!postId || typeof commentCount !== 'number') return;

      try {
        syncPostDetailCommentCount(postId, commentCount);
        updatePostLists(post => {
          if ((post._id !== postId && post.id !== postId) || post.commentCount === commentCount) return post;
          return { ...post, commentCount };
        });
      } catch (_) {}
    });

    uni.$on(EVENTS.UNREAD_CHANGED, (payload = {}) => {
      try {
        if (typeof payload.count === 'number') {
          updateUnreadCache(payload.count);
        } else if (typeof payload.delta === 'number') {
          updateUnreadCache((prev) => Math.max(0, (prev || 0) + payload.delta));
        }
      } catch (_) {}
    });

    uni.$on(EVENTS.POST_VISIBILITY_CHANGED, (payload = {}) => {
      const { postId, isHidden } = payload;
      if (!postId) return;

      cacheManager.namespace('me:posts').clear();

      try {
        if (isHidden) {
          updatePostLists(post => (post._id === postId || post.id === postId) ? null : post,
            { includeMyPosts: false });
        } else {
          invalidateHomePosts({});
          invalidatePostList({});
          clearDiscoverCache();
        }
      } catch (_) {}
    });

    g.__CACHE_EVENTS_BRIDGED__ = true;
  } catch (e) {
    console.warn('[cache/events] init failed:', e);
  }
}

export default { setupCacheEventBridges };
