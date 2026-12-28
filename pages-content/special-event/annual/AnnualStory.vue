<template>
    <view class="annual" :style="{ '--timeline-font': timelineFont }">
        <view :class="['leaf','cover',{ active: step === 0 }]">
            <view class="masthead">
                <view v-for="(offset, i) in [0, 43.5, 54]" :key="i" :class="['strip','s' + i]">
                    <image class="original" src="/pages-content/static/annual/cover.png" mode="scaleToFill"
                        :style="{ transform: 'translateY(-' + offset + '%)' }" />
                </view>
            </view>
            <view class="begin" :class="{ pending: !status }" @tap.stop="advance">
                <text>{{ status || (autoOpen ? '加载后自动开启' : '正在加载报告…') }}</text>
            </view>
        </view>

        <template v-if="report">
            <view :class="['leaf','hello',{ active: step === 1 }]">
                <view class="hello-content">
                    <view class="name-line enter">
                        <view class="mouse"><image src="/pages-content/static/annual/greeting.png" mode="scaleToFill" /></view>
                        <text class="nickname">{{ report.nickname }}</text>
                    </view>
                    <text class="enter t1">欢迎进入{{ year }}回车键年度报告！</text>
                    <text v-if="report.joined" class="enter t2">你在{{ dateText(report.joined) }}来到回车键</text>
                    <text v-if="report.together" class="enter t3">今天是我们相遇的第{{ report.together }}天</text>
                    <view class="memory" v-if="report.first">
                        <view class="enter t4">{{ dateText(report.first.date) }}，{{ '\n' }}你在这里写下了第一首诗</view>
                        <text v-if="report.first.lines.length" class="verse enter t5">{{ report.first.lines.join('\n') }}</text>
                        <text class="enter t6">还记得当时的思绪吗</text>
                    </view>
                    <text v-else class="memory enter t4">等你在这里写下第一首诗</text>
                </view>
            </view>

            <view v-if="report.total" :class="['leaf','portfolio',{ active: step === 2 || step === 3 }]">
                <work-spread :active="step === 2 || step === 3" :colored="step >= 3"
                    :width="width * 0.96" :height="height * 0.96" :cards="report.cards"
                    :signature="signature" :nickname="report.nickname" @next="$emit('next')" @read="read" />
            </view>

            <view v-if="report.total" :class="['leaf',{ active: step === 4 }]">
                <writing-days :report="report" :active="step === 4" />
            </view>

            <view v-if="favorites.length" :class="['leaf',{ active: step === 5 }]">
                <poem-appreciation :counts="report.appreciation.counts" :favorites="favorites"
                    :signature="signature" :nickname="report.nickname" :active="step === 5" @read="read" />
            </view>

            <view v-if="report.total" :class="['leaf','words',{ active: step === 6 }]">
                <view class="word-lines">
                    <view v-if="report.cloud.length" class="enter">你的常用意象是{{ report.cloud[0].word }}</view>
                    <view v-if="report.color" class="swatch enter t1">
                        <view class="swatch-name">
                            你的爱用色卡是
                            <view v-if="!report.swatch.line" class="pigment" :style="{ backgroundColor: report.color }" />
                            <text>{{ report.swatch.name }}</text>
                        </view>
                        <view v-if="report.swatch.line" class="swatch-line"
                            :style="{ backgroundColor: report.color, color: report.swatch.textColor }">{{ report.swatch.line }}</view>
                    </view>
                </view>
                <view class="orb">
                    <view v-for="item in words" :key="item.word" class="word" :style="item.pos">
                        <text :style="{ animationDelay: item.delay }">{{ item.word }}</text>
                    </view>
                </view>
            </view>

            <view :class="['leaf','finale',{ active: step === 7 }]">
                <image v-if="poster" class="print" :src="poster" mode="aspectFit" @tap.stop="previewPoster" />
                <view v-else class="enter farewell">
                    <text v-if="!report.total">{{ year }}年，{{ '\n' }}</text>
                    很幸运{{ '\n' }}我们能一起走过这一年，{{ '\n' }}我们的朋友
                    <image class="end-sign" v-if="mediaSrc(signature, 'optional')" :src="mediaSrc(signature, 'optional')" @load="mediaReady(signature)" @error="mediaError(signature)" mode="aspectFit" />
                    <text v-else>{{ '\n\n' }}{{ report.nickname }}</text>
                    <text v-if="report.bio" class="last-bio">{{ report.bio }}</text>
                </view>
                <view class="actions">
                    <view class="action" @tap.stop="save">{{ poster ? '保存年度报告' : posterFailed ? '重新生成' : '···' }}</view>
                    <view class="action" @tap.stop="$emit('restart')">再看一次</view>
                </view>
            </view>

            <view class="paper" v-if="reading" @tap.stop="dismiss">
                <view class="enlarged" :style="{ backgroundColor: reading.bg || '#f6f4ee', color: reading.fg || '#222' }">
                    <scroll-view scroll-y class="inside" :show-scrollbar="false">
                        <view class="poem-title">{{ reading.title }}</view>
                        <text class="body">{{ reading.body }}</text>
                        <image v-if="mediaSrc(signature, 'optional')" class="end-sign" :src="mediaSrc(signature, 'optional')" @load="mediaReady(signature)" @error="mediaError(signature)" mode="aspectFit" />
                        <text v-else class="end-name">{{ report.nickname }}</text>
                    </scroll-view>
                </view>
            </view>
        </template>
        <canvas canvas-id="annualPoster" id="annualPoster" class="export" />
    </view>
