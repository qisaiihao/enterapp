<template>
    <!-- #ifdef MP-WEIXIN -->
    <page-meta :page-style="'background-color: ' + appThemeVars['--app-page-bg'] + ';'" />
    <!-- #endif -->
    <view class="page-wrapper" :class="{ 'is-scrolling': isTouchScrolling, 'page-wrapper--wide-rail': hasLeftNavRail }" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars]">
        <view class="container" :class="{ 'container--wide-rail': hasLeftNavRail }">
            <page-tabs ref="pageTabs" :current-tab="currentTab" @tab-change="onTabChange"></page-tabs>

            <view class="square-mode-container" :style="squareContainerStyle">
                <swiper
                    class="page-swiper"
                    :current="swiperCurrent"
                    @change="onSwiperChange"
                    @touchstart="onSwiperTouchStart"
                    @touchmove="onSwiperTouchMove"
                    @touchend="onSwiperTouchEnd"
                    :duration="300"
                    :disable-touch="isInnerSwiperTouching"
                    :circular="false"
                    :indicator-dots="false"
                    :autoplay="false"
                    :skip-hidden-item-layout="false"
                    :easing-function="easeOutCubic"
                >
                    <swiper-item>
                        <feed-list
                            :key="'home-feed-' + homeFeedRenderKey"
                            class="swiper-page"
                            :posts="homeFeedPosts"
                            :hide-empty="showingOutbox"
                            :preview-active="feedVisible && swiperCurrent === 0"
                            :is-loading="homeFeedIsLoading"
                            :load-failed="homeLoadFailed"
                            :is-loading-more="homeFeedIsLoadingMore"
                            :has-more="homeFeedHasMore"
                            :has-ever-loaded="homeFeedHasEverLoaded"
                            :refresher-triggered="isRefreshing"
                            :swiper-heights="swiperHeights"
                            :show-poem-author="false"
                            :list-type="homeFeedListType"
                            :expanded="allPostsExpanded"
                            container-id="post-list-container"
                            empty-text="还没有帖子哦～"
                            empty-subtext="快来发布第一条帖子吧！"
                            end-text="--- 我是有底线的 ---"
                            :scroll-enabled="!isSwiping"
                            :refresher-enabled="!isSwiping"
                            @refresh="onHomeRefresh"
                            @load-more="loadHomeMore"
                            @scroll-top="onHomeFeedScroll"
                            @avatar-error="onAvatarError"
                            @avatar-load="onAvatarLoad"
                            @navigate-to-user="handleNavigateToUser"
                            @preview-image="handlePreviewImage"
                            @image-error="onImageError"
                            @image-load="onHomeImageLoad"
                            @tag-click="handleTagClick"
                            @vote="handleVote"
                            @comment-click="handleCommentClick"
                            @like-icon-error="onLikeIconError"
                            @inner-swiper-touch-change="onInnerSwiperTouchChange"
                            @touch-start="onTouchStart"
                            @touch-move="onTouchMove"
                            @touch-end="onTouchEnd"
                        >
                            <template #filter>
                                <poem-outbox :active="feedVisible && swiperCurrent === 0" :post-ids="homeTopPostIds"
                                    @visibility-change="showingOutbox = $event" />
                            </template>
                        </feed-list>
                    </swiper-item>

                    <swiper-item>
                        <feed-list
                            class="swiper-page"
                            :posts="followingPostList"
                            :preview-active="feedVisible && swiperCurrent === 1"
                            :is-loading="followingIsLoading"
                            :load-failed="followingLoadFailed"
                            :is-loading-more="followingIsLoadingMore"
                            :has-more="followingHasMore"
                            :has-ever-loaded="followingHasEverLoaded"
                            :refresher-triggered="isRefreshing"
                            :swiper-heights="swiperHeights"
                            :show-poem-author="false"
                            list-type="following"
                            :expanded="allPostsExpanded"
                            container-id="following-list-container"
                            empty-text="关注的人还没有发帖"
                            empty-subtext="去关注更多有趣的人吧！"
                            end-text="--- 没有更多了呢 ---"
                            :scroll-enabled="!isSwiping"
                            :refresher-enabled="!isSwiping"
                            @refresh="onFollowingRefresh"
                            @load-more="loadFollowingPosts"
                            @avatar-error="onAvatarError"
                            @avatar-load="onAvatarLoad"
                            @navigate-to-user="handleNavigateToUser"
                            @preview-image="handlePreviewImage"
                            @image-error="onImageError"
                            @image-load="onImageLoad"
                            @tag-click="handleTagClick"
                            @vote="handleVote"
                            @comment-click="handleCommentClick"
                            @like-icon-error="onLikeIconError"
                            @inner-swiper-touch-change="onInnerSwiperTouchChange"
                            @touch-start="onTouchStart"
                            @touch-move="onTouchMove"
                            @touch-end="onTouchEnd"
                        >
                            <template #filter>
                                <following-avatar-bar
                                    v-if="swiperCurrent === 1"
                                    ref="followingAvatarBar"
                                    :selected-user-id="followingSelectedUserId"
                                    @select-user="onFollowingUserSelect"
                                    @back="onFollowingAvatarBarBack"
                                />
                            </template>
                        </feed-list>
                    </swiper-item>

                    <swiper-item>
                        <feed-list
                            class="swiper-page"
                            :posts="discussionPostList"
                            :preview-active="feedVisible && swiperCurrent === 2"
                            :is-loading="discussionIsLoading"
                            :load-failed="discussionLoadFailed"
                            :is-loading-more="discussionIsLoadingMore"
                            :has-more="discussionHasMore"
                            :has-ever-loaded="discussionHasEverLoaded"
                            :refresher-triggered="isRefreshing"
                            :swiper-heights="swiperHeights"
                            list-type="discussion"
                            :expanded="allPostsExpanded"
                            container-id="discussion-list-container"
                            empty-text="讨论区暂无内容"
                            empty-subtext="快来发起第一个话题吧！"
                            end-text="--- 没有更多讨论了 ---"
                            :scroll-enabled="!isSwiping"
                            :refresher-enabled="!isSwiping"
                            @refresh="onDiscussionRefresh"
                            @load-more="loadDiscussionPosts"
                            @avatar-error="onAvatarError"
                            @avatar-load="onAvatarLoad"
                            @navigate-to-user="handleNavigateToUser"
                            @preview-image="handlePreviewImage"
                            @image-error="onImageError"
                            @image-load="onImageLoad"
                            @tag-click="handleTagClick"
                            @vote="handleVote"
                            @comment-click="handleCommentClick"
                            @like-icon-error="onLikeIconError"
                            @inner-swiper-touch-change="onInnerSwiperTouchChange"
                            @touch-start="onTouchStart"
                            @touch-move="onTouchMove"
                            @touch-end="onTouchEnd"
                        />
                    </swiper-item>
                </swiper>
                <view
                    v-if="swiperCurrent === 0"
                    class="home-filter-layer"
                    :style="homeFilterLayerStyle"
                >

                    <view class="home-filter-container">
                        <view
                            class="home-filter-trigger"
                            :class="{
                                'home-filter-trigger--active': showHomeFilterPanel || showNormalPostsOnly || isRandomHomeOrder,
                                'home-filter-trigger--morph': filterScrolledMode
                            }"
                            @tap.stop="onHomeFilterTriggerTap"
                        >
                            <image class="home-filter-trigger-icon" src="/static/images/filter.png" mode="aspectFit" />
                            <view
                                class="home-filter-triangle"
                                :class="{ 'home-filter-triangle--down': allPostsExpanded }"
                            ></view>
                        </view>
                        <AppMotion ref="homeFilterMotion" :visible="showHomeFilterPanel" placement="popover" @dismiss="closeHomeFilterPanel">
                            <view class="home-filter-mask" @tap="$refs.homeFilterMotion.dismiss()"></view>
                            <view class="home-filter-panel app-motion-panel" @tap.stop>
                                <view
                                    class="home-filter-option"
                                    :class="{ 'home-filter-option--active': !showNormalPostsOnly && !isRandomHomeOrder }"
                                    @tap="setNormalPostsFilter(false)"
                                >
                                    显示全部
                                </view>
                                <view
                                    class="home-filter-option"
                                    :class="{ 'home-filter-option--active': showNormalPostsOnly }"
                                    @tap="setNormalPostsFilter(true)"
                                >
                                    只看普通帖子
                                </view>
                                <view
                                    class="home-filter-option"
                                    :class="{ 'home-filter-option--active': isRandomHomeOrder }"
                                    @tap="setHomeFeedMode('random')"
                                >
                                    随机刷新
                                </view>
                                <view
                                    class="home-filter-option"
                                    :class="{ 'home-filter-option--active': !allPostsExpanded }"
                                    @tap="setPostsDisplayMode(false)"
                                >
                                    略缩显示
                                </view>
                                <view
                                    class="home-filter-option"
                                    :class="{ 'home-filter-option--active': allPostsExpanded }"
                                    @tap="setPostsDisplayMode(true)"
                                >
                                    全文显示
                                </view>
                            </view>
                        </AppMotion>
                    </view>
                </view>
            </view>

            <app-tab-bar ref="customTabBar" />

        </view>

    </view>
    <GuideSpot v-if="communityStep" :step="communityStep" @next="advanceCommunity" @skip="dismissCommunity()" />
    <app-overlay-host />
</template>

<script>
import GuideSpot from '@/components/GuideSpot.vue';
import communityGuide from '@/mixins/communityGuide.js';
import AppMotion from '@/components/overlay/AppMotion.vue';
// 组件导入
import skeleton from '@/components/skeleton/skeleton';
import pageTabs from '@/components/page-tabs/page-tabs';
import PostItem from '@/components/PostItem.vue';
import FeedList from '@/components/FeedList.vue';
import PoemOutbox from '@/components/PoemOutbox.vue';
import FollowingAvatarBar from '@/components/following-avatar-bar/following-avatar-bar.vue';
// #ifndef MP-WEIXIN
import AppTabBar from '@/custom-tab-bar/index.vue';
// #endif

// API 缓存导入
import { getUnreadCount } from '@/api-cache/unread.js';
import { getContentPoemFeed, invalidateContentPoemFeed } from '@/api-cache/poem-reco.js';
import { getHomePosts, peekHomePosts, invalidateHomePosts } from '@/api-cache/home-posts.js';
import { getPostDetail } from '@/api-cache/post.js';
import { isPublicPreview } from '@/api-cache/detail-preview.js';
import { poemOutboxRows, dismissPoem } from '@/utils/poemOutbox.js';
import { getFollowingPosts, invalidateFollowingPosts } from '@/api-cache/following.js';
import { getDiscussionPosts, invalidateDiscussionPosts } from '@/api-cache/discussion.js';

// 工具函数导入
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import { navigateToTagFilter, navigateToPostDetail, navigateToUserProfile as navigateToUserProfileUtil, extractDataset } from '@/utils/navigation.js';
import { updateTabBarStatus } from '@/utils/tabBarCompatibility.js';
import { getLatestLikeStatus } from '@/utils/likeStatusSync.js';
import imageOptimizer from '@/utils/imageOptimizer';
import likeIcon from '@/utils/likeIcon';
import { togglePostLike } from '@/utils/likeService.js';
import followCache from '@/cache/stores/follow.js';
import { previewImage } from '@/utils/imagePreview.js';
import { processPostList, processPostListSync } from '@/utils/postProcessor.js';
import { cloudCall } from '@/utils/cloudCall.js';
import postGalleryMixin from '@/mixins/postGallery.js';
import { getShareAppMessageConfig, getShareTimelineConfig } from '@/utils/shareHelper.js';
import { getOpenid } from '@/utils/app-state.js';
import { getSystemInfoCompat, getWindowInfoCompat } from '@/utils/system-info.js';
import { isUserLoggedIn, requireLogin } from '@/utils/authHelper.js';

// 常量定义
const PAGE_SIZE = 10;
const DISCOVER_PAGE_SIZE = 5;
const MAX_DISCOVER_EXCLUDE_IDS = 200;
const HOME_NORMAL_POSTS_FILTER_KEY = 'homeShowNormalPostsOnly';
const HOME_POSTS_EXPANDED_KEY = 'homeAllPostsExpanded';

// 从已提交的响应式列表取本批卡片。点赞会浅复制卡片，刷新则会重新标准化图片数组。
// 只更新仍属这一批的图片字段，避免覆盖后续分页、点赞、评论或新筛选的内容。
function hydrateFeedImages(vm, key = 'postList', start = 0, count = PAGE_SIZE) {
    const rows = vm[key].slice(start, start + count);
    hydrateTempUrls(rows, {
        currentPost(row, index) {
            if (vm._feedDisposed) return null;
            const list = vm[key];
            const atIndex = list[start + index];
            const current = atIndex?._id === row._id ? atIndex : list.find(post => post._id === row._id);
            return current && current.imageUrls === row.imageUrls ? current : null;
        }
    }).catch(() => {});
}

