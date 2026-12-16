<template>
  <view class="weekly-page" :style="[appThemeVars, pageInlineStyle, readFontVars]">
    <view class="weekly-header">
      <view class="weekly-back-btn" @tap="goBack">
        <image class="back-icon" src="/static/images/left_exit.png" mode="aspectFit"></image>
      </view>
      <text class="weekly-header-title">什么周刊</text>
    </view>

    <view v-if="loading" class="weekly-hero" aria-label="周刊加载中">
      <weekly-cover hero placeholder />
    </view>
    <view v-else-if="heroSlides.length" class="weekly-hero">
      <swiper
        class="hero-swiper"
        :autoplay="heroSlides.length > 1"
        :interval="4200"
        :duration="450"
        :circular="heroSlides.length > 1"
        :current="heroIndex"
        @change="handleHeroChange"
      >
        <swiper-item v-for="item in heroSlides" :key="item.value">
          <view class="hero-slide" :class="{ 'has-cover': item.cover }" @tap="handleHeroTap(item)">
            <weekly-cover
              v-if="item.cover"
              hero
              :src="item.cover"
              :has-copy="!!(item.title || item.text)"
              :fallback="currentIssue && currentIssue.title"
            />
            <text class="hero-title">{{ item.title }}</text>
            <text v-if="item.text" class="hero-copy">{{ item.text }}</text>
          </view>
        </swiper-item>
      </swiper>

      <view v-if="heroSlides.length > 1" class="hero-dots">
        <view
          v-for="(item, index) in heroSlides"
          :key="`${item.value}-dot`"
          :class="['hero-dot', heroIndex === index ? 'active' : '']"
        ></view>
      </view>
    </view>

    <view class="weekly-content">
      <view v-if="loading || issues.length" class="weekly-section">
        <view class="section-header">
          <text class="section-title">往期精选</text>
          <text class="section-action" @tap="goWeeklySelection">更多</text>
        </view>
        <view v-if="loading" class="past-grid" aria-hidden="true">
          <view v-for="i in 3" :key="i" class="past-card"><weekly-cover placeholder /></view>
        </view>
        <view v-else class="past-grid">
          <view
            v-for="issue in issues"
            :key="issue.id"
            class="past-card"
            @tap="goIssueDetail(issue)"
          >
            <weekly-cover :src="issue.coverImage" :fallback="issue.title || '往期精选'" />
          </view>
        </view>
      </view>

      <view v-if="loading || rankingLoading || rankingFailed || rankingItems.length" class="weekly-section ranking-section">
        <view class="section-header">
          <text class="section-title">本周热榜</text>
          <text class="section-action" @tap="goWeeklyRanking">查看详细榜单</text>
        </view>
        <view v-if="loading || rankingLoading" class="rank-list rank-skeleton" aria-label="热榜加载中">
          <view v-for="i in 10" :key="i" class="rank-row"><view class="rank-placeholder"></view></view>
        </view>
        <view v-else-if="rankingFailed" class="rank-retry" role="button" @tap="loadRanking">热榜加载失败，点击重试</view>
        <view v-else class="rank-list">
          <view
            v-for="item in rankingItems"
            :key="item.postId || item.rank"
            class="rank-row"
            @tap="goPostDetail(item)"
          >
            <text class="rank-index">{{ item.rank }}.</text>
            <text class="rank-title">{{ item.title }}</text>
          </view>
        </view>
      </view>

      <view v-if="topics.length" class="weekly-section topic-section">
        <view class="section-header">
          <text class="section-title">主题精选</text>
          <text class="section-action" @tap="goWeeklyTopicSubmission">查看往期主题</text>
        </view>
        <view class="past-grid">
          <view
            v-for="topic in topics"
            :key="topic.id"
            class="topic-card"
            @tap="goTopicDetail(topic)"
          >
            <view class="past-card">
              <weekly-cover :src="topic.coverImage" :fallback="topic.title" />
            </view>
            <text class="topic-title">{{ topic.title }}</text>
            <text v-if="topic.dateRange" class="topic-date">{{ topic.dateRange }}</text>
          </view>
        </view>
      </view>

      <view v-if="!loading && !rankingLoading && !rankingFailed && !hasContent" class="weekly-state">
        <text>{{ loadFailed ? '周刊加载失败' : '暂无周刊内容' }}</text>
        <view v-if="loadFailed" class="weekly-retry" role="button" @tap="loadWeeklyHome">重新加载</view>
      </view>
    </view>
  </view>
    <app-overlay-host />
</template>

<script>
import { getSystemInfoCompat } from '@/utils/system-info.js';
import { getWeeklyHomePreview } from '@/api-cache/weekly.js';
import { navigateToPostDetail } from '@/utils/navigation.js';
import WeeklyCover from './WeeklyCover.vue';

