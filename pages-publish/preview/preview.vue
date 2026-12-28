<template>

  <view
    class="preview-page white-bg"
    :class="{ 'preview-page--dark': appThemeMode === 'dark' }"
    :data-app-theme="appThemeMode"
    :style="[appThemeVars, readFontVars]"
    @tap="onPageTap"
  >

    <view class="square-mode-container">

      <view v-if="!post" class="empty-state">


        <view class="empty-text">正在准备预览…</view>

      </view>



      <view v-else id="post-list-container">

        <view v-if="post.editData && post.editData.isActivityMode" class="activity-mode-banner">

          <text class="activity-mode-label">Publish to activity:</text>

          <text class="activity-mode-title">{{ post.editData.activityTitle || 'Untitled Activity' }}</text>

        </view>

        <block v-if="post.editData && post.editData.publishMode === 'poem'">
          <view v-if="canSignPoem" class="signature-tools" @tap.stop>
            <view class="signature-tabs">
              <view class="signature-views">
                <view class="signature-tab excerpt-tab" :class="{ selected: !previewFull }" @tap="selectSignatureView(false)">首页卡片</view>
                <view class="signature-tab full-tab" :class="{ selected: previewFull }" @tap="selectSignatureView(true)">完整卡片</view>
              </view>
              <view v-if="previewSignature" class="signature-actions">
                <view v-if="!signatureSettings.visible" class="signature-switch" @tap="toggleSignature">显示签名</view>
                <template v-else-if="editingSignature">
                  <view class="signature-switch" @tap="toggleSignature">隐藏</view>
                  <view class="signature-reset" @tap="updateSignature({ size: 100, position: null })">恢复默认</view>
                  <view class="signature-edit" @tap="editingSignature = false">完成</view>
                </template>
                <view v-else class="signature-edit" @tap="editingSignature = true">编辑签名</view>
              </view>
              <view v-else-if="signatureStatus === 'empty'" class="signature-edit" @tap="openProfileSignature">添加签名</view>
              <view v-else-if="signatureStatus === 'failed'" class="signature-edit" @tap="loadPreviewSignature">重试加载签名</view>
            </view>
          </view>
          <view class="post-item-wrapper preview-poem" :class="{ 'poem-horizontal': !post.poemVertical, 'preview-poem--signed': !!previewSignature, 'preview-poem--editing': editingSignature }" :style="poemFontVars">
            <PoemCard :post="previewPoemCard" :enable-series="isPreviewSeries" :show-signature="canSignPoem"
              preview hide-creation-meta-when-collapsed :editing-signature="editingSignature"
              @card-tap="togglePostExpansion" @signature-select="editingSignature = $event" @signature-change="updateSignature" />
          </view>
        </block>

        <!-- 普通帖子和讨论帖子：使用index页面样式 -->

        <view v-else class="post-item-wrapper normal-mode" :style="poemFontVars">

          <!-- 作者信息 -->

          <view class="author-info-outside">

            <image

              class="author-avatar"

              src="/static/images/avatar.png"

              mode="aspectFill"

            ></image>

            <text class="author-name">{{ getCurrentUserName() }}</text>

          </view>



          <!-- 内容区域 -->

          <view class="post-item">

            <!-- 标题 -->

            <view class="post-title" v-if="post.title">{{ post.title }}</view>



            <!-- 诗歌作者信息（如果是诗歌模式但显示为普通帖子） -->

            <view v-if="post.editData && post.editData.publishMode === 'poem' && post.author" class="poem-author">{{ post.isAnonymous ? '匿名用户' : post.author }}</view>



            <!-- 图片显示 -->

            <view v-if="post.imageUrls && post.imageUrls.length > 0" class="image-container-wrapper">

              <block v-if="post.imageUrls.length === 1">

                <image

                  class="post-image"

                  :src="mediaSrc(post.imageUrls[0])" @load="mediaReady(post.imageUrls[0])" @error="mediaError(post.imageUrls[0])"

                  mode="aspectFill"

                />

              </block>

              <block v-else-if="post.imageUrls.length > 1">

                <swiper class="image-swiper" :indicator-dots="true" :circular="true">

                  <block v-for="(img, index) in post.imageUrls" :key="index">

                    <swiper-item>

                      <image

                        class="post-image"

                        :src="mediaSrc(img)" @load="mediaReady(img)" @error="mediaError(img)"

                        mode="aspectFill"

                      />

                    </swiper-item>

                  </block>

                </swiper>

              </block>

            </view>



            <!-- 内容 -->

            <view v-if="post.isDiscussion && post.sentenceGroups && post.sentenceGroups.length" class="discussion-preview-groups">
              <view v-for="(group, index) in post.sentenceGroups" :key="index" class="discussion-preview-group">
                <view v-if="group.sentences && group.sentences.length" class="discussion-preview-quote"><PoemRichText :text="group.sentences.join('\n')" :styles="group.sentenceTextStyles || []" :base-font-size="group.poemFontSize || post.poemFontSize" /></view>
                <view v-if="group.comment"><PoemRichText :text="group.comment" :styles="group.commentTextStyles || []" :base-font-size="group.poemFontSize || post.poemFontSize" /></view>
              </view>
            </view>
            <view class="post-content" v-else-if="post.content" style="white-space: pre-wrap"><PoemRichText :text="post.displayContent || post.content" :source-text="post.content" :styles="post.poemTextStyles || []" :base-font-size="post.poemFontSize" /></view>



            <!-- 标签 -->

            <view v-if="getPreviewTags().length > 0" class="post-tags">

              <text class="post-tag" v-for="(tag, index) in getPreviewTags()" :key="index">#{{ tag }}</text>

            </view>

          </view>



          <!-- 互动区域 - 预览页面隐藏 -->

          <!-- <view class="vote-section">

            <view class="actions-left">

            </view>

            <view class="button-group">

              <view class="comment-count">

                <image class="comment-icon" src="/static/images/comment.png" mode="aspectFit" />

                <text class="action-text">0</text>

              </view>

              <view class="like-icon-container">

                <image class="like-icon" src="/static/images/seed.png" mode="aspectFit"></image>

              </view>

              <view class="vote-count">

                <text class="action-text">0</text>

              </view>

            </view>

          </view> -->

        </view>



        <!-- 标题输入区域 -->

        <view class="title-input-section" @tap.stop="noop">

          <view class="title-input-wrapper">

            <input

              class="title-input"
              placeholder-class="preview-input-placeholder"

              placeholder="想个标题..."

              @input="onTitleInput"

              @tap.stop="noop"

              maxlength="50"

              :value="post.title"

            />

          </view>

        </view>



        <!-- 作者输入区域（诗歌模式显示） -->

        <view v-if="post.editData && post.editData.publishMode === 'poem'" class="author-input-section" @tap.stop="noop">

          <view class="author-input-wrapper">

            <input

              class="author-input"
              placeholder-class="preview-input-placeholder"

              :placeholder="post.editData.isOriginal ? '作者（默认使用昵称）' : '作者（必填）'"

              @input="onAuthorInput"

              @tap.stop="noop"

              maxlength="20"

              :value="post.author"

            />

          </view>

        </view>



        <view v-if="post.editData && post.editData.publishMode === 'poem' && post.editData.isOriginal" class="creation-input-section">
          <view class="creation-input-wrapper">
            <PoemCreationEditor :value="post" @change="onCreationChange" />
          </view>
        </view>

        <!-- 参加活动选择区域（恢复为原来的按钮式选择） -->

        <view v-if="showJoinActivitySelector && joinableActivities.length > 0" class="join-activity-section" @tap.stop="noop">

          <view class="join-activity-buttons">

            <view

              v-for="activity in joinableActivities"

              :key="activity._id"

              :class="['activity-btn', joinedActivityId === activity._id ? 'selected' : '']"

              @tap="toggleActivity(activity)"

            >

              <text class="activity-btn-text">{{ activity.title || '未命名活动' }}</text>

            </view>

          </view>

        </view>



        <view class="preview-meta-section">

          <view v-if="showPoemVisibility" class="poem-visibility">
            <radio-group aria-label="作品可见范围" @change="selectPoemVisibility($event.detail.value)">
              <label v-for="option in poemVisibilityOptions" :key="option.value" class="poem-visibility-option">
                <radio class="poem-visibility-radio" :value="option.value" :checked="visibilitySelection.mode === option.value" />
                <view class="poem-visibility-checkbox" :class="{ 'is-checked': visibilitySelection.mode === option.value }" aria-hidden="true" />
                <text>{{ option.label }}</text>
              </label>
            </radio-group>
            <button v-if="visibilitySocietiesError" size="mini" @tap="loadVisibilitySocieties">重新加载可见范围</button>
            <view v-else-if="canSelectSocietyVisibility && visibilitySelection.mode === 'society'" class="poem-visibility-extra">
              <picker :range="visibilitySocietyOptions" range-key="name" :value="visibilitySocietyIndex" @change="selectVisibilitySociety">
                <view class="poem-visibility-picker"><text>{{ selectedVisibilitySociety || '选择诗社' }}</text><text>›</text></view>
              </picker>
            </view>
          </view>

          <view v-if="getPreviewTags().length > 0" class="preview-meta-card">

            <text class="preview-meta-label">标签</text>

            <view class="preview-meta-tags">

              <text v-for="(tag, index) in getPreviewTags()" :key="`tag-${index}`" class="preview-meta-tag">#{{ tag }}</text>

            </view>

          </view>

          <view v-if="getPreviewActivityText()" class="preview-meta-card">

            <text class="preview-meta-label">活动归属</text>

            <text class="preview-meta-value">{{ getPreviewActivityText() }}</text>

          </view>

        </view>

      </view>

    </view>



    <!-- 底部按钮组 -->

    <view class="bottom-buttons" style="border-top: none !important;">

      <view class="button-item" @tap.stop="goBack">

        <image class="button-icon" src="/static/images/newicons/back.png" mode="aspectFit"></image>

      </view>

      <view class="button-item" @tap.stop="deletePost">

        <image class="button-icon" src="/static/images/newicons/delete.png" mode="aspectFit"></image>

      </view>

      <view class="button-item" @tap.stop="saveDraft">

        <image class="button-icon" src="/static/images/newicons/save_draft.png" mode="aspectFit"></image>

      </view>

      <view class="button-item" @tap.stop="publishAnonymously">

        <image class="button-icon" src="/pages-publish/static/images/newicons/anonymous.png" mode="aspectFit"></image>

      </view>

      <view class="button-item" @tap.stop="goToPublish">

        <image class="button-icon" src="/static/images/newicons/publish_send.png" mode="aspectFit"></image>

      </view>

    </view>

  </view>

    <AppDialog
      :visible="showNewPoetConfirm"
      confirm-text="确定"
      cancel-text="取消"
      @confirm="confirmNewPoetPublish"
      @cancel="cancelNewPoetPublish"
    >
      <view class="new-poet-confirm-text">
        <text>是否确定发布</text>
        <text class="new-poet-confirm-strong">非原创</text>
        <text>诗歌</text>
      </view>
    </AppDialog>

    <app-overlay-host />
</template>



<script>

// 工具函数导入

import { emitPostUpdated, emitPostCreated } from '@/utils/events.js';

import { getRecentActivities } from '@/api-cache/activities.js';

import { updatePostContent } from '@/api-cache/post.js';

import { checkDuplicatePoem as checkDuplicatePoemApi, contentAudit, saveDraft as saveDraftApi } from '@/api-cache/publish.js';

import { cloudCall } from '@/utils/cloudCall.js';

import { uploadPreviewFile, uploadPreviewFileViaCloudFunction } from './preview-upload.js';

import { formatDateYmd, formatRange as formatActivityRangeUtil } from '@/utils/activity.js';

import { attachPoemDisplayFields } from '@/utils/poemDisplay.js';

import { applyThemeMode, getThemeMode } from '@/utils/theme.js';

import { clearPublishDraftStorage } from '@/utils/publishDraft.js';
import { queuePoem } from '@/utils/poemOutbox.js';
import { getActiveAccountId } from '@/utils/app-state.js';
import { getCurrentUser, checkLoginOrPrompt } from '@/utils/authHelper.js';
import { submitPublishedPoemToSociety } from '@/utils/societySubmission.js';
import { societyRequest } from '@/api-cache/societies.js';
import PoemCard from '@/components/poem/PoemCard.vue';
import { getMyInfo } from '@/api-cache/my.js';
import fileUrlCache from '@/cache/core/file-url.js';
import PoemCreationEditor from '@/components/add/PoemCreationEditor.vue';
import { getCreationFields, getCreationLabel } from '@/utils/poemCreation.js';
import { getPoemTypographyFields, getPoemFontVars } from '@/utils/poemTypography.js';

