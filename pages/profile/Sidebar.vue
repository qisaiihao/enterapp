<template>
    <view v-if="inline" v-show="isVisible" class="sidebar-inline-panel" :class="{ 'sidebar-inline-panel--open': isVisible }" @tap.stop>
        <view class="sidebar-inline-grid">
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="handleToggleTheme">
                <text class="sidebar-inline-btn-text">{{ isDarkTheme ? '日间模式' : '黑夜模式' }}</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToMyLikes">
                <text class="sidebar-inline-btn-text">我的点赞</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToPortfolio">
                <text class="sidebar-inline-btn-text">作品集</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToDraftBox">
                <text class="sidebar-inline-btn-text">草稿箱</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToSettings">
                <text class="sidebar-inline-btn-text">设置</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToFeedback">
                <text class="sidebar-inline-btn-text">意见反馈</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToContact">
                <text class="sidebar-inline-btn-text">联系我们</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToCollage">
                <text class="sidebar-inline-btn-text">拼贴诗</text>
            </view>
            <view class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToBlockedUsers">
                <text class="sidebar-inline-btn-text">黑名单</text>
            </view>
            <view v-if="isAdmin" class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToAdmin">
                <text class="sidebar-inline-btn-text">管理</text>
            </view>
            <view v-if="isAdmin" class="sidebar-inline-btn" hover-class="sidebar-inline-btn--active" @tap="navigateToTest">
                <text class="sidebar-inline-btn-text">测试</text>
            </view>
            <view class="sidebar-inline-btn sidebar-inline-btn--danger logout-item" hover-class="sidebar-inline-btn--danger-active" @tap="showLogoutConfirm">
                <text class="sidebar-inline-btn-text">退出登录</text>
            </view>
        </view>
    </view>
    <AppMotion v-else ref="motion" :visible="isVisible" placement="drawer" mask-class="app-sidebar-mask" close-on-mask @dismiss="$emit('close')">
        <view class="sidebar app-motion-panel" @tap.stop @touchmove.stop>
            <view class="sidebar-header">
                <image class="sidebar-avatar" :src="mediaSrc(avatarSrc, 'avatar')" @load="mediaReady(avatarSrc)" mode="aspectFill" @error="mediaError(avatarSrc)"></image>
                <text class="sidebar-nickname">{{ userInfo.nickName || '微信用户' }}</text>
            </view>
            <view class="sidebar-menu">
                <view class="sidebar-item" @tap="handleToggleTheme">
                    <text>{{ isDarkTheme ? '日间模式' : '黑夜模式' }}</text>
                </view>
                <view class="sidebar-item" @tap="navigateToMyLikes">
                    <text>我的点赞</text>
                </view>
                <view class="sidebar-item" @tap="navigateToPortfolio">
                    <text>作品集</text>
                </view>
                <view class="sidebar-item guide-menu-item" @tap="navigateToDraftBox">
                    <text>草稿箱</text>
                </view>
                <view class="sidebar-item" @tap="navigateToSettings">
                    <text>设置</text>
                </view>
                <view class="sidebar-item" @tap="navigateToFeedback">
                    <text>意见反馈</text>
                </view>
                <view class="sidebar-item" @tap="navigateToContact">
                    <text>联系我们</text>
                </view>
                <view class="sidebar-item guide-menu-item" @tap="navigateToCollage">
                    <text>拼贴诗</text>
                </view>
                <view class="sidebar-item" @tap="navigateToBlockedUsers">
                    <text>黑名单</text>
                </view>
                <!-- 管理入口：仅对管理员poemId显示 -->
                <view v-if="isAdmin" class="sidebar-item" @tap="navigateToAdmin">
                    <text>管理</text>
                </view>
                <!-- 测试工具：仅对管理员显示 -->
                <view v-if="isAdmin" class="sidebar-item" @tap="navigateToTest">
                    <text>测试</text>
                </view>
                <view class="sidebar-item logout-item" @tap="showLogoutConfirm">
                    <text>退出登录</text>
                </view>
            </view>
        </view>
    </AppMotion>
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';
import { resolveUserObjectAvatar } from '@/utils/defaultAvatar.js';
import { isAdminUser } from '@/utils/admin.js';

