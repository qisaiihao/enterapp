<template>
    <!-- pages/search/search.wxml -->
    <view class="container" :class="{ 'container--dark': appThemeMode === 'dark' }" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars]">
        <!-- 搜索框 -->
        <view class="search-header" :style="headerStyle">
            <view class="back-btn" @tap="goBack" aria-label="返回">
                <image class="back-icon" src="/static/images/left_exit.png" mode="aspectFit"></image>
            </view>
            <view class="search-input-container">
                <view class="search-icon" aria-hidden="true">
                    <view class="search-icon-ring"></view>
                    <view class="search-icon-handle"></view>
                </view>
                <input
                    class="search-input"
                    placeholder="搜索帖子..."
                    placeholder-class="search-input-placeholder"
                    :value="searchKeyword"
                    @input="onSearchInput"
                    @confirm="onSearchConfirm"
                    :focus="true"
                    confirm-type="search"
                />
                <view v-if="searchKeyword" class="clear-btn" @tap="clearSearch">×</view>
            </view>
        </view>

        <!-- 搜索过滤 -->
        <view v-if="searchKeyword" class="search-filters">
            <view class="filter-item" :class="{ active: currentFilter === 'all' }" @tap="setFilter" data-filter="all">
                <text class="filter-text">全部</text>
            </view>
            <view class="filter-item" :class="{ active: currentFilter === 'recent' }" @tap="setFilter" data-filter="recent">
                <text class="filter-text">最近</text>
            </view>
            <view class="filter-item" :class="{ active: currentFilter === 'popular' }" @tap="setFilter" data-filter="popular">
                <text class="filter-text">热门</text>
            </view>
            <view class="filter-item" :class="{ active: currentFilter === 'poetry' }" @tap="setFilter" data-filter="poetry">
                <text class="filter-text">诗歌</text>
            </view>
        </view>

        <view v-if="isSearching" class="loading-state">
            <text class="loading-text">正在搜索...</text>
        </view>

        <!-- 搜索结果 -->
        <view v-if="searchKeyword && !isSearching && searchResults.length > 0" class="search-results">
            <view class="results-header">
                <text class="results-count">找到 {{ searchResults.length }} 个结果</text>
                <view class="sort-options">
                    <text class="sort-item" :class="{ active: currentSort === 'relevance' }" @tap="setSort" data-sort="relevance">相关度</text>
                    <text class="sort-item" :class="{ active: currentSort === 'time' }" @tap="setSort" data-sort="time">时间</text>
                </view>
            </view>

            <view class="post-list">
                <view class="post-item-wrapper" v-for="item in searchResults" :key="item._id">
                    <!-- 作者信息 -->

                    <view class="author-info-outside">
                        <image
                            class="author-avatar"
                            :src="searchMediaSrc(item.authorAvatar, 'avatar')" @load="mediaReady(item.authorAvatar)"
                            mode="aspectFill"
                            @error="mediaError(item.authorAvatar)"
                            @tap.stop.prevent="navigateToUserProfile"
                            :data-user-id="item._openid"
                        ></image>
                        <text class="author-name">{{ item.authorName }}</text>
                    </view>

                    <!-- 帖子内容 -->

                    <view class="post-item" @tap="onPostTap" :data-postid="item._id">
                        <view class="post-title" v-html="item.highlightedTitle || item.title"></view>

                        <!-- 图片显示 -->
                        <view
                            v-if="item.imageUrls && item.imageUrls.length > 0"
                            class="image-container-wrapper"
                            :style="item.imageStyle"
                            @tap.stop.prevent="handlePreview"
                            :data-src="item.imageUrls[0]"
                            :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                        >
                            <!-- 单张图片 -->
                            <block v-if="item.imageUrls.length === 1">
                                <image
                                    class="post-image media-lazy"
                                    :data-media="item.imageUrls[0]" :src="searchMediaSrc(item.imageUrls[0])" @load="mediaReady(item.imageUrls[0])"
                                    mode="aspectFill"
                                    :lazy-load="true"
                                    @error="mediaError(item.imageUrls[0])"
                                    @tap.stop.prevent="handlePreview"
                                    :data-src="item.imageUrls[0]"
                                    :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                                />
                            </block>

                            <!-- 多张图片 -->
                            <block v-else-if="item.imageUrls.length > 1">
                                <swiper class="image-swiper" :indicator-dots="true" :circular="true">
                                    <block v-for="(img, index1) in item.imageUrls" :key="index1">
                                        <swiper-item>
                                            <image
                                                class="post-image media-lazy"
                                                :data-media="img" :src="searchMediaSrc(img)" @load="mediaReady(img)"
                                                mode="aspectFill"
                                                :lazy-load="true"
                                                @error="mediaError(img)"
                                                @tap.stop.prevent="handlePreview"
                                                :data-src="img"
                                                :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                                            />
                                        </swiper-item>
                                    </block>
                                </swiper>
                            </block>
                        </view>

                        <view class="post-content" v-if="item.content" style="white-space: pre-wrap" v-html="item.highlightedContent || item.content"></view>

                        <!-- 标签显示 -->
                        <view v-if="item.tags && item.tags.length > 0" class="post-tags">
                            <text class="post-tag" @tap.stop.prevent="onTagClick" :data-tag="tag" v-for="(tag, index1) in (item.highlightedTags || item.tags)" :key="index1" v-html="'#' + tag"></text>
                        </view>
                    </view>

                    <!-- 互动区域 -->

                    <view class="vote-section">
                        <view class="actions-left">
                            <!-- 左侧留空，保持布局平衡 -->
                        </view>
                        <view class="actions-right">
                            <view class="action-item" @tap.stop.prevent="onCommentClick" :data-postid="item._id">
                                <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit" alt="评论" />
                                <text class="action-text">{{ item.commentCount || 0 }}</text>
                            </view>
                            <view class="action-item">
                                <text class="action-text">{{ item.votes || 0 }}</text>
                            </view>
                        </view>
                    </view>
                </view>
            </view>

            <!-- 加载更多 -->
            <view v-if="hasMore && searchResults.length > 0" class="load-more" @tap="loadMore">
                <text v-if="!isLoadingMore" class="load-more-text">{{ searchFailed ? '加载失败，点击重试' : '加载更多' }}</text>
                <text v-else class="load-more-text">加载中...</text>
            </view>
        </view>

        <!-- 空状态 -->
        <view v-if="searchKeyword && !isSearching && searchResults.length === 0" class="empty-state">
            <view class="empty-text">{{ searchFailed ? '搜索失败' : '没有找到相关帖子' }}</view>
            <view v-if="searchFailed" class="load-more-text" @tap="performSearch()">点击重试</view>
            <view v-else class="empty-subtext">试试其他关键词吧</view>
        </view>

        <!-- 搜索建议 -->
        <view v-if="searchKeyword && !isSearching && searchSuggestions.length > 0" class="search-suggestions">
            <view class="suggestions-header">
                <text class="suggestions-title">搜索建议</text>
            </view>
            <view class="suggestions-list">
                <view class="suggestion-item" @tap="selectKeyword" :data-keyword="item" v-for="(item, index) in searchSuggestions" :key="index">
                    <text class="suggestion-text">{{ item }}</text>
                </view>
            </view>
        </view>

        <!-- 搜索历史 -->
        <view v-if="!searchKeyword && !isSearching && searchHistory.length > 0" class="search-history">
            <view class="history-header">
                <text class="history-title">搜索历史</text>
                <text class="clear-history" @tap="clearHistory">清空</text>
            </view>
            <view class="history-list">
                <view class="history-item" @tap="selectKeyword" :data-keyword="item" v-for="(item, index) in searchHistory" :key="index">
                    <text class="history-text">{{ item }}</text>
                </view>
            </view>
        </view>

        <!-- 热门搜索 -->
        <view v-if="!searchKeyword && !isSearching && searchHistory.length === 0" class="hot-searches">
            <view class="hot-header">
                <text class="hot-title">热门搜索</text>
            </view>
            <view class="hot-list">
                <view class="hot-item" @tap="selectKeyword" :data-keyword="item" v-for="(item, index) in hotSearches" :key="index">
                    <text class="hot-text">{{ item }}</text>
                </view>
            </view>
        </view>

    </view>
    <app-overlay-host />
