<template>
  <view class="notice-admin-page">
    <view class="top-actions">
      <button class="action-btn create-btn" @tap="openCreate">新建公告</button>
      <button class="action-btn refresh-btn" @tap="refreshList">刷新</button>
    </view>

    <view v-if="editing" class="form-card">
      <view class="form-header">
        <text class="form-title">{{ form.noticeId ? '编辑公告' : '新建公告' }}</text>
        <button class="close-btn" @tap="closeForm" :style="cancelActionStyle('取消')">取消</button>
      </view>

      <view class="form-item">
        <text class="label">小标题</text>
        <input class="input" maxlength="12" v-model="form.kicker" placeholder="如：合作联系" />
      </view>

      <view class="form-item">
        <text class="label">主标题 *</text>
        <input class="input" maxlength="32" v-model="form.title" placeholder="公告主标题" />
      </view>

      <view class="form-item">
        <text class="label">摘要</text>
        <textarea class="textarea" maxlength="80" v-model="form.summary" placeholder="公告摘要，最多 80 字" />
      </view>

      <view class="form-item">
        <text class="label">公告图片（可选，裁剪为 16:9）</text>
        <view class="image-picker" @tap="chooseAndCropImage">
          <view class="image-frame">
            <image v-if="imagePreviewUrl" class="image-preview" :src="mediaSrc(imagePreviewUrl)" @load="mediaReady(imagePreviewUrl)" @error="mediaError(imagePreviewUrl)" mode="aspectFill" />
            <view v-else class="image-placeholder">
              <text class="placeholder-icon">🖼️</text>
              <text class="placeholder-text">{{ uploadingImage ? '上传图片中...' : '选择图片并裁剪为 16:9' }}</text>
            </view>
          </view>
        </view>
        <view v-if="imagePreviewUrl && !uploadingImage" class="image-remove-row">
          <button class="mini-btn image-remove-btn" @tap.stop="clearImage">移除图片</button>
        </view>
      </view>

      <view class="form-item">
        <text class="label">海报点击跳转地址（可选）</text>
        <input class="input" maxlength="2048" v-model="form.linkUrl" placeholder="https://… 或站内页面地址" />
        <view class="link-actions">
          <picker class="link-picker" mode="selector" :range="linkOptions" range-key="label" @change="onQuickLinkChange">
            <view class="picker-value">选择常用页面</view>
          </picker>
          <button v-if="form.linkUrl" class="mini-btn" @tap="form.linkUrl = ''">清除</button>
        </view>
        <text class="link-help">留空时不跳转，支持网页链接和以 /pages 开头的站内地址。</text>
        <!-- #ifdef MP-WEIXIN -->
        <text class="link-help">外部网页的域名需在微信后台配置为业务域名。</text>
        <!-- #endif -->
      </view>

      <view class="form-row">
        <view class="form-item half">
          <text class="label">右侧标记</text>
          <input class="input" maxlength="2" v-model="form.mark" placeholder="合" />
        </view>

        <view class="form-item half">
          <text class="label">权重</text>
          <input class="input" type="number" :value="String(form.sortWeight)" @input="onSortWeightInput" />
        </view>
      </view>

      <view class="form-row">
        <view class="form-item half">
          <text class="label">色调</text>
          <picker mode="selector" :range="toneLabels" :value="toneIndex" @change="onToneChange">
            <view class="picker-value">{{ toneLabels[toneIndex] }}</view>
          </picker>
        </view>

        <view class="form-item half">
          <text class="label">状态</text>
          <picker mode="selector" :range="statusLabels" :value="statusIndex" @change="onStatusChange">
            <view class="picker-value">{{ statusLabels[statusIndex] }}</view>
          </picker>
        </view>
      </view>

      <button class="submit-btn" :disabled="submitting" @tap="submitForm">
        {{ submitting ? '保存中...' : '保存公告' }}
      </button>
    </view>

    <view v-if="loading && notices.length === 0" class="state-box">
      <text>加载中...</text>
    </view>

    <view v-else-if="notices.length === 0" class="state-box">
      <text>还没有公告，先创建一个吧</text>
    </view>

    <view v-else class="notice-list">
      <view v-for="item in notices" :key="item._id" class="notice-card">
        <view class="card-title-row">
          <text class="card-title">{{ item.title }}</text>
          <text :class="['status-tag', item.status || 'draft']">{{ statusText(item.status) }}</text>
        </view>
        <text v-if="item.summary" class="card-summary">{{ item.summary }}</text>
        <view v-if="item.imagePreviewUrl" class="image-frame card-image-frame">
          <image class="card-image" :src="mediaSrc(item.imagePreviewUrl)" @load="mediaReady(item.imagePreviewUrl)" @error="mediaError(item.imagePreviewUrl)" mode="aspectFill" />
        </view>
        <view class="card-meta">
          <text>小标题：{{ item.kicker || '公告' }}</text>
          <text>标记：{{ item.mark || '-' }} / 色调：{{ toneText(item.tone) }}</text>
          <text>权重：{{ item.sortWeight || 0 }}</text>
          <text class="notice-link-summary">跳转：{{ item.linkUrl || '不跳转' }}</text>
        </view>
        <view class="card-actions">
          <button class="mini-btn edit-btn" @tap="openEdit(item)">编辑</button>
          <button class="mini-btn status-btn" @tap="changeStatus(item)">状态</button>
          <button class="mini-btn danger" @tap="removeNotice(item)">删除</button>
        </view>
      </view>
    </view>

    <view v-if="loadingMore" class="footer-tip">
      <text>加载中...</text>
    </view>
    <view v-if="!hasMore && notices.length > 0" class="footer-tip">
      <text>没有更多公告了</text>
    </view>
  </view>
    <app-overlay-host />
