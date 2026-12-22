<template>
  <view
    class="activity-notice-carousel"
    :class="{
      'activity-notice-carousel--two-up': isTwoUp,
      'activity-notice-carousel--wide-single': isWideLayout && !isTwoUp
    }"
  >
    <!-- #ifdef APP-PLUS || H5 -->
    <view
      :id="viewportId"
      class="notice-viewport notice-viewport--track"
      :class="{
        'notice-viewport--two-up': isTwoUp,
        'notice-viewport--draggable': canLoop
      }"
      :carouselConfig="carouselConfig"
      :change:carouselConfig="noticeCarouselView.syncConfig"
    >
      <view class="notice-track">
        <view
          v-for="slide in trackSlides"
          :key="slide.renderKey"
          class="notice-track-item"
        >
          <view class="notice-slide-slot">
            <view
              :class="[
                'notice-card',
                slide.notice.tone || 'default',
                { 'is-linked': !!slide.notice.linkUrl, 'has-image': !!slide.notice.image }
              ]"
              @tap="handleSelect(slide.notice)"
            >
              <image
                v-if="slide.notice.image"
                class="notice-image"
                :src="mediaSrc(slide.notice.image, 'optional')"
                @load="mediaReady(slide.notice.image)"
                mode="aspectFill"
                :draggable="false"
                @error="onImageError(slide.notice)"
              />
              <template v-else>
                <view class="notice-copy">
                  <text class="notice-kicker">{{ slide.notice.kicker }}</text>
                  <text class="notice-title">{{ slide.notice.title }}</text>
                  <text class="notice-summary">{{ slide.notice.summary }}</text>
                </view>
                <view class="notice-art">
                  <text class="notice-art-mark">{{ slide.notice.mark }}</text>
                </view>
              </template>
            </view>
          </view>
        </view>
      </view>
    </view>
    <!-- #endif -->

    <!-- #ifndef APP-PLUS || H5 -->
    <view class="notice-viewport" :class="{ 'notice-viewport--two-up': isTwoUp }">
      <swiper
        :key="'notice-swiper-' + displayCount + '-' + mpSwiperSlides.length"
        class="notice-swiper"
        :current="swiperCurrent"
        :display-multiple-items="displayCount"
        :autoplay="canLoop && active"
        :interval="4200"
        :duration="400"
        easing-function="easeOutCubic"
        :circular="mpCanCircular"
        @change="handleChange"
      >
        <swiper-item
          v-for="slide in mpSwiperSlides"
          :key="slide.renderKey"
          class="notice-swiper-item"
        >
          <view class="notice-slide-slot">
            <view
              :class="[
                'notice-card',
                slide.notice.tone || 'default',
                { 'is-linked': !!slide.notice.linkUrl, 'has-image': !!slide.notice.image }
              ]"
              @tap="handleSelect(slide.notice)"
            >
              <image
                v-if="slide.notice.image"
                class="notice-image"
                :src="mediaSrc(slide.notice.image, 'optional')"
                @load="mediaReady(slide.notice.image)"
                mode="aspectFill"
                @error="onImageError(slide.notice)"
              />
              <template v-else>
                <view class="notice-copy">
                  <text class="notice-kicker">{{ slide.notice.kicker }}</text>
                  <text class="notice-title">{{ slide.notice.title }}</text>
                  <text class="notice-summary">{{ slide.notice.summary }}</text>
                </view>
                <view class="notice-art">
                  <text class="notice-art-mark">{{ slide.notice.mark }}</text>
                </view>
              </template>
            </view>
          </view>
        </swiper-item>
      </swiper>
    </view>
    <!-- #endif -->

    <view v-if="canLoop" class="notice-dots" aria-hidden="true">
      <view
        v-for="(notice, index) in safeNotices"
        :key="`${notice.value}-dot`"
        :class="['notice-dot', safeCurrentIndex === index ? 'active' : '']"
        @tap="handleDotTap(index)"
      ></view>
    </view>
  </view>