export default {
  components: { WeeklyCover },
  data() {
    return {
      loading: true,
      loadFailed: false,
      rankingLoading: false,
      rankingFailed: false,
      homeRequestId: 0,
      rankingRequestId: 0,
      heroIndex: 0,
      pageInlineStyle: {},
      currentIssue: null,
      heroItems: [],
      issues: [],
      rankingItems: [],
      topics: []
    };
  },
  computed: {
    heroSlides() {
      const currentIssueId = this.currentIssue ? (this.currentIssue.id || this.currentIssue._id || '') : '';
      const currentCover = this.currentIssue ? (this.currentIssue.coverImage || '') : '';
      const explicitSlides = this.heroItems
        .map((item, index) => ({
          value: item.value || item.id || `hero-${index + 1}`,
          title: item.title || '',
          text: item.text || item.summary || '',
          cover: item.coverImage || item.imageUrl || currentCover,
          issueId: item.issueId || item.id || currentIssueId
        }))
        .filter(item => item.title || item.text);

      if (explicitSlides.length) return explicitSlides;
      if (!this.currentIssue) return [];

      // 未配置首页轮播文案时：有封面则仅展示封面，否则什么都不显示
      const fallbackSlide = {
        value: this.currentIssue.id || this.currentIssue._id || 'current-issue',
        title: '',
        text: '',
        cover: currentCover,
        issueId: currentIssueId
      };
      return fallbackSlide.cover ? [fallbackSlide] : [];
    },

    hasContent() {
      return !!(this.heroSlides.length || this.issues.length || this.rankingItems.length || this.topics.length);
    }
  },
  onLoad() {
    this.setupHeaderLayout();
  },
  onShow() {
    this.loadWeeklyHome();
  },
  onUnload() {
    this.homeRequestId++;
    this.rankingRequestId++;
  },
  methods: {
    async loadWeeklyHome() {
      const requestId = ++this.homeRequestId;
      this.loading = !this.hasContent;
      this.loadFailed = false;
      const apply = result => {
        if (requestId !== this.homeRequestId) return;
        this.currentIssue = result.currentIssue;
        this.heroItems = result.heroItems;
        this.issues = result.issues;
        this.topics = result.topics;
        if (this.heroIndex >= this.heroSlides.length) this.heroIndex = 0;
        this.loading = false;
        if (Array.isArray(result.rankingItems)) {
          // 旧云函数已返回热榜，空榜也无需再请求。
          this.rankingRequestId++;
          this.rankingItems = result.rankingItems;
          this.rankingLoading = this.rankingFailed = false;
        } else {
          this.loadRanking();
        }
      };
      try {
        apply(await getWeeklyHomePreview({ context: this, onBackgroundUpdate: apply }));
      } catch (error) {
        if (requestId !== this.homeRequestId) return;
        this.loading = false;
        this.loadFailed = true;
      }
    },

    async loadRanking() {
      const requestId = ++this.rankingRequestId;
      this.rankingLoading = !this.rankingItems.length;
      this.rankingFailed = false;
      const apply = result => {
        if (requestId !== this.rankingRequestId) return;
        this.rankingItems = result.rankingItems;
        this.rankingLoading = false;
      };
      try {
        apply(await getWeeklyHomePreview({ mode: 'ranking', context: this, onBackgroundUpdate: apply }));
      } catch (error) {
        if (requestId !== this.rankingRequestId) return;
        this.rankingLoading = false;
        this.rankingFailed = !this.rankingItems.length;
      }
    },

    setupHeaderLayout() {
      try {
        const systemInfo = getSystemInfoCompat();
        let safeAreaTop = 0;
        if (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top > 0) {
          safeAreaTop = systemInfo.safeAreaInsets.top;
        } else if (systemInfo.statusBarHeight) {
          safeAreaTop = systemInfo.statusBarHeight;
        }
        if (safeAreaTop > 0) {
          this.pageInlineStyle = { '--weekly-safe-area-top': `${safeAreaTop}px` };
        }
      } catch (error) {
        console.warn('[weekly-home] setup header layout failed:', error);
      }
    },

    handleHeroChange(event) {
      const current = event && event.detail ? Number(event.detail.current) : 0;
      this.heroIndex = Number.isFinite(current) ? current : 0;
    },

    handleHeroTap(item) {
      if (item && item.issueId) {
        this.goIssueDetail({ id: item.issueId });
      }
    },

    goWeeklySelection() {
      uni.navigateTo({ url: '/pages-content/weekly-selection/weekly-selection' });
    },

    goIssueDetail(issue) {
      const id = issue && issue.id ? issue.id : '';
      if (!id) return;
      uni.navigateTo({
        url: `/pages-content/weekly-selection-detail/weekly-selection-detail?id=${encodeURIComponent(id)}`
      });
    },

    goWeeklyRanking() {
      uni.navigateTo({ url: '/pages-content/weekly-ranking/weekly-ranking' });
    },

    goPostDetail(item) {
      const postId = item && item.postId ? item.postId : '';
      if (postId) navigateToPostDetail(postId);
    },

    goWeeklyTopicSubmission() {
      uni.navigateTo({ url: '/pages-content/weekly-topic-submission/weekly-topic-submission' });
    },

    goTopicDetail(topic) {
      const id = topic && topic.id ? topic.id : '';
      if (!id) return;
      uni.navigateTo({
        url: `/pages-content/weekly-topic-detail/weekly-topic-detail?id=${encodeURIComponent(id)}`
      });
    },

    goBack() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        if (pages && pages.length > 1) {
          uni.navigateBack({ delta: 1 });
          return;
        }
      } catch (_) {}
      uni.switchTab({ url: '/pages/activity/activity' });
    }
  }
};
</script>

