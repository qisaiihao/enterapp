<template>
  <view class="guide-layer" :class="{ 'guide-layer--leaving': leaving }" @touchstart.stop @touchend.stop @touchmove.stop.prevent @tap.stop>
    <view v-if="box" class="guide-focus" :class="{ 'guide-focus--action': step.action }"
      :style="focusStyle" @tap.stop="activate">
      <view v-if="step.action" :class="['guide-pointer', below ? 'guide-pointer--below' : '']"></view>
    </view>
    <view v-else class="guide-shade"></view>
    <view class="guide-note" :style="noteStyle">
      <view class="guide-bird" :style="birdStyle">
        <image class="guide-blackbird" src="/static/images/icons/activities.png" mode="aspectFit" />
      </view>
      <view class="guide-heading">
        <text class="guide-chapter">{{ step.section }}　{{ step.index + 1 }} / {{ step.count }}</text>
        <view class="guide-skip" role="button" @tap.stop="finish('skip')">跳过</view>
      </view>
      <view class="guide-body" @tap.stop="read">
        <text class="guide-title">{{ step.title }}</text>
        <text class="guide-copy">{{ step.text }}</text>
        <view v-if="step.secondary || step.finish" class="guide-choices">
          <view v-if="step.secondary" class="guide-secondary" role="button" @tap.stop="finish('later')">{{ step.secondary }}</view>
          <view class="guide-primary" role="button" @tap.stop="finish('next')">{{ step.action || step.finish }}</view>
        </view>
        <view v-else-if="step.action" class="guide-hint" @tap.stop="activate">{{ box ? '点亮起的「' + step.action + '」' : step.action + ' →' }}</view>
        <view v-else class="guide-hint">点这里继续　→</view>
      </view>
      <view class="guide-track"><view class="guide-progress" :style="{ width: 100 * (step.index + 1) / step.count + '%' }"></view></view>
    </view>
  </view>
</template>

<script>
import { getNativeTabBar } from '@/utils/tabBarCompatibility.js';

