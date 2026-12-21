<template>
    <!-- pages/my-likes/my-likes.wxml -->
    <view class="container my-likes-page" :class="{ 'my-likes-page--wide': isWideLayout }" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars]">
        <!-- 顶部导航栏 -->
        <view class="header">
            <view class="header-left" @tap="goBack">
                <image class="back-icon-image" src="/static/images/left_exit.png" mode="aspectFit"></image>
            </view>
            <text class="header-title">我的点赞</text>
        </view>


        <!-- 主内容始终渲染 -->
        <view class="my-likes-body">
            <view v-if="likedPosts.length > 0" id="my-likes-list-container" class="post-list" :class="{ 'post-list--masonry': useTwoColumnLikes, 'post-list--single-wide': isSingleWideLike }">
                <view v-if="useTwoColumnLikes" class="app-masonry-columns my-likes-masonry">
                    <view class="app-masonry-column">
                        <view class="post-item" @tap="navigateToPost" :data-id="entry.item._id" v-for="entry in leftColumnLikes" :key="entry.item._id || entry.index">
                            <view class="author-info">
                                <image class="author-avatar" :src="mediaSrc(resolvePostAvatar(entry.item), 'avatar')" @load="mediaReady(resolvePostAvatar(entry.item))" mode="aspectFill" @error="mediaError(resolvePostAvatar(entry.item))"></image>
                                <text class="author-name">{{ entry.item.authorName }}</text>
                            </view>

                            <view class="post-title">{{ entry.item.title }}</view>

                            <view class="post-content-preview">{{ entry.item.content }}</view>

                            <view v-if="entry.item.imageUrl || (entry.item.imageUrls && entry.item.imageUrls.length > 0)" class="image-container" :id="'image-container-' + entry.index">
                                <block v-if="entry.item.imageUrls && entry.item.imageUrls.length === 1">
                                    <image
                                        :id="'single-image-' + entry.item._id"
                                        class="media-lazy" :data-media="entry.item.imageUrls[0]" :src="lazyMediaSrc(entry.item.imageUrls[0])"
                                        :mode="imageClampHeights[entry.item._id] ? 'aspectFill' : 'widthFix'"
                                        :style="
                                            'width: 100%; height: ' +
                                            (imageClampHeights[entry.item._id] ? imageClampHeights[entry.item._id] + 'px' : 'auto') +
                                            '; object-fit: ' +
                                            (imageClampHeights[entry.item._id] ? 'cover' : 'contain') +
                                            '; background-color: var(--app-subtle-surface-bg, #f0f0f0);'
                                        "
                                        @load="mediaReady(entry.item.imageUrls[0], $event, onImageLoad)"
                                        :data-postid="entry.item._id"
                                        data-type="single"
                                        @error="mediaError(entry.item.imageUrls[0])"
                                        @tap.stop.prevent="handlePreview"
                                        :data-src="entry.item.imageUrls[0]"
                                        :data-original-image-urls="entry.item.originalImageUrls || entry.item.imageUrls"
                                        :lazy-load="true"
                                    />
                                </block>
                                <block v-else-if="entry.item.imageUrls && entry.item.imageUrls.length > 1">
                                    <swiper
                                        :id="'swiper-' + entry.item._id"
                                        class="image-swiper"
                                        :indicator-dots="true"
                                        :circular="true"
                                        :style="'width: 100%; height: ' + (swiperHeights[entry.index] ? swiperHeights[entry.index] + 'px' : '220px') + ';'"
                                    >
                                        <block v-for="(img, imgindex) in entry.item.imageUrls" :key="imgindex">
                                            <swiper-item>
                                                <image
                                                    class="media-lazy" :data-media="img" :src="lazyMediaSrc(img)"
                                                    mode="aspectFill"
                                                    @load="mediaReady(img, $event, onImageLoad)"
                                                    :data-postid="entry.item._id"
                                                    :data-postindex="entry.index"
                                                    :data-swiper-selector="'#swiper-' + entry.item._id"
                                                    :data-imgindex="imgindex"
                                                    data-type="multi"
                                                    @error="mediaError(img)"
                                                    @tap.stop.prevent="handlePreview"
                                                    :data-src="img"
                                                    :data-original-image-urls="entry.item.originalImageUrls || entry.item.imageUrls"
                                                    :lazy-load="true"
                                                    style="width: 100%; height: 100%; object-fit: cover; background-color: var(--app-subtle-surface-bg, #f0f0f0)"
                                                />
                                            </swiper-item>
                                        </block>
                                    </swiper>
                                </block>
                            </view>

                            <view class="post-meta">
                                <text class="post-time">{{ entry.item.formattedCreateTime }}</text>
                            </view>
                        </view>
                    </view>

                    <view class="app-masonry-column">
                        <view class="post-item" @tap="navigateToPost" :data-id="entry.item._id" v-for="entry in rightColumnLikes" :key="entry.item._id || entry.index">
                            <view class="author-info">
                                <image class="author-avatar" :src="mediaSrc(resolvePostAvatar(entry.item), 'avatar')" @load="mediaReady(resolvePostAvatar(entry.item))" mode="aspectFill" @error="mediaError(resolvePostAvatar(entry.item))"></image>
                                <text class="author-name">{{ entry.item.authorName }}</text>
                            </view>

                            <view class="post-title">{{ entry.item.title }}</view>

                            <view class="post-content-preview">{{ entry.item.content }}</view>

                            <view v-if="entry.item.imageUrl || (entry.item.imageUrls && entry.item.imageUrls.length > 0)" class="image-container" :id="'image-container-' + entry.index">
                                <block v-if="entry.item.imageUrls && entry.item.imageUrls.length === 1">
                                    <image
                                        :id="'single-image-' + entry.item._id"
                                        class="media-lazy" :data-media="entry.item.imageUrls[0]" :src="lazyMediaSrc(entry.item.imageUrls[0])"
                                        :mode="imageClampHeights[entry.item._id] ? 'aspectFill' : 'widthFix'"
                                        :style="
                                            'width: 100%; height: ' +
                                            (imageClampHeights[entry.item._id] ? imageClampHeights[entry.item._id] + 'px' : 'auto') +
                                            '; object-fit: ' +
                                            (imageClampHeights[entry.item._id] ? 'cover' : 'contain') +
                                            '; background-color: var(--app-subtle-surface-bg, #f0f0f0);'
                                        "
                                        @load="mediaReady(entry.item.imageUrls[0], $event, onImageLoad)"
                                        :data-postid="entry.item._id"
                                        data-type="single"
                                        @error="mediaError(entry.item.imageUrls[0])"
                                        @tap.stop.prevent="handlePreview"
                                        :data-src="entry.item.imageUrls[0]"
                                        :data-original-image-urls="entry.item.originalImageUrls || entry.item.imageUrls"
                                        :lazy-load="true"
                                    />
                                </block>
                                <block v-else-if="entry.item.imageUrls && entry.item.imageUrls.length > 1">
                                    <swiper
                                        :id="'swiper-' + entry.item._id"
                                        class="image-swiper"
                                        :indicator-dots="true"
                                        :circular="true"
                                        :style="'width: 100%; height: ' + (swiperHeights[entry.index] ? swiperHeights[entry.index] + 'px' : '220px') + ';'"
                                    >
                                        <block v-for="(img, imgindex) in entry.item.imageUrls" :key="imgindex">
                                            <swiper-item>
                                                <image
                                                    class="media-lazy" :data-media="img" :src="lazyMediaSrc(img)"
                                                    mode="aspectFill"
                                                    @load="mediaReady(img, $event, onImageLoad)"
                                                    :data-postid="entry.item._id"
                                                    :data-postindex="entry.index"
                                                    :data-swiper-selector="'#swiper-' + entry.item._id"
                                                    :data-imgindex="imgindex"
                                                    data-type="multi"
                                                    @error="mediaError(img)"
                                                    @tap.stop.prevent="handlePreview"
                                                    :data-src="img"
                                                    :data-original-image-urls="entry.item.originalImageUrls || entry.item.imageUrls"
                                                    :lazy-load="true"
                                                    style="width: 100%; height: 100%; object-fit: cover; background-color: var(--app-subtle-surface-bg, #f0f0f0)"
                                                />
                                            </swiper-item>
                                        </block>
                                    </swiper>
                                </block>
                            </view>

                            <view class="post-meta">
                                <text class="post-time">{{ entry.item.formattedCreateTime }}</text>
                            </view>
                        </view>
                    </view>
                </view>

                <block v-else>
                    <view class="post-item" @tap="navigateToPost" :data-id="item._id" v-for="(item, index) in likedPosts" :key="item._id || index">
                        <!-- Author Info -->

                        <view class="author-info">
                            <image class="author-avatar" :src="mediaSrc(resolvePostAvatar(item), 'avatar')" @load="mediaReady(resolvePostAvatar(item))" mode="aspectFill" @error="mediaError(resolvePostAvatar(item))"></image>
                            <text class="author-name">{{ item.authorName }}</text>
                        </view>

                        <view class="post-title">{{ item.title }}</view>

                        <view class="post-content-preview">{{ item.content }}</view>

                        <!-- 图片显示逻辑（迁移自详情页/首页，支持单图瘦高图钳制和多图swiper高度） -->

                        <view v-if="item.imageUrl || (item.imageUrls && item.imageUrls.length > 0)" class="image-container" :id="'image-container-' + index">
                            <!-- 单张图片 -->
                            <block v-if="item.imageUrls && item.imageUrls.length === 1">
                                <image
                                    :id="'single-image-' + item._id"
                                    class="media-lazy" :data-media="item.imageUrls[0]" :src="lazyMediaSrc(item.imageUrls[0])"
                                    :mode="imageClampHeights[item._id] ? 'aspectFill' : 'widthFix'"
                                    :style="
                                        'width: 100%; height: ' +
                                        (imageClampHeights[item._id] ? imageClampHeights[item._id] + 'px' : 'auto') +
                                        '; object-fit: ' +
                                        (imageClampHeights[item._id] ? 'cover' : 'contain') +
                                        '; background-color: var(--app-subtle-surface-bg, #f0f0f0);'
                                    "
                                    @load="mediaReady(item.imageUrls[0], $event, onImageLoad)"
                                    :data-postid="item._id"
                                    data-type="single"
                                    @error="mediaError(item.imageUrls[0])"
                                    @tap.stop.prevent="handlePreview"
                                    :data-src="item.imageUrls[0]"
                                    :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                                    :lazy-load="true"
                                />
                            </block>
                            <!-- 多张图片 -->
                            <block v-else-if="item.imageUrls && item.imageUrls.length > 1">
                                <swiper
                                    :id="'swiper-' + item._id"
                                    class="image-swiper"
                                    :indicator-dots="true"
                                    :circular="true"
                                    :style="'width: 100%; height: ' + (swiperHeights[index] ? swiperHeights[index] + 'px' : '220px') + ';'"
                                >
                                    <block v-for="(img, imgindex) in item.imageUrls" :key="imgindex">
                                        <swiper-item>
                                            <image
                                                class="media-lazy" :data-media="img" :src="lazyMediaSrc(img)"
                                                mode="aspectFill"
                                                @load="mediaReady(img, $event, onImageLoad)"
                                                :data-postid="item._id"
                                                :data-postindex="index"
                                                :data-swiper-selector="'#swiper-' + item._id"
                                                :data-imgindex="imgindex"
                                                data-type="multi"
                                                @error="mediaError(img)"
                                                @tap.stop.prevent="handlePreview"
                                                :data-src="img"
                                                :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                                                :lazy-load="true"
                                                style="width: 100%; height: 100%; object-fit: cover; background-color: var(--app-subtle-surface-bg, #f0f0f0)"
                                            />
                                        </swiper-item>
                                    </block>
                                </swiper>
                            </block>
                        </view>

                        <!-- Post Meta -->

                        <view class="post-meta">
                            <text class="post-time">{{ item.formattedCreateTime }}</text>
                        </view>
                    </view>
                </block>

                <view class="likes-footer">
                    <text v-if="isLoadingMore" class="likes-footer-text">加载中...</text>
                    <text v-else-if="hasMore" class="likes-footer-action" @tap="onManualLoadMore">加载更多</text>
                    <text v-else class="likes-footer-text">没有更多了</text>
                </view>
            </view>
            <view v-else-if="!isLoading" class="empty-tip">
                <view class="empty-text">你还没有点赞任何帖子哦～</view>
                <view class="empty-subtext">去首页发现精彩内容吧！</view>
            </view>
        </view>
    </view>
    <app-overlay-host />