export default {
    components: { AppMotion, GuideSpot,
        skeleton,
        pageTabs,
        PostItem,
        FeedList,
        PoemOutbox,
        FollowingAvatarBar,
        // #ifndef MP-WEIXIN
        AppTabBar
        // #endif
    },
    mixins: [postGalleryMixin, communityGuide],
    data() {
        let showNormalPostsOnly = false;
        try {
            const savedFilter = uni.getStorageSync(HOME_NORMAL_POSTS_FILTER_KEY);
            if (typeof savedFilter === 'boolean') {
                showNormalPostsOnly = savedFilter;
            }
        } catch (error) {
            console.warn('【首页】读取帖子筛选偏好失败:', error);
        }
        let allPostsExpanded = false;
        try {
            allPostsExpanded = uni.getStorageSync(HOME_POSTS_EXPANDED_KEY) === true;
        } catch (error) {
            console.warn('【首页】读取展示模式偏好失败:', error);
        }
        return {
            postList: [],
            publishedPoems: [],
            showingOutbox: false,
            votingInProgress: {},
            page: 0,
            hasMore: true,
            isLoading: true,
            openid: '',
            isRefreshing: false,
            isLoadingMore: false,
            swiperHeights: {},
            imageClampHeights: {},
            displayMode: 'square',
            imageCache: {},
            feedVisible: false,
            currentTab: 'square',
            currentPage: 'home',
            swiperCurrent: 0,
            discoverPostList: [],
            discoverPage: 0,
            discoverHasMore: true,
            discoverShownPostIds: [],
            discoverRefreshTime: 0,
            discoverIsLoading: false,
            discoverIsLoadingMore: false,
            discoverHasEverLoaded: false,
            discussionPostList: [],
            discussionPage: 0,
            discussionHasMore: true,
            discussionIsLoading: false,
            discussionIsLoadingMore: false,
            followingPostList: [],
            followingPage: 0,
            followingHasMore: true,
            followingIsLoading: false,
            followingIsLoadingMore: false,
            followingSelectedUserId: null,
            // 各个页面的加载完成标识符
            homeHasEverLoaded: false,
            homeLoadFailed: false,
            followingLoadFailed: false,
            discussionLoadFailed: false,
            followingHasEverLoaded: false,
            discussionHasEverLoaded: false,
            selected: 0,
            img: '',
            safeAreaTop: 0,
            swiperChangeTimer: null,
            swiperTouchStartX: null,
            swiperTouchStartY: null,
            swiperTouchStartTime: null,
            easeOutCubic: 'cubic-bezier(0.33, 1, 0.68, 1)',
            homeFeedRenderKey: 0,
            showNormalPostsOnly,
            isRandomHomeOrder: false,
            allPostsExpanded,
            showHomeFilterPanel: false,
            filterScrolledMode: false,
            homeFeedScrollTop: 0,
            useRecommendFeed: false,
            isTouchScrolling: false,
            touchStartX: 0,
            touchStartY: 0,
            touchMoved: false,
            hoverResetTimer: null,
            lastScrollTime: 0,
            isSwiping: false,
            swipeDirectionDecided: false,
            isInnerSwiperTouching: false
        };
    },
    computed: {
        homeFeedPosts() {
            if (this.useRecommendFeed) return this.discoverPostList;
            if (!this.publishedPoems.length || this.showNormalPostsOnly || this.isRandomHomeOrder) return this.postList;
            // 本次发布的正式卡片只参与当前页面展示，分页游标和持久缓存仍由服务端结果决定。
            const pinned = new Set(this.publishedPoems.map(post => post._id));
            return this.publishedPoems.concat(this.postList.filter(post => !pinned.has(post._id)));
        },
        homeTopPostIds() {
            return this.homeFeedPosts.map(post => post._id);
        },
        canShowPublishedPoems() {
            return this.feedVisible && this.swiperCurrent === 0 && !this.useRecommendFeed &&
                !this.isRandomHomeOrder && !this.showNormalPostsOnly && !this.isRefreshing &&
                !this.isLoadingMore && this.homeFeedScrollTop < 32;
        },
        homeFeedIsLoading() {
            return this.useRecommendFeed ? this.discoverIsLoading : this.isLoading;
        },
        homeFeedIsLoadingMore() {
            return this.useRecommendFeed ? this.discoverIsLoadingMore : this.isLoadingMore;
        },
        homeFeedHasMore() {
            return this.useRecommendFeed ? this.discoverHasMore : this.hasMore;
        },
        homeFeedHasEverLoaded() {
            return this.useRecommendFeed ? this.discoverHasEverLoaded : this.homeHasEverLoaded;
        },
        homeFeedListType() {
            return this.useRecommendFeed ? 'discover' : 'home';
        },
        homeFilterLayerStyle() {
            if (this.hasLeftNavRail) {
                return {
                    top: 'calc(var(--app-safe-area-top, 0px) + 10px)',
                    zIndex: 1002
                };
            }
            return {
                top: 'calc(var(--app-safe-area-top, 0px) + 220rpx)'
            };
        },
        // 计算 square-mode-container 的样式
        squareContainerStyle() {
            // #ifdef MP-WEIXIN
            return {
                paddingTop: 'calc(var(--app-safe-area-top, 0px) + 208rpx)'
            };
            // #endif

            // #ifndef MP-WEIXIN
            return {};
            // #endif
        }
    },
    watch: {
        canShowPublishedPoems(visible) {
            if (visible && this._publishedDeferred) this.resumePublishedPoems();
        }
    },
    onLoad: function (options) {
        console.log('🚀 [onLoad] 页面开始加载');
        this.debugSafeArea();
        this.setData({
            displayMode: 'square'
        });
        console.log('🚀 [onLoad] displayMode 设置为 square');
        this.pageLoadStartTime = Date.now();
        this.initOpenid();
        this.waitForLoginThenInit();
        this.ensureGlobalEventBindings();
        console.log('🚀 [onLoad] 页面加载完成');
    },
    onShow() {
        this.feedVisible = true;
        console.log('🎬 [onShow] 页面显示');

        // 【临时修复】如果 onLoad 没有执行，在 onShow 中初始化
        if (!this.pageLoadStartTime) {
            console.log('⚠️ [onShow] 检测到 onLoad 未执行，在 onShow 中初始化');
            this.debugSafeArea();
            this.setData({
                displayMode: 'square'
            });
            this.pageLoadStartTime = Date.now();
            this.initOpenid();
            this.waitForLoginThenInit();
            this.ensureGlobalEventBindings();
        }

        // #ifndef MP-WEIXIN
        try { uni.hideTabBar({ animation: false }); } catch (e) {}
        // #endif

        // TabBar 状态更新，使用兼容性处理
        updateTabBarStatus(this, 0);

        // 检查是否需要刷新（发布帖子后）
        try {
            if (uni.getStorageSync('shouldRefreshBlockedFeeds')) {
                uni.removeStorageSync('shouldRefreshBlockedFeeds');
                this.resetFollowingFeed();
                this.refreshIndexData();
                return;
            }
            const author = uni.getStorageSync('revealPoemOutbox');
            if (author && author === getOpenid()) {
                uni.removeStorageSync('revealPoemOutbox');
                if (this.swiperCurrent !== 0) this.onTabChange('square');
                this.homeFeedScrollTop = 0;
                this.filterScrolledMode = false;
                this.homeFeedRenderKey++;
            }
            // 纯文本可能在 switchTab 完成前就已收到回包，不能只依赖 post-created 事件。
            if (this.resumePublishedPoems()) {
                uni.removeStorageSync('shouldRefreshIndex');
                this.syncLikeStatusFromCache();
                return;
            }
            const shouldRefresh = uni.getStorageSync('shouldRefreshIndex');
            if (shouldRefresh) {
                uni.removeStorageSync('shouldRefreshIndex');
                this.refreshIndexData();
                return; // 强制刷新后不再进行其他检查
            }
        } catch (e) {
            console.error('检查刷新标记失败:', e);
        }

        // 检查缓存新鲜度：从其他页面返回时触发SWR检查
        try {
            if (!this.isRandomHomeOrder && this.homeHasEverLoaded && this.postList.length > 0 && this.page === 1
                && !this.isLoading && !this.isLoadingMore && !this.isRefreshing) {
                const requestId = this._homeFeedRequestId;
                const filterParams = {};
                if (this.showNormalPostsOnly) {
                    filterParams.isPoem = false;
                    filterParams.isDiscussion = false;
                }
                getHomePosts({
                    page: 0,
                    pageSize: PAGE_SIZE,
                    context: this,
                    ...filterParams,
                    onBackgroundUpdate: async (newPosts) => {
                        if (!Array.isArray(newPosts) || newPosts.length === 0) return;
                        try {
                            const posts = processPostListSync(newPosts, { useCachedLikeStatus: true });
                            if (requestId === this._homeFeedRequestId && this.page === 1
                                && this.currentPage === 'home' && this.swiperCurrent === 0) {
                                const currentPostIds = this.postList.map(p => p._id).join(',');
                                const newPostIds = posts.map(p => p._id).join(',');
                                if (currentPostIds !== newPostIds) {
                                    this.setData({ postList: posts, hasMore: posts.length === PAGE_SIZE });
                                    hydrateFeedImages(this);
                                }
                            }
                        } catch (_) {}
                    }
                }).catch(() => {});
            }
        } catch (_) {}

        // 同步点赞状态：从缓存中获取最新的点赞状态
        this.syncLikeStatusFromCache();

            },
    onHide() {
        this.feedVisible = false;
        clearTimeout(this._followingPreloadTimer);
        this.showHomeFilterPanel = false;
        this.isInnerSwiperTouching = false;
        if (this._innerSwiperUnlockTimer) {
            clearTimeout(this._innerSwiperUnlockTimer);
            this._innerSwiperUnlockTimer = null;
        }
    },
    onUnload: function () {
        this.feedVisible = false;
        clearTimeout(this._followingPreloadTimer);
        this._feedDisposed = true;
        this._publishedReads = null;
        this._homeFeedRequestId = (this._homeFeedRequestId || 0) + 1;
        this._followingRequestId = (this._followingRequestId || 0) + 1;
        this._discussionRequestId = (this._discussionRequestId || 0) + 1;
        this.releaseGlobalEventBindings();
        if (this.swiperChangeTimer) {
            clearTimeout(this.swiperChangeTimer);
            this.swiperChangeTimer = null;
        }
        if (this._innerSwiperUnlockTimer) {
            clearTimeout(this._innerSwiperUnlockTimer);
            this._innerSwiperUnlockTimer = null;
        }
    },

    methods: {
        markHomeReadable(source) {
            if (!this.pageLoadStartTime || this._homeReadable || !this.postList.length || this.swiperCurrent !== 0) return;
            this._homeReadable = true;
            this.$nextTick(() => {
                console.log('[home] text-ready', { source, ms: Date.now() - this.pageLoadStartTime });
                if (!this.feedVisible) return;
                const viewer = getOpenid();
                if (!viewer) return;
                this._followingPreloadTimer = setTimeout(() => {
                    if (!this.feedVisible || this.swiperCurrent !== 0 || viewer !== getOpenid() ||
                        this.followingHasEverLoaded || this.followingIsLoading) return;
                    getFollowingPosts({
                        pageSize: PAGE_SIZE, context: this, preload: true,
                        onSource: source => console.log('[following] preload', { source })
                    }).catch(() => {});
                }, 600);
            });
        },
        onHomeImageLoad(event) {
            if (this.pageLoadStartTime && !this._homeImageReady && this.swiperCurrent === 0 &&
                this.postList.slice(0, PAGE_SIZE).some(post => post._id === event.postId)) {
                this._homeImageReady = true;
                console.log('[home] image-loaded', { ms: Date.now() - this.pageLoadStartTime });
            }
            this.onImageLoad(event);
        },
          ensureGlobalEventBindings: function () {
            if (this._globalEventsBound) {
                return;
            }
            if (!this._likeChangedHandler) {
                this._likeChangedHandler = () => {
                    try {
                        this.syncLikeStatusFromCache && this.syncLikeStatusFromCache();
                    } catch (_) {}
                };
            }
            if (!this._commentCountChangedHandler) {
                this._commentCountChangedHandler = (e = {}) => {
                    try {
                        if (e.postId) {
                            this.updatePostCommentCount(e.postId, e.commentCount);
                        }
                    } catch (_) {}
                };
            }
            try { uni.$on && uni.$on('follow-changed', this.onFollowChanged); } catch (_) {}
            try { uni.$on && uni.$on('post-created', this.onPublishedPoem); } catch (_) {}
            try { uni.$on && uni.$on('post-visibility-changed', this.onPublishedVisibility); } catch (_) {}
            try { uni.$on && uni.$on('like-changed', this._likeChangedHandler); } catch (_) {}
            try { uni.$on && uni.$on('comment-count-changed', this._commentCountChangedHandler); } catch (_) {}
            this._globalEventsBound = true;
        },
          releaseGlobalEventBindings: function () {
            if (!this._globalEventsBound) {
                return;
            }
            this._followingRequestId = (this._followingRequestId || 0) + 1;
            try { uni.$off && uni.$off('follow-changed', this.onFollowChanged); } catch (_) {}
            try { uni.$off && uni.$off('post-created', this.onPublishedPoem); } catch (_) {}
            try { uni.$off && uni.$off('post-visibility-changed', this.onPublishedVisibility); } catch (_) {}
            try { uni.$off && this._likeChangedHandler && uni.$off('like-changed', this._likeChangedHandler); } catch (_) {}
            try { uni.$off && this._commentCountChangedHandler && uni.$off('comment-count-changed', this._commentCountChangedHandler); } catch (_) {}
            this._globalEventsBound = false;
        },
          onRefresherRefresh: function() {
            if (this.currentPage === 'home') {
                if (this.useRecommendFeed) {
                    this.refreshDiscoverPosts();
                    setTimeout(() => {
                        this.isRefreshing = false;
                    }, 100);
                    return;
                }
                return this.onHomeRefresh();
            } else if (this.currentPage === 'discover') {
                this.refreshDiscoverPosts();
                setTimeout(() => {
                    this.isRefreshing = false;
                }, 100);
            } else if (this.currentPage === 'following') {
                this.refreshFollowingPosts(() => {
                    setTimeout(() => {
                        this.isRefreshing = false;
                    }, 100);
                });
            } else if (this.currentPage === 'discussion') {
                this.refreshDiscussionPosts(() => {
                    setTimeout(() => {
                        this.isRefreshing = false;
                    }, 100);
                });
            }
        },

        onPublishedPoem({ userId, postId } = {}) {
            if (!postId || userId !== getOpenid() || !this.feedVisible) return;
            if (this.resumePublishedPoems()) uni.removeStorageSync('shouldRefreshIndex');
        },

        onPublishedVisibility({ postId, isHidden } = {}) {
            if (!isHidden || !postId) return;
            this.publishedPoems = this.publishedPoems.filter(post => post._id !== postId);
            this.postList = this.postList.filter(post => post._id !== postId);
            const row = poemOutboxRows().find(item => item.postId === postId);
            if (row) {
                this._publishedReads?.delete(row.id);
                dismissPoem(row.id);
            }
        },

        resumePublishedPoems() {
            const user = getOpenid();
            if (this._publishedUser !== user || !this._publishedReads) {
                this._publishedUser = user;
                this._publishedReads = new Map();
                this._publishedOrder = [];
                this.publishedPoems = [];
            }
            const rows = user ? poemOutboxRows().filter(row => row.state === 'published' && row.postId) : [];
            const reads = this._publishedReads;
            for (const id of reads.keys()) if (!rows.some(row => row.id === id)) reads.delete(id);
            this._publishedDeferred = !this.canShowPublishedPoems && rows.length > 0;
            // 较早发布的详情可能最后才回包。按成功记录原有顺序排，避免覆盖刚刚完成的作品。
            const ids = rows.map(row => row.postId);
            const kept = this._publishedOrder.filter(id => ids.includes(id) || this.publishedPoems.some(post => post._id === id));
            this._publishedOrder = [...ids.filter(id => !kept.includes(id)), ...kept];
            let pending = false;
            for (const row of rows) {
                const entry = reads.get(row.id);
                if (entry?.failed) continue; // 网络异常保留“查看”，避免每次返回都重复拉取。
                pending = true;
                if (this._publishedDeferred) continue;
                if (entry?.post) this.showPublishedPoem(row, entry.post);
                else if (!entry) {
                    const request = {};
                    reads.set(row.id, request);
                    this.loadPublishedPoem(user, row, request);
                }
            }
            return pending;
        },

        async loadPublishedPoem(user, row, entry) {
            const { postId } = row;
            const current = () => getOpenid() === user && this._publishedReads?.get(row.id) === entry;
            let post;
            try {
                const detail = await getPostDetail(postId, { silent: true, context: this });
                if (detail.post?._id === postId) post = { ...detail.post, commentCount: detail.commentCount ?? detail.post.commentCount };
            } catch (error) {
                if (['POST_HIDDEN', 'POST_NOT_FOUND', 'NOT_FOUND'].includes(error.code)) {
                    if (current()) this.onPublishedVisibility({ postId, isHidden: true });
                    return;
                }
            }
            if (!current()) return;
            try {
                // 混排首屏不一定命中新诗。只有详情暂不可用时才尝试从首屏取这一条。
                if (!post) {
                    const list = await getHomePosts({ page: 0, pageSize: PAGE_SIZE, forceRefresh: true, silent: true, context: this });
                    if (!current()) return;
                    post = list?.find(item => item._id === postId);
                }
                if (!post) { entry.failed = true; return; }
                if (!isPublicPreview(post)) return this.onPublishedVisibility({ postId, isHidden: true });
                const [card] = processPostListSync([post], { useCachedLikeStatus: true });
                if (!current()) return;
                if (!this.canShowPublishedPoems) {
                    entry.post = card;
                    this._publishedDeferred = true;
                    return;
                }
                this.showPublishedPoem(row, card);
            } catch (_) { entry.failed = true; }
        },

        showPublishedPoem(row, card) {
            if (!poemOutboxRows().some(item => item.id === row.id && item.postId === card._id)) return;
            const order = this._publishedOrder;
            this.publishedPoems = [card, ...this.publishedPoems.filter(post => post._id !== card._id)]
                .sort((a, b) => order.indexOf(a._id) - order.indexOf(b._id)).slice(0, 5);
            hydrateFeedImages(this, 'publishedPoems');
            this._publishedReads.delete(row.id);
            dismissPoem(row.id);
        },

        // 首页刷新（FeedList 组件触发）
        onHomeRefresh: function () {
            if (this.isRefreshing) return;
            this.isRefreshing = true;
            this.homeFeedScrollTop = 0;
            if (this.filterScrolledMode) {
                this.setData({ filterScrolledMode: false });
            }
            if (!this.isRandomHomeOrder) {
                try {
                    invalidateHomePosts(this.showNormalPostsOnly ? { isPoem: false, isDiscussion: false } : {});
                } catch (e) {
                    console.error('清除首页缓存失败:', e);
                }
            }
            return this.getPostList(() => { this.isRefreshing = false; }, { refresh: true });
        },

        // 首页加载更多（根据推荐开关走不同逻辑）
        // TODO: AI推荐算法暂时停用
        loadHomeMore: function () {
            // if (this.useRecommendFeed) {
            //     this.loadRecommendationPosts();
            //     return;
            // }
            this.getPostList();
        },

        // 关注页刷新（FeedList 组件触发）
        onFollowingRefresh: function () {
            this.isRefreshing = true;
            this.refreshFollowingPosts(() => {
                this.isRefreshing = false;
            });
        },

        // 讨论页刷新（FeedList 组件触发）
        onDiscussionRefresh: function () {
            this.isRefreshing = true;
            this.refreshDiscussionPosts(() => {
                this.isRefreshing = false;
            });
        },

            handleScroll: function (e) {
            if (typeof this.kickScrollGuard === 'function') {
                this.kickScrollGuard();
            }
            if (this.scrollTimer) {
                clearTimeout(this.scrollTimer);
            }
            this.scrollTimer = setTimeout(() => {
                const isHome = this.currentPage === 'home';
                const isDiscover = this.currentPage === 'discover';
                const isFollowing = this.currentPage === 'following';
                const isDiscussion = this.currentPage === 'discussion';
                if (!isHome && !isDiscover && !isFollowing && !isDiscussion) {
                    return;
                }

                let hasMore, loadingFlag;
                if (isHome) {
                    hasMore = this.hasMore;
                    loadingFlag = this.isLoading || this.isLoadingMore;
                } else if (isDiscover) {
                    hasMore = this.discoverHasMore;
                    loadingFlag = this.discoverIsLoading || this.discoverIsLoadingMore;
                } else if (isFollowing) {
                    hasMore = this.followingHasMore;
                    loadingFlag = this.followingIsLoading || this.followingIsLoadingMore;
                } else if (isDiscussion) {
                    hasMore = this.discussionHasMore;
                    loadingFlag = this.discussionIsLoading || this.discussionIsLoadingMore;
                }

                if (!hasMore || loadingFlag) {
                    return;
                }

                try {
                    const info = getWindowInfoCompat();
                    const winH = info.windowHeight;

                    let containerId = '';
                    if (isHome) {
                        containerId = '#post-list-container';
                    } else if (isFollowing) {
                        containerId = '#following-list-container';
                    } else if (isDiscussion) {
                        containerId = '#discussion-list-container';
                    }

                    if (!containerId) {
                        return;
                    }

                    uni.createSelectorQuery()
                        .in(this)
                        .select(containerId)
                        .boundingClientRect((rect) => {
                            if (!rect || !rect.height) {
                                return;
                            }

                            const rectBottom = rect.top + rect.height;
                            let distanceToBottom = rectBottom - winH;

                            if (distanceToBottom < 0) {
                                distanceToBottom = 0;
                            }

                            const preloadThreshold = winH * 2;

                            if (distanceToBottom < preloadThreshold) {
                                if (isHome) {
                                    this.getPostList();
                                } else if (isFollowing) {
                                    this.loadFollowingPosts();
                                } else if (isDiscussion) {
                                    this.loadDiscussionPosts();
                                }
                            }
                        })
                        .exec();
                } catch (err) {
                    console.error('滚动检测失败:', err);
                }
            }, 100);
        },

            handleAnonymousAvatarClick(e) {
            if (e && e.preventDefault) {
                e.preventDefault();
            }
            if (e && e.stopPropagation) {
                e.stopPropagation();
            }
              uni.showToast({
                title: '匿名用户无法查看主页',
                icon: 'none'
            });
        },

            debugSafeArea() {
            console.log('📏 [debugSafeArea] 开始获取安全区域高度');
            try {
                const systemInfo = getSystemInfoCompat();
                console.log('📏 [debugSafeArea] systemInfo:', systemInfo);
                console.log('📏 [debugSafeArea] statusBarHeight:', systemInfo.statusBarHeight);

                const safeAreaTop = Number(
                    (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top) ||
                    systemInfo.statusBarHeight ||
                    0
                ) || 0;

                if (safeAreaTop) {
                    console.log('📏 [debugSafeArea] 设置 safeAreaTop:', safeAreaTop);
                    this.setData({
                        safeAreaTop: safeAreaTop
                    });
                    console.log('📏 [debugSafeArea] setData 完成，当前 this.safeAreaTop:', this.safeAreaTop);

                    try {
                        if (typeof document !== 'undefined' && document.documentElement) {
                            document.documentElement.style.setProperty('--safe-area-inset-top', safeAreaTop + 'px');
                        }
                    } catch (cssError) {
                        console.log('CSS变量设置失败，使用数据绑定方式:', cssError);
                    }
                } else {
                    console.warn('⚠️ [debugSafeArea] statusBarHeight 不存在');
                }
            } catch (error) {
                console.error('❌ [debugSafeArea] 安全区域调试失败:', error);
            }
        },

                onSwiperTouchStart(e) {
            if (this.isInnerSwiperTouching) return;
            this.swiperTouchStartX = e.touches[0].clientX;
            this.swiperTouchStartY = e.touches[0].clientY;
            this.swiperTouchStartTime = Date.now();
            this.isSwiping = false;
            this.swipeDirectionDecided = false;
        },

        onInnerSwiperTouchChange(active) {
            if (this._innerSwiperUnlockTimer) {
                clearTimeout(this._innerSwiperUnlockTimer);
                this._innerSwiperUnlockTimer = null;
            }
            if (active) {
                this.isInnerSwiperTouching = true;
                this.isSwiping = false;
                this.swipeDirectionDecided = false;
                this.swiperTouchStartX = null;
                this.swiperTouchStartY = null;
                this.swiperTouchStartTime = null;
                return;
            }
            this._innerSwiperUnlockTimer = setTimeout(() => {
                this._innerSwiperUnlockTimer = null;
                this.isInnerSwiperTouching = false;
            }, 60);
        },

        onSwiperTouchMove(e) {
            // 如果已经确定方向，不再判断
            if (this.swipeDirectionDecided) return;
            if (!this.swiperTouchStartX || !this.swiperTouchStartY) return;

            const touchX = e.touches[0].clientX;
            const touchY = e.touches[0].clientY;
            const deltaX = Math.abs(touchX - this.swiperTouchStartX);
            const deltaY = Math.abs(touchY - this.swiperTouchStartY);

            // 移动超过 3px 就判断方向
            if (deltaX > 3 || deltaY > 3) {
                this.swipeDirectionDecided = true;
                // 如果是水平滑动，禁用上下滚动和刷新
                if (deltaX > deltaY) {
                    this.isSwiping = true;
                }
            }
        },

                onSwiperTouchEnd(e) {
            if (!this.swiperTouchStartX) return;

            const touchEndX = e.changedTouches[0].clientX;
            const deltaX = touchEndX - this.swiperTouchStartX;
            const deltaTime = Date.now() - this.swiperTouchStartTime;

            this.swiperTouchStartX = null;
            this.swiperTouchStartY = null;
            this.swiperTouchStartTime = null;
            this.isSwiping = false;
            this.swipeDirectionDecided = false;
            if (Math.abs(deltaX) < 30 || deltaTime < 50) {
                return;
            }

            const currentIndex = this.swiperCurrent;
            const isLeftSwipe = deltaX < 0;
            const isRightSwipe = deltaX > 0;

            if (isLeftSwipe && currentIndex >= 2) {
                console.log('已到达右边界，禁止继续向左滑动');
                this.setData({
                    swiperCurrent: 2
                });
                return;
            }

            if (isRightSwipe && currentIndex <= 0) {
                console.log('已到达左边界，禁止继续向右滑动');
                this.setData({
                    swiperCurrent: 0
                });
                return;
            }
        },

              onSwiperChange(e) {
            const current = e.detail.current;
            const wasHome = this.swiperCurrent === 0;
            console.log('swiper切换到:', current);

              if (this.swiperChangeTimer) {
                clearTimeout(this.swiperChangeTimer);
            }

            this.swiperChangeTimer = setTimeout(() => {
                // 根据swiper索引映射到页面类型和标签
                let pageType, tabValue;
                switch(current) {
                    case 0:
                        pageType = 'home';
                        tabValue = 'square';
                        break;
                    case 1:
                        pageType = 'following';
                        tabValue = 'following';
                        break;
                    case 2:
                        pageType = 'discussion';
                        tabValue = 'discussion';
                        break;
                }

                // 点击顶部标签已经初始化了目标页，swiper 的回调不能重复请求刚失败或为空的列表。
                if (current === this.swiperCurrent && pageType === this.currentPage) return;

                // 批量更新状态，减少渲染次数
                const updateData = {
                    swiperCurrent: current,
                    currentPage: pageType,
                    currentTab: tabValue,
                    showHomeFilterPanel: false,
                    filterScrolledMode: false,
                    homeFeedScrollTop: 0,
                    isSwiping: false,
                    swipeDirectionDecided: false
                };
                if (current === 0 && !wasHome) {
                    updateData.homeFeedRenderKey = this.homeFeedRenderKey + 1;
                }
                this.setData(updateData);

                // 如果页面还没有数据，加载数据
                if (pageType === 'following' && this.followingPostList.length === 0) {
                    this.loadFollowingPosts();
                } else if (pageType === 'discussion' && this.discussionPostList.length === 0) {
                    this.loadDiscussionPosts();
                }

                // 切换到关注页时，主动同步点赞状态（参考广场页实现）
                if (pageType === 'following') {
                    try {
                        this.syncLikeStatusFromCache && this.syncLikeStatusFromCache();
                    } catch (e) {
                        console.warn('同步关注页点赞状态失败:', e);
                    }
                }
            }, 10); // 10ms防抖延迟
        },

        // 标签切换处理
        onTabChange(tabValue) {
            const wasHome = this.swiperCurrent === 0;
            console.log('切换标签页:', tabValue);

            // 根据标签值映射到swiper索引和页面类型
            let swiperIndex, pageType;
            switch(tabValue) {
                case 'square':
                    swiperIndex = 0;
                    pageType = 'home';
                    break;
                case 'following':
                    swiperIndex = 1;
                    pageType = 'following';
                    break;
                case 'discussion':
                    swiperIndex = 2;
                    pageType = 'discussion';
                    break;
            }

            // 批量更新状态，减少渲染次数
            const updateData = {
                currentTab: tabValue,
                swiperCurrent: swiperIndex,
                currentPage: pageType,
                showHomeFilterPanel: false,
                filterScrolledMode: false,
                homeFeedScrollTop: 0,
                isSwiping: false,
                swipeDirectionDecided: false
            };
            if (swiperIndex === 0 && !wasHome) {
                updateData.homeFeedRenderKey = this.homeFeedRenderKey + 1;
            }
            this.setData(updateData);

            // 后续操作（数据加载、状态同步）
            if (tabValue === 'following') {
                if (this.followingPostList.length === 0) {
                    this.loadFollowingPosts();
                } else {
                    try {
                        this.syncLikeStatusFromCache && this.syncLikeStatusFromCache();
                    } catch (e) {
                        console.warn('同步关注页点赞状态失败:', e);
                    }
                }
            } else if (tabValue === 'discussion') {
                if (this.discussionPostList.length === 0) {
                    this.loadDiscussionPosts();
                }
            }
        },

        // 初始化首页数据（不需要等待登录）
        waitForLoginThenInit: function () {
            console.log('🔍 [首页] 开始加载数据');
            this.getIndexData();
        },
        getIndexData: function () {
            if (this.isRandomHomeOrder) return this.onHomeRefresh();
            console.log('🔍 [getIndexData] 开始加载首页数据');
            const requestId = (this._homeFeedRequestId || 0) + 1;
            this._homeFeedRequestId = requestId;
            this.setData({ isLoadingMore: false, isRefreshing: false, homeLoadFailed: false });

            // 根据showNormalPostsOnly状态决定筛选参数
            const filterParams = {};
            if (this.showNormalPostsOnly) {
                // 只看普通帖子：排除诗歌和讨论
                filterParams.isPoem = false;
                filterParams.isDiscussion = false;
            }

            const cached = peekHomePosts({ page: 0, pageSize: PAGE_SIZE, ...filterParams });
            if (Array.isArray(cached)) {
                const posts = processPostListSync(cached, { useCachedLikeStatus: true });
                this.setData({ postList: posts, page: 1, isLoading: false,
                    hasMore: posts.length === PAGE_SIZE, homeHasEverLoaded: true });
                this.markHomeReadable('cache');
                hydrateFeedImages(this);
            } else {
                this.setData({ isLoading: true, postList: [], page: 0, hasMore: true, homeHasEverLoaded: false });
            }

            getHomePosts({
                page: 0,
                pageSize: PAGE_SIZE,
                context: this,
                ...filterParams,
                // SWR后台更新回调
                onBackgroundUpdate: async (newPosts) => {
                    if (!Array.isArray(newPosts) || newPosts.length === 0) return;
                    try {
                        const posts = processPostListSync(newPosts, { useCachedLikeStatus: true });
                        if (requestId === this._homeFeedRequestId && this.page === 1
                            && this.currentPage === 'home' && this.swiperCurrent === 0) {
                            const currentPostIds = this.postList.map(p => p._id).join(',');
                            const newPostIds = posts.map(p => p._id).join(',');
                            if (currentPostIds !== newPostIds) {
                                this.setData({ postList: posts, hasMore: posts.length === PAGE_SIZE });
                                hydrateFeedImages(this);
                            }
                        }
                    } catch (_) {}
                }
            })
                .then((list) => {
                    if (requestId !== this._homeFeedRequestId) return;
                    if (list !== cached) {
                        const posts = processPostListSync(list, { useCachedLikeStatus: true });
                        this.setData({ postList: posts, page: 1, isLoading: false,
                            hasMore: posts.length === PAGE_SIZE, homeHasEverLoaded: true });
                        this.markHomeReadable('request');
                        hydrateFeedImages(this);
                    }
                    const posts = this.postList;
                    setTimeout(() => this.preloadUserData?.(posts), 500);
                })
                .catch((err) => {
                    if (requestId !== this._homeFeedRequestId) return;
                    console.error('【首页】getIndexData（缓存封装）失败:', err);
                    this.setData({ isLoading: false, homeHasEverLoaded: true, homeLoadFailed: !this.postList.length });
                });
        },

        refreshData: function () {
            this.setData(
                {
                    postList: [],
                    swiperHeights: {},
                    imageClampHeights: {},
                    page: 0,
                    hasMore: true
                },
                () => {
                    this.getPostList();
                }
            );
        },

        // catch:tap 用于图片预览，并阻止跳转
        handlePreview: function (event) {
                        if (this.tapDisabled && this.tapDisabled()) { return; }
            console.log('【图片预览】handlePreview事件触发');
            const dataset = event && event.currentTarget ? event.currentTarget.dataset : {};
            console.log('【图片预览】event.currentTarget.dataset:', dataset);
            const result = previewImage(event);
            if (!result) {
                console.error('【图片预览】预览条件不满足', dataset);
            }
            return result;
        },

        onVote: function (event) {
                        if (this.tapDisabled && this.tapDisabled()) { return; }
            // 未登录不能点赞，提示去登录
            if (!isUserLoggedIn()) {
                requireLogin({ content: '点赞需要登录，请先登录' });
                return;
            }
            // 注意：小程序中不需要手动stopPropagation，因为使用了catch:tap绑定
            console.log('【点赞】onVote事件触发', event.currentTarget.dataset);
            const postId = event.currentTarget.dataset.postid;
            const index = event.currentTarget.dataset.index;
            let listType = event.currentTarget.dataset.listType;
          if (!listType) {
              if (this.currentPage === 'discover') {
                  listType = 'discover';
              } else if (this.currentPage === 'following') {
                  listType = 'following';
              } else if (this.currentPage === 'discussion') {
                  listType = 'discussion';
              } else {
                  listType = 'home';
              }
          }

          const listKey = listType === 'home' && this.publishedPoems.some(post => post._id === postId) ? 'publishedPoems' :
                         listType === 'discover' ? 'discoverPostList' :
                         listType === 'following' ? 'followingPostList' :
                         listType === 'discussion' ? 'discussionPostList' : 'postList';
          const pageTag = listType === 'discover' ? 'discover' :
                         listType === 'following' ? 'following' :
                         listType === 'discussion' ? 'discussion' : 'index';
            let list = this[listKey] || [];
            let targetIndex = index;
            if (!list[targetIndex] || list[targetIndex]._id !== postId) {
                targetIndex = list.findIndex((p) => p._id === postId);
            }
            if (targetIndex < 0) {
                console.warn('【点赞】未找到对应的帖子，postId:', postId, 'listType:', listType);
                return;
            }
            console.log('【点赞】postId:', postId, 'index:', index);
            if (this.votingInProgress[postId]) {
                console.log('【点赞】正在投票中，跳过');
                return;
            }
            const originalItem = list[targetIndex] || {};
            const originalVotes = Number(originalItem.votes) || 0;
            const originalIsVoted = !!originalItem.isVoted;
            console.log('【点赞】原始状态 - votes:', originalVotes, 'isVoted:', originalIsVoted);

            // 立即更新UI，提供即时反馈
            const optimisticVotes = originalIsVoted ? Math.max(0, originalVotes - 1) : originalVotes + 1;
            const optimisticItem = {
                ...originalItem,
                votes: optimisticVotes,
                isVoted: !originalIsVoted,
                likeIcon: likeIcon.getLikeIcon(optimisticVotes, !originalIsVoted)
            };
            const optimisticList = list.slice();
            optimisticList[targetIndex] = optimisticItem;
            // 批量更新：标记投票进行中 + 乐观更新列表
            this.setData({
                [`votingInProgress.${postId}`]: true,
                [listKey]: optimisticList
            });

            togglePostLike(postId, {
                pageTag,
                context: this,
                currentVotes: originalVotes,
                currentIsLiked: originalIsVoted,
                requireAuth: true
            }).then((result) => {
                console.log('【点赞】服务返回结果:', result);
                if (result.success) {
                    const currentList = this[listKey] || [];
                    const currentIndex = currentList.findIndex((p) => p._id === postId);
                    if (currentIndex > -1) {
                        const updatedItem = {
                            ...currentList[currentIndex],
                            votes: result.votes,
                            isVoted: result.isLiked,
                            likeIcon: result.likeIcon
                        };
                        const newList = currentList.slice();
                        newList[currentIndex] = updatedItem;
                        this.setData({
                            [listKey]: newList
                        });
                    }
                    console.log('【点赞】服务调用成功，数据已同步');
                    return;
                }

                const rollback = result.rollback || {
                    votes: originalVotes,
                    isLiked: originalIsVoted,
                    likeIcon: likeIcon.getLikeIcon(originalVotes, originalIsVoted)
                };
                console.warn('【点赞】服务返回失败，回滚UI');
                const currentList = this[listKey] || [];
                const currentIndex = currentList.findIndex((p) => p._id === postId);
                if (currentIndex > -1) {
                    const rollbackItem = {
                        ...currentList[currentIndex],
                        votes: rollback.votes,
                        isVoted: rollback.isLiked,
                        likeIcon: rollback.likeIcon
                    };
                    const newList = currentList.slice();
                    newList[currentIndex] = rollbackItem;
                    this.setData({
                        [listKey]: newList
                    });
                }
            }).catch((err) => {
                console.error('【点赞】调用 likeService 失败:', err);
                const currentList = this[listKey] || [];
                const currentIndex = currentList.findIndex((p) => p._id === postId);
                if (currentIndex > -1) {
                    const fallbackItem = {
                        ...currentList[currentIndex],
                        votes: originalVotes,
                        isVoted: originalIsVoted,
                        likeIcon: likeIcon.getLikeIcon(originalVotes, originalIsVoted)
                    };
                    const newList = currentList.slice();
                    newList[currentIndex] = fallbackItem;
                    this.setData({
                        [listKey]: newList
                    });
                }
            }).finally(() => {
                console.log('【点赞】服务调用完成');
                this.setData({
                    [`votingInProgress.${postId}`]: false
                });
            });
        },

        updatePostCommentCount: function (postId, newCommentCount) {
            for (const key of ['publishedPoems', 'postList']) {
                const index = this[key].findIndex(post => post._id === postId);
                if (index >= 0) this.setData({ [`${key}[${index}].commentCount`]: newCommentCount });
            }
        },

        onImageError: function (e) {
            console.error('图片加载失败', e.event?.detail || e.detail || e);
        },

        onAvatarError: function (e) {
            console.error('头像加载失败', e.detail);
        },

        onAvatarLoad: function (e) {
            // 头像加载成功，不需要特殊处理
            console.log('头像加载成功', e.detail);
        },

        onLikeIconError: function (e) {
            console.error('点赞图标加载失败', e.detail, '图标路径:', e.currentTarget.dataset.src);
        },

        // 图片预加载
        preloadImages: function (posts) {
            const imageUrls = posts
                .filter((post) => post.imageUrls && post.imageUrls.length > 0)
                .map((post) => post.imageUrls[0])
                .filter(url => typeof url === 'string' && !url.startsWith('cloud://'))
                .slice(0, 3); // 只预加载前3张图片

            if (imageUrls.length > 0) {
                imageOptimizer.preloadImages(imageUrls, (url, success) => {
                    if (success) {
                        console.log('图片预加载成功:', url);
                    }
                });
            }
        },

        // 预加载用户数据（头像和关注状态）
        preloadUserData: function (posts) {
            if (!posts || posts.length === 0) {
                return;
            }
            const currentUserId = this.getCurrentUserId();
            if (!currentUserId) {
                return;
            }

            // 预加载关注状态
            followCache.preloadFollowStatusFromPosts(posts, currentUserId);
        },

        // 初始化 openid
        initOpenid: function () {
            const openid = getOpenid();
            if (openid) {
                this.setData({ openid });
            } else {
                // 从本地存储获取
                const storedOpenid = uni.getStorageSync('openid') || uni.getStorageSync('userOpenId');
                if (storedOpenid) {
                    this.setData({ openid: storedOpenid });
                }
            }
        },

        // 获取当前用户ID
        getCurrentUserId: function () {
            return this.openid || uni.getStorageSync('openid') || uni.getStorageSync('userOpenId');
        },

        // 新增：跳转到用户个人主页
        navigateToUserProfile: function (e) {
            if (this.tapDisabled && this.tapDisabled()) { return; }
            try {
                console.log('【头像点击】事件触发', e);
                const dataset = extractDataset(e);
                console.log('【头像点击】dataset:', dataset);

                navigateToUserProfileUtil({
                    userId: dataset.userId || dataset.userid || dataset.user || '',
                    authorName: dataset.authorName || '未知用户',
                    isAnonymous: dataset.isAnonymous || false,
                    currentUserId: this.openid || this.getCurrentUserId()
                });
            } catch (err) {
                console.error('【头像点击】处理失败:', err);
                uni.showToast({
                    title: '跳转失败',
                    icon: 'none'
                });
            }
        },

        // 优化 getPostList 函数，这是核心
        getPostList: function (cb, { refresh = false, previousPostIds } = {}) {
            console.log('🔍 [首页] getPostList 开始调用');
            console.log('🔍 [首页] 当前状态:', {
                isLoading: this.isLoading,
                isLoadingMore: this.isLoadingMore,
                hasMore: this.hasMore,
                page: this.page,
                postListLength: this.postList.length
            });

            // 【修复】同时检查 isLoading 和 isLoadingMore，确保只有一个请求在进行
            if (!refresh && (this.isLoading || this.isLoadingMore || this.isRefreshing || !this.hasMore)) {
                console.log('【首页】getPostList被阻止：正在加载中或没有更多数据');
                if (typeof cb === 'function') {
                    cb();
                }
                return;
            }
            const requestId = (this._homeFeedRequestId || 0) + 1;
            this._homeFeedRequestId = requestId;
            const page = refresh ? 0 : this.page;
            const isFirstLoad = page === 0;

            console.log('🔍 [首页] 请求参数:', {
                page,
                isFirstLoad,
                PAGE_SIZE
            });

            this.setData({ isLoading: isFirstLoad && (!refresh || !this.postList.length),
                isLoadingMore: !isFirstLoad, homeLoadFailed: false });
            // 根据showNormalPostsOnly状态决定筛选参数
            const filterParams = {};
            if (this.showNormalPostsOnly) {
                // 只看普通帖子：排除诗歌和讨论
                filterParams.isPoem = false;
                filterParams.isDiscussion = false;
            }
            const refreshedPostIds = refresh && !this.showNormalPostsOnly
                ? this.postList.slice(0, PAGE_SIZE).map(post => post._id) : undefined;
            const excludePostIds = !isFirstLoad && !this.showNormalPostsOnly
                ? (this.homeFeedPosts || this.postList).map(post => post._id) : undefined;
            return getHomePosts({
                page,
                pageSize: PAGE_SIZE,
                context: this,
                forceRefresh: isFirstLoad,
                homeRandom: this.isRandomHomeOrder,
                previousPostIds: previousPostIds ?? refreshedPostIds,
                excludePostIds,
                ...filterParams
            })
                .then(async (list) => {
                    if (requestId !== this._homeFeedRequestId) return;
                    const postsRaw = Array.isArray(list) ? list : [];
                    console.log('✅ [首页] 获取到帖子数量（缓存封装）:', postsRaw.length);
                    console.log('✅ [首页] 原始数据示例:', postsRaw[0]);

                    const posts = processPostListSync(postsRaw, { useCachedLikeStatus: true });
                    console.log('✅ [首页] 处理后帖子数量:', posts.length);
                    console.log('✅ [首页] 处理后数据示例:', posts[0]);

                    const self = this;
                    setTimeout(() => {
                        if (self.preloadUserData && typeof self.preloadUserData === 'function') {
                            self.preloadUserData(posts);
                        }
                    }, 500);

                    const newPostsCount = posts.length;
                    // 【修复】首次加载时应该直接替换列表，而不是合并，避免数据重复
                    const currentPostList = this.postList;
                    // 【修复】加载更多时去重，避免重复key警告
                    const existingIds = new Set(currentPostList.map(p => p._id));
                    const uniqueNewPosts = posts.filter(p => !existingIds.has(p._id));
                    const newPostList = isFirstLoad ? posts : currentPostList.concat(uniqueNewPosts);
                    const updateData = {
                        postList: newPostList,
                        ...(refresh ? { publishedPoems: [] } : {}),
                        page: page + 1,
                        hasMore: newPostsCount === PAGE_SIZE,
                        homeHasEverLoaded: true
                    };
                    console.log('✅ [首页] 更新数据（缓存封装）:', {
                        isFirstLoad,
                        newPostListLength: newPostList.length,
                        currentPostListLength: currentPostList.length,
                        currentPage: page,
                        newPage: page + 1,
                        hasMore: updateData.hasMore,
                        newPostsCount
                    });
                    this.setData(updateData);

                    hydrateFeedImages(this, 'postList', isFirstLoad ? 0 : currentPostList.length);

                    if (isFirstLoad) {
                        this.preloadImages(posts);
                    }
                })
                .catch((err) => {
                    if (requestId !== this._homeFeedRequestId) return;
                    console.error('【首页】getPostList（缓存封装）失败:', err);
                    if (isFirstLoad && this.postList.length) {
                        uni.showToast({ title: '网络错误', icon: 'none' });
                    } else {
                        this.setData({ homeLoadFailed: true, homeHasEverLoaded: true });
                    }
                })
                .finally(() => {
                    if (requestId !== this._homeFeedRequestId) return;
                    this.setData({ isLoading: false, isLoadingMore: false });
                    if (typeof cb === 'function') cb();
                });
        },

        // 模式切换现在通过底部tabBar实现，不再需要手动切换

        // 同步点赞状态：从缓存中获取最新的点赞状态
                // 同步点赞状态，减少切换后重新拉取，并更新当前列表 UI
        syncLikeStatusFromCache: function () {
            try {
                // 页面显示只对齐当前 UI；列表缓存由实际点赞操作和变更事件同步。
                const updates = {};

                const patchList = (key) => {
                    const list = this[key];
                    if (!Array.isArray(list) || list.length === 0) return;
                    let changed = false;
                    const next = list.slice();
                    for (let i = 0; i < next.length; i += 1) {
                        const p = next[i];
                        if (!p || !p._id) continue;
                        const s = getLatestLikeStatus(p._id);
                        if (s && (((Number(p.votes) || 0) !== s.votes) || (!!p.isVoted !== !!s.isVoted))) {
                            p.votes = s.votes;
                            p.isVoted = s.isVoted;
                            p.likeIcon = likeIcon.getLikeIcon(s.votes, s.isVoted);
                            changed = true;
                        }
                    }
                    if (changed) updates[key] = next;
                };

                patchList('postList');
                patchList('publishedPoems');
                patchList('discoverPostList');
                patchList('discussionPostList');
                patchList('followingPostList');

                if (Object.keys(updates).length > 0) {
                    this.setData(updates);
                }
            } catch (err) {
                console.error('首页同步点赞状态失败:', err);
            }
        },

        toggleHomeFilterPanel: function () {
            if (this.tapDisabled && this.tapDisabled()) { return; }
            this.setData({
                showHomeFilterPanel: !this.showHomeFilterPanel
            });
        },

        // 首页列表滚动：向下滚动后筛选按钮平滑变为展开/收起三角形
        onHomeFeedScroll: function (scrollTop) {
            const offset = Number(scrollTop) || 0;
            this.homeFeedScrollTop = offset;
            // 滞回阈值，避免在临界点附近来回抖动
            const nextMode = this.filterScrolledMode ? offset > 32 : offset > 72;
            if (nextMode === this.filterScrolledMode) { return; }
            const updateData = { filterScrolledMode: nextMode };
            if (nextMode) {
                updateData.showHomeFilterPanel = false;
            }
            this.setData(updateData);
        },

        // 筛选按钮/三角形点击：顶部时打开筛选，滚动后切换全部帖子展开状态
        onHomeFilterTriggerTap: function () {
            if (this.filterScrolledMode) {
                this.setPostsDisplayMode(!this.allPostsExpanded);
                return;
            }
            this.toggleHomeFilterPanel();
        },

        closeHomeFilterPanel: function () {
            if (!this.showHomeFilterPanel) { return; }
            this.setData({
                showHomeFilterPanel: false
            });
        },

        setNormalPostsFilter: function (nextMode) {
            return this.setHomeFeedMode(nextMode ? 'normal' : 'all');
        },

        setHomeFeedMode: function (mode, afterMotion = false) {
            if (!afterMotion && this.tapDisabled && this.tapDisabled()) { return; }
            if (this.$refs?.homeFilterMotion?.rendered) {
                this.$refs.homeFilterMotion.dismiss(() => this.setHomeFeedMode(mode, true));
                return;
            }
            const showNormalPostsOnly = mode === 'normal';
            const isRandomHomeOrder = mode === 'random';

            if (showNormalPostsOnly === this.showNormalPostsOnly && isRandomHomeOrder === this.isRandomHomeOrder) {
                this.closeHomeFilterPanel();
                if (isRandomHomeOrder) return this.onHomeRefresh();
                return;
            }

            if (!isRandomHomeOrder) {
                try {
                    uni.setStorageSync(HOME_NORMAL_POSTS_FILTER_KEY, showNormalPostsOnly);
                } catch (error) {
                    console.warn('【首页】保存帖子筛选偏好失败:', error);
                }
                try {
                    invalidateHomePosts(showNormalPostsOnly ? { isPoem: false, isDiscussion: false } : {});
                } catch (e) {
                    console.error('❌ [首页] 清除缓存失败:', e);
                }
            }

            const previousPostIds = isRandomHomeOrder ? this.postList.slice(0, PAGE_SIZE).map(post => post._id) : undefined;
            this._homeFeedRequestId = (this._homeFeedRequestId || 0) + 1;
            this.setData({
                showNormalPostsOnly,
                isRandomHomeOrder,
                showHomeFilterPanel: false,
                homeFeedRenderKey: this.homeFeedRenderKey + 1,
                homeFeedScrollTop: 0,
                filterScrolledMode: false,
                publishedPoems: [],
                postList: [],
                page: 0,
                hasMore: true,
                isLoading: false,
                isLoadingMore: false,
                isRefreshing: false
            }, () => {
                this.getPostList(undefined, { previousPostIds });
            });
        },

        // 切换只看普通帖子模式
        toggleNormalPostsFilter: function () {
            this.setNormalPostsFilter(!this.showNormalPostsOnly);
        },

        // 切换略缩/全文显示模式（作用于当前页面全部帖子）
        setPostsDisplayMode: function (nextExpanded, afterMotion = false) {
            if (!afterMotion && this.tapDisabled && this.tapDisabled()) { return; }
            if (this.$refs?.homeFilterMotion?.rendered) {
                this.$refs.homeFilterMotion.dismiss(() => this.setPostsDisplayMode(nextExpanded, true));
                return;
            }
            const normalizedMode = !!nextExpanded;
            try {
                uni.setStorageSync(HOME_POSTS_EXPANDED_KEY, normalizedMode);
            } catch (error) {
                console.warn('【首页】保存展示模式偏好失败:', error);
            }
            if (normalizedMode === this.allPostsExpanded) {
                this.closeHomeFilterPanel();
                return;
            }
            this.setData({
                allPostsExpanded: normalizedMode,
                showHomeFilterPanel: false
            });
        },

        // 切换推荐流
        // TODO: AI推荐算法暂时停用
        toggleRecommendFeed: function () {
            // if (this.tapDisabled && this.tapDisabled()) { return; }
            // const newMode = !this.useRecommendFeed;
            // console.log('【首页】切换推荐流:', newMode);

            // this.setData({
            //     useRecommendFeed: newMode
            // }, () => {
            //     if (newMode) {
            //         this.refreshDiscoverPosts();
            //     } else if (this.postList.length === 0) {
            //         this.setData({
            //             page: 0,
            //             hasMore: true,
            //             isLoading: false,
            //             isLoadingMore: false
            //         }, () => {
            //             this.getPostList();
            //         });
            //     }
            // });

            // 暂时禁用推荐功能
            uni.showToast({
                title: '推荐功能暂时停用',
                icon: 'none'
            });
        },

        // 标签点击处理
        onTagClick: function (e) {
            const tag = e.currentTarget.dataset.tag;
            navigateToTagFilter(tag);
        },

        // 评论点击处理
        onCommentClick: function (e) {
            const postId = e.currentTarget.dataset.postid;
            navigateToPostDetail(postId);
        },

        // ========== PostItem 组件事件适配方法 ==========

        // 处理用户头像点击（适配 PostItem 组件）
        handleNavigateToUser: function (data) {
            if (this.tapDisabled && this.tapDisabled()) { return; }
            navigateToUserProfileUtil({
                userId: data.userId,
                authorName: data.authorName || '未知用户',
                isAnonymous: data.isAnonymous || false,
                currentUserId: this.openid || this.getCurrentUserId()
            });
        },

        // 处理图片预览（适配 PostItem 组件）
        handlePreviewImage: function (data) {
            if ((this.tapDisabled && this.tapDisabled()) || this.isSwiping) {
                return;
            }
            console.log('【index】处理图片预览:', {
                current: data.src,
                urls: data.urls,
                urlsLength: data.urls ? data.urls.length : 0
            });
            previewImage({
                current: data.src,
                urls: data.urls
            });
        },

        // 处理标签点击（适配 PostItem 组件）
        handleTagClick: function (data) {
            navigateToTagFilter(data.tag);
        },

        // 处理点赞（适配 PostItem 组件）
        handleVote: function (data) {
            // 构造兼容原 onVote 方法的事件对象
            const fakeEvent = {
                currentTarget: {
                    dataset: {
                        postid: data.postId,
                        index: data.index,
                        listType: data.listType
                    }
                }
            };
            this.onVote(fakeEvent);
        },

        // 处理评论点击（适配 PostItem 组件）
        handleCommentClick: function (data) {
            navigateToPostDetail(data.postId);
        },

        // 切换到关注页
        switchToFollowing: function () {
            if (this.currentPage === 'following') {
                console.log('已经在关注页，无需切换');
                return;
            }
            console.log('切换到关注页');
            this.setData({
                currentPage: 'following',
                currentTab: 'following',
                swiperCurrent: 1  // 关注页对应swiper索引1
            });

            // 如果关注页还没有数据，加载关注页数据
            if (this.followingPostList.length === 0) {
                console.log('开始加载关注页数据');
                this.loadFollowingPosts();
            } else {
                console.log('关注页已有数据，直接切换');
            }
        },

        // 切换回主页
        switchToHome: function () {
            if (this.currentPage === 'home') {
                console.log('已经在主页，无需切换');
                return;
            }
            console.log('切换回主页');
            this.setData({
                currentPage: 'home',
                currentTab: 'square',
                swiperCurrent: 0  // 主页对应swiper索引0
            });
        },

        // 切换到讨论页
        switchToDiscussion: function () {
            if (this.currentPage === 'discussion') {
                console.log('已经在讨论页，无需切换');
                return;
            }
            console.log('切换到讨论页');
            this.setData({
                currentPage: 'discussion',
                currentTab: 'discussion',
                swiperCurrent: 2  // 讨论页对应swiper索引2
            });

            // 如果讨论页还没有数据，加载讨论页数据
            if (this.discussionPostList.length === 0) {
                console.log('开始加载讨论页数据');
                this.loadDiscussionPosts();
            } else {
                console.log('讨论页已有数据，直接切换');
            }
        },

        // 加载发现页数据 - 使用推荐算法
        // TODO: AI推荐算法暂时停用
        loadDiscoverPosts: function () {
            console.log('开始加载发现页推荐数据 - 已停用AI推荐');
            // 发现页只使用推荐算法，不再加载更多
            // this.loadRecommendationPosts();

            // 暂时显示空状态
            this.setData({
                discoverPostList: [],
                discoverHasMore: false,
                discoverHasEverLoaded: true,
                discoverIsLoading: false
            });
        },

        // 加载推荐帖子（首次加载，走缓存封装）
        // TODO: AI推荐算法暂时停用
        loadRecommendationPosts: async function () {
            console.log('AI推荐算法已停用');
            return;
            /* 以下代码暂时停用
            // ========== AI推荐算法代码开始 ==========
            if (this.discoverIsLoading || this.discoverIsLoadingMore) {
                console.log('发现页正在加载中，跳过重复请求');
                return;
            }

            if (!this.discoverHasMore && this.discoverPage > 0) {
                console.log('发现页已无更多推荐，跳过加载');
                return;
            }

            const isInitialLoad = this.discoverPage === 0 && this.discoverPostList.length === 0;
            this.setData({
                discoverIsLoading: isInitialLoad,
                discoverIsLoadingMore: !isInitialLoad
            });

            try {
                const currentExcludeIds = Array.from(new Set(Array.isArray(this.discoverShownPostIds) ? this.discoverShownPostIds : []));
                const excludeSet = new Set(currentExcludeIds);
                const page = this.discoverPage;

                const result = await getContentPoemFeed({
                    excludePostIds: currentExcludeIds,
                    page,
                    pageSize: DISCOVER_PAGE_SIZE,
                    context: this,
                    debugEmbedding: true
                });

                const rawPosts = Array.isArray(result) ? result : (Array.isArray(result?.posts) ? result.posts : []);
                const embeddingDebug = result && result.debug && result.debug.embedding;
                if (embeddingDebug) {
                    console.log('[poem-content-reco] embedding debug', embeddingDebug);
                } else {
                    console.log('[poem-content-reco] embedding debug missing', {
                        hasResult: !!result,
                        hasDebug: !!(result && result.debug)
                    });
                }
                console.log('获取推荐数据结果（分页）: page=', page, '条数=', rawPosts.length, 'hasMore=', result?.hasMore);

                // 使用统一的处理函数
                let normalizedPosts = await processPostList(rawPosts);

                // 双重保险去重
                normalizedPosts = normalizedPosts.filter((post) => post && post._id && !excludeSet.has(post._id));

                if (!normalizedPosts.length) {
                    console.log('暂无新的推荐内容');
                    const hasMoreFromServer = !!(result && result.hasMore);
                    this.setData({
                        discoverPostList: page === 0 ? [] : this.discoverPostList,
                        discoverHasMore: hasMoreFromServer,
                        discoverRefreshTime: Date.now(),
                        discoverIsLoading: false,
                        discoverIsLoadingMore: false,
                        discoverPage: hasMoreFromServer ? page + 1 : page,
                        discoverHasEverLoaded: true
                    });
                    if (hasMoreFromServer) {
                        console.log('服务器提示仍有更多，继续尝试获取下一页');
                        this.loadRecommendationPosts();
                    } else {
                        const toastTitle = isInitialLoad ? '暂时没有新的推荐' : '没有更多推荐了';
                        uni.showToast({
                            title: toastTitle,
                            icon: 'none'
                        });
                    }
                    return;
                }

                const currentList = Array.isArray(this.discoverPostList) ? this.discoverPostList.slice() : [];
                // 处理分页数据，避免重复
                const combined = page === 0 ? normalizedPosts : (() => {
                    const existingIds = new Set(currentList.map(p => p._id));
                    const uniqueNewList = normalizedPosts.filter(p => p && p._id && !existingIds.has(p._id));
                    return currentList.concat(uniqueNewList);
                })();

                // 记录已显示的帖子ID，并控制上限
                const newShownIds = normalizedPosts.map((post) => post._id).filter(Boolean);
                const mergedSet = new Set(currentExcludeIds);
                newShownIds.forEach((id) => mergedSet.add(id));
                const updatedShownIds = Array.from(mergedSet).slice(-MAX_DISCOVER_EXCLUDE_IDS);

                const hasMoreFromServer = !!(result && result.hasMore);
                const hasMore = (normalizedPosts.length > 0) || hasMoreFromServer;

                this.setData({
                    discoverPostList: combined,
                    discoverPage: page + 1,
                    discoverHasMore: (normalizedPosts.length >= DISCOVER_PAGE_SIZE) || hasMore,
                    discoverShownPostIds: updatedShownIds,
                    discoverRefreshTime: Date.now(),
                    discoverHasEverLoaded: true
                });
                console.log('发现页推荐数据设置完成，帖子数量:', normalizedPosts.length, '累计:', combined.length, 'hasMore:', hasMore);
            } catch (err) {
                console.error('推荐数据请求失败（分页）:', err);
                uni.showToast({
                    title: '推荐加载失败',
                    icon: 'none'
                });
            } finally {
                this.setData({
                    discoverIsLoading: false,
                    discoverIsLoadingMore: false,
                    discoverHasEverLoaded: true,
                    isRefreshing: false
                });
            }
            // ========== AI推荐算法代码结束 ==========
            */
        },

        // 刷新发现页推荐
        refreshDiscoverPosts: function () {
            console.log('刷新发现页推荐');

            // 清理缓存，避免返回旧数据
            // TODO: AI推荐算法暂时停用
            // try {
            //     invalidateContentPoemFeed();
            // } catch (e) {
            //     console.warn('清理发现页缓存失败:', e);
            // }

            // 重置状态，并清空已展示ID，避免推荐流被旧排除列表“卡住”
            this.setData({
                discoverPostList: [],
                discoverPage: 0,
                discoverHasMore: false,
                discoverShownPostIds: [],
                discoverRefreshTime: Date.now(),
                discoverIsLoading: false,
                discoverIsLoadingMore: false,
                discoverHasEverLoaded: true
            });

            // 重新加载推荐
            // TODO: AI推荐算法暂时停用
            // this.loadRecommendationPosts();
        },

        // 加载讨论页数据
        loadDiscussionPosts: function (callback, forceRefresh = false) {
            console.log('开始加载讨论页数据', forceRefresh ? '(强制刷新)' : '');

            if (this.discussionIsLoading || this.discussionIsLoadingMore) {
                console.log('讨论页正在加载中，跳过重复请求');
                return;
            }

            if (!this.discussionHasMore && this.discussionPage > 0) {
                console.log('讨论页已无更多数据，跳过加载');
                return;
            }

            const isInitialLoad = this.discussionPage === 0 && this.discussionPostList.length === 0;
            const requestId = this._discussionRequestId = (this._discussionRequestId || 0) + 1;
            this.setData({
                discussionLoadFailed: false,
                discussionIsLoading: isInitialLoad,
                discussionIsLoadingMore: !isInitialLoad
            });

            getDiscussionPosts({
                page: this.discussionPage,
                pageSize: PAGE_SIZE,
                context: this,
                forceRefresh: forceRefresh,
                // SWR后台更新回调：讨论页后台更新完成时调用
                onBackgroundUpdate: async (newPosts) => {
                    if (requestId !== this._discussionRequestId) return;
                    console.log('🔄 [SWR-Discussion] 后台更新完成', newPosts?.length);
                    if (Array.isArray(newPosts) && newPosts.length > 0 && this.currentPage === 'discussion') {
                        try {
                            const processedPosts = processPostListSync(newPosts, { useCachedLikeStatus: true });
                            // 只在数据有变化时更新
                            const currentPostIds = this.discussionPostList.slice(0, PAGE_SIZE).map(p => p._id).join(',');
                            const newPostIds = processedPosts.map(p => p._id).join(',');
                            if (currentPostIds !== newPostIds) {
                                const existingLaterPosts = this.discussionPostList.slice(PAGE_SIZE);
                                this.setData({
                                    discussionPostList: [...processedPosts, ...existingLaterPosts]
                                });
                                hydrateFeedImages(this, 'discussionPostList', 0, processedPosts.length);
                                console.log('✨ [SWR-Discussion] 页面数据已后台更新');
                            }
                        } catch (error) {
                            console.error('❌ [SWR-Discussion] 处理后台更新数据失败:', error);
                        }
                    }
                }
            }).then(async (posts) => {
                if (requestId !== this._discussionRequestId) return;
                if (posts && posts.length > 0) {
                    const processedPosts = processPostListSync(posts, { useCachedLikeStatus: true });

                    // 处理分页数据，避免重复
                    const currentList = this.discussionPage === 0 ? [] : this.discussionPostList;
                    const existingIds = new Set(currentList.map(p => p._id));
                    const uniqueNewList = processedPosts.filter(p => p && p._id && !existingIds.has(p._id));
                    const newList = currentList.concat(uniqueNewList);

                    this.setData({
                        discussionPostList: newList,
                        discussionPage: this.discussionPage + 1,
                        discussionHasMore: processedPosts.length === PAGE_SIZE,
                        discussionIsLoading: false,
                        discussionIsLoadingMore: false,
                        discussionHasEverLoaded: true
                    });
                    hydrateFeedImages(this, 'discussionPostList', currentList.length);

                    console.log('讨论页数据加载完成，帖子数量:', processedPosts.length, '累计:', newList.length);

                    // 预加载用户数据
                    if (isInitialLoad) {
                        setTimeout(() => {
                            if (this.preloadUserData && typeof this.preloadUserData === 'function') {
                                this.preloadUserData(processedPosts);
                            }
                        }, 500);
                    }

                    // 调用回调函数（用于刷新完成通知）
                    if (callback && typeof callback === 'function') {
                        callback();
                    }
                } else {
                    this.setData({
                        discussionIsLoading: false,
                        discussionIsLoadingMore: false,
                        discussionHasMore: false,
                        discussionHasEverLoaded: true
                    });
                    if (isInitialLoad) {
                        uni.showToast({
                            title: '暂无讨论内容',
                            icon: 'none'
                        });
                    }
                    // 调用回调函数（用于刷新完成通知）
                    if (callback && typeof callback === 'function') {
                        callback();
                    }
                }
            }).catch((err) => {
                if (requestId !== this._discussionRequestId) return;
                console.error('加载讨论页数据失败:', err);
                this.setData({
                    discussionLoadFailed: true,
                    discussionIsLoading: false,
                    discussionIsLoadingMore: false,
                    discussionHasEverLoaded: true
                });
                // 调用回调函数（用于刷新完成通知）
                if (callback && typeof callback === 'function') {
                    callback();
                }
            });
        },

        // 刷新讨论页数据
        refreshDiscussionPosts: function (callback) {
            console.log('刷新讨论页数据');

            // 清理缓存
            try {
                invalidateDiscussionPosts();
            } catch (e) {
                console.warn('清理讨论页缓存失败:', e);
            }

            this.setData({
                discussionPostList: [],
                discussionPage: 0,
                discussionHasMore: true,
                discussionIsLoading: false,
                discussionIsLoadingMore: false
            });

            // 强制刷新
            this.loadDiscussionPosts(callback, true);
        },

        // 刷新广场页数据（发布帖子后调用）
        refreshIndexData: function () {
            this.publishedPoems = [];
            if (this.isRandomHomeOrder) return this.onHomeRefresh();
            console.log('【index】开始刷新广场页数据');

            // 清除首页缓存
            try {
                invalidateHomePosts({});
                console.log('✅ [index] 已清除首页缓存');
            } catch (e) {
                console.error('❌ [index] 清除首页缓存失败:', e);
            }

            // 重置状态
            this.setData({
                postList: [],
                page: 0,
                hasMore: true,
                isLoading: false
            });

            // 重新加载数据
            this.getIndexData();
        },


        // 空函数，用于阻止匿名帖子的头像点击事件
        noop() {},

        // 关注用户选择处理
        onFollowingUserSelect: function (userId) {
            console.log('选择关注用户:', userId);

            // 如果选择的用户没变，不做处理
            if (this.followingSelectedUserId === userId) {
                return;
            }

            // 更新选中状态并重新加载帖子
            this.setData({
                followingSelectedUserId: userId,
                followingPostList: [],
                followingPage: 0,
                followingHasMore: true,
                followingIsLoading: false,
                followingIsLoadingMore: false,
                followingHasEverLoaded: false
            }, () => {
                // 移除强制刷新参数，让缓存机制生效
                this.loadFollowingPosts(null, false);
            });
        },

        // 关注头像栏返回按钮点击（取消用户筛选，回到全部）
        onFollowingAvatarBarBack: function () {
            console.log('关注头像栏返回按钮点击');

            // 如果已经是全部状态，不做处理
            if (!this.followingSelectedUserId) {
                return;
            }

            // 取消用户筛选
            this.setData({
                followingSelectedUserId: null,
                followingPostList: [],
                followingPage: 0,
                followingHasMore: true,
                followingIsLoading: false,
                followingIsLoadingMore: false,
                followingHasEverLoaded: false
            }, () => {
                // 移除强制刷新参数，让缓存机制生效
                this.loadFollowingPosts(null, false);
            });
        },

        // 加载关注页数据
        onFollowChanged(change) {
            if (change.phase !== 'confirmed' || change.userId !== getOpenid()) return;
            this.resetFollowingFeed();
        },
        resetFollowingFeed() {
            this._followingRequestId = (this._followingRequestId || 0) + 1;
            this.setData({
                followingPage: 0, followingHasMore: true, followingIsLoading: false, followingIsLoadingMore: false,
                followingSelectedUserId: null, followingPostList: [], followingHasEverLoaded: false
            });
            if (this.currentPage === 'following') {
                this.$refs.followingAvatarBar?.refresh();
                this.loadFollowingPosts();
            }
        },
        loadFollowingPosts: function (callback, forceRefresh = false) {
            console.log('开始加载关注页数据', forceRefresh ? '(强制刷新)' : '', this.followingSelectedUserId ? `(筛选用户: ${this.followingSelectedUserId})` : '');

            if (this.followingIsLoading || this.followingIsLoadingMore) {
                console.log('关注页正在加载中，跳过重复请求');
                return;
            }

            if (!this.followingHasMore && this.followingPage > 0) {
                console.log('关注页已无更多数据，跳过加载');
                return;
            }

            const isInitialLoad = this.followingPage === 0 && this.followingPostList.length === 0;
            const requestId = this._followingRequestId = (this._followingRequestId || 0) + 1;
            this.setData({
                followingLoadFailed: false,
                followingIsLoading: isInitialLoad,
                followingIsLoadingMore: !isInitialLoad
            });

            const requestPage = this.followingPage;
            const startedAt = Date.now();
            let source;
            getFollowingPosts({
                page: requestPage,
                onSource: value => { source = value; },
                pageSize: PAGE_SIZE,
                context: this,
                forceRefresh: forceRefresh,
                filterByUserId: this.followingSelectedUserId || undefined,
                onBackgroundUpdate: ({ posts, hasMore }) => {
                    if (requestId !== this._followingRequestId || requestPage !== 0 || this.followingPage !== 1) return;
                    if (this.currentPage !== 'following' || this.swiperCurrent !== 1) return;
                    const firstPage = processPostListSync(posts, { useCachedLikeStatus: true });
                    this.setData({ followingPostList: firstPage, followingHasMore: hasMore });
                    hydrateFeedImages(this, 'followingPostList', 0, firstPage.length);
                }
            }).then(async ({ posts, hasMore }) => {
                if (requestId !== this._followingRequestId) return;
                if (posts && posts.length > 0) {
                    // 使用统一处理函数，优先使用本地缓存中的点赞状态
                    const processedPosts = processPostListSync(posts, { useCachedLikeStatus: true });

                    // 处理分页数据，避免重复
                    const currentList = this.followingPage === 0 ? [] : this.followingPostList;
                    const existingIds = new Set(currentList.map(p => p._id));
                    const uniqueNewList = processedPosts.filter(p => p && p._id && !existingIds.has(p._id));
                    const newList = currentList.concat(uniqueNewList);

                    this.setData({
                        followingPostList: newList,
                        followingPage: this.followingPage + 1,
                        followingHasMore: hasMore,
                        followingIsLoading: false,
                        followingIsLoadingMore: false,
                        followingHasEverLoaded: true
                    });
                    hydrateFeedImages(this, 'followingPostList', currentList.length);
                    if (isInitialLoad) this.$nextTick(() => {
                        if (requestId === this._followingRequestId && this.swiperCurrent === 1) {
                            console.log('[following] text-ready', { source, ms: Date.now() - startedAt });
                        }
                    });

                    console.log('关注页数据加载完成，帖子数量:', processedPosts.length, '累计:', newList.length);

                    // 将云函数返回的点赞状态更新到缓存中
                    try {
                        const updateLikeStatus = likeSync.updateLikeStatus;
                        posts.forEach((post) => {
                            if (post._id && (post.isVoted !== undefined || post.votes !== undefined)) {
                                updateLikeStatus(post._id, post.votes || 0, post.isVoted || false);
                            }
                        });
                    } catch (e) {
                        console.warn('关注页更新点赞状态到缓存失败:', e);
                    }

                    // 数据加载完成后，同步点赞状态（参考广场页实现）
                    try {
                        this.syncLikeStatusFromCache && this.syncLikeStatusFromCache();
                    } catch (e) {
                        console.warn('关注页数据加载后同步点赞状态失败:', e);
                    }

                    // 预加载用户数据
                    if (isInitialLoad) {
                        setTimeout(() => {
                            if (this.preloadUserData && typeof this.preloadUserData === 'function') {
                                this.preloadUserData(processedPosts);
                            }
                        }, 500);
                    }

                    // 调用回调函数（用于刷新完成通知）
                    if (callback && typeof callback === 'function') {
                        callback();
                    }
                } else {
                    this.setData({
                        followingIsLoading: false,
                        followingIsLoadingMore: false,
                        ...(this.followingPage === 0 ? { followingPostList: [] } : {}),
                        followingHasMore: hasMore,
                        followingPage: this.followingPage + 1,
                        followingHasEverLoaded: true
                    });
                    if (isInitialLoad) {
                        uni.showToast({
                            title: '暂无关注的人发帖',
                            icon: 'none'
                        });
                    }
                    // 调用回调函数（用于刷新完成通知）
                    if (callback && typeof callback === 'function') {
                        callback();
                    }
                }
            }).catch((err) => {
                if (requestId !== this._followingRequestId) return;
                console.error('加载关注页数据失败:', err);
                this.setData({
                    followingLoadFailed: true,
                    followingIsLoading: false,
                    followingIsLoadingMore: false,
                    followingHasEverLoaded: true
                });
                // 调用回调函数（用于刷新完成通知）
                if (callback && typeof callback === 'function') {
                    callback();
                }
            });
        },

        // 刷新关注页数据
        refreshFollowingPosts: function (callback) {
            console.log('刷新关注页数据');

            // 清理缓存
            try {
                invalidateFollowingPosts();
            } catch (e) {
                console.warn('清理关注页缓存失败:', e);
            }

            // 刷新时重置用户筛选，回到全部状态
            this.setData({
                followingPostList: [],
                followingPage: 0,
                followingHasMore: true,
                followingIsLoading: false,
                followingIsLoadingMore: false,
                followingSelectedUserId: null
            });

            // 刷新头像栏
            try {
                if (this.$refs.followingAvatarBar && this.$refs.followingAvatarBar.refresh) {
                    this.$refs.followingAvatarBar.refresh();
                }
            } catch (e) {
                console.warn('刷新头像栏失败:', e);
            }

            // 强制刷新
            this.loadFollowingPosts(callback, true);
        },


        // --- touch / scroll guards ---
        onTouchStart(e) {
            try {
                const t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
                if (!t) return;
                this.touchStartX = t.clientX || t.pageX || 0;
                this.touchStartY = t.clientY || t.pageY || 0;
                this.touchMoved = false;
            } catch (_) {}
        },
        onTouchMove(e) {
            try {
                const t = (e && e.touches && e.touches[0]) || (e && e.changedTouches && e.changedTouches[0]);
                if (!t) return;
                const dx = (t.clientX || t.pageX || 0) - (this.touchStartX || 0);
                const dy = (t.clientY || t.pageY || 0) - (this.touchStartY || 0);
                if (Math.abs(dx) + Math.abs(dy) > 8) {
                    this.touchMoved = true;
                    if (typeof this.kickScrollGuard === 'function') this.kickScrollGuard();
                }
            } catch (_) {}
        },
        onTouchEnd() {
            if (this.touchMoved || this.isTouchScrolling) {
                if (typeof this.kickScrollGuard === 'function') this.kickScrollGuard();
            }
        },
        tapDisabled() {
            try {
                if (this.isTouchScrolling) return true;
                if (this.lastScrollTime && (Date.now() - this.lastScrollTime) < 300) return true;
            } catch (_) {}
            return false;
        },
        // Centralized guard to mark scrolling and clear after a quiet period
        kickScrollGuard() {
            try {
                this.isTouchScrolling = true;
                this.lastScrollTime = Date.now();
                if (this.hoverResetTimer) {
                    clearTimeout(this.hoverResetTimer);
                    this.hoverResetTimer = null;
                }
                this.hoverResetTimer = setTimeout(() => {
                    this.isTouchScrolling = false;
                }, 350);
            } catch (_) {}
        },

        // 临时方法：强制加载数据
        forceLoadData() {
            console.log('🔴 [forceLoadData] 手动触发数据加载');
            this.getIndexData();
        },

        // 分享到好友/群聊
        onShareAppMessage(res) {
            return getShareAppMessageConfig({
                title: 'poementer',
                path: '/pages/index/index'
            });
        },

        // 分享到朋友圈
        onShareTimeline() {
            return getShareTimelineConfig({
                title: 'poementer'
            });
        }
    }
};
</script>
<style>
.page-wrapper {
    height: 100vh;
    width: 100%;
    overflow: hidden;
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: var(--app-page-bg, #ffffff);
}

.container {
    /* #ifdef APP-PLUS || APP-HARMONY */
    /* 顶部 fixed top-bar(120rpx) + 切换栏(88rpx) 共 208rpx，叠加安全区，避免内容钻到切换栏下面 */
    padding-top: calc(208rpx + env(safe-area-inset-top, 44px));
    padding-top: calc(208rpx + var(--safe-area-inset-top, env(safe-area-inset-top, 44px)));
    /* #endif */
    /* #ifdef H5 */
    padding-top: calc(208rpx + env(safe-area-inset-top, 0px));
    padding-top: calc(208rpx + var(--safe-area-inset-top, env(safe-area-inset-top, 0px)));
    /* #endif */
    /* #ifdef MP-WEIXIN */
    padding-top: 0;
    /* #endif */
    /* 为底部固定 TabBar（120rpx + 安全区）预留空间，避免末条内容被遮挡 */
    padding-bottom: calc(140rpx + env(safe-area-inset-bottom, 0px));
    padding-bottom: calc(140rpx + constant(safe-area-inset-bottom));
    padding-bottom: calc(140rpx + var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));
    background-color: var(--app-page-bg, #ffffff);
    min-height: 100vh;
    position: relative;
    overflow: hidden;
    overscroll-behavior: none;
    height: 100vh;
    box-sizing: border-box;
}


.poem-mode-container {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100vh;
    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
    z-index: 100;
    overflow: hidden;
}

.swipe-indicator {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    color: rgba(255, 255, 255, 0.8);
    font-size: 28rpx;
    padding: 20rpx 30rpx;
    background: rgba(0, 0, 0, 0.3);
    border-radius: 50rpx;
    backdrop-filter: blur(10rpx);
}

.swipe-indicator.left {
    left: 30rpx;
}

.swipe-indicator.right {
    right: 30rpx;
}

.post-indicator {
    position: absolute;
    bottom: 60rpx;
    left: 50%;
    transform: translateX(-50%);
    color: rgba(255, 255, 255, 0.9);
    font-size: 24rpx;
    padding: 12rpx 24rpx;
    background: rgba(0, 0, 0, 0.4);
    border-radius: 30rpx;
    backdrop-filter: blur(10rpx);
}

.list-mode-container,
.list-content {
    display: block;
}

.square-mode-container {
    display: block;
    height: 100%;
    overflow: hidden;
    position: relative;
    --app-post-wrapper-bg: var(--app-surface-bg, #ffffff);
    --app-post-wrapper-margin: 0 0 20rpx 0;
    --app-post-wrapper-shadow: none;
    --app-post-wrapper-radius: 0;
    --app-post-wrapper-border: none;
    --app-post-wrapper-divider: 1rpx solid var(--app-surface-divider, #f0f0f0);
    /* #ifdef MP-WEIXIN */
    z-index: 100; /* 小程序端：高于 top-bar::before，但低于 top-bar 和 tabs */
    padding-top: 280rpx; /* 增加上边距，避免内容被 top-bar 和 tabs 遮挡 */
    /* #endif */
    /* #ifndef MP-WEIXIN */
    z-index: 1;
    /* #endif */
}

#post-list-container,
#following-list-container,
#discussion-list-container {
    padding-top: 0;
    box-sizing: border-box;
}

.swiper-page .empty-state {
    /* #ifdef APP-PLUS || APP-HARMONY */
    margin-top: 160rpx;
    /* #endif */
    /* #ifdef H5 */
    margin-top: 100rpx;
    /* #endif */
}

.post-item-wrapper {
    background: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));
    margin-bottom: 20rpx;
    padding: 0;
    box-shadow: none;
    border-radius: 0;
    border-bottom: var(--app-post-wrapper-divider, 1rpx solid #f0f0f0);
}

.post-item-wrapper.original-post {
    background: var(--app-post-original-bg, linear-gradient(180deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0) 90%, rgba(235, 200, 141, 0.05) 95%, rgba(235, 200, 141, 0.08) 100%));
    border-left: none;
    position: relative;
}

