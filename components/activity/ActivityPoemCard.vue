<template>
  <view
    :key="'activity-poem-font-' + fontRenderTick + '-' + (item && item._id ? item._id : index)"
    :class="['activity-poem-card', isSeries && !seriesExpanded ? 'stacked-series-card' : '']"
    :style="[readFontVars, poemFontVars, { backgroundColor: safeBackgroundColor }]"
  >
    <view
      v-if="isSeries && !seriesExpanded"
      class="series-layer layer-1"
      :style="{ backgroundColor: safeBackgroundColor }"
    ></view>

    <block v-if="isSeries && seriesExpanded && currentSeriesPoem">
      <view class="series-expanded-wrapper">
        <view class="series-single-card" @tap="toggleCard" @longpress="onLongPress">
          <view class="post-content-navigator">
            <view class="post-item">
              <view
                v-if="currentSeriesPoem.subtitle"
                class="series-subtitle"
                :style="{ color: safeTextColor }"
              >
                {{ currentSeriesPoem.subtitle }}
              </view>

              <view class="post-content expanded" :style="{ color: safeTextColor, whiteSpace: 'pre-wrap' }"><PoemRichText :text="currentSeriesPoem.content" :styles="currentSeriesPoem.poemTextStyles || []" :source-text="currentSeriesPoem.sourceContent || currentSeriesPoem.content" :base-font-size="item.poemFontSize" :vertical="item.poemVertical" /></view>

              <view v-if="showSignature" :class="['user-signature', { 'user-signature--vertical': item.poemVertical }]">
                <image
                  v-if="mediaSrc(item.authorSignature, 'optional')"
                  class="signature-image"
                  :src="mediaSrc(item.authorSignature, 'optional')"
                  @load="mediaReady(item.authorSignature)"
                  @error="mediaError(item.authorSignature)"
                  mode="aspectFit"
                  :webp="true"
                  :show-menu-by-longpress="false"
                />
              </view>
            </view>
          </view>
        </view>

        <view class="series-page-indicator">
          {{ currentSeriesIndex + 1 }} / {{ seriesPoems.length }}
        </view>

        <view class="vote-section" :style="{ backgroundColor: safeBackgroundColor }">
          <view class="actions-left"></view>
          <view class="button-group">
            <view class="like-icon-container" @tap.stop.prevent="onVote">
              <image :class="['like-icon', getLikeIconVariantClass(item.likeIcon), item.isVoted ? 'like-icon--voted' : '']" :src="item.likeIcon || '/static/images/seed.png'" mode="aspectFit" />
            </view>
            <view class="comment-count" @tap.stop.prevent="onCommentClick">
              <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit" />
            </view>
          </view>
        </view>
      </view>
    </block>

    <block v-else>
      <view
        class="post-content-navigator"
        :class="{ 'has-vote-section': expanded && !isSeries }"
        @tap="toggleCard"
        @longpress="onLongPress"
      >
        <view class="post-item">
          <view v-if="item.poemVertical && displayContent" class="post-content" :style="{ color: safeTextColor }">
            <PoemRichText
              :text="verticalPreviewLines.length ? verticalPreviewLines.join('\n') : displayContent"
              :styles="item.poemTextStyles || []"
              :source-text="item.content"
              :base-font-size="item.poemFontSize"
              :max-vertical-columns="expanded || verticalPreviewLines.length ? 0 : 3"
              vertical
            />
          </view>
          <view
            v-else-if="displayContent"
            :class="['post-content', expanded ? 'expanded' : 'collapsed', !expanded && collapsedPreviewLines.length === 0 && safeHighlightLines.length === 0 ? 'no-highlight' : '']"
            :style="{ color: safeTextColor, whiteSpace: 'pre-wrap' }"
          ><block v-if="expanded"><PoemRichText :text="displayContent" :styles="item.poemTextStyles || []" :source-text="item.content" :base-font-size="item.poemFontSize" /></block><block v-else><block v-if="collapsedPreviewLines.length > 0"><view
                  v-for="(highlightLine, highlightIndex) in collapsedPreviewLines"
                  :key="highlightIndex"
                  class="highlight-line"
                ><PoemRichText :text="highlightLine" :styles="item.poemTextStyles || []" :source-text="item.content" :base-font-size="item.poemFontSize" /></view></block><block v-else-if="safeHighlightLines.length > 0"><view
                  v-for="(highlightLine, highlightIndex) in safeHighlightLines"
                  :key="highlightIndex"
                  class="highlight-line"
                ><PoemRichText :text="highlightLine" :styles="item.poemTextStyles || []" :source-text="item.content" :base-font-size="item.poemFontSize" /></view></block><block v-else><PoemRichText :text="displayContent" :styles="item.poemTextStyles || []" :source-text="item.content" :base-font-size="item.poemFontSize" /></block></block></view>

          <view v-if="expanded && showSignature" :class="['user-signature', { 'user-signature--vertical': item.poemVertical }]">
            <image
              v-if="mediaSrc(item.authorSignature, 'optional')"
              class="signature-image"
              :src="mediaSrc(item.authorSignature, 'optional')"
              @load="mediaReady(item.authorSignature)"
              @error="mediaError(item.authorSignature)"
              mode="aspectFit"
              :webp="true"
              :show-menu-by-longpress="false"
            />
          </view>

          <view v-if="!expanded && showSignature" :class="['user-signature-small', { 'user-signature-small--vertical': item.poemVertical }]">
            <image
              v-if="mediaSrc(item.authorSignature, 'optional')"
              class="signature-image-small"
              :src="mediaSrc(item.authorSignature, 'optional')"
              @load="mediaReady(item.authorSignature)"
              @error="mediaError(item.authorSignature)"
              mode="aspectFit"
              :webp="true"
              :show-menu-by-longpress="false"
            />
          </view>
        </view>
      </view>

      <view
        v-if="expanded && !isSeries"
        class="vote-section"
        :style="{ backgroundColor: safeBackgroundColor }"
      >
        <view class="actions-left"></view>
        <view class="button-group">
          <view class="like-icon-container" @tap.stop.prevent="onVote">
            <image :class="['like-icon', getLikeIconVariantClass(item.likeIcon), item.isVoted ? 'like-icon--voted' : '']" :src="item.likeIcon || '/static/images/seed.png'" mode="aspectFit" />
          </view>
          <view class="comment-count" @tap.stop.prevent="onCommentClick">
            <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit" />
          </view>
        </view>
      </view>
    </block>
  </view>