</template>

<script>
import { previewImage } from '../../utils/imagePreview.js';
import { normalizePostList } from '../../utils/postNormalizer.js';
import { cloudCall } from '../../utils/cloudCall.js';
import postGalleryMixin from '../../mixins/postGallery.js';
import paginationMixin from '../../mixins/pagination.js';
import { resolvePostAuthorAvatar } from '../../utils/defaultAvatar.js';
const PAGE_SIZE = 5;

export default {
    mixins: [paginationMixin, postGalleryMixin],
    data() {
        return {
            likedPosts: [],
            swiperHeights: {},

            // 每个帖子的swiper高度，跟随第一张图片
            // 新增：单图瘦高图钳制高度
            imageClampHeights: {},
            viewportFillTimer: null,
            viewportAutoFillCount: 0,

            imgindex: 0,
            img: ''
        };
    },
    computed: {
        useTwoColumnLikes() {
            return !!(this.appLayout && this.appLayout.feedColumns >= 2 && Array.isArray(this.likedPosts) && this.likedPosts.length > 1);
        },
        isSingleWideLike() {
            return !!(this.appLayout && this.appLayout.feedColumns >= 2 && Array.isArray(this.likedPosts) && this.likedPosts.length === 1);
        },
        viewportFillWatchKey() {
            const layout = this.appLayout || {};
            return `${layout.feedColumns || 1}:${layout.windowWidth || 0}:${layout.windowHeight || 0}`;
        },
        leftColumnLikes() {
            const list = Array.isArray(this.likedPosts) ? this.likedPosts : [];
            const out = [];
            for (let i = 0; i < list.length; i += 2) {
                out.push({ item: list[i], index: i });
            }
            return out;
        },
        rightColumnLikes() {
            const list = Array.isArray(this.likedPosts) ? this.likedPosts : [];
            const out = [];
            for (let i = 1; i < list.length; i += 2) {
                out.push({ item: list[i], index: i });
            }
            return out;
        }
    },
    watch: {
        likedPosts(newVal, oldVal) {
            const newLen = Array.isArray(newVal) ? newVal.length : 0;
            const oldLen = Array.isArray(oldVal) ? oldVal.length : 0;
            if (newLen === 0) {
                this.viewportAutoFillCount = 0;
                return;
            }
            if (newLen > oldLen && !this.isLoading && !this.isLoadingMore && this.hasMore) {
                this.scheduleViewportFillCheck({ resetCounter: oldLen === 0 });
            }
        },
        viewportFillWatchKey() {
            if (!this.isLoading && !this.isLoadingMore && this.hasMore && Array.isArray(this.likedPosts) && this.likedPosts.length > 0) {
                this.scheduleViewportFillCheck({ resetCounter: true });
            }
        }
    },
    beforeUnmount() {
        if (this.viewportFillTimer) {
            clearTimeout(this.viewportFillTimer);
            this.viewportFillTimer = null;
        }
    },
    onLoad: function (options) {
        this.initPagination(this.loadLikedPosts, { pageSize: PAGE_SIZE });
    },
    methods: {
        onManualLoadMore() {
            if (typeof this.loadNext === 'function') {
                this.loadNext().catch(() => {});
            }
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
            if (!Array.isArray(this.likedPosts) || this.likedPosts.length === 0) return;
            if (this.viewportAutoFillCount >= 3) return;

            this.$nextTick(() => {
                this.viewportFillTimer = setTimeout(() => {
                    this.viewportFillTimer = null;
                    this.checkViewportFill();
                }, 120);
            });
        },
        checkViewportFill() {
            if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
            if (!Array.isArray(this.likedPosts) || this.likedPosts.length === 0) return;
            if (this.viewportAutoFillCount >= 3) return;
            if (typeof this.loadNext !== 'function') return;

            try {
                const winH = (typeof window !== 'undefined' && Number(window.innerHeight) > 0)
                    ? window.innerHeight
                    : ((this.appLayout && Number(this.appLayout.windowHeight)) || 0);
                if (!winH) return;

                uni.createSelectorQuery()
                    .in(this)
                    .select('#my-likes-list-container')
                    .boundingClientRect((rect) => {
                        if (!rect || !rect.height) return;
                        if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
                        const rectBottom = Number.isFinite(rect.bottom) ? rect.bottom : ((rect.top || 0) + rect.height);
                        if (rectBottom <= winH + 120) {
                            this.viewportAutoFillCount += 1;
                            this.loadNext().catch(() => {});
                        }
                    })
                    .exec();
            } catch (_) {}
        },
        resolvePostAvatar(post) {
            return resolvePostAuthorAvatar(post);
        },
        // 统一云函数调用
        callCloudFunction(name, data = {}, extraOptions = {}) {
            return cloudCall(name, data, Object.assign({ pageTag: 'my-likes', context: this, requireAuth: true }, extraOptions));
        },
        async loadLikedPosts({ page, isRefresh }) {
            const skip = page * PAGE_SIZE;
            console.log('【my-likes】请求分页参数', {
                page,
                PAGE_SIZE,
                skip,
                limit: PAGE_SIZE
            });
            if (isRefresh) {
                this.setData({
                    swiperHeights: {},
                    imageClampHeights: {}
                });
            }

            try {
                const res = await this.callCloudFunction('getMyLikedPosts', {
                    skip,
                    limit: PAGE_SIZE
                });

                if (!res.result || res.result.success !== true) {
                    const message = (res.result && res.result.message) || '数据加载失败';
                    uni.showToast({
                        title: message,
                        icon: 'none'
                    });
                    const error = new Error(message);
                    error.__toastShown = true;
                    throw error;
                }

                const posts = normalizePostList(res.result.posts || []);
                console.log('【my-likes】本次返回帖子数量:', posts.length);
                // 处理分页数据，避免重复
                const newLikedPosts = page === 0 || isRefresh ? posts : (() => {
                    const existingIds = new Set(this.likedPosts.map(p => p._id));
                    const uniqueNewList = posts.filter(p => p && p._id && !existingIds.has(p._id));
                    return this.likedPosts.concat(uniqueNewList);
                })();
                console.log('【my-likes】更新后 likedPosts 长度:', newLikedPosts.length, 'hasMore:', posts.length === PAGE_SIZE, 'page:', page + 1);
                this.setData({
                    likedPosts: newLikedPosts
                });

                return {
                    list: posts,
                    hasMore: posts.length === PAGE_SIZE
                };
            } catch (err) {
                console.error('Failed to fetch liked posts', err);
                if (!err || !err.__toastShown) {
                    uni.showToast({
                        title: '网络错误',
                        icon: 'none'
                    });
                }
                throw err;
            }
        },

        navigateToPost: function (e) {
            const postId = e.currentTarget.dataset.id;
            uni.navigateTo({
                url: `/pages/post-detail/post-detail?id=${postId}`
            });
        },

        // 预览图片（与首页、我的帖子页统一）
        handlePreview: function (event) {
            const previewResult = previewImage(event);
            if (previewResult === false) {
                console.warn('【my-likes】图片预览失败，缺少必要数据');
            }
        },

        // 图片加载错误处理（与首页、我的帖子页统一）
        onImageError: function (e) {
            console.error('图片加载失败', e);
            const { src } = e.detail;
            console.error('失败的图片URL:', src);
            // 获取当前图片的上下文信息
            const { postindex, imgindex } = e.currentTarget.dataset;
            if (postindex !== undefined && imgindex !== undefined) {
                const post = this.likedPosts[postindex];
                console.error('图片加载失败的上下文:', {
                    postId: post ? post._id : 'unknown',
                    postTitle: post ? post.title : 'unknown',
                    imageIndex: imgindex,
                    imageUrl: src
                });
            }
            // 不显示toast，避免频繁弹窗，但记录错误
            console.error('图片加载失败详情:', {
                error: e.detail,
                src: src,
                dataset: e.currentTarget.dataset
            });
        },

        onAvatarError: function (e) {
            console.error('头像加载失败', e);
            // 可以在这里设置默认头像
        },

        // 返回上一页
        goBack: function () {
            const pages = getCurrentPages();
            if (pages.length > 1) {
                uni.navigateBack({
                    delta: 1,
                    fail: () => {
                        uni.switchTab({
                            url: '/pages/index/index'
                        });
                    }
                });
            } else {
                uni.switchTab({
                    url: '/pages/index/index'
                });
            }
        }
    }
};
</script>
<style>
/* pages/my-likes/my-likes.wxss */
.container {
    padding: 0;
    background-color: var(--app-page-bg, #f7f8fa);
    color: var(--app-primary-text, #111111);
    min-height: 100vh;
}

.my-likes-body {
    padding: 20rpx;
    box-sizing: border-box;
}

.header {
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    padding: calc(var(--app-safe-area-top, 0px) + 20rpx) calc(30rpx + var(--app-safe-area-right, 0px)) 20rpx calc(30rpx + var(--app-safe-area-left, 0px));
    background: var(--app-fixed-bar-bg, #fff);
    border-bottom: 1rpx solid var(--app-border-color, #e9ecef);
}

.header-left {
    position: absolute;
    left: calc(30rpx + var(--app-safe-area-left, 0px));
    bottom: 14rpx;
    width: 60rpx;
    height: 60rpx;
    display: flex;
    align-items: center;
    justify-content: center;
}

.back-icon-image {
    width: 22rpx;
    height: 38rpx;
    filter: var(--app-icon-filter, none);
}

.header-title {
    font-size: 36rpx;
    font-weight: 600;
    color: var(--app-primary-text, #333);
}

.loading-indicator {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 400rpx;
    background-color: var(--app-elevated-bg, #fff);
    border-radius: 16rpx;
    margin: 30rpx;
    box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.05);
}

.loading-indicator text {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

.post-list {
    margin-bottom: 20rpx;
}

.post-list--masonry {
    max-width: 1120px;
    margin: 0 auto;
    padding: 8px 16px 24px;
    box-sizing: border-box;
}

.post-list--single-wide {
    max-width: 680px;
    margin: 0 auto;
    padding: 8px 16px 24px;
    box-sizing: border-box;
}

.my-likes-masonry .post-item {
    border-radius: 14px;
    margin-bottom: 16px;
}

.likes-footer {
    text-align: center;
    padding: 24rpx 0 calc(32rpx + var(--app-safe-area-bottom, 0px));
}

.likes-footer-text {
    font-size: 26rpx;
    color: var(--app-muted-text, #999);
}

.likes-footer-action {
    display: inline-block;
    padding: 12rpx 32rpx;
    border-radius: 999rpx;
    font-size: 26rpx;
    color: var(--app-secondary-text, #666);
    background: var(--app-subtle-surface-bg, #ebedf0);
    cursor: pointer;
}

.post-item {
    width: 100%;
    padding: 30rpx;
    margin-bottom: 20rpx;
    background-color: var(--app-elevated-bg, #ffffff);
    border: 1rpx solid var(--app-border-color, transparent);
    border-radius: 16rpx;
    box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.05);
    box-sizing: border-box;
    transition: transform 0.2s ease;
}

.post-item:active {
    transform: scale(0.98);
}

.author-info {
    display: flex;
    align-items: center;
    margin-bottom: 15rpx;
}

.author-avatar {
    width: 60rpx;
    height: 60rpx;
    border-radius: 50%;
    margin-right: 15rpx;
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
}

.author-name {
    font-size: 28rpx;
    color: var(--app-primary-text, #333);
    font-weight: 500;
}

.post-title {
    font-size: 32rpx;
    font-weight: bold;
    color: var(--app-primary-text, #333333);
    margin-bottom: 10rpx;
    line-height: 1.4;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
}

.post-content-preview {
    font-size: 26rpx;
    color: var(--app-secondary-text, #666666);
    line-height: 1.5;
    margin-bottom: 15rpx;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
}

.image-container {
    position: relative;
    width: 100%;
    margin: 15rpx 0;
}

.post-image {
    width: 100%;
    height: auto;
    display: block;
    transition: transform 0.3s ease;
}

.post-image:active {
    transform: scale(1.05);
}

.image-count-indicator {
    position: absolute;
    top: 15rpx;
    right: 15rpx;
    background-color: rgba(0, 0, 0, 0.6);
    color: white;
    padding: 6rpx 12rpx;
    border-radius: 16rpx;
    font-size: 22rpx;
    z-index: 10;
    backdrop-filter: blur(10rpx);
}

.image-count-text {
    font-size: 22rpx;
    color: white;
}

.post-meta {
    margin-top: 15rpx;
}

.post-time {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
    opacity: 0.8;
}

.empty-tip {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 100rpx 40rpx;
    text-align: center;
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

/* 多图轮播白色背景 */
.swiper-bg-white {
    background: var(--app-subtle-surface-bg, #fff) !important;
}
</style>