.post-content-navigator {
    display: block;
    background: transparent;
}

.navigator-hover {
    background-color: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.02));
}

.is-scrolling .navigator-hover {
    background-color: transparent !important;
}
.is-scrolling .post-image:active,
.is-scrolling .post-tag:active,
.is-scrolling .home-filter-trigger:active,
.is-scrolling .home-filter-option:active,
.is-scrolling .like-icon-container:active {
    transform: none !important;
    opacity: 1 !important;
    background: transparent !important;
}
.is-scrolling .post-item-wrapper :active {
    transform: none !important;
    opacity: 1 !important;
    background: transparent !important;
}
.is-scrolling .post-image,
.is-scrolling .like-icon,
.is-scrolling .like-icon-container,
.is-scrolling .home-filter-trigger,
.is-scrolling .home-filter-option,
.is-scrolling .post-item-wrapper,
.is-scrolling .post-content-navigator {
    transition: none !important;
}

.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 100rpx 40rpx;
    text-align: center;
}

.empty-icon {
    font-size: 120rpx;
    margin-bottom: 30rpx;
    opacity: 0.6;
}

.empty-text {
    font-size: 32rpx;
    color: var(--app-secondary-text, #666);
    margin-bottom: 15rpx;
}

.empty-subtext {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

.loading-more {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 40rpx;
}

.loading-text {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

.loading-footer {
    text-align: center;
    padding: 20rpx 0;
    color: var(--app-muted-text, #999);
    font-size: 14px;
}

.home-filter-mask {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 1;
    background: transparent;
}

.home-filter-layer {
    position: fixed;
    right: 30rpx;
    z-index: 1200;
    pointer-events: none;
}

.home-filter-container {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    background: transparent;
    pointer-events: auto;
}

.home-filter-trigger {
    position: relative;
    width: 64rpx;
    height: 64rpx;
    border-radius: 18rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    transition: all 0.3s ease;
}

.home-filter-trigger:active {
    transform: scale(0.92);
    opacity: 0.7;
}

.home-filter-trigger--active {
    background: transparent;
}

.home-filter-trigger-icon {
    width: 40rpx;
    height: 40rpx;
    filter: var(--app-filter-icon-filter, none);
    transform-origin: center center;
    transition: opacity 0.18s ease, transform 0.3s cubic-bezier(0.33, 1, 0.68, 1);
}

/* 滚动后筛选图标缩退，正三角形升起（与个人主页展开三角一致） */
.home-filter-triangle {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 0;
    height: 0;
    border-left: 14rpx solid transparent;
    border-right: 14rpx solid transparent;
    border-bottom: 24rpx solid var(--app-post-menu-dot-color, #666);
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.2) rotate(-90deg);
    transform-origin: center center;
    transition: opacity 0.18s ease, transform 0.3s cubic-bezier(0.33, 1, 0.68, 1);
    pointer-events: none;
}

.home-filter-trigger--morph .home-filter-trigger-icon {
    opacity: 0;
    transform: scale(0.3) rotate(90deg);
}

.home-filter-trigger--morph .home-filter-triangle {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1) rotate(0deg);
}

.home-filter-trigger--morph .home-filter-triangle--down {
    transform: translate(-50%, -50%) scale(1) rotate(180deg);
}

.home-filter-panel {
  z-index: 2;
  position: relative;
    width: 332rpx;
    margin-top: 12rpx;
    padding: 24rpx;
    border-radius: 20rpx;
    background: var(--app-elevated-bg, #ffffff);
    box-shadow: var(--app-surface-shadow, 0 16rpx 40rpx rgba(0, 0, 0, 0.12));
    border: var(--app-surface-border-line, none);
    box-sizing: border-box;
}

.home-filter-option {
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

.home-filter-option + .home-filter-option {
    margin-top: 12rpx;
}

.home-filter-option--active {
    background: var(--app-accent-color, #6d6565);
    color: #ffffff;
}

.end-tip {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 40rpx 20rpx;
    color: var(--app-muted-text, #999);
}

.end-text {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
    text-align: center;
}

.page-swiper {
    /* #ifdef APP-PLUS || APP-HARMONY */
    /* 与 .container 的 padding 保持一致：顶部 top-bar+tabs+安全区，底部 TabBar+安全区 */
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 44px)) - 140rpx - env(safe-area-inset-bottom, 0px));
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 44px)) - 140rpx - constant(safe-area-inset-bottom));
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 44px)) - 140rpx - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));
    /* #endif */
    /* #ifdef H5 */
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - 140rpx - env(safe-area-inset-bottom, 0px));
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - 140rpx - constant(safe-area-inset-bottom));
    height: calc(100vh - 208rpx - var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) - 140rpx - var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)));
    /* #endif */
    /* #ifdef MP-WEIXIN */
    height: 100%; /* 小程序端：使用父容器的高度 */
    /* #endif */
    width: 100%;
    overflow: hidden;
    overscroll-behavior: none;
    position: relative;
    /* 确保在 top-bar 和 tabs 下方，但高于背景 */
    z-index: 100;
}

