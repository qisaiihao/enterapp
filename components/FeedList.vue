<template>
    <scroll-view 
        :scroll-y="scrollEnabled" 
        class="feed-list-scroll" 
        @scroll="handleScroll"
        @scrolltolower="handleScrollToLower"
        @touchstart="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        :refresher-enabled="refresherEnabled"
        :refresher-triggered="refresherTriggered"
        :refresher-threshold="90"
        :refresher-background="appThemeMode === 'dark' ? '#0f1115' : '#ffffff'"
        :refresher-default-style="appThemeMode === 'dark' ? 'white' : 'black'"
        :refresher-background-style="appThemeMode === 'dark' ? '#0f1115' : '#ffffff'"
        @refresherrefresh="onRefresherRefresh"
    >
        <!-- 顶部筛选按钮插槽 -->
        <slot name="filter"></slot>

        <view v-if="loadFailed && !posts.length" class="empty-state" v-show="!hideEmpty">
            <view class="empty-text">暂时无法加载帖子</view>
            <view class="feed-retry" role="button" @tap="$emit('load-more')">重新加载</view>
        </view>
        <!-- 骨架屏：初次加载或正在加载且没有数据时显示 -->
        <view v-else-if="(isLoading && posts.length === 0) || (posts.length === 0 && !hasEverLoaded)">
            <skeleton pageType="index" />
        </view>

        <!-- 空状态：确认没有数据时才显示 -->
        <view v-else-if="posts.length === 0 && hasEverLoaded && !isLoading" v-show="!hideEmpty" class="empty-state">
            <view class="empty-text">{{ emptyText }}</view>
            <view class="empty-subtext">{{ emptySubtext }}</view>
        </view>

        <!-- 帖子列表 -->
        <view v-else :id="containerId" :class="['feed-posts-container', { 'feed-posts-container--masonry': useTwoColumnLayout }]">
            <view v-if="useTwoColumnLayout" class="app-masonry-columns feed-masonry">
                <view class="app-masonry-column">
                    <post-item
                        v-for="entry in leftColumnPosts"
                        :key="entry.item && entry.item._id ? entry.item._id : entry.index"
                        :class="{ 'comment-preview-card': entry.item && entry.item.commentCount > 0 }"
                        :data-index="entry.index"
                        preview-enabled
                        :item="entry.item"
                        :index="entry.index"
                        :swiper-height="swiperHeights[entry.index]"
                        :show-vote-section="true"
                        :list-type="listType"
                        :show-poem-author="showPoemAuthor"
                        :expanded="expanded"
                        @avatar-error="$emit('avatar-error', $event)"
                        @avatar-load="$emit('avatar-load', $event)"
                        @navigate-to-user="$emit('navigate-to-user', $event)"
                        @preview-image="$emit('preview-image', $event)"
                        @image-error="$emit('image-error', $event)"
                        @image-load="$emit('image-load', $event)"
                        @tag-click="$emit('tag-click', $event)"
                        @vote="$emit('vote', $event)"
                        @comment-click="$emit('comment-click', $event)"
                        @like-icon-error="$emit('like-icon-error', $event)"
                        @inner-swiper-touch-change="$emit('inner-swiper-touch-change', $event)"
                    />
                </view>
                <view class="app-masonry-column">
                    <post-item
                        v-for="entry in rightColumnPosts"
                        :key="entry.item && entry.item._id ? entry.item._id : entry.index"
                        :class="{ 'comment-preview-card': entry.item && entry.item.commentCount > 0 }"
                        :data-index="entry.index"
                        preview-enabled
                        :item="entry.item"
                        :index="entry.index"
                        :swiper-height="swiperHeights[entry.index]"
                        :show-vote-section="true"
                        :list-type="listType"
                        :show-poem-author="showPoemAuthor"
                        :expanded="expanded"
                        @avatar-error="$emit('avatar-error', $event)"
                        @avatar-load="$emit('avatar-load', $event)"
                        @navigate-to-user="$emit('navigate-to-user', $event)"
                        @preview-image="$emit('preview-image', $event)"
                        @image-error="$emit('image-error', $event)"
                        @image-load="$emit('image-load', $event)"
                        @tag-click="$emit('tag-click', $event)"
                        @vote="$emit('vote', $event)"
                        @comment-click="$emit('comment-click', $event)"
                        @like-icon-error="$emit('like-icon-error', $event)"
                        @inner-swiper-touch-change="$emit('inner-swiper-touch-change', $event)"
                    />
                </view>
            </view>
            <template v-else>
                <post-item
                    v-for="(item, index) in posts"
                    :key="item && item._id ? item._id : index"
                    :class="{ 'comment-preview-card': item && item.commentCount > 0 }"
                    :data-index="index"
                    preview-enabled
                    :item="item"
                    :index="index"
                    :swiper-height="swiperHeights[index]"
                    :show-vote-section="true"
                    :list-type="listType"
                    :show-poem-author="showPoemAuthor"
                    :expanded="expanded"
                    @avatar-error="$emit('avatar-error', $event)"
                    @avatar-load="$emit('avatar-load', $event)"
                    @navigate-to-user="$emit('navigate-to-user', $event)"
                    @preview-image="$emit('preview-image', $event)"
                    @image-error="$emit('image-error', $event)"
                    @image-load="$emit('image-load', $event)"
                    @tag-click="$emit('tag-click', $event)"
                    @vote="$emit('vote', $event)"
                    @comment-click="$emit('comment-click', $event)"
                    @like-icon-error="$emit('like-icon-error', $event)"
                    @inner-swiper-touch-change="$emit('inner-swiper-touch-change', $event)"
                />
            </template>
        </view>

        <!-- 加载更多提示 -->
        <view v-if="isLoadingMore" class="loading-more">
            <text class="loading-text">加载中...</text>
        </view>
        <view v-else-if="loadFailed && posts.length" class="loading-more">
            <view class="feed-retry" role="button" @tap="$emit('load-more')">加载失败，点击重试</view>
        </view>

        <!-- 底部提示 -->
        <view v-if="!hasMore && posts.length > 0" class="end-tip">
            <text class="end-text">{{ endText }}</text>
        </view>
    </scroll-view>