</template>

<script>
import {
  listAdminActivityNotices,
  createAdminActivityNotice,
  updateAdminActivityNotice,
  setAdminActivityNoticeStatus,
  deleteAdminActivityNotice
} from '@/api-cache/admin-activity-notices.js';
import { invalidateActivityNotices } from '@/api-cache/activity-notices.js';
import { uploadFile } from '@/utils/uploader.js';
import fileUrlCache from '@/_utils/file-url-cache';
import { ACTIVITY_NOTICE_LINK_OPTIONS, normalizeActivityNoticeLink } from '@/utils/activityNoticeLink.js';

const STATUS_OPTIONS = [
  { value: 'draft', label: '草稿' },
  { value: 'published', label: '已发布' },
  { value: 'archived', label: '已归档' }
];

const TONE_OPTIONS = [
  { value: 'cooperation', label: '合作' },
  { value: 'weekly', label: '周刊' },
  { value: 'market', label: '商城' },
  { value: 'default', label: '默认' }
];

function createEmptyForm() {
  return {
    noticeId: '',
    kicker: '',
    title: '',
    summary: '',
    mark: '',
    image: '',
    linkUrl: '',
    tone: 'cooperation',
    sortWeight: 0,
    status: 'draft'
  };
}

export default {
  data() {
    return {
      notices: [],
      page: 0,
      pageSize: 20,
      hasMore: true,
      loading: false,
      loadingMore: false,
      editing: false,
      submitting: false,
      form: createEmptyForm(),
      statusIndex: 0,
      toneIndex: 0,
      statusLabels: STATUS_OPTIONS.map(item => item.label),
      toneLabels: TONE_OPTIONS.map(item => item.label),
      linkOptions: ACTIVITY_NOTICE_LINK_OPTIONS,
      imagePreviewUrl: '',
      uploadingImage: false
    };
  },
  onLoad() {
    this.refreshList();
    uni.$on('notice-image-cropped', this.onImageCropped);
  },
  onUnload() {
    uni.$off('notice-image-cropped', this.onImageCropped);
  },
  onPullDownRefresh() {
    this.refreshList(true);
  },
  onReachBottom() {
    this.loadMore();
  },
  methods: {
    async refreshList(fromPullDown = false) {
      this.page = 0;
      this.hasMore = true;
      this.notices = [];
      await this.fetchNotices({ fromPullDown });
    },

    async loadMore() {
      if (!this.hasMore || this.loading || this.loadingMore) return;
      await this.fetchNotices();
    },

    async fetchNotices({ fromPullDown = false } = {}) {
      const targetPage = this.page;
      if (targetPage === 0) this.loading = true;
      else this.loadingMore = true;

      try {
        const result = await listAdminActivityNotices({
          skip: targetPage * this.pageSize,
          limit: this.pageSize,
          includeDeleted: false,
          context: this
        });
        const incoming = Array.isArray(result.notices) ? result.notices : [];
        if (targetPage === 0) {
          this.notices = incoming;
        } else {
          const existingIds = new Set(this.notices.map(item => item && item._id).filter(Boolean));
          this.notices = this.notices.concat(incoming.filter(item => item && !existingIds.has(item._id)));
        }
        this.hasMore = typeof result.hasMore === 'boolean' ? result.hasMore : incoming.length === this.pageSize;
        this.page = targetPage + 1;
        this.resolveNoticePreviews(incoming);
      } catch (error) {
        uni.showToast({ title: error.message || '加载失败', icon: 'none' });
      } finally {
        this.loading = false;
        this.loadingMore = false;
        if (fromPullDown) uni.stopPullDownRefresh();
      }
    },

    openCreate() {
      this.form = createEmptyForm();
      this.statusIndex = 0;
      this.toneIndex = 0;
      this.imagePreviewUrl = '';
      this.editing = true;
    },

    openEdit(item) {
      if (!item || !item._id) return;
      this.form = {
        noticeId: item._id,
        kicker: item.kicker || '',
        title: item.title || '',
        summary: item.summary || '',
        mark: item.mark || '',
        image: item.image || '',
        linkUrl: item.linkUrl || '',
        tone: item.tone || 'default',
        sortWeight: Number(item.sortWeight) || 0,
        status: item.status || 'draft'
      };
      this.statusIndex = Math.max(0, STATUS_OPTIONS.findIndex(option => option.value === this.form.status));
      this.toneIndex = Math.max(0, TONE_OPTIONS.findIndex(option => option.value === this.form.tone));
      this.imagePreviewUrl = '';
      this.loadImagePreview(this.form.image);
      this.editing = true;
    },

    closeForm() {
      this.editing = false;
      this.form = createEmptyForm();
      this.imagePreviewUrl = '';
    },

    onSortWeightInput(event) {
      const raw = event && event.detail ? event.detail.value : '0';
      this.form = {
        ...this.form,
        sortWeight: Number(raw) || 0
      };
    },

    onStatusChange(event) {
      const index = Number(event && event.detail ? event.detail.value : 0) || 0;
      const option = STATUS_OPTIONS[index] || STATUS_OPTIONS[0];
      this.statusIndex = index;
      this.form = {
        ...this.form,
        status: option.value
      };
    },

    onToneChange(event) {
      const index = Number(event && event.detail ? event.detail.value : 0) || 0;
      const option = TONE_OPTIONS[index] || TONE_OPTIONS[0];
      this.toneIndex = index;
      this.form = {
        ...this.form,
        tone: option.value
      };
    },

    validateForm() {
      if (!String(this.form.title || '').trim()) return '请输入公告标题';
      if (String(this.form.linkUrl || '').trim() && !normalizeActivityNoticeLink(this.form.linkUrl)) return '请填写有效的网页链接或站内页面地址';
      return '';
    },

    onQuickLinkChange(event) {
      const option = this.linkOptions[Number(event.detail.value)];
      if (option) this.form.linkUrl = option.url;
    },

    buildPayload() {
      return {
        kicker: String(this.form.kicker || '').trim(),
        title: String(this.form.title || '').trim(),
        summary: String(this.form.summary || '').trim(),
        mark: String(this.form.mark || '').trim(),
        image: String(this.form.image || '').trim(),
        linkUrl: normalizeActivityNoticeLink(this.form.linkUrl),
        tone: this.form.tone || 'default',
        sortWeight: Number(this.form.sortWeight) || 0,
        status: this.form.status || 'draft'
      };
    },

    async submitForm() {
      if (this.submitting) return;
      const errorMsg = this.validateForm();
      if (errorMsg) {
        uni.showToast({ title: errorMsg, icon: 'none' });
        return;
      }

      this.submitting = true;
      try {
        const payload = this.buildPayload();
        if (this.form.noticeId) {
          await updateAdminActivityNotice({ ...payload, noticeId: this.form.noticeId }, { context: this });
        } else {
          await createAdminActivityNotice(payload, { context: this });
        }
        invalidateActivityNotices();
        uni.showToast({ title: '已保存', icon: 'success' });
        this.closeForm();
        this.refreshList();
      } catch (error) {
        uni.showToast({ title: error.message || '保存失败', icon: 'none' });
      } finally {
        this.submitting = false;
      }
    },

    changeStatus(item) {
      if (!item || !item._id) return;
      uni.showActionSheet({
        itemList: STATUS_OPTIONS.map(option => option.label),
        success: async ({ tapIndex }) => {
          const selected = STATUS_OPTIONS[tapIndex];
          if (!selected) return;
          try {
            await setAdminActivityNoticeStatus({
              noticeId: item._id,
              status: selected.value,
              context: this
            });
            invalidateActivityNotices();
            const index = this.notices.findIndex(row => row && row._id === item._id);
            if (index >= 0) {
              const next = this.notices.slice();
              next[index] = { ...next[index], status: selected.value };
              this.notices = next;
            }
            uni.showToast({ title: '状态已更新', icon: 'success' });
          } catch (error) {
            uni.showToast({ title: error.message || '更新失败', icon: 'none' });
          }
        }
      });
    },

    removeNotice(item) {
      if (!item || !item._id) return;
      uni.showModal({
        title: '删除公告',
        content: '确认删除该公告吗？删除后活动页不再展示。',
        confirmColor: '#f56c6c',
        success: async ({ confirm }) => {
          if (!confirm) return;
          try {
            await deleteAdminActivityNotice({ noticeId: item._id, context: this });
            invalidateActivityNotices();
            this.notices = this.notices.filter(row => row && row._id !== item._id);
            uni.showToast({ title: '已删除', icon: 'success' });
          } catch (error) {
            uni.showToast({ title: error.message || '删除失败', icon: 'none' });
          }
        }
      });
    },

    chooseAndCropImage() {
      if (this.uploadingImage) return;
      uni.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success: (res) => {
          const path = (res && res.tempFilePaths && res.tempFilePaths[0]) || '';
          if (!path) return;
          uni.navigateTo({
            url: `/pages-admin/activity-notice-management/notice-cropper?src=${encodeURIComponent(path)}`
          });
        }
      });
    },

    async onImageCropped({ path } = {}) {
      if (!path || this.uploadingImage) return;
      this.uploadingImage = true;
      this.imagePreviewUrl = path;
      uni.showLoading({ title: '上传图片中...' });
      try {
        const cloudPath = this.buildImageCloudPath();
        const fileID = await uploadFile(cloudPath, path, { context: this });
        if (!fileID) {
          throw new Error('上传失败');
        }
        this.form = {
          ...this.form,
          image: fileID
        };
        uni.showToast({ title: '图片已上传', icon: 'success' });
      } catch (error) {
        this.imagePreviewUrl = '';
        uni.showToast({ title: error.message || '上传失败', icon: 'none' });
      } finally {
        this.uploadingImage = false;
        uni.hideLoading();
      }
    },

    buildImageCloudPath() {
      const timestamp = Date.now();
      const random = Math.floor(Math.random() * 100000);
      return `activity-notices/${timestamp}_${random}.jpg`;
    },

    clearImage() {
      this.imagePreviewUrl = '';
      this.form = {
        ...this.form,
        image: ''
      };
    },

    async loadImagePreview(fileID) {
      if (!fileID) {
        this.imagePreviewUrl = '';
        return;
      }
      if (String(fileID).startsWith('cloud://')) {
        try {
          const url = await fileUrlCache.getTempUrl(fileID);
          this.imagePreviewUrl = url || '';
        } catch (error) {
          this.imagePreviewUrl = '';
        }
        return;
      }
      this.imagePreviewUrl = fileID;
    },

    async resolveNoticePreviews(items) {
      const pending = (items || []).filter(item => item && item.image && String(item.image).startsWith('cloud://'));
      if (pending.length === 0) return;
      const ids = Array.from(new Set(pending.map(item => item.image)));
      let urlMap = {};
      try {
        urlMap = await fileUrlCache.getTempUrls(ids);
      } catch (error) {
        return;
      }
      const next = this.notices.map(item => {
        if (!item || !item.image || item.imagePreviewUrl) return item;
        const url = urlMap[item.image];
        return url ? { ...item, imagePreviewUrl: url } : item;
      });
      this.notices = next;
    },

    statusText(status) {
      const option = STATUS_OPTIONS.find(item => item.value === status);
      return option ? option.label : '草稿';
    },

    toneText(tone) {
      const option = TONE_OPTIONS.find(item => item.value === tone);
      return option ? option.label : '默认';
    }
  }
};
</script>