</template>

<script>
import skeleton from '@/components/skeleton/skeleton';
import { previewImage } from '../../utils/imagePreview.js';
import { normalizePostList } from '../../utils/postNormalizer.js';
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import { searchCache } from '../../utils/searchCache.js';
import SearchHighlighter from '../../utils/searchHighlighter.js';
import searchHistoryCache from '../../cache/stores/search-history.js';
import {
    getSearchSuggestions as getSearchSuggestionsApi,
    searchPosts,
    recordSearchStats as recordSearchStatsApi,
    getHotSearches as getHotSearchesApi
} from '../../api-cache/search.js';
import { applyThemeMode, getThemeMode } from '@/utils/theme.js';
const PAGE_SIZE = 20;

export default {
    components: {
        skeleton
    },
    data() {
        return {
            searchKeyword: '',
            searchResults: [],
            isSearching: false,
            searchHistory: [],
            searchSuggestions: [],
            hotSearches: ['诗歌', '原创', '生活', '感悟', '旅行', '美食', '摄影', '读书'],

            // 过滤和排序
            currentFilter: 'all',
            currentSort: 'relevance',

            // 分页
            currentPage: 1,
            hasMore: true,
            isLoadingMore: false,

            searchFailed: false,

            // 自定义导航栏：小程序端避让右上角胶囊
            headerStyle: {},

            img: ''
        };
    },
    onLoad: function (options) {
        // 其他设备的管理操作不会触发本机事件。每次重新进入搜索页都从云端取首屏。
        searchCache.clear();
        uni.$on?.('post-recommendation-changed', this.invalidateSearchResults);
        this.setupHeaderLayout();
        // 加载搜索历史
        this.loadSearchHistory();
        if (!this.searchHistory.length) this.getHotSearches();
    },
    onShow: function () {
        const mode = applyThemeMode(getThemeMode());
        this.appThemeMode = mode;
        if (this._refreshSearch) {
            this._refreshSearch = false;
            this.performSearch();
        }
    },
    onUnload() {
        uni.$off?.('post-recommendation-changed', this.invalidateSearchResults);
        this._unloaded = true;
        this.cancelSearch();
    },
    onReachBottom() {
        if (!this.searchFailed) this.loadMore();
    },
    methods: {
        // 自定义导航栏布局：小程序端为右上角胶囊预留空间
        setupHeaderLayout: function () {
            // #ifdef MP-WEIXIN
            try {
                const menuButton = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null;
                const windowInfo = uni.getSystemInfoSync ? uni.getSystemInfoSync() : {};
                if (menuButton && menuButton.left > 0 && windowInfo.windowWidth) {
                    const rightGap = windowInfo.windowWidth - menuButton.left + 8;
                    this.setData({
                        headerStyle: {
                            paddingRight: `${rightGap}px`
                        }
                    });
                }
            } catch (err) {
                console.warn('[search] setupHeaderLayout failed:', err);
            }
            // #endif
        },

        // 返回上一页
        goBack: function () {
            const pages = getCurrentPages();
            if (pages && pages.length > 1) {
                uni.navigateBack();
                return;
            }
            uni.switchTab({
                url: '/pages/index/index'
            });
        },

        invalidateSearchResults() {
            if (!this._search) return;
            // 停止旧请求写回结果和建议，返回搜索页后再按原关键词重查。
            this.cancelSearch();
            this.searchResults = [];
            this.searchSuggestions = [];
            this._refreshSearch = true;
        },

        cancelSearch() {
            clearTimeout(this._searchTimer);
            this._searchTimer = null;
            this._search = null;
        },

        onSearchInput(e) {
            const value = e.detail.value;
            if (!value.trim()) return this.clearSearch();
            if (value.trim() === this.searchKeyword.trim() && !this.searchFailed) {
                this.searchKeyword = value;
                return;
            }
            this.cancelSearch();
            this._recordedKeyword = '';
            Object.assign(this, {
                searchKeyword: value, searchResults: [], searchSuggestions: [],
                isSearching: true, isLoadingMore: false, searchFailed: false
            });
            this._searchTimer = setTimeout(() => this.performSearch(), 800);
        },

        onSearchConfirm(e) {
            if (this._search?.keyword === e.detail.value.trim() && !this.isSearching && !this.isLoadingMore) {
                searchCache.clearByKeyword(this._search.keyword);
            }
            return this.performSearch(e.detail.value);
        },

        selectKeyword(e) {
            return this.performSearch(e.currentTarget.dataset.keyword, false);
        },

        clearSearch() {
            this.cancelSearch();
            this._recordedKeyword = '';
            Object.assign(this, {
                searchKeyword: '', searchResults: [], searchSuggestions: [],
                isSearching: false, isLoadingMore: false, searchFailed: false,
                currentPage: 1, hasMore: false
            });
        },

        async getSearchSuggestions(query) {
            try {
                const result = await getSearchSuggestionsApi(query.keyword, 8, { context: this, silent: true });
                if (this._search === query) this.searchSuggestions = result.suggestions || [];
            } catch (err) {
                console.warn('获取搜索建议失败:', err);
            }
        },

        performSearch(value = this.searchKeyword, suggest = true) {
            const keyword = value.trim();
            if (!keyword) return this.clearSearch();
            clearTimeout(this._searchTimer);
            this._searchTimer = null;
            const filter = this.currentFilter;
            const sort = this.currentSort;
            const active = this._search;
            if (active && active.keyword === keyword && active.filter === filter &&
                (this.isSearching || this.isLoadingMore)) return;

            // 首屏过期重取后，不能再拼接上一批尚未过期的后续分页。
            const cached = searchCache.get(keyword, filter, sort, 1);
            const query = Object.freeze({ keyword, filter, sort, batch: cached?.batch || {} });
            this._search = query;
            Object.assign(this, {
                searchKeyword: keyword, searchResults: [], searchSuggestions: [],
                currentPage: 1, hasMore: false, isSearching: !cached, isLoadingMore: false, searchFailed: false
            });
            if (!cached) {
                if (this._recordedKeyword !== keyword) {
                    this._recordedKeyword = keyword;
                    if (this.searchHistory[0] !== keyword) this.saveSearchHistory(keyword);
                    this.recordSearchStats(keyword);
                }
                // 建议只在结果区可见。与正式搜索并行，输入过程中不提前发请求。
                if (suggest) this.getSearchSuggestions(query);
            }
            return this.loadSearchPage(query, 1, cached);
        },

        async loadSearchPage(query, page, cached) {
            const { keyword, filter, sort, batch } = query;
            try {
                let data = cached;
                if (!data || data.batch !== batch) {
                    const result = await searchPosts(keyword, { limit: PAGE_SIZE, filter, sort, page },
                        { context: this, silent: true, deferPostImages: true });
                    if (this._search !== query) return;
                    const keywords = SearchHighlighter.extractKeywords(keyword);
                    const posts = normalizePostList(result.posts || []).map(post => ({
                        ...post,
                        highlightedTitle: SearchHighlighter.highlightTitle(post.title, keywords),
                        highlightedContent: SearchHighlighter.highlightText(post.content, keywords),
                        highlightedTags: SearchHighlighter.highlightTags(post.tags, keywords)
                    }));
                    data = { posts, hasMore: posts.length >= PAGE_SIZE, batch };
                    searchCache.set(keyword, filter, sort, page, data);
                }
                // 后端按时间分页、页内按相关度排序。追加时保留已读位置，只处理新一页。
                const rows = this.currentSort === 'time' ? this.sortedResults(data.posts) : data.posts;
                const start = page === 1 ? 0 : this.searchResults.length;
                this.searchResults = page === 1 ? rows : this.searchResults.concat(rows);
                this.currentPage = page;
                this.hasMore = data.hasMore;
                // 链接缓存统一合并请求，单帖就绪即可显示。按响应式对象回填，排序后仍指向原帖。
                for (const post of this.searchResults.slice(start)) {
                    hydrateTempUrls([post], {
                        currentPost: row => this._search === query ? row : null
                    }).catch(() => {});
                }
            } catch (err) {
                if (this._search !== query) return;
                this.searchFailed = true;
                console.warn('搜索失败:', err);
            } finally {
                if (this._search === query) {
                    this.isSearching = false;
                    this.isLoadingMore = false;
                }
            }
        },

        searchMediaSrc(src, kind) {
            // 已知存储桶可直接走 CDN，其他云文件在链接就绪前显示本地占位图。
            const url = kind === 'avatar' ? this.mediaSrc(src, kind) : this.lazyMediaSrc(src);
            return url.startsWith('cloud://') ? this.mediaSrc('', kind) : url;
        },

        // 清空搜索历史
        clearHistory: function () {
            uni.showModal({
                title: '确认清空',
                content: '确定要清空搜索历史吗？',
                success: (res) => {
                    if (res.confirm) {
                        searchHistoryCache.clearSearchHistory();
                        this.searchHistory = [];
                        this.getHotSearches();
                    }
                }
            });
        },

        // 加载搜索历史
        loadSearchHistory: function () {
            try {
                const history = searchHistoryCache.getDisplayHistory();
                this.setData({
                    searchHistory: history
                });
            } catch (e) {
                console.error('加载搜索历史失败:', e);
            }
        },

        // 保存搜索历史
        saveSearchHistory: function (keyword) {
            try {
                searchHistoryCache.addSearchHistory(keyword);
                this.setData({
                    searchHistory: searchHistoryCache.getDisplayHistory()
                });
            } catch (e) {
                console.error('保存搜索历史失败:', e);
            }
        },

        // 帖子点击处理
        onPostTap: function (e) {
            const postId = e.currentTarget.dataset.postid;
            uni.navigateTo({
                url: `/pages/post-detail/post-detail?id=${postId}`
            });
        },

        // 标签点击处理
        onTagClick: function (e) {
            const tag = e.currentTarget.dataset.tag;
            uni.navigateTo({
                url: `/pages-tools/tag-filter/tag-filter?tag=${encodeURIComponent(tag)}`
            });
        },

        // 评论点击处理
        onCommentClick: function (e) {
            const postId = e.currentTarget.dataset.postid;
            uni.navigateTo({
                url: `/pages/post-detail/post-detail?id=${postId}`
            });
        },

        // 图片预览处理
        handlePreview: function (event) {
            return previewImage(event, { fallbackToast: false });
        },

        // 头像错误处理
        onAvatarError: function (e) {
            console.error('头像加载失败', e.detail);
        },

        // 图片错误处理
        onImageError: function (e) {
            console.error('图片加载失败', e.detail);
        },

        // 跳转到用户主页
        navigateToUserProfile: function (e) {
            const userId = e.currentTarget.dataset.userId;
            uni.navigateTo({
                url: `/pages-user/user-profile/user-profile?userId=${userId}`
            });
        },

        setFilter(e) {
            const filter = e.currentTarget.dataset.filter;
            if (filter === this.currentFilter && this._search && !this.searchFailed) return;
            this.currentFilter = filter;
            return this.performSearch();
        },

        setSort(e) {
            const sort = e.currentTarget.dataset.sort;
            if (sort === this.currentSort) return;
            this.currentSort = sort;
            this.searchResults = this.sortedResults(this.searchResults);
        },

        sortedResults(rows) {
            // 排序只作用于已加载的结果，不能重排缓存里的原始分页。
            const byScore = this.currentSort === 'relevance';
            return rows.slice().sort((a, b) => {
                const score = byScore ? (b.relevanceScore || 0) - (a.relevanceScore || 0) : 0;
                return score || new Date(b.createTime) - new Date(a.createTime);
            });
        },

        loadMore() {
            const query = this._search;
            if (!query || this.isSearching || this.isLoadingMore || !this.hasMore) return;
            this.isLoadingMore = true;
            this.searchFailed = false;
            const page = this.currentPage + 1;
            const cached = searchCache.get(query.keyword, query.filter, query.sort, page);
            return this.loadSearchPage(query, page, cached);
        },

        // 记录搜索统计
        recordSearchStats: function (keyword) {
            if (!keyword.trim()) {
                return;
            }

            recordSearchStatsApi(keyword, {
                context: this
            }).then(() => {
                console.log('搜索统计记录成功');
            }).catch((err) => {
                console.error('搜索统计记录失败:', err);
            });
        },

        // 获取热门搜索词
        getHotSearches: function () {
            getHotSearchesApi(10, {
                context: this, silent: true
            }).then((result) => {
                    if (this._unloaded) return;
                    const hotSearches = (result.hotSearches || []).map(item => item.keyword);
                    this.setData({
                        hotSearches: hotSearches.length > 0 ? hotSearches : this.hotSearches
                    });
            }).catch((err) => {
                console.error('获取热门搜索词失败:', err && err.message ? err.message : err, err && err.result ? err.result : '');
            });
        }
    }
};
</script>
<style>
/* pages/search/search.wxss */
.container {
    padding: 0 24rpx 24rpx;
    background-color: var(--app-page-bg, #f7f8fa);
    min-height: 100vh;
    color: var(--app-primary-text, #333);
}

/* 进入搜索页动效：参考个人主页搜索的延展淡入 */
.search-header {
    animation: searchHeaderIn 340ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.search-input-container {
    animation: searchPillIn 380ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.back-btn {
    animation: searchBackIn 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.search-filters,
.search-history,
.hot-searches,
.search-suggestions,
.search-results,
.empty-state {
    animation: searchPanelIn 360ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both;
}

@keyframes searchHeaderIn {
    from {
        opacity: 0;
        transform: translateY(-18rpx);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@keyframes searchPillIn {
    from {
        opacity: 0;
        transform: scale(0.94);
    }
    to {
        opacity: 1;
        transform: scale(1);
    }
}

@keyframes searchBackIn {
    from {
        opacity: 0;
        transform: translateX(-12rpx);
    }
    to {
        opacity: 1;
        transform: translateX(0);
    }
}

@keyframes searchPanelIn {
    from {
        opacity: 0;
        transform: translateY(16rpx);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@media (prefers-reduced-motion: reduce) {
    .search-header,
    .search-input-container,
    .back-btn,
    .search-filters,
    .search-history,
    .hot-searches,
    .search-suggestions,
    .search-results,
    .empty-state {
        animation: none;
    }
}

/* 搜索头部 */
.search-header {
    display: flex;
    align-items: center;
    padding: calc(var(--app-safe-area-top, 0px) + 48rpx) 0 20rpx;
}

.back-btn {
    flex-shrink: 0;
    width: 64rpx;
    height: 64rpx;
    margin-right: 10rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: opacity 0.2s ease;
}

.back-btn:active {
    opacity: 0.55;
}

.back-icon {
    width: 26rpx;
    height: 44rpx;
    display: block;
    filter: var(--app-icon-filter, none);
}

.search-input-container {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 76rpx;
    padding: 0 10rpx 0 26rpx;
    background-color: var(--app-surface-bg, #fff);
    border-radius: 999rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, 1rpx solid rgba(0, 0, 0, 0.05));
}

.search-icon {
    position: relative;
    width: 32rpx;
    height: 32rpx;
    flex-shrink: 0;
    margin-right: 16rpx;
    color: var(--app-muted-text, #999);
}

.search-icon-ring {
    position: absolute;
    top: 2rpx;
    left: 2rpx;
    width: 22rpx;
    height: 22rpx;
    box-sizing: border-box;
    border: 3rpx solid currentColor;
    border-radius: 50%;
}

.search-icon-handle {
    position: absolute;
    top: 20rpx;
    left: 20rpx;
    width: 13rpx;
    height: 3rpx;
    border-radius: 3rpx;
    background: currentColor;
    transform: rotate(45deg);
    transform-origin: left center;
}

.search-input {
    flex: 1;
    min-width: 0;
    height: 100%;
    font-size: 28rpx;
    color: var(--app-primary-text, #333);
}

.clear-btn {
    flex-shrink: 0;
    font-size: 36rpx;
    line-height: 1;
    color: var(--app-muted-text, #999);
    margin-left: 10rpx;
    margin-right: 14rpx;
    padding: 8rpx;
}

/* 搜索过滤 */
.search-filters {
    display: flex;
    gap: 15rpx;
    margin-bottom: 20rpx;
    padding: 0 10rpx;
}

.filter-item {
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    border-radius: 32rpx;
    padding: 12rpx 24rpx;
    transition: all 0.2s ease;
    background: var(--app-control-soft-bg, #f5f6f7);
    color: var(--app-link-color, #333333);
}

.filter-item.active {
    background-color: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    font-weight: 600;
}

.filter-text {
    font-size: 26rpx;
    color: var(--app-secondary-text, #333);
}

.filter-item.active .filter-text {
    color: var(--app-control-accent-text, #fff);
}

/* 搜索结果 */
.search-results {
    margin-bottom: 20rpx;
}

.results-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20rpx;
}

.results-count {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
}

.sort-options {
    display: flex;
    gap: 20rpx;
}

.sort-item {
    font-size: 24rpx;
    color: var(--app-link-color, #333333);
    padding: 12rpx 24rpx;
    border-radius: 32rpx;
    transition: all 0.2s ease;
    background: var(--app-control-soft-bg, #f5f6f7);
}

.sort-item.active {
    background-color: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    font-weight: 600;
}

/* 文章列表样式 */
.post-list {
    margin-bottom: 20rpx;
}

.post-item-wrapper {
    background-color: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));
    border-radius: 16rpx;
    margin-bottom: 20rpx;
    box-shadow: var(--app-post-wrapper-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-post-wrapper-border, none);
    overflow: hidden;
}

/* 作者信息 */
.author-info-outside {
    display: flex;
    align-items: center;
    padding: 20rpx 20rpx 0 20rpx;
    margin-bottom: 15rpx;
}

.author-avatar {
    width: 60rpx;
    height: 60rpx;
    border-radius: 50%;
    margin-right: 15rpx;
}

.author-name {
    font-size: 28rpx;
    color: var(--app-post-author-color, #333);
    font-weight: 500;
}

/* 帖子内容 */
.post-item {
    padding: 0 20rpx 20rpx 20rpx;
}

.post-title {
    font-size: 32rpx;
    font-weight: bold;
    color: var(--app-post-title-color, #333);
    margin-bottom: 15rpx;
    line-height: 1.4;
}

.post-content {
    font-size: 28rpx;
    color: var(--app-post-content-color, #666);
    line-height: 1.6;
    margin-bottom: 15rpx;
}

/* 图片容器 */
.image-container-wrapper {
    position: relative;
    width: 100%;
    margin-bottom: 15rpx;
    background-color: var(--app-subtle-surface-bg, #f0f0f0);
    overflow: hidden;
    border-radius: 12rpx;
}

.image-container-wrapper .post-image,
.image-container-wrapper .image-swiper {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.post-image {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
}

.image-swiper {
    width: 100%;
    height: 100%;
}

/* 标签样式 */
.post-tags {
    margin: 20rpx 0 10rpx 0;
    line-height: 1.5;
}

.post-tag {
    color: var(--app-tag-text-color, #555555);
    font-size: 26rpx;
    margin-right: 10rpx;
    transition: all 0.2s ease;
    cursor: pointer;
}

.post-tag:active {
    color: var(--app-tag-active-color, #333333);
    opacity: 0.8;
}

/* 互动区域 */
.vote-section {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 15rpx 20rpx 20rpx 20rpx;
    border-top: var(--app-surface-border-line, 1rpx solid #f0f0f0);
}

.actions-left {
    flex: 1;
}

.actions-right {
    display: flex;
    gap: 30rpx;
}

.action-item {
    display: flex;
    align-items: center;
    gap: 8rpx;
}

.comment-icon {
    width: 28rpx;
    height: 28rpx;
    flex-shrink: 0;
    filter: var(--app-post-action-icon-filter, none);
}

.action-text {
    font-size: 24rpx;
    color: var(--app-post-action-color, #999);
}

/* 空状态 */
.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 400rpx;
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    margin: 30rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, none);
}

.empty-text {
    font-size: 32rpx;
    color: var(--app-primary-text, #333);
    margin-bottom: 10rpx;
}

.empty-subtext {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

/* 搜索建议 */
.search-suggestions {
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    padding: 30rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, none);
    margin-bottom: 20rpx;
}

.suggestions-header {
    margin-bottom: 20rpx;
}

.suggestions-title {
    font-size: 28rpx;
    color: var(--app-primary-text, #333);
    font-weight: 500;
}

.suggestions-list {
    display: flex;
    flex-wrap: wrap;
    gap: 15rpx;
}

.suggestion-item {
    background-color: var(--app-control-soft-bg, #f5f6f7);
    border-radius: 20rpx;
    padding: 12rpx 20rpx;
    transition: all 0.2s ease;
}

.suggestion-item:active {
    background-color: var(--app-control-active-bg, #e8e8e8);
    transform: scale(0.95);
}

.suggestion-text {
    font-size: 26rpx;
    color: var(--app-link-color, #333333);
}

/* 搜索历史 */
.search-history {
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    padding: 30rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, none);
    margin-bottom: 20rpx;
}

.history-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20rpx;
}

.history-title {
    font-size: 28rpx;
    color: var(--app-primary-text, #333);
    font-weight: 500;
}

.clear-history {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
}

.history-list {
    display: flex;
    flex-wrap: wrap;
    gap: 15rpx;
}

.history-item {
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    border-radius: 20rpx;
    padding: 12rpx 20rpx;
    transition: all 0.2s ease;
}

.history-item:active {
    background-color: var(--app-subtle-surface-bg, #e8e8e8);
    transform: scale(0.95);
}

.history-text {
    font-size: 26rpx;
    color: var(--app-secondary-text, #333);
}

/* 热门搜索 */
.hot-searches {
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    padding: 30rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, none);
}

.hot-header {
    margin-bottom: 20rpx;
}

.hot-title {
    font-size: 28rpx;
    color: var(--app-primary-text, #333);
    font-weight: 500;
}

.hot-list {
    display: flex;
    flex-wrap: wrap;
    gap: 15rpx;
}

.hot-item {
    background-color: var(--app-control-soft-bg, #f5f6f7);
    border-radius: 20rpx;
    padding: 12rpx 20rpx;
    transition: all 0.2s ease;
}

.hot-item:active {
    background-color: var(--app-control-active-bg, #e8e8e8);
    transform: scale(0.95);
}

.hot-text {
    font-size: 26rpx;
    color: var(--app-link-color, #333333);
}

/* 搜索高亮（样式定义在 App.vue 全局，v-html 内容不受页面 scoped 样式影响） */

/* 加载更多 */
.load-more {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 30rpx;
    margin: 20rpx 0;
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    box-shadow: var(--app-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--app-surface-border-line, none);
    transition: all 0.2s ease;
}

.load-more:active {
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    transform: scale(0.98);
}

.load-more-text {
    font-size: 28rpx;
    color: var(--app-link-color, #333333);
}

/* 加载状态 */
.loading-state {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: 40rpx;
}

.loading-text {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

.search-input-placeholder {
    color: var(--app-input-placeholder, #999);
}

.container--dark {
    background-color: #0f1115;
    color: #f4f1ea;
}

.container--dark .search-input-container,
.container--dark .empty-state,
.container--dark .search-suggestions,
.container--dark .search-history,
.container--dark .hot-searches,
.container--dark .load-more {
    background-color: #171a20;
    border: 1rpx solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, 0.28);
}

.container--dark .search-input,
.container--dark .empty-text,
.container--dark .suggestions-title,
.container--dark .history-title,
.container--dark .hot-title {
    color: #f4f1ea;
}

.container--dark .search-icon,
.container--dark .clear-btn,
.container--dark .results-count,
.container--dark .sort-item,
.container--dark .empty-subtext,
.container--dark .clear-history,
.container--dark .loading-text {
    color: #8e96a3;
}

.container--dark .post-tag {
    color: var(--app-tag-text-color, #555555);
}

.container--dark .filter-item,
.container--dark .suggestion-item,
.container--dark .history-item,
.container--dark .hot-item,
.container--dark .image-container-wrapper,
.container--dark .load-more:active {
    background-color: rgba(255, 255, 255, 0.08);
}

.container--dark .filter-item.active,
.container--dark .sort-item.active {
    background-color: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
}

.container--dark .filter-text,
.container--dark .history-text {
    color: #c9ced8;
}

.container--dark .filter-item.active .filter-text {
    color: var(--app-control-accent-text, #ffffff);
}

.container--dark .post-item-wrapper {
    background-color: #0f1115;
    border-bottom: 1rpx solid rgba(255, 255, 255, 0.10);
    box-shadow: 0 8rpx 24rpx rgba(0, 0, 0, 0.26);
}

.container--dark .author-name,
.container--dark .post-title {
    color: #f4f1ea;
}

.container--dark .post-content {
    color: #d9dde6;
}

.container--dark .vote-section {
    border-top: 1rpx solid rgba(255, 255, 255, 0.12);
}

.container--dark .action-text {
    color: #ffffff;
}

.filter-item:active, .sort-item:active { opacity: 0.65; }
</style>