import PoemRichText from '@/components/poem/PoemRichText.vue';

import AppDialog from '@/components/overlay/AppDialog.vue';

import { getMountainPoems } from '@/api-cache/poems.js';

function isSeriesFromSingles(data) {
  return data?.isSeries && data.seriesSourceMode === 'existing-posts';
}

function defaultSignatureLayout() {
  return {
    excerpt: { size: 100, visible: true, position: null },
    full: { size: 100, visible: true, position: null }
  };
}

export default {
  components: { PoemRichText, PoemCard, PoemCreationEditor, AppDialog },

  data() {

    return {

      post: null,
      editingSignature: false,
      profileSignature: '',
      signatureStatus: '',
      showNewPoetConfirm: false,
      visibilitySocieties: [],
      visibilitySocietiesLoading: false,
      visibilitySocietiesLoaded: false,
      visibilitySocietiesError: false,

      backgroundColors: ['#a4c4bd', '#c9cfcf', '#906161', '#909388'],

      lastUsedColorIndex: -1,

      joinableActivities: [],

      joinActivitiesLoading: false,

      joinActivitiesLoaded: false,

      joinedActivityId: '',

      joinedActivityTitle: '',

      joinedActivityRangeText: '',

      lastSubmitActivityId: ''

    };

  },

  computed: {
    canSignPoem() {
      return !!(this.post?.isPoem && this.post.isOriginal && !this.post.isAnonymous);
    },
    previewSignature() {
      if (!this.canSignPoem) return '';
      return this.signatureStatus === 'empty' ? '' : this.profileSignature || this.post.authorSignature || '';
    },
    previewFull() {
      return this.isPreviewSeries ? this.post.seriesExpanded : this.post?.isExpanded;
    },
    signatureSettings() {
      return this.post.signatureLayout[this.previewFull ? 'full' : 'excerpt'];
    },
    previewPoemCard() {
      const poems = this.previewSeriesPoems.slice();
      if (this.currentPreviewSeriesPoem) poems[this.post.currentSeriesIndex] = this.currentPreviewSeriesPoem;
      return {
        ...this.post, authorSignature: this.previewSignature, displayContent: this.previewCardContent,
        displayHighlightLines: this.getPreviewHighlightLines(), seriesPoems: poems
      };
    },
    poemFontVars() { return getPoemFontVars(this.post, this.readFontVars); },
    creationLabel() { return getCreationLabel(this.post || {}); },

    previewSeriesPoems() {
      return this.getPreviewSeriesBlocks().filter(block => block && (
        String(block.content || '').trim() || String(block.subtitle || '').trim()
      ));
    },

    isPreviewSeries() {
      return !!this.post && this.post.isSeries && this.previewSeriesPoems.length > 1;
    },

    currentPreviewSeriesPoem() {
      if (!this.isPreviewSeries || !this.post.seriesExpanded) return null;
      const poem = this.previewSeriesPoems[this.post.currentSeriesIndex] || this.previewSeriesPoems[0];
      return !this.post.poemVertical && poem.sourceContent ? { ...poem, content: poem.sourceContent } : poem;
    },

    previewCardContent() {
      if (!this.post) return '';
      if (this.isPreviewSeries) {
        const firstPoem = this.previewSeriesPoems[0];
        return firstPoem.content || firstPoem.subtitle || '';
      }
      // 展开时保留原文开头的空行和空白段的格式，折叠摘要仍使用整理后的内容。
      if (this.post.isExpanded && !this.post.poemVertical) return this.post.content || '';
      return this.post.displayContent || this.post.content || '';
    },

    isLockedAdminActivityMode() {

      const editData = this.post && this.post.editData ? this.post.editData : {};

      return !!(editData.isActivityMode && editData.fromAdminActivity);

    },

    showPoemVisibility() {
      const edit = this.post?.editData;
      return edit?.publishMode === 'poem' && !edit.isEditMode && !edit.societyCallId && !edit.isActivityMode;
    },

    visibilitySelection() {
      const selection = this.post?.editData?.poemVisibility;
      if (selection?.mode === 'scheduled') return { mode: 'self' };
      if (selection?.mode === 'society' && this.visibilitySocietiesLoaded) {
        const [society] = this.visibilitySocieties;
        if (!society || (selection.societyId && !this.visibilitySocieties.some(item => item._id === selection.societyId))) {
          return { mode: 'self' };
        }
        if (this.visibilitySocieties.length === 1) return { ...selection, societyId: society._id };
      }
      return selection || { mode: 'public' };
    },

    canSelectSocietyVisibility() {
      return this.visibilitySocietiesLoaded && this.visibilitySocieties.length > 0;
    },

    poemVisibilityOptions() {
      const options = [
        { value: 'public', label: '公开可见' },
        { value: 'self', label: '仅自己可见' }
      ];
      if (this.canSelectSocietyVisibility) options.push({ value: 'society', label: '诗社成员可见' });
      return options;
    },

    visibilitySocietyOptions() {
      return this.visibilitySocieties.length > 1
        ? [{ _id: '', name: '选择诗社' }, ...this.visibilitySocieties]
        : this.visibilitySocieties;
    },

    visibilitySocietyIndex() {
      return Math.max(0, this.visibilitySocietyOptions.findIndex(society => society._id === this.visibilitySelection.societyId));
    },

    selectedVisibilitySociety() {
      return this.visibilitySocieties.find(society => society._id === this.visibilitySelection.societyId)?.name;
    },

    showJoinActivitySelector() {

      return !!this.post && !this.isLockedAdminActivityMode && (!this.showPoemVisibility || this.visibilitySelection.mode === 'public');

    }

  },

  watch: {
    canSignPoem(eligible) {
      if (eligible) this.loadPreviewSignature();
      else this.editingSignature = false;
    },
    showPoemVisibility(visible) {
      if (visible) this.loadVisibilitySocieties();
    }
  },

  onLoad() {

    // 发布结果返回时页面栈可能已变化，提前保留本次预览的编辑来源。
    this.getAddPageVm();

    try {

      const eventChannel = this.getOpenerEventChannel && this.getOpenerEventChannel();

      if (eventChannel && eventChannel.on) {

        eventChannel.on('preview-data', ({ post }) => {

          this.post = this.preparePreviewPost(post);

          console.log('【Preview】收到数据:', post);

          console.log('【Preview】publishMode:', post.editData?.publishMode);



          // 为诗歌模式设置背景色

          if (post.editData && post.editData.publishMode === 'poem') {

            // 使用add页面选择的背景色和文字颜色搭配

            if (post.editData.selectedColorCombination) {

              post.backgroundColor = post.editData.selectedColorCombination.backgroundColor;

              post.textColor = post.editData.selectedColorCombination.textColor;

              console.log('【Preview】使用选择的颜色搭配:', post.editData.selectedColorCombination);

            } else if (post.editData.selectedBackgroundColor) {

              // 兼容旧版本数据

              post.backgroundColor = post.editData.selectedBackgroundColor;

              post.textColor = post.editData.selectedTextColor || '#333333';

              console.log('【Preview】使用兼容模式背景色:', post.backgroundColor);

            } else {

              // 如果没有选择，使用默认色

              post.backgroundColor = '#a4c4bd';

              post.textColor = '#333333';

              console.log('【Preview】使用默认颜色');

            }

          }



          // 初始化折叠状态为false（默认折叠）

          this.post.isExpanded = false;

        });

      }

    } catch (e) {}

    if (!this.post) {

      try {

        const cached = uni.getStorageSync('preview_post');

        if (cached) {

          this.post = this.preparePreviewPost(cached);

          console.log('【Preview】从缓存获取数据:', cached);

          console.log('【Preview】缓存publishMode:', cached.editData?.publishMode);



          // 为诗歌模式设置背景色

          if (cached.editData && cached.editData.publishMode === 'poem') {

            // 使用add页面选择的背景色和文字颜色搭配

            if (cached.editData.selectedColorCombination) {

              this.post.backgroundColor = cached.editData.selectedColorCombination.backgroundColor;

              this.post.textColor = cached.editData.selectedColorCombination.textColor;

              console.log('【Preview】缓存使用选择的颜色搭配:', cached.editData.selectedColorCombination);

            } else if (cached.editData.selectedBackgroundColor) {

              // 兼容旧版本数据

              this.post.backgroundColor = cached.editData.selectedBackgroundColor;

              this.post.textColor = cached.editData.selectedTextColor || '#333333';

              console.log('【Preview】缓存使用兼容模式背景色:', this.post.backgroundColor);

            } else {

              this.post.backgroundColor = '#a4c4bd';

              this.post.textColor = '#333333';

              console.log('【Preview】缓存使用默认颜色');

            }

          }

        }

      } catch (_) {}

    }

    if (!this.post) {

      this.post = { content: '（预览为空）', textColor: '#000', backgroundColor: '#fff' };

    }



    // 确保折叠状态被初始化

    if (this.post && typeof this.post.isExpanded === 'undefined') {

      this.post.isExpanded = false;

    }



    // 确保作者字段被初始化（用于诗歌模式）

    if (this.post && this.post.editData && this.post.editData.author) {

      this.post.author = this.post.editData.author;

    }



    this.initJoinActivityState();



    // 自动加载活动列表

    if (this.showJoinActivitySelector) {

      this.ensureJoinableActivitiesLoaded(false);

    }



    // 调试：确保editData结构完整

    if (this.post && this.post.editData) {

      console.log('【Preview】最终editData:', this.post.editData);

      console.log('【Preview】publishMode最终值:', this.post.editData.publishMode);

      console.log('【Preview】是否应该显示诗歌模式:', this.post.editData.publishMode === 'poem');

      console.log('【Preview】最终背景色:', this.post.backgroundColor);

      console.log('【Preview】图片列表:', this.post.editData.imageList);

      console.log('【Preview】图片URLs:', this.post.imageUrls);

    }

  },

  onShow() {

    this.appThemeMode = applyThemeMode(getThemeMode());
    if (this._returningFromProfile) {
      this._returningFromProfile = false;
      this.loadPreviewSignature(true);
    }

  },

  methods: {
    async loadPreviewSignature(forceRefresh = false) {
      if (!this.canSignPoem || this.signatureStatus === 'loading') return;
      this.signatureStatus = 'loading';
      try {
        const user = await getMyInfo(this, { forceRefresh: forceRefresh === true });
        const src = user?.signatureUrl || '';
        this.profileSignature = src.startsWith('cloud://') ? await fileUrlCache.getTempUrl(src) : src;
        this.signatureStatus = !src ? 'empty' : this.profileSignature ? 'ready' : 'failed';
      } catch (error) {
        this.signatureStatus = 'failed';
        console.warn('预览签名加载失败', error);
      }
    },
    openProfileSignature() {
      this._returningFromProfile = true;
      uni.navigateTo({ url: '/pages-user/profile-edit/profile-edit' });
    },
    selectSignatureView(full) {
      if (this.isPreviewSeries) {
        this.post.seriesExpanded = full;
        if (!full) this.post.currentSeriesIndex = 0;
      } else {
        this.post.isExpanded = full;
      }
      if (!this.signatureSettings.visible) this.editingSignature = false;
    },
    toggleSignature() {
      const visible = !this.signatureSettings.visible;
      this.updateSignature({ visible });
      this.editingSignature = visible;
    },
    updateSignature(change) {
      const key = this.previewFull ? 'full' : 'excerpt';
      const layout = { ...this.post.signatureLayout, [key]: { ...this.signatureSettings, ...change } };
      this.post.signatureLayout = layout;
      this.post.editData.signatureLayout = layout;
      const editor = this.getAddPageVm();
      if (editor?.flushWorkingDraft) {
        editor.signatureLayout = layout;
        editor.flushWorkingDraft();
      }
    },

    updateVisibilitySelection(changes) {
      const selection = { ...this.visibilitySelection, ...changes };
      if (selection.mode === 'society' && this.visibilitySocieties.length === 1) {
        selection.societyId = this.visibilitySocieties[0]._id;
      }
      this.post.editData.poemVisibility = selection;
      const editor = this.getAddPageVm();
      if (editor) {
        editor.poemVisibility = selection;
        editor.flushWorkingDraft?.();
      }
    },

    selectPoemVisibility(mode) {
      if (mode === 'society' && !this.canSelectSocietyVisibility) return;
      if (mode !== 'public' && this.joinedActivityId) {
        this.clearJoinedActivity();
        uni.showToast({ title: '已取消活动投稿', icon: 'none' });
      }
      this.updateVisibilitySelection({ mode });
    },

    async loadVisibilitySocieties() {
      if (this.visibilitySocietiesLoaded || this.visibilitySocietiesLoading) return;
      this.visibilitySocietiesLoading = true;
      this.visibilitySocietiesError = false;
      try {
        const result = await societyRequest('mine', {}, this, {
          // #ifdef MP-WEIXIN
          // 发布入口已检查登录。预加载可见范围失败时留在预览页重试，避免跳转丢失编辑进度。
          showLoginPrompt: false
          // #endif
        });
        this.visibilitySocieties = (result.societies || []).filter(society => society.role);
        this.visibilitySocietiesLoaded = true;
      } catch (_) {
        this.visibilitySocietiesError = true;
      } finally {
        this.visibilitySocietiesLoading = false;
      }
    },

    selectVisibilitySociety(event) {
      const society = this.visibilitySocietyOptions[Number(event.detail.value)];
      if (society) this.updateVisibilitySelection({ societyId: society._id });
    },

    // 页面点击事件 - 点击外部区域退出键盘

    onPageTap() {

      this.editingSignature = false;
      uni.hideKeyboard();

    },



    // 空函数，用于阻止事件冒泡

    noop() {},



    getAddPageVm() {

      if (this._sourceAddPageVm) return this._sourceAddPageVm;

      try {

        const pages = getCurrentPages();

        const previewIndex = pages.findIndex(page => page.$vm === this);

        const addPage = pages[(previewIndex >= 0 ? previewIndex : pages.length - 1) - 1];

        this._sourceAddPageVm = addPage && addPage.$vm ? addPage.$vm : null;

        return this._sourceAddPageVm;

      } catch (_) {

        return null;

      }

    },



    preparePreviewPost(rawPost) {

      if (!rawPost) return rawPost;



      const post = { ...rawPost };

      const editData = post.editData || {};

      const editingPost = editData.isEditMode && this.getAddPageVm()?.editingPost;
      post.isAnonymous = post.isAnonymous === true || editData.isAnonymous === true || !!(editingPost && editingPost.isAnonymous);
      post.anonymousAuthorName = post.anonymousAuthorName || (editingPost && editingPost.anonymousAuthorName) || '匿名用户';

      post.title = post.title || editData.title || '';

      post.author = post.author || editData.author || '';

      post.content = post.content || editData.content || '';

      post.tags = Array.isArray(post.tags) && post.tags.length > 0

        ? post.tags

        : (Array.isArray(editData.selectedTags) ? editData.selectedTags : []);

      post.highlightLines = Array.isArray(post.highlightLines) && post.highlightLines.length > 0

        ? post.highlightLines

        : (Array.isArray(editData.highlightLines) ? editData.highlightLines : []);

      post.seriesBlocks = Array.isArray(post.seriesBlocks) && post.seriesBlocks.length > 0

        ? post.seriesBlocks

        : (Array.isArray(editData.seriesBlocks) ? editData.seriesBlocks : []);

      post.isSeries = typeof post.isSeries === 'boolean' ? post.isSeries : !!editData.isSeries;

      post.isPoem = typeof post.isPoem === 'boolean' ? post.isPoem : editData.publishMode === 'poem';
      post.isOriginal = post.isOriginal ?? editData.isOriginal ?? (post.isSeries && !!post.authorSignature);
      post.signatureLayout = post.signatureLayout || editData.signatureLayout || editingPost?.signatureLayout || defaultSignatureLayout();
      post.authorSignature = post.authorSignature || editingPost?.authorSignature || '';
      post.isDiscussion = post.isDiscussion === true || editData.publishMode === 'discussion';
      Object.assign(post, getCreationFields({ ...editData, ...post }));
      post.sentenceGroups = post.sentenceGroups || editData.sentenceGroups || [];
      Object.assign(post, getPoemTypographyFields({ ...editData, ...post }));

      post.activityTitle = post.activityTitle || post.activityTitleSnapshot || editData.activityTitle || '';

      post.joinedActivityTitle = post.joinedActivityTitle || post.joinedActivityTitleSnapshot || editData.joinedActivityTitle || '';



      if (editData.publishMode === 'poem') {

        if (editData.selectedColorCombination) {

          post.backgroundColor = editData.selectedColorCombination.backgroundColor;

          post.textColor = editData.selectedColorCombination.textColor;

        } else if (editData.selectedBackgroundColor) {

          post.backgroundColor = editData.selectedBackgroundColor;

          post.textColor = editData.selectedTextColor || '#333333';

        } else {

          post.backgroundColor = post.backgroundColor || '#a4c4bd';

          post.textColor = post.textColor || '#333333';

        }

      }



      const normalized = attachPoemDisplayFields(post);

      post.displayContent = normalized.displayContent || post.content || '';

      post.displayHighlightLines = normalized.displayHighlightLines || post.highlightLines || [];

      post.displaySeriesPoems = normalized.displaySeriesPoems || [];

      // 两种入口（事件/缓存）都从组诗封面开始，阅读状态不写入编辑数据。
      post.seriesExpanded = false;
      post.currentSeriesIndex = 0;
      if (post.isSeries && post.displaySeriesPoems.length > 1) post.isExpanded = false;

      if (typeof post.isExpanded === 'undefined') {

        post.isExpanded = false;

      }

      return post;

    },



    getPreviewTags() {

      return this.post && Array.isArray(this.post.tags)

        ? this.post.tags

        : [];

    },



    getPreviewHighlightLines() {

      if (!this.post) return [];

      if (Array.isArray(this.post.displayHighlightLines) && this.post.displayHighlightLines.length > 0) {

        return this.post.displayHighlightLines;

      }

      if (Array.isArray(this.post.highlightLines)) {

        return this.post.highlightLines;

      }

      return this.post.editData && Array.isArray(this.post.editData.highlightLines)

        ? this.post.editData.highlightLines

        : [];

    },



    getPreviewSeriesBlocks() {

      if (!this.post) return [];

      if (Array.isArray(this.post.displaySeriesPoems) && this.post.displaySeriesPoems.length > 0) {

        return this.post.displaySeriesPoems;

      }

      if (Array.isArray(this.post.seriesBlocks)) {

        return this.post.seriesBlocks;

      }

      return this.post.editData && Array.isArray(this.post.editData.seriesBlocks)

        ? this.post.editData.seriesBlocks

        : [];

    },



    getPreviewAuthor() {

      if (!this.post) return '';

      return this.post.author || (this.post.editData && this.post.editData.author) || '';

    },



    getPreviewActivityText() {

      if (!this.post) return '';

      const editData = this.post.editData || {};

      if (editData.isActivityMode || this.post.isActivityPost) {

        return this.post.activityTitle || editData.activityTitle || '';

      }

      if (this.joinedActivityId) {

        return this.joinedActivityTitle || this.post.joinedActivityTitle || editData.joinedActivityTitle || '';

      }

      return '';

    },



    // 组诗按封面 → 第一首 → 下一首 → 封面的顺序阅读。

    togglePostExpansion() {

      if (!this.post || this.editingSignature) return;
      if (this.isPreviewSeries) {
        if (!this.post.seriesExpanded) {
          this.post.seriesExpanded = true;
          this.post.currentSeriesIndex = 0;
        } else if (this.post.currentSeriesIndex + 1 < this.previewSeriesPoems.length) {
          this.post.currentSeriesIndex += 1;
        } else {
          this.post.seriesExpanded = false;
          this.post.currentSeriesIndex = 0;
        }
        return;
      }
      this.post.isExpanded = !this.post.isExpanded;

    },



    // 标题输入处理

    onTitleInput(event) {

      if (!this.post) return;

      const value = event && event.detail ? (event.detail.value || '') : '';

      this.post = {

        ...this.post,

        title: value,

        editData: {

          ...(this.post.editData || {}),

          title: value

        }

      };

      const addVm = this.getAddPageVm();

      if (addVm) {

        if (typeof addVm.setData === 'function') {

          addVm.setData({ title: value });

        } else {

          addVm.title = value;

        }

        if (typeof addVm.scheduleWorkingDraftSave === 'function') {

          addVm.scheduleWorkingDraftSave();

        }

      }

    },



    onCreationChange(fields) {
      if (!this.post) return;
      const creationFields = { ...getCreationFields(this.post), ...fields };
      this.post = {
        ...this.post,
        ...creationFields,
        editData: { ...(this.post.editData || {}), ...creationFields }
      };
      const addVm = this.getAddPageVm();
      if (addVm) {
        if (typeof addVm.setData === 'function') addVm.setData(creationFields);
        else Object.assign(addVm, creationFields);
        if (typeof addVm.scheduleWorkingDraftSave === 'function') addVm.scheduleWorkingDraftSave();
      }
    },

    // 作者输入处理

    onAuthorInput(event) {

      if (!this.post) return;

      const value = event && event.detail ? (event.detail.value || '') : '';

      this.post = {

        ...this.post,

        author: value,

        editData: {

          ...(this.post.editData || {}),

          author: value

        }

      };

      const addVm = this.getAddPageVm();

      if (addVm) {

        if (typeof addVm.setData === 'function') {

          addVm.setData({ author: value });

        } else {

          addVm.author = value;

        }

        if (typeof addVm.scheduleWorkingDraftSave === 'function') {

          addVm.scheduleWorkingDraftSave();

        }

      }

    },



    initJoinActivityState() {

      const editData = this.post && this.post.editData ? this.post.editData : {};

      if (!editData || this.isLockedAdminActivityMode) {

        this.joinedActivityId = '';

        this.joinedActivityTitle = '';

        this.joinedActivityRangeText = '';

        this.syncJoinedActivityToAddPage();

        return;

      }



      this.joinedActivityId = editData.joinedActivityId || '';

      this.joinedActivityTitle = editData.joinedActivityTitle || editData.joinedActivityTitleSnapshot || '';

      this.joinedActivityRangeText = '';

      this.syncJoinedActivityToAddPage();



      if (this.joinedActivityId) {

        this.ensureJoinableActivitiesLoaded(false);

      }

    },



    formatActivityDate(input) {

      return formatDateYmd(input, '--');

    },



    formatActivityRange(startTime, endTime) {

      return formatActivityRangeUtil(startTime, endTime);

    },



    normalizeAllowUserSubmission(value, fallback = true) {

      if (value === undefined || value === null || value === '') return fallback;

      if (typeof value === 'boolean') return value;

      if (typeof value === 'number') return value !== 0;

      const normalized = String(value).trim().toLowerCase();

      if (['false', '0', 'off', 'no'].includes(normalized)) return false;

      if (['true', '1', 'on', 'yes'].includes(normalized)) return true;

      return fallback;

    },



    async ensureJoinableActivitiesLoaded(forceRefresh = false) {

      if (this.joinActivitiesLoading) return;

      if (this.joinActivitiesLoaded && !forceRefresh) return;



      this.joinActivitiesLoading = true;

      try {

        const result = await getRecentActivities({

          page: 0,

          pageSize: 50,

          scene: 'join',

          context: this,

          forceRefresh

        });

        const list = Array.isArray(result.activities) ? result.activities : [];

        this.joinableActivities = list.map(item => ({

          ...item,

          rangeText: this.formatActivityRange(item.startTime, item.endTime)

        })).filter(item => item && item._id && this.normalizeAllowUserSubmission(item.allowUserSubmission, true));

        this.joinActivitiesLoaded = true;



        if (this.joinedActivityId) {

          const matched = this.joinableActivities.find(item => item && item._id === this.joinedActivityId);

          if (matched) {

            this.joinedActivityTitle = matched.title || this.joinedActivityTitle;

            this.joinedActivityRangeText = matched.rangeText || '';

          } else {

            this.clearJoinedActivity();

          }

        }

      } catch (error) {

        console.error('【Preview】加载可参加活动失败:', error);

      } finally {

        this.joinActivitiesLoading = false;

      }

    },



    selectJoinedActivity(activity) {

      if (!activity || !activity._id) return;

      this.joinedActivityId = activity._id || '';

      this.joinedActivityTitle = activity.title || '';

      this.joinedActivityRangeText = activity.rangeText || this.formatActivityRange(activity.startTime, activity.endTime);

      this.syncJoinedActivityToAddPage();

    },



    toggleActivity(activity) {

      if (!activity || !activity._id) return;

      if (this.joinedActivityId === activity._id) {

        this.clearJoinedActivity();

        return;

      }

      this.selectJoinedActivity(activity);

    },



    clearJoinedActivity() {

      this.joinedActivityId = '';

      this.joinedActivityTitle = '';

      this.joinedActivityRangeText = '';

      this.syncJoinedActivityToAddPage();

    },



    syncJoinedActivityToAddPage() {

      try {

        const pages = getCurrentPages();

        const addPage = pages[pages.length - 2];

        const addVm = addPage && addPage.$vm ? addPage.$vm : null;

        if (!addVm) return;

        if (typeof addVm.setData === 'function') {

          addVm.setData({

            joinActivityEnabled: !!this.joinedActivityId,

            joinedActivityId: this.joinedActivityId || '',

            joinedActivityTitle: this.joinedActivityTitle || ''

          });

          if (typeof addVm.scheduleWorkingDraftSave === 'function') {

            addVm.scheduleWorkingDraftSave();

          }

          return;

        }

        addVm.joinActivityEnabled = !!this.joinedActivityId;

        addVm.joinedActivityId = this.joinedActivityId || '';

        addVm.joinedActivityTitle = this.joinedActivityTitle || '';

        if (typeof addVm.scheduleWorkingDraftSave === 'function') {

          addVm.scheduleWorkingDraftSave();

        }

      } catch (error) {

        console.warn('【Preview】同步活动选择到编辑页失败:', error);

      }

    },



    // 获取当前用户名

    getCurrentUserName() {

      try {

        const userInfo = getCurrentUser();

        return userInfo ? userInfo.nickName : '匿名用户';

      } catch (e) {

        return '匿名用户';

      }

    },

    goToPublish() {

      // 从发布页面获取数据并进行发布

      this.publishFromAddPage();

    },

    goBack() {

      // 返回编辑页面

      uni.navigateBack();

    },



    // 删除帖子

    deletePost() {

      uni.showModal({

        title: '确认删除',

        content: '确定要删除这个帖子吗？',

        confirmText: '删除',

        cancelText: '取消',

        confirmColor: '#ff4757',

        success: (res) => {

          if (res.confirm) {

            // 清除预览数据

            try {

              uni.removeStorageSync('preview_post');

            } catch (e) {

              console.error('清除预览数据失败:', e);

            }



            // 返回编辑页面

            uni.navigateBack();



            uni.showToast({

              title: '已删除',

              icon: 'success'

            });

          }

        }

      });

    },



    // 存草稿

    async saveDraft() {
      if (this._savingDraft) return;

      if (!this.post) {

        uni.showToast({

          title: '没有内容可保存',

          icon: 'none'

        });

        return;

      }



      this._savingDraft = true;
      try {
        const addVm = this.getAddPageVm();
        if (addVm && typeof addVm.saveDraft === 'function') {
          // 编辑页保存前已同步本地草稿，等云端返回后再允许下一次保存。
          return await addVm.saveDraft();
        }



        const editData = this.post.editData || {};

        const cloudDraftData = {

          ...editData,

          title: this.post.title || editData.title || '',

          author: this.post.author || editData.author || '',

          content: this.post.content || editData.content || '',

          imageList: Array.isArray(editData.imageList) ? editData.imageList : [],

          selectedTags: Array.isArray(editData.selectedTags) ? editData.selectedTags : [],

          highlightLines: Array.isArray(editData.highlightLines) ? editData.highlightLines : [],

          highlightSelectedLineIndices: Array.isArray(editData.highlightSelectedLineIndices) ? editData.highlightSelectedLineIndices : [],

          joinActivityEnabled: !!this.joinedActivityId,

          joinedActivityId: this.joinedActivityId || '',

          joinedActivityTitle: this.joinedActivityTitle || '',

          saveTime: Date.now()

        };

        uni.showLoading({ title: '保存中...' });

        try {
          await saveDraftApi(cloudDraftData, { context: this, pageTag: 'preview' });
        } finally {
          uni.hideLoading();
        }
        uni.showToast({ title: '草稿已保存', icon: 'success' });
      } catch (e) {
        console.error('保存草稿失败:', e);
        uni.showToast({ title: '保存失败', icon: 'none' });
      } finally {
        this._savingDraft = false;
      }

    },

    // 从发布页面获取数据并发布

    publishFromAddPage() {
      if (this._queueingPoem || this._checkingPoem) return;

      // 合成页没有写作页的正文字段，校验和提交都要使用预览时选好的诗歌。
      const editData = this.post?.editData;
      const fromExistingPosts = isSeriesFromSingles(editData);
      const pages = getCurrentPages();
      const addData = fromExistingPosts ? editData : pages[pages.length - 2]?.$vm;
      if (!addData) {
        uni.showToast({ title: '获取发布数据失败', icon: 'none' });
        return;
      }



      // 调试：输出addData的关键信息

      console.log('【preview】获取到的addData信息:', {

        hasAddData: !!addData,

        content: addData.content,

        imageList: addData.imageList,

        publishMode: addData.publishMode,

        isOriginal: addData.isOriginal,

        isSeries: addData.isSeries,

        selectedTags: addData.selectedTags,

        author: addData.author,

        highlightLines: addData.highlightLines,

        highlightSelectedLineIndices: addData.highlightSelectedLineIndices,

        isEditMode: addData.isEditMode,

        editingPostId: addData.editingPostId

      });



      const hasTitle = (addData.title && addData.title.trim()) || (this.post && this.post.title && this.post.title.trim());

      const hasSeriesBlocks = addData.isSeries && Array.isArray(addData.seriesBlocks) && addData.seriesBlocks.some(b => (b.content && b.content.trim()) || (b.subtitle && b.subtitle.trim()));

      const hasContent = (addData.content && addData.content.trim()) || hasSeriesBlocks;

      const hasImages = addData.imageList && Array.isArray(addData.imageList) && addData.imageList.length > 0;



      if (!hasTitle && !hasContent && !hasImages) {

        uni.showToast({

          title: '请至少上传图片或输入内容',

          icon: 'none'

        });

        return;

      }



      if (hasTitle && !hasContent) {

        uni.showToast({

          title: '请输入正文内容',

          icon: 'none'

        });

        return;

      }



      // 如果是非原创诗歌，必须填写作者

      if ((addData.publishMode === 'poem' || addData.isSeries) && !addData.isOriginal) {

        const hasAuthor = (addData.author && addData.author.trim()) || (this.post && this.post.author && this.post.author.trim());

        if (!hasAuthor) {

          uni.showToast({

            title: '非原创诗歌必须填写作者',

            icon: 'none'

          });

          return;

        }

      }



      // 合并预览页面的标题和作者数据与add页面的其他数据

      const isLockedAdminActivity = !!(addData.isActivityMode && addData.fromAdminActivity);

      const selectedJoinActivityId = this.joinedActivityId || addData.joinedActivityId || '';

      const selectedJoinActivityTitle = this.joinedActivityTitle || addData.joinedActivityTitle || '';

      const normalizedPublishMode = (addData.isSeries || addData.isPoem || addData.publishMode === 'poem') ? 'poem' : (addData.publishMode || 'normal');
      const normalizedIsSeries = !!addData.isSeries;
      const normalizedIsDiscussion = normalizedPublishMode === 'discussion' && !normalizedIsSeries;
      const normalizedIsPoem = normalizedPublishMode === 'poem' || normalizedIsSeries;
      const normalizedIsOriginal = normalizedIsPoem ? !!addData.isOriginal : false;

      const visibility = this.showPoemVisibility ? this.visibilitySelection.mode : undefined;
      // createSeriesFromSingles 按当前账号署名公开，不能忽略用户选择的可见范围。
      if (fromExistingPosts && (this.post.isAnonymous || (visibility && visibility !== 'public'))) {
        uni.showToast({ title: '组诗合成仅支持署名公开发布', icon: 'none' });
        return;
      }
      if (visibility === 'society' && (!this.selectedVisibilitySociety || this.post.isAnonymous)) {
        uni.showToast({ title: this.post.isAnonymous ? '诗社成员可见的作品须署名发布' : '请选择已加入的诗社', icon: 'none' });
        return;
      }
      const joinsPublicActivity = !visibility || visibility === 'public';



      const publishData = {

        // 合成数据是普通对象，写作页的 Vue 实例在生产模式下需从 $data 复制。
        ...(fromExistingPosts ? editData : addData.$data),

        title: addData.title || (this.post && this.post.title) || '',

        author: addData.author || (this.post && this.post.author) || '',

        content: addData.content || '', // 确保content字段存在

        imageList: addData.imageList || [], // 确保imageList字段存在

        // 预览页展示的颜色是最终确认值。显式带回发布数据，避免匿名确认后
        // 页面实例取值不完整时退回默认颜色。
        selectedBackgroundColor: addData.selectedBackgroundColor || this.post.backgroundColor || (this.post.editData && this.post.editData.selectedBackgroundColor) || '',

        selectedTextColor: addData.selectedTextColor || this.post.textColor || (this.post.editData && this.post.editData.selectedTextColor) || '#000000',

        publishMode: normalizedPublishMode,

        isPoem: normalizedIsPoem,

        isOriginal: normalizedIsOriginal,
        signatureLayout: normalizedIsOriginal && !this.post.isAnonymous ? this.post.signatureLayout : null,
        visibility,
        visibilitySocietyId: visibility === 'society' ? this.visibilitySelection.societyId : undefined,
        ...getCreationFields(addData),
        ...getPoemTypographyFields(addData),

        isDiscussion: normalizedIsDiscussion,

        isSeries: normalizedIsSeries,

        seriesBlocks: Array.isArray(addData.seriesBlocks) ? addData.seriesBlocks : [],

        // 添加匿名相关字段

        isAnonymous: this.post.isAnonymous || false,

        anonymousAuthorName: this.post.anonymousAuthorName || '匿名用户',

        // 保留编辑模式信息

        isEditMode: addData.isEditMode || false,

        editingPostId: addData.editingPostId || '',
        societyCallId: addData.societyCallId || '',
        seriesSourceMode: addData.seriesSourceMode || '',

        isActivityMode: !!addData.isActivityMode,

        activityId: isLockedAdminActivity ? (addData.activityId || '') : '',

        activityTitleSnapshot: isLockedAdminActivity ? (addData.activityTitle || addData.activityTitleSnapshot || '') : '',

        fromAdminActivity: isLockedAdminActivity,

        joinActivityId: isLockedAdminActivity || !joinsPublicActivity ? '' : selectedJoinActivityId,

        joinActivityTitleSnapshot: isLockedAdminActivity || !joinsPublicActivity ? '' : selectedJoinActivityTitle

      };

      // 讨论模式：补齐句子组与高光行，保证提交时不丢字段

      if (publishData.publishMode === 'discussion') {

        let discussionSentenceGroups = [];

        if (typeof addData.buildDiscussionSentenceGroups === 'function') {

          discussionSentenceGroups = addData.buildDiscussionSentenceGroups();

        } else if (Array.isArray(addData.sentenceGroups)) {

          discussionSentenceGroups = addData.sentenceGroups;

        }

        publishData.sentenceGroups = discussionSentenceGroups;

        publishData.discussionSentences = discussionSentenceGroups.map(g => ({

          sentences: Array.isArray(g.sentences) ? g.sentences : [],

          comment: (g.comment || '').trim()

        }));

        const mergedDiscussionHighlight = (addData.highlightLines && addData.highlightLines.length > 0)

          ? addData.highlightLines

          : (discussionSentenceGroups.length > 0

            ? discussionSentenceGroups.reduce((acc, g) => acc.concat(g.sentences || []), [])

            : []);

        if (!publishData.highlightLines || publishData.highlightLines.length === 0) {

          publishData.highlightLines = mergedDiscussionHighlight;

        }

      }

      // 组诗模式：聚合正文与高光

      if (publishData.isSeries) {

        const seriesHighlight = (addData.highlightLines && addData.highlightLines.length > 0)

          ? addData.highlightLines

          : publishData.seriesBlocks.reduce((acc, b) => {

              const h = (b.highlightSentence && b.highlightSentence.trim()) ||

                ((b.content || '').split(/\r?\n/).find(line => line && line.trim()) || '');

              if (h) acc.push(h);

              return acc;

            }, []);

        publishData.content = publishData.seriesBlocks

          .map(b => b.content || b.subtitle || '')

          .filter(Boolean)

          .join('\n\n');

        if (!publishData.highlightLines || publishData.highlightLines.length === 0) {

          publishData.highlightLines = seriesHighlight;

        }

      }



      console.log('【Preview】合并后的发布数据:', {

        ...publishData,

        isEditMode: publishData.isEditMode,

        editingPostId: publishData.editingPostId

      });



      // 执行发布逻辑

      if (typeof addData.flushWorkingDraft === 'function') addData.flushWorkingDraft();

      this._submittedDraftSessionId = addData.draftSessionId || '';

      this._submittedDraftRevision = addData.draftRevision || 0;

      this.executePublish(publishData);

    },



    // 执行发布逻辑

    async executePublish(addData) {
      if (this._checkingPoem || this._queueingPoem) return;
      if (!addData.__skipNewPoetConfirm) {
        this._publishOrigin = getCurrentPages().slice(-1)[0];
        if (!getActiveAccountId() && !await checkLoginOrPrompt({ content: '发帖前请先登录' })) return;
        this._publishUser = getActiveAccountId();
      }
      if (!this.isCurrentPublish()) return;
      this._checkingPoem = true;
      try {
        if (await this.shouldConfirmNewPoet(addData) || !this.isCurrentPublish()) return;
        if ((addData.publishMode === 'poem' || addData.isSeries) && !addData.isOriginal) {
          uni.showLoading({ title: '检测中...' });
          return await this.checkDuplicatePoem(addData);
        }
        return await this.proceedWithPublish(addData);
      } finally {
        this._checkingPoem = false;
      }
    },

    isCurrentPublish() {
      return !!this._publishUser && this._publishUser === getActiveAccountId() && this._publishOrigin === getCurrentPages().slice(-1)[0];
    },


    // 非原创诗歌：若诗人名字从未出现在非原创板块，弹窗确认

    async shouldConfirmNewPoet(addData) {

      const isNonOriginalPoem = (addData.publishMode === 'poem' || addData.isSeries) && !addData.isOriginal;

      if (!isNonOriginalPoem || addData.__skipNewPoetConfirm) return false;

      const author = String(addData.author || '').trim();

      if (!author) return false;

      uni.showLoading({ title: '检测中...' });

      let isNewPoet = false;

      try {

        const posts = await getMountainPoems({

          page: 0,

          pageSize: 1,

          filterByPoet: author,

          forceRefresh: true,

          silent: true,

          context: this

        });

        isNewPoet = !Array.isArray(posts) || posts.length === 0;

      } catch (error) {

        console.error('【Preview】检测诗人是否已存在失败:', error);

      }

      uni.hideLoading();

      if (!isNewPoet || !this.isCurrentPublish()) return false;

      this.pendingPublishData = addData;

      this.showNewPoetConfirm = true;

      return true;

    },



    confirmNewPoetPublish() {

      const pending = this.pendingPublishData;

      this.pendingPublishData = null;

      this.showNewPoetConfirm = false;

      if (!pending) return;

      this.executePublish({ ...pending, __skipNewPoetConfirm: true });

    },



    cancelNewPoetPublish() {

      this.pendingPublishData = null;

      this.showNewPoetConfirm = false;

    },



    // 检查重复诗歌

    checkDuplicatePoem(addData) {
      return checkDuplicatePoemApi(

        addData.title.trim(),

        addData.author.trim(),

        addData.isOriginal,

        { context: this, pageTag: 'preview' }

      ).then((result) => {

        uni.hideLoading();

        if (!this.isCurrentPublish()) return;
        if (result.isDuplicate) {

          return this.showDuplicateConfirmDialog(result.duplicateCount, addData);

        } else {

          return this.proceedWithPublish(addData);

        }

      }).catch((err) => {

        uni.hideLoading();

        console.error('检查重复失败:', err);

        uni.showToast({

          title: '网络错误，请重试',

          icon: 'none'

        });

      });

    },



    // 显示重复确认对话框

    async showDuplicateConfirmDialog(duplicateCount, addData) {
      const confirmed = await new Promise(resolve => {
        uni.showModal({
          title: '发现重复诗歌',
          content: `已有 ${duplicateCount} 篇相同的诗歌发布，是否继续发布？`,
          confirmText: '继续发布',
          cancelText: '取消发布',
          success: res => resolve(res.confirm),
          fail: () => resolve(false)
        });
      });
      if (confirmed) return this.proceedWithPublish(addData);
    },



    // 继续发布流程

    proceedWithPublish(addData) {
      if (!this.isCurrentPublish()) return;
      // 编辑、权限受限、投稿和合并已发布单诗仍由原流程处理，保留相应跳转和确认。
      if (addData.publishMode === 'poem' && !addData.isEditMode && !addData.societyCallId &&
          !addData.isActivityMode && !isSeriesFromSingles(addData) &&
          (!addData.visibility || addData.visibility === 'public')) {
        return this.submitToDatabase(addData, [], true);
      }

      uni.showLoading({

        title: '发布中...'

      });

      const hasImages = addData.imageList && Array.isArray(addData.imageList) && addData.imageList.length > 0;

      // 让 executePublish 保持防重状态，直到上传和提交都结束。
      return hasImages ? this.uploadImagesAndSubmit(addData) : this.submitTextOnly(addData);

    },



    // 上传图片并提交

    uploadImagesAndSubmit(addData) {

      const timestamp = new Date().getTime();

      const imageList = addData.imageList || [];



      if (!imageList || imageList.length === 0) {
        return this.submitToDatabase(addData, []);
      }



      console.log('【Preview】开始上传图片:', imageList.length + '张');

      console.log('【Preview】图片列表详情:', imageList);



      const uploadPromises = imageList.map((imageInfo, index) => {

        return new Promise((resolve, reject) => {

          // 如果是编辑模式且图片来自编辑（不需要重新上传），使用原始fileID

          if (addData.isEditMode && imageInfo.isFromEdit) {

            // 优先使用保存的原始fileID，如果没有则使用compressedPath/originalPath

            resolve({

              compressedUrl: imageInfo.originalFileID || imageInfo.compressedPath,

              originalUrl: imageInfo.originalOriginalFileID || imageInfo.originalPath

            });

            return;

          }



          const imageTimestamp = timestamp + index;

          const compressedCloudPath = `post_images/${imageTimestamp}_compressed.jpg`;



          console.log(`【Preview】准备上传第${index + 1}张图片:`, {

            compressedPath: imageInfo.compressedPath,

            originalPath: imageInfo.originalPath,

            needCompression: imageInfo.needCompression,

            isFromEdit: imageInfo.isFromEdit

          });



          // 使用兼容性上传方法

          this.uploadFile(compressedCloudPath, imageInfo.compressedPath)

            .then((compressedRes) => {

              console.log('压缩图上传成功:', compressedRes);

              console.log('压缩图fileID:', compressedRes.fileID);

              const compressedFileID = compressedRes.fileID;



              if (imageInfo.needCompression) {

                const originalCloudPath = `post_images/${imageTimestamp}_original.jpg`;

                return this.uploadFile(originalCloudPath, imageInfo.originalPath)

                  .then((originalRes) => {

                    console.log('原图上传成功:', originalRes);

                    console.log('原图fileID:', originalRes.fileID);

                    resolve({

                      compressedUrl: compressedFileID,

                      originalUrl: originalRes.fileID

                    });

                  });

              } else {

                resolve({

                  compressedUrl: compressedFileID,

                  originalUrl: compressedFileID

                });

              }

            })

            .catch(reject);

        });

      });



      return Promise.all(uploadPromises)

        .then((uploadResults) => {

          console.log('所有图片上传完成:', uploadResults);

          return this.submitToDatabase(addData, uploadResults);

        })

        .catch((err) => {

          console.error('上传失败:', err);

          this.publishFail(err);

        });

    },



    // 仅提交文本

    submitTextOnly(addData) {
      return this.submitToDatabase(addData, []);
    },



    // 提交到数据库

    submitToDatabase(addData, uploadResults, background = false) {

      // 检查是否是编辑模式

      const isEditMode = addData.isEditMode && addData.editingPostId;

      console.log('【Preview】提交到数据库，编辑模式检查:', {

        isEditMode: isEditMode,

        editingPostId: addData.editingPostId,

        addDataIsEditMode: addData.isEditMode

      });



      const discussionSentenceGroups = addData.publishMode === 'discussion'

        ? (addData.sentenceGroups || addData.discussionSentences || [])

        : [];

      const mergedDiscussionHighlight = (addData.highlightLines && addData.highlightLines.length > 0)

        ? addData.highlightLines

        : (Array.isArray(discussionSentenceGroups) && discussionSentenceGroups.length > 0

          ? discussionSentenceGroups.reduce((acc, g) => acc.concat(g.sentences || []), [])

          : []);

      const seriesBlocks = addData.isSeries && Array.isArray(addData.seriesBlocks)
        ? addData.seriesBlocks.filter(block => block && ((block.content || '').trim() || (block.subtitle || '').trim()))
        : [];

      const mergedSeriesContent = addData.isSeries

        ? seriesBlocks.map(b => b.content || b.subtitle || '').filter(value => value.trim()).join('\n\n')

        : '';

      const seriesHighlight = addData.isSeries

        ? ((addData.highlightLines && addData.highlightLines.length > 0)

            ? addData.highlightLines

            : seriesBlocks.reduce((acc, b) => {

                const h = (b.highlightSentence && b.highlightSentence.trim()) ||

                  ((b.content || '').split(/\r?\n/).find(line => line && line.trim()) || '');

                if (h) acc.push(h);

                return acc;

              }, []))

        : [];



      const isLockedAdminActivityMode = !!(addData.isActivityMode && addData.fromAdminActivity);

      this.lastSubmitActivityId = addData.activityId || addData.joinActivityId || '';

      const normalizedPublishMode = (addData.isSeries || addData.isPoem || addData.publishMode === 'poem') ? 'poem' : (addData.publishMode || 'normal');
      // 发布时至少有两首非空诗歌才标记为组诗，正文和高光仍从编辑分块中提取。
      const normalizedIsSeries = seriesBlocks.length > 1;
      const normalizedTitle = addData.title || (seriesBlocks.length === 1 ? seriesBlocks[0].subtitle : '') || '';
      const normalizedIsDiscussion = normalizedPublishMode === 'discussion' && !normalizedIsSeries;
      const normalizedIsPoem = normalizedPublishMode === 'poem' || normalizedIsSeries;
      const normalizedIsOriginal = normalizedIsPoem ? !!addData.isOriginal : false;
      const selectedBackgroundColor = addData.selectedBackgroundColor || (this.post && this.post.backgroundColor) || '';
      const selectedTextColor = addData.selectedTextColor || (this.post && this.post.textColor) || '#000000';



      if (!isEditMode && isSeriesFromSingles(addData)) {

        // 只选了一首已发布诗歌时直接打开原帖，无需创建组诗。
        if (seriesBlocks.length === 1) {
          this.publishSuccess({
            _id: seriesBlocks[0].postId || seriesBlocks[0].id,
            redirectToPostDetail: true
          });
          return;
        }

        const payload = {

          title: addData.title || '组诗',
          signatureLayout: addData.signatureLayout,
          ...getPoemTypographyFields(addData),

          blocks: seriesBlocks.map((block, order) => ({

            postId: block.postId || block.id || '',

            subtitle: block.subtitle || `第${order + 1}首`,

            order

          })).filter((block) => block.postId)

        };

        return cloudCall('createSeriesFromSingles', payload, { pageTag: 'preview', context: this }).then((res) => {

          const result = res && res.result ? res.result : res;

          if (result && result.code === 0 && result.postId) {

            this.publishSuccess({

              _id: result.postId,

              redirectToPostDetail: true

            });

            return;

          }

          throw new Error((result && result.msg) || '发布失败');

        }).catch((err) => {

          console.error('【Preview】发布已选诗歌组诗失败:', err);

          this.publishFail(err);

        });

      }

      if (isEditMode) {

        console.log('【Preview】进入编辑模式，准备更新帖子');



        // 确定作者信息

        let authorName = '';

        if (addData.publishMode === 'poem' || addData.isSeries) {

          if (addData.isOriginal) {

            const userInfo = getCurrentUser();

            const userNickName = userInfo ? userInfo.nickName : '匿名用户';

            authorName = addData.author && addData.author.trim() ? addData.author.trim() : userNickName;

          } else {

            authorName = addData.author && addData.author.trim() ? addData.author.trim() : '';

          }

        }



        const imageUrls = uploadResults.map((result) => result.compressedUrl).filter(url => url);

        const originalImageUrls = uploadResults.map((result) => result.originalUrl).filter(url => url);



        // 准备更新数据

        const updateData = {

          title: normalizedTitle,

          content: addData.isSeries ? mergedSeriesContent : addData.content,

          tags: addData.selectedTags || [],

          backgroundColor: selectedBackgroundColor,

          textColor: selectedTextColor,

          highlightSentence: (addData.highlightLines && addData.highlightLines.length > 0 ? addData.highlightLines[0] : ((addData.isSeries ? seriesHighlight[0] : mergedDiscussionHighlight[0]) || '')),

          highlightLines: addData.highlightLines && addData.highlightLines.length > 0 ? addData.highlightLines : (addData.isSeries ? seriesHighlight : mergedDiscussionHighlight),

          author: authorName,

          isAnonymous: this.post.isAnonymous || false,

          anonymousAuthorName: this.post.anonymousAuthorName || '匿名用户',

          fileIDs: imageUrls.length > 0 ? imageUrls : [],

          originalFileIDs: originalImageUrls.length > 0 ? originalImageUrls : (imageUrls.length > 0 ? imageUrls : []),

          publishMode: normalizedPublishMode,

          isPoem: normalizedIsPoem,

          isOriginal: normalizedIsOriginal,
          signatureLayout: addData.signatureLayout,
          ...getCreationFields(addData),
          ...getPoemTypographyFields(addData),

          isDiscussion: normalizedIsDiscussion,

          sentenceGroups: normalizedIsDiscussion ? discussionSentenceGroups : undefined,

          discussionSentences: normalizedIsDiscussion ? discussionSentenceGroups.map(g => ({

            sentences: g.sentences || [],

            comment: (g.comment || '').trim()

          })) : undefined,

          isSeries: normalizedIsSeries,

          seriesBlocks: normalizedIsSeries ? seriesBlocks : [],

          seriesBlockCount: normalizedIsSeries ? seriesBlocks.length : 0

        };



        if (!isLockedAdminActivityMode) {

          updateData.joinedActivityId = addData.joinActivityId || '';

          updateData.joinedActivityTitleSnapshot = addData.joinActivityTitleSnapshot || '';

        }



        console.log('【Preview】准备更新帖子，数据:', {

          postId: addData.editingPostId,

          updateData: updateData

        });



        // 调用更新接口

        return updatePostContent(addData.editingPostId, { data: updateData }, { context: this, pageTag: 'preview' }).then(() => {

          this.publishSuccess({

            _id: addData.editingPostId

          });

        }).catch((err) => {

          console.error('【Preview】更新帖子失败:', err);

          this.publishFail(err);

        });

      }



      // 如果不是编辑模式，创建新帖子

      console.log('【Preview】非编辑模式，准备创建新帖子');



      // 确定作者信息

      let authorName = '';

      if (addData.publishMode === 'poem' || addData.isSeries) {

        if (addData.isOriginal) {

          const userInfo = getCurrentUser();

          const userNickName = userInfo ? userInfo.nickName : '匿名用户';

          authorName = addData.author && addData.author.trim() ? addData.author.trim() : userNickName;

        } else {

          authorName = addData.author && addData.author.trim() ? addData.author.trim() : '';

        }

      }



      // 准备提交数据

      const postData = {

        title: normalizedTitle,

        content: addData.isSeries ? mergedSeriesContent : addData.content,

        createTime: new Date(),

        votes: 0,

        publishMode: normalizedPublishMode,

        isPoem: normalizedIsPoem,

        isSeries: normalizedIsSeries,

        isOriginal: normalizedIsOriginal,

        isDiscussion: normalizedIsDiscussion,
        ...getCreationFields(addData),
        ...getPoemTypographyFields(addData),

        author: authorName,

        tags: addData.selectedTags || [],

        backgroundColor: selectedBackgroundColor,

        textColor: selectedTextColor,

        // 匿名发帖相关字段

        isAnonymous: this.post.isAnonymous || false,

        anonymousAuthorName: this.post.anonymousAuthorName || '匿名用户',

        realAuthorOpenid: this.post.isAnonymous ? getActiveAccountId() : null

      };

      if (addData.publishMode === 'discussion' && Array.isArray(discussionSentenceGroups)) {

        postData.sentenceGroups = discussionSentenceGroups;

        postData.discussionSentences = discussionSentenceGroups.map(g => ({

          sentences: g.sentences || [],

          comment: (g.comment || '').trim()

        }));

        if (!postData.highlightLines || postData.highlightLines.length === 0) {

          postData.highlightLines = mergedDiscussionHighlight;

        }

        if (!postData.highlightSentence && mergedDiscussionHighlight.length > 0) {

          postData.highlightSentence = mergedDiscussionHighlight[0];

        }

      }

      if (normalizedIsSeries) {

        postData.seriesBlocks = seriesBlocks;

        postData.seriesBlockCount = seriesBlocks.length;

        const seriesLines = seriesHighlight;

        if (!postData.highlightLines || postData.highlightLines.length === 0) {

          postData.highlightLines = seriesLines;

        }

        if (!postData.highlightSentence && seriesLines.length > 0) {

          postData.highlightSentence = seriesLines[0];

        }

      }



      if (uploadResults.length > 0) {

        const imageUrls = uploadResults.map((result) => result.compressedUrl);

        const originalImageUrls = uploadResults.map((result) => result.originalUrl);



        postData.imageUrl = imageUrls[0];

        postData.imageUrls = imageUrls;

        postData.originalImageUrl = originalImageUrls[0];

        postData.originalImageUrls = originalImageUrls;

      }



      // 调用云函数提交数据

      const payload = {
        signatureLayout: addData.signatureLayout,
        ...getCreationFields(addData),
        ...getPoemTypographyFields(addData),
        ...(addData.visibility ? { visibility: addData.visibility } : {}),
        ...(addData.visibilitySocietyId ? { visibilitySocietyId: addData.visibilitySocietyId } : {}),

        title: normalizedTitle,

        content: addData.isSeries ? mergedSeriesContent : addData.content,

        fileIDs: uploadResults.map(r => r.compressedUrl).filter(url => url),

        originalFileIDs: uploadResults.map(r => r.originalUrl).filter(url => url),

        publishMode: normalizedPublishMode,

        isPoem: normalizedIsPoem,

        isOriginal: normalizedIsOriginal,

        isDiscussion: normalizedIsDiscussion,

        isSeries: normalizedIsSeries,

        seriesBlocks: normalizedIsSeries ? seriesBlocks : [],

        author: addData.author,

        tags: addData.selectedTags || [],

        activityId: addData.activityId || '',

        activityTitleSnapshot: addData.activityTitleSnapshot || '',

        joinActivityId: addData.joinActivityId || '',

        joinActivityTitleSnapshot: addData.joinActivityTitleSnapshot || '',

        // 添加颜色信息

        backgroundColor: selectedBackgroundColor,

        textColor: selectedTextColor,

        // 添加高光行信息

        highlightLines: (addData.highlightLines && addData.highlightLines.length > 0) ? addData.highlightLines : (addData.isSeries ? seriesHighlight : mergedDiscussionHighlight),

        sentenceGroups: addData.publishMode === 'discussion' ? discussionSentenceGroups : [],

        discussionSentences: addData.publishMode === 'discussion' ? discussionSentenceGroups.map(g => ({

          sentences: g.sentences || [],

          comment: (g.comment || '').trim()

        })) : [],

        // 添加匿名发帖相关参数

        isAnonymous: this.post.isAnonymous || false,

        anonymousAuthorName: this.post.anonymousAuthorName || '匿名用户',

        realAuthorOpenid: this.post.isAnonymous ? getActiveAccountId() : null

      };
      if (background) return this.queuePublicPoem(payload, addData.imageList || []);
      return contentAudit(payload, { pageTag: 'preview', context: this }).then((result) => {

        const ok = result.code === 0 || result.success === true;

        if (ok) {

          this.publishSuccess({

            _id: result.postId,
            redirectToPostDetail: ['self', 'society'].includes(addData.visibility)

          });

        } else {

          console.error('【Preview】contentCheck 返回失败:', result);

          this.publishFail(new Error(result.msg || result.message || '云函数返回失败'));

        }

      }).catch((err) => {

        console.error('数据库提交失败:', err);

        this.publishFail(err);

      });

    },



    async queuePublicPoem(payload, images) {
      if (this._queueingPoem) return;
      const user = getActiveAccountId();
      if (!user) return uni.showToast({ title: '请先登录', icon: 'none' });
      const origin = getCurrentPages().slice(-1)[0];
      const sessionId = this._submittedDraftSessionId;
      const revision = this._submittedDraftRevision;
      this._queueingPoem = true;
      try {
        await queuePoem(payload, images, sessionId && sessionId + ':' + revision);
      } catch (error) {
        this._queueingPoem = false;
        if (getCurrentPages().slice(-1)[0] === origin) {
          uni.showToast({ title: '未能在本机保存作品，请检查存储后重试', icon: 'none' });
        }
        return;
      }
      if (user !== getActiveAccountId()) {
        this._queueingPoem = false;
        return;
      }
      this.finishDraftSession(sessionId, revision);
      if (getCurrentPages().slice(-1)[0] !== origin) return;
      try { uni.setStorageSync('revealPoemOutbox', user); } catch (_) {}
      uni.switchTab({ url: '/pages/index/index', fail: () => uni.reLaunch({ url: '/pages/index/index' }) });
    },

    // 发布成功

    publishSuccess(res) {

      uni.hideLoading();



      // 检查是否是编辑模式（从addData获取）

      const addVm = this.getAddPageVm();

      const editData = (this.post && this.post.editData) || {};

      const sourceData = addVm || editData;

      const isEditMode = !!(sourceData.isEditMode && sourceData.editingPostId);

      const isActivityMode = !!sourceData.isActivityMode;

      const fromAdminActivity = !!sourceData.fromAdminActivity;

      const societyCallId = sourceData.societyCallId || editData.societyCallId || '';

      const sessionId = this._submittedDraftSessionId || editData.draftSessionId || (addVm && addVm.draftSessionId) || '';

      const revision = this._submittedDraftRevision ?? editData.draftRevision ?? (addVm && addVm.draftRevision) ?? 0;

      this.finishDraftSession(sessionId, revision);
      this.finishPublishNavigation(res, { isEditMode, isActivityMode, fromAdminActivity, societyCallId });
    },

    finishDraftSession(sessionId, revision) {
      const addVm = this.getAddPageVm();
      // 后台任务已持久化或前台提交成功，避免退回时重存同一份草稿。
      try {

        if (sessionId) {

          // 同一份待发布内容可能已在新页面恢复；继续输入后的新版本应保留。
          const editors = new Set([addVm, ...getCurrentPages().map(page => page.$vm)]);

          for (const editor of editors) {

            if (!editor || typeof editor.syncWorkingDraftSession !== 'function') continue;

            if (editor.syncWorkingDraftSession() !== sessionId) continue;

            if (editor.draftRevision > revision) continue;

            editor.isPublished = true;

            editor.clearDraft({ resetForm: true, sessionId, revision });

          }

          clearPublishDraftStorage(sessionId, revision);

        } else {

          uni.removeStorageSync('preview_post');

        }

      } catch (e) {

        console.error('清除草稿失败:', e);

      }



    },

    finishPublishNavigation(res, { isEditMode, isActivityMode, fromAdminActivity, societyCallId }) {
      const successMessage = isEditMode ? '编辑成功！' : '发布成功！';

      uni.showToast({

        title: successMessage

      });



      // 触发全局事件，通知所有页面刷新缓存

      try {

        if (isEditMode) {

          // 编辑模式：发送帖子更新事件

          emitPostUpdated(res._id);

          console.log('【Preview】已触发 POST_UPDATED 事件');

        } else {

          // 创建模式：发送帖子创建事件

          emitPostCreated(); // 触发新帖子创建事件，刷新所有相关缓存

          console.log('【Preview】已触发 POST_CREATED 事件');

        }

      } catch (e) {

        console.error('触发事件失败:', e);

      }



      // 设置各页面需要刷新标记（备用机制）

      try {

        uni.setStorageSync('shouldRefreshIndex', true);

        uni.setStorageSync('shouldRefreshProfile', true);

        uni.setStorageSync('shouldRefreshPoem', true);

        uni.setStorageSync('shouldRefreshMountain', true);

        if (this.lastSubmitActivityId) {

          uni.setStorageSync('shouldRefreshActivityList', true);

          uni.setStorageSync('shouldRefreshActivityDetailId', this.lastSubmitActivityId);

        }

        if (isActivityMode && fromAdminActivity) {

          uni.setStorageSync('shouldRefreshAdminActivityPosts', true);

        }

      } catch (e) {

        console.error('设置刷新标记失败:', e);

      }



      if (societyCallId && !isEditMode) {
        this.completeSocietySubmission(societyCallId, res && res._id);
        return;
      }

      if (isActivityMode && fromAdminActivity) {

        uni.navigateBack({

          delta: 2,

          fail: () => {

            uni.navigateBack({

              delta: 1,

              fail: () => {

                uni.reLaunch({

                  url: '/pages-admin/activity-management/activity-management'

                });

              }

            });

          }

        });

        return;

      }



      // 返回首页

      if (res && res.redirectToPostDetail && res._id) {

        uni.redirectTo({

          url: `/pages/post-detail/post-detail?id=${res._id}`,

          fail: () => {

            uni.navigateTo({

              url: `/pages/post-detail/post-detail?id=${res._id}`

            });

          }

        });

        return;

      }

      uni.switchTab({

        url: '/pages/index/index'

      });

    },

    async completeSocietySubmission(callId, postId) {
      const result = await submitPublishedPoemToSociety(callId, postId, this);
      if (result.submitted) {
        uni.showToast({ title: '投稿成功', icon: 'success' });
      } else {
        await new Promise(resolve => uni.showModal({ title: '投稿未完成', content: `诗歌已发表，投稿未完成：${result.error && result.error.message || '请返回征稿页重试'}`, showCancel: false, success: resolve, fail: resolve }));
      }
      uni.navigateBack({ delta: 2 });
    },



    // 发布失败

    publishFail(err) {

      uni.hideLoading();

      if (err && err.result && err.result.reviewQueued) {
        uni.showModal({
          title: '已提交审核',
          content: '您发布的内容已进入人工审核，通过后将自动发布',
          showCancel: false,
          confirmText: '知道了'
        });
        return;
      }

      console.error('发布失败:', err);



      let errorMessage = '发布失败';

      if (err && err.message) {

        errorMessage = `发布失败: ${err.message}`;

      } else if (err && err.errMsg) {

        errorMessage = `发布失败: ${err.errMsg}`;

      }



      uni.showModal({

        title: '发布失败',

        content: errorMessage,

        showCancel: false,

        confirmText: '确定'

      });

    },



    // 匿名发布

    publishAnonymously() {
      if (this._queueingPoem || this._checkingPoem) return;
      if (isSeriesFromSingles(this.post?.editData)) {
        uni.showToast({ title: '组诗合成暂不支持匿名发布', icon: 'none' });
        return;
      }
      if (this.showPoemVisibility && this.visibilitySelection.mode === 'society') {
        uni.showToast({ title: '诗社成员可见的作品须署名发布', icon: 'none' });
        return;
      }

      if (this.post && this.post.editData && this.post.editData.isActivityMode) {

        uni.showToast({

          title: 'Activity posts cannot be anonymous',

          icon: 'none'

        });

        return;

      }

      uni.showModal({

        title: '匿名发布',

        content: '确定要匿名发布这个帖子吗？匿名帖子将不会显示您的真实身份。',

        confirmText: '匿名发布',

        cancelText: '取消',

        confirmColor: '#ff6b6b',

        success: (res) => {

          if (res.confirm && !this._queueingPoem && !this._checkingPoem) {

            // 设置匿名标记

            this.post.isAnonymous = true;

            this.post.anonymousAuthorName = '匿名用户';



            // 执行发布逻辑

            this.publishFromAddPage();

          }

        }

      });

    },



    // 兼容性文件上传方法（使用与profile-edit相同的健壮实现）

    async uploadFile(cloudPath, filePath) {

      return uploadPreviewFile(this, cloudPath, filePath);

    },



    // 通过云函数上传（作为最终的回退方案，且只包含 plus.io，不再尝试 getFileSystemManager）

    uploadFileViaCloudFunction(cloudPath, filePath) {

      return uploadPreviewFileViaCloudFunction(this, cloudPath, filePath);

    }

  }

};