</template>

<script>
import { normalizeActivityNoticeLink } from '@/utils/activityNoticeLink.js';

let nextCarouselUid = 0;

export default {
  name: 'ActivityNoticeCarousel',
  emits: ['select'],
  props: {
    notices: {
      type: Array,
      default: () => []
    },
    active: {
      type: Boolean,
      default: true
    }
  },
  data() {
    return {
      viewportId: `activity-notice-viewport-${++nextCarouselUid}`,
      activeIndex: 0,
      swiperCurrent: 0,
      jumpIndex: 0,
      jumpSeq: 0,
      failedImages: {},
      lastDragEndAt: 0
    };
  },
  computed: {
    safeNotices() {
      return (Array.isArray(this.notices) ? this.notices : [])
        .filter(item => item && item.value && item.title)
        .map(item => {
          const base = {
            kicker: '公告',
            summary: '',
            mark: '',
            tone: 'default',
            image: '',
            ...item
          };
          base.linkUrl = normalizeActivityNoticeLink(item.linkUrl);
          if (base.image && (this.failedImages[item.value] ||
            (/^(https?|cloud):/.test(base.image) && !this.mediaSrc(base.image, 'optional')))) {
            base.image = '';
          }
          return base;
        });
    },
    isTwoUp() {
      return !!(this.isWideLayout && this.safeNotices.length >= 2);
    },
    displayCount() {
      return this.isTwoUp ? 2 : 1;
    },
    canLoop() {
      return this.safeNotices.length > this.displayCount;
    },
    cloneCount() {
      return this.canLoop ? this.displayCount : 0;
    },
    trackSlides() {
      const list = this.safeNotices;
      if (!list.length) return [];
      const clones = this.cloneCount;
      if (clones <= 0) {
        return list.map(notice => ({
          renderKey: `real-${notice.value}`,
          notice
        }));
      }
      const head = [];
      for (let i = 0; i < clones; i++) {
        const idx = (list.length - clones + i + list.length) % list.length;
        head.push({
          renderKey: `head-${i}-${list[idx].value}`,
          notice: list[idx]
        });
      }
      const body = list.map(notice => ({
        renderKey: `real-${notice.value}`,
        notice
      }));
      const tail = [];
      for (let i = 0; i < clones; i++) {
        const idx = i % list.length;
        tail.push({
          renderKey: `tail-${i}-${list[idx].value}`,
          notice: list[idx]
        });
      }
      return head.concat(body, tail);
    },
    mpSwiperSlides() {
      const list = this.safeNotices;
      if (!list.length) return [];
      // 宽屏双卡循环至少需要 displayCount * 2 项，避免 3 张卡片时原生 swiper 首尾抢位闪烁。
      const shouldDouble = this.canLoop && this.displayCount > 1 && list.length < this.displayCount * 2;
      if (!shouldDouble) {
        return list.map(notice => ({
          renderKey: `mp-${notice.value}`,
          notice
        }));
      }
      return list
        .map(notice => ({ renderKey: `mp-a-${notice.value}`, notice }))
        .concat(list.map(notice => ({ renderKey: `mp-b-${notice.value}`, notice })));
    },
    mpCanCircular() {
      return this.canLoop && this.mpSwiperSlides.length > this.displayCount;
    },
    safeCurrentIndex() {
      const len = this.safeNotices.length;
      if (len <= 0) return 0;
      const maxIndex = this.canLoop ? len - 1 : Math.max(0, len - this.displayCount);
      return Math.min(Math.max(0, this.activeIndex), maxIndex);
    },
    noticesSignature() {
      return `${this.displayCount}|${this.cloneCount}|${this.safeNotices.map(item => item.value).join(',')}`;
    },
    carouselConfig() {
      return {
        viewportId: this.viewportId,
        count: this.safeNotices.length,
        displayCount: this.displayCount,
        cloneCount: this.cloneCount,
        canLoop: this.canLoop,
        active: !!this.active,
        interval: 4200,
        autoplayDuration: 480,
        signature: this.noticesSignature,
        jumpIndex: this.jumpIndex,
        jumpSeq: this.jumpSeq
      };
    }
  },
  watch: {
    noticesSignature() {
      const next = this.safeCurrentIndex;
      this.activeIndex = next;
      this.swiperCurrent = next;
    }
  },
  methods: {
    handleSelect(notice) {
      if (this.lastDragEndAt && Date.now() - this.lastDragEndAt < 280) {
        return;
      }
      if (notice && notice.linkUrl) this.$emit('select', notice);
    },
    handleChange(event) {
      const raw = event && event.detail ? Number(event.detail.current) : 0;
      const len = this.safeNotices.length;
      if (!Number.isFinite(raw) || len <= 0) {
        this.activeIndex = 0;
        return;
      }
      this.activeIndex = ((Math.round(raw) % len) + len) % len;
    },
    handleDotTap(index) {
      if (!this.canLoop) return;
      const len = this.safeNotices.length;
      if (len <= 0) return;
      const normalized = ((Math.round(index) % len) + len) % len;
      this.activeIndex = normalized;
      this.swiperCurrent = normalized;
      this.jumpIndex = normalized;
      this.jumpSeq += 1;
    },
    onViewIndexChange(payload) {
      const next = payload && Number.isFinite(Number(payload.index)) ? Number(payload.index) : 0;
      const len = this.safeNotices.length;
      if (len <= 0) {
        this.activeIndex = 0;
        return;
      }
      this.activeIndex = ((Math.round(next) % len) + len) % len;
    },
    onViewDragEnd() {
      this.lastDragEndAt = Date.now();
    },
    onImageError(notice) {
      if (!notice || !notice.value) return;
      if (/^(https?|cloud):/.test(notice.image)) return this.mediaError(notice.image);
      this.failedImages = {
        ...this.failedImages,
        [notice.value]: true
      };
    }
  }
};
</script>