</template>

<script>
import { markRaw } from 'vue';
import { account, hasSession, fetchSnapshot, preloadArt } from './source.js';
import { dateText, preparePlayback, timelineFont } from './layout.js';
import { makePoster } from './poster.js';
import WorkSpread from './WorkSpread.vue';
import WritingDays from './WritingDays.vue';
import PoemAppreciation from './PoemAppreciation.vue';
import fontManager from '@/utils/fontManager.js';
import { saveImageToAlbum } from '@/utils/shareImage.js';
import { hasAcceptedPrivacyConsent } from '@/utils/privacyConsent.js';
import { waitForLoginReady } from '@/utils/app-state.js';

const OPEN = '轻触开启';
const LOGIN = '请先登录';
const RETRY = '轻触重试';

export default {
    options: { virtualHost: true },
    components: { WorkSpread, WritingDays, PoemAppreciation },
    props: { year: Number, step: Number, width: Number, height: Number },
    emits: ['turn','restart','next'],
    data: () => ({
        timelineFont, status: '', autoOpen: false, report: null, reading: null, signature: '', poster: '', posterFailed: false
    }),
    computed: {
        favorites() {
            return (this.report?.appreciation?.top || []).map(index => {
                const { lines, title, bg, fg } = this.report.cards[index];
                return { index, excerpt: lines.join('\n') || title, bg, fg };
            });
        },
        words() {
            const scale = this.width * .87 / 1000;
            return (this.report?.cloud || []).map((item, i) => ({
                word: item.word, delay: Math.min(1250, Math.sqrt(i) * 115) + 'ms',
                pos: {
                    top: item.y / 10 + '%', left: item.x / 10 + '%', color: item.ink,
                    fontSize: item.size * scale + 'px',
                    transform: 'translate(-50%,-50%) rotate(' + (item.vertical ? 90 : 0) + 'deg)'
                }
            }));
        }
    },
    beforeUnmount() { this.invalidate(); },
    methods: {
        dateText,
        invalidate() {
            clearTimeout(this._renderTimer);
            this._run = null;
            this.report = this.reading = this._media = null;
            this.poster = this.status = this.signature = '';
            this.posterFailed = this._drawing = this.autoOpen = false;
        },
        checkOwner() {
            if (this._run && !this._demo && (!this.current(this._run) || this.status === LOGIN && account())) {
                this.start(this._opts);
            }
        },
        current(run) {
            const now = account();
            return !!run && this._run === run && (this._demo || (now?.openid === run.owner && now?.userId === run.userId));
        },
        async start(options = {}) {
            this.invalidate();
            this.$emit('restart');
            this._opts = options;
            const run = this._run = {};
            try {
                let source;
                // #ifdef H5
                if (import.meta.env.DEV && options.preview === '1') {
                    this._demo = true;
                    source = fetch('/unpackage/annual-preview.json').then(response => response.json());
                }
                // #endif
                if (!source) {
                    if (!hasAcceptedPrivacyConsent()) { this.status = RETRY; return; }
                    if (!account()) await waitForLoginReady();
                    if (this._run !== run) return;
                    const owner = account();
                    if (!owner) { this.status = hasSession() ? RETRY : LOGIN; return; }
                    run.owner = owner.openid;
                    run.userId = owner.userId;
                    source = fetchSnapshot(this, owner, this.year);
                }
                const font = fontManager.ensureFontAvailable('汇文明朝').catch(() => null);
                const data = await source;
                if (!this.current(run)) return this.checkOwner();
                this.report = markRaw(preparePlayback(data));
                this.status = OPEN;
                if (this.autoOpen) this.$nextTick(() => {
                    if (this._run === run && this.autoOpen) this.advance();
                });
                const art = preloadArt(data).catch(() => ({}));
                const media = await Promise.race([art, new Promise(resolve => setTimeout(() => resolve({}), 7500))]);
                if (!this.current(run)) return;
                this.signature = media.signature?.path || '';
                // 文字和署名可先展示，Canvas 绘制仍等待当前页面的字体注册。
                await font;
                if (!this.current(run)) return;
                this._media = media;
                this._renderTimer = setTimeout(() => this.preparePoster(run), 120);
            } catch (e) {
                if (this._run !== run) return;
                if (!this.current(run)) return this.checkOwner();
                // A failed report check does not invalidate the App's existing login.
                this.status = ({ NOT_READY: '12月25日见',
                    NO_REPORT: '暂无年度报告', INVALID: '暂无年度报告' })[e.message] || RETRY;
            }
        },
        async preparePoster(run) {
            if (!this.current(run) || this._drawing || !this.report || !this._media) return;
            this._drawing = true;
            this.posterFailed = false;
            try {
                const file = await makePoster(this, this.report, this._media);
                if (this.current(run)) this.poster = file;
            } catch (error) {
                if (this.current(run)) this.posterFailed = true;
            } finally {
                if (this.current(run)) this._drawing = false;
            }
        },
        advance() {
            if (this.reading || this.step === 7) return;
            if (!this.status) { this.autoOpen = true; return; }
            this.autoOpen = false;
            if (this.status === LOGIN) {
                if (hasSession()) return this.start(this._opts);
                uni.navigateTo({ url: '/pages/login/login' });
                return;
            }
            if (this.status === RETRY) { this.start(this._opts); return; }
            if (!this.report) return;
            if (!this.current(this._run)) return this.checkOwner();
            this.move(1);
        },
        previous() {
            if (!this.report || this.reading) return;
            if (!this.current(this._run)) return this.checkOwner();
            this.move(-1);
        },
        move(direction) {
            const steps = this.report.total ? [0, 1, 2, 3, 4] : [0, 1];
            if (this.favorites.length) steps.push(5);
            if (this.report.total && (this.report.cloud.length || this.report.color)) steps.push(6);
            steps.push(7);
            const target = steps[steps.indexOf(this.step) + direction];
            if (target === undefined) return;
            const rearrange = (this.step === 2 && target === 3) || (this.step === 3 && target === 2);
            this.$emit('turn', target, rearrange ? 850 : 480);
        },
        read(i) { if (this.step === 3 || this.step === 5) this.reading = this.report.cards[i]; },
        dismiss() {
            if (!this.reading) return false;
            this.reading = null;
            return true;
        },
        previewPoster() {
            if (this.poster) uni.previewImage({ urls: [this.poster], current: this.poster });
        },
        async save() {
            if (!this.current(this._run)) return this.checkOwner();
            if (!this.poster) return this.preparePoster(this._run);
            // #ifdef H5
            const link = document.createElement('a');
            link.href = this.poster;
            link.download = '回车键-' + this.year + '-年度报告.png';
            link.click();
            // #endif
            // #ifndef H5
            try {
                await saveImageToAlbum(this.poster);
                uni.showToast({ title: '已保存', icon: 'success' });
            } catch (_) { this.previewPoster(); }
            // #endif
        }
    }
};
</script>

