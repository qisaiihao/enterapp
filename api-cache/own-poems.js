import { getMyPosts } from '@/api-cache/my.js';
import { isPublicPreview } from '@/api-cache/detail-preview.js';
import { getActiveAccountId } from '@/utils/app-state.js';
import { withFeedTimeout } from '@/utils/asyncTimeout.js';

// 首页「我」和原创页「自己的诗」共用个人作品分页。整页不可展示时继续读下一页。
export async function getOwnPoemPage({ page, pageSize, context, forceRefresh = false, isCurrent }) {
  const viewerId = getActiveAccountId();
  if (!viewerId) throw new Error('请先登录');
  let posts, hasMore;
  do {
    const rows = await withFeedTimeout(getMyPosts({ page, pageSize, originalOnly: true, context, forceRefresh }));
    if (!isCurrent() || viewerId !== getActiveAccountId()) return { posts: [], hasMore: false };
    posts = rows.filter(post => isPublicPreview(post) && post.recommendationDisabled !== true && post._openid === viewerId &&
      !post.isAnonymous && post.isOriginal === true &&
      (post.publishMode === 'poem' || post.isPoem === true || post.isSeries === true));
    hasMore = rows.length === pageSize;
    page++;
  } while (!posts.length && hasMore);
  return { posts, hasMore, nextPage: page };
}