</template>

<script>
import skeleton from '@/components/skeleton/skeleton';
import PostItem from '@/components/PostItem.vue';
import { getWindowInfoCompat } from '@/utils/system-info.js';
import { watchVisibleCommentPreviews } from '@/utils/visibleCommentPreviews.js';

export default {
    name: 'FeedList',
    components: {
        skeleton,
        PostItem
    },
    emits: ['avatar-error', 'avatar-load', 'navigate-to-user', 'preview-image', 'image-error', 'image-load', 'tag-click', 'vote', 'comment-click', 'like-icon-error', 'inner-swiper-touch-change', 'refresh', 'load-more', 'scroll-top', 'touch-start', 'touch-move', 'touch-end'],
    props: {
        previewActive: Boolean,
        hideEmpty: Boolean,
        loadFailed: Boolean,
        // 帖子列表
        posts: {
            type: Array,
            default: () => []
        },
        // 加载中（首次加载，显示骨架屏）
        isLoading: {
            type: Boolean,
            default: false
        },
        // 加载更多中
        isLoadingMore: {
            type: Boolean,
            default: false
        },
        // 是否还有更多
        hasMore: {
            type: Boolean,
            default: true
        },
        // 下拉刷新状态
        refresherTriggered: {
            type: Boolean,
            default: false
        },
        // 列表类型，传递给 PostItem
        listType: {
            type: String,
            default: 'home'
        },
        // 是否全文展开全部帖子（由页面统一控制）
        expanded: {
            type: Boolean,
            default: false
        },
        // 空状态配置
        emptyText: {
            type: String,
            default: '还没有帖子哦～'
        },
        emptySubtext: {
            type: String,
            default: '快来发布第一条帖子吧！'
        },
        // 底部提示文案
        endText: {
            type: String,
            default: '--- 我是有底线的 ---'
        },
        // 容器ID（用于滚动加载检测）
        containerId: {
            type: String,
            default: 'feed-list-container'
        },
        // swiper高度（从父组件传入）
        swiperHeights: {
            type: Object,
            default: () => ({})
        },
        // 预加载阈值（窗口高度的倍数）
        preloadThreshold: {
            type: Number,
            default: 2
        },
        // 是否允许滚动（用于左右滑动时禁用上下滚动）
        scrollEnabled: {
            type: Boolean,
            default: true
        },
        // 是否允许下拉刷新（用于左右滑动时禁用）
        refresherEnabled: {
            type: Boolean,
            default: true
        },
        // 是否曾经加载过数据（用于区分初始状态和真正的空状态）
        hasEverLoaded: {
            type: Boolean,
            default: false
        },
        // 是否显示诗歌作者
        showPoemAuthor: {
            type: Boolean,
            default: true
        }
    },
    data() {
        return {
            scrollTimer: null,
            viewportFillTimer: null,
            viewportAutoFillCount: 0,
            touchStartX: 0,
            touchStartY: 0,
            touchMoved: false
        };
    },
    computed: {
        useTwoColumnLayout() {
            return !!(this.appLayout && this.appLayout.feedColumns >= 2);
        },
        viewportFillWatchKey() {
            const layout = this.appLayout || {};
            return `${layout.feedColumns || 1}:${layout.windowWidth || 0}:${layout.windowHeight || 0}`;
        },
        leftColumnPosts() {
            const list = Array.isArray(this.posts) ? this.posts : [];
            const out = [];
            for (let i = 0; i < list.length; i += 2) {
                out.push({ item: list[i], index: i });
            }
            return out;
        },
        rightColumnPosts() {
            const list = Array.isArray(this.posts) ? this.posts : [];
            const out = [];
            for (let i = 1; i < list.length; i += 2) {
                out.push({ item: list[i], index: i });
            }
            return out;
        }
    },
    mounted() {
        watchVisibleCommentPreviews(this,
            () => this.previewActive && !this.refresherTriggered && this.posts,
            () => this.useTwoColumnLayout);
    },
    watch: {
        posts: {
            handler(newVal, oldVal) {
                const newLen = Array.isArray(newVal) ? newVal.length : 0;
                const oldLen = Array.isArray(oldVal) ? oldVal.length : 0;
                console.log('📋 [FeedList] posts 变化:', newLen);
                if (newLen === 0) {
                    this.viewportAutoFillCount = 0;
                    return;
                }
                if (newLen > oldLen && !this.isLoading && !this.isLoadingMore && this.hasMore) {
                    this.scheduleViewportFillCheck({ resetCounter: oldLen === 0 });
                }
            },
            immediate: true
        },
        isLoading(nextVal, prevVal) {
            if (prevVal && !nextVal && this.hasMore && Array.isArray(this.posts) && this.posts.length > 0) {
                this.scheduleViewportFillCheck({ resetCounter: true });
            }
        },
        viewportFillWatchKey() {
            if (!this.isLoading && !this.isLoadingMore && this.hasMore && Array.isArray(this.posts) && this.posts.length > 0) {
                this.scheduleViewportFillCheck({ resetCounter: true });
            }
        }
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

        // 下拉刷新
        onRefresherRefresh() {
            this.$emit('refresh');
        },

        handleScrollToLower() {
            if (this.loadFailed || !this.hasMore || this.isLoading || this.isLoadingMore) {
                return;
            }
            this.$emit('load-more');
        },

        // 滚动事件 - 检测是否需要加载更多
        handleScroll(e) {
            const scrollTop = (e && e.detail && e.detail.scrollTop) || 0;
            this.$emit('scroll-top', scrollTop);
            if (this.scrollTimer) {
                clearTimeout(this.scrollTimer);
            }
            this.scrollTimer = setTimeout(() => {
                this.checkLoadMore();
            }, 100);
        },

        scheduleViewportFillCheck({ resetCounter = false } = {}) {
            if (resetCounter) {
                this.viewportAutoFillCount = 0;
            }
            if (this.viewportFillTimer) {
                clearTimeout(this.viewportFillTimer);
                this.viewportFillTimer = null;
            }
            if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
            if (!Array.isArray(this.posts) || this.posts.length === 0) return;
            if (this.viewportAutoFillCount >= 3) return;

            this.$nextTick(() => {
                this.viewportFillTimer = setTimeout(() => {
                    this.viewportFillTimer = null;
                    this.checkViewportFill();
                }, 100);
            });
        },

        checkViewportFill() {
            if (this.loadFailed || !this.hasMore || this.isLoading || this.isLoadingMore) return;
            if (!Array.isArray(this.posts) || this.posts.length === 0) return;
            if (this.viewportAutoFillCount >= 3) return;

            try {
                const winH = this.getViewportHeight();
                if (!winH) return;

                uni.createSelectorQuery()
                    .in(this)
                    .select(`#${this.containerId}`)
                    .boundingClientRect((rect) => {
                        if (!rect || !rect.height) return;
                        if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
                        const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : ((rect.top || 0) + rect.height);
                        if (rectBottom <= winH + 120) {
                            this.viewportAutoFillCount += 1;
                            this.$emit('load-more');
                        }
                    })
                    .exec();
            } catch (_) {}
        },

        // 检查是否需要加载更多
        checkLoadMore() {
            if (this.loadFailed || !this.hasMore || this.isLoading || this.isLoadingMore) {
                return;
            }

            try {
                const winH = this.getViewportHeight();
                if (!winH) {
                    return;
                }

                uni.createSelectorQuery()
                    .in(this)
                    .select(`#${this.containerId}`)
                    .boundingClientRect((rect) => {
                        if (!rect || !rect.height) {
                            return;
                        }

                        const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : ((rect.top || 0) + rect.height);
                        let distanceToBottom = rectBottom - winH;

                        if (distanceToBottom < 0) {
                            distanceToBottom = 0;
                        }

                        const preloadThreshold = winH * this.preloadThreshold;

                        if (distanceToBottom < preloadThreshold) {
                            this.$emit('load-more');
                        }
                    })
                    .exec();
            } catch (err) {
                console.error('FeedList 滚动检测失败:', err);
            }
        },

        // 触摸事件（用于滚动状态检测）
        onTouchStart(e) {
            if (e.touches && e.touches.length > 0) {
                this.touchStartX = e.touches[0].clientX;
                this.touchStartY = e.touches[0].clientY;
            }
            this.touchMoved = false;
            this.$emit('touch-start', e);
        },

        onTouchMove(e) {
            this.touchMoved = true;
            this.$emit('touch-move', e);
        },

        onTouchEnd(e) {
            this.$emit('touch-end', e);
        }
    },
    beforeUnmount() {
        if (this.scrollTimer) {
            clearTimeout(this.scrollTimer);
            this.scrollTimer = null;
        }
        if (this.viewportFillTimer) {
            clearTimeout(this.viewportFillTimer);
            this.viewportFillTimer = null;
        }
    }
};
</script>