.swiper-page {
    height: 100%;
    position: relative;
    z-index: 100;
    background-color: var(--app-page-bg, #ffffff);
}

.swiper-page > view:first-child {
    /* #ifdef APP-PLUS || APP-HARMONY */
    margin-top: 40rpx;
    /* #endif */
    /* #ifdef H5 */
    margin-top: 10rpx;
    /* #endif */
}

.refresh-text {
    font-size: 24rpx;
    color: #ffc107;
    font-weight: 500;
}

.swiper-page .uni-pull-refresh-spinner,
.swiper-page .wx-pull-refresh-spinner {
    color: var(--app-muted-text, #999999) !important;
    border-color: var(--app-muted-text, #999999) !important;
}

.swiper-page .uni-pull-refresh,
.swiper-page .wx-pull-refresh {
    background: var(--app-page-bg, #ffffff);
}

.container--wide-rail {
    padding-top: calc(52px + var(--app-safe-area-top, 0px)) !important;
    padding-bottom: var(--app-safe-area-bottom, 0px) !important;
    padding-left: var(--app-nav-rail-width, 0px) !important;
    padding-right: var(--app-safe-area-right, 0px) !important;
}

.container--wide-rail .page-swiper {
    height: 100% !important;
}

.container--wide-rail .home-filter-layer {
    left: var(--app-nav-rail-width, 0px);
    right: var(--app-safe-area-right, 0px);
}
</style>
