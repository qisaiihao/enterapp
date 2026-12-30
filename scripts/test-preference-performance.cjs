const assert = require('node:assert/strict');
const { computed, shallowRef } = require('vue');
const { load } = require('./test-splash-startup.cjs');

function runtime() {
  const storage = new Map([['poementerThemeMode', 'light'], ['poementerReadFontSize', 'standard']]);
  const listeners = new Map(), reads = new Map(), nativeCalls = [];
  let cssWrites = 0;
  const element = () => ({
    setAttribute() {},
    style: { setProperty() { cssWrites++; }, removeProperty() { cssWrites++; } }
  });
  const document = { documentElement: element(), body: element(), getElementById: () => null };
  const uni = {
    getStorageSync(key) { reads.set(key, (reads.get(key) || 0) + 1); return storage.get(key); },
    setStorageSync(key, value) { storage.set(key, value); },
    $on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    },
    $off(event, handler) { listeners.get(event)?.delete(handler); },
    $emit(event, payload) { for (const handler of listeners.get(event) || []) handler(payload); },
    setNavigationBarColor(options) { nativeCalls.push(['navigation', options]); },
    setBackgroundColor(options) { nativeCalls.push(['background', options]); },
    setTabBarStyle(options) { nativeCalls.push(['tab', options]); }
  };
  const theme = load('utils/theme.js', { uni, document }, [
    'getThemeMode', 'getThemeVars', 'applyThemeMode', 'applyNativeThemeChrome', 'setThemeMode', 'THEME_CHANGED_EVENT'
  ]);
  const font = load('utils/fontSize.js', { uni, document });
  return { uni, storage, listeners, reads, document, element, theme, font, nativeCalls, cssWrites: () => cssWrites };
}

function testPoemCardTitle() {
  const { uni, reads, storage } = runtime();
  const key = 'poementerPoemCardTitle';
  const start = () => load('utils/poemCardTitle.js', { uni, shallowRef },
    ['getPoemCardTitleSettings', 'setPoemCardTitleSetting']);
  const { getPoemCardTitleSettings, setPoemCardTitleSetting } = start();
  const card = load('components/poem/PoemCard.vue');
  const heading = load('components/poem/PoemCardHeading.vue', { getPoemCardTitleSettings });
  const post = Object.freeze({ title: '  晚风  ', textColor: '#433127', isExpanded: true });
  const readTitle = (state = {}) => {
    const props = { post, ...state };
    if (!card.computed.cardExpanded.call(props)) return '';
    return heading.computed.cardTitle.call({ title: props.post.title, settings: heading.computed.settings() });
  };
  const title = computed(() => readTitle());
  const portfolioSettings = computed(heading.computed.settings);
  assert.equal(title.value, '', '默认隐藏标题');
  assert.equal(portfolioSettings.value.enabled, false);
  assert.equal(storage.has(key), false, '浏览诗歌不写入设置');
  setPoemCardTitleSetting('enabled', true);
  assert.equal(title.value, '晚风', '已展开的卡片同步更新');
  assert.equal(readTitle({ post: { ...post, isExpanded: false } }), '', '收起的卡片始终隐藏标题');
  assert.equal(readTitle({ isSeries: true, seriesExpanded: false }), '', '组诗封面忽略单首展开标记');
  assert.equal(readTitle({ post: { ...post, isExpanded: false }, isSeries: true, seriesExpanded: true }),
    '晚风', '展开组诗后显示总标题');
  assert.equal(portfolioSettings.value.enabled, true, '作品集和诗歌列表自动共享开关');
  assert.equal(readTitle({ post: { ...post, title: '　 ' } }), '', '空白标题不占位');
  setPoemCardTitleSetting('align', 'left');
  setPoemCardTitleSetting('size', 38);
  assert.deepEqual({ ...portfolioSettings.value }, { enabled: true, align: 'left', size: 38 });
  setPoemCardTitleSetting('enabled', false);
  assert.equal(portfolioSettings.value.enabled, false);
  assert.equal(title.value, '');
  assert.equal(readTitle({ isSeries: true, seriesExpanded: true }), '', '关闭设置后展开组诗也隐藏总标题');
  assert.equal(reads.get(key), 1, '预览和列表共用一次本地读取');
  assert.deepEqual({ ...start().getPoemCardTitleSettings() }, { enabled: false, align: 'left', size: 38 },
    '关闭后重启仍保留字号和对齐方式');
  uni.setStorageSync = () => { throw new Error('storage full'); };
  assert.equal(setPoemCardTitleSetting('enabled', true), false);
  assert.equal(title.value, '', '写入失败不改变当前显示');
  storage.set(key, { enabled: 'false', align: 'invalid', size: -1 });
  assert.deepEqual({ ...start().getPoemCardTitleSettings() }, { enabled: false, align: 'center', size: 32 });
}

