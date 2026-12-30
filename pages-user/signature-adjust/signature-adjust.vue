<template>
  <view class="signature-adjust" :style="appThemeVars" :data-app-theme="appThemeMode">
    <template v-if="src">
      <text class="instructions">拖动签名调整位置，拖动右下角缩放。诗歌变长时，签名与卡片底边的距离保持不变。</text>
      <view v-for="card in previews" :key="card.key" class="signature-preview" :class="'signature-' + card.key">
        <view class="preview-heading">
          <text class="preview-title">{{ card.title }}</text>
          <button class="signature-toggle" @tap="toggle(card.key)">{{ layout[card.key].visible ? '隐藏签名' : '显示签名' }}</button>
          <button class="signature-reset" @tap="reset(card.key)">恢复默认</button>
        </view>
        <PoemCard :post="card.post" preview show-signature editing-signature @signature-change="update(card.key, $event)" />
      </view>
      <text class="save-note">{{ pendingUpload ? '返回修改资料页后，点击 enter 一起保存签名和位置。' : '保存后，已发布和今后的原创诗歌都会使用这两套设置。' }}</text>
      <button class="signature-save" :disabled="saving" @tap="save">{{ pendingUpload ? '完成' : '保存位置' }}</button>
    </template>
    <view v-else-if="failed" class="instructions">
      <text>无法载入签名，请从修改资料页重新进入。</text>
      <button class="signature-save" @tap="backToProfile">返回修改资料</button>
    </view>
    <text v-else class="instructions">正在载入签名...</text>
    <app-overlay-host />
  </view>
</template>

<script>
import PoemCard from '@/components/poem/PoemCard.vue';
import fileUrlCache from '@/cache/core/file-url.js';
import { defaultSignatureLayout } from '@/utils/signatureLayout.js';

const EXCERPT = '我在窗边等一阵风\n翻到昨天\n未读完的那一页';
const POEM = EXCERPT + '\n\n一枚叶子落下\n替我把秋天\n夹进书里';

export default {
  components: { PoemCard },
  data() {
    return {
      src: '',
      pendingUpload: false,
      saving: false,
      failed: false,
      layout: defaultSignatureLayout()
    };
  },
  computed: {
    previews() {
      const post = {
        content: POEM, isOriginal: true, isPoem: true, textColor: '#293733',
        authorSignature: this.src, signatureLayout: this.layout
      };
      return [
        { key: 'excerpt', title: '收起的卡片', post: { ...post, isExpanded: false, displayContent: EXCERPT + '…', backgroundColor: '#a4c4bd' } },
        { key: 'full', title: '展开的卡片', post: { ...post, isExpanded: true, displayContent: POEM, backgroundColor: '#e8dec9' } }
      ];
    }
  },
  async onLoad() {
    // 只在页面栈内传递草稿，不把未上传的签名写入路由或本地缓存。
    const pages = getCurrentPages();
    const previous = pages[pages.length - 2];
    const profile = previous?.$vm || previous;
    if (!profile?.saveSignatureAdjustment || !profile.signaturePreview) {
      this.failed = true;
      return;
    }
    this._profile = profile;
    this.pendingUpload = !!profile.signatureTempPath;
    this.layout = profile.pendingSignatureLayout || profile.signatureLayout || defaultSignatureLayout();
    const src = profile.signaturePreview;
    try {
      this.src = src.startsWith('cloud://') ? await fileUrlCache.getTempUrl(src) : src;
      this.failed = !this.src || this.src.startsWith('cloud://');
      if (this.failed) this.src = '';
    } catch (_) {
      this.failed = true;
    }
  },
  onBackPress(event) {
    return this.saving && event.from !== 'navigateBack';
  },
  onUnload() {
    this._profile = null;
  },
  methods: {
    backToProfile() {
      if (getCurrentPages().length > 1) uni.navigateBack();
      else uni.redirectTo({ url: '/pages-user/profile-edit/profile-edit' });
    },
    update(key, values) {
      if (this.saving) return;
      this.layout = { ...this.layout, [key]: { ...this.layout[key], ...values } };
    },
    toggle(key) {
      this.update(key, { visible: !this.layout[key].visible });
    },
    reset(key) {
      this.update(key, defaultSignatureLayout()[key]);
    },
    async save() {
      if (this.saving || !this.src) return;
      this.saving = true;
      try {
        await this._profile.saveSignatureAdjustment(this.layout);
        if (!this._profile) return;
        this.backToProfile();
        uni.showToast({ title: this.pendingUpload ? '请点击 enter 保存' : '签名位置已保存', icon: 'none' });
      } catch (error) {
        if (!this._profile) return;
        uni.showToast({ title: error.message || '保存失败，请重试', icon: 'none' });
      } finally {
        this.saving = false;
      }
    }
  }
};
</script>

<style scoped>
.signature-adjust {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 36rpx 100rpx calc(56rpx + env(safe-area-inset-bottom, 0px));
  color: var(--app-primary-text, #222);
  background: var(--app-page-bg, #fff);
  --adjust-action: #28705c;
}
.signature-adjust[data-app-theme="dark"] { --adjust-action: #8cc9b9; }
.instructions, .save-note {
  display: block;
  font-size: 26rpx;
  line-height: 1.65;
  color: var(--app-secondary-text, #666);
}
.signature-preview { margin: 32rpx 0 54rpx; }
.preview-heading { display: flex; align-items: center; gap: 24rpx; margin-bottom: 12rpx; }
.preview-title { font-size: 30rpx; font-weight: 600; margin-right: auto; }
.signature-toggle, .signature-reset {
  padding: 0;
  margin: 0;
  background: transparent;
  font-size: 25rpx;
  line-height: 72rpx;
  color: var(--adjust-action);
}
.signature-reset { color: var(--app-secondary-text, #666); }
.signature-adjust button::after { border: 0; }
.signature-save {
  margin-top: 24rpx;
  border-radius: 16rpx;
  font-size: 30rpx;
  line-height: 88rpx;
  background: var(--app-control-accent-bg, #262626);
  color: var(--app-control-accent-text, #fff);
}
.signature-save[disabled] { opacity: .6; }
</style>
