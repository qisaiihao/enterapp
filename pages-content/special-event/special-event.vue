<template>
    <view class="event-page" @touchstart="touchStart" @touchend="touchEnd" @tap="next">
        <view class="close" :style="{ top: top + 'px' }" @tap.stop="close" role="button" aria-label="关闭"></view>
        <view class="booklet" :style="bookStyle">
            <annual-story v-if="eventType === 'annual-report'" ref="story" :year="year" :step="step"
                :width="width" :height="height" @turn="turn" @next="next" @restart="restart" />
        </view>
        <app-overlay-host />
    </view>
</template>
<script>
import { buildLayoutSnapshot } from '@/utils/layout.js';
import AnnualStory from './annual/AnnualStory.vue';

export default {
    components: { AnnualStory },
    data() {
        return { eventType: 'annual-report', year: 2026, step: 0, top: 0, width: 375, height: 650 };
    },
    computed: {
        bookStyle() {
            return { width: this.width + 'px', height: this.height + 'px', top: this.top + 43 + 'px',
                fontSize: (this.width / 20) + 'px' };
        }
    },
    onLoad(options = {}) {
        this.resize();
        this._options = options || {};
        if (options.type && options.type !== this.eventType) return this.close();
        if (options.year) this.year = Number(options.year);
    },
    onReady() {
        this._ready = true;
        this.$refs.story?.start(this._options);
        // #ifdef H5
        this._keyHandler = event => {
            if (event.key === 'Escape') this.close();
            if (event.key === 'ArrowLeft') this.previous();
            if (event.key === 'ArrowRight' || event.key === ' ') this.next();
        };
        window.addEventListener('keydown', this._keyHandler);
        // #endif
    },
    onResize() { this.resize(); },
    onShow() { if (this._ready) this.$refs.story?.checkOwner(); },
    onBackPress() { return this.$refs.story?.dismiss() || false; },
    onUnload() {
        // #ifdef H5
        window.removeEventListener('keydown', this._keyHandler);
        // #endif
    },
    methods: {
        resize() {
            const { safeAreaInsets, windowWidth, windowHeight } = buildLayoutSnapshot();
            this.top = safeAreaInsets.top;
            this.height = Math.max(175, windowHeight - this.top - safeAreaInsets.bottom - 60);
            this.width = Math.floor(Math.min(windowWidth - safeAreaInsets.left - safeAreaInsets.right, this.height * .75, 630));
        },
        touchStart(e) { this._touch = e.touches?.[0]; },
        touchEnd(e) {
            const start = this._touch;
            const end = e.changedTouches?.[0];
            this._touch = null;
            if (!start || !end || this.$refs.story?.reading) return;
            const x = end.clientX - start.clientX;
            const y = end.clientY - start.clientY;
            if (Math.abs(x) < 35 || Math.abs(x) < 1.35 * Math.abs(y)) return;
            if (x < 0) this.next();
            else this.previous();
        },
        turn(n, duration = 480) {
            if (Date.now() < this._locked || this.step === n) return;
            this._locked = Date.now() + duration;
            this.step = n;
        },
        restart() { this._locked = 0; this.turn(0); },
        previous() { if (this.step) this.$refs.story?.previous(); },
        next() { if (!(Date.now() < this._locked)) this.$refs.story?.advance(); },
        close() {
            if (this.$refs.story?.dismiss()) return;
            if (getCurrentPages().length > 1) uni.navigateBack();
            else uni.switchTab({ url: '/pages/activity/activity' });
        }
    }
};
</script>
<style scoped>
.event-page { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: white; color: #111; overflow: hidden;
    -webkit-tap-highlight-color: transparent; -webkit-user-select: none; user-select: none; }
.booklet { position: absolute; left: 50%; transform: translateX(-50%); font-family: 'Huiwen-mincho','汇文明朝',serif; }
.close { position: absolute; left: 7px; width: 44px; height: 44px; z-index: 10; cursor: pointer; }
.close::before, .close::after { content: ''; width: 17px; height: 1.35px; background: #494844; position: absolute; top: 22px; left: 14px; transform: rotate(45deg); }
.close::after { transform: rotate(-45deg); }
</style>
