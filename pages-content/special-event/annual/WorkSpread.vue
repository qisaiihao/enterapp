<template>
    <view :class="['spread', { colored, active }]">
        <scroll-view class="works" :style="{ width: area + 'px' }" scroll-y :show-scrollbar="false"
            :scroll-top="scrollTarget" :scroll-with-animation="true" @scroll="rememberScroll">
            <view :style="{ height: Math.max(height, colored ? grid.height : track.height) + 'px', position: 'relative', overflow: 'hidden' }">
                <view class="branches">
                    <view v-for="(head, i) in track.headings" :key="i" class="branch"
                        :style="{ left: (head.x + trackLeft) + 'px', top: (head.y + trackTop) + 'px', height: (head.bottom - head.y) + 'px', fontSize: font + 'px' }">
                        <text class="month">{{ head.label }}</text>
                    </view>
                </view>
                <view v-for="(item, i) in pieces" :key="i" class="piece"
                    :style="colored ? item.grid : item.track">
                    <view class="tile" :style="item.tile" @tap.stop="open(i)">
                        <view class="excerpt">{{ item.excerpt }}</view>
                        <image v-if="mediaSrc(signature, 'optional')" class="sign" :src="mediaSrc(signature, 'optional')" @load="mediaReady(signature)" @error="mediaError(signature)" mode="aspectFit" />
                        <text v-else class="sign name">{{ nickname }}</text>
                    </view>
                    <text class="day">{{ item.day }}</text>
                    <text class="title" :style="colored ? item.small : item.large">{{ item.title }}</text>
                </view>
            </view>
        </scroll-view>
        <view class="vertical" :style="{ fontSize: Math.min(width * 0.081, height * 0.063) + 'px' }">
            <text v-for="(ch, i) in label" :key="i" :class="{ digits: i === 9 }">{{ ch }}</text>
        </view>
    </view>
</template>
<script>
import { timeline } from './layout.js';