</template>

<script>
import {
  normalizePoemDisplayText,
  normalizePoemDisplayLines,
  normalizeSeriesBlocksForDisplay
} from '@/utils/poemDisplay.js';
import { replayBuiltinHuiwenFontReady } from '@/utils/builtinFontReady.js';
import { getPoemFontVars } from '@/utils/poemTypography.js';
import PoemRichText from '@/components/poem/PoemRichText.vue';

export default {
  name: 'ActivityPoemCard',
  components: { PoemRichText },
  emits: ['vote', 'comment-click', 'longpress'],
  props: {
    item: {
      type: Object,
      required: true
    },
    index: {
      type: Number,
      default: 0
    },
    collapsedMaxLines: {
      type: Number,
      default: 0
    }
  },
  data() {
    return {
      expanded: false,
      seriesExpanded: false,
      currentSeriesIndex: 0,
      fontRenderTick: 0
    };
  },
  created() {
    // #ifdef MP-WEIXIN
    this._fontLoadedHandler = (payload) => {
      try {
        this.onBuiltinFontLoaded(payload);
      } catch (error) {
        console.warn('[ActivityPoemCard] font-loaded handler failed', error);
      }
    };
    try { uni.$on && uni.$on('font-loaded', this._fontLoadedHandler); } catch (_) {}
    replayBuiltinHuiwenFontReady(this, 'onBuiltinFontLoaded', '[ActivityPoemCard]');
    // #endif
  },
  beforeUnmount() {
    // #ifdef MP-WEIXIN
    try { uni.$off && this._fontLoadedHandler && uni.$off('font-loaded', this._fontLoadedHandler); } catch (_) {}
    this._fontLoadedHandler = null;
    // #endif
  },
  computed: {
    poemFontVars() { return getPoemFontVars(this.item, this.readFontVars); },
    safeBackgroundColor() {
      return this.item && this.item.backgroundColor ? this.item.backgroundColor : '#a4c4bd';
    },
    safeTextColor() {
      return this.item && this.item.textColor ? this.item.textColor : '#222';
    },
    displayContent() {
      const raw = this.item && this.item.displayContent !== undefined
        ? this.item.displayContent
        : normalizePoemDisplayText(this.item && this.item.content ? this.item.content : '');
      return raw || '';
    },
    safeHighlightLines() {
      const rawLines = Array.isArray(this.item && this.item.displayHighlightLines)
        ? this.item.displayHighlightLines
        : normalizePoemDisplayLines(this.item && this.item.highlightLines);
      return rawLines.filter(line => (line || '').trim());
    },
    normalizedCollapsedMaxLines() {
      const maxLines = Number(this.collapsedMaxLines);
      return Number.isFinite(maxLines) && maxLines > 0 ? Math.floor(maxLines) : 0;
    },
    verticalPreviewLines() {
      if (this.expanded) return [];
      return this.collapsedPreviewLines.length ? this.collapsedPreviewLines : this.safeHighlightLines;
    },
    collapsedPreviewLines() {
      const maxLines = this.normalizedCollapsedMaxLines;
      if (maxLines <= 0 || this.expanded) return [];

      const sourceLines = this.safeHighlightLines.length > 0
        ? this.safeHighlightLines
        : String(this.displayContent || '')
          .split(/\r?\n/)
          .filter(line => line.trim());

      const previewLines = sourceLines.slice(0, maxLines);
      if (sourceLines.length > maxLines && previewLines.length > 0) {
        const lastIndex = previewLines.length - 1;
        const lastLine = String(previewLines[lastIndex] || '').trimEnd();
        previewLines[lastIndex] = /(\.\.\.|…)$/.test(lastLine) ? lastLine : `${lastLine}...`;
      }
      return previewLines;
    },
    seriesPoems() {
      const rawSeries = Array.isArray(this.item && this.item.displaySeriesPoems) && this.item.displaySeriesPoems.length > 0
        ? this.item.displaySeriesPoems
        : normalizeSeriesBlocksForDisplay(
          Array.isArray(this.item && this.item.seriesPoems) && this.item.seriesPoems.length > 0
            ? this.item.seriesPoems
            : this.item && this.item.seriesBlocks
        );
      return rawSeries.filter(block => block && ((block.content || '').trim() || (block.subtitle || '').trim()));
    },
    isSeries() {
      return !!(this.item && (this.item.isSeries || this.seriesPoems.length > 0));
    },
    currentSeriesPoem() {
      if (!this.seriesPoems.length) return null;
      return this.seriesPoems[this.currentSeriesIndex] || this.seriesPoems[0];
    },
    showSignature() {
      return !!(
        this.item &&
        !this.item.isAnonymous &&
        this.item.authorSignature
      );
    }
  },
  watch: {
    'item._id'() {
      this.resetState();
    }
  },
  methods: {
    getLikeIconVariantClass(iconSrc) {
      const src = String(iconSrc || '/static/images/seed.png').toLowerCase();
      if (src.includes('seedplus.png')) return 'like-icon--seedplus';
      if (src.includes('seed.png')) return 'like-icon--seed';
      if (src.includes('leafplus.png')) return 'like-icon--leafplus';
      if (src.includes('leaf.png')) return 'like-icon--leaf';
      if (src.includes('flowerplus.png')) return 'like-icon--flowerplus';
      if (src.includes('flower.png')) return 'like-icon--flower';
      if (src.includes('peachplus.png')) return 'like-icon--peachplus';
      if (src.includes('peach.png')) return 'like-icon--peach';
      return '';
    },
    onBuiltinFontLoaded(payload = {}) {
      const loadedFontFamily = payload && payload.fontFamily ? payload.fontFamily : '';
      if (loadedFontFamily && loadedFontFamily !== '汇文明朝') return;
      if (this._poemFontRenderApplied) return;

      this._poemFontRenderApplied = true;
      this.fontRenderTick += 1;
      console.log('[ActivityPoemCard] font-loaded rerender', {
        loadedFontFamily,
        fontRenderTick: this.fontRenderTick
      });
    },
    resetState() {
      this.expanded = false;
      this.seriesExpanded = false;
      this.currentSeriesIndex = 0;
    },
    toggleCard() {
      if (this.isSeries) {
        if (!this.seriesExpanded) {
          this.seriesExpanded = true;
          return;
        }
        if (this.currentSeriesIndex < this.seriesPoems.length - 1) {
          this.currentSeriesIndex += 1;
          return;
        }
        this.seriesExpanded = false;
        this.currentSeriesIndex = 0;
        return;
      }
      this.expanded = !this.expanded;
    },
    onVote() {
      this.$emit('vote', {
        postId: this.item && this.item._id,
        index: this.index
      });
    },
    onCommentClick() {
      this.$emit('comment-click', {
        postId: this.item && this.item._id
      });
    },
    onLongPress() {
      this.$emit('longpress', {
        postId: this.item && this.item._id,
        index: this.index
      });
    }
  }
};
</script>