<!-- #ifdef APP-PLUS || H5 -->
<script module="noticeCarouselView" lang="renderjs">
const DEADZONE_PX = 5;
const VELOCITY_WINDOW_MS = 90;
const FRICTION_MS = 220;
const MAX_THROW_CARDS = 1.6;
const MAX_GLIDE_MS = 240;

function inputTime(event) {
  return event && event.timeStamp > 0 ? event.timeStamp : performance.now();
}

// 位置以卡宽为单位，速度以卡宽/毫秒为单位。先按指数阻力滑行，再以交接时的速度做临界阻尼吸附。
function releaseMotion(start, velocity) {
  const projection = velocity * FRICTION_MS;
  const target = Math.round(start + projection);
  const distance = target - start;
  // 落点很近时提前开始制动，避免滑过一张卡后又反向拉回。
  const glideMs = velocity * distance > 0
    ? Math.min(MAX_GLIDE_MS * Math.min(1, Math.abs(projection)), 0.65 * distance / velocity)
    : 0;
  const decay = Math.exp(-glideMs / FRICTION_MS);
  const remaining = distance - projection * (1 - decay);
  const entrySpeed = velocity * decay;
  const damping = Math.min(0.018, Math.max(0.011, remaining ? entrySpeed / remaining : 0));
  return {
    target,
    positionAt(ms) {
      if (ms < glideMs) {
        return start + velocity * FRICTION_MS * (1 - Math.exp(-ms / FRICTION_MS));
      }
      const t = ms - glideMs;
      return target - (remaining + (damping * remaining - entrySpeed) * t) * Math.exp(-damping * t);
    }
  };
}

