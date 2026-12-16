<template>
  <view v-if="cards.length" class="preview">
    <PoemStack :items="cards" :current="index" :card-style="cardStyle" @shift="shift" @select="open">
      <template #front="{ card }">
        <view class="content" :style="{ color: card.ink }">
          <text class="title">{{ card.title }}</text>
          <text class="copy">{{ card.copy }}</text>
        </view>
      </template>
    </PoemStack>
    <view class="nav">
      <button :disabled="cards.length < 2" aria-label="上一首" @tap="shift(-1)">‹</button>
      <text>{{ index + 1 }} / {{ cards.length }}　{{ cards[index].authorName }}</text>
      <button :disabled="cards.length < 2" aria-label="下一首" @tap="shift(1)">›</button>
    </view>
  </view>
</template>

<script>
import PoemStack from '@/components/poem/PoemStack.vue';
import { getReadableTextColor, getThemedCardBackgroundColor } from '@/utils/uiHelpers.js';

// 与读者端 WeeklyFeatureDetailView 的卡片配色保持一致，预览不加载评论或记录阅读量。
const palette = ['#a4c4bd', '#c9cfcf', '#906161', '#909388'];

function defaultColor(item) {
  const key = [item.postId, item.title, item.authorName].filter(Boolean).join('|');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  return palette[Math.abs(hash) % palette.length];
}

export default {
  components: { PoemStack },
  props: { items: { type: Array, required: true }, theme: String },
  emits: ['open'],
  data: () => ({ index: 0 }),
  computed: {
    cards() {
      return this.items.map(item => {
        const backgroundColor = getThemedCardBackgroundColor(item.backgroundColor || defaultColor(item), this.theme);
        return { ...item, backgroundColor, ink: getReadableTextColor(backgroundColor, item.textColor || '#222') };
      });
    }
  },
  methods: {
    shift(step) { this.index = (this.index + step + this.cards.length) % this.cards.length; },
    cardStyle(card) { return { backgroundColor: card.backgroundColor, borderColor: card.backgroundColor }; },
    open(card) { this.$emit('open', card); }
  }
};
</script>

<style scoped>
.preview { margin: 0 auto; }
.content {
  width: 100%; height: 100%; padding: 44rpx 42rpx; box-sizing: border-box;
  display: flex; flex-direction: column; justify-content: center; text-align: center;
  font-family: 'Huiwen-mincho', '汇文明朝', 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.title, .copy { overflow: hidden; line-height: 44rpx; }
.title { font-size: 34rpx; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.copy { font-size: 26rpx; margin-top: 28rpx; white-space: pre-line; display: -webkit-box; -webkit-line-clamp: 8; -webkit-box-orient: vertical; }
.nav { display: flex; align-items: center; justify-content: space-around; margin-top: 14rpx; }
.nav button { background: transparent; margin: 0; font-size: 44rpx; line-height: 84rpx; min-width: 84rpx; color: inherit; }
.nav button::after { border: 0; }
.nav button[disabled] { opacity: .3; }
</style>