</script>



<style>
.discussion-preview-group + .discussion-preview-group { margin-top: 28rpx; }
.discussion-preview-quote { padding: 24rpx; border-radius: 16rpx; background: var(--app-input-bg, #e8e8e8); }
.discussion-preview-quote + view { margin-top: 20rpx; }

page {

  background: var(--app-page-bg, #fff);

}

.preview-page {

  background: var(--app-page-bg, #fff);

  color: var(--app-primary-text, #111);

}

.preview-page--dark {

  background: #0f1115;

  color: #f4f1ea;

}

.preview-input-placeholder {

  color: var(--app-input-placeholder, #999) !important;

}

.preview-page--dark .preview-input-placeholder {

  color: #737c89 !important;

}

/* 诗歌内容使用汇文明朝字体，其他地方使用系统默认字体 */



.white-bg {

  background: var(--app-page-bg, #fff);

  min-height: 100vh;

  position: relative;

  padding-bottom: 0; /* 确保没有底部padding影响固定按钮 */

}



.square-mode-container {

  padding: 40rpx;

  margin-bottom: 0; /* 移除margin-bottom，让固定按钮真正固定 */

  padding-top: 180rpx; /* 增加顶部边距，让内容整体下移 */

  padding-bottom: calc(200rpx + env(safe-area-inset-bottom)); /* 为固定工具栏留出滚动空间 */

}



/* 底部按钮组 */

.preview-page .bottom-buttons {

  position: fixed !important;

  bottom: 0 !important;

  left: 0 !important;

  right: 0 !important;

  background: var(--app-fixed-bar-bg, #fff) !important;

  padding: 30rpx 20rpx calc(10rpx + env(safe-area-inset-bottom)) 20rpx !important;

  display: flex !important;

  justify-content: space-between !important;

  align-items: center !important;

  z-index: 9999 !important; /* 提高z-index确保在所有元素之上 */

  border-top: none !important; /* 强制移除上边框 */

  box-shadow: 0 -2rpx 10rpx rgba(0, 0, 0, 0.1) !important; /* 添加阴影效果 */

}



.bottom-buttons {

  position: fixed;

  bottom: 0;

  left: 0;

  right: 0;

  background: var(--app-fixed-bar-bg, #fff);

  padding: 30rpx 20rpx calc(80rpx + env(safe-area-inset-bottom)) 20rpx;

  display: flex;

  justify-content: space-between;

  align-items: center;

  z-index: 9999; /* 提高z-index确保在所有元素之上 */

  border-top: none !important; /* 强制移除上边框 */

  box-shadow: 0 -2rpx 10rpx rgba(0, 0, 0, 0.1); /* 添加阴影效果 */

}



.button-item {

  display: flex;

  align-items: center;

  justify-content: center;

  padding: 15rpx;

  flex: 1;

  transition: all 0.2s ease;

}



.button-item:active {

  transform: scale(0.9);

  opacity: 0.8;

}



.bottom-buttons .button-item {

  width: 120rpx;

  height: 120rpx;

  flex: 1;

  display: flex;

  align-items: center;

  justify-content: center;

  padding: 10rpx;

}



.bottom-buttons .button-icon {

  width: 90rpx;

  height: 90rpx;

  filter: var(--app-add-action-icon-filter, none);

  opacity: var(--app-add-action-icon-opacity, 1);

}

.preview-page--dark .bottom-buttons {

  background: #0f1115 !important;

  box-shadow: 0 -8rpx 24rpx rgba(0, 0, 0, 0.35) !important;

}

.preview-page--dark .button-icon {

  filter: brightness(0) invert(1);

  opacity: 0.92;

}

.empty-state { text-align: center; padding: 100rpx 0; color: var(--app-muted-text, #999); }

.empty-text { font-size: 32rpx; color: var(--app-secondary-text, #666); }

.post-item-wrapper { border-radius: 40rpx; overflow: hidden; border: var(--app-surface-border-line, 1rpx solid #e9ecef); box-shadow: 0 12rpx 15rpx rgba(0,0,0,0.20); transition: transform .3s ease; }

.post-item-wrapper:active { transform: scale(0.98); }

.post-content-navigator { display: block; cursor: pointer; }

.post-item { padding: 40rpx 50rpx; position: relative; }

.post-content { font-size: 32rpx; line-height: 1.6; margin: 30rpx 0; width: 100%; }

/* 折叠态：多端兼容的三行裁切 */

.post-content.collapsed {

  display: -webkit-box;

  -webkit-box-orient: vertical;

  -webkit-line-clamp: 3;

  overflow: hidden;

  text-overflow: ellipsis;

}

.post-content.expanded { display: block; overflow: visible; }

.preview-series-subtitle { margin-top: 30rpx; font-size: 30rpx; font-weight: 600; white-space: pre-wrap; }
.preview-series-pagination {
  margin: 0 auto 10rpx;
  padding: 0;
  background: transparent;
  border: none;
  color: var(--app-secondary-text, #333);
  font-size: 24rpx;
  text-align: center;
  width: fit-content;
  align-self: center;
  font-weight: 500;
}




/* 标题输入区域样式 */

.activity-mode-banner {

  margin-bottom: 24rpx;

  padding: 16rpx 18rpx;

  border-radius: 12rpx;

  background: var(--app-subtle-surface-bg, #f3f7ff);

  border: 1rpx solid var(--app-border-color, #d6e4ff);

}



.activity-mode-label {

  font-size: 24rpx;

  color: var(--app-secondary-text, #4f5f7f);

}



.activity-mode-title {

  font-size: 24rpx;

  color: var(--app-primary-text, #1d2d4d);

  font-weight: 600;

}



.title-input-section {

  margin-top: 30rpx;

  padding: 0 20rpx;

}



.title-input-wrapper {

  background: transparent;

  border-bottom: 2rpx solid var(--app-primary-text, #333);

  padding: 0 0 0rpx 0;

  position: relative;

  width: 80%;

  margin-right: auto;

}



.title-input {

  width: 100%;

  height: 60rpx;

  border: none;

  font-size: 28rpx;

  background: transparent;

  outline: none;

  color: var(--app-primary-text, #333);

  line-height: 1;

}



.title-input:focus {

  border-bottom: none;

}



/* 作者输入区域样式 */

.author-input-section {

  margin-top: 40rpx;

  padding: 0 20rpx;

}

.creation-input-section {
  margin-top: 40rpx;
  padding: 0 20rpx;
}

.creation-input-wrapper,
.poem-visibility {
  width: 45%;
  margin-left: auto;
}

.creation-input-section + .join-activity-section {
  margin-top: 80rpx;
}



.author-input-wrapper {

  background: transparent;

  border-bottom: 2rpx solid var(--app-primary-text, #333);

  padding: 0 0 8rpx 0;

  position: relative;

  width: 80%;

  margin-right: auto;

}



.author-input {

  width: 100%;

  height: 60rpx;

  border: none;

  font-size: 28rpx;

  background: transparent;

  outline: none;

  color: var(--app-primary-text, #333);

  line-height: 1;

}



.author-input:focus {

  border-bottom: none;

}



.join-activity-section {

  margin-top: 36rpx;

  padding: 0 20rpx;

}



.join-activity-buttons {

  display: flex;

  flex-wrap: wrap;

  gap: 20rpx;

}



.activity-btn {

  padding: 16rpx 32rpx;

  border-radius: 12rpx;

  border: 2rpx solid var(--app-border-color, #999);

  background: var(--app-surface-bg, #fff);

  transition: all 0.3s ease;

}



.activity-btn.selected {

  background: var(--app-subtle-surface-bg, #e0e0e0);

  border-color: var(--app-border-color, #999);

}



.activity-btn-text {

  font-size: 28rpx;

  color: var(--app-primary-text, #333);

  line-height: 1.4;

}



/* 适配从发布页浮动按钮的层级 */

.preview-meta-section {

  margin: 32rpx 20rpx 0;

  display: flex;

  flex-direction: column;

  gap: 20rpx;

}

.poem-visibility {
  text-align: right;
}

.poem-visibility-option {
  position: relative;
  display: flex;
  flex-direction: row-reverse;
  align-items: center;
  gap: 16rpx;
  min-height: 68rpx;
  font-size: 24rpx;
  color: var(--app-primary-text, #333);
}

.poem-visibility-radio {
  position: absolute;
  inset: 0;
  z-index: 1;
  opacity: 0;
}

.poem-visibility-checkbox {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 34rpx;
  height: 34rpx;
  box-sizing: border-box;
  border: 2rpx solid var(--app-muted-text, #999);
  border-radius: 6rpx;
}

.poem-visibility-option:focus-within .poem-visibility-checkbox {
  outline: 2rpx solid var(--app-primary-text, #333);
  outline-offset: 4rpx;
}

.poem-visibility-checkbox.is-checked {
  border-color: var(--app-primary-text, #333);
  background: var(--app-primary-text, #333);
  color: var(--app-page-bg, #fff);
}

.poem-visibility-checkbox.is-checked::after {
  content: '';
  width: 8rpx;
  height: 15rpx;
  border: solid currentColor;
  border-width: 0 3rpx 3rpx 0;
  transform: translateY(-2rpx) rotate(45deg);
}

.poem-visibility-extra {
  margin-top: 12rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid var(--app-border-color, #eceef2);
}

.poem-visibility-picker {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12rpx;
  min-height: 72rpx;
  margin-bottom: 8rpx;
  padding: 0 16rpx;
  border-radius: 12rpx;
  color: var(--app-primary-text, #333);
  background: var(--app-subtle-surface-bg, #f4f4f4);
  font-size: 24rpx;
}



.preview-meta-card {

  padding: 24rpx 28rpx;

  border-radius: 24rpx;

  background: var(--app-surface-bg, #f7f8fa);

  border: 1rpx solid var(--app-border-color, #eceef2);

}



.preview-meta-label {

  display: block;

  font-size: 22rpx;

  color: var(--app-muted-text, #8b9098);

  margin-bottom: 12rpx;

}



.preview-meta-value,

.preview-meta-line,

.preview-series-title,

.preview-series-content {

  display: block;

  color: var(--app-secondary-text, #1f2329);

  line-height: 1.6;

}



.preview-meta-tags {

  display: flex;

  flex-wrap: wrap;

  gap: 12rpx;

}



.preview-meta-tag {

  padding: 6rpx 18rpx;

  border-radius: 999rpx;

  background: var(--app-subtle-surface-bg, #fff);

  color: var(--app-secondary-text, #445);

  font-size: 24rpx;

}



.preview-series-item + .preview-series-item {

  margin-top: 16rpx;

  padding-top: 16rpx;

  border-top: 1rpx solid var(--app-border-color, #e7e9ee);

}



.preview-series-title {

  font-weight: 600;

  margin-bottom: 8rpx;

}



.preview-page { position: relative; z-index: 1; }



/* 诗歌帖子的样式（与poem-square完全一致） */

.post-item-wrapper {

  width: calc(100% - 80rpx); /* 响应式宽度：屏幕宽度减去左右各40rpx边距 */

  margin-left: 40rpx; /* 左边距 */

  margin-right: 40rpx; /* 右边距 */

  border-radius: 30rpx; /* 15px * 2 */

  margin-bottom: 40rpx; /* 减少间距，让卡片更紧凑 */

  overflow: hidden;

  box-shadow: 0 8rpx 8rpx rgba(0, 0, 0, 0.25); /* 0px 4px 4px * 2 */

  transition: transform .3s ease;

  border: none;

  position: relative; /* 为卷边效果添加定位 */

}

.post-item-wrapper:active { transform: scale(0.98); }

.post-content-navigator { display: block; }

.post-item { padding: 30rpx 60rpx 30rpx 80rpx; position: relative; } /* 进一步减少上下padding，文字往左移动 */



/* Typography inspired by poem.css */

.post-content {

  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;

  font-style: normal;

  font-weight: 500;

  font-size: 28rpx; /* 调小字体：14px * 2 */

  line-height: 38rpx; /* 调整行距：19px * 2 */

  margin: 30rpx 0;

  width: 100%;

  color: #FFFFFF;

}



/* 文字颜色现在通过内联样式动态设置 */

/* 折叠态：当没有高光行时显示前三行，有高光行时显示高光行 */

.post-content.collapsed {

  overflow: hidden;

  text-overflow: ellipsis;

}



/* 当没有高光行时，使用三行裁切 */

.post-content.collapsed.no-highlight {

  display: -webkit-box;

  -webkit-box-orient: vertical;

  -webkit-line-clamp: 3;

}

.post-content.expanded { display: block; overflow: visible; }

.comment-emoji{ font-size: 40rpx; }

.comment-icon { width: 60rpx; height: 60rpx; }

.vote-section { display: flex; justify-content: space-between; align-items: center; padding: 25rpx 50rpx; }

.actions-left { flex: 1; display: flex; align-items: center; gap: 20rpx; }

.button-group { display: flex; align-items: center; gap: 30rpx; }

.comment-count { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; }

.vote-count { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; border-radius: 20rpx; background: rgba(255,255,255,.9); box-shadow: 0 2rpx 8rpx rgba(0,0,0,.1); }

.comment-icon { width: 60rpx; height: 60rpx; }

.like-icon { width: 60rpx; height: 60rpx; margin-top: 5px; }



.post-item-wrapper.preview-poem { width: 100%; margin: 0 auto 40rpx; }
/* 首页单列诗卡两侧各留 100rpx，预览页容器已有 40rpx。 */
.post-item-wrapper.preview-poem--signed { width: calc(100% - 120rpx); }
.post-item-wrapper.preview-poem--editing { overflow: visible; }
.post-item-wrapper.preview-poem:active { transform: none; }
.signature-tools {
  width: 100%;
  margin: 0 auto 32rpx;
  color: var(--app-post-title-color, #222);
  font-family: 'Huiwen-mincho', '汇文明朝', serif;
  font-size: 28rpx;
}
.signature-tabs, .signature-actions, .signature-views {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.signature-views { padding: 6rpx; background: rgba(128,128,128,.12); border-radius: 16rpx; }
.signature-tab { padding: 14rpx 22rpx; border-radius: 12rpx; }
.signature-tab.selected { background: var(--app-surface-bg, #fff); box-shadow: 0 2rpx 8rpx rgba(0,0,0,.09); }
.signature-actions { gap: 26rpx; }
.signature-edit, .signature-reset, .signature-switch { color: #28705c; padding: 16rpx 0; }
.signature-reset, .signature-switch { color: var(--app-secondary-text, #555); font-size: 26rpx; }
.preview-page--dark .signature-tools { color: #eee; }
.preview-page--dark .signature-tab.selected { background: #424644; }
.preview-page--dark .signature-edit { color: #8cc9b9; }

.post-item-wrapper.normal-mode {

  background: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));

  margin-bottom: 20rpx;

  padding: 0;

  box-shadow: none;

  border-radius: 0;

  border-bottom: var(--app-post-wrapper-divider, 1rpx solid #f0f0f0);

}



.author-info-outside {

  display: flex;

  align-items: center;

  padding: 20rpx 40rpx 10rpx 40rpx;

  background: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));

}



.author-info-outside .author-avatar {

  width: 60rpx;

  height: 60rpx;

  border-radius: 50%;

  margin-right: 15rpx;

  background-color: var(--app-subtle-surface-bg, #f5f5f5);

}



.author-info-outside .author-name {

  font-size: 28rpx;

  color: var(--app-post-author-color, #333);

  font-weight: 500;

}



.post-item {

  width: 100%;

  background: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));

  box-shadow: none;

  box-sizing: border-box;

  padding: 20rpx 40rpx 30rpx 40rpx;

}



.post-title {

  font-size: 36rpx;

  font-weight: bold;

  color: var(--app-post-title-color, #333333);

  margin-bottom: 15rpx;

  line-height: 1.4;

  word-break: break-word;

  overflow: hidden;

  text-overflow: ellipsis;

  display: -webkit-box;

  -webkit-line-clamp: 2;

  line-clamp: 2;

  -webkit-box-orient: vertical;

}



.poem-author {

  font-size: 32rpx;

  color: var(--app-primary-text, #000);

  text-align: center;

  margin: 5rpx 0 15rpx 0;

  letter-spacing: 2rpx;

}



.post-content {

  font-size: 28rpx;

  color: var(--app-post-content-color, #666666);

  line-height: 1.6;

  margin-top: 15rpx;

  word-break: break-word;

  overflow: hidden;

  text-overflow: ellipsis;

  display: -webkit-box;

  -webkit-line-clamp: 3;

  line-clamp: 3;

  -webkit-box-orient: vertical;

}



.vote-section {

  display: flex;

  justify-content: space-between;

  align-items: center;

  margin-top: -8rpx;

  padding: 0 60rpx 0 60rpx;

}



.actions-left {

  display: flex;

  align-items: center;

}



.button-group {

  display: flex;

  align-items: center;

}



.comment-count {

  display: flex;

  align-items: center;

  font-size: 28rpx;

  color: var(--app-post-action-color, #999);

  margin-left: 10rpx;

  transition: color 0.2s ease;

}



.action-emoji {

  font-size: 28rpx;

  margin-right: 8rpx;

}



.action-text {

  font-size: 28rpx;

  color: inherit;

}



.like-icon-container {

  display: flex;

  align-items: center;

  justify-content: center;

  padding: 8rpx;

  border-radius: 8rpx;

  margin-left: 20rpx;

  transition: all 0.2s ease;

}



.like-icon-container:active {

  transform: scale(0.95);

}



.like-icon {

  width: 48rpx;

  height: 48rpx;

}



.vote-count {

  display: flex;

  align-items: center;

  font-size: 28rpx;

  color: var(--app-post-action-color, #999);

  margin-left: 10rpx;

  transition: color 0.2s ease;

}



.image-container-wrapper {

  position: relative;

  width: 100%;

  background-color: var(--app-subtle-surface-bg, #f0f0f0);

  overflow: hidden;

  border-radius: 8px;

  margin: 20rpx 0;

}



.image-container-wrapper .post-image,

.image-container-wrapper .image-swiper {

  position: absolute;

  top: 0;

  left: 0;

  width: 100%;

  height: 100%;

}



.image-swiper {

  width: 100%;

  background-color: var(--app-post-wrapper-bg, var(--app-surface-bg, #fff));

}



.swiper-item {

  width: 100%;

  height: 100%;

  display: flex;

  align-items: center;

  justify-content: center;

}



.post-image {

  width: 100%;

  height: 100%;

  display: block;

  object-fit: contain;

}



.post-tags {

  margin-top: 30rpx;

  margin-bottom: 10rpx;

  line-height: 1.5;

}



.post-tag {

  color: var(--app-accent-color, #24375f);

  font-size: 26rpx;

  margin-right: 10rpx;

  transition: all 0.2s ease;

}



.post-tag:active {

  color: var(--app-accent-color, #1a2a4a);

  opacity: 0.8;

}

.preview-page--dark .white-bg,
.preview-page--dark .square-mode-container,
.preview-page--dark .normal-mode,
.preview-page--dark .author-info-outside,
.preview-page--dark .normal-mode .post-item {

  background: #0f1115;

}

.preview-page.white-bg.preview-page--dark {

  background: #0f1115;

}

.preview-page--dark .post-item-wrapper.normal-mode {

  background: #0f1115;

  border-bottom-color: rgba(255, 255, 255, 0.10);

}

.preview-page--dark .title-input-wrapper,
.preview-page--dark .author-input-wrapper {

  border-bottom-color: rgba(244, 241, 234, 0.82);

}

.preview-page--dark .title-input,
.preview-page--dark .author-input,
.preview-page--dark .author-info-outside .author-name,
.preview-page--dark .post-title,
.preview-page--dark .poem-author {

  color: #f4f1ea;

}

.title-input::placeholder,
.author-input::placeholder {

  color: var(--app-input-placeholder, #999);

}

.preview-page--dark .title-input::placeholder,
.preview-page--dark .author-input::placeholder {

  color: #737c89;

}

.preview-page--dark .post-content,
.preview-page--dark .preview-meta-value,
.preview-page--dark .preview-meta-line,
.preview-page--dark .preview-series-title,
.preview-page--dark .preview-series-content,
.preview-page--dark .activity-btn-text {

  color: #d9dde6;

}

.preview-page--dark .preview-meta-label,
.preview-page--dark .empty-state,
.preview-page--dark .empty-text,
.preview-page--dark .activity-mode-label {

  color: #8e96a3;

}

.preview-page--dark .activity-mode-title,
.preview-page--dark .post-tag,
.preview-page--dark .preview-meta-tag {

  color: #d8bf82;

}

.preview-page--dark .preview-meta-card,
.preview-page--dark .activity-btn,
.preview-page--dark .activity-mode-banner {

  background: rgba(255, 255, 255, 0.08);

  border-color: rgba(255, 255, 255, 0.12);

}

.preview-page--dark .activity-btn.selected,
.preview-page--dark .preview-meta-tag {

  background: rgba(201, 173, 115, 0.18);

}

.preview-page--dark .preview-series-item + .preview-series-item {

  border-top-color: rgba(255, 255, 255, 0.12);

}

.preview-page--dark .image-container-wrapper,
.preview-page--dark .image-swiper,
.preview-page--dark .author-info-outside .author-avatar {

  background-color: rgba(255, 255, 255, 0.08);

}

.new-poet-confirm-text {

  display: flex;

  align-items: center;

  justify-content: center;

  flex-wrap: wrap;

  width: 100%;

  font-size: 30rpx;

  line-height: 1.6;

  color: var(--overlay-muted);

}

.new-poet-confirm-strong {

  font-weight: 700;

  color: var(--overlay-text);

}



</style>
