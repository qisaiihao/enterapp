<template>
  <view class="activity-detail-page" :style="readFontVars">
    <view class="activity-header">
      <image
        v-if="activityCover"
        class="header-cover"
        :src="mediaSrc(activityCover)"
        @load="mediaReady(activityCover)"
        @error="mediaError(activityCover)"
        mode="aspectFill"
      />
      <view v-else class="header-cover placeholder">
        <text class="placeholder-text">活动详情</text>
      </view>
      <view class="header-mask"></view>
      <view class="header-content">
        <text class="header-title">{{ activityTitle || '活动详情' }}</text>
        <text v-if="activitySummary" class="header-summary">{{ activitySummary }}</text>
        <view class="header-meta">
          <text class="meta-item">{{ formatRange(activityStartTime, activityEndTime) }}</text>
          <text class="meta-item">{{ displayPostCount }} 帖</text>
          <text :class="['status-tag', isOngoing ? 'ongoing' : 'ended']">
            {{ isOngoing ? '进行中' : '已结束' }}
          </text>
        </view>
      </view>
    </view>

    <view v-if="activityRules" class="rules-card">
      <view class="rules-head">
        <text class="rules-title">活动细则</text>
        <text
          v-if="showRulesToggle"
          class="rules-toggle"
          @tap="toggleRulesExpanded"
        >
          {{ rulesExpanded ? '收起' : '展开' }}
        </text>
      </view>
      <text :class="['rules-text', (!rulesExpanded && showRulesToggle) ? 'collapsed' : '']">{{ activityRules }}</text>
    </view>

    <view v-if="activityDetailLoaded && allowUserSubmission" class="submission-entry">
      <button class="submission-button" :disabled="!isOngoing" @tap="handleSubmitPoem">投稿</button>
    </view>

    <view v-if="isLoading && displayPostList.length === 0" class="state-box">
      <text class="state-text">加载帖子中...</text>
    </view>

    <view v-else-if="loadFailed && displayPostList.length === 0" class="state-box" @tap="refreshActivity()">
      <text class="state-title">加载失败</text>
      <text class="state-subtitle">点击重试</text>
    </view>

    <view v-else-if="displayPostList.length === 0" class="state-box">
      <text class="state-title">活动里还没有帖子</text>
      <text class="state-subtitle">参与活动后的作品会显示在这里</text>
    </view>

    <view v-else class="post-list">
      <view
        v-for="(item, index) in displayPostList"
        :key="`${item && item._id ? item._id : index}-${fontRenderToken}`"
        :class="{ 'poem-card-wrapper': isPoemCard(item) }"
      >
        <poem-card
          v-if="isPoemCard(item)"
          :post="item"
          :index="index"
          :enable-series="true"
          :show-signature="true"
          @card-tap="handlePoemCardTap"
          @vote="handleVote"
          @comment="handleCommentClick"
          @longpress="handleCardLongPress"
        />
        <post-item
          v-else
          :item="item"
          :index="index"
          :show-vote-section="true"
          list-type="activity"
          @avatar-error="onAvatarError"
          @navigate-to-user="handleNavigateToUser"
          @preview-image="handlePreviewImage"
          @image-error="onImageError"
          @tag-click="handleTagClick"
          @vote="handleVote"
          @comment-click="handleCommentClick"
        />
      </view>
    </view>

    <view v-if="isLoadingMore" class="footer-tip">
      <text>加载中...</text>
    </view>
    <view v-if="!hasMore && displayPostList.length > 0" class="footer-tip">
      <text>没有更多帖子了</text>
    </view>
  </view>
    <app-overlay-host />
</template>

<script>
import PostItem from '@/components/PostItem.vue';
import PoemCard from '@/components/poem/PoemCard.vue';
import { getActivityPosts, getActivityDetail, invalidateActivityPosts } from '@/api-cache/activities.js';
import fileUrlCache from '@/_utils/file-url-cache';
import { attachPoemDisplayFields } from '@/utils/poemDisplay.js';
import { previewImage } from '@/utils/imagePreview.js';
import likeIcon from '@/utils/likeIcon.js';
import { togglePostLike } from '@/utils/likeService.js';
import { getLatestLikeStatus } from '@/utils/likeStatusSync.js';
import { replayBuiltinHuiwenFontReady } from '@/utils/builtinFontReady.js';
import {
  decodeParamSafe,
  formatRange as formatActivityRange,
  isActivityOngoing
} from '@/utils/activity.js';

