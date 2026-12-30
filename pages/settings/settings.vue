<template>
  <view class="settings-page" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars, pageInlineStyle]">
    <view class="settings-header">
      <view class="settings-back-btn" @tap="goBack">
        <image class="back-icon" src="/static/images/left_exit.png" mode="aspectFit"></image>
      </view>
      <text class="settings-title">设置</text>
    </view>

    <view class="settings-content">
      <view class="settings-section">
        <view class="settings-section-title">阅读字号</view>
        <view class="settings-card">
          <view class="settings-row">
            <text class="settings-row-label">正文阅读字号</text>
            <view class="font-size-options">
              <view
                v-for="item in fontSizeOptions"
                :key="item.value"
                :class="['font-size-option', activeFontSize === item.value ? 'active' : '']"
                @tap="onFontSizeChange(item.value)"
              >
                <text>{{ item.label }}</text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <view class="settings-section poem-title-settings">
        <view class="settings-section-title">诗歌卡片</view>
        <view class="settings-card">
          <view class="settings-row">
            <text class="settings-row-label">展开时显示标题</text>
            <switch
              :key="titleSwitchKey"
              class="settings-switch"
              aria-label="展开诗歌卡片时显示标题"
              :checked="poemTitleSettings.enabled"
              @change="onTitleSettingChange('enabled', $event.detail.value)"
            />
          </view>
          <block v-if="poemTitleSettings.enabled">
            <view v-for="field in titleFields" :key="field.key" class="settings-row">
              <text class="settings-row-label">{{ field.label }}</text>
              <view :class="['font-size-options', 'title-' + field.key + '-options']" role="radiogroup" :aria-label="field.label">
                <view
                  v-for="item in field.options"
                  :key="item.value"
                  :class="['font-size-option', { active: poemTitleSettings[field.key] === item.value }]"
                  role="radio"
                  :aria-checked="poemTitleSettings[field.key] === item.value"
                  @tap="onTitleSettingChange(field.key, item.value)"
                >{{ item.label }}</view>
              </view>
            </view>
          </block>
          <view class="poem-title-preview">
            <text class="settings-row-desc">展开效果预览</text>
            <PoemCard :post="titlePreviewPost" preview />
          </view>
        </view>
      </view>

      <!-- #ifdef H5 || APP-PLUS || APP-HARMONY -->
      <view class="settings-section">
        <view class="settings-section-title">点赞图标</view>
        <view class="settings-card">
          <view class="settings-row" role="radiogroup" aria-label="点赞图标">
            <view
              v-for="option in likeIconOptions"
              :key="option.value"
              :class="['like-style', { active: activeLikeIconMode === option.value }]"
              role="radio"
              :aria-checked="activeLikeIconMode === option.value"
              @tap="onLikeIconModeChange(option.value)"
            >
              <view class="like-style-preview" aria-hidden="true">
                <image :class="{ 'classic-outline': option.value === 'classic' }" :src="option.before" mode="aspectFit" />
                <text>→</text>
                <image :class="option.value === 'random' ? 'like-icon--grouped like-icon--voted' : ''" :src="option.after" mode="aspectFit" />
              </view>
              <text>{{ option.label }}</text>
              <text v-if="activeLikeIconMode === option.value" class="like-style-check">✓</text>
            </view>
          </view>
          <text class="settings-row-desc">{{ activeLikeIconMode === 'random'
            ? '每篇作品随机分到一组图标，点赞和取消只在组内切换。仅影响你看到的图标。'
            : '随着赞数增加，种子会发芽、开花、结果。仅影响你看到的图标。' }}</text>
        </view>
      </view>
      <!-- #endif -->

      <!-- #ifdef APP-PLUS -->
      <view class="settings-section">
        <view class="settings-card">
          <view class="settings-row" @tap="openPoemWidget">
            <text class="settings-row-label">桌面小组件</text>
            <text class="settings-row-value">›</text>
          </view>
        </view>
      </view>
      <!-- #endif -->

      <view class="settings-section" v-if="isLoggedIn">
        <view class="settings-section-title">个人主页</view>
        <view class="settings-card">
          <view class="settings-row">
            <text class="settings-row-label">显示非原创诗歌</text>
            <switch
              class="settings-switch"
              :checked="showNonOriginalPoems"
              :disabled="savingProfileVisibility"
              @change="onShowNonOriginalPoemsChange"
            />
          </view>
        </view>
      </view>

      <view class="settings-section" v-if="isLoggedIn">
        <view class="settings-section-title">账号</view>
        <view class="settings-card">
          <view class="settings-row" @tap="openCancelAccount">
            <text class="settings-row-label danger">注销账号</text>
            <text class="settings-row-value">{{ cancelling ? '处理中…' : '›' }}</text>
          </view>
          <text class="settings-row-desc">注销后账号资料、已发布的诗歌和讨论、评论、收藏、关注、草稿、消息及上传文件等信息将被永久删除，此操作不可恢复。安全审计与备案登录日志仍保留，仅授权管理员可在后台访问。</text>
        </view>
      </view>

      <view v-if="isLoggedIn" class="settings-section">
        <view class="settings-section-title">新手引导</view>
        <view class="settings-card">
          <view class="settings-row guide-replay" role="button" @tap="replayCommunity">
            <text class="settings-row-label">跟乌鸦逛社区</text><text class="settings-row-value">›</text>
          </view>
          <view class="settings-row guide-practice" role="button" @tap="practiceWriting">
            <text class="settings-row-label">练习写诗</text><text class="settings-row-value">›</text>
          </view>
        </view>
      </view>

      <view class="settings-section">
        <view class="settings-section-title">关于</view>
        <view class="settings-card">
          <view class="settings-row">
            <text class="settings-row-label">版本</text>
            <text class="settings-row-value">{{ appVersion }}</text>
          </view>
          <!-- #ifdef APP-PLUS -->
          <view class="settings-row" v-if="showCheckUpdate" @tap="checkUpdate">
            <text class="settings-row-label">检查更新</text>
            <text class="settings-row-value">{{ checkingUpdate ? '正在检查…' : '›' }}</text>
          </view>
          <!-- #endif -->
          <view class="settings-row" @tap="navigateToUserAgreement">
            <text class="settings-row-label">用户协议</text>
            <text class="settings-row-value">›</text>
          </view>
          <view class="settings-row" @tap="navigateToPrivacy">
            <text class="settings-row-label">隐私政策</text>
            <text class="settings-row-value">›</text>
          </view>
        </view>
      </view>
    </view>
  </view>

  <AppDialog
    :visible="showCancelExplain"
    :busy="cancelling"
    :danger="true"
    title="注销账号"
    :confirm-text="cancelling ? '正在验证…' : '继续注销'"
    cancel-text="取消"
    @confirm="proceedCancelAccount"
    @cancel="showCancelExplain = false"
  >
    <view class="cancel-explain">
      <text class="cancel-explain-text">注销后，以下数据将被删除且无法恢复：</text>
      <text class="cancel-explain-text">· 账号资料、登录方式、收藏、关注、草稿、消息等</text>
      <text class="cancel-explain-text">· 已发布的诗歌、讨论、评论、回复和作品集，以及上传的头像、图片等文件</text>
      <text class="cancel-explain-text">· 本机保存的个人资料、创作草稿及账号缓存</text>
      <text class="cancel-explain-text">· 该账号将无法登录，同一手机号或 Poem ID 可重新注册</text>
      <text class="cancel-explain-text">安全审计与备案登录日志不在删除范围内，注销后仍保留，仅授权管理员可在后台访问。</text>
    </view>
  </AppDialog>

  <AppDialog
    :visible="showCancelPassword"
    :busy="cancelling"
    :danger="true"
    :editable="true"
    :password="true"
    title="身份验证"
    message="请输入账号密码以确认注销"
    placeholder="账号密码"
    :confirm-text="cancelling ? '注销中…' : '确认注销'"
    cancel-text="取消"
    @confirm="confirmCancelWithPassword"
    @cancel="showCancelPassword = false"
  />

  <AppDialog
    :visible="showCancelFinal"
    :busy="cancelling"
    :danger="true"
    title="确认注销"
    message="账号资料、发布内容及关联数据将被永久删除且无法恢复。安全审计与备案登录日志仍保留，仅授权管理员可在后台访问。确认继续吗？"
    :confirm-text="cancelling ? '注销中…' : '确认注销'"
    cancel-text="取消"
    @confirm="confirmCancelAccount"
    @cancel="showCancelFinal = false"
  />

  <app-overlay-host />