<style scoped>
.activity-poem-card {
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

.activity-poem-card:active { transform: scale(0.98); }

.post-content-navigator {
  display: block;
  border-radius: 30rpx;
  overflow: hidden;
}

.post-content-navigator.has-vote-section {
  border-radius: 30rpx 30rpx 0 0;
}

.post-item { padding: 26rpx 50rpx 26rpx 60rpx; position: relative; }

.stacked-series-card {
  position: relative;
}

.series-layer.layer-1 {
  position: absolute;
  top: -12rpx;
  left: -12rpx;
  right: 12rpx;
  bottom: 12rpx;
  border-radius: 30rpx;
  box-shadow: 0 6rpx 12rpx rgba(0,0,0,0.14);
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

.series-single-card .post-content-navigator {
  border-radius: 30rpx 30rpx 0 0;
}

.series-expanded-wrapper .vote-section {
  border-radius: 0 0 30rpx 30rpx;
}

.series-single-card .post-item {
  padding: 60rpx 50rpx 60rpx 60rpx;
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

.series-single-card .post-content {
  margin: 20rpx 0 20rpx 0;
}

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

.vote-section {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 25rpx 50rpx;
  border-radius: 0 0 30rpx 30rpx;
}

.actions-left { flex: 1; display: flex; align-items: center; gap: 20rpx; }
.button-group { display: flex; align-items: center; gap: 30rpx; }
.comment-count,
.like-icon-container { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; }
.comment-icon,
.like-icon { width: 60rpx; height: 60rpx; }
.like-icon { margin-top: 5px; }
.like-icon--voted { filter: none; opacity: 1; }
.like-icon--seed:not(.like-icon--voted),
.like-icon--leaf:not(.like-icon--voted),
.like-icon--flower:not(.like-icon--voted),
.like-icon--peach:not(.like-icon--voted) {
  filter: none;
  opacity: 1;
}

.user-signature {
  position: absolute;
  bottom: 10rpx;
  right: 60rpx;
  z-index: 10;
  pointer-events: none;
}

.user-signature.user-signature--vertical {
  left: 60rpx;
  right: auto;
}

.signature-image {
  width: 180rpx;
  height: 90rpx;
  opacity: 0.8;
  filter: drop-shadow(0 2rpx 4rpx rgba(0, 0, 0, 0.1));
  display: block;
  background: transparent;
}

.series-single-card .user-signature {
  bottom: 20rpx;
}

.user-signature-small {
  position: absolute;
  bottom: 30rpx;
  right: 60rpx;
  z-index: 10;
  pointer-events: none;
}

.user-signature-small.user-signature-small--vertical {
  left: 60rpx;
  right: auto;
}

.signature-image-small {
  width: 100rpx;
  height: 50rpx;
  opacity: 0.6;
  filter: drop-shadow(0 1rpx 2rpx rgba(0, 0, 0, 0.1));
  display: block;
  background: transparent;
}

.series-page-indicator {
  margin: 0 auto 10rpx;
  padding: 0;
  background: transparent;
  border: none;
  color: #333;
  font-size: 24rpx;
  text-align: center;
  width: fit-content;
  align-self: center;
  font-weight: 500;
}

.highlight-line {
  display: block;
  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-style: normal;
  font-weight: 500;
  font-size: var(--app-read-post-size, 28rpx);
  line-height: var(--app-read-post-line, 38rpx);
}
</style>
