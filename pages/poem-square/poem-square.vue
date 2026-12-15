<template>
  <!-- #ifdef MP-WEIXIN -->
  <page-meta :page-style="'background-color: ' + appThemeVars['--app-page-bg'] + ';'" />
  <!-- #endif -->
  <view class="poem-square white-bg" :class="{ 'poem-square--wide-rail': hasLeftNavRail, 'poem-square--wide': isWideLayout }" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars]" @touchstart="touchStart" @touchend="touchEnd">
    <!-- 顶部栏 -->
    <top-bar @safe-area-ready="onSafeAreaReady">
      <template #center>
        <view class="poem-mode-tabs">
          <view
            class="poem-mode-tab"
            :class="{ 'poem-mode-tab--active': !isReadingMode }"
            aria-label="切换到原创"
            @tap="setPoemMode('original')"
          >
            <text class="poem-mode-tab-text">原创</text>
          </view>
          <view
            class="poem-mode-tab"
            :class="{ 'poem-mode-tab--active': isReadingMode }"
            aria-label="切换到读诗"
            @tap="setPoemMode('reading')"
          >
            <text class="poem-mode-tab-text">读诗</text>
          </view>
          <view class="poem-mode-indicator" :style="poemModeIndicatorStyle"></view>
        </view>
      </template>
    </top-bar>

    <view v-if="!isReadingMode && !showFollowingOnly" class="poem-filter-container" :style="poemFilterContainerStyle">
      <view
        class="poem-filter-trigger"
        :class="{ 'poem-filter-trigger--active': showPoemFilterPanel || isRandomPoemOrder }"
        aria-label="筛选诗歌"
        @tap.stop="togglePoemFilterPanel"
      >
        <image class="poem-filter-trigger-icon" src="/static/images/filter.png" mode="aspectFit" />
      </view>
      <AppMotion ref="poemFilterMotion" :visible="showPoemFilterPanel" placement="popover" @dismiss="closePoemFilterPanel">
          <view class="poem-filter-mask" @tap="$refs.poemFilterMotion.dismiss()"></view>
          <view class="poem-filter-panel app-motion-panel" @tap.stop>
              <view
                  class="poem-filter-option"
                  :class="{ 'poem-filter-option--active': !isRandomPoemOrder }"
                  @tap="setRandomPoemOrder(false)"
              >
                  全部诗歌
              </view>
              <view
                  class="poem-filter-option"
                  @tap="setFollowingFilterMode(true)"
              >
                  只看关注
              </view>
              <view
                  class="poem-filter-option"
                  :class="{ 'poem-filter-option--active': isRandomPoemOrder }"
                  @tap="setRandomPoemOrder(true)"
              >
                  随机刷新
              </view>
          </view>
      </AppMotion>
    </view>

    <view v-if="!isReadingMode" class="activity-entry-container" :style="activityEntryContainerStyle">
      <view class="activity-entry-btn">
        <image class="activity-entry-icon" src="/static/images/icons/activities.png" mode="aspectFit" />
      </view>
      <SquareSpeechBubble
        v-if="!isReadingMode && !showFollowingOnly && showSquareBubble"
        :text="squareBubble.text"
        @tap="openSquareBubble"
      />
    </view>

    <!-- 关注头像栏 - 只在关注模式下显示 -->
    <view v-if="!isReadingMode && showFollowingOnly" class="following-avatar-bar-wrapper" :style="followingAvatarBarStyle">
      <following-avatar-bar
        ref="followingAvatarBar"
        mode="poem-square"
        :selected-user-id="followingSelectedUserId"
        @select-user="onFollowingUserSelect"
        @back="exitFollowingMode"
      />
    </view>

    <view v-if="isReadingMode" class="poet-avatar-bar-wrapper" :style="poetAvatarBarStyle">
      <poet-avatar-bar ref="poetAvatarBar" :selected-poet-name="selectedPoetName" @select="onPoetSelect" />
    </view>

    <!-- 加载中骨架 -->
    <!-- 在存在关注组件时不显示骨架屏 -->
    <view v-if="isLoading && !hasAvatarBar">
      <skeleton
        pageType="poem"
        :hasFilterBar="false"
        filterBarType=""
      />
    </view>

    <!-- 内容列表 -->
    <view v-else :class="['square-mode-container', hasAvatarBar ? 'with-avatar-bar' : '', { 'square-mode-container--wide': isWideLayout }]" :style="poemContentContainerStyle">
      <view v-if="isLoading" class="empty-state"><text>加载中...</text></view>
      <view v-else-if="postList.length === 0" class="empty-state">
        <view class="empty-text">{{ !isReadingMode && showFollowingOnly ? '关注的人还没有发布诗歌哦～' : '还没刷出来，再等等~' }}</view>
        <view class="empty-subtext">{{ !isReadingMode && showFollowingOnly ? '去关注更多有趣的诗人吧！' : '去广场看看吧～' }}</view>
      </view>

      <view :key="'poem-font-' + poemFontRenderTick" id="post-list-container">
        <view v-if="useTwoColumnPoems" class="app-masonry-columns poem-masonry">
          <view class="app-masonry-column">
            <block v-for="entry in leftColumnPoems" :key="entry.item && entry.item._id ? entry.item._id : entry.index">
              <poem-card
                v-if="entry.item"
                :class="{ 'comment-preview-card': entry.item.commentCount > 0 }"
                :data-index="entry.index"
                :post="entry.item"
                :index="entry.index"
                :enable-series="!isReadingMode"
                :hide-creation-meta-when-collapsed="!isReadingMode"
                :show-signature="!isReadingMode"
                @card-tap="onPoemCardTap"
                @vote="onVote"
                @comment="openPoemDetail"
                @longpress="openPoemDetail"
                @signature-error="onSignatureError"
                @signature-load="onSignatureLoad"
              />
            </block>
          </view>
          <view class="app-masonry-column">
            <block v-for="entry in rightColumnPoems" :key="entry.item && entry.item._id ? entry.item._id : entry.index">
              <poem-card
                v-if="entry.item"
                :class="{ 'comment-preview-card': entry.item.commentCount > 0 }"
                :data-index="entry.index"
                :post="entry.item"
                :index="entry.index"
                :enable-series="!isReadingMode"
                :hide-creation-meta-when-collapsed="!isReadingMode"
                :show-signature="!isReadingMode"
                @card-tap="onPoemCardTap"
                @vote="onVote"
                @comment="openPoemDetail"
                @longpress="openPoemDetail"
                @signature-error="onSignatureError"
                @signature-load="onSignatureLoad"
              />
            </block>
          </view>
        </view>
        <block v-else v-for="(item, index) in postList" :key="item && item._id ? item._id : index">
          <poem-card
            v-if="item"
            :class="{ 'comment-preview-card': item.commentCount > 0 }"
            :data-index="index"
            :post="item"
            :index="index"
            :enable-series="!isReadingMode"
            :hide-creation-meta-when-collapsed="!isReadingMode"
            :show-signature="!isReadingMode"
            @card-tap="onPoemCardTap"
            @vote="onVote"
            @comment="openPoemDetail"
            @longpress="openPoemDetail"
            @signature-error="onSignatureError"
            @signature-load="onSignatureLoad"
          />
        </block>
      </view>

      <!-- 底部加载/结束提示 -->
      <view class="loading-footer">
        <text v-if="isLoadingMore" class="loading-footer-text">加载中...</text>
        <text v-else-if="hasMore && postList.length > 0" class="loading-footer-action" @tap="loadMorePoems">加载更多</text>
        <text v-else-if="!hasMore && postList.length > 0" class="loading-footer-text">—— 到底啦 ——</text>
      </view>
    </view>

    <!-- 顶部提示（用于调试滑动预加载阈值） -->
    <view v-if="showPageIndicator" class="page-indicator"></view>

    <!-- #ifndef MP-WEIXIN -->
    <app-tab-bar ref="customTabBar" />
    <!-- #endif -->
    <!-- 保持单根节点，页面可视区域观察器需要从页面根元素查询卡片。 -->
    <app-overlay-host />
  </view>
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';
// #ifndef MP-WEIXIN
import AppTabBar from '@/custom-tab-bar/index.vue';
// #endif
import skeleton from '@/components/skeleton/skeleton';
import topBar from '@/components/top-bar/top-bar.vue';
import FollowingAvatarBar from '@/components/following-avatar-bar/following-avatar-bar.vue';
import PoetAvatarBar from '@/components/poet-avatar-bar/poet-avatar-bar.vue';
import PoemCard from '@/components/poem/PoemCard.vue';
import { cloudCall } from '@/utils/cloudCall.js';
import { invalidatePostList } from '@/api-cache/post-list.js';
import { getFollowingPoems, invalidateFollowingPoems, getOriginalPoems, getMountainPoems, peekMountainPoems, ORIGINAL_POEMS_PAGE_SIZE } from '@/api-cache/poems.js';
import { getPostDetail } from '@/api-cache/post.js';
import { stagePostPreview } from '@/api-cache/detail-preview.js';
import { watchVisibleCommentPreviews } from '@/utils/visibleCommentPreviews.js';
import { consumePoemSquareRefresh, takePoemSquarePreload } from '@/utils/splashPreload.js';
import { scheduleTabPreload } from '@/utils/tabPreload.js';
import likeIcon from '@/utils/likeIcon.js';
import {
  generateRandomBackgroundColor,
  toggleArrayItemExpansion,
  updatePostsUIProperties,
    mergePostLists
} from '@/utils/uiHelpers.js';
import { navigateToPostDetail } from '@/utils/navigation.js';
import { togglePostLike } from '@/utils/likeService.js';
import cacheManager from '@/cache/core/manager.js';
import { getLatestLikeStatus } from '@/utils/likeStatusSync.js';
import fileUrlCache from '@/cache/core/file-url';
import { updateTabBarStatus } from '@/utils/tabBarCompatibility.js';
import activityBadge from '@/cache/stores/activity-badge.js';
import SquareSpeechBubble from '@/components/SquareSpeechBubble.vue';
import { getSquareBubbleConfig, SQUARE_BUBBLE_TARGETS } from '@/api-cache/square-bubble.js';
import { getShareAppMessageConfig, getShareTimelineConfig } from '@/utils/shareHelper.js';
import { attachPoemDisplayFields } from '@/utils/poemDisplay.js';
import { patchAppState, setUserSession } from '@/utils/app-state.js';
import { formatErrorForLog } from '@/utils/error-log.js';
import { getSystemInfoCompat, getWindowInfoCompat } from '@/utils/system-info.js';
import { isUserLoggedIn, requireLogin } from '@/utils/authHelper.js';
import { replayBuiltinHuiwenFontReady } from '@/utils/builtinFontReady.js';