function testCachedReadsAndExternalEvents() {
  const app = runtime();
  for (let index = 0; index < 300; index++) {
    assert.equal(app.theme.getThemeMode(), 'light');
    assert.equal(app.font.getReadFontSizeLevel(), 'standard');
  }
  assert.equal(app.reads.get('poementerThemeMode'), 1, '组件复用内存主题，不反复同步读取存储');
  assert.equal(app.reads.get('poementerReadFontSize'), 1, '组件复用内存字号');
  assert.equal(app.listeners.get('theme:changed').size, 1, '整个运行时仅注册一个主题桥接');
  assert.equal(app.listeners.get('read-font-size:changed').size, 1);

  app.storage.set('poementerThemeMode', 'dark');
  app.uni.$emit('theme:changed', { mode: 'dark' });
  assert.equal(app.theme.getThemeMode(), 'dark', '保留直接写存储后发送事件的兼容路径');
  assert.equal(app.nativeCalls.length, 3, '一个主题事件只执行一组原生栏调用');
  assert.equal(app.document.documentElement.style.colorScheme, 'dark');

  app.storage.set('poementerThemeMode', 'light');
  app.uni.$emit('theme:changed');
  assert.equal(app.theme.getThemeMode(), 'light', '无事件载荷时重新读取持久设置');
  app.storage.set('poementerReadFontSize', 'large');
  app.uni.$emit('read-font-size:changed', { level: 'large' });
  assert.equal(app.font.getReadFontSizeLevel(), 'large');
  app.font.setReadFontSize('xlarge');
  assert.equal(app.font.getReadFontSizeLevel(), 'xlarge');
  assert.equal(app.storage.get('poementerReadFontSize'), 'xlarge');
  const before = app.nativeCalls.length;
  app.theme.setThemeMode('dark');
  assert.equal(app.nativeCalls.length - before, 3, 'setter 发出的兼容事件不会再次应用主题');
  assert.equal(app.storage.get('poementerThemeMode'), 'dark');
}

function testDocumentTargets() {
  const app = runtime();
  app.theme.applyThemeMode('dark');
  const initialWrites = app.cssWrites();
  app.theme.applyThemeMode('dark');
  assert.equal(app.cssWrites(), initialWrites, '同一文档相同主题不重写数百个 CSS 变量');
  app.document.documentElement = app.element();
  app.theme.applyThemeMode('dark');
  assert.ok(app.cssWrites() > initialWrites, '独立文档或新根元素仍应用当前主题');
  const darkWrites = app.cssWrites();
  app.theme.applyThemeMode('light');
  assert.ok(app.cssWrites() > darkWrites, '切回浅色仍清除深色专有变量');
}

