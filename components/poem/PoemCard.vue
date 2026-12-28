<template>
  <view
    v-if="post"
    :class="['poem-card', { 'poem-card--preview': preview }, isSeries && !seriesExpanded ? 'stacked-series-card' : '']"
    :style="[preview ? {} : readFontVars, preview ? {} : poemFontVars, { backgroundColor: cardBackgroundColor }]"
  >
    <view
      v-if="isSeries && !seriesExpanded"
      class="series-layer layer-1"
      :style="{ backgroundColor: cardBackgroundColor }"
    ></view>

    <block v-if="seriesExpanded && currentSeriesPoem">
      <view class="series-expanded-wrapper">
        <view
          class="series-single-card" :class="{ 'post-content-navigator': preview }"
          :style="{ backgroundColor: cardBackgroundColor }"
          @tap="emitCardTap"
          @longpress="emitLongpress"
          <!-- #ifdef H5 -->
          v-mouse-longpress="emitLongpress"
          <!-- #endif -->
        >
          <view class="post-item" :class="{ 'post-item--creation': showCreationMeta }">
            <view
              v-if="currentSeriesPoem.subtitle"
              class="series-subtitle"
              :style="{ color: cardTextColor }"
            >
              {{ currentSeriesPoem.subtitle }}
            </view>

            <view
              class="post-content expanded"
              :style="{ color: cardTextColor, whiteSpace: 'pre-wrap' }"
            ><PoemRichText :text="currentSeriesPoem.content" :styles="currentSeriesPoem.poemTextStyles || []" :source-text="currentSeriesPoem.sourceContent || currentSeriesPoem.content" :base-font-size="post.poemFontSize" :vertical="post.poemVertical" /></view>

            <PoemCreationMeta v-if="showCreationMeta" :post="post" :color="cardTextColor" />

            <PoemSignature v-if="canShowSignature" :src="post.authorSignature" :settings="post.signatureLayout?.full"
              :vertical="post.poemVertical" :creation="showCreationMeta" series :editable="preview" :editing="editingSignature"
              @select="$emit('signature-select', $event)" @change="$emit('signature-change', $event)" />
          </view>
        </view>

        <view class="series-page-indicator" :class="{ 'preview-series-pagination': preview }">
          {{ currentSeriesIndex + 1 }} / {{ seriesPoems.length }}
        </view>

        <view v-if="!preview" class="vote-section" :style="{ backgroundColor: cardBackgroundColor }">
          <view class="actions-left"></view>
          <view class="button-group">
            <view class="like-icon-container" @tap.stop.prevent="emitVote">
              <image
                :class="['like-icon', postLikeIcon.variant, post.isVoted ? 'like-icon--voted' : '']"
                :src="postLikeIcon.src"
                mode="aspectFit"
              ></image>
            </view>
            <view class="comment-count" @tap.stop.prevent="emitComment">
              <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit"></image>
            </view>
          </view>
        </view>
      </view>
    </block>

    <block v-if="!seriesExpanded">
      <view
        class="post-content-navigator"
        :class="{ 'has-vote-section': !preview && post.isExpanded && !isSeries }"
        :style="{ backgroundColor: cardBackgroundColor }"
        @tap="emitCardTap"
        @longpress="emitLongpress"
        <!-- #ifdef H5 -->
        v-mouse-longpress="emitLongpress"
        <!-- #endif -->
      >
        <view class="post-item" :class="{ 'post-item--creation': showCreationMeta }">
          <view v-if="post.poemVertical && post.displayContent" class="post-content" :style="{ color: cardTextColor }">
            <PoemRichText
              :text="post.isExpanded || !highlightLines.length ? post.displayContent : highlightLines.join('\n')"
              :styles="post.poemTextStyles || []"
              :source-text="post.content"
              :base-font-size="post.poemFontSize"
              :max-vertical-columns="post.isExpanded || highlightLines.length ? 0 : 3"
              vertical
            />
          </view>
          <view
            v-else-if="post.displayContent"
            :class="[
              'post-content',
              post.isExpanded ? 'expanded' : 'collapsed',
              !post.isExpanded && highlightLines.length === 0 ? 'no-highlight' : ''
            ]"
            :style="{ color: cardTextColor, whiteSpace: 'pre-wrap' }"
          ><block v-if="post.isExpanded"><PoemRichText :text="post.displayContent" :styles="post.poemTextStyles || []" :source-text="post.content" :base-font-size="post.poemFontSize" /></block><block v-else><block v-if="highlightLines.length > 0"><view
                  v-for="(highlightLine, highlightIndex) in highlightLines"
                  :key="highlightIndex"
                  class="highlight-line"
                ><PoemRichText :text="highlightLine" :styles="post.poemTextStyles || []" :source-text="post.content" :base-font-size="post.poemFontSize" /></view></block><block v-else><PoemRichText :text="post.displayContent" :styles="post.poemTextStyles || []" :source-text="post.content" :base-font-size="post.poemFontSize" /></block></block></view>

          <PoemCreationMeta v-if="showCreationMeta" :post="post" :color="cardTextColor" />

          <PoemSignature v-if="canShowSignature" :key="post.isExpanded ? 1 : 0" :src="post.authorSignature"
            :settings="post.isExpanded ? post.signatureLayout?.full : post.signatureLayout?.excerpt"
            :small="!post.isExpanded" :vertical="post.poemVertical" :creation="showCreationMeta"
            :editable="preview" :editing="editingSignature"
            @select="$emit('signature-select', $event)" @change="$emit('signature-change', $event)" />
        </view>
      </view>

      <view
        v-if="!preview && post.isExpanded && !isSeries"
        class="vote-section"
        :style="{ backgroundColor: cardBackgroundColor }"
      >
        <view class="actions-left"></view>
        <view class="button-group">
          <view class="like-icon-container" @tap.stop.prevent="emitVote">
            <image
              :class="['like-icon', postLikeIcon.variant, post.isVoted ? 'like-icon--voted' : '']"
              :src="postLikeIcon.src"
              mode="aspectFit"
            ></image>
          </view>
          <view class="comment-count" @tap.stop.prevent="emitComment">
            <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit"></image>
          </view>
        </view>
      </view>
    </block>
  </view>
