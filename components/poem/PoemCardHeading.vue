<template>
  <view v-if="cardTitle || subtitle" class="poem-card-heading" :style="{ color }">
    <view
      v-if="cardTitle"
      class="poem-card-title"
      :class="{ 'poem-card-title--series': series }"
      :style="{ textAlign: settings.align, fontSize: settings.size + 'rpx' }"
    >{{ cardTitle }}</view>
    <view v-if="subtitle && subtitle !== cardTitle" class="series-subtitle">{{ subtitle }}</view>
  </view>
</template>

<script>
import { getPoemCardTitleSettings } from '@/utils/poemCardTitle.js';

export default {
  name: 'PoemCardHeading',
  props: {
    title: String,
    color: String,
    series: Boolean,
    subtitle: String
  },
  computed: {
    settings() { return getPoemCardTitleSettings(); },
    cardTitle() {
      return this.settings.enabled && typeof this.title === 'string' ? this.title.trim() : '';
    }
  }
};
</script>

<style scoped>
.poem-card-heading {
  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.poem-card-title { padding-top: 22rpx; line-height: 1.4; }
.poem-card-title--series { padding: 0 0 20rpx; }
.series-subtitle { font-size: 24rpx; margin-bottom: 20rpx; opacity: 0.8; }
</style>
