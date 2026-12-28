import followCache from '@/cache/stores/follow.js';
import { getActiveAccountId } from '@/utils/app-state.js';
import { checkLoginOrPrompt } from '@/utils/authHelper.js';

function target(vm) {
  return vm.targetUserId || (!vm.post?.isAnonymous && vm.post?._openid);
}

// 详情页与作者主页共用按钮；消息和关系列表只覆盖 applyFollowChange。
export default {
  onLoad() {
    this._onFollowChanged = change => {
      if (change.userId === getActiveAccountId()) this.applyFollowChange(change);
    };
    uni.$on('follow-changed', this._onFollowChanged);
  },
  onUnload() {
    uni.$off('follow-changed', this._onFollowChanged);
    this._onFollowChanged = null;
  },
  methods: {
    async changeFollow(targetUserId, before) {
      if (!getActiveAccountId() && !await checkLoginOrPrompt({ content: '关注需要登录，请先登录' })) return;
      const userId = getActiveAccountId();
      if (!targetUserId || targetUserId === userId || followCache.pendingStatus(userId, targetUserId)) return;
      const origin = getCurrentPages().slice(-1)[0];
      return followCache.toggleFollowStatus(userId, targetUserId, before, this).then(result => {
        if (result === false && this._onFollowChanged && userId === getActiveAccountId() && origin === getCurrentPages().slice(-1)[0]) {
          uni.showToast({ title: '操作失败，请重试', icon: 'none' });
        }
      });
    },

    onFollowTap() {
      if (this.followPending || !this.showFollowButton) return;
      return this.changeFollow(target(this), {
        isFollowing: this.isFollowing,
        isFollowedByAuthor: this.isFollowedByAuthor || this.isMutualFollow
      });
    },

    applyFollowChange(change) {
      if (change.targetUserId !== target(this) || !this.showFollowButton) return;
      this.followStatusToken++;
      const patch = {
        followPending: !!change.pending,
        isFollowing: change.isFollowing,
        isFollowedByAuthor: change.isFollowedByAuthor,
        isMutualFollow: change.isMutualFollow
      };
      if (this.targetUserId) {
        if (change.phase === 'pending') this._beforeFollowerCount = this.followerCount;
        if (change.phase === 'rollback' && this._beforeFollowerCount != null) {
          patch.followerCount = this._beforeFollowerCount;
        } else if (change.isFollowing !== this.isFollowing) {
          patch.followerCount = Math.max(0, this.followerCount + (change.isFollowing ? 1 : -1));
        }
        this.followCountsToken++;
        if (change.phase !== 'pending') {
          this._beforeFollowerCount = null;
          this.fetchFollowCounts();
        }
      }
      this.setData(patch);
    },

    async fetchFollowStatusWithCache(targetUserId) {
      const viewer = getActiveAccountId();
      if (!targetUserId || !viewer) return;
      const token = ++this.followStatusToken;
      const state = followCache.pendingStatus(viewer, targetUserId) ||
        await followCache.getFollowStatus(viewer, targetUserId);
      if (!state || !this._onFollowChanged || token !== this.followStatusToken ||
          getActiveAccountId() !== viewer || target(this) !== targetUserId) return;
      this.setData({
        followPending: !!state.pending, isFollowing: state.isFollowing,
        isFollowedByAuthor: state.isFollowedByAuthor, isMutualFollow: state.isMutualFollow
      });
    }
  }
};