function buildSeriesPoems(post = {}) {
  const rawBlocks = Array.isArray(post.seriesBlocks) ? post.seriesBlocks : [];
  return rawBlocks
    .map((block, blockIndex) => ({
      id: block && (block.id || `series-${blockIndex}`),
      subtitle: block && (block.subtitle || block.subTitle || ''),
      content: block && block.content ? block.content : '',
      highlightLines: Array.isArray(block && block.highlightLines)
        ? block.highlightLines.filter(line => (line || '').trim())
        : [],
      highlightSentence: block && block.highlightSentence
        ? block.highlightSentence
        : ''
    }))
    .filter(block => (block.content || '').trim() || (block.subtitle || '').trim());
}

export default {
  components: {
    PostItem,
    PoemCard
  },
  computed: {
    displayPostList() {
      return this.sortActivityPosts(this.filterVisibleActivityPosts(this.postList || []));
    },
    displayPostCount() {
      if (this.allowUserSubmission === false) {
        if (Number.isFinite(this.visiblePostCount)) return this.visiblePostCount;
        if (this.activityDetailLoaded) return this.displayPostList.length;
      }
      return this.postCount;
    }
  },
  data() {
    return {
      activityId: '',
      activityTitle: '',
      activitySummary: '',
      activityRules: '',
      activityCover: '',
      activityStartTime: '',
      activityEndTime: '',
      postCount: 0,
      visiblePostCount: null,
      allowUserSubmission: true,
      activityDetailLoaded: false,
      isOngoing: false,
      rulesExpanded: false,
      showRulesToggle: false,
      postList: [],
      page: 0,
      pageSize: 10,
      hasMore: true,
      isLoading: true,
      isLoadingMore: false,
      loadFailed: false,
      fontRenderToken: 0,
      votingInProgress: {},
      poemBackgroundColors: ['#a4c4bd', '#c9cfcf', '#906161', '#909388']
    };
  },
  onLoad(options) {
    options = options || {};
    this.bindGlobalEvents();

    this.activityId = decodeParamSafe(options.activityId);
    if (!this.activityId) {
      uni.showToast({ title: '活动参数错误', icon: 'none' });
      uni.navigateBack();
      return;
    }

    this.activityTitle = decodeParamSafe(options.title);
    this.activitySummary = decodeParamSafe(options.summary);
    this.activityCover = decodeParamSafe(options.coverImage);
    this.activityStartTime = decodeParamSafe(options.startTime);
    this.activityEndTime = decodeParamSafe(options.endTime);
    this.postCount = Number(decodeParamSafe(options.postCount)) || 0;
    this.isOngoing = isActivityOngoing(this.activityStartTime, this.activityEndTime);

    this.refreshActivity();
    this.hydrateActivityCover();
  },
  onShow() {
    this.syncLikeStatusFromCache();

    const shouldRefreshList = !!uni.getStorageSync('shouldRefreshActivityList');
    const refreshActivityId = uni.getStorageSync('shouldRefreshActivityDetailId');
    if (shouldRefreshList || (refreshActivityId && refreshActivityId === this.activityId)) {
      uni.removeStorageSync('shouldRefreshActivityList');
      uni.removeStorageSync('shouldRefreshActivityDetailId');
      // 首次 onShow 已由 onLoad 刷新。投稿等操作返回时才需要替换在途请求。
      if (this._hasShown) this.refreshActivity({ replace: true });
    }
    this._hasShown = true;
  },
  onUnload() {
    this._activityVersion = (this._activityVersion || 0) + 1;
    this.unbindGlobalEvents();
  },
  onPullDownRefresh() {
    return this.refreshActivity({ fromPullDown: true });
  },
  onReachBottom() {
    this.loadMore();
  },
  methods: {
    bindGlobalEvents() {
      if (!this._fontLoadedHandler) {
        this._fontLoadedHandler = () => {
          this.handleFontLoaded();
        };
      }
      if (!this._likeChangedHandler) {
        this._likeChangedHandler = (payload = {}) => {
          this.onGlobalLikeChanged(payload);
        };
      }
      try { uni.$on && uni.$on('font-loaded', this._fontLoadedHandler); } catch (_) {}
      try { uni.$on && uni.$on('like-changed', this._likeChangedHandler); } catch (_) {}
      // #ifdef MP-WEIXIN
      replayBuiltinHuiwenFontReady(this, 'handleFontLoaded', '[activity-detail]');
      // #endif
    },

    unbindGlobalEvents() {
      try { uni.$off && this._fontLoadedHandler && uni.$off('font-loaded', this._fontLoadedHandler); } catch (_) {}
      try { uni.$off && this._likeChangedHandler && uni.$off('like-changed', this._likeChangedHandler); } catch (_) {}
    },

    handleFontLoaded() {
      this.fontRenderToken += 1;
      this.postList = (this.postList || []).map(item => (item ? { ...item } : item));
    },

    onGlobalLikeChanged(payload = {}) {
      const postId = payload.postId;
      if (!postId) return;

      const index = this.postList.findIndex(item => item && item._id === postId);
      if (index < 0) return;

      const current = this.postList[index];
      const votes = typeof payload.votes === 'number' ? payload.votes : (Number(current.votes) || 0);
      const isVoted = typeof payload.isLiked === 'boolean' ? payload.isLiked : !!current.isVoted;
      const next = this.postList.slice();
      next[index] = {
        ...current,
        votes,
        isVoted,
        likeIcon: likeIcon.getLikeIcon(votes, isVoted)
      };
      this.postList = next;
    },

    syncLikeStatusFromCache() {
      if (!Array.isArray(this.postList) || this.postList.length === 0) return;

      let changed = false;
      const next = this.postList.map((item) => {
        if (!item || !item._id) return item;
        const cached = getLatestLikeStatus(item._id);
        if (!cached) return item;
        const votes = Number(cached.votes);
        const isVoted = !!cached.isVoted;
        if (votes === Number(item.votes || 0) && isVoted === !!item.isVoted) {
          return item;
        }
        changed = true;
        return {
          ...item,
          votes,
          isVoted,
          likeIcon: likeIcon.getLikeIcon(votes, isVoted)
        };
      });

      if (changed) {
        this.postList = next;
      }
    },

    isPinnedActivityPost(item = {}) {
      if (!item) return false;
      if (item.isActivityPost === true) return true;

      const activityId = String(item.activityId || '').trim();
      const joinedActivityId = String(item.joinedActivityId || '').trim();
      return !!activityId && activityId === this.activityId && joinedActivityId !== this.activityId;
    },

    getActivitySortTimestamp(item = {}) {
      const raw = this.isPinnedActivityPost(item)
        ? (item.activityPublishTime || item.createTime)
        : (item.joinedActivityAt || item.createTime);
      const timestamp = raw ? new Date(raw).getTime() : 0;
      return Number.isFinite(timestamp) ? timestamp : 0;
    },

    sortActivityPosts(list = []) {
      return list.slice().sort((left, right) => {
        const leftPinned = this.isPinnedActivityPost(left) ? 0 : 1;
        const rightPinned = this.isPinnedActivityPost(right) ? 0 : 1;
        if (leftPinned !== rightPinned) return leftPinned - rightPinned;

        const timeDiff = this.getActivitySortTimestamp(right) - this.getActivitySortTimestamp(left);
        if (timeDiff !== 0) return timeDiff;

        const leftCreate = left && left.createTime ? new Date(left.createTime).getTime() : 0;
        const rightCreate = right && right.createTime ? new Date(right.createTime).getTime() : 0;
        return rightCreate - leftCreate;
      });
    },

    filterVisibleActivityPosts(list = []) {
      const safeList = Array.isArray(list) ? list : [];
      if (this.allowUserSubmission !== false) {
        return safeList;
      }
      return safeList.filter(item => this.isPinnedActivityPost(item));
    },

    async hydrateActivityCover() {
      const version = this._activityVersion;
      const cover = String(this.activityCover || '').trim();
      if (!cover || !cover.startsWith('cloud://')) return;
      try {
        const tempUrl = await fileUrlCache.getTempUrl(cover);
        if (tempUrl && version === this._activityVersion && this.activityCover === cover) {
          this.activityCover = tempUrl;
        }
      } catch (error) {
        console.warn('[activity-detail] cover hydrate failed:', error);
      }
    },

    shouldShowRulesToggle(text) {
      const normalized = String(text || '').trim();
      if (!normalized) return false;
      const lineCount = normalized.split('\n').length;
      return lineCount > 4 || normalized.length > 80;
    },

    toggleRulesExpanded() {
      if (!this.showRulesToggle) return;
      this.rulesExpanded = !this.rulesExpanded;
    },

    async loadActivityDetail(version) {
      const result = await getActivityDetail({
        activityId: this.activityId,
        context: this,
        forceRefresh: true
      });
      if (version !== this._activityVersion) return;
      const activity = result && result.activity;
      if (!activity || typeof activity.allowUserSubmission !== 'boolean') {
        throw new Error('活动详情暂不可用');
      }

      this.activityTitle = activity.title || this.activityTitle;
      this.activitySummary = activity.summary || '';
      this.activityRules = typeof activity.rules === 'string' ? activity.rules : '';
      this.rulesExpanded = false;
      this.showRulesToggle = this.shouldShowRulesToggle(this.activityRules);
      this.activityCover = activity.coverImage || this.activityCover;
      this.activityStartTime = activity.startTime || this.activityStartTime;
      this.activityEndTime = activity.endTime || this.activityEndTime;
      this.allowUserSubmission = activity.allowUserSubmission;
      const visiblePostCount = Number(activity.visiblePostCount);
      this.visiblePostCount = Number.isFinite(visiblePostCount) && visiblePostCount >= 0
        ? visiblePostCount
        : null;
      this.isOngoing = isActivityOngoing(this.activityStartTime, this.activityEndTime);
      this.activityDetailLoaded = true;

      const nextPostCount = Number(activity.postCount) || 0;
      this.postCount = Math.max(this.postCount, nextPostCount);
      this.hydrateActivityCover();
    },

    handleSubmitPoem() {
      if (!this.activityDetailLoaded || !this.activityId || !this.allowUserSubmission) return;
      if (!isActivityOngoing(this.activityStartTime, this.activityEndTime)) {
        this.isOngoing = false;
        uni.showToast({ title: '当前不在活动投稿时间内', icon: 'none' });
        return;
      }
      const query = [
        `joinActivityId=${encodeURIComponent(this.activityId)}`,
        `joinActivityTitle=${encodeURIComponent(this.activityTitle || '')}`
      ].join('&');
      uni.navigateTo({ url: `/pages-publish/add/add?${query}` });
    },

    refreshActivity({ fromPullDown = false, replace = false } = {}) {
      if (fromPullDown) this._pullDownRefreshing = true;
      if (this.isLoading && this._refreshTask && !replace) return this._refreshTask;
      this._activityVersion = (this._activityVersion || 0) + 1;
      this.isLoading = true;
      this.isLoadingMore = false;
      this.loadFailed = false;
      this.activityDetailLoaded = false;
      this.allowUserSubmission = false;
      this._refreshTask = this.fetchPosts({ refresh: true });
      return this._refreshTask;
    },

    async loadMore() {
      if (!this.page || !this.hasMore || this.isLoading || this.isLoadingMore || this.loadFailed) return;
      this.isLoadingMore = true;
      await this.fetchPosts();
    },

    async fetchPosts({ refresh = false } = {}) {
      const version = this._activityVersion;
      const targetPage = refresh ? 0 : this.page;
      try {
        if (refresh) invalidateActivityPosts({ activityId: this.activityId });
        // 详情就绪即可更新页头，首屏帖子必须等同一轮的投稿权限确认后再展示。
        const [detail, posts] = await Promise.allSettled([
          refresh ? this.loadActivityDetail(version) : null,
          getActivityPosts({
            activityId: this.activityId,
            page: targetPage,
            pageSize: this.pageSize,
            context: this,
            forceRefresh: refresh
          })
        ]);
        if (version !== this._activityVersion) return;
        if (detail.status === 'rejected') throw detail.reason;
        if (posts.status === 'rejected') throw posts.reason;
        const result = posts.value;

        const incoming = (result.posts || []).map((post, idx) => {
          const absoluteIndex = targetPage * this.pageSize + idx;
          return this.normalizePost(post, absoluteIndex);
        });

        if (targetPage === 0) {
          this.postList = this.filterVisibleActivityPosts(incoming);
        } else {
          const existingIds = new Set(this.postList.map(item => item && item._id).filter(Boolean));
          const uniquePosts = incoming.filter(item => item && item._id && !existingIds.has(item._id));
          this.postList = this.postList.concat(this.filterVisibleActivityPosts(uniquePosts));
        }

        this.syncLikeStatusFromCache();
        this.hasMore = typeof result.hasMore === 'boolean' ? result.hasMore : incoming.length === this.pageSize;
        this.page = targetPage + 1;
        this.postCount = Math.max(this.postCount, this.postList.length);
      } catch (error) {
        if (version !== this._activityVersion) return;
        this.loadFailed = refresh;
        if (!this.activityDetailLoaded) this.postList = [];
        const title = this.activityDetailLoaded ? '加载帖子失败' : '加载活动详情失败';
        console.error('[activity-detail]', title, error);
        uni.showToast({
          title,
          icon: 'none'
        });
      } finally {
        if (version === this._activityVersion) {
          this.isLoading = false;
          this.isLoadingMore = false;
          this._refreshTask = null;
          if (this._pullDownRefreshing) {
            this._pullDownRefreshing = false;
            uni.stopPullDownRefresh();
          }
        }
      }
    },

    normalizePost(post, absoluteIndex = 0) {
      const votes = Number(post && post.votes) || 0;
      const isVoted = !!(post && post.isVoted);
      const highlightLines = Array.isArray(post && post.highlightLines)
        ? post.highlightLines.filter(line => (line || '').trim())
        : [];
      const defaultBg = this.poemBackgroundColors[absoluteIndex % this.poemBackgroundColors.length];
      const seriesPoems = buildSeriesPoems(post);
      const isSeries = !!(post && (post.isSeries === true || seriesPoems.length > 0));

      const normalized = attachPoemDisplayFields({
        ...post,
        votes,
        isVoted,
        highlightLines,
        isSeries,
        seriesPoems,
        isExpanded: false,
        seriesExpanded: false,
        currentSeriesIndex: 0,
        authorSignature: post && post.authorSignature ? post.authorSignature : '',
        backgroundColor: (post && post.backgroundColor) || defaultBg,
        textColor: (post && post.textColor) || '#222',
        likeIcon: likeIcon.getLikeIcon(votes, isVoted)
      });
      normalized.seriesPoems = normalized.displaySeriesPoems;
      return normalized;
    },

    isPoemCard(item) {
      if (!item) return false;
      if (item.isDiscussion || item.publishMode === 'discussion') return false;
      if (item.isPoem === true || item.publishMode === 'poem' || item.isSeries === true) return true;

      // 普通入口关联活动的纯文字投稿也使用诗歌卡片，仅改变活动页展示。
      const joinedActivityId = String(item.joinedActivityId || '').trim();
      if (!this.activityId || joinedActivityId !== this.activityId || this.isPinnedActivityPost(item)) return false;
      const hasImages = [item.imageUrls, item.imageUrl, item.originalImageUrls, item.originalImageUrl]
        .some(value => Array.isArray(value) ? value.some(Boolean) : !!value);
      return !hasImages && typeof item.content === 'string' && !!item.content.trim();
    },

    handlePoemCardTap(data = {}) {
      // 活动展示列表会排序，使用帖子 ID 定位原始列表。
      const index = this.postList.findIndex(item => item && item._id === data.postId);
      if (index < 0) return;
      const current = this.postList[index];
      let patch;
      if (current.isSeries && current.seriesPoems.length > 0) {
        const nextIndex = current.seriesExpanded ? current.currentSeriesIndex + 1 : 0;
        const seriesExpanded = nextIndex < current.seriesPoems.length;
        patch = { seriesExpanded, currentSeriesIndex: seriesExpanded ? nextIndex : 0 };
      } else {
        patch = { isExpanded: !current.isExpanded };
      }
      const next = this.postList.slice();
      next[index] = { ...current, ...patch };
      this.postList = next;
    },

    handlePreviewImage(data) {
      previewImage({ src: data.src, urls: data.urls });
    },

    handleTagClick(data) {
      if (!data || !data.tag) return;
      uni.navigateTo({
        url: `/pages-tools/tag-filter/tag-filter?tag=${encodeURIComponent(data.tag)}`
      });
    },

    handleCommentClick(data) {
      if (!data || !data.postId) return;
      uni.navigateTo({
        url: `/pages/post-detail/post-detail?id=${data.postId}`
      });
    },
    handleCardLongPress(data) {
      if (!data || !data.postId) return;
      uni.navigateTo({
        url: `/pages/post-detail/post-detail?id=${data.postId}`
      });
    },

    handleNavigateToUser(data) {
      if (!data || !data.userId || data.isAnonymous) return;
      const app = getApp();
      const currentOpenid = app && app.globalData ? app.globalData.openid : '';
      if (data.userId === currentOpenid) {
        uni.switchTab({ url: '/pages/profile/profile' });
        return;
      }
      uni.navigateTo({
        url: `/pages-user/user-profile/user-profile?userId=${data.userId}`
      });
    },

    handleVote(data) {
      const postId = data && data.postId;
      if (!postId) return;
      if (this.votingInProgress[postId]) return;
      this.votingInProgress[postId] = true;

      const index = this.postList.findIndex(item => item && item._id === postId);
      if (index < 0) {
        this.votingInProgress[postId] = false;
        return;
      }

      const current = this.postList[index];
      const originalVotes = Number(current.votes) || 0;
      const originalIsVoted = !!current.isVoted;
      const optimisticVotes = originalIsVoted ? Math.max(0, originalVotes - 1) : originalVotes + 1;

      const next = this.postList.slice();
      next[index] = {
        ...current,
        votes: optimisticVotes,
        isVoted: !originalIsVoted,
        likeIcon: likeIcon.getLikeIcon(optimisticVotes, !originalIsVoted)
      };
      this.postList = next;

      togglePostLike(postId, {
        pageTag: 'activity-detail',
        context: this,
        currentVotes: originalVotes,
        currentIsLiked: originalIsVoted,
        requireAuth: true
      }).then((result) => {
        if (!result || !result.success) {
          throw new Error('点赞失败');
        }

        const currentIndex = this.postList.findIndex(item => item && item._id === postId);
        if (currentIndex < 0) return;

        const updated = this.postList.slice();
        updated[currentIndex] = {
          ...updated[currentIndex],
          votes: result.votes,
          isVoted: result.isLiked,
          likeIcon: result.likeIcon
        };
        this.postList = updated;
      }).catch(() => {
        const rollbackIndex = this.postList.findIndex(item => item && item._id === postId);
        if (rollbackIndex >= 0) {
          const rollback = this.postList.slice();
          rollback[rollbackIndex] = {
            ...rollback[rollbackIndex],
            votes: originalVotes,
            isVoted: originalIsVoted,
            likeIcon: likeIcon.getLikeIcon(originalVotes, originalIsVoted)
          };
          this.postList = rollback;
        }
      }).finally(() => {
        this.votingInProgress[postId] = false;
      });
    },

    onAvatarError(error) {
      console.warn('[activity-detail] avatar error:', error);
    },

    onImageError(error) {
      console.warn('[activity-detail] image error:', error);
    },

    formatRange(startTime, endTime) {
      return formatActivityRange(startTime, endTime);
    }
  }
};
</script>

