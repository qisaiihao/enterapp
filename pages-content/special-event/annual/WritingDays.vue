<template>
    <view class="days" :class="{ playing: active }">
        <view>
            <view class="year">
                <view class="months"><text v-for="n in 12" :key="n">{{ n }}月</text></view>
                <view class="matrix">
                    <view v-for="(level, i) in report.grid" :key="i" :class="['cell', { lit: level > 0 }]"
                        :style="{ backgroundColor: level < 0 ? '#eef0e7' : greens[level], animationDelay: (i * 2.4) + 'ms' }" />
                </view>
            </view>
            <view class="total">这一年，你的创作天数是{{ report.days }}天</view>
        </view>
        <view class="peak">
            <view class="facts">
                <view>在{{ report.month }}月，</view>
                <view>你一共写了{{ report.peak }}首诗</view>
                <view>是创作最多的一个月</view>
            </view>
            <view class="calendar">
                <view class="legend">{{ report.year }} 年 {{ report.month }} 月</view>
                <view class="week">
                    <text v-for="d in week" :key="d">{{ d }}</text>
                </view>
                <view class="month">
                    <view class="square" v-for="(cell, i) in report.monthGrid" :key="i"
                        :style="{ backgroundColor: cell ? greens[cell.level] : 'transparent' }">
                        <text v-if="cell">{{ cell.day }}</text>
                        <view v-if="cell && cell.level" class="dot" />
                    </view>
                </view>
            </view>
        </view>
        <view class="samples">
            <view class="label">{{ report.year }}年{{ report.month }}月</view>
            <scroll-view class="pairs" scroll-y>
                <view class="month-works">
                    <view class="pair" v-for="index in report.monthWorks" :key="index">
                        <view class="book">
                            <text class="date">{{ report.cards[index].date.slice(-2) }}日</text>
                            <text class="poem-name">{{ report.cards[index].title }}</text>
                        </view>
                        <text class="fragment">{{ report.cards[index].lines.join('\n') }}</text>
                    </view>
                </view>
            </scroll-view>
        </view>
    </view>
</template>
<script>
import { greens } from './layout.js';
export default {
    options: { virtualHost: true },
    props: { report: Object, active: Boolean },
    data: () => ({ greens, week: [...'一二三四五六日'] })
};
</script>
<style scoped>
.days { display: flex; flex-direction: column; justify-content: space-between; width: 100%; height: 98%; }
.year, .calendar { font-family: -apple-system,'PingFang SC',sans-serif; color: #789167; background: #f1f3eb; }
.year { padding: .75em .65em; }
.months { display: grid; grid-template-columns: repeat(12,1fr); font-size: .5em; padding-bottom: 1em; }
.matrix { display: grid; grid-template-rows: repeat(7, .39em); grid-auto-flow: column; gap: .071em; }
.cell { border-radius: .065em; }
.total { text-align: center; margin-top: 1.05em; font-size: 1.17em; }
.peak { display: flex; align-items: center; justify-content: space-between; margin: .6em 5.6%; }
.facts { font-size: .79em; line-height: 1.65; white-space: nowrap; }
.calendar { width: 54%; box-sizing: border-box; padding: .45em; font-size: .43em; }
.legend { text-align: center; margin-bottom: 1.2em; }
.month, .week { display: grid; grid-template-columns: repeat(7,1fr); gap: .25em; text-align: center; }
.week { margin-bottom: .7em; opacity: .75; }
.square { border-radius: .36em; height: 1.9em; line-height: 1.8em; color: #222; position: relative; }
.dot { position: absolute; bottom: .15em; left: 50%; border-radius: 50%; width: 2px; height: 2px; background: #597249; }
.samples { margin: 0 7% 3% 10%; height: 43%; border-left: 2px solid #809076; display: flex; flex-direction: column; }
.label, .book { font-family: var(--timeline-font, sans-serif); font-size: .72em; line-height: 1.5; }
.label { padding: .65em 0 .35em 1.4em; color: #809076; position: relative; font-weight: 600; }
.label::before { content: ''; position: absolute; left: 0; top: 1.4em; width: .75em; height: 1.6px; background: currentColor; }
.pairs { height: 0; flex: 1; min-height: 0;
    -webkit-mask-image: linear-gradient(transparent, #000 .65em, #000 calc(100% - .65em), transparent);
    mask-image: linear-gradient(transparent, #000 .65em, #000 calc(100% - .65em), transparent); }
.month-works { display: flex; flex-direction: column; justify-content: space-evenly; min-height: 100%;
    box-sizing: border-box; padding: .25em .35em .25em .9em; }
.pair { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; min-height: 4.35em;
    box-sizing: border-box; padding: .5em 0; word-break: break-all; }
.book { display: flex; flex-direction: column; color: #333; width: 39%; }
.date { font-size: .85em; color: #999; margin-bottom: .25em; }
.fragment { width: 57%; white-space: pre-line; color: #766d69; font-size: .76em; line-height: 1.39; text-align: right; }
.playing .lit { animation: mark .44s ease backwards; }
.playing .pair:nth-child(-n+4), .playing .peak { animation: quote .62s ease backwards; }
.playing .peak { animation-delay: .28s; }
.playing .pair:first-child { animation-delay: .55s; }
.playing .pair:nth-child(2) { animation-delay: .7s; }
.playing .pair:nth-child(3), .playing .pair:nth-child(4) { animation-delay: .85s; }
@keyframes mark { from { background: #e2e8d9; transform: scale(.75); } }
@keyframes quote { from { opacity: 0; transform: translateY(10px); } }
</style>