<style scoped>
.annual, .leaf, .paper { position: absolute; top: 0; left: 0; right: 0; bottom: 0; }
.annual { font-family: 'Huiwen-mincho','汇文明朝',serif; }
.leaf { display: flex; align-items: center; justify-content: center; flex-direction: column;
    opacity: 0; visibility: hidden; pointer-events: none; transform: translate3d(0, -10px, 0);
    transition: opacity .34s ease, visibility 0s .4s, transform .43s ease; }
.leaf.active { opacity: 1; visibility: visible; transform: translate3d(0,0,0); pointer-events: auto; z-index: 2;
    transition: opacity .46s .1s ease, transform .63s .06s cubic-bezier(.16,.66,.26,1); }
.enter { white-space: pre-line; }
.active .enter, .paper { animation: appear .64s cubic-bezier(.21,.65,.31,1) backwards; }
.active .t1 { animation-delay: .16s; }
.hello.active .enter { animation-duration: .8s; }
.hello.active .t1 { animation-delay: .27s; }
.hello.active .t2 { animation-delay: .54s; }
.hello.active .t3 { animation-delay: .81s; }
.hello.active .t4 { animation-delay: 1.08s; }
.hello.active .t5 { animation-delay: 1.36s; }
.hello.active .t6 { animation-delay: 1.76s; }
.masthead { position: relative; width: 100%; height: 26.73em; flex-shrink: 0; transform: translateY(-.6em); }
.strip { position: absolute; width: 100%; overflow: hidden; }
.original { display: block; width: 100%; height: 26.73em; }
.s0 { top: 0; height: 43.5%; }
.s1 { top: 43.5%; height: 10.5%; }
.s2 { top: 54%; height: 46%; }
.active .strip { animation: appear .85s cubic-bezier(.22,.64,.23,1) backwards; }
.active .s1 { animation-delay: .22s; }
.active .s2 { animation-delay: .4s; }
.begin { position: absolute; bottom: 4.2%; font-size: .78em; color: #756e69; padding: 1em; letter-spacing: .13em; cursor: pointer; }
.active .begin { animation: appear .75s .68s ease backwards; }
.active .pending { animation: wait 1.2s infinite ease-in-out; }
.hello-content { height: 89%; width: 86%; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    text-align: center; font-size: 1.02em; line-height: 1.49; }
.name-line { width: 100%; display: flex; gap: .88em; align-items: flex-end; }
.nickname { font-size: 1.57em; max-width: 69%; line-height: 1.15; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mouse { width: 4.55em; height: 3.26em; overflow: hidden; position: relative; }
.mouse image { position: absolute; width: 21.23em; height: 28.38em; top: -3.12em; left: -2.01em; }
.memory { width: 98%; display: flex; flex-direction: column; align-items: flex-end; text-align: right; line-height: 1.56; gap: 1em; }
.verse { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; max-width: 94%; overflow: hidden;
    font-size: .79em; line-height: 1.5; word-break: break-all; color: #7c706e; }
.portfolio { top: 2%; bottom: 2%; left: 2%; right: 2%; }
.words { justify-content: space-evenly; }
.word-lines { width: 84%; line-height: 1.5; font-size: 1.03em; }
.swatch { margin-top: .92em; }
.swatch-name { display: flex; align-items: baseline; gap: .42em; }
.swatch-name text { font-size: .74em; }
.swatch-line { margin-top: .7em; padding: .82em .9em; border-radius: .5em; font-size: .79em;
    line-height: 1.4; box-shadow: 0 .15em .4em rgba(0,0,0,.1); }
.pigment { width: 1.86em; height: .96em; align-self: center; border-radius: .1em; box-shadow: inset 0 0 0 1px rgba(0,0,0,.09); }
.orb { width: 87%; height: 17.4em; position: relative; font-family: 'PingFang SC',sans-serif; }
.word { position: absolute; white-space: nowrap; line-height: 1; }
.word text { display: inline-block; }
.active .word text { animation: unfold .56s cubic-bezier(.21,.68,.32,1) backwards; }
.print { width: 100%; height: 26.73em; max-height: 88%; }
.farewell { text-align: right; white-space: pre-line; line-height: 1.8; width: 77%; }
.last-bio { margin-top: 3em; display: block; font-size: .82em; }
.actions { height: 11%; display: flex; justify-content: center; align-items: center; width: 100%; gap: 1em; }
.action { font-size: .85em; cursor: pointer; padding: .5em .26em; border-bottom: 1px solid #96988e; }
.export { width: 1242px; height: 1660px; position: fixed; top: 0; left: -4000px; pointer-events: none; }
.paper { background: rgba(255,255,255,.87); display: flex; justify-content: center; align-items: center; z-index: 5; animation-duration: .28s; }
.enlarged { width: 85%; height: 80%; box-sizing: border-box; padding: 1.8em 1.4em; border-radius: .55em; box-shadow: 0 5px 25px rgba(30,20,10,.05); }
.inside { height: 100%; }
.poem-title { font-size: 1.21em; margin-bottom: 1.4em; }
.body { white-space: pre-wrap; font-size: .94em; line-height: 1.86; word-break: break-all; }
.end-name { display: block; text-align: right; margin-top: 1.5em; }
.end-sign { display: block; margin: 1.5em 0 0 auto; width: 4.2em; height: 2.3em; }
@keyframes appear { from { opacity: 0; transform: translate3d(0,13px,0); } }
@keyframes unfold { from { opacity: 0; transform: scale(.72); } }
@keyframes wait { 50% { opacity: .25; } }
</style>