</template>

<script>
import { replayCommunity } from '@/mixins/communityGuide.js';
import { versionName } from '@/manifest.json';
import AppDialog from '@/components/overlay/AppDialog.vue';
import PoemCard from '@/components/poem/PoemCard.vue';
import {
  TITLE_ALIGN_OPTIONS,
  TITLE_SIZE_OPTIONS,
  getPoemCardTitleSettings,
  setPoemCardTitleSetting
} from '@/utils/poemCardTitle.js';
import { openPrivacyPolicy, openUserAgreement } from '@/utils/privacyConsent.js';
// #ifdef APP-PLUS
import { checkAndUpdate, getAppVersionInfo } from '@/utils/appUpdate.js';
// #endif
import { cancelAccount, logout, updateProfileVisibility } from '@/api-cache/profile-actions.js';
import { invalidateMyInfo, invalidateMyPosts } from '@/api-cache/my.js';
import { getUserInfo, invalidateUserInfo, invalidateUserPosts } from '@/api-cache/user-profile.js';
import { resetAllCachesOnAccountChange } from '@/utils/accountCacheReset.js';
import { clearCachedAdminFlag } from '@/utils/admin.js';
import { clearUserSession, getActiveAccountId, getAppState, patchAppState, setUserSession } from '@/utils/app-state.js';
// #ifdef H5 || APP-PLUS || APP-HARMONY
import { getLikeIconMode, likeIconStorageKey, setLikeIconMode } from '@/utils/postLikeIcon.js';
// #endif
import { getSystemInfoCompat } from '@/utils/system-info.js';
import { removeFile as removeCollageFile } from '@/utils/collage/storage.js';
import {
  READ_FONT_LEVELS,
  READ_FONT_LEVEL_NAMES,
  getReadFontSizeLevel,
  setReadFontSize
} from '@/utils/fontSize.js';