export default {
  beforeUnmount() {
    this.teardownController();
  },
  destroyed() {
    this.teardownController();
  },
  methods: {
    teardownController() {
      const ctrl = this._carouselCtrl;
      if (!ctrl) return;
      ctrl.destroy();
      this._carouselCtrl = null;
    },
    syncConfig(newVal, oldVal, ownerInstance) {
      if (!newVal || !newVal.viewportId || typeof document === 'undefined') return;
      if (!this._carouselCtrl || this._carouselCtrl.viewportId !== newVal.viewportId) {
        this.teardownController();
        this._carouselCtrl = this.createController(newVal.viewportId, ownerInstance);
      } else if (ownerInstance) {
        this._carouselCtrl.ownerInstance = ownerInstance;
      }
      this._carouselCtrl.update(newVal);
    },
    createController(viewportId, ownerInstance) {
      const ctrl = {
        viewportId,
        ownerInstance,
        viewportEl: null,
        trackEl: null,
        config: null,
        bound: false,
        destroyed: false,
        realIndex: 0,
        position: 0,
        dragOrigin: 0,
        lastSignature: '',
        lastJumpSeq: 0,
        slideWidth: 0,
        dragging: false,
        dragMode: '',
        axis: '',
        startX: 0,
        startY: 0,
        samples: [],
        dx: 0,
        frame: null,
        autoplayTimer: null,
        mountRetryTimer: null,
        suppressClickUntil: 0,
        handlers: null,

        ensureElements() {
          if (this.destroyed) return false;
          const viewport = document.getElementById(this.viewportId);
          if (!viewport) return false;
          const track = viewport.querySelector('.notice-track');
          if (!track) return false;
          if (this.viewportEl !== viewport || this.trackEl !== track) {
            this.unbindEvents();
            this.viewportEl = viewport;
            this.trackEl = track;
            this.bindEvents();
          }
          return true;
        },

        measureSlideWidth() {
          return this.trackEl.getBoundingClientRect().width / this.config.displayCount;
        },

        normalizeRealIndex(index) {
          const count = this.config ? this.config.count : 0;
          if (count <= 0) return 0;
          return ((Math.round(index) % count) + count) % count;
        },

        cancelFrame() {
          if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
          }
        },

        stopAutoplay() {
          if (this.autoplayTimer) {
            clearTimeout(this.autoplayTimer);
            this.autoplayTimer = null;
          }
        },

        scheduleAutoplay() {
          this.stopAutoplay();
          if (this.destroyed || this.dragging || !this.config || !this.config.canLoop || !this.config.active) return;
          if (typeof document !== 'undefined' && document.hidden) return;
          const interval = Math.max(1500, Number(this.config.interval) || 4200);
          this.autoplayTimer = setTimeout(() => {
            this.autoplayTimer = null;
            if (this.destroyed || this.dragging || !this.config || !this.config.canLoop || !this.config.active) return;
            if (typeof document !== 'undefined' && document.hidden) return;
            if (!this.ensureElements()) return;
            if (this.measureSlideWidth() > 0) {
              this.animateTo(this.realIndex + 1, { autoplay: true });
            }
            this.scheduleAutoplay();
          }, interval);
        },

        notifyIndex(index) {
          if (!this.ownerInstance || typeof this.ownerInstance.callMethod !== 'function') return;
          try {
            this.ownerInstance.callMethod('onViewIndexChange', { index });
          } catch (_) {}
        },

        notifyDragEnd() {
          if (!this.ownerInstance || typeof this.ownerInstance.callMethod !== 'function') return;
          try {
            this.ownerInstance.callMethod('onViewDragEnd', { ts: Date.now() });
          } catch (_) {}
        },

        // position 以卡片宽度为单位，保留小数。仅在绘制时映射到首尾副本，跨界拖动也能连续接手。
        paint(position) {
          this.position = position;
          const { count, cloneCount, displayCount } = this.config;
          let visible = position;
          if (count > 0 && (visible < -cloneCount || visible > count)) {
            visible = ((visible % count) + count) % count;
          }
          const offset = -(cloneCount + visible) * 100 / displayCount;
          this.trackEl.style.transform = `translate3d(${offset}%, 0, 0)`;
        },

        resetMotion() {
          this.cancelFrame();
          this.dragging = false;
          this.dragMode = '';
          this.axis = '';
          this.paint(this.realIndex);
        },

        nearestTarget(index) {
          const count = this.config.count;
          return index + Math.round((this.position - index) / count) * count;
        },

        animateTo(target, { motion, autoplay = false } = {}) {
          this.cancelFrame();
          const next = this.normalizeRealIndex(target);
          if (next !== this.realIndex) {
            this.realIndex = next;
            this.notifyIndex(next);
          }
          const start = this.position;
          const delta = target - start;
          const distance = Math.abs(delta);
          if (distance < 0.001 && !motion) {
            this.paint(next);
            return;
          }

          const duration = autoplay ? this.config.autoplayDuration : Math.min(480, 150 + 220 * Math.sqrt(distance));
          // 使用同一时钟。首帧延迟或 WebView 短暂卡顿时，不能一帧跳过整个吸附过程。
          let last = performance.now();
          let elapsed = 0;
          const tick = () => {
            const now = performance.now();
            const dt = Math.min(48, now - last);
            elapsed += dt;
            last = now;
            const t = Math.min(1, elapsed / duration);
            const position = motion ? motion.positionAt(elapsed) : start + delta * t * t * (3 - 2 * t);
            const settled = motion
              ? elapsed >= 48 && Math.abs(target - position) * this.slideWidth < 0.35
                && Math.abs(position - this.position) * this.slideWidth < 0.1
              : t >= 1;
            if (settled) {
              this.frame = null;
              this.paint(next);
              return;
            }
            this.paint(position);
            this.frame = requestAnimationFrame(tick);
          };
          this.frame = requestAnimationFrame(tick);
        },

        handlePointerStart(x, y, mode, event) {
          if (this.dragging || !this.config || !this.config.active || !this.config.canLoop || !this.trackEl) return;
          const width = this.measureSlideWidth();
          if (width <= 0) return;
          this.stopAutoplay();
          this.cancelFrame();
          this.slideWidth = width;
          this.dragOrigin = this.position;
          this.dragging = true;
          this.dragMode = mode;
          this.axis = '';
          this.startX = x;
          this.startY = y;
          this.samples = [{ x, time: inputTime(event) }];
          this.dx = 0;
        },

        handlePointerMove(x, y, event) {
          if (!this.dragging || !this.trackEl || !this.config) return;
          const moveDx = x - this.startX;
          const moveDy = y - this.startY;
          if (!this.axis) {
            if (Math.abs(moveDx) < DEADZONE_PX && Math.abs(moveDy) < DEADZONE_PX) return;
            if (Math.abs(moveDx) <= Math.abs(moveDy) * 1.05) {
              this.handlePointerEnd(true);
              return;
            }
            this.axis = 'x';
          }
          if (event && event.type !== 'touchend' && event.type !== 'mouseup') {
            if (event.cancelable) event.preventDefault();
            event.stopPropagation();
          }

          const now = inputTime(event);
          // 用最近一段位移估速，避免最后两个事件挤在同一帧时把速度放大。
          this.samples.push({ x, time: now });
          while (this.samples.length > 2 && now - this.samples[0].time > VELOCITY_WINDOW_MS
            && now - this.samples[1].time >= 8) {
            this.samples.shift();
          }
          this.dx = moveDx;

          // 高频触摸和鼠标事件只保留每一帧的最后一次位移。
          if (this.frame === null) {
            this.frame = requestAnimationFrame(() => {
              this.frame = null;
              this.paint(this.dragOrigin - this.dx / this.slideWidth);
            });
          }
        },

        handlePointerEnd(isCancel, event) {
          if (!this.dragging) return;
          this.dragging = false;
          this.dragMode = '';
          if (this.axis !== 'x') {
            // 按住滑行中的卡片再放开时，就近停靠，不再追逐被打断的远端目标。
            this.animateTo(Math.round(this.position));
            this.scheduleAutoplay();
            return;
          }
          this.axis = '';
          this.suppressClickUntil = Date.now() + 300;
          this.notifyDragEnd();

          const release = this.dragOrigin - this.dx / this.slideWidth;
          const first = this.samples[0];
          const last = this.samples[this.samples.length - 1];
          const age = Math.max(0, inputTime(event) - last.time);
          const freshness = Math.max(0, 1 - Math.max(0, age - 16) / (VELOCITY_WINDOW_MS - 16));
          const speed = (first.x - last.x) / Math.max(32, last.time - first.time) / this.slideWidth;
          // 只有两三张公告时，限制惯性追加的距离，避免一次甩动转回原卡。
          const traveled = (release - Math.round(this.dragOrigin)) * Math.sign(speed);
          const available = Math.max(0, this.config.count - 1 - traveled);
          const limit = Math.min(MAX_THROW_CARDS, available) / FRICTION_MS;
          const velocity = isCancel ? 0 : Math.max(-limit, Math.min(limit, speed * freshness));
          const motion = releaseMotion(release, velocity);
          this.paint(release);
          this.animateTo(motion.target, { motion });
          this.scheduleAutoplay();
        },

        bindEvents() {
          if (this.bound || !this.viewportEl || !this.trackEl) return;
          const onTouchStart = (e) => {
            if (!e.touches || e.touches.length !== 1) return;
            const touch = e.touches[0];
            this.handlePointerStart(touch.clientX, touch.clientY, 'touch', e);
          };
          const onTouchMove = (e) => {
            if (!this.dragging || this.dragMode !== 'touch') return;
            if (!e.touches || e.touches.length !== 1) {
              this.handlePointerEnd(true);
              return;
            }
            const touch = e.touches[0];
            this.handlePointerMove(touch.clientX, touch.clientY, e);
          };
          const onTouchEnd = (e) => {
            if (this.dragging && this.dragMode === 'touch') {
              const touch = e.changedTouches && e.changedTouches[0];
              if (touch && touch.clientX !== this.startX + this.dx) {
                this.handlePointerMove(touch.clientX, touch.clientY, e);
              }
              this.handlePointerEnd(false, e);
            }
          };
          const onTouchCancel = () => {
            if (this.dragging && this.dragMode === 'touch') {
              this.handlePointerEnd(true);
            }
          };
          const onMouseDown = (e) => {
            if (e.button !== 0) return;
            this.handlePointerStart(e.clientX, e.clientY, 'mouse', e);
          };
          const onMouseMove = (e) => {
            if (this.dragging && this.dragMode === 'mouse') {
              this.handlePointerMove(e.clientX, e.clientY, e);
            }
          };
          const onMouseUp = (e) => {
            if (this.dragging && this.dragMode === 'mouse') {
              if (e.clientX !== this.startX + this.dx) {
                this.handlePointerMove(e.clientX, e.clientY, e);
              }
              this.handlePointerEnd(false, e);
            }
          };
          const onClickCapture = (e) => {
            if (Date.now() < this.suppressClickUntil) {
              e.preventDefault();
              e.stopPropagation();
            }
          };
          const onResize = () => {
            if (this.dragging) this.handlePointerEnd(true);
          };
          const onVisibilityChange = () => {
            if (this.destroyed) return;
            if (typeof document !== 'undefined' && document.hidden) {
              this.resetMotion();
              this.stopAutoplay();
            } else {
              this.scheduleAutoplay();
            }
          };

          const onBlur = () => {
            if (this.destroyed) return;
            if (this.dragging) this.handlePointerEnd(true);
          };

          this.viewportEl.addEventListener('touchstart', onTouchStart, { passive: true });
          this.viewportEl.addEventListener('touchmove', onTouchMove, { passive: false });
          this.viewportEl.addEventListener('touchend', onTouchEnd, { passive: true });
          this.viewportEl.addEventListener('touchcancel', onTouchCancel, { passive: true });
          this.viewportEl.addEventListener('mousedown', onMouseDown);
          this.viewportEl.addEventListener('click', onClickCapture, true);
          window.addEventListener('mousemove', onMouseMove);
          window.addEventListener('mouseup', onMouseUp);
          window.addEventListener('resize', onResize);
          window.addEventListener('blur', onBlur);
          document.addEventListener('visibilitychange', onVisibilityChange);

          this.handlers = {
            onTouchStart,
            onTouchMove,
            onTouchEnd,
            onTouchCancel,
            onMouseDown,
            onMouseMove,
            onMouseUp,
            onClickCapture,
            onResize,
            onBlur,
            onVisibilityChange
          };
          this.bound = true;
        },

        unbindEvents() {
          if (!this.bound || !this.handlers) return;
          const h = this.handlers;
          if (this.viewportEl) {
            this.viewportEl.removeEventListener('touchstart', h.onTouchStart);
            this.viewportEl.removeEventListener('touchmove', h.onTouchMove);
            this.viewportEl.removeEventListener('touchend', h.onTouchEnd);
            this.viewportEl.removeEventListener('touchcancel', h.onTouchCancel);
            this.viewportEl.removeEventListener('mousedown', h.onMouseDown);
            this.viewportEl.removeEventListener('click', h.onClickCapture, true);
          }
          window.removeEventListener('mousemove', h.onMouseMove);
          window.removeEventListener('mouseup', h.onMouseUp);
          window.removeEventListener('resize', h.onResize);
          window.removeEventListener('blur', h.onBlur);
          document.removeEventListener('visibilitychange', h.onVisibilityChange);
          this.handlers = null;
          this.bound = false;
        },

        update(nextConfig) {
          this.config = nextConfig;
          if (!this.ensureElements()) {
            if (this.mountRetryTimer) clearTimeout(this.mountRetryTimer);
            this.mountRetryTimer = setTimeout(() => {
              this.mountRetryTimer = null;
              if (!this.destroyed && this.config) {
                this.update(this.config);
              }
            }, 32);
            return;
          }

          const signatureChanged = nextConfig.signature !== this.lastSignature;
          if (signatureChanged) {
            this.lastSignature = nextConfig.signature;
            this.realIndex = nextConfig.canLoop ? Math.min(this.realIndex, nextConfig.count - 1) : 0;
          }
          if (signatureChanged || !nextConfig.active) {
            this.resetMotion();
          }

          if (nextConfig.jumpSeq && nextConfig.jumpSeq !== this.lastJumpSeq) {
            this.lastJumpSeq = nextConfig.jumpSeq;
            if (nextConfig.canLoop && nextConfig.active && !this.dragging) {
              this.animateTo(this.nearestTarget(nextConfig.jumpIndex));
            }
          }
          this.scheduleAutoplay();
        },

        destroy() {
          this.destroyed = true;
          this.stopAutoplay();
          this.cancelFrame();
          if (this.mountRetryTimer) {
            clearTimeout(this.mountRetryTimer);
            this.mountRetryTimer = null;
          }
          this.unbindEvents();
          this.viewportEl = null;
          this.trackEl = null;
          this.ownerInstance = null;
        }
      };

      return ctrl;
    }
  }
};
</script>
<!-- #endif -->