export default {
    options: { virtualHost: true },
    props: {
        cards: Array, active: Boolean, colored: Boolean, width: Number, height: Number,
        signature: String, nickname: String
    },
    emits: ['read', 'next'],
    data: () => ({ scrollTarget: 0 }),
    computed: {
        label() { return [...'这一年，你一共写了', String(this.cards.length), '首', '诗']; },
        area() { return Math.floor(this.width * 0.81); },
        columns() { return this.cards.length > 14 ? 2 : 1; },
        trackLeft() { return this.columns === 1 ? this.area * 0.14 : this.area * 0.025; },
        trackTop() { return Math.max(0, this.height - this.track.height) * .42; },
        font() { return this.width * (this.columns > 1 ? 0.031 : 0.043); },
        track() { return timeline(this.cards, this.area, this.height, this.columns, this.font); },
        grid() {
            if (this.cards.length <= 10) {
                const cols = this.cards.length <= 3 ? 1 : 2;
                const rows = Math.ceil(this.cards.length / cols);
                const column = this.area / cols;
                const pitch = Math.min(column * 1.25, this.height / rows);
                return { cols, column, pitch, height: rows * pitch };
            }
            let cols = 3;
            while (cols < 6 && Math.ceil(this.cards.length / cols) * this.area / cols > this.height) cols++;
            const pitch = Math.min(this.area / cols, this.height / 2.3);
            const rows = Math.ceil(this.cards.length / cols);
            return { cols, column: pitch, pitch, height: rows * pitch };
        },
        pieces() {
            const { pitch, column, cols } = this.grid;
            const width = column * .947;
            const height = pitch * .947;
            const size = Math.min(width, height * 1.35);
            const font = this.font;
            const left = (this.area - column * cols) / 2;
            const trackOffset = this.trackLeft;
            const gridTop = Math.max(0, this.height - this.grid.height) * .42;
            const trackWidth = this.area / this.columns - font * 1.75 - trackOffset;
            const place = (x, y, delay) => ({
                transform: 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)',
                transitionDelay: delay + 'ms', fontSize: font + 'px'
            });
            return this.cards.map((card, i) => {
                const pos = this.track.positions[i];
                const delay = Math.min(i, 24) * 9;
                const fg = card.fg || '#191817';
                const scale = size * 0.078 / font;
                return {
                    day: pos.day, title: card.title, excerpt: card.lines.join('\n'),
                    track: place(pos.x + font * 1.2 + trackOffset, pos.y + this.trackTop, delay),
                    grid: place(left + (i % cols) * column, gridTop + Math.floor(i / cols) * pitch, delay),
                    tile: { backgroundColor: card.bg || '#f6f4ee', color: fg, width: width + 'px',
                        height: height + 'px', fontSize: size * .061 + 'px', transitionDelay: delay + 'ms' },
                    small: { width: (width * .85 / scale) + 'px', color: fg,
                        transform: 'translate(' + (width * .08) + 'px,' + (height * .08) + 'px) scale(' + scale + ')' },
                    large: { width: trackWidth + 'px', transform: 'translate(0,1.04em) scale(1)' }
                };
            });
        }
    },
    watch: {
        colored(value) {
            const y = this._scrollY || 0;
            if (y < 1 && this.scrollTarget === 0) return;
            const { pitch, cols } = this.grid;
            const rows = this.track.positions;
            const index = value ? rows.findIndex(p => p.y >= y) : Math.floor(y / pitch) * cols;
            this.scrollTarget = y;
            this.$nextTick(() => {
                this.scrollTarget = value ? Math.floor(Math.max(0, index) / cols) * pitch : (rows[index]?.y || 0);
            });
        },
        active(visible) {
            if (!visible && this._scrollY) {
                this.scrollTarget = this._scrollY;
                this.$nextTick(() => { this.scrollTarget = 0; });
            }
        }
    },
    methods: {
        open(i) { this.colored ? this.$emit('read', i) : this.$emit('next'); },
        rememberScroll(e) { this._scrollY = e.detail?.scrollTop ?? e.target?.scrollTop ?? 0; }
    }
};
</script>
<style scoped>
.spread { width: 100%; height: 100%; display: flex; align-items: center; justify-content: space-between; }
.works { height: 100%; font-family: var(--timeline-font, sans-serif); }
.colored .title, .tile { font-family: 'Songti SC','Noto Serif CJK SC',serif; }
.vertical { flex: 1; display: flex; align-items: center; flex-direction: column; line-height: 1.24; }
.digits { line-height: 1.65; font-size: .84em; letter-spacing: -.07em; }
.branches, .day { transition: opacity .32s ease; }
.branch { position: absolute; border-left: 1px solid #809076; padding-left: .9em; color: #809076; line-height: 1.3; }
.month { font-size: 1em; font-weight: 600; }
.month::before { content: ''; position: absolute; left: 0; top: .6em; background: currentColor; width: .55em; height: 1px; }
.piece { position: absolute; left: 1px; top: 0; line-height: 1.25; transition: transform .76s cubic-bezier(.2,.74,.2,1); }
.title, .day, .tile { position: absolute; top: 0; left: 0; display: block; }
.title, .day { white-space: nowrap; pointer-events: none; }
.day { font-size: .85em; color: #999; }
.title { color: #333; line-height: 1.5; overflow: hidden; text-overflow: ellipsis; transform-origin: 0 0; transition: transform .68s cubic-bezier(.2,.74,.2,1), color .45s; }
.colored .title { line-height: 1.25; }
.tile { opacity: 0; transform: scale(.7); pointer-events: none; border-radius: .88em; transition: transform .69s ease, opacity .46s ease; }
.excerpt { position: absolute; left: 8%; right: 8%; top: 25%; white-space: pre-line; line-height: 1.68; max-height: 50%; overflow: hidden; word-break: break-all; }
.sign { position: absolute; width: 20%; height: 12%; bottom: 8%; right: 7%; }
.name { width: 72%; text-align: right; font-size: 1.18em; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.colored .tile { opacity: 1; pointer-events: auto; transform: scale(1); }
.colored .branches, .colored .day { opacity: 0; pointer-events: none; }
.colored .branches { visibility: hidden; }
.active:not(.colored) .branch { transform-origin: 0 0; animation: grow .83s ease both; }
@keyframes grow { from { opacity: 0; transform: scaleY(.3); } to { opacity: 1; transform: scaleY(1); } }
</style>