export default {
  components: { AppDialog, PoemCard },
  data() {
    return {
      appVersion: versionName,
      showCheckUpdate: true,
      checkingUpdate: false,
      pageInlineStyle: {},
      showCancelExplain: false,
      showCancelPassword: false,
      showCancelFinal: false,
      cancelling: false,
      showNonOriginalPoems: false,
      savingProfileVisibility: false,
      titleSwitchKey: 0,
      titleFields: [
        { key: 'align', label: '标题对齐', options: TITLE_ALIGN_OPTIONS },
        { key: 'size', label: '标题字号', options: TITLE_SIZE_OPTIONS }
      ],
      titlePreviewPost: {
        title: '午后',
        isExpanded: true,
        displayContent: '风翻开旧书\n一枚银杏叶醒了',
        backgroundColor: '#a4c4bd'
      },
      // #ifdef H5 || APP-PLUS || APP-HARMONY
      likeIconOptions: [
        { value: 'classic', label: '经典生长', before: '/static/images/leaf.png', after: '/static/images/leafplus.png' },
        { value: 'random', label: '随机分组', before: '/static/images/like-groups/pupa.png', after: '/static/images/like-groups/butterfly.png' }
      ],
      // #endif
      activeFontSize: getReadFontSizeLevel(),
      fontSizeOptions: READ_FONT_LEVEL_NAMES.map(value => ({
        value,
        label: READ_FONT_LEVELS[value].label
      }))
    };
  },
  computed: {
    poemTitleSettings() { return getPoemCardTitleSettings(); },
    settingsAccountId() {
      return getActiveAccountId();
    },
    isLoggedIn() {
      return !!this.settingsAccountId;
    },
    // #ifdef H5 || APP-PLUS || APP-HARMONY
    activeLikeIconMode() {
      return getLikeIconMode();
    }
    // #endif
  },
  watch: {
    settingsAccountId(id) {
      this._profileVisibilityRevision = (this._profileVisibilityRevision || 0) + 1;
      this.savingProfileVisibility = false;
      this.showNonOriginalPoems = false;
      this.showCancelExplain = this.showCancelPassword = this.showCancelFinal = false;
      if (id && this._settingsVisible) this.loadProfileVisibility();
    }
  },
  onLoad() {
    this.setupHeaderLayout();
    // #ifdef APP-PLUS
    this.showCheckUpdate = getSystemInfoCompat().platform !== 'ios';
    getAppVersionInfo().then(info => { this.appVersion = info.wgtVersion; }).catch(() => {});
    // #endif
  },
  onShow() {
    this._settingsVisible = true;
    if (this.isLoggedIn) {
      this.loadProfileVisibility();
    } else {
      this.showNonOriginalPoems = false;
    }
  },
  onHide() { this._settingsVisible = false; },
  methods: {
    replayCommunity,
    practiceWriting() {
      uni.navigateTo({ url: '/pages-publish/add/add?practice=1' });
    },
    // #ifdef H5 || APP-PLUS || APP-HARMONY
    onLikeIconModeChange(mode) {
      if (!setLikeIconMode(mode)) {
        uni.showToast({ title: '设置保存失败，请重试', icon: 'none' });
      }
    },
    // #endif
    // #ifdef APP-PLUS
    openPoemWidget() {
      uni.navigateTo({ url: '/pages-user/poem-widget/poem-widget' });
    },
    // #endif

    async loadProfileVisibility() {
      const revision = this._profileVisibilityRevision || 0;
      const state = getAppState();
      const cachedUser = state.userInfo || {};
      this.showNonOriginalPoems = false;
      if (typeof cachedUser.showNonOriginalPoems === 'boolean') {
        this.showNonOriginalPoems = cachedUser.showNonOriginalPoems;
      }
      const userId = getActiveAccountId();
      if (!userId) return;
      try {
        const userInfo = await getUserInfo(userId, this);
        if (userId === getActiveAccountId() && revision === (this._profileVisibilityRevision || 0) &&
            userInfo && typeof userInfo.showNonOriginalPoems === 'boolean') {
          this.showNonOriginalPoems = userInfo.showNonOriginalPoems;
        }
      } catch (error) {
        console.warn('[settings] 读取主页显示设置失败:', error);
      }
    },

    onShowNonOriginalPoemsChange(e) {
      const next = e && e.detail ? e.detail.value === true : false;
      this.saveProfileVisibility(next);
    },

    async saveProfileVisibility(next) {
      const userId = getActiveAccountId();
      if (!userId || this.savingProfileVisibility) return;
      this._profileVisibilityRevision = (this._profileVisibilityRevision || 0) + 1;
      const revision = this._profileVisibilityRevision;
      const current = () => userId === getActiveAccountId() && revision === this._profileVisibilityRevision;
      const previous = this.showNonOriginalPoems;
      this.showNonOriginalPoems = next;
      this.savingProfileVisibility = true;
      try {
        await updateProfileVisibility(next, this);
        if (!current()) return;
        invalidateMyInfo();
        invalidateMyPosts();
        invalidateUserInfo(userId);
        invalidateUserPosts(userId);
        const state = getAppState();
        const nextUser = { ...(state.userInfo || {}), showNonOriginalPoems: next };
        setUserSession(nextUser, userId);
        try { uni.setStorageSync('shouldRefreshProfile', true); } catch (_) {}
        uni.showToast({ title: next ? '已显示非原创诗歌' : '已隐藏非原创诗歌', icon: 'none' });
      } catch (error) {
        if (!current()) return;
        this.showNonOriginalPoems = previous;
        uni.showToast({ title: '保存失败，请重试', icon: 'none' });
      } finally {
        if (current()) this.savingProfileVisibility = false;
      }
    },

    async checkUpdate() {
      // #ifdef APP-PLUS
      if (!this.showCheckUpdate || this.checkingUpdate) return;
      this.checkingUpdate = true;
      try { await checkAndUpdate({ manual: true }); }
      catch (_) { /* The update module displays the error. */ }
      finally { this.checkingUpdate = false; }
      // #endif
    },
    setupHeaderLayout() {
      try {
        const systemInfo = getSystemInfoCompat();
        const safeAreaTop = (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top) || systemInfo.statusBarHeight || 0;
        if (safeAreaTop > 0) {
          this.pageInlineStyle = { '--settings-safe-area-top': `${safeAreaTop}px` };
        }
      } catch (error) {
        console.warn('[settings] setup header layout failed:', error);
      }
    },

    onFontSizeChange(value) {
      this.activeFontSize = setReadFontSize(value);
      uni.showToast({ title: `已切换为${READ_FONT_LEVELS[value].label}字号`, icon: 'none' });
    },

    onTitleSettingChange(key, value) {
      if (!setPoemCardTitleSetting(key, value)) {
        // 原生开关已经切换，重建以恢复上次保存的状态。
        if (key === 'enabled') this.titleSwitchKey++;
        uni.showToast({ title: '设置保存失败，请重试', icon: 'none' });
      }
    },

    navigateToUserAgreement() {
      openUserAgreement();
    },

    navigateToPrivacy() {
      openPrivacyPolicy();
    },

    openCancelAccount() {
      if (!this.isLoggedIn || this.cancelling || this.showCancelExplain || this.showCancelPassword || this.showCancelFinal) return;
      this.showCancelExplain = true;
    },

    async proceedCancelAccount() {
      if (!this.isLoggedIn || this.cancelling) return;
      const version = getAppState()._sessionVersion;
      this.cancelling = true;
      try {
        const result = await cancelAccount({ dryRun: true }, this);
        if (getAppState()._sessionVersion !== version) return;
        this.showCancelExplain = false;
        if (result.requiresPassword) this.showCancelPassword = true;
        else this.showCancelFinal = true;
      } catch (error) {
        uni.showToast({ title: this.cancelErrorMessage(error), icon: 'none' });
      } finally {
        this.cancelling = false;
      }
    },

    confirmCancelWithPassword(password) {
      return this.submitCancelAccount(password);
    },

    confirmCancelAccount() {
      return this.submitCancelAccount('');
    },

    async submitCancelAccount(password) {
      if (!this.isLoggedIn || this.cancelling) return;
      const version = getAppState()._sessionVersion;
      this.cancelling = true;
      try {
        await cancelAccount({ password }, this);
        if (getAppState()._sessionVersion !== version) return;
        this.showCancelPassword = false;
        this.showCancelFinal = false;
        await this.performAccountTeardown();
      } catch (error) {
        uni.showToast({ title: this.cancelErrorMessage(error), icon: 'none' });
      } finally {
        this.cancelling = false;
      }
    },

    cancelErrorMessage(error) {
      const result = error && error.result;
      if (result && result.code === 'PASSWORD_MISMATCH') return '密码不正确，请重新输入';
      if (result && result.code === 'IDENTITY_MISMATCH') return '当前微信与账号不匹配，请重新登录';
      if (result && result.code === 'AMBIGUOUS_ACCOUNT') return '账号标识重复，请联系管理员核查';
      if (result && result.code === 'IDENTITY_REQUIRED') return '请先通过绑定手机号设置密码，或使用微信登录后注销';
      if (result && result.code === 'CANCEL_INCOMPLETE') return '数据尚未全部删除，请再次确认注销以继续清理';
      return (error && error.message) || '注销失败，请重试';
    },

    async clearPersonalLocalData() {
      const readStorage = key => {
        try { return uni.getStorageSync(key); } catch (_) { return null; }
      };
      const removeStorage = key => {
        try { uni.removeStorageSync(key); } catch (error) {
          console.warn('[注销账号] 清理本机存储失败:', error);
        }
      };
      const state = getAppState();
      const userInfo = state.userInfo || {};
      const accountIds = new Set([
        state.openid, userInfo._openid, userInfo.openid,
        readStorage('userOpenId'), readStorage('openid')
      ].filter(value => typeof value === 'string' && value));
      const files = new Set();
      accountIds.forEach(accountId => {
        const workspaceKey = `collage-workspace-v1:${accountId}`;
        const workspace = readStorage(workspaceKey);
        if (workspace && typeof workspace === 'object') {
          const assets = [
            ...(Array.isArray(workspace.sources) ? workspace.sources : []),
            ...(Array.isArray(workspace.materials) ? workspace.materials : []),
            workspace.backgroundImage
          ];
          assets.forEach(asset => {
            if (asset && typeof asset.file === 'string' && asset.file) files.add(asset.file);
          });
        }
        removeStorage(workspaceKey);
        removeStorage(`profileShowGrowthStats:${accountId}`);
        // #ifdef H5 || APP-PLUS || APP-HARMONY
        removeStorage(likeIconStorageKey(accountId));
        // #endif
      });
      [
        'userInfo', 'userOpenId', 'openid', 'github_access_token', 'github_temp_data',
        'publish_working_draft_v1', 'publish_draft', 'editing_draft', 'preview_post',
        'discussion_drafts', 'collage_poem_draft', 'WEEKLY_ADMIN_ISSUE_DRAFT',
        'appBackgroundUrlCache', 'sessionId'
      ].forEach(removeStorage);
      await Promise.all([...files].map(file => removeCollageFile(file).catch(error => {
        console.warn('[注销账号] 清理本机拼贴素材失败:', error);
      })));
    },

    stopPendingPersonalDraftSaves() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        pages.forEach(page => {
          if ((page.route || '').replace(/^\//, '') !== 'pages-publish/add/add') return;
          const publisher = page.$vm || page;
          // 发布页在隐藏/卸载时会保存草稿；注销后必须阻止其写回已删除内容。
          publisher.discardWorkingDraftOnExit = true;
          if (publisher.workingDraftSaveTimer) {
            clearTimeout(publisher.workingDraftSaveTimer);
            publisher.workingDraftSaveTimer = null;
          }
        });
      } catch (error) {
        console.warn('[注销账号] 停止草稿自动保存失败:', error);
      }
    },

    async performAccountTeardown() {
      this.stopPendingPersonalDraftSaves();
      const personalCleanup = this.clearPersonalLocalData().catch(error => {
        console.warn('[注销账号] 清理本机个人数据失败:', error);
      });
      clearUserSession();
      clearCachedAdminFlag();
      const version = getAppState()._sessionVersion;
      const stillSignedOut = () => !getAppState().isLoggedIn && getAppState()._sessionVersion === version;
      try {
        await resetAllCachesOnAccountChange({});
      } catch (error) {
        console.warn('[注销账号] 清空缓存失败:', error);
      }
      await personalCleanup;
      if (!stillSignedOut()) return;
      console.log('✅ [注销账号] 本地数据清除完成');

      try {
        const loginRes = await logout(this);
        if (loginRes && loginRes.anonymousOpenid && stillSignedOut()) {
          patchAppState({ openid: loginRes.anonymousOpenid });
          uni.setStorageSync('userOpenId', loginRes.anonymousOpenid);
        }
      } catch (error) {
        console.warn('[注销账号] 匿名 openid 初始化失败:', error);
      }

      if (!stillSignedOut()) return;
      uni.showToast({ title: '账号已注销', icon: 'success', duration: 1500 });
      setTimeout(() => {
        if (stillSignedOut()) uni.reLaunch({ url: '/pages/login/login' });
      }, 1500);
    },

    goBack() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        if (pages && pages.length > 1) {
          uni.navigateBack({ delta: 1 });
          return;
        }
      } catch (_) {}
      uni.switchTab({ url: '/pages/profile/profile' });
    }
  }
};
</script>