const PAGE_SIZE = ORIGINAL_POEMS_PAGE_SIZE;
const SQUARE_BUBBLE_READ_KEY = 'squareBubble:lastRead';

export default {
  mounted() {
    watchVisibleCommentPreviews(this,
      () => this.feedVisible && !this.isLoading && this.postList,
      () => [this.useTwoColumnPoems, this.poemFontRenderTick]);
  },
  onShow() {
    this.feedVisible = true;
    // #ifndef MP-WEIXIN
    try { uni.hideTabBar({ animation: false }); } catch (e) {}
    // #endif
    updateTabBarStatus(this, 1);
    const refresh = consumePoemSquareRefresh();
    const openMode = uni.getStorageSync('poemFeed:openMode');
    if (openMode) uni.removeStorageSync('poemFeed:openMode');
    this.loadSquareBubble();

    try { activityBadge.refreshActivityBadge({ context: this }); } catch (_) {}

    if (refresh.original || refresh.reading) this._poemModeStates = {};
    if (openMode && openMode !== this.poemMode) {
      // 切换时直接加载目标首批，避免保存已失效的列表后再次恢复。
      this.togglePoemMode({ discardCurrent: refresh[this.poemMode] });
      return;
    }
    if (refresh[this.poemMode]) {
      console.log('【poem-square】检测到刷新标记，强制刷新诗歌广场数据');

      this.applyLocalState({
        page: 0,
        hasMore: true,
        isLoading: true,
        isLoadingMore: false,
        _loadingLock: false
      });

      this.getIndexData(() => {
        this.applyLocalState({ isLoading: false });
      });
      return;
    }
    // 检查缓存新鲜度：从其他页面返回时触发SWR检查
    try {
      if (!this.isRandomPoemOrder && this.hasEverLoaded && this.postList.length > 0) {
        if (this.isReadingMode) {
          getMountainPoems({ page: 0, pageSize: PAGE_SIZE, context: this, filterByPoet: this.selectedPoetName }).catch(() => {});
        } else if (this.showFollowingOnly) {
          getFollowingPoems({ page: 0, pageSize: PAGE_SIZE, context: this }).catch(() => {});
        } else {
          getOriginalPoems({ page: 0, pageSize: PAGE_SIZE, context: this }).catch(() => {});
        }
      }
    } catch (_) {}
    
    // 回到页面时，用缓存对齐当前可见帖子的点赞状态
    try { this.syncLikeStatusFromCache && this.syncLikeStatusFromCache(); } catch (_) {}
  },
  onReachBottom() {
    this.loadMorePoems();
  },
  watch: {
    viewportFillWatchKey() {
      if (!this.isLoading && this.hasMore && this.postList.length > 0) {
        this.scheduleEnsureViewportFilled({ resetCounter: true });
      }
    }
  },
  components: { AppMotion,
    skeleton,
    topBar,
    FollowingAvatarBar,
    PoetAvatarBar,
    PoemCard,
    SquareSpeechBubble,
    // #ifndef MP-WEIXIN
    AppTabBar
    // #endif
  },
  data() {
    return {
      postList: [],
      feedVisible: false,
      page: 0,
      hasMore: true,
      isLoading: true,
      isLoadingMore: false,
      hasEverLoaded: false,
      lastUsedColorIndex: -1,
      backgroundColors: ['#a4c4bd', '#c9cfcf', '#906161', '#909388'],
      showPageIndicator: false,
      votingInProgress: {},
      // 安全区域高度
      safeAreaTop: 44,
      // 只看关注模式
      showFollowingOnly: false,
      showPoemFilterPanel: false,
      poemMode: 'original',
      randomPoemOrder: false,
      selectedPoetName: null,
      // 关注头像栏选中的用户ID
      followingSelectedUserId: null,
      // 加载锁定标志，防止重复触发加载
      _loadingLock: false,
      squareBubble: { enabled: false, text: '', target: 'weekly' },
      squareBubbleReadKey: '',
      poemFontRenderTick: 0
    };
  },
  computed: {
    isReadingMode() { return this.poemMode === 'reading'; },
    isRandomPoemOrder() { return !this.isReadingMode && this.randomPoemOrder; },
    poemModeIndicatorStyle() {
      const index = this.isReadingMode ? 1 : 0;
      const translateX = index * 50 + 25;
      return `left: calc(${translateX}% - 22rpx);`;
    },
    hasAvatarBar() { return this.isReadingMode || this.showFollowingOnly; },
    useTwoColumnPoems() {
      return !!(this.appLayout && this.appLayout.poemColumns >= 2);
    },
    viewportFillWatchKey() {
      const layout = this.appLayout || {};
      return `${layout.poemColumns || 1}:${layout.windowWidth || 0}:${layout.windowHeight || 0}`;
    },
    leftColumnPoems() {
      const list = Array.isArray(this.postList) ? this.postList : [];
      const out = [];
      for (let i = 0; i < list.length; i += 2) {
        out.push({ item: list[i], index: i });
      }
      return out;
    },
    rightColumnPoems() {
      const list = Array.isArray(this.postList) ? this.postList : [];
      const out = [];
      for (let i = 1; i < list.length; i += 2) {
        out.push({ item: list[i], index: i });
      }
      return out;
    },
    poemFilterContainerStyle() {
      const offset = this.hasLeftNavRail ? '66px' : '153rpx';
      return { top: `calc(var(--app-safe-area-top, 0px) + ${offset})` };
    },
    activityEntryContainerStyle() {
      const offset = this.hasLeftNavRail ? '58px' : '122rpx';
      return { top: `calc(var(--app-safe-area-top, 0px) + ${offset})` };
    },
    followingAvatarBarStyle() {
      const offset = this.hasLeftNavRail ? '128px' : '274rpx';
      return { top: `calc(var(--app-safe-area-top, 0px) + ${offset})` };
    },
    poetAvatarBarStyle() {
      const offset = this.hasLeftNavRail ? '66px' : '150rpx';
      return { top: `calc(var(--app-safe-area-top, 0px) + ${offset})` };
    },
    poemContentContainerStyle() {
      if (this.hasLeftNavRail) {
        const offset = this.isReadingMode ? '170px' : (this.hasAvatarBar ? '230px' : '126px');
        return { paddingTop: `calc(var(--app-safe-area-top, 0px) + ${offset})` };
      }
      const offsetRpx = this.isReadingMode ? 350 : (this.hasAvatarBar ? 474 : 274);
      return { paddingTop: `calc(var(--app-safe-area-top, 0px) + ${offsetRpx}rpx)` };
    },
    squareBubbleKey() {
      return JSON.stringify([this.squareBubble.text, this.squareBubble.target]);
    },
    showSquareBubble() {
      return !!(this.squareBubble.enabled && this.squareBubble.text && this.squareBubbleKey !== this.squareBubbleReadKey);
    }
  },
    onLoad(options) {
    // 处理 GitHub 登录回调
    if (options.githubLogin === 'success' && options.loginData) {
      try {
        const loginData = JSON.parse(decodeURIComponent(options.loginData));
        console.log('✅ [poem-square] GitHub 登录成功，用户信息:', loginData.user);
        
        setUserSession(loginData.user, loginData.user._openid || loginData.user.openid);
        patchAppState({
          isLoggedIn: true,
          _loginProcessCompleted: true
        });
        
        // 缓存用户信息
        uni.setStorageSync('userInfo', loginData.user);
        uni.setStorageSync('userOpenId', loginData.user._openid || loginData.user.openid);
        
        uni.showToast({
          title: '登录成功',
          icon: 'success',
          duration: 2000
        });
      } catch (error) {
        console.error(`[poem-square] GitHub login payload parse failed: ${formatErrorForLog(error)}`);
      }
    }
    
    // 注册全局点赞变更事件（跨页实时更新）
    // replaced invalid registration
    try { uni.$on && uni.$on('like-changed', this.onGlobalLikeChanged); } catch (_) {}
    try { uni.$on && uni.$on('follow-changed', this.onFollowChanged); } catch (_) {}
    // #ifdef MP-WEIXIN
    this._fontLoadedHandler = (payload) => {
      try {
        this.onBuiltinFontLoaded(payload);
      } catch (error) {
        console.warn(`[poem-square] font-loaded handler failed: ${formatErrorForLog(error)}`);
      }
    };
    try { uni.$on && uni.$on('font-loaded', this._fontLoadedHandler); } catch (_) {}
    replayBuiltinHuiwenFontReady(this, 'onBuiltinFontLoaded', '[poem-square]');
    // #endif
    try { activityBadge.refreshActivityBadge({ context: this }); } catch (_) {}
    // 设备安全区初始化
    this.debugSafeArea();
    consumePoemSquareRefresh();
    if (options.mode === 'reading' || uni.getStorageSync('poemFeed:openMode') === 'reading') {
      this.poemMode = 'reading';
      this.getIndexData();
      return;
    }
    // 在首帧渲染前同步接收开屏准备的数据；失效/超时则走原有加载路径。
    // 开屏已处理的标记不会在 onShow 再次清空首屏；新标记在首次请求前处理。
    const startupPosts = takePoemSquarePreload();
    if (startupPosts !== null) {
      this.applyLocalState({
        postList: startupPosts.map(post => this.normalizePoemCardPost(post)),
        page: 1,
        hasMore: startupPosts.length === PAGE_SIZE,
        hasEverLoaded: true,
        isLoading: false,
        isLoadingMore: false,
        _loadingLock: false
      });
      this.syncLikeStatusFromCache();
      this.convertCloudUrls(this.postList).catch(() => {});
      this.scheduleEnsureViewportFilled({ resetCounter: true });
      scheduleTabPreload();
    } else {
      this.getIndexData(() => scheduleTabPreload());
    }
  },
  onHide() {
    this.feedVisible = false;
    this.showPoemFilterPanel = false;
  },
  onUnload() {
    this.feedVisible = false;
    try { uni.$off && uni.$off('like-changed', this.onGlobalLikeChanged); } catch (_) {}
    try { uni.$off && uni.$off('follow-changed', this.onFollowChanged); } catch (_) {}
    // #ifdef MP-WEIXIN
    try { uni.$off && this._fontLoadedHandler && uni.$off('font-loaded', this._fontLoadedHandler); } catch (_) {}
    this._fontLoadedHandler = null;
    // #endif
    this._postListRequestId = (this._postListRequestId || 0) + 1;
    clearTimeout(this._scrollTimer);
    clearTimeout(this._viewportFillTimer);
  },
  onPullDownRefresh() {
    console.log('【poem-square】📱 下拉刷新，重新获取数据');
    if (!this.isRandomPoemOrder) {
      invalidatePostList({ isPoem: true, isOriginal: !this.isReadingMode, ...(this.isReadingMode ? { excludeAnonymous: true } : {}) });
    }
    if (this.isReadingMode) this.$refs.poetAvatarBar?.refresh();
    else invalidateFollowingPoems();
    this.getIndexData(() => {
      console.log('【poem-square】✅ 下拉刷新完成，停止刷新动画');
      uni.stopPullDownRefresh();
    });
  },
  onPageScroll(e) {
    this._poemScrollTop = e.scrollTop;
    // 增加防抖时间到300ms，减少频繁触发
    if (this._scrollTimer) clearTimeout(this._scrollTimer);
    this._scrollTimer = setTimeout(() => {
      // 双重检查：防止在定时器期间状态已变化
      if (!this.hasMore || this.isLoadingMore || this.isLoading || this._loadingLock) return;

      try {
        const winH = this.getViewportHeight();
        if (!winH) return;
        uni.createSelectorQuery().in(this).select('#post-list-container').boundingClientRect((rect) => {
          if (!rect || !rect.height) return;
          const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : ((rect.top || 0) + rect.height);
          const distanceToBottom = rectBottom - winH;
          const preloadThreshold = winH * 1.5;
          if (distanceToBottom < preloadThreshold) {
            this.loadMorePoems();
          }
        }).exec();
      } catch (_) {}
    }, 300); // 增加防抖时间到300ms
  },
  methods: {
    getViewportHeight() {
      if (typeof window !== 'undefined' && Number(window.innerHeight) > 0) {
        return window.innerHeight;
      }
      if (this.appLayout && Number(this.appLayout.windowHeight) > 0) {
        return this.appLayout.windowHeight;
      }
      try {
        const info = getWindowInfoCompat();
        return Number(info && info.windowHeight) || 0;
      } catch (_) {
        return 0;
      }
    },
    loadMorePoems() {
      if (!this.hasMore || this.isLoadingMore || this.isLoading || this._loadingLock) return;
      this.showPageIndicator = true;
      this.getPostList(() => {
        this.showPageIndicator = false;
      });
    },
    scheduleEnsureViewportFilled({ resetCounter = false } = {}) {
      if (resetCounter) {
        this._viewportAutoFillCount = 0;
      }
      if (this._viewportFillTimer) {
        clearTimeout(this._viewportFillTimer);
        this._viewportFillTimer = null;
      }
      if (!this.hasMore || this.isLoading || this.isLoadingMore || this._loadingLock) return;
      if (!Array.isArray(this.postList) || this.postList.length === 0) return;
      if ((this._viewportAutoFillCount || 0) >= 4) return;
      if (typeof this.$nextTick !== 'function') return;

      this.$nextTick(() => {
        this._viewportFillTimer = setTimeout(() => {
          this._viewportFillTimer = null;
          this.checkViewportFill();
        }, 80);
      });
    },
    checkViewportFill() {
      if (!this.hasMore || this.isLoading || this.isLoadingMore || this._loadingLock) return;
      if (!Array.isArray(this.postList) || this.postList.length === 0) return;
      if ((this._viewportAutoFillCount || 0) >= 4) return;

      try {
        const winH = this.getViewportHeight();
        if (!winH) return;
        uni.createSelectorQuery().in(this).select('#post-list-container').boundingClientRect((rect) => {
          if (!rect || !rect.height) return;
          if (!this.hasMore || this.isLoading || this.isLoadingMore || this._loadingLock) return;
          const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : ((rect.top || 0) + rect.height);
          // 宽屏双列等场景下首屏内容不足一屏（无法触发页面滚动）时自动补载下一页
          if (rectBottom <= winH + 120) {
            this._viewportAutoFillCount = (this._viewportAutoFillCount || 0) + 1;
            this.getPostList();
          }
        }).exec();
      } catch (_) {}
    },
    setPoemMode(mode) {
      const target = mode === 'reading' ? 'reading' : 'original';
      if (target === this.poemMode) return;
      this.togglePoemMode();
    },
    togglePoemMode({ discardCurrent = false } = {}) {
      if (this.$refs.poemFilterMotion?.rendered) {
        this.$refs.poemFilterMotion.dismiss(() => this.togglePoemMode({ discardCurrent }));
        return;
      }
      const states = this._poemModeStates || (this._poemModeStates = {});
      states[this.poemMode] = !discardCurrent && !this.isLoading ? {
        postList: this.postList, page: this.page, hasMore: this.hasMore,
        hasEverLoaded: this.hasEverLoaded, scrollTop: this._poemScrollTop || 0
      } : null;
      this.poemMode = this.isReadingMode ? 'original' : 'reading';
      this.showPoemFilterPanel = false;
      this._postListRequestId = (this._postListRequestId || 0) + 1;
      clearTimeout(this._scrollTimer);
      clearTimeout(this._viewportFillTimer);
      const saved = states[this.poemMode];
      this._poemScrollTop = saved?.scrollTop || 0;
      this.showPageIndicator = false;
      if (saved) {
        const { scrollTop, ...feed } = saved;
        this.applyLocalState({ ...feed, isLoading: false, isLoadingMore: false, _loadingLock: false });
        this.syncLikeStatusFromCache();
        this.scheduleEnsureViewportFilled({ resetCounter: true });
      } else {
        this.getIndexData();
      }
      this.$nextTick(() => uni.pageScrollTo({ scrollTop: this._poemScrollTop, duration: 0 }));
    },
    onPoetSelect(poetName) {
      if (this.selectedPoetName === poetName) return;
      this.selectedPoetName = poetName;
      this.getIndexData();
    },
    async loadSquareBubble() {
      try {
        const readKey = uni.getStorageSync(SQUARE_BUBBLE_READ_KEY);
        if (typeof readKey === 'string' && readKey) this.squareBubbleReadKey = readKey;
      } catch (_) {}
      try {
        this.squareBubble = await getSquareBubbleConfig(this);
      } catch (error) {
        console.warn('[poem-square] 气泡配置加载失败:', error);
      }
    },
    openSquareBubble() {
      if (!this.showSquareBubble) return;
      const target = SQUARE_BUBBLE_TARGETS.find(item => item.value === this.squareBubble.target);
      if (!target) return;
      // 先记录当前气泡，返回页面或重新打开应用时不再重复提醒。
      this.squareBubbleReadKey = this.squareBubbleKey;
      try { uni.setStorageSync(SQUARE_BUBBLE_READ_KEY, this.squareBubbleReadKey); } catch (_) {}
      if (target.value === 'activities') {
        this.navigateToActivityList();
        return;
      }
      if (target.type === 'switchTab') {
        uni.switchTab({ url: target.url });
        return;
      }
      uni.navigateTo({ url: target.url });
    },
    applyLocalState(partial = {}) {
      Object.keys(partial).forEach((path) => {
        const value = partial[path];
        if (!path.includes('.')) {
          this[path] = value;
          return;
        }

        const segments = path.split('.');
        let target = this;
        for (let index = 0; index < segments.length - 1; index += 1) {
          const key = segments[index];
          if (!target[key] || typeof target[key] !== 'object') {
            target[key] = {};
          }
          target = target[key];
        }
        target[segments[segments.length - 1]] = value;
      });
    },

    onSafeAreaReady(height) {
      const parsedHeight = Number(height);
      const safeAreaTop = Number.isFinite(parsedHeight) && parsedHeight >= 0 ? parsedHeight : 44;
      if (this.safeAreaTop === safeAreaTop) return;
      this.applyLocalState({
        safeAreaTop
      });
    },

    onBuiltinFontLoaded(payload = {}) {
      const loadedFontFamily = payload && payload.fontFamily ? payload.fontFamily : '';
      if (loadedFontFamily && loadedFontFamily !== '汇文明朝') return;
      if (this._poemFontRenderApplied) return;

      this._poemFontRenderApplied = true;
      this.poemFontRenderTick += 1;
      console.log('[poem-square] font-loaded rerender', {
        loadedFontFamily,
        poemFontRenderTick: this.poemFontRenderTick
      });
    },
    // 调试安全区域
    debugSafeArea() {
      try {
        // 获取系统信息
        const systemInfo = getSystemInfoCompat();
        console.log('【poem-square】系统信息:', {
          statusBarHeight: systemInfo.statusBarHeight,
          safeAreaInsets: systemInfo.safeAreaInsets,
          safeArea: systemInfo.safeArea,
          windowHeight: systemInfo.windowHeight,
          screenHeight: systemInfo.screenHeight,
          platform: systemInfo.platform
        });

        // 动态设置安全区域 - 优先使用safeAreaInsets.top，其次使用statusBarHeight
        let safeAreaTop = 0;

        // #ifdef APP-PLUS || APP-HARMONY
        // 在app端和鸿蒙端，优先使用safeAreaInsets.top
        if (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top > 0) {
          safeAreaTop = systemInfo.safeAreaInsets.top;
          console.log('【poem-square】使用safeAreaInsets.top作为安全区域:', safeAreaTop);
        } else if (systemInfo.statusBarHeight) {
          safeAreaTop = systemInfo.statusBarHeight;
          console.log('【poem-square】使用statusBarHeight作为安全区域:', safeAreaTop);
        }
        // #endif

        // #ifdef H5
        // 在H5端，使用statusBarHeight
        if (systemInfo.statusBarHeight) {
          safeAreaTop = systemInfo.statusBarHeight;
          console.log('【poem-square】使用statusBarHeight作为安全区域:', safeAreaTop);
        }
        // #endif

        console.log('【poem-square】最终safeAreaTop值:', safeAreaTop);

        // 设置页面数据
        if (!safeAreaTop) {
          // #ifdef H5
          safeAreaTop = 0;
          // #endif

          // #ifndef H5
          safeAreaTop = Number(
            (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top) ||
            systemInfo.statusBarHeight ||
            0
          ) || 44;
          // #endif
        }

        this.applyLocalState({
          safeAreaTop: safeAreaTop
        });

        // 设置CSS变量 - 适配不同平台
        try {
          // #ifdef H5
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.style.setProperty('--safe-area-top', safeAreaTop + 'px');
            console.log('【poem-square】H5端CSS变量设置成功: --safe-area-top =', safeAreaTop + 'px');
          }
          // #endif

          // #ifdef APP-PLUS || APP-HARMONY
          // 在app端和鸿蒙端，通过page的style设置CSS变量
          const pages = getCurrentPages();
          if (pages.length > 0) {
            const currentPage = pages[pages.length - 1];
            if (currentPage && currentPage.$el) {
              currentPage.$el.style.setProperty('--safe-area-top', safeAreaTop + 'px');
              console.log('【poem-square】APP/鸿蒙端CSS变量设置成功: --safe-area-top =', safeAreaTop + 'px');
            }
          }
          // #endif
        } catch (cssError) {
          console.log('【poem-square】CSS变量设置失败，使用数据绑定方式:', cssError);
        }

        // 备用方案：直接修改页面根元素样式
        try {
          // #ifdef APP-PLUS || APP-HARMONY
          const app = getApp();
          if (app.globalData) {
            app.globalData.safeAreaTop = safeAreaTop;
          }
          // #endif
        } catch (_) {}

      } catch (error) {
        console.error(`[poem-square] safe area setup failed: ${formatErrorForLog(error)}`);
        // 使用默认值
        this.applyLocalState({
          safeAreaTop: 44
        });
      }
    },

    getIndexData(callback) {
      // 命中首批缓存时也要让上一轮加载失效。
      this._postListRequestId = (this._postListRequestId || 0) + 1;
      clearTimeout(this._viewportFillTimer);
      this._viewportFillTimer = null;
      this.showPageIndicator = false;
      console.log('【poem-square】开始获取数据，callback:', typeof callback);
      console.log('【poem-square】当前状态:', {
        isLoading: this.isLoading,
        postListLength: this.postList.length,
        page: this.page,
        hasMore: this.hasMore,
        showFollowingOnly: this.showFollowingOnly,
        safeAreaTop: this.safeAreaTop
      });

      // 判断是否是用户筛选操作
      const isUserFiltering = !this.isReadingMode && this.showFollowingOnly && this.followingSelectedUserId;

      if (isUserFiltering || this.isRandomPoemOrder) {
        this.applyLocalState({
          postList: [],
          page: 0,
          hasMore: true,
          isLoading: true,
          isLoadingMore: false,
          _loadingLock: false
        });
        this.getPostList(() => {
          this.applyLocalState({ isLoading: false });
          if (typeof callback === 'function') {
            callback();
          }
        });
        return;
      }

      // 非筛选模式：先尝试从缓存获取第一页数据，立即显示给用户
      let cachedData = null;
      try {
        if (this.isReadingMode) {
          // 读诗首帧只读取当前诗人对应的第一页，不扫描所有持久化分页。
          cachedData = peekMountainPoems({ pageSize: PAGE_SIZE, filterByPoet: this.selectedPoetName });
        } else if (!this.showFollowingOnly) {
          const ns = cacheManager.namespace('posts:list', { persistent: true, maxItems: 256 });
          try { ns.clearInfiniteCache?.(); } catch (_) {}
          cachedData = ns.get(`page:0:size:${PAGE_SIZE}:poem:true:orig:true`);
        }
      } catch (e) {
        console.error(`[poem-square-cache] cache read failed: ${formatErrorForLog(e)}`);
      }
      
      if (Array.isArray(cachedData)) {
        console.log('✅ [poem-square-cache] 发现缓存数据，立即显示，数量:', cachedData.length);
        // 处理缓存数据
        const visibleList = cachedData.filter(post => post && (!this.isReadingMode || !post.isAnonymous)).map(post => ({ ...post }));
        
        visibleList.forEach((p) => {
          this.normalizePoemCardPost(p);
        });
        
        // 立即显示缓存数据
        this.applyLocalState({ 
          postList: visibleList,
          page: 1,  // 缓存数据已经显示第一页，下一页是第1页
          hasMore: cachedData.length === PAGE_SIZE,
          isLoading: false,  // 先显示缓存，不显示loading
          isLoadingMore: false,
          hasEverLoaded: true,
          _loadingLock: false
        });
        // 新鲜缓存直接展示，不能在 100ms 后再强刷掉刚交接的首屏。
        this.syncLikeStatusFromCache();
        this.convertCloudUrls(this.postList).catch(() => {});
        if (typeof this.scheduleEnsureViewportFilled === 'function') {
          this.scheduleEnsureViewportFilled({ resetCounter: true });
        }
        if (typeof callback === 'function') callback();
      } else {
        // 没有缓存，正常加载
        console.log('⚠️ [poem-square-cache] 没有找到缓存数据，正常加载');
        this.applyLocalState({ 
          postList: [], 
          page: 0, 
          hasMore: true,
          isLoading: true,
          isLoadingMore: false,
          _loadingLock: false
        });
        this.getPostList(() => { 
          console.log('【poem-square】getPostList 完成，设置 isLoading: false');
          this.applyLocalState({ isLoading: false });
          if (typeof callback === 'function') {
            console.log('【poem-square】执行回调函数');
            callback();
          }
        });
      }
    },
    // 切换只看关注模式
    togglePoemFilterPanel() {
      this.applyLocalState({
        showPoemFilterPanel: !this.showPoemFilterPanel
      });
    },

    closePoemFilterPanel() {
      if (!this.showPoemFilterPanel) {
        return;
      }

      this.applyLocalState({
        showPoemFilterPanel: false
      });
    },

    setRandomPoemOrder(enabled) {
      if (this.$refs.poemFilterMotion?.rendered) {
        this.$refs.poemFilterMotion.dismiss(() => this.setRandomPoemOrder(enabled));
        return;
      }
      this.closePoemFilterPanel();
      if (!enabled && !this.isRandomPoemOrder) return;
      this.randomPoemOrder = enabled;
      this._poemScrollTop = 0;
      clearTimeout(this._scrollTimer);
      this.getIndexData();
      uni.pageScrollTo({ scrollTop: 0, duration: 0 });
    },

    setFollowingFilterMode(onlyFollowing) {
      if (this.$refs?.poemFilterMotion?.rendered) {
        this.$refs.poemFilterMotion.dismiss(() => this.setFollowingFilterMode(onlyFollowing));
        return;
      }
      if (onlyFollowing === this.showFollowingOnly) {
        this.closePoemFilterPanel();
        return;
      }

      if (onlyFollowing) {
        this.toggleFollowingFilter();
        return;
      }

      this.exitFollowingMode();
    },

    onFollowChanged(change) {
      if (change.phase !== 'confirmed' || this.isReadingMode || !this.showFollowingOnly) return;
      this.$refs.followingAvatarBar?.refresh();
      this.toggleFollowingFilter();
    },
    toggleFollowingFilter() {
      console.log('【poem-square】进入只看关注模式');
      this.randomPoemOrder = false;
      
      this.applyLocalState({
        showFollowingOnly: true,
        showPoemFilterPanel: false,
        postList: [],
        page: 0,
        hasMore: true,
        isLoading: true,
        followingSelectedUserId: null
      });
      
      // 重新加载数据
      this.getIndexData();
    },

    navigateToActivityList() {
      uni.switchTab({
        url: '/pages/activity/activity',
        success: () => {
          try { activityBadge.markActivitySeen(); } catch (_) {}
        }
      });
    },

    // 退出关注模式（由头像栏的返回按钮触发）
    exitFollowingMode() {
      console.log('【poem-square】退出只看关注模式');
      
      this.applyLocalState({
        showFollowingOnly: false,
        showPoemFilterPanel: false,
        postList: [],
        page: 0,
        hasMore: true,
        isLoading: true,
        followingSelectedUserId: null
      });
      
      // 重新加载数据
      this.getIndexData();
    },

    // 关注头像栏用户选择处理
    onFollowingUserSelect(userId) {
      console.log('【poem-square】选择关注用户:', userId);

      // 如果选择的用户没变，不做处理
      if (this.followingSelectedUserId === userId) {
        return;
      }

      // 更新选中状态并重新加载帖子
      this.applyLocalState({
        followingSelectedUserId: userId,
        page: 0,
        hasMore: true,
        isLoading: true
      });
      this.getIndexData();
    },
    generateRandomBackgroundColor() {
      const result = generateRandomBackgroundColor(this.backgroundColors, this.lastUsedColorIndex);
      this.lastUsedColorIndex = result.index;
      return result.color;
    },
    normalizePoemCardPost(post) {
      if (!post) return post;

      const latestLike = getLatestLikeStatus(post._id);
      if (latestLike) {
        post.votes = latestLike.votes;
        post.isVoted = latestLike.isVoted;
      }
      post.backgroundColor = post.backgroundColor || this.generateRandomBackgroundColor();
      post.textColor = post.textColor || '#222';
      post.isExpanded = false;
      post.authorSignature = this.isBrokenSignatureUrl(post.authorSignature) ? '' : (post.authorSignature || '');
      post.likeIcon = likeIcon && likeIcon.getLikeIcon ? likeIcon.getLikeIcon(post.votes || 0, !!post.isVoted) : '';

      const normalized = attachPoemDisplayFields(post);
      post.displayContent = normalized.displayContent;
      post.displayHighlightLines = normalized.displayHighlightLines;

      if (post.isSeries) {
        post.seriesExpanded = false;
        post.seriesLoading = false;
        post.currentSeriesIndex = 0;
        post.seriesPoems = Array.isArray(normalized.displaySeriesPoems) ? normalized.displaySeriesPoems : [];
      } else if (!Array.isArray(post.seriesPoems)) {
        post.seriesPoems = [];
      }

      return post;
    },
    async getPostList(cb, options = {}) {
      const { forceRefresh = false } = options || {};
      const requestPage = this.page;
      // 双重检查：防止重复调用（首次加载时isLoading为true是正常的）
      const isFirstLoad = this.page === 0;
      if (!isFirstLoad && (this.isLoadingMore || this._loadingLock)) {
        console.log('【poem-square】正在加载中或已锁定，跳过请求');
        if (typeof cb === 'function') cb();
        return;
      }
      // 设置加载锁定（首次加载时isLoading已经设置为true）
      if (!isFirstLoad) {
        this._loadingLock = true;
        this.applyLocalState({ isLoadingMore: true });
      }
      const requestId = this._postListRequestId = (this._postListRequestId || 0) + 1;
      const excludePostIds = isFirstLoad || !this.isRandomPoemOrder
        ? []
        : this.postList.map(post => post._id).filter(Boolean);
      // 提前进入可能复用开屏的短超时请求。仅为仍在显示的模式重试首批。
      const loadWithRetry = async load => {
        try {
          return await load();
        } catch (error) {
          if (requestId !== this._postListRequestId || !isFirstLoad || error?.code !== 'TIMEOUT') throw error;
          return load();
        }
      };
      try {
        if (this.isReadingMode) {
          const list = await loadWithRetry(() => getMountainPoems({
            page: requestPage, pageSize: PAGE_SIZE, context: this, forceRefresh,
            filterByPoet: this.selectedPoetName,
            onBackgroundUpdate: newPosts => {
              if (requestId !== this._postListRequestId || requestPage !== 0) return;
              this.updateFeedFirstPage(newPosts, requestId);
            }
          }));
          await this.processPostList(list, cb, requestId);
          return;
        }
        // 根据模式选择不同的云函数
        const isFollowingMode = this.showFollowingOnly;
        
        // 只看关注模式使用 getFollowingPoems（带缓存）
        if (isFollowingMode) {
          console.log('【poem-square】准备调用关注诗歌API', this.followingSelectedUserId ? `(筛选用户: ${this.followingSelectedUserId})` : '');
          const list = await getFollowingPoems({
            page: requestPage,
            pageSize: PAGE_SIZE,
            context: this,
            forceRefresh,
            filterByUserId: this.followingSelectedUserId || undefined,
            // SWR后台更新回调：关注诗歌后台更新完成时调用
            onBackgroundUpdate: async (newPosts) => {
              if (requestId !== this._postListRequestId || requestPage !== 0) return;
              console.log(' [SWR-PoemSquare-Following] 后台更新完成', newPosts?.length);
              if (Array.isArray(newPosts) && newPosts.length > 0 && this.showFollowingOnly) {
                try {
                  const visibleList = newPosts.filter(p => p && !p.isAnonymous);
                  visibleList.forEach((p) => {
                    this.normalizePoemCardPost(p);
                  });
                  
                  // 转换 cloud:// URLs
                  await this.convertCloudUrls(visibleList);
                  if (requestId !== this._postListRequestId) return;
                  
                  // 只在数据有变化时更新
                  const currentPostIds = this.postList.slice(0, PAGE_SIZE).map(p => p._id).join(',');
                  const newPostIds = visibleList.map(p => p._id).join(',');
                  if (currentPostIds !== newPostIds) {
                    const existingLaterPosts = this.postList.slice(PAGE_SIZE);
                    this.applyLocalState({
                      postList: [...visibleList, ...existingLaterPosts]
                    });
                    console.log(' [SWR-PoemSquare-Following] 页面数据已后台更新');
                  }
                } catch (error) {
                  console.error(`[SWR-PoemSquare-Following] background update processing failed: ${formatErrorForLog(error)}`);
                }
              }
            }
          });
          await this.processPostList(list, cb, requestId);
          return;
        }

        // 全部模式使用原创诗歌API
        const loadOriginalPoems = () => getOriginalPoems({
          page: requestPage,
          pageSize: PAGE_SIZE,
          randomPoems: this.isRandomPoemOrder,
          ...(this.isRandomPoemOrder ? { excludePostIds } : {}),
          context: this,
          forceRefresh,
          // SWR后台更新回调：原创诗歌后台更新完成时调用
          onBackgroundUpdate: async (newPosts) => {
            if (requestId !== this._postListRequestId || requestPage !== 0) return;
            console.log(' [SWR-PoemSquare-Original] 后台更新完成', newPosts?.length);
            if (Array.isArray(newPosts) && newPosts.length > 0 && !this.showFollowingOnly && this.page === 0) {
              try {
                const visibleList = newPosts.filter(Boolean);
                visibleList.forEach((p) => {
                  this.normalizePoemCardPost(p);
                });
                
                // 转换 cloud:// URLs
                await this.convertCloudUrls(visibleList);
                if (requestId !== this._postListRequestId || this.page !== 0) return;
                
                // 只在数据有变化时更新
                const currentPostIds = this.postList.slice(0, PAGE_SIZE).map(p => p._id).join(',');
                const newPostIds = visibleList.map(p => p._id).join(',');
                if (currentPostIds !== newPostIds) {
                  const existingLaterPosts = this.postList.slice(PAGE_SIZE);
                  this.applyLocalState({
                    postList: [...visibleList, ...existingLaterPosts]
                  });
                  console.log(' [SWR-PoemSquare-Original] 页面数据已后台更新');
                }
              } catch (error) {
                console.error(`[SWR-PoemSquare-Original] background update processing failed: ${formatErrorForLog(error)}`);
              }
            }
          }
        });
        
        const list = await loadWithRetry(loadOriginalPoems);
        await this.processPostList(list, cb, requestId);
      } catch (e) {
        if (requestId !== this._postListRequestId) return;
        console.error(`[poem-square] getPostList failed: ${formatErrorForLog(e)}`);
        uni.showToast({ title: '加载失败', icon: 'none' });
        // 只有非首次加载时才设置isLoadingMore
        if (this.page !== 0) {
          this.applyLocalState({ isLoadingMore: false });
        }
        this._loadingLock = false;
        if (typeof cb === 'function') cb();
      }
    },
    
    async updateFeedFirstPage(posts, requestId) {
      if (!Array.isArray(posts)) return;
      const visibleList = posts.filter(post => post && !post.isAnonymous)
        .map(post => this.normalizePoemCardPost({ ...post }));
      await this.convertCloudUrls(visibleList);
      if (requestId !== this._postListRequestId) return;
      this.applyLocalState({ postList: [...visibleList, ...this.postList.slice(PAGE_SIZE)] });
      this.syncLikeStatusFromCache();
    },
    async processPostList(list, cb, requestId = this._postListRequestId) {
      if (requestId !== this._postListRequestId) return;
      const visibleList = list.filter(p => p && (!(this.isReadingMode || this.showFollowingOnly) || !p.isAnonymous));
      
      visibleList.forEach((p) => {
        this.normalizePoemCardPost(p);
      });
      
      // 客户端安全网：转换任何未转换的 cloud:// URLs
      await this.convertCloudUrls(visibleList);
      if (requestId !== this._postListRequestId) return;
      
      const isFirstPage = this.page === 0;
      const prevLength = Array.isArray(this.postList) ? this.postList.length : 0;
      let newPostList;
      if (isFirstPage) {
        // 第一页必须以服务端返回为准，避免缓存里的旧分页混入当前列表。
        newPostList = visibleList;
      } else {
        // 加载更多：合并并去重
        const existingIds = new Set(this.postList.map(post => post._id).filter(Boolean));
        const uniqueNewPosts = visibleList.filter(post => post && post._id && !existingIds.has(post._id));
        newPostList = this.postList.concat(uniqueNewPosts);
        console.log('【poem-square】去重：新帖子', visibleList.length, '去重后', uniqueNewPosts.length);
      }
      
      this.applyLocalState({
        postList: newPostList,
        page: this.page + 1,
        hasEverLoaded: true,
        hasMore: list.length === PAGE_SIZE
      });
      // URL 转换期间也可能收到其他页面的点赞事件。
      this.syncLikeStatusFromCache();
      
      // authorSignature已从云函数返回，无需额外获取
      console.log('【poem-square】数据处理完成');
      
      // 只有非首次加载时才设置isLoadingMore
      if (this.page !== 0) {
        this.applyLocalState({ isLoadingMore: false });
      }
      this._loadingLock = false;
      if (typeof cb === 'function') {
        console.log('【poem-square】执行回调函数');
        cb(newPostList); // 传递新列表数据给回调
      }
      if (this.hasMore && (isFirstPage || newPostList.length > prevLength)) {
        this.scheduleEnsureViewportFilled({ resetCounter: isFirstPage });
      }
    },
    onPoemCardTap(payload = {}) {
      const index = Number(payload.index);
      const item = this.postList[index];
      if (item && item.isSeries && item.seriesExpanded) {
        this.onSeriesCardTap(payload);
        return;
      }
      return this.togglePostExpansion(payload);
    },
    togglePostExpansion(payload = {}) {
      const index = Number(payload.index);
      const item = this.postList[index];
      
      if (!item) return;
      
      console.log('【poem-square】点击卡片', { 
        index, 
        isSeries: item.isSeries, 
        seriesExpanded: item.seriesExpanded,
        seriesBlocks: item.seriesBlocks,
        seriesPoems: item.seriesPoems
      });
      
      // 如果是组诗且未展开，则展开组诗
      if (item.isSeries && !item.seriesExpanded) {
        return this.expandSeriesPost(index);
      }
      
      // 普通卡片的展开/折叠
      const newPostList = toggleArrayItemExpansion(this.postList, index);
      this.applyLocalState({ postList: newPostList });
    },

    async expandSeriesPost(index) {
      const item = this.postList[index];
      if (!item || item.seriesLoading) return;
      let seriesPoems = attachPoemDisplayFields(item).displaySeriesPoems;
      let seriesBlocks = item.seriesBlocks;

      // 兼容旧列表接口/持久缓存仅返回前三首的记录，展开前按需补齐。
      if (!seriesPoems.length || Number(item.seriesBlockCount) > seriesPoems.length) {
        // 令牌跟随这张卡片；加载下一页不应取消补齐，刷新后的卡片则不接收旧结果。
        const loadingId = this._seriesLoadingId = (this._seriesLoadingId || 0) + 1;
        const findLoadingCard = () => this.postList.findIndex(post => post._id === item._id && post.seriesLoading === loadingId);
        const loadingList = [...this.postList];
        loadingList[index] = { ...item, seriesLoading: loadingId };
        this.applyLocalState({ postList: loadingList });
        try {
          const result = await getPostDetail(item._id, { forceRefresh: true, context: this });
          seriesPoems = attachPoemDisplayFields(result.post).displaySeriesPoems;
          if (!seriesPoems.length || Number(result.post.seriesBlockCount) > seriesPoems.length) {
            throw new Error('组诗详情不完整');
          }
          seriesBlocks = result.post.seriesBlocks;
        } catch (error) {
          const currentIndex = findLoadingCard();
          if (currentIndex < 0) return;
          const nextList = [...this.postList];
          nextList[currentIndex] = { ...nextList[currentIndex], seriesLoading: false };
          this.applyLocalState({ postList: nextList });
          console.error(`[poem-square] load series failed: ${formatErrorForLog(error)}`);
          uni.showToast({ title: '组诗加载失败，请重试', icon: 'none' });
          return;
        }
        index = findLoadingCard();
        if (index < 0) return;
      }

      const nextList = [...this.postList];
      nextList[index] = {
        ...nextList[index],
        seriesBlocks,
        seriesPoems,
        seriesBlockCount: seriesPoems.length,
        seriesLoading: false,
        seriesExpanded: true,
        currentSeriesIndex: 0
      };
      this.applyLocalState({ postList: nextList });
    },
    
    // 组诗卡片点击处理
    onSeriesCardTap(payload = {}) {
      const index = Number(payload.index);
      const item = this.postList[index];
      
      if (!item || !item.isSeries || !item.seriesExpanded) return;
      
      const currentIndex = item.currentSeriesIndex || 0;
      const nextIndex = currentIndex + 1;
      
      console.log('【poem-square】组诗翻页', { currentIndex, nextIndex, total: item.seriesPoems.length });
      
      // 如果是最后一页，收起组诗
      if (nextIndex >= item.seriesPoems.length) {
        const newPostList = [...this.postList];
        newPostList[index] = {
          ...item,
          seriesExpanded: false,
          currentSeriesIndex: 0
        };
        this.applyLocalState({ postList: newPostList });
        return;
      }
      
      // 翻到下一页
      const newPostList = [...this.postList];
      newPostList[index] = {
        ...item,
        currentSeriesIndex: nextIndex
      };
      this.applyLocalState({ postList: newPostList });
    },
    
    // 计算组诗卡片的变换效果（已废弃，保留以防其他地方调用）
    getSeriesCardTransform(poemIndex, currentIndex) {
      return 'translateY(0) scale(1)';
    },
    openPoemDetail({ postId, index } = {}) {
      if (!postId) return;
      const post = this.postList[index];
      if (post?._id === postId) stagePostPreview(post);
      navigateToPostDetail(postId);
    },

    // authorSignature已从云函数返回，不再需要fetchAuthorSignature函数

    isBrokenSignatureUrl(url) {
      return !!(url && this._brokenSignatureUrls && this._brokenSignatureUrls.has(url));
    },

    rememberBrokenSignatureUrl(url) {
      if (!url) return;
      if (!this._brokenSignatureUrls) {
        this._brokenSignatureUrls = new Set();
      }
      this._brokenSignatureUrls.add(url);
    },

    getSignatureErrorUrl(payload = {}) {
      if (payload.signature) {
        return String(payload.signature);
      }
      const e = payload.nativeEvent || payload;
      const dataset = (e.currentTarget && e.currentTarget.dataset) || (e.target && e.target.dataset) || {};
      if (dataset.signature) {
        return String(dataset.signature);
      }

      const detailMsg = e.detail && e.detail.errMsg ? String(e.detail.errMsg) : '';
      const targetMsg = e.target && e.target.errMsg ? String(e.target.errMsg) : '';
      const message = detailMsg || targetMsg;
      const match = message.match(/GET\s+(\S+)\s+(?:404|\(Not Found\))/i);
      return match ? match[1] : '';
    },

    hideBrokenSignature(payload = {}) {
      const nativeEvent = payload.nativeEvent || payload;
      const nativeDataset = (nativeEvent.currentTarget && nativeEvent.currentTarget.dataset) || (nativeEvent.target && nativeEvent.target.dataset) || {};
      const dataset = {
        ...nativeDataset,
        signature: payload.signature || nativeDataset.signature,
        postid: payload.postId || nativeDataset.postid,
        index: payload.index !== undefined ? payload.index : nativeDataset.index
      };
      const failedUrl = this.getSignatureErrorUrl(payload);
      const postId = dataset.postid ? String(dataset.postid) : '';
      const rawIndex = dataset.index;
      const index = rawIndex !== undefined && rawIndex !== null ? Number(rawIndex) : -1;

      this.rememberBrokenSignatureUrl(failedUrl);

      const currentList = Array.isArray(this.postList) ? this.postList : [];
      let changed = false;
      const nextList = currentList.map((post, currentIndex) => {
        if (!post || !post.authorSignature) return post;

        const matchesIndex = Number.isInteger(index) && index >= 0 && currentIndex === index;
        const matchesPostId = postId && String(post._id || post.id || '') === postId;
        const matchesUrl = failedUrl && post.authorSignature === failedUrl;

        if (!matchesIndex && !matchesPostId && !matchesUrl) return post;
        if (failedUrl && post.authorSignature !== failedUrl) return post;

        changed = true;
        return {
          ...post,
          authorSignature: ''
        };
      });

      if (changed) {
        this.applyLocalState({
          postList: nextList
        });
      }

      return { postId, failedUrl, changed };
    },

    // 签名图片加载成功
    onSignatureLoad(payload) {
      console.log('【poem-square】签名图片加载成功:', payload);
    },

    // 签名图片加载失败
    onSignatureError(payload) {
      const result = this.hideBrokenSignature(payload);
      console.warn('[poem-square] hidden broken signature image', result);
    },
    
    // 客户端转换 cloud:// URLs 为 HTTP URLs（安全网）
    async convertCloudUrls(posts) {
      if (!posts || posts.length === 0) return;
      
      // 收集所有需要转换的 cloud:// URLs
      const cloudUrls = [];
      posts.forEach(post => {
        if (post.authorSignature && post.authorSignature.startsWith('cloud://')) {
          cloudUrls.push(post.authorSignature);
        }
        if (post.authorAvatar && post.authorAvatar.startsWith('cloud://')) {
          cloudUrls.push(post.authorAvatar);
        }
      });
      
      if (cloudUrls.length === 0) return;
      
      console.log('【poem-square】客户端转换 cloud:// URLs，数量:', cloudUrls.length);
      
      try {
        // 使用 fileUrlCache 批量转换
        const urlMap = await fileUrlCache.getTempUrls(cloudUrls);
        
        // 更新帖子数据
        posts.forEach(post => {
          if (post.authorSignature && urlMap[post.authorSignature]) {
            post.authorSignature = urlMap[post.authorSignature];
          }
          if (post.authorAvatar && urlMap[post.authorAvatar]) {
            post.authorAvatar = urlMap[post.authorAvatar];
          }
        });
        
        console.log('【poem-square】cloud:// URLs 转换完成');
      } catch (error) {
        console.error(`[poem-square] cloud URL conversion failed: ${formatErrorForLog(error)}`);
      }
    },
    
    applyPoemLikeState(postId, state) {
      const update = list => list.map(post => post._id === postId ? {
        ...post, votes: state.votes, isVoted: state.isLiked, likeIcon: state.likeIcon
      } : post);
      if (this.postList.some(post => post._id === postId)) {
        this.applyLocalState({ postList: update(this.postList) });
      }
      for (const saved of Object.values(this._poemModeStates || {})) {
        if (saved) saved.postList = update(saved.postList);
      }
    },
    onVote(payload = {}) {
      // 未登录不能点赞，提示去登录
      if (!isUserLoggedIn()) {
        requireLogin({ content: '点赞需要登录，请先登录' });
        return;
      }
      console.log('【poem-square】点赞事件触发', payload);
      const postId = payload.postId;
      const index = Number(payload.index);

      if (!postId) {
        console.error('【poem-square】点赞失败：postId为空');
        uni.showToast({ title: '点赞失败：帖子ID缺失', icon: 'none' });
        return;
      }
      
      if (this.votingInProgress[postId]) {
        console.log('【poem-square】正在点赞中，跳过重复请求');
        return;
      }
      
      const list = this.postList;
      const originalVotes = Number(list[index].votes) || 0;
      const wasVoted = !!list[index].isVoted;
      
      console.log('【poem-square】点赞参数', { postId, index, originalVotes, wasVoted });

      // 立即更新UI，提供即时反馈
      const optimisticVotes = wasVoted ? Math.max(0, originalVotes - 1) : originalVotes + 1;
      const optimisticItem = {
        ...list[index],
        votes: optimisticVotes,
        isVoted: !wasVoted,
        likeIcon: likeIcon.getLikeIcon(optimisticVotes, !wasVoted)
      };
      const optimisticList = list.slice();
      optimisticList[index] = optimisticItem;
      // 批量更新：标记投票进行中 + 乐观更新列表
      this.applyLocalState({ 
        [`votingInProgress.${postId}`]: true,
        postList: optimisticList 
      });

      togglePostLike(postId, {
        pageTag: 'poem-square',
        context: this,
        currentVotes: originalVotes,
        currentIsLiked: wasVoted,
        requireAuth: true
      }).then((result) => {
        console.log('【poem-square】服务返回结果:', result);
        if (result.success) {
          this.applyPoemLikeState(postId, result);
          console.log('【poem-square】服务调用成功，数据已同步');
          return;
        }

        const rollback = result.rollback || {
          votes: originalVotes,
          isLiked: wasVoted,
          likeIcon: likeIcon.getLikeIcon(originalVotes, wasVoted)
        };
        console.warn('【poem-square】服务返回失败，回滚UI');
        this.applyPoemLikeState(postId, rollback);
        uni.showToast({ title: result?.message || '点赞失败', icon: 'none' });
      }).catch((err) => {
        console.error(`[poem-square] vote request failed: ${formatErrorForLog(err)}`);
        this.applyPoemLikeState(postId, { votes: originalVotes, isLiked: wasVoted,
          likeIcon: likeIcon.getLikeIcon(originalVotes, wasVoted) });
        uni.showToast({ title: '操作失败', icon: 'none' });
      }).finally(() => {
        this.applyLocalState({ [`votingInProgress.${postId}`]: false });
      });
    },

    // 跨页同步：监听全局点赞变更
    onGlobalLikeChanged(e = {}) {
      try {
        const postId = e.postId;
        if (!postId) return;
        const list = this.postList || [];
        const idx = list.findIndex(p => p && (p._id === postId || p.id === postId));
        if (idx > -1) {
          const votes = typeof e.votes === 'number' ? e.votes : (list[idx].votes || 0);
          const isLiked = typeof e.isLiked === 'boolean' ? e.isLiked : !!list[idx].isVoted;
          const next = list.slice();
          next[idx] = {
            ...list[idx],
            votes,
            isVoted: isLiked,
            likeIcon: likeIcon.getLikeIcon(votes, isLiked)
          };
          this.applyLocalState({ postList: next });
        }
      } catch (_) {}
    },
    touchStart() {},
    touchEnd() {},
    // 从 like:status 缓存对齐当前列表的点赞状态（兜底：跨页返回时也能更新）
    syncLikeStatusFromCache() {
      try {
        const list = Array.isArray(this.postList) ? this.postList : [];
        if (!list.length) return;
        // 页面显示只对齐当前 UI；列表缓存由实际点赞操作和变更事件同步。
        let changed = false;
        const next = list.slice();
        for (let i = 0; i < next.length; i += 1) {
          const p = next[i]; if (!p || !p._id) continue;
          const s = getLatestLikeStatus(p._id);
          if (s && ((p.votes || 0) !== s.votes || !!p.isVoted !== !!s.isVoted)) {
            p.votes = s.votes; p.isVoted = s.isVoted; p.likeIcon = likeIcon.getLikeIcon(s.votes, s.isVoted);
            changed = true;
          }
        }
        if (changed) this.applyLocalState({ postList: next });
      } catch (err) { console.warn(`[poem-square] syncLikeStatusFromCache failed: ${formatErrorForLog(err)}`); }
    },
    
    // 分享到好友/群聊
    onShareAppMessage(res) {
      return getShareAppMessageConfig({
        title: 'poementer',
        path: this.isReadingMode ? '/pages/poem-square/poem-square?mode=reading' : '/pages/poem-square/poem-square'
      });
    },
    
    // 分享到朋友圈
    onShareTimeline() {
      return getShareTimelineConfig({
        title: 'poementer',
        query: this.isReadingMode ? 'mode=reading' : ''
      });
    }
  }
};
</script>