<style scoped>
.notice-admin-page {
  min-height: 100vh;
  background: #f5f5f5;
  padding: 20rpx;
  box-sizing: border-box;
}

.top-actions {
  display: flex;
  gap: 16rpx;
  margin-bottom: 20rpx;
}

.action-btn {
  flex: 1;
  height: 72rpx;
  line-height: 72rpx;
  border-radius: 12rpx;
  font-size: 28rpx;
  border: none;
}

.create-btn {
  background: #1f9d55;
  color: #fff;
}

.refresh-btn {
  background: #409eff;
  color: #fff;
}

.form-card,
.notice-card {
  background: #fff;
  border-radius: 12rpx;
  padding: 20rpx;
  box-shadow: 0 4rpx 14rpx rgba(0, 0, 0, 0.05);
}

.form-card {
  margin-bottom: 20rpx;
}

.form-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 18rpx;
}

.form-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #222;
}

.close-btn {
  width: auto;
  margin: 0;
  padding: 0 22rpx;
  height: 56rpx;
  line-height: 56rpx;
  border-radius: 999rpx;
  font-size: 24rpx;
  background: #f2f4f7;
  color: #344054;
}

.close-btn::after,
.mini-btn::after {
  border: none;
}

.form-item {
  margin-bottom: 18rpx;
}

