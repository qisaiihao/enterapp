<template>
  <view v-if="settings.visible !== false" class="signature-space"
    :style="{ height: creation ? (height + 12) + 'rpx' : '0' }">
    <view class="signature-plane" :class="{ 'is-editing': editing }" :style="{ inset: inset + 'rpx' }"
      @touchstart="startPinch" @touchmove="moveDrag" @touchend="finishDrag" @touchcancel="cancelDrag">
      <view :class="[small ? 'user-signature-small' : 'user-signature', { 'can-drag': editing }]"
        class="signature-handle" :style="handleStyle"
        @touchstart.stop="startDrag($event, 'move')" @touchmove.stop.prevent="moveDrag"
        @mousedown.stop.prevent="startMouseDrag($event, 'move')">
        <image v-if="mediaSrc(src, 'optional')" :class="small ? 'signature-image-small' : 'signature-image'"
          :src="mediaSrc(src, 'optional')" @load="mediaReady(src)" @error="mediaError(src)"
          mode="aspectFit" :webp="true" :show-menu-by-longpress="false" />
        <view v-if="editing" class="signature-resize" :class="{ 'resize-small': height <= 32 }" aria-label="拖动缩放签名"
          @touchstart.stop="startDrag($event, 'resize')" @mousedown.stop.prevent="startMouseDrag($event, 'resize')">
          <view class="resize-icon"><view class="resize-arrow"></view></view>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
// #ifdef H5
import { getWindowInfoCompat } from '@/utils/system-info.js';
// #endif

function pinch(touches) {
  const [a, b] = touches;
  return {
    clientX: (a.clientX + b.clientX) / 2,
    clientY: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  };
}

export default {
  name: 'PoemSignature',
  emits: ['change'],
  props: {
    src: String,
    settings: { type: Object, default: () => ({}) },
    small: Boolean,
    vertical: Boolean,
    creation: Boolean,
    series: Boolean,
    editing: Boolean
  },
  data() {
    return { pending: null, inset: 10 };
  },
  computed: {
    height() {
      return (this.small ? 50 : 90) * (this.pending?.size || this.settings.size || 100) / 100;
    },
    handleStyle() {
      const style = { width: this.height * 2 + 'rpx', height: this.height + 'rpx' };
      const point = this.pending?.position || this.settings.position;
      if (!point) {
        style[this.vertical ? 'left' : 'right'] = '50rpx';
        style.bottom = this.creation ? (this.series ? '50rpx' : '16rpx') : this.small ? '20rpx' : this.series ? '10rpx' : '0';
      } else {
        // 横向按可移动宽度定位。纵向固定距卡底的 rpx，短卡片最多移到上边缘。
        style.left = point.x * 100 + '%';
        if (Number.isFinite(point.bottom)) {
          style.bottom = `clamp(0px, ${Math.max(0, point.bottom - this.inset)}rpx, 100% - ${this.height}rpx)`;
          style.transform = `translateX(${-point.x * 100}%)`;
        } else {
          // 没有个人设置的旧帖仍使用原来按高度保存的坐标。
          style.top = point.y * 100 + '%';
          style.transform = `translate(${-point.x * 100}%, ${-point.y * 100}%)`;
        }
      }
      return style;
    }
  },
  beforeUnmount() { this.cancelDrag(); },
  methods: {
    startPinch(event) {
      if (event.touches.length === 2) this.startDrag(event, 'pinch');
    },
    startDrag(event, mode) {
      if (!this.editing) return;
      if (event.touches?.length === 2) mode = 'pinch';
      const start = mode === 'pinch' ? pinch(event.touches) : event.touches?.[0] || event;
      const drag = this._drag = {
        mode, x: start.clientX, y: start.clientY, distance: start.distance,
        size: this.pending?.size || this.settings.size || 100,
        pxPerRpx: uni.upx2px(500) / 500
      };
      const query = uni.createSelectorQuery().in(this);
      query.select('.signature-plane').boundingClientRect();
      query.select('.signature-handle').boundingClientRect();
      query.exec(([plane, handle]) => {
        if (this._drag !== drag || !plane || !handle) return;
        // 手机会把靠近缩放按钮的触点吸附到按钮上，选框内的起点始终用于移动。
        if (drag.mode === 'resize' && drag.x <= handle.right && drag.y <= handle.bottom) drag.mode = 'move';
        Object.assign(drag, { plane, handle });
        if (drag.latest) this.transformSignature(drag, drag.latest);
        if (drag.ended) this.commitDrag();
      });
    },
    transformSignature(drag, touch) {
      const { plane, handle, mode } = drag;
      const dx = touch.clientX - drag.x;
      const dy = touch.clientY - drag.y;
      let scale = 1;
      if (mode === 'resize') {
        // 沿选框对角线等比缩放，左上角固定。
        scale += (dx * handle.width + dy * handle.height) / (handle.width ** 2 + handle.height ** 2);
      } else if (mode === 'pinch') {
        scale = touch.distance / Math.max(1, drag.distance);
      }
      const size = Math.max(25, Math.min(150, Math.round(drag.size * scale)));
      const width = handle.width * size / drag.size;
      const height = handle.height * size / drag.size;
      let x = handle.left - plane.left;
      let y = handle.top - plane.top;
      if (mode !== 'resize') {
        x += dx + (handle.width - width) / 2;
        y += dy + (handle.height - height) / 2;
      }
      const roomX = plane.width - width;
      // 有创作信息时，签名占位随缩放一起变高，可移动高度不变。
      const roomY = Math.max(0, plane.height - (this.creation ? handle.height : height));
      const bottom = Math.max(0, Math.min(roomY, roomY - y));
      this.pending = {
        size,
        position: {
          x: roomX > 0 ? Math.max(0, Math.min(1, x / roomX)) : 0,
          bottom: this.inset + Math.round(bottom / drag.pxPerRpx)
        }
      };
    },
    moveDrag(event) {
      const drag = this._drag;
      if (!drag) return;
      if (drag.mode === 'pinch' && event.touches.length < 2) return;
      let point = drag.mode === 'pinch' ? pinch(event.touches) : event.touches?.[0] || event;
      // H5 的 mousedown 已扣除导航栏高度，window 上的原生移动和松开事件也需对齐。
      if (drag.windowTop) point = { clientX: point.clientX, clientY: point.clientY - drag.windowTop };
      // 轻触时起止坐标可能有亚像素差，不要因此把默认位置变成自定义位置。
      if (!drag.latest && drag.mode !== 'pinch' && Math.hypot(point.clientX - drag.x, point.clientY - drag.y) < 1) return;
      drag.latest = point;
      if (drag.plane) this.transformSignature(drag, point);
    },
    startMouseDrag(event, mode) {
      // #ifdef H5
      if (!this.editing) return;
      this.startDrag(event, mode);
      this._drag.windowTop = getWindowInfoCompat().windowTop || 0;
      window.addEventListener('mousemove', this.moveDrag);
      window.addEventListener('mouseup', this.finishDrag);
      // #endif
    },
    finishDrag(event) {
      const drag = this._drag;
      if (!drag) return;
      const end = event.changedTouches?.[0] || event;
      if (drag.mode !== 'pinch' && (end.clientX !== drag.x || end.clientY !== drag.y)) {
        this.moveDrag(end);
      }
      if (!drag.plane && drag.latest) {
        drag.ended = true;
        return;
      }
      this.commitDrag();
    },
    commitDrag() {
      if (this.pending) this.$emit('change', this.pending);
      this.cancelDrag();
    },
    cancelDrag() {
      if (!this._drag) return;
      this._drag = null;
      this.pending = null;
      // #ifdef H5
      window.removeEventListener('mousemove', this.moveDrag);
      window.removeEventListener('mouseup', this.finishDrag);
      // #endif
    }
  }
};
</script>