export default {
    name: 'Sidebar',
    components: { AppMotion },
    emits: ['close', 'toggle-theme', 'avatar-error', 'logout-confirm'],
    props: {
        isVisible: {
            type: Boolean,
            default: false
        },
        userInfo: {
            type: Object,
            default: () => ({
                avatarUrl: '',
                nickName: '',
                poemId: ''
            })
        },
        isDarkTheme: {
            type: Boolean,
            default: false
        },
        inline: {
            type: Boolean,
            default: false
        }
    },
    computed: {
        avatarSrc() {
            return resolveUserObjectAvatar(this.userInfo);
        },
        // 判断是否为管理员
        isAdmin() {
            return isAdminUser(this.userInfo);
        }
    },
    methods: {
        closeThen(callback) {
            if (this.inline) {
                if (callback) callback();
                return;
            }
            this.$refs.motion.dismiss(() => {
                this.$emit('close');
                if (callback) callback();
            });
        },
        // 切换主题
        handleToggleTheme() {
            this.$emit('toggle-theme');
        },

        // 头像加载错误处理
        onAvatarError(e) {
            this.$emit('avatar-error', e);
        },

        // 跳转到我的点赞页面
        navigateToMyLikes() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-user/my-likes/my-likes'
            }));
        },

        // 跳转到作品集页面
        navigateToPortfolio() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-content/portfolio/portfolio'
            }));
        },


        // 跳转到草稿箱页面
        navigateToDraftBox() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-content/draft-box/draft-box'
            }));
        },

        // 跳转到意见反馈页面
        navigateToFeedback() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-tools/feedback/feedback'
            }));
        },

        // 跳转到设置页面
        navigateToSettings() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages/settings/settings'
            }));
        },

        // 跳转到拼贴诗页面
        navigateToContact() {
            this.closeThen(() => uni.navigateTo({ url: '/pages-tools/contact/contact' }));
        },

        navigateToCollage() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-collage/collage-main/collage-main'
            }));
        },

        // 跳转到黑名单页面
        navigateToBlockedUsers() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-user/blocked-users/blocked-users'
            }));
        },

        // 跳转到管理页面
        navigateToAdmin() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-admin/admin-menu/admin-menu'
            }));
        },

        // 跳转到测试页面
        navigateToTest() {
            this.closeThen(() => uni.navigateTo({
                url: '/pages-debug/test-menu/test-menu'
            }));
        },

        // 显示退出登录确认对话框
        showLogoutConfirm() {
            this.closeThen(() => this.$emit('logout-confirm'));
        }
    }
};
</script>

<style scoped>
/* 侧边栏 */
.sidebar {
    position: fixed;
    top: 0;
    left: 0;
    width: 70%;
    max-width: 340px;
    height: 100%;
    background-color: var(--app-surface-bg, #ffffff);
    box-shadow: var(--profile-sidebar-shadow, 8rpx 0 28rpx rgba(0, 0, 0, 0.16));
    border-right: 1rpx solid var(--app-border-color, rgba(0, 0, 0, 0.06));
    z-index: 1012;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    box-sizing: border-box;
    padding-bottom: 24rpx;
    padding-bottom: calc(24rpx + constant(safe-area-inset-bottom));
    padding-bottom: calc(24rpx + env(safe-area-inset-bottom, var(--safe-area-inset-bottom, 0px)));
}

/* 宽屏内联展开按钮面板（取代抽屉侧边栏） */
.sidebar-inline-panel {
    margin-top: 0;
    animation: sidebarInlineReveal 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes sidebarInlineReveal {
    from {
        opacity: 0;
        transform: translateY(-8px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

.sidebar-inline-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    width: 100%;
    box-sizing: border-box;
}

.sidebar-inline-btn {
    min-height: 44px;
    padding: 10px 12px;
    border-radius: 12px;
    background-color: var(--app-elevated-bg, var(--app-surface-bg, #ffffff));
    border: 1px solid var(--app-border-color, rgba(0, 0, 0, 0.09));
    box-shadow: var(--app-surface-shadow, 0 2px 8px rgba(0, 0, 0, 0.04));
    display: flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    cursor: pointer;
    transition: transform 120ms ease, background-color 140ms ease, border-color 140ms ease;
}

.sidebar-inline-btn--active,
.sidebar-inline-btn:active {
    transform: scale(0.97);
    background-color: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.04));
}

.sidebar-inline-btn-text {
    font-size: 14px;
    font-weight: 500;
    color: var(--app-primary-text, #222222);
    line-height: 1.25;
    text-align: center;
    white-space: nowrap;
}

.sidebar-inline-btn--danger,
.sidebar-inline-btn--danger.logout-item {
    margin-top: 0;
    border: 1px solid rgba(255, 107, 107, 0.28);
}

.sidebar-inline-btn--danger .sidebar-inline-btn-text {
    color: var(--profile-sidebar-danger-color, #e05252);
}

.sidebar-inline-btn--danger-active,
.sidebar-inline-btn--danger:active {
    background-color: var(--profile-sidebar-danger-active-bg, rgba(255, 107, 107, 0.10));
}

@media (prefers-reduced-motion: reduce) {
    .sidebar-inline-panel {
        animation: none;
    }
}

/* 侧边栏头部 */
.sidebar-header {
    flex-shrink: 0;
    padding: 40rpx 30rpx;
    border-bottom: 1rpx solid var(--app-border-color, #eee);
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-top: 80rpx;
}

.sidebar-avatar {
    width: 120rpx;
    height: 120rpx;
    border-radius: 50%;
    margin-bottom: 20rpx;
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
}

.sidebar-nickname {
    font-size: 32rpx;
    font-weight: bold;
    color: var(--app-primary-text, #111111);
}

/* 侧边栏菜单 */
.sidebar-menu {
    margin-top: 40rpx;
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
}

.sidebar-item {
    padding: 30rpx;
    border-bottom: 1rpx solid var(--app-border-color, #f0f0f0);
    font-size: 32rpx;
    color: var(--app-primary-text, #333);
    position: relative;
    display: flex;
    justify-content: space-between;
    align-items: center;
}

.sidebar-item:active {
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
}

/* 退出登录项特殊样式 */
.logout-item {
    border-top: 2rpx solid var(--app-border-color, #f0f0f0);
    margin-top: 20rpx;
    color: var(--profile-sidebar-danger-color, #ff6b6b) !important;
    font-weight: 500;
}

.logout-item:active {
    background-color: var(--profile-sidebar-danger-active-bg, rgba(255, 107, 107, 0.10)) !important;
}
</style>