.link-actions {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 12rpx;
}

.link-picker {
  flex: 1;
}

.link-help {
  display: block;
  margin-top: 10rpx;
  color: #888;
  font-size: 22rpx;
  line-height: 32rpx;
}

.notice-link-summary {
  overflow-wrap: anywhere;
  word-break: break-all;
}

.form-row {
  display: flex;
  gap: 16rpx;
}

.form-item.half {
  flex: 1;
  min-width: 0;
}

.label {
  display: block;
  font-size: 26rpx;
  color: #555;
  margin-bottom: 10rpx;
}

.input,
.picker-value,
.textarea {
  width: 100%;
  box-sizing: border-box;
  background: #f7f8fa;
  border-radius: 10rpx;
  padding: 18rpx 20rpx;
  font-size: 28rpx;
  color: #222;
}

.input {
  display: block;
  height: 80rpx;
  line-height: 80rpx;
  padding: 0 20rpx;
}

.textarea {
  min-height: 140rpx;
}

.image-picker {
  width: 100%;
  box-sizing: border-box;
  border: 2rpx dashed #c8ccd4;
  border-radius: 10rpx;
  overflow: hidden;
  background: #f7f8fa;
}

.image-frame {
  position: relative;
  width: 100%;
  padding-top: 56.25%;
}