<style scoped>
.activity-detail-page {
  min-height: 100vh;
  background: var(--app-page-bg, #f5f6f8);
  color: var(--app-primary-text, #333);
}

.activity-header {
  position: relative;
  width: 100%;
  aspect-ratio: 3 / 4;
  overflow: hidden;
}

.header-cover {
  width: 100%;
  height: 100%;
  background: var(--app-subtle-surface-bg, #e8ebef);
}

.header-cover.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
}

.placeholder-text {
  color: var(--app-muted-text, #a6adbb);
  font-size: 34rpx;
}

.header-mask {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.2) 0%, rgba(0, 0, 0, 0.55) 100%);
}

.header-content {
  position: absolute;
  left: 24rpx;
  right: 24rpx;
  bottom: 24rpx;
  color: #fff;
}

.header-title {
  display: block;
  font-size: 38rpx;
  font-weight: 600;
}

.header-summary {
  display: block;
  margin-top: 10rpx;
  font-size: 24rpx;
  opacity: 0.95;
  line-height: 1.5;
}

.header-meta {
  margin-top: 14rpx;
  display: flex;
  align-items: center;
  gap: 14rpx;
  flex-wrap: wrap;
}

.meta-item {
  font-size: 22rpx;
  opacity: 0.95;
}

.status-tag {
  font-size: 20rpx;
  padding: 6rpx 12rpx;
  border-radius: 999rpx;
}

.status-tag.ongoing {
  background: rgba(31, 157, 85, 0.22);
  color: #d6ffe7;
}

.status-tag.ended {
  background: rgba(255, 255, 255, 0.24);
  color: #e6e7ea;
}

.rules-card {
  margin: 20rpx 24rpx 0;
  padding: 22rpx 24rpx;
  background: var(--app-surface-bg, #fff);
  border-radius: 16rpx;
  border: var(--app-surface-border-line, none);
  box-shadow: var(--app-surface-shadow, none);
}

.rules-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.rules-title {
  font-size: 30rpx;
  color: var(--app-primary-text, #1f2937);
  font-weight: 600;
}

.rules-toggle {
  font-size: 24rpx;
  color: #1f9d55;
  padding: 4rpx 0 4rpx 12rpx;
}

.rules-text {
  display: block;
  margin-top: 14rpx;
  font-size: 26rpx;
  line-height: 1.75;
  color: var(--app-secondary-text, #2f3a4a);
  white-space: pre-wrap;
  word-break: break-word;
}

.rules-text.collapsed {
  max-height: 280rpx;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
}

.submission-entry {
  display: flex;
  justify-content: flex-end;
  margin: 24rpx;
}

.submission-button {
  width: calc(140rpx + 2px);
  box-sizing: border-box;
  text-align: center;
  margin: 0;
  padding: 10rpx 22rpx;
  color: #000;
  background: #fff;
  border: 1px solid #000;
  border-radius: 8rpx;
  font-size: 24rpx;
  line-height: 1.5;
}

.submission-button::after {
  border: none;
}

.submission-button[disabled] {
  background: #fff;
  color: #000;
  opacity: 0.45;
}

.state-box {
  text-align: center;
  padding: 120rpx 40rpx;
  color: var(--app-muted-text, #999);
}

.state-title {
  display: block;
  font-size: 32rpx;
  color: var(--app-primary-text, #333);
  margin-bottom: 10rpx;
}

.state-subtitle,
.state-text {
  font-size: 26rpx;
}

.post-list {
  margin-top: 16rpx;
  padding: 0 20rpx 24rpx;
}

.poem-card-wrapper {
  /* 加上列表的 20rpx，与诗歌广场的左右 100rpx 留白一致。 */
  padding: 0 80rpx;
}

.footer-tip {
  text-align: center;
  color: var(--app-muted-text, #999);
  font-size: 24rpx;
  padding: 26rpx 0;
}
</style>
