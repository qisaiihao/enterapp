<template>
  <view class="writing-practice" :class="{ 'practice-dark': isDark }">
    <view class="sample-heading">写诗练习　·　示例</view>
    <view v-if="!preview" class="sample-compose">
      <view class="sample-main">
        <view class="sample-text">
          <view class="sample-tools"><PoemTypographyToolbar ref="tools" /></view>
          <PoemLayoutControl ref="layout" inline :vertical="vertical" @change="selectLayout" />
          <view class="sample-lines"><PoemRichText :text="lines.join('\n')" :base-font-size="16" /></view>
        </view>
        <SideToolbar ref="side" publish-mode="poem" :is-dark="isDark"
          @toggle-highlight="openHighlights" @select-color="colorsOpen = true" />
      </view>
      <view class="sample-footer">
        <image src="/pages-publish/static/images/share.svg" mode="aspectFit" />
        <view class="sample-next" @tap="next"><view class="sample-arrow"></view></view>
      </view>
    </view>
    <view v-else class="sample-preview">
      <view class="sample-paper" :style="{ color: palette.textColor, backgroundColor: palette.backgroundColor }">
        <PoemRichText :text="displayLines" :base-font-size="16" :vertical="vertical" />
      </view>
      <view class="sample-fields">
        <view class="sample-byline"><text>想个标题…</text><text>作者（默认使用昵称）</text></view>
        <view class="sample-creation"><text>创作时间（选填）</text><text>创作地点（选填）</text></view>
        <view class="sample-visibility"><text>◉ 公开可见</text><text>○ 仅自己可见</text></view>
      </view>
      <view class="sample-footer">
        <image src="/static/images/newicons/back.png" mode="aspectFit" />
        <image src="/static/images/newicons/delete.png" mode="aspectFit" />
        <image class="sample-save" src="/static/images/newicons/save_draft.png" mode="aspectFit" />
        <view class="sample-send">
          <image src="/pages-publish/static/images/newicons/anonymous.png" mode="aspectFit" />
          <image src="/static/images/newicons/publish_send.png" mode="aspectFit" />
        </view>
      </view>
    </view>
    <HighlightSelectorModal :show="selecting" practice :content-lines="lines" :selected-line-indices="selected"
      :is-dark="isDark" @close="index--" @skip="skipPractice" @confirm="chooseHighlights" />
    <ColorPickerModal :show="colorsOpen" :color-palettes="palettes" :poem-lines="lines" practice @skip="skipPractice"
      :selected-color-combination="palette" :is-dark="isDark" @close="colorsOpen = false" @select="chooseColor" />
    <GuideSpot v-if="!selecting && !colorsOpen" :step="step" @next="next" @later="selectLayout(false)" @skip="skipPractice" />
  </view>
</template>

<script>
import GuideSpot from '@/components/GuideSpot.vue';
import SideToolbar from '@/components/add/SideToolbar.vue';
import PoemLayoutControl from '@/components/add/PoemLayoutControl.vue';
import PoemTypographyToolbar from '@/components/add/PoemTypographyToolbar.vue';
import PoemRichText from '@/components/poem/PoemRichText.vue';
import ColorPickerModal from '@/components/ColorPickerModal.vue';
import HighlightSelectorModal from '@/components/HighlightSelectorModal.vue';
import { colorPalettes } from '@/utils/colorPalettes.js';
import { showGuideReplayHint } from '@/utils/guideProgress.js';

const steps = [
  { title: '借你一首小诗', target: '.sample-lines', text: '这首借你玩。随便试，练完我就带走，草稿箱里也不会多出一首诗。' },
  { title: '发布模式', target: 'side:.mode-switch-btn', text: '现在是「原创诗歌」。想分享别人的诗、发普通帖子或开个讨论，都能从这里切换。' },
  { title: '文字排版', target: '.sample-tools', text: '选中几个字，就能单独改字号、加粗或换字色。没选字时，改字号会改这一整行。' },
  { title: '行距和字距', target: '.sample-tools', text: '这排工具可以横着滑。想让两行诗离得远些，调行距。想让几个字散开，调字距。' },
  { title: '卡片排版', target: 'layout:.guide-vertical', action: '竖排', control: 'layout', text: '试试把这首诗竖起来。待会儿看诗卡，第一行会从右边开始。' },
  { title: '组诗', target: 'side:.series-toggle-btn', text: '几首诗想放在一起发？用「组诗」，每首都能起小标题，还能换顺序。' },
  { title: '标签和图片', target: 'side:.guide-media', group: true, text: '这首我想贴个「日常」的标签。下面的图片按钮还能给它配张图。' },
  { title: '选高光', target: 'side:.guide-highlight', action: '选择高光句', text: '读者第一眼会看到哪几行，由你来挑。点这里，试着选一到三行。' },
  { title: '挑选诗句', modal: 'lines' },
  { title: '诗卡配色', target: 'side:.color-tool-btn', action: '配色', control: 'color', text: '给这首诗挑套颜色吧。先选一张色卡，再挑一组纸色和字色。' },
  { title: '看看效果', target: '.sample-next', action: '预览', text: '点箭头看看诗卡。放心，这一步只预览。' },
  { title: '高光', target: '.sample-paper', text: '认出来了吗？这就是你刚选的高光。读者点开诗卡，才看到整首诗。' },
  { title: '展开全诗', target: '.sample-paper', text: '看看字是怎么排的，纸色合不合心意。以后想改，点返回就能接着排。' },
  { title: '标题和作者', target: '.sample-byline', text: '这里给诗起名字。原创诗歌会用你的昵称，也能自己填署名。' },
  { title: '创作落款', target: '.sample-creation', text: '要不要记下写诗的那一刻？比如「冬至，傍晚」「我家屋顶」。留空也行。' },
  { title: '谁能读到', target: '.sample-visibility', text: '想给大家读，选「公开可见」。想先留给自己，选「仅自己可见」。' },
  { title: '存草稿', target: '.sample-save', text: '没写完就存草稿。还记得吗？在「我」的菜单里能找到草稿箱。' },
  { title: '发布', target: '.sample-send', text: '写好以后，点最右边的图标发布。旁边是匿名发布，确认后就发出去了。' },
  { title: '练习完成', target: '.sample-paper', text: '好了，我把这首带走。接下来，第一行留给你。', finish: '开始写自己的诗' }
];

