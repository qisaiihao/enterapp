import { getFollowingList, getFollowerList } from '../api-cache/relation.js';
import followInteraction from './followInteraction.js';
import followCache from '@/cache/stores/follow.js';
import { getOpenid } from '@/utils/app-state.js';

function createListState() {
    return { status: 'idle', page: 0, hasMore: true };
}

export default {
    mixins: [followInteraction],
    data() {
        return {
            followings: [],
            followers: [],
            followRevision: 0,
            followListState: {
                following: createListState(),
                followers: createListState()
            },
            PAGE_SIZE: 20
        };
    },
    computed: {
        visibleFollowings() {
            return this.followings.filter(item => !item.unfollowing);
        },
        currentListState() {
            return this.followListState[this.currentTab];
        }
    },
    onLoad() {
        this.loadFollowList(true);
    },
    async onPullDownRefresh() {
        try {
            await this.loadFollowList(true);
        } finally {
            uni.stopPullDownRefresh();
        }
    },
    onReachBottom() {
        if (this.currentListState.hasMore) {
            this.loadFollowList();
        }
    },
    methods: {
        onToggleFollow({ openid } = {}) {
            const following = this.currentTab === 'following';
            const user = (following ? this.followings : this.followers).find(item => item._openid === openid);
            if (!user) return;
            return this.changeFollow(openid, {
                isFollowing: following || !!user.isMutual,
                isFollowedByAuthor: !following || !!user.isMutual
            });
        },
        applyFollowChange(change) {
            const id = change.targetUserId;
            this.followers = this.followers.map(item => item._openid === id ? { ...item, isMutual: change.isFollowing } : item);
            this.followings = this.followings.map(item => item._openid === id ? { ...item, unfollowing: !change.isFollowing } : item);
            if (change.phase !== 'confirmed') return;
            this.followRevision++;
            if (!change.isFollowing) this.followings = this.followings.filter(item => item._openid !== id);
            if (this.currentTab === 'following' && change.isFollowing && !this.followings.some(item => item._openid === id)) {
                this.loadFollowList(true);
            } else if (this.currentTab === 'following' && !this.followings.length && this.currentListState.hasMore) {
                this.loadFollowList(true);
            }
        },
        switchTab(tab) {
            if (this.currentTab === tab) {
                return;
            }
            this.currentTab = tab;
            this.loadFollowList(true);
        },
        retryFollowList() {
            this.loadFollowList(true);
        },
        async loadFollowList(reset = false, tab = this.currentTab) {
            const state = this.followListState[tab];
            if (state.status === 'loading') {
                return;
            }

            const isFollowingTab = tab === 'following';
            const listKey = isFollowingTab ? 'followings' : 'followers';
            const fetchList = isFollowingTab ? getFollowingList : getFollowerList;
            const page = reset ? 0 : state.page;
            const viewer = getOpenid();
            const revision = this.followRevision;
            state.status = 'loading';
            try {
                if (reset && !isFollowingTab) {
                    this.markFollowNotificationsRead?.();
                }
                const result = await fetchList({
                    page, pageSize: this.PAGE_SIZE, offset: reset ? 0 : this[listKey].length, context: this
                });
                if (!this._onFollowChanged || viewer !== getOpenid()) return;
                if (this.followRevision !== revision) {
                    state.status = 'idle';
                    return this.loadFollowList(true, tab);
                }
                const rows = result.list.map(item => {
                    const change = followCache.pendingStatus(viewer, item._openid);
                    if (!change) return item;
                    return isFollowingTab ? { ...item, unfollowing: !change.isFollowing } : { ...item, isMutual: change.isFollowing };
                });
                this[listKey] = reset ? rows : this[listKey].concat(rows);
                state.page = page + 1;
                state.hasMore = result.hasMore;
                state.status = 'loaded';
            } catch (err) {
                state.status = 'error';
                console.error(isFollowingTab ? '获取关注列表失败:' : '获取粉丝列表失败:', err);
                if (tab === this.currentTab) {
                    uni.showToast({ title: err.message || '加载失败', icon: 'none' });
                }
            }
        }
    }
};