<style scoped>
/* 字体已在App.vue中全局预加载，这里不再需要重复定义 */

.white-bg {
  background: var(--app-page-bg, #fff);
  min-height: 100vh;
  /* 状态栏安全区已由列表内联 paddingTop（--app-safe-area-top）预留，
     iOS/微信端再叠加 env(safe-area-inset-top) 会重复留白。 */
}
.square-mode-container {
  padding-left: 100rpx;
  padding-right: 100rpx;
  padding-bottom: 100rpx;
  margin-bottom: 200rpx;
  /* paddingTop 通过内联样式动态设置 */
}

.square-mode-container.with-avatar-bar {
  /* paddingTop 通过内联样式动态设置 */
  display: flex;
  flex-direction: column;
  align-items: stretch;
}
.empty-state { text-align: center; padding: 100rpx 0; color: var(--app-muted-text, #999); }
.empty-text { font-size: 32rpx; margin-bottom: 10rpx; color: var(--app-secondary-text, #666); }
.empty-subtext { font-size: 24rpx; color: var(--app-muted-text, #999); }

.loading-footer { text-align: center; color: var(--app-secondary-text, #666); padding: 30rpx 0 120rpx; }
.loading-footer-text { font-size: 26rpx; color: var(--app-muted-text, #999); }
.loading-footer-action { display: inline-block; padding: 12rpx 32rpx; border-radius: 999rpx; font-size: 26rpx; color: var(--app-secondary-text, #666); background: var(--app-subtle-surface-bg, #f2f2f2); cursor: pointer; }
.page-indicator { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(0,0,0,.7); color: #fff; padding: 20rpx 40rpx; border-radius: 40rpx; z-index: 1000; font-size: 28rpx; }
.page-indicator-text { text-align: center; }

/* 顶部筛选按钮 */
.poem-filter-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  background: transparent;
}

.poem-filter-container {
  position: absolute;
  top: calc(var(--safe-area-top, 44px) + 153rpx);
  right: 30rpx;
  z-index: 999;
}

.poem-filter-trigger {
  width: 64rpx;
  height: 64rpx;
  border-radius: 18rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  transition: all 0.3s ease;
}

.poem-filter-trigger:active {
  transform: scale(0.92);
  opacity: 0.7;
}

.poem-filter-trigger--active {
  background: transparent;
}

.poem-filter-trigger-icon {
  width: 40rpx;
  height: 40rpx;
  filter: var(--app-filter-icon-filter, none);
}

.poem-filter-panel {
  z-index: 2;
  position: absolute;
  top: 74rpx;
  right: 0;
  width: 332rpx;
  padding: 24rpx;
  border-radius: 20rpx;
  background: var(--app-elevated-bg, #ffffff);
  box-shadow: var(--app-surface-shadow, 0 16rpx 40rpx rgba(0, 0, 0, 0.12));
  border: var(--app-surface-border-line, none);
  box-sizing: border-box;
}

.poem-filter-option {
  min-width: 92rpx;
  padding: 10rpx 18rpx;
  border-radius: 999rpx;
  background: var(--app-subtle-surface-bg, #f1efed);
  font-size: 24rpx;
  line-height: 34rpx;
  color: var(--app-secondary-text, #5a524e);
  text-align: center;
  box-sizing: border-box;
}

.poem-filter-option + .poem-filter-option {
  margin-top: 12rpx;
}

.poem-filter-option--active {
  background: var(--app-accent-color, #6d6565);
  color: #ffffff;
}

.poem-mode-tabs {
  position: relative;
  top: -4rpx;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  height: 100rpx;
}

.poem-mode-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 104rpx;
  height: 100%;
  padding: 0 8rpx;
  box-sizing: border-box;
}

.poem-mode-tab:active {
  transform: scale(0.96);
}

.poem-mode-tab-text {
  font-size: 30rpx;
  line-height: 1;
  color: var(--app-secondary-text, #999);
  font-weight: 500;
  transition: color 0.2s ease, transform 0.2s ease;
}

.poem-mode-tab--active .poem-mode-tab-text {
  color: var(--app-primary-text, #000);
  font-weight: 600;
  transform: scale(1.02);
}

.poem-mode-indicator {
  position: absolute;
  bottom: 22rpx;
  width: 44rpx;
  height: 6rpx;
  border-radius: 3rpx;
  background: var(--app-primary-text, #333);
  transition: left 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}

.activity-entry-container {
  position: absolute;
  top: calc(var(--safe-area-top, 44px) + 122rpx);
  left: 30rpx;
  z-index: 5;
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
  max-width: 530rpx;
}

.activity-entry-btn {
  flex-shrink: 0;
  width: 120rpx;
  min-height: 114rpx;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.activity-entry-icon {
  width: 120rpx;
  height: 98rpx;
  display: block;
  filter: var(--app-activity-entry-icon-filter, none);
  opacity: var(--app-activity-entry-icon-opacity, 1);
}

.poet-avatar-bar-wrapper { position: absolute; left: 0; right: 0; z-index: 10; }
.poet-avatar-bar-wrapper :deep(.avatar-bar-container) { padding-top: 0; }

/* 关注头像栏定位 */
.following-avatar-bar-wrapper {
  position: absolute;
  top: calc(var(--safe-area-top, 44px) + 100rpx); /* 使用动态变量的安全区域高度 */
  left: 0;
  right: 0;
  z-index: 10;
}

.following-avatar-bar-wrapper :deep(.avatar-bar-container) {
  padding-top: 0;
}

.poem-square--wide-rail {
  padding-left: var(--app-nav-rail-width, 0px);
  padding-right: var(--app-safe-area-right, 0px);
  box-sizing: border-box;
}

.poem-square--wide-rail .activity-entry-container {
  left: calc(var(--app-nav-rail-width, 0px) + 24px);
}

.poem-square--wide-rail .poem-filter-container {
  right: calc(var(--app-safe-area-right, 0px) + 24px);
}

.poem-square--wide-rail .poet-avatar-bar-wrapper,
.poem-square--wide-rail .following-avatar-bar-wrapper {
  left: var(--app-nav-rail-width, 0px);
  right: var(--app-safe-area-right, 0px);
}

.square-mode-container--wide {
  max-width: 1080px;
  margin-left: auto;
  margin-right: auto;
  margin-bottom: 0;
  padding-left: 24px;
  padding-right: 24px;
  padding-bottom: calc(36px + var(--app-safe-area-bottom, 0px));
  box-sizing: border-box;
}

.poem-masonry :deep(.poem-card) {
  margin-bottom: 20px;
}
</style>
