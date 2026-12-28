<template>
    <!-- pages/draft-box/draft-box.wxml -->
    <view class="container draft-box-page" :class="{ 'draft-box-page--wide': isWideLayout }" :data-app-theme="appThemeMode" :style="appThemeVars">
        <!-- 顶部导航栏 -->
        <view class="header">
            <view class="header-left" @tap="goBack">
                <image class="back-icon-image" src="/static/images/left_exit.png" mode="aspectFit"></image>
            </view>
            <text class="header-title">草稿箱</text>
        </view>
        
        <!-- 草稿列表 -->
        <view v-if="visibleDrafts.length > 0" class="draft-list" :class="{ 'draft-list--single': visibleDrafts.length === 1 }" @tap="closeAllDeleteActions">
            <view class="draft-item-wrapper" v-for="item in visibleDrafts" :key="item._id">
                <view class="draft-item" 
                      @tap.stop="editDraft" 
                      @touchstart="onTouchStart" 
                      @touchmove="onTouchMove" 
                      @touchend="onTouchEnd"
                      :data-draft="drafts[item.sourceIndex]"
                      :data-index="item.sourceIndex"
                      :style="{ transform: `translateX(${item.translateX || 0}px)` }">
                    <view class="draft-content">
                        <view class="draft-title">{{ item.title || '无标题草稿' }}</view>
                        <view class="draft-preview">{{ item.content || '正文内容' }}</view>
                        <view class="draft-meta">
                            <view class="draft-tag">{{ getDraftTag(item) }}</view>
                            <text class="draft-time">编辑于{{ formatEditTime(item.saveTime) }}</text>
                        </view>
                    </view>
                </view>
                <view class="delete-action" 
                      @tap.stop="deleteDraft" 
                      :data-draft-id="item._id"
                      :style="{ opacity: item.showDelete ? 1 : 0 }">
                    <text class="delete-text">删除</text>
                </view>
            </view>
        </view>

        <!-- 空状态 -->
        <view v-else-if="!isLoading" class="empty-container">
            <view class="empty-text">草稿箱是空的</view>
            <view class="empty-subtext">去发布一些内容吧</view>
            <button class="create-btn" @tap="goToPublish">开始创作</button>
        </view>
    </view>
    <app-overlay-host />
</template>

<script>
// pages/draft-box/draft-box.js
import { formatRelativeTime, formatDate } from '../../utils/time.js';
import { getMyDrafts, deleteDraft as deleteDraftApi } from '../../api-cache/draft.js';
import { getActiveAccountId, waitForLoginReady } from '@/utils/app-state.js';
import { requireLogin } from '@/utils/authHelper.js';