export default {
  components: { GuideSpot, SideToolbar, PoemLayoutControl, PoemTypographyToolbar, PoemRichText, ColorPickerModal, HighlightSelectorModal },
  props: { isDark: Boolean },
  emits: ['done'],
  data() {
    return {
      lines: ['我把回车键背上屋顶', '轻轻踩了一下', '一排晾着的白衬衫', '齐齐换了行'],
      index: 0, vertical: false, selected: [], colorsOpen: false,
      palettes: colorPalettes, palette: { backgroundColor: '#a4c4bd', textColor: '#333333' }
    };
  },
  computed: {
    step() {
      const step = { ...steps[this.index], index: this.index, section: '写诗练习', count: steps.length };
      if (step.control === 'layout' && this.vertical) {
        return { ...step, target: 'layout:.poem-layout-options', action: '', secondary: '换回横排',
          finish: '保留竖排', text: '竖排选好了。选个你喜欢的方向，待会儿一起看诗卡。' };
      }
      return step;
    },
    selecting() { return this.step.modal === 'lines'; },
    preview() { return this.index >= 11; },
    displayLines() { return (this.index === 11 ? this.selected.map(i => this.lines[i]) : this.lines).join('\n'); }
  },
  methods: {
    skipPractice() {
      this.$emit('done');
      showGuideReplayHint();
    },
    selectLayout(vertical) {
      this.vertical = vertical;
      if (!vertical) this.index++;
    },
    openHighlights() { this.index++; },
    chooseHighlights(lines) {
      if (!lines.length) return;
      this.selected = lines;
      this.index++;
    },
    chooseColor(palette) {
      this.palette = palette;
      this.colorsOpen = false;
      this.index++;
    },
    next() {
      if (this.index === steps.length - 1) return this.$emit('done');
      if (this.step.control === 'color') { this.colorsOpen = true; return; }
      if (this.step.control === 'layout' && !this.vertical) return this.selectLayout(true);
      this.index++;
      if (this.index === 3) {
        const tools = this.$refs.tools;
        tools.toolsScrollLeft = Math.max(0, tools.toolsContentWidth - tools.toolsWidth);
      }
    }
  }
};
</script>

<style scoped>
.writing-practice {
  display: flex; flex-direction: column; height: 100vh; box-sizing: border-box; overflow: hidden;
  background: var(--app-page-bg, #fff); color: var(--app-primary-text, #242321);
  padding: calc(10px + env(safe-area-inset-top)) 18px calc(14px + env(safe-area-inset-bottom));
}
.sample-heading { font-size: 12px; line-height: 28px; letter-spacing: 2px; text-align: center; opacity: .7; margin-bottom: 12px; }
.sample-compose, .sample-preview { display: flex; flex: 1; min-height: 0; flex-direction: column; margin: 0 auto; width: 100%; max-width: 740px; }
.sample-main { flex: 1; min-height: 0; position: relative; }
.sample-text { margin-right: 96rpx; padding-left: 10px; }
.sample-lines { font-size: 16px; padding: 14px 8px; margin-top: 14px; }
.sample-footer, .sample-send { display: flex; justify-content: space-between; align-items: center; }
.sample-footer { padding: 8px 12px; margin-top: auto; flex-shrink: 0; }
.sample-send { width: 31%; }
.sample-footer image { width: 36px; height: 36px; }
.practice-dark .sample-footer image { filter: invert(1); }
.sample-next { display: flex; justify-content: center; align-items: center; width: 48px; height: 48px; }
.sample-arrow { width: 18px; height: 18px; transform: rotate(45deg); border-top: 2px solid; border-right: 2px solid; }
.sample-paper { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 110px; padding: 20px 10px; border-radius: 10px; font-size: 16px; }
.sample-fields { margin: 15px 8px; color: var(--app-secondary-text, #656158); font-size: 14px; }
.sample-byline, .sample-creation { display: flex; flex-direction: column; border-bottom: 1px solid #aaa8; line-height: 34px; }
.sample-creation { text-align: right; }
.sample-visibility { display: flex; justify-content: space-between; font-size: 12px; margin-top: 12px; line-height: 22px; }
@media (max-height: 640px) {
  .sample-heading { margin-bottom: 0; }
  .sample-paper { padding: 6px; }
  .sample-fields { margin: 5px; }
  .sample-byline, .sample-creation { line-height: 24px; }
}
</style>