<style scoped>
.settings-page {
  min-height: 100vh;
  background: var(--app-page-bg, #ffffff);
  color: var(--app-primary-text, #111111);
  box-sizing: border-box;
}

.settings-header {
  position: relative;
  height: calc(var(--settings-safe-area-top, 0px) + 88rpx);
  padding-top: var(--settings-safe-area-top, 0px);
  box-sizing: border-box;
  background: var(--app-surface-bg, #ffffff);
  border-bottom: 1rpx solid var(--app-border-color, #f0f0f0);
}

.settings-back-btn {
  position: absolute;
  left: 30rpx;
  bottom: 16rpx;
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.back-icon {
  width: 22rpx;
  height: 38rpx;
  display: block;
  filter: var(--app-icon-filter, none);
}

.settings-title {
  position: absolute;
  left: 120rpx;
  right: 120rpx;
  bottom: 24rpx;
  font-size: 30rpx;
  line-height: 40rpx;
  font-weight: 600;
  color: var(--app-primary-text, #000000);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.settings-content {
  padding: 30rpx 26rpx 60rpx;
  box-sizing: border-box;
}

.settings-section + .settings-section {
  margin-top: 44rpx;
}

.settings-section-title {
  font-size: 24rpx;
  color: var(--app-muted-text, #999999);
  margin-bottom: 14rpx;
  padding-left: 6rpx;
}

.settings-card {
  background: var(--app-surface-bg, #ffffff);
  border-radius: 16rpx;
  padding: 8rpx 26rpx;
  box-sizing: border-box;
  border: 1rpx solid var(--app-border-color, #f0f0f0);
}

.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  padding: 26rpx 0;
  border-bottom: 1rpx solid var(--app-border-color, #f0f0f0);
}

.settings-card .settings-row:last-child {
  border-bottom: none;
}

.settings-row-label {
  font-size: 28rpx;
  color: var(--app-primary-text, #333333);
  flex-shrink: 0;
}

.settings-row-value {
  font-size: 28rpx;
  color: var(--app-muted-text, #999999);
}

.settings-switch {
  transform: scale(0.85);
  transform-origin: right center;
}

.settings-row-label.danger {
  color: #c43d3d;
}

[data-app-theme="dark"] .settings-row-label.danger {
  color: #f08a8a;
}

.cancel-explain-text {
  display: block;
  font-size: 28rpx;
  line-height: 1.6;
  color: var(--overlay-muted, #666);
  overflow-wrap: anywhere;
}

.cancel-explain-text + .cancel-explain-text {
  margin-top: 14rpx;
}

.settings-row-desc {
  display: block;
  padding: 20rpx 0 24rpx;
  font-size: 22rpx;
  line-height: 32rpx;
  color: var(--app-muted-text, #999999);
}

.font-size-options {
  display: flex;
  gap: 14rpx;
}

.font-size-option {
  min-width: 96rpx;
  padding: 14rpx 10rpx;
  text-align: center;
  border-radius: 10rpx;
  background: var(--app-control-active-bg, #f5f5f5);
  color: var(--app-primary-text, #333333);
  font-size: 26rpx;
  transition: all 0.2s ease;
}

.font-size-option.active {
  background: var(--app-control-accent-bg, #111111);
  color: var(--app-control-accent-text, #ffffff);
}

.poem-title-preview { padding-bottom: 20rpx; }
.poem-title-preview .settings-row-desc { padding-bottom: 14rpx; }

/* #ifdef H5 || APP-PLUS || APP-HARMONY */
.like-style {
  flex: 1;
  position: relative;
  border: 2rpx solid var(--app-border-color, #eeeeee);
  border-radius: 14rpx;
  padding: 22rpx 0 18rpx;
  font-size: 26rpx;
  text-align: center;
}

.like-style.active {
  border-color: var(--app-control-accent-bg, #333333);
  background: var(--app-subtle-surface-bg, #f7f7f7);
}

.like-style-check {
  position: absolute;
  right: 14rpx;
  top: 8rpx;
  font-weight: 600;
}

.like-style-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14rpx;
  margin-bottom: 12rpx;
  color: var(--app-muted-text, #999999);
}

.like-style-preview image {
  width: 64rpx;
  height: 64rpx;
}

.classic-outline {
  filter: var(--app-post-action-icon-filter, none);
}
/* #endif */
</style>
