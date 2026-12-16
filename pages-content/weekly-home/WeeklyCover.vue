<template>
  <view class="weekly-cover" :class="{ 'cover-with-copy': hasCopy }">
    <image
      v-if="url && !failed"
      :key="src"
      class="cover-image"
      :src="url"
      mode="aspectFill"
      @load="ready = true"
      @error="failed = true"
    />
    <view v-if="placeholder || (src && !ready && !failed)" class="cover-skeleton" aria-hidden="true">
      <view v-if="hero && !hasCopy" class="cover-lines">
        <view class="cover-line cover-line-title"></view>
        <view class="cover-line"></view>
        <view class="cover-line cover-line-short"></view>
      </view>
    </view>
    <text v-else-if="!hasCopy && (failed || !src)" class="cover-fallback">{{ fallback || '封面加载失败' }}</text>
  </view>
</template>

<script>
import fileUrlCache from '@/cache/core/file-url.js';

export default {
  props: {
    src: { type: String, default: '' },
    fallback: { type: String, default: '' },
    hero: Boolean,
    hasCopy: Boolean,
    placeholder: Boolean
  },
  data() {
    return { url: '', ready: false, failed: false };
  },
  watch: {
    src: {
      immediate: true,
      async handler(src) {
        this.ready = this.failed = false;
        this.url = '';
        if (!src) return;
        try {
          // 同屏云文件由共享缓存合并请求，单张封面不阻塞其他内容。
          const url = src.startsWith('cloud://') ? await fileUrlCache.getTempUrl(src) : src;
          if (src === this.src) this.url = url;
        } catch (error) {
          if (src === this.src) this.failed = true;
        }
      }
    }
  }
};
</script>

<style scoped>
.weekly-cover, .cover-image, .cover-skeleton {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

.weekly-cover {
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--app-skeleton-block-bg, #e9edf3);
  color: var(--app-primary-text, #111);
}

.cover-with-copy {
  background: #6f6f6f;
}

.cover-skeleton {
  display: flex;
  align-items: center;
  background: inherit;
}

.cover-skeleton::after {
  content: '';
  position: absolute;
  width: 100%;
  height: 100%;
  opacity: 0.56;
  background: var(--app-skeleton-shimmer-bg, linear-gradient(90deg, transparent, #ffffffaa, transparent));
  animation: cover-shimmer 1.8s ease-in-out infinite;
}

.cover-with-copy .cover-skeleton::after {
  opacity: 0.12;
}

@keyframes cover-shimmer {
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
}

@media (prefers-reduced-motion: reduce) {
  .cover-skeleton::after { display: none; }
}

.cover-lines {
  width: 100%;
  padding: 0 48rpx;
}

.cover-line {
  width: 70%;
  height: 20rpx;
  border-radius: 6rpx;
  background: currentColor;
  opacity: 0.08;
}

.cover-line-title {
  width: 38%;
  height: 36rpx;
  margin-bottom: 28rpx;
}

.cover-line-short {
  width: 50%;
  margin-top: 14rpx;
}

.cover-fallback {
  padding: 18rpx;
  text-align: center;
  font-size: 26rpx;
}
</style>
