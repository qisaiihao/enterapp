<template>
  <view class="app-toast app-motion-root app-motion-center"
    :class="[toast.leaving ? 'app-motion-leave' : 'app-motion-enter', {
      'app-toast--masked': toast.mask,
      'app-toast--dark': appThemeMode === 'dark'
    }]"
    @tap.stop @touchmove.stop.prevent>
    <view class="app-toast__pill app-motion-panel" role="status" aria-live="polite" aria-atomic="true">
      <view v-if="toast.icon === 'loading'" class="app-toast__icon" aria-hidden="true">
        <view class="app-toast__seed" />
        <image class="app-toast__ink app-toast__orbit" src="/static/images/newicons/toast-orbit.svg" mode="aspectFit" />
      </view>
      <view v-else-if="toast.icon === 'success'" class="app-toast__icon" aria-hidden="true">
        <view class="app-toast__stroke" />
        <image class="app-toast__ink" src="/static/images/newicons/toast-check.svg" mode="aspectFit" />
      </view>
      <text class="app-toast__title">{{ toast.title }}</text>
    </view>
  </view>
</template>

<script>
export default {
  name: 'AppToast',
  options: { virtualHost: true },
  props: { toast: { type: Object, required: true } }
};
</script>

<style scoped>
.app-toast {
  position: fixed;
  inset: 0;
  z-index: 1000002;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.app-toast--masked { pointer-events: auto; }
.app-toast__pill {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  max-width: 85%;
  max-width: min(85%, 440px);
  min-height: 48px;
  padding: 10px 24px;
  border-radius: 24px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  background: #fff;
  color: #111;
  box-shadow: 0 5px 22px rgba(28, 24, 18, 0.12), 0 1px 4px rgba(28, 24, 18, 0.035);
}
.app-toast__title {
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.5;
  text-align: center;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.app-toast__icon {
  position: relative;
  flex: none;
  width: 28px;
  height: 28px;
  margin-right: 13px;
}
.app-toast__ink {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.app-toast__seed, .app-toast__stroke {
  position: absolute;
  background: #dfb66e;
  border-radius: 50%;
}
.app-toast__seed {
  left: 5px;
  top: 9px;
  width: 18px;
  height: 10px;
  box-sizing: border-box;
  border: 1.5px solid currentColor;
  transform: rotate(-36deg);
}
.app-toast__stroke {
  left: 1px;
  top: 17px;
  width: 23px;
  height: 9px;
  transform: rotate(-12deg);
}
.app-toast--dark .app-toast__pill {
  background: #27272c;
  color: #f4f1ea;
  box-shadow: 0 5px 22px rgba(0, 0, 0, 0.32);
}
.app-toast--dark .app-toast__ink { filter: invert(1); }
.app-toast__orbit { animation: toast-orbit 1.1s linear infinite; }
@keyframes toast-orbit {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .app-toast__orbit { animation: none; }
}
</style>