<style scoped>
.activity-notice-carousel {
  padding: 28rpx 24rpx 0;
  box-sizing: border-box;
}

.notice-viewport {
  position: relative;
  width: 100%;
  padding-top: 56.25%;
}

.notice-viewport--track {
  overflow: hidden;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}

.notice-viewport--draggable {
  cursor: grab;
}

.notice-viewport--draggable:active {
  cursor: grabbing;
}

.notice-viewport--two-up {
  padding-top: 28.125%;
}

.activity-notice-carousel--two-up {
  padding: 16px 12px 0;
}

.activity-notice-carousel--wide-single .notice-viewport {
  max-width: 560px;
  margin: 0 auto;
  padding-top: min(56.25%, 315px);
}

.notice-track {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: row;
  flex-wrap: nowrap;
  will-change: transform;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

.notice-viewport--draggable .notice-track {
  /* 首帧先越过前置副本，避免视图层初始化时闪到最后一张。 */
  transform: translate3d(-100%, 0, 0);
}

.notice-viewport--draggable:not(.notice-viewport--two-up) .notice-track {
  left: -8rpx;
  width: calc(100% + 16rpx);
}

.notice-viewport--draggable:not(.notice-viewport--two-up) .notice-slide-slot {
  padding: 0 8rpx;
}

.notice-track-item {
  width: 100%;
  height: 100%;
  flex: 0 0 100%;
  min-width: 100%;
  box-sizing: border-box;
}

.notice-viewport--two-up .notice-track-item {
  width: 50%;
  flex: 0 0 50%;
  min-width: 50%;
}

.notice-swiper {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

.notice-swiper-item {
  height: 100%;
  box-sizing: border-box;
}

.notice-slide-slot {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}

.activity-notice-carousel--two-up .notice-slide-slot {
  padding: 0 8px;
}

.activity-notice-carousel--two-up .notice-card {
  border-radius: 12px;
}

.notice-card {
  position: relative;
  height: 100%;
  overflow: hidden;
  border-radius: 8rpx;
  background: #efe7d6;
  box-sizing: border-box;
}

.notice-card:not(.has-image)::before {
  content: '';
  position: absolute;
  inset: 0;
  background:
    linear-gradient(115deg, rgba(255, 255, 255, 0.18) 0 26%, transparent 26% 100%),
    linear-gradient(90deg, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0));
  pointer-events: none;
}

.notice-card.is-linked {
  cursor: pointer;
}

.notice-card.is-linked:active {
  opacity: 0.88;
}

.notice-card:not(.has-image)::after {
  content: '';
  position: absolute;
  right: -50rpx;
  top: -58rpx;
  width: 420rpx;
  height: 400rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.36);
}