function testAppWebviewBackground() {
  const firstWrites = [], secondWrites = [];
  const firstWebview = { setStyle: style => firstWrites.push({ ...style }) };
  const secondWebview = { setStyle: style => secondWrites.push({ ...style }) };
  let pages = [{ $getAppWebview: () => firstWebview }];
  // App-vue 没有 uni.setBackgroundColor；必须更新页面自己的原生窗口。
  const theme = load('utils/theme.js', {
    uni: {}, plus: {}, getCurrentPages: () => pages
  }, ['applyNativeThemeChrome']);
  const darkStyle = { background: '#0f1115', backgroundColorTop: '#0f1115', backgroundColorBottom: '#0f1115' };
  theme.applyNativeThemeChrome('dark');
  assert.deepEqual(firstWrites, [darkStyle], '首次进入的 App 窗口在内容渲染前使用深色底色');
  pages = [{ $vm: { $getAppWebview: () => secondWebview } }];
  theme.applyNativeThemeChrome('dark');
  assert.deepEqual(secondWrites, [darkStyle], '新页面不复用旧页面的主题应用状态，并兼容 $vm');
  assert.equal(firstWrites.length, 1, '只更新当前页面窗口');
  theme.applyNativeThemeChrome('light');
  assert.deepEqual(secondWrites[1], {
    background: '#ffffff', backgroundColorTop: '#ffffff', backgroundColorBottom: '#ffffff'
  }, '同一窗口切回浅色时同步原生底色');
  pages = [];
  assert.doesNotThrow(() => theme.applyNativeThemeChrome('dark'), '启动尚无页面时安全跳过');
  pages = [{ $getAppWebview: () => { throw new Error('unloaded'); } }];
  assert.doesNotThrow(() => theme.applyNativeThemeChrome('dark'), '窗口已卸载不会打断主题同步');

  let nonAppReads = 0;
  const nonApp = load('utils/theme.js', {
    uni: {}, getCurrentPages: () => { nonAppReads++; return []; }
  }, ['applyNativeThemeChrome']);
  nonApp.applyNativeThemeChrome('dark');
  assert.equal(nonAppReads, 0, '非 App 环境不尝试访问原生窗口');
}

function testGlobalMixinFanout() {
  const app = runtime(), mixins = [];
  const vueApp = { component() {}, use() {}, mixin(value) { mixins.push(value); } };
  const layoutSnapshot = {
    windowWidth: 390, windowHeight: 844, isLandscape: false, isShortLandscape: false,
    sizeClass: 'compact', isCompact: true, isMedium: false, isExpanded: false,
    isWide: false, isSplitDetail: false, navMode: 'bottom', navRailWidth: 0,
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 }
  };
  const { createApp } = load('main.js', {
    uni: app.uni, ...app.theme, ...app.font,
    LAYOUT_CHANGED_EVENT: 'layout:changed',
    getLayoutSnapshot: () => layoutSnapshot,
    refreshLayoutSnapshot: () => layoutSnapshot,
    getLayoutCssVars: () => ({}),
    installLayoutListener() { return layoutSnapshot; },
    createCollageLogger: () => ({ info() {} }), silenceConsoleInProduction() {},
    markBuiltinHuiwenFontPending() {}, markBuiltinHuiwenFontReady() {},
    appFontManager: { ensureFontAvailable: () => Promise.resolve() },
    ensureTcbReady: () => null, setupRuntimeSideEffects() {},
    cacheManager: { setDebug() {} }, createSSRApp: () => vueApp,
    installRuntimeBindings() {}, installAppOverlays() {}
  }, ['createApp']);
  createApp();
  const mixin = mixins.find(item => item.data && item.methods?.cancelActionStyle);
  const components = Array.from({ length: 300 }, () => {
    const component = mixin.data();
    mixin.created.call(component);
    return component;
  });
  const beforeNative = app.nativeCalls.length, beforeCss = app.cssWrites();
  app.theme.setThemeMode('dark');
  assert.ok(components.every(component => component.appThemeMode === 'dark'));
  assert.equal(app.nativeCalls.length - beforeNative, 3, '300 个组件订阅仅更新状态，不重复调用原生 API');
  assert.ok(app.cssWrites() > beforeCss);
  const afterThemeCss = app.cssWrites();
  for (const component of components) mixin.beforeUnmount.call(component);
  assert.equal(app.listeners.get('theme:changed').size, 1, '组件卸载后只保留运行时主题桥接');
  assert.equal(app.listeners.get('read-font-size:changed').size, 1);
  assert.equal(app.listeners.get('layout:changed')?.size || 0, 0, '组件卸载后清理全部布局监听');
  mixin.onLoad.call({ appThemeMode: 'dark' });
  assert.equal(app.nativeCalls.length - beforeNative, 6, '首次页面 onLoad 就同步底色，不必等到 onShow');
  for (let index = 0; index < 2; index++) mixin.onShow.call({ appThemeMode: 'dark' });
  assert.equal(app.nativeCalls.length - beforeNative, 12, '每个页面显示时仍同步独立 WebView 的原生栏');
  assert.equal(app.cssWrites(), afterThemeCss);
}

for (const test of [testPoemCardTitle, testCachedReadsAndExternalEvents, testDocumentTargets, testAppWebviewBackground, testGlobalMixinFanout]) {
  test();
  console.log('PASS ' + test.name);
}