export default {
  props: { step: { type: Object, required: true } },
  emits: ['next', 'skip', 'later'],
  data() {
    return { box: null, screenWidth: 375, screenHeight: 750, safeTop: 32, leaving: false, birdStyle: {} };
  },
  computed: {
    below() { return this.box && this.box.top + this.box.height / 2 < this.screenHeight / 2; },
    focusStyle() {
      const { left, top, width, height } = this.box;
      return { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' };
    },
    noteStyle() {
      const w = Math.min(332, this.screenWidth - 36);
      const h = this.step.secondary || this.step.finish ? 220 : 202;
      const box = this.box;
      const center = box ? box.left + box.width / 2 : this.screenWidth / 2;
      const preferred = box ? (this.below ? box.top + box.height + 44 : box.top - h - 25) : (this.screenHeight - h) / 2;
      const top = Math.max(this.safeTop, Math.min(this.screenHeight - h - 20, preferred));
      const left = Math.max(18, Math.min(this.screenWidth - w - 18, center - w / 2));
      return { left: left + 'px', top: top + 'px', width: w + 'px' };
    }
  },
  watch: {
    'step.index'() { this.locate(); },
    'step.target'() { this.locate(); }
  },
  mounted() {
    this.locate();
    uni.onWindowResize?.(this.locate);
  },
  beforeUnmount() {
    clearTimeout(this._measureTimer);
    clearTimeout(this._flightTimer);
    uni.offWindowResize?.(this.locate);
  },
  methods: {
    activate() {
      if (this.step.action) this.finish('next');
    },
    read() {
      if (!this.leaving && !this.step.action && !this.step.finish) this.$emit('next');
    },
    finish(event) {
      if (this.leaving) return;
      if (!this.step.secondary || this.step.page !== 1) return this.$emit(event);
      this.leaving = true;
      this._flightTimer = setTimeout(() => this.$emit(event), 330);
      const page = getCurrentPages().slice(-1)[0].$vm;
      uni.createSelectorQuery().in(page).select('.activity-entry-btn').boundingClientRect(home => {
        if (!home) return;
        const x = home.left + home.width / 2 - parseFloat(this.noteStyle.left) - 42;
        const y = home.top + home.height / 2 - parseFloat(this.noteStyle.top) - 5;
        this.birdStyle = { transform: 'translate(' + x + 'px,' + y + 'px)' };
      }).exec();
    },
    locate() {
      clearTimeout(this._measureTimer);
      const win = uni.getWindowInfo ? uni.getWindowInfo() : uni.getSystemInfoSync();
      this.screenWidth = win.windowWidth;
      this.screenHeight = win.windowHeight;
      this.safeTop = (win.safeAreaInsets?.top || win.statusBarHeight || 0) + 32;
      const { target, menu, index } = this.step;
      if (!target) { this.box = null; return; }
      this._measureTimer = setTimeout(() => {
        const parts = target.split(':');
        const selector = parts.pop();
        // H5 的 uni-view 组件会隔开页面和 GuideSpot，页面选择器可直接查询子组件。
        const page = getCurrentPages().slice(-1)[0]?.$vm;
        let vm = page?.$refs.practice || page;
        // #ifdef H5
        parts.length = 0;
        // #endif
        for (const ref of (parts[0] || '').split('/').filter(Boolean)) {
          // #ifdef MP-WEIXIN
          if (ref === 'customTabBar') { vm = getNativeTabBar(vm); break; }
          // #endif
          vm = vm?.$refs?.[ref];
        }
        const apply = rect => {
          if (this.step?.index !== index) return;
          if (!rect?.width || !rect.height || rect.top >= this.screenHeight || rect.bottom <= 0) {
            this.box = null;
            return;
          }
          const left = Math.max(3, rect.left - 5);
          const top = Math.max(3, rect.top - 5);
          this.box = { left, top, width: Math.min(rect.width + 10, this.screenWidth - left - 3),
            height: Math.min(rect.bottom - top + 5, this.screenHeight - top - 3, this.screenHeight * 0.4) };
        };
        if (!vm) return apply(null);
        const query = vm.createSelectorQuery ? vm.createSelectorQuery() : uni.createSelectorQuery().in(vm);
        if (this.step.group) {
          query.selectAll(selector).boundingClientRect(rects => {
            if (!rects?.length) return apply(null);
            const first = rects[0], last = rects[rects.length - 1];
            apply({ ...first, bottom: last.bottom, height: last.bottom - first.top, width: last.right - first.left });
          }).exec();
        } else query.select(selector).boundingClientRect(apply).exec();
      }, menu ? 320 : 70);
    }
  }
};
</script>

<style scoped>
.guide-layer { position: fixed; inset: 0; top: 0; right: 0; bottom: 0; left: 0; z-index: 120000; overflow: hidden; touch-action: none; }
.guide-shade { position: absolute; inset: 0; background: rgba(13, 20, 28, .62); }
.guide-focus {
  position: absolute; border-radius: 14px; box-sizing: border-box; box-shadow: 0 0 0 220vmax rgba(13, 20, 28, .62);
  transition: top .25s ease, left .25s ease, width .25s ease, height .25s ease;
}
.guide-focus--action { cursor: pointer; border: 2px solid #ffd77e; }
.guide-focus--action::before {
  content: ''; position: absolute; inset: -3px; border-radius: 14px; border: 2px solid #ffe5a7;
  animation: guide-pulse 1.6s ease-out infinite;
}
.guide-pointer {
  position: absolute; top: -22px; left: 50%; width: 11px; height: 11px;
  border-right: 3px solid #ffe5a7; border-bottom: 3px solid #ffe5a7; transform: translateX(-50%) rotate(45deg);
}
.guide-pointer--below { top: auto; bottom: -22px; transform: translateX(-50%) rotate(225deg); }
.guide-note {
  position: absolute; box-sizing: border-box; color: #23231d; background: #fffcf4;
  border-radius: 18px; box-shadow: 0 12px 36px rgba(0,0,0,.17);
  transition: top .32s ease, left .32s ease; padding: 13px 20px 16px;
}
.guide-bird {
  position: absolute; top: -28px; left: 9px; width: 66px; height: 66px; background: #fffcf4;
  border-radius: 50%; animation: guide-arrive .45s ease-out; transition: transform .32s ease-in-out, background .3s;
}
.guide-layer--leaving .guide-note, .guide-layer--leaving .guide-bird { background: transparent; box-shadow: none; }
.guide-layer--leaving .guide-heading, .guide-layer--leaving .guide-body, .guide-layer--leaving .guide-track, .guide-layer--leaving .guide-focus { opacity: 0; transition: opacity .2s; }
.guide-blackbird { width: 60px; height: 54px; display: block; margin: 3px auto; }
.guide-heading, .guide-choices { display: flex; align-items: center; justify-content: space-between; }
.guide-heading { padding-left: 60px; font-size: 12px; line-height: 22px; color: #75644b; }
.guide-skip { color: #625f58; margin: -10px; padding: 10px; cursor: pointer; }
.guide-body { margin-top: 10px; cursor: pointer; }
.guide-title { font-size: 19px; font-weight: 600; line-height: 26px; display: block; }
.guide-copy { margin-top: 5px; font-size: 15px; line-height: 23px; display: block; }
.guide-hint { text-align: right; color: #765128; margin-top: 11px; font-size: 13px; line-height: 22px; font-weight: 600; }
.guide-choices { margin-top: 14px; justify-content: flex-end; gap: 14px; font-size: 14px; }
.guide-primary { border-radius: 24px; padding: 9px 18px; background: #292920; color: #fffdf4; }
.guide-secondary { padding: 9px 4px; }
.guide-track { position: absolute; bottom: 0; left: 20px; right: 20px; height: 3px; background: #e9e3d7; }
.guide-progress { height: 100%; background: #c98935; transition: width .28s; }
@keyframes guide-pulse { from { transform: scale(1); opacity: 1; } to { transform: scale(1.16); opacity: 0; } }
@keyframes guide-arrive { from { opacity: 0; transform: translate(-35px, -20px) rotate(-16deg); } to { opacity: 1; transform: none; } }
</style>