<style scoped>
.feed-list-scroll {
    height: 100%;
    width: 100%;
    background-color: var(--app-page-bg, #ffffff);
}

.feed-list-scroll :deep(.skeleton-wrapper) {
    min-height: 100%;
    padding-top: 0;
}

.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 100rpx 40rpx;
    animation: emptyFadeIn 0.5s ease;
}

@keyframes emptyFadeIn {
    from {
        opacity: 0;
        transform: scale(0.95);
    }
    to {
        opacity: 1;
        transform: scale(1);
    }
}

.empty-text {
    font-size: 32rpx;
    color: var(--app-primary-text, #333);
    margin-bottom: 10rpx;
}

.empty-subtext {
    font-size: 26rpx;
    color: var(--app-muted-text, #999);
}

.feed-retry {
    padding: 16rpx 32rpx;
    border-radius: 999rpx;
    font-size: 28rpx;
    color: var(--app-secondary-text, #666);
    background: var(--app-subtle-surface-bg, #f2f2f2);
    cursor: pointer;
}

.loading-more {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 30rpx 0;
    animation: loadingFadeIn 0.3s ease;
}

@keyframes loadingFadeIn {
    from { opacity: 0; transform: translateY(10rpx); }
    to { opacity: 1; transform: translateY(0); }
}

.loading-text {
    font-size: 26rpx;
    color: var(--app-muted-text, #999);
}

/* 加载点动画 */
.loading-more::before {
    content: '';
    width: 28rpx;
    height: 28rpx;
    border: 3rpx solid var(--app-border-color, #e0e0e0);
    border-top-color: var(--app-primary-text, #333);
    border-radius: 50%;
    margin-right: 16rpx;
    animation: loadingSpin 0.8s linear infinite;
}

@keyframes loadingSpin {
    to { transform: rotate(360deg); }
}

.end-tip {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 30rpx 0 60rpx;
}

.end-text {
    font-size: 24rpx;
    color: var(--app-muted-text, #ccc);
}

.feed-posts-container--masonry {
    max-width: 1120px;
    margin: 0 auto;
    padding: 16px 20px 24px;
    box-sizing: border-box;
}

.feed-masonry :deep(.post-item-wrapper) {
    border-radius: 14px;
    border: 1px solid var(--app-border-color, rgba(0, 0, 0, 0.08));
    margin: 0 0 16px 0;
    box-shadow: var(--app-post-wrapper-shadow, 0 4px 16px rgba(0, 0, 0, 0.05));
}
</style>