</template>

<script>
import { getPostLikeIcon } from '@/utils/postLikeIcon.js';
import { getReadableTextColor, getThemedCardBackgroundColor } from '@/utils/uiHelpers.js';
import PoemSignature from './PoemSignature.vue';
import PoemCreationMeta from './PoemCreationMeta.vue';
import { getCreationLabel } from '@/utils/poemCreation.js';
import { getPoemFontVars } from '@/utils/poemTypography.js';
import PoemRichText from '@/components/poem/PoemRichText.vue';

// #ifdef H5
const MOUSE_LONGPRESS_DELAY_MS = 350;
const MOUSE_LONGPRESS_MOVE_LIMIT = 10;
const mouseLongpressCleanups = new WeakMap();

// H5 的 uni-app 长按监听触摸，鼠标手势需要原生 PointerEvent。
const mouseLongpress = {
  mounted(element, { value: onLongpress }) {
    let press = null;
    let skipClick = false;
    const cancelPress = () => {
      if (!press) return;
      clearTimeout(press.timer);
      press = null;
    };
    const listeners = Object.entries({
      pointerdown(event) {
        cancelPress();
        skipClick = false;
        if (event.pointerType !== 'mouse' || event.button !== 0) return;
        press = {
          x: event.clientX,
          y: event.clientY,
          timer: setTimeout(() => {
            press = null;
            skipClick = true;
            onLongpress();
          }, MOUSE_LONGPRESS_DELAY_MS)
        };
      },
      pointermove(event) {
        if (press && (Math.abs(event.clientX - press.x) > MOUSE_LONGPRESS_MOVE_LIMIT ||
                      Math.abs(event.clientY - press.y) > MOUSE_LONGPRESS_MOVE_LIMIT)) {
          cancelPress();
        }
      },
      pointerup: cancelPress,
      pointercancel: cancelPress,
      pointerleave: cancelPress,
      click(event) {
        if (!skipClick) return;
        skipClick = false;
        if (event.detail > 0) event.stopImmediatePropagation();
      }
    });
    for (const [type, listener] of listeners) {
      element.addEventListener(type, listener, type === 'click');
    }
    mouseLongpressCleanups.set(element, () => {
      cancelPress();
      for (const [type, listener] of listeners) {
        element.removeEventListener(type, listener, type === 'click');
      }
    });
  },
  beforeUnmount(element) {
    mouseLongpressCleanups.get(element)?.();
    mouseLongpressCleanups.delete(element);
  }
};
// #endif

