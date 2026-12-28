<template>
    <view class="avatar-bar-container">
        <view v-if="mode === 'index'" class="avatar-item back-item" @tap="onBackClick">
            <view class="avatar-wrapper back-wrapper">
                <image class="back-icon" src="/static/images/newicons/back.png" mode="aspectFit" />
            </view>
            <text class="avatar-name">全部</text>
        </view>
        <scroll-view class="avatar-scroll" scroll-x :show-scrollbar="false">
            <view class="avatar-list">
                <view
                    v-if="selfUser"
                    class="avatar-item self-item"
                    :class="{ selected: selectedUserId === selfUser._openid }"
                    @tap="selectUser(selfUser._openid)"
                >
                    <view class="avatar-wrapper">
                        <image
                            class="avatar-image"
                            :src="mediaSrc(resolveAvatar(selfUser), 'avatar')"
                            mode="aspectFill"
                            @load="mediaReady(resolveAvatar(selfUser))"
                            @error="mediaError(resolveAvatar(selfUser))"
                        />
                    </view>
                    <text class="avatar-name" :class="{ 'name-selected': selectedUserId === selfUser._openid }">我</text>
                </view>
                <view v-if="mode === 'poem-square'" class="avatar-item poem-back-item" @tap="onBackClick">
                    <view class="avatar-wrapper back-wrapper">
                        <image class="back-icon" src="/static/images/newicons/back.png" mode="aspectFit" />
                    </view>
                    <text class="avatar-name">{{ selectedUserId ? '全部关注' : '所有诗歌' }}</text>
                </view>

                <!-- 用户头像列表 -->
                <view 
                    v-for="user in visibleUsers"
                    :key="user._openid"
                    class="avatar-item"
                    :class="{ selected: selectedUserId === user._openid }"
                    @tap="selectUser(user._openid)"
                >
                    <view class="avatar-wrapper">
                        <image 
                            class="avatar-image media-lazy"
                            :data-media="resolveAvatar(user)" :src="lazyMediaSrc(resolveAvatar(user), 'avatar')" @load="mediaReady(resolveAvatar(user))"
                            mode="aspectFill"
                            lazy-load
                            @error="mediaError(resolveAvatar(user))"
                        />
                    </view>
                    <text 
                        class="avatar-name" 
                        :class="{ 'name-selected': selectedUserId === user._openid }"
                    >{{ formatName(user.nickName) }}</text>
                </view>
            </view>
        </scroll-view>
    </view>
</template>

<script>
import { getFollowingUsers, invalidateFollowingUsers } from '@/api-cache/following-users.js';
import { resolveUserAvatar } from '@/utils/defaultAvatar.js';

export default {
    name: 'FollowingAvatarBar',
    emits: ['select-user', 'back'],
    props: {
        selfUser: {
            type: Object,
            default: null
        },
        // 当前选中的用户ID，null表示全部
        selectedUserId: {
            type: String,
            default: null
        },
        // 使用场景：'index' 表示首页关注页（两级），'poem-square' 表示诗歌页（三级）
        mode: {
            type: String,
            default: 'index'
        }
    },
    data() {
        return {
            users: [],
            isLoading: false,
            defaultAvatar: '/static/images/avatar.png'
        };
    },
    computed: {
        visibleUsers() {
            if (!this.selfUser) return this.users;
            return this.users.filter(user => user._openid !== this.selfUser._openid);
        }
    },
    mounted() {
        this.loadUsers();
    },
    methods: {
        resolveAvatar(user) {
            return resolveUserAvatar(user && user.avatarUrl, user && (user._openid || user.poemId || user.nickName));
        },
        // 加载关注用户列表
        async loadUsers(forceRefresh = false) {
            if (this.isLoading && !forceRefresh) return;
            const request = this._avatarRequest = (this._avatarRequest || 0) + 1;
            
            this.isLoading = true;
            try {
                const users = await getFollowingUsers({
                    limit: 50,
                    context: this,
                    forceRefresh,
                    onBackgroundUpdate: (newUsers) => {
                        if (request === this._avatarRequest && Array.isArray(newUsers)) {
                            this.users = newUsers;
                        }
                    }
                });
                if (request === this._avatarRequest) this.users = users || [];
            } catch (error) {
                console.error('加载关注用户列表失败:', error);
            } finally {
                if (request === this._avatarRequest) this.isLoading = false;
            }
        },

        // 刷新用户列表
        refresh() {
            invalidateFollowingUsers();
            this.loadUsers(true);
        },

        // 先取消作者筛选，未选作者时由页面处理返回。
        onBackClick() {
            if (this.selectedUserId) {
                this.$emit('select-user', null);
            } else {
                this.$emit('back');
            }
        },

        // 选择用户（点击已选中的头像取消筛选）
        selectUser(userId) {
            if (this.selectedUserId === userId) {
                // 点击已选中的头像，取消筛选
                this.$emit('select-user', null);
            } else {
                this.$emit('select-user', userId);
            }
        },

        // 格式化用户名（截断过长的名字）
        formatName(name) {
            if (!name) return '用户';
            return name.length > 4 ? name.slice(0, 4) + '…' : name;
        },

        // 头像加载失败
        onAvatarError(user) {
            user.avatarUrl = this.defaultAvatar;
        }
    }
};
</script>

<style scoped>
.avatar-bar-container {
    display: flex;
    align-items: flex-start;
    background-color: var(--app-page-bg, #fff);
    padding: 20rpx 0 28rpx 0;
    margin-bottom: 24rpx;
    border-bottom: var(--app-surface-border-line, 1rpx solid #f0f0f0);
}

.back-item {
    margin-left: 32rpx;
}

.avatar-scroll {
    flex: 1;
    width: 0;
    min-width: 0;
    white-space: nowrap;
}

/* 隐藏滚动条 */
.avatar-scroll ::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
}

.avatar-scroll {
    scrollbar-width: none;
    -ms-overflow-style: none;
}

.avatar-list {
    display: inline-flex;
    padding: 0 20rpx 0 32rpx;
    gap: 36rpx;
}

.avatar-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100rpx;
    flex-shrink: 0;
}

.avatar-wrapper {
    width: 88rpx;
    height: 88rpx;
    border-radius: 50%;
    overflow: hidden;
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    display: flex;
    align-items: center;
    justify-content: center;
}

.back-wrapper {
    background-color: transparent;
}

.back-icon {
    width: 48rpx;
    height: 48rpx;
    opacity: 0.7;
}

.all-option {
    background-color: var(--app-subtle-surface-bg, #f0f0f0);
    border: 2rpx solid var(--app-border-color, #e0e0e0);
}

.all-icon {
    font-size: 24rpx;
    color: var(--app-secondary-text, #666);
    font-weight: 500;
}

.avatar-image {
    width: 100%;
    height: 100%;
}

.avatar-name {
    margin-top: 16rpx;
    font-size: 22rpx;
    color: var(--app-muted-text, #999);
    text-align: center;
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color 0.2s ease;
}

.name-selected {
    color: var(--app-primary-text, #333);
    font-weight: 500;
}
</style>
