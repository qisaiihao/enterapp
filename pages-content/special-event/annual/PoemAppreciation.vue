<template>
    <view class="appreciation" :class="{ playing: active }">
        <view class="intro reveal">
            <view>这一年，你在回车键的创作，</view>
            <view>获得了{{ favorites.length === 3 ? '很多' : '' }}朋友的喜爱。</view>
        </view>
        <view class="summary reveal">
            <view v-if="counts.flower">你一共获得了{{ counts.flower }}朵鲜花</view>
            <view v-else-if="counts.peach">你收获了{{ counts.peach }}颗桃子</view>
            <view v-if="counts.leaf">培育了{{ counts.leaf }}棵小草</view>
            <view v-if="counts.seed">有{{ counts.seed }}颗种子正待萌芽</view>
        </view>
        <view class="stages">
            <view v-for="(stage, i) in stages" :key="stage.key" class="stage reveal"
                :style="{ animationDelay: (320 + i * 80) + 'ms' }">
                <image class="icon" :src="stage.icon" mode="aspectFit" />
                <text>{{ counts[stage.key] }}</text>
            </view>
        </view>
        <view class="caption reveal">
            <text v-for="(ch, i) in caption" :key="i">{{ ch }}</text>
        </view>
        <view :class="['favorites', 'size-' + favorites.length]">
            <view v-for="(poem, i) in favorites" :key="poem.index" class="favorite reveal"
                :style="{ backgroundColor: poem.bg || '#f6f4ee', color: poem.fg || '#222',
                    animationDelay: (590 + i * 165) + 'ms' }" @tap.stop="$emit('read', poem.index)">
                <view class="excerpt">{{ poem.excerpt }}</view>
                <image v-if="signature" class="autograph" :src="signature" mode="aspectFit" />
                <text v-else class="author">{{ nickname }}</text>
            </view>
        </view>
    </view>
</template>

<script>
export default {
    options: { virtualHost: true },
    props: { active: Boolean, counts: Object, favorites: Array, signature: String, nickname: String },
    emits: ['read'],
    data: () => ({
        stages: [
            { key: 'seed', icon: '/static/images/seedplus.png' },
            { key: 'leaf', icon: '/static/images/leafplus.png' },
            { key: 'flower', icon: '/static/images/flowerplus.png' },
            { key: 'peach', icon: '/static/images/peachplus.png' }
        ]
    }),
    computed: {
        caption() {
            const number = ['', '', '两', '三'][this.favorites.length];
            return [...('其中，最受大家喜爱的是这' + number + '首诗')];
        }
    }
};
</script>

<style scoped>
.appreciation { position: relative; width: 100%; height: 100%; }
.intro, .summary, .stages { position: absolute; left: 9.5%; white-space: nowrap; }
.intro { top: 6.8%; line-height: 1.45; }
.summary { top: 21%; height: 14.7%; display: flex; flex-direction: column; justify-content: center;
    line-height: 1.45; font-size: .9em; }
.stages, .caption, .favorites { display: flex; flex-direction: column; justify-content: space-between; }
.stages { top: 39%; height: 23%; color: #292929; font-family: system-ui, sans-serif; }
.stage { display: flex; align-items: center; gap: .4em; }
.stage text { font-size: .72em; font-weight: 500; }
.icon { width: 1.21em; height: 1.21em; }
.caption { position: absolute; top: 7.3%; height: 58%; right: 9.5%; line-height: 1; text-align: center; }
.favorites { position: absolute; left: 31%; right: 20%; top: 44%; bottom: 10%; }
.favorite { position: relative; display: flex; align-items: center; height: 30%; box-sizing: border-box;
    padding: 0 8.5% .65em; border-radius: .5em; box-shadow: 0 .12em .16em rgba(0,0,0,.22); cursor: pointer; }
.excerpt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden;
    font-size: .57em; line-height: 1.32; white-space: pre-line; word-break: break-all; }
.autograph, .author { position: absolute; bottom: 7%; right: 9%; }
.autograph { width: 19%; height: 21%; object-fit: contain; }
.author { font-size: .48em; max-width: 60%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.size-2 { bottom: 18%; }
.size-2 .favorite { height: 45%; }
.size-1 { top: 48%; bottom: 27%; }
.size-1 .favorite { height: 100%; }
.size-1 .excerpt { font-size: .72em; }
.size-2 .excerpt { font-size: .63em; }
.playing .reveal { animation: emerge .61s cubic-bezier(.21,.65,.31,1) backwards; }
.playing .summary { animation-delay: .16s; }
.playing .caption { animation-delay: .42s; }
@keyframes emerge {
    from { opacity: 0; transform: translate3d(0,.65em,0); }
    to { opacity: 1; transform: translate3d(0,0,0); }
}
</style>