.notice-card.weekly {
  background: #dbe8df;
}

.notice-card.cooperation {
  background: #e9dfd4;
}

.notice-card.market {
  background: #dde5ee;
}

.notice-image {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: #efe7d6;
  pointer-events: none;
  -webkit-user-drag: none;
}

.notice-copy {
  position: relative;
  z-index: 2;
  width: 68%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 38rpx 0 38rpx 42rpx;
  box-sizing: border-box;
}

.notice-kicker {
  display: block;
  margin-bottom: 16rpx;
  color: #3b6f48;
  font-size: 28rpx;
  line-height: 36rpx;
  font-weight: 600;
}

.notice-title {
  display: block;
  color: #111111;
  font-size: 56rpx;
  line-height: 68rpx;
  font-weight: 700;
}

.notice-summary {
  display: block;
  margin-top: 18rpx;
  color: rgba(17, 17, 17, 0.72);
  font-size: 28rpx;
  line-height: 36rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notice-art {
  position: absolute;
  z-index: 2;
  right: 32rpx;
  top: 32rpx;
  bottom: 32rpx;
  width: 282rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8rpx;
  background:
    repeating-linear-gradient(
      -30deg,
      rgba(255, 255, 255, 0.44) 0,
      rgba(255, 255, 255, 0.44) 2rpx,
      transparent 2rpx,
      transparent 34rpx
    ),
    rgba(255, 255, 255, 0.18);
}

.notice-art-mark {
  color: rgba(17, 17, 17, 0.66);
  font-size: 96rpx;
  line-height: 108rpx;
  font-weight: 700;
}

.notice-dots {
  height: 52rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.notice-dot {
  width: 34rpx;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.notice-dot::before {
  content: '';
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: #e6e6e6;
  transition: background-color 0.2s ease, transform 0.2s ease;
}

.notice-dot.active::before {
  background: #cfcfcf;
  transform: scale(1.08);
}

@media (prefers-color-scheme: dark) {
  .notice-card {
    background: #d7d0c4;
  }
}
</style>