export default {
  name: 'PoemCard',
  components: { PoemRichText, PoemCreationMeta, PoemSignature },
  // #ifdef H5
  directives: { mouseLongpress },
  // #endif
  emits: [
    'card-tap',
    'signature-select',
    'signature-change',
    'vote',
    'comment',
    'longpress'
  ],
  props: {
    preview: Boolean,
    editingSignature: Boolean,
    post: {
      type: Object,
      required: true
    },
    index: {
      type: Number,
      default: 0
    },
    enableSeries: {
      type: Boolean,
      default: false
    },
    hideCreationMetaWhenCollapsed: {
      type: Boolean,
      default: false
    },
    showSignature: {
      type: Boolean,
      default: false
    }
  },
  computed: {
    postLikeIcon() { return getPostLikeIcon(this.post); },
    poemFontVars() { return getPoemFontVars(this.post, this.readFontVars); },
    showCreationMeta() {
      const expanded = this.isSeries ? this.seriesExpanded : !!this.post.isExpanded;
      return (!this.hideCreationMetaWhenCollapsed || expanded) && !!getCreationLabel(this.post);
    },
    cardBackgroundColor() {
      return getThemedCardBackgroundColor(this.post.backgroundColor, this.appThemeMode);
    },
    cardTextColor() {
      const textColor = this.post.textColor || '#222';
      // 浅色模式下保留作者选定的字体颜色，与下载的诗歌卡片保持一致；
      // 仅在深色模式背景被压暗时做可读性兜底
      if (this.appThemeMode !== 'dark') {
        return textColor;
      }
      return getReadableTextColor(this.cardBackgroundColor, textColor);
    },
    isSeries() {
      return this.enableSeries && !!this.post.isSeries;
    },
    seriesExpanded() {
      return this.isSeries && !!this.post.seriesExpanded;
    },
    seriesPoems() {
      return Array.isArray(this.post.seriesPoems) ? this.post.seriesPoems : [];
    },
    currentSeriesIndex() {
      const currentIndex = Number(this.post.currentSeriesIndex) || 0;
      return currentIndex >= 0 && currentIndex < this.seriesPoems.length ? currentIndex : 0;
    },
    currentSeriesPoem() {
      return this.seriesPoems[this.currentSeriesIndex] || null;
    },
    highlightLines() {
      return Array.isArray(this.post.displayHighlightLines) ? this.post.displayHighlightLines : [];
    },
    canShowSignature() {
      const signature = this.post.authorSignature;
      return this.showSignature && !this.post.isAnonymous && this.post.isOriginal !== false && !!signature && !String(signature).startsWith('cloud://');
    }
  },
  methods: {
    buildEventPayload() {
      return {
        postId: this.post && this.post._id,
        index: this.index
      };
    },
    emitCardTap() {
      this.$emit('card-tap', this.buildEventPayload());
    },
    emitVote() {
      this.$emit('vote', this.buildEventPayload());
    },
    emitComment() {
      this.$emit('comment', this.buildEventPayload());
    },
    emitLongpress() {
      this.$emit('longpress', this.buildEventPayload());
    }
  }
};
</script>

<style scoped>
.poem-card {
  width: 100%;
  border-radius: 30rpx;
  margin-bottom: 40rpx;
  overflow: visible;
  box-shadow: 0 8rpx 8rpx rgba(0, 0, 0, 0.25);
  transition: transform .3s ease;
  border: none;
  position: relative;
  padding: 0;
}

.poem-card:active { transform: scale(0.98); }

.post-content-navigator {
  display: block;
  border-radius: 30rpx;
  overflow: hidden;
}

.post-content-navigator.has-vote-section {
  border-radius: 30rpx 30rpx 0 0;
}

.post-item { padding: 26rpx 50rpx 26rpx 60rpx; position: relative; }

.stacked-series-card { position: relative; }

.series-layer.layer-1 {
  position: absolute;
  top: -12rpx;
  left: -12rpx;
  right: 12rpx;
  bottom: 12rpx;
  border-radius: 30rpx;
  box-shadow: 0 6rpx 12rpx rgba(0, 0, 0, 0.14);
  z-index: 1;
}

.stacked-series-card .post-content-navigator {
  position: relative;
  z-index: 2;
}

.series-expanded-wrapper {
  width: 100%;
  display: flex;
  flex-direction: column;
}

.series-single-card {
  position: relative;
  width: 100%;
  border-radius: 30rpx 30rpx 0 0;
  overflow: visible;
  min-height: auto;
}

.series-expanded-wrapper .vote-section { border-radius: 0 0 30rpx 30rpx; }
.series-single-card .post-item { padding: 60rpx 50rpx 60rpx 60rpx; }

.series-page-indicator {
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

.post-content {
  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-style: normal;
  font-weight: 500;
  font-size: var(--app-read-post-size, 28rpx);
  line-height: var(--app-read-post-line, 38rpx);
  margin: 30rpx 0;
  width: 100%;
  overflow-wrap: break-word;
}

.series-single-card .post-content { margin: 20rpx 0; }

.series-subtitle {
  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 24rpx;
  font-weight: 600;
  margin-bottom: 20rpx;
  opacity: 0.8;
}

.post-content.collapsed {
  overflow: hidden;
  text-overflow: ellipsis;
}

.post-content.collapsed.no-highlight {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}

.post-content.expanded { display: block; overflow: visible; }

.highlight-line {
  display: block;
  font-weight: 700;
}

.vote-section {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 25rpx 50rpx;
  border-radius: 0 0 30rpx 30rpx;
}

.actions-left { flex: 1; display: flex; align-items: center; gap: 20rpx; }
.button-group { display: flex; align-items: center; gap: 30rpx; }
.like-icon-container { display: flex; align-items: center; justify-content: center; padding: 8rpx; }
.comment-count { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; color: var(--app-post-action-color, #999); }
.comment-icon { width: 60rpx; height: 60rpx; filter: var(--app-post-action-icon-filter, none); opacity: var(--app-post-action-icon-opacity, 1); }
.like-icon { width: 60rpx; height: 60rpx; margin-top: 5px; }

.like-icon--voted { filter: none; opacity: 1; }
.like-icon--seed:not(.like-icon--voted),
.like-icon--leaf:not(.like-icon--voted),
.like-icon--flower:not(.like-icon--voted),
.like-icon--peach:not(.like-icon--voted) {
  filter: none;
  opacity: 1;
}

.poem-card--preview { margin-bottom: 0; box-shadow: none; }
.poem-card--preview .post-content-navigator { overflow: visible; }
.poem-card--preview:active { transform: none; }
</style>