<style scoped>
.weekly-page {
  min-height: 100vh;
  background: var(--app-page-bg, #ffffff);
  color: var(--app-primary-text, #111111);
  box-sizing: border-box;
}

.weekly-header {
  position: relative;
  height: calc(var(--weekly-safe-area-top, 0px) + 88rpx);
  padding-top: var(--weekly-safe-area-top, 0px);
  background: var(--app-surface-bg, #ffffff);
  box-sizing: border-box;
}

.weekly-back-btn {
  position: absolute;
  left: 30rpx;
  bottom: 16rpx;
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  z-index: 2;
}

.back-icon {
  width: 22rpx;
  height: 38rpx;
  display: block;
  filter: var(--app-icon-filter, none);
}

.weekly-header-title {
  position: absolute;
  left: 120rpx;
  right: 120rpx;
  bottom: 24rpx;
  font-size: 30rpx;
  line-height: 40rpx;
  font-weight: 600;
  color: var(--app-primary-text, #000000);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.weekly-hero {
  position: relative;
  width: 100%;
  height: 1000rpx;
  background: #6f6f6f;
}

.hero-swiper {
  width: 100%;
  height: 100%;
}

.hero-slide {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 48rpx;
  box-sizing: border-box;
  overflow: hidden;
}

.hero-title {
  position: relative;
  z-index: 1;
  color: #111111;
  font-size: 28rpx;
  line-height: 38rpx;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-copy {
  position: relative;
  z-index: 1;
  width: 82%;
  margin-top: 14rpx;
  color: #111111;
  font-size: 22rpx;
  line-height: 30rpx;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.hero-slide.has-cover .hero-title {
  color: #ffffff;
}

.hero-slide.has-cover .hero-copy {
  color: rgba(255, 255, 255, 0.88);
}

.hero-dots {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 14rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 24rpx;
  pointer-events: none;
}

.hero-dot {
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.35);
}

.hero-dot.active {
  background: rgba(255, 255, 255, 0.72);
}

.weekly-content {
  padding: 46rpx 34rpx 64rpx;
  box-sizing: border-box;
}

.weekly-section + .weekly-section {
  margin-top: 58rpx;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24rpx;
}

.section-title {
  color: var(--app-primary-text, #111111);
  font-size: 34rpx;
  line-height: 44rpx;
  font-weight: 700;
}

.section-action {
  color: var(--app-secondary-text, #333333);
  font-size: 22rpx;
  line-height: 30rpx;
  white-space: nowrap;
}

.past-grid {
  margin-top: 24rpx;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 46rpx;
  align-items: start;
}

.past-card {
  position: relative;
  width: 100%;
  aspect-ratio: 0.76;
  box-sizing: border-box;
}

.rank-list {
  margin-top: 18rpx;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: repeat(5, minmax(34rpx, auto));
  grid-auto-flow: column;
  column-gap: 54rpx;
  row-gap: 2rpx;
}

.rank-row {
  min-height: 38rpx;
  display: flex;
  align-items: center;
}

.rank-placeholder {
  width: 80%;
  height: 20rpx;
  border-radius: 6rpx;
  background: var(--app-skeleton-block-bg, #e9edf3);
}

.rank-row:nth-child(even) .rank-placeholder {
  width: 56%;
}

.rank-retry, .weekly-state {
  padding: 36rpx 0;
  text-align: center;
  color: var(--app-secondary-text, #333);
  font-size: 26rpx;
}

.weekly-state {
  padding-top: 28vh;
}

.weekly-retry {
  width: 184rpx;
  margin: 28rpx auto 0;
  line-height: 76rpx;
  background: var(--app-control-soft-bg, #f5f6f7);
  border-radius: 38rpx;
}

.rank-index {
  width: 40rpx;
  color: #9a9a9a;
  font-size: 28rpx;
  line-height: 36rpx;
  flex-shrink: 0;
}

.rank-title {
  min-width: 0;
  flex: 1;
  color: #9a9a9a;
  font-size: 28rpx;
  line-height: 36rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topic-card {
  min-width: 0;
}

.topic-title {
  display: block;
  margin-top: 12rpx;
  min-width: 0;
  color: #9a9a9a;
  font-size: 28rpx;
  line-height: 36rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.topic-date {
  display: block;
  color: #9a9a9a;
  font-size: 22rpx;
  line-height: 30rpx;
}
</style>