.image-preview,
.card-image {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.image-placeholder {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10rpx;
  padding: 40rpx 20rpx;
}

.placeholder-icon {
  font-size: 56rpx;
  line-height: 64rpx;
}

.placeholder-text {
  font-size: 24rpx;
  color: #8a8a8a;
}

.image-remove-row {
  margin-top: 12rpx;
  display: flex;
  justify-content: center;
}

.image-remove-btn {
  width: 200rpx;
}

.card-image-frame {
  overflow: hidden;
  border-radius: 8rpx;
  margin-top: 12rpx;
  background: #f2f4f7;
}

.submit-btn {
  margin-top: 6rpx;
  height: 76rpx;
  line-height: 76rpx;
  border-radius: 12rpx;
  border: none;
  background: #1f9d55;
  color: #fff;
  font-size: 30rpx;
}

.submit-btn[disabled] {
  opacity: 0.7;
}

.state-box {
  text-align: center;
  color: #999;
  padding: 120rpx 40rpx;
}

.notice-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.card-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}

.card-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #222;
  flex: 1;
}

.status-tag {
  font-size: 22rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
}

.status-tag.draft {
  background: #f2f4f7;
  color: #667085;
}

.status-tag.published {
  background: #e8f8ef;
  color: #1f9d55;
}

.status-tag.archived {
  background: #fef3f2;
  color: #d92d20;
}

.card-summary {
  display: block;
  margin-top: 10rpx;
  font-size: 26rpx;
  color: #666;
  line-height: 1.5;
}

.card-meta {
  margin-top: 14rpx;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  font-size: 24rpx;
  color: #8a8a8a;
}

.card-actions {
  margin-top: 18rpx;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10rpx;
}

.mini-btn {
  width: 100%;
  min-width: 0;
  margin: 0;
  height: 64rpx;
  line-height: 64rpx;
  border-radius: 999rpx;
  font-size: 24rpx;
  font-weight: 500;
  background: #f2f4f7;
  color: #344054;
  border: 1rpx solid #e4e7ec;
  padding: 0;
}

.mini-btn.edit-btn {
  background: #eff8ff;
  color: #175cd3;
  border-color: #b2ddff;
}

.mini-btn.status-btn {
  background: #fffaeb;
  color: #b54708;
  border-color: #fedf89;
}

.mini-btn.danger {
  background: #fef3f2;
  color: #d92d20;
  border-color: #fecdca;
}

.footer-tip {
  text-align: center;
  color: #999;
  font-size: 24rpx;
  padding: 24rpx 0;
}
</style>