<style scoped>
.signature-space { pointer-events: none; }
.signature-plane {
  position: absolute;
  z-index: 10;
  pointer-events: none;
}
.signature-handle { position: absolute; max-width: 100%; max-height: 100%; }
.signature-plane.is-editing { pointer-events: auto; touch-action: pan-y; }
.signature-handle.can-drag { pointer-events: auto; touch-action: none; cursor: grab; user-select: none; }
.signature-handle.can-drag::before { content: ''; position: absolute; inset: -10px; }
.signature-handle.can-drag {
  outline: 1.5px solid #28705c;
  box-shadow: 0 0 0 2px rgba(255,255,255,.8);
  border-radius: 4px;
}
.signature-resize {
  position: absolute;
  left: 100%;
  top: 100%;
  margin: -12px 0 0 -12px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  cursor: nwse-resize;
  display: flex;
  align-items: center;
  justify-content: center;
}
.signature-resize.resize-small { margin: -5px 0 0 -5px; }
.resize-icon {
  box-sizing: border-box;
  width: 24px;
  height: 24px;
  background: #28705c;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 1px 4px rgba(0,0,0,.18);
  display: flex;
  align-items: center;
  justify-content: center;
}
.resize-arrow {
  position: relative;
  width: 14px;
  height: 2px;
  background: #fff;
  transform: rotate(45deg);
}
.resize-arrow::before, .resize-arrow::after {
  content: '';
  position: absolute;
  box-sizing: border-box;
  width: 7px;
  height: 7px;
  border: solid #fff;
  border-width: 2px 0 0 2px;
  top: -2.5px;
}
.resize-arrow::before { left: 0; transform: rotate(-45deg); }
.resize-arrow::after { right: 0; transform: rotate(135deg); }
.signature-image, .signature-image-small {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  opacity: 0.8;
  filter: drop-shadow(0 2rpx 4rpx rgba(0,0,0,.1));
  /* #ifdef MP-WEIXIN */
  image-rendering: -webkit-optimize-contrast;
  /* #endif */
}
.signature-image-small { opacity: 0.6; }
</style>