export default {
    data() {
        return {
            drafts: [],
            removingDraftIds: [],
            isLoading: true,
            touchStartX: 0,
            touchStartY: 0,
            currentSwipeIndex: -1
        };
    },
    computed: {
        pageAccountId() { return getActiveAccountId(); },
        visibleDrafts() {
            return this.drafts.map((draft, sourceIndex) => ({ ...draft, sourceIndex }))
                .filter(item => !this.removingDraftIds.includes(item._id));
        }
    },
    watch: {
        pageAccountId(id) {
            if (this._draftShowing && id !== this._draftViewer) this.loadForCurrentAccount();
        }
    },
    onShow() {
        return this.loadForCurrentAccount();
    },
    onHide() {
        this._draftShowing = null;
    },
    onUnload() {
        this._draftShowing = null;
        this._draftViewer = undefined;
    },
    methods: {
        async loadForCurrentAccount() {
            // 首次展示和从编辑页返回都只在此读取一次。
            const showing = this._draftShowing = {};
            if (!getActiveAccountId()) {
                await waitForLoginReady();
                if (this._draftShowing !== showing) return;
            }
            const user = getActiveAccountId();
            if (this._draftViewer !== user) {
                this._draftViewer = user;
                this.drafts = [];
                this.removingDraftIds = [];
                this._removedDraftIds = new Set();
            }
            if (!user) {
                this.isLoading = false;
                requireLogin({ isCurrent: () => this._draftShowing === showing });
                return;
            }
            return this.loadDrafts();
        },
        async loadDrafts() {
            const viewer = this._draftViewer;
            const request = this._draftRequest = (this._draftRequest || 0) + 1;
            const current = () => request === this._draftRequest && this._draftViewer === viewer && getActiveAccountId() === viewer;
            this.isLoading = true;
            try {
                const res = await getMyDrafts({ page: 0, pageSize: 20, context: this, silent: true });
                if (!current()) return;
                const result = res?.result || res;
                if (result?.success === false) throw new Error(result.message || '加载草稿失败');
                const rows = Array.isArray(result) ? result : result?.drafts || result?.data;
                if (!Array.isArray(rows)) throw new Error('加载草稿失败');
                this.drafts = rows.filter(item => !this._removedDraftIds.has(item._id)).map(draft => ({
                    ...draft,
                    formattedSaveTime: formatRelativeTime(draft.saveTime) || formatDate(draft.saveTime, 'yyyy-MM-dd HH:mm')
                }));
            } catch (error) {
                if (current()) uni.showToast({ title: error.message || '加载草稿失败', icon: 'none' });
            } finally {
                if (current()) this.isLoading = false;
            }
        },

        // 编辑草稿
        editDraft: function (e) {
            const draft = e.currentTarget.dataset.draft;
            if (!draft) {
                return;
            }

            // 将草稿数据存储到本地，供发布页使用
            try {
                uni.setStorageSync('editing_draft', draft);
                uni.navigateTo({
                    url: '/pages-publish/add/add?mode=edit'
                });
            } catch (error) {
                console.log('CatchClause', error);
                console.log('CatchClause', error);
                console.error('存储草稿数据失败:', error);
                uni.showToast({
                    title: '打开草稿失败',
                    icon: 'none'
                });
            }
        },

        // 删除草稿
        deleteDraft(e) {
            const draftId = e.currentTarget.dataset.draftId;
            const viewer = this._draftViewer;
            const current = () => viewer && this._draftViewer === viewer && viewer === getActiveAccountId();
            if (!draftId || !current() || this.removingDraftIds.includes(draftId)) return;
            uni.showModal({
                title: '删除草稿',
                content: '确定要删除这个草稿吗？',
                confirmColor: '#ff4d4f',
                success: async res => {
                    if (!res.confirm || !current() || this.removingDraftIds.includes(draftId) ||
                        !this.drafts.some(item => item._id === draftId)) return;
                    this.closeAllDeleteActions();
                    this.removingDraftIds.push(draftId);
                    try {
                        const response = await deleteDraftApi(draftId, { context: this, silent: true });
                        if (!current()) return;
                        const result = response?.result || response;
                        if (!result?.success) throw new Error(result?.message || '删除失败');
                        this._removedDraftIds.add(draftId);
                        this.drafts = this.drafts.filter(item => item._id !== draftId);
                    } catch (error) {
                        if (current()) uni.showToast({ title: error.message || '删除失败', icon: 'none' });
                    } finally {
                        if (current()) this.removingDraftIds = this.removingDraftIds.filter(id => id !== draftId);
                    }
                }
            });
        },

        // 去发布页面
        goToPublish: function () {
            uni.navigateTo({
                url: '/pages-publish/add/add'
            });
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
        },

        // 兼容旧调用签名
        formatTime: function (timestamp) {
            return formatRelativeTime(timestamp) || formatDate(timestamp, 'yyyy-MM-dd HH:mm');
        },

        // 获取草稿标签
        getDraftTag: function(draft) {
            if (draft.publishMode === 'poem') {
                return draft.isOriginal ? '原创诗歌' : '诗歌分享';
            }
            return '帖子';
        },

        // 格式化编辑时间
        formatEditTime: function(timestamp) {
            const date = new Date(timestamp);
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        },

        // 触摸开始
        updateDraftAt: function(index, patch) {
            if (index < 0 || index >= this.drafts.length) {
                return;
            }
            const nextDrafts = this.drafts.slice();
            nextDrafts[index] = {
                ...nextDrafts[index],
                ...patch
            };
            this.drafts = nextDrafts;
        },

        onTouchStart: function(e) {
            this.touchStartX = e.touches[0].clientX;
            this.touchStartY = e.touches[0].clientY;
        },

        // 触摸移动
        onTouchMove: function(e) {
            const currentX = e.touches[0].clientX;
            const currentY = e.touches[0].clientY;
            const deltaX = currentX - this.touchStartX;
            const deltaY = currentY - this.touchStartY;
            
            // 如果是垂直滑动，不处理
            if (Math.abs(deltaY) > Math.abs(deltaX)) {
                return;
            }
            
            const index = parseInt(e.currentTarget.dataset.index);
            const draft = this.drafts[index];
            if (!draft) {
                return;
            }
            
            if (deltaX < 0) { // 左滑
                const translateX = Math.max(deltaX, -160); // 限制最大滑动距离
                this.updateDraftAt(index, {
                    ...draft,
                    translateX: translateX,
                    showDelete: translateX < -80
                });
            } else { // 右滑
                const translateX = Math.min(deltaX, 0);
                this.updateDraftAt(index, {
                    ...draft,
                    translateX: translateX,
                    showDelete: false
                });
            }
        },

        // 触摸结束
        onTouchEnd: function(e) {
            const index = parseInt(e.currentTarget.dataset.index);
            const draft = this.drafts[index];
            if (!draft) {
                return;
            }
            
            if (draft.translateX < -80) {
                // 显示删除按钮
                this.updateDraftAt(index, {
                    ...draft,
                    translateX: -160,
                    showDelete: true
                });
                this.currentSwipeIndex = index;
            } else {
                // 隐藏删除按钮
                this.updateDraftAt(index, {
                    ...draft,
                    translateX: 0,
                    showDelete: false
                });
                this.currentSwipeIndex = -1;
            }
        },

        // 关闭所有删除按钮
        closeAllDeleteActions: function() {
            if (this.drafts.some(draft => draft.showDelete)) {
                this.drafts = this.drafts.map((draft) => {
                    if (!draft.showDelete) {
                        return draft;
                    }
                    return {
                        ...draft,
                        translateX: 0,
                        showDelete: false
                    };
                });
            }
            this.currentSwipeIndex = -1;
        }
    }
};
</script>
<style>
/* pages/draft-box/draft-box.wxss */
.container {
    background-color: var(--app-page-bg, #fff);
    color: var(--app-primary-text, #111111);
    min-height: 100vh;
}

.header {
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    padding: calc(var(--app-safe-area-top, 0px) + 20rpx) 30rpx 20rpx;
    background: var(--app-fixed-bar-bg, #fff);
    border-bottom: 1rpx solid var(--app-border-color, #e9ecef);
}

.header-left {
    position: absolute;
    left: 30rpx;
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

.draft-list {
    display: flex;
    flex-direction: column;
}

.draft-item-wrapper {
    position: relative;
    border-bottom: 1rpx solid var(--app-border-color, #f0f0f0);
}

.draft-item {
    background: var(--app-page-bg, #fff);
    padding: 30rpx;
    transition: transform 0.3s ease;
    position: relative;
    z-index: 2;
}

.draft-content {
    width: 100%;
}

.draft-title {
    font-size: 32rpx;
    font-weight: 600;
    color: var(--app-primary-text, #333);
    margin-bottom: 15rpx;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.draft-preview {
    font-size: 28rpx;
    color: var(--app-secondary-text, #666);
    line-height: 1.6;
    margin-bottom: 20rpx;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
}

.draft-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.draft-tag {
    background: var(--app-subtle-surface-bg, #f5f5f5);
    color: var(--app-secondary-text, #666);
    padding: 6rpx 16rpx;
    border-radius: 20rpx;
    font-size: 24rpx;
    font-weight: 400;
}

.draft-time {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
}

.delete-action {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 160rpx;
    background: #CC9090;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1;
    transition: opacity 0.3s ease;
}

.delete-text {
    color: #fff;
    font-size: 32rpx;
    font-weight: 500;
}

/* 空状态样式 */
.empty-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 200rpx 40rpx;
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
    margin-bottom: 40rpx;
}

.create-btn {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border: none;
    border-radius: 44rpx;
    padding: 20rpx 40rpx;
    font-size: 28rpx;
    transition: all 0.2s ease;
    font-weight: 500;
    box-shadow: none;
    min-height: 88rpx;
    box-sizing: border-box;
}

.create-btn:active {
    background: #06ad56;
    transform: scale(0.95);
}
.create-btn:active { opacity: 0.65; }

@media screen and (min-width: 600px) {
    .draft-list {
        max-width: 960px;
        margin: 0 auto;
        padding: 24px 24px calc(32px + var(--app-safe-area-bottom, 0px));
        box-sizing: border-box;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px;
    }

    .draft-list.draft-list--single {
        max-width: 680px;
        grid-template-columns: minmax(0, 1fr);
    }

    .draft-item-wrapper {
        border: 1px solid var(--app-border-color, rgba(0, 0, 0, 0.08));
        border-radius: 16px;
        overflow: hidden;
        background: var(--app-elevated-bg, var(--app-surface-bg, #ffffff));
        box-shadow: var(--app-surface-shadow, 0 4px 14px rgba(0, 0, 0, 0.04));
    }

    .draft-item {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        align-items: stretch;
        background: var(--app-elevated-bg, var(--app-surface-bg, #ffffff));
    }

    .draft-content {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
    }
}

@media screen and (max-height: 500px) {
    .empty-container {
        padding: 64rpx 40rpx;
    }
}
</style>
