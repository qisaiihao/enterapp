const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { parse: parseJson } = require('jsonc-parser');
const { createRenderer, nextTick, h, resolveComponent } = require('vue');
const { fakeTime } = require('./test-splash-startup.cjs');
const root = path.join(__dirname, '..');
const time = fakeTime();
let stack = [];
let nativeCalls = 0;
let clipboard;
const uni = {
  showModal() { nativeCalls += 1; },
  showActionSheet() { nativeCalls += 1; },
  showLoading() { assert.fail('unexpected native loading'); },
  showToast() { assert.fail('unexpected native toast'); },
  addInterceptor(api, hooks) {
    assert.equal(api, 'setClipboardData');
    assert.equal(clipboard, undefined, 'register clipboard interceptor only once');
    clipboard = hooks;
  }
};
const source = fs.readFileSync(path.join(root, 'utils/appOverlay.js'), 'utf8');
const exported = parse(source, { sourceType: 'module' }).program.body
  .filter(node => node.type === 'ExportNamedDeclaration')
  .flatMap(node => node.declaration.id ? [node.declaration.id.name] : node.declaration.declarations.map(item => item.id.name));
const sandbox = { ...time.globals, uni, getCurrentPages: () => stack, console, module: { exports: {} } };
vm.runInNewContext(source.replace(/^export /gm, '') + `\nmodule.exports = {${exported.join(',')}};`, sandbox);
const api = sandbox.module.exports;
const renderer = createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode() {}, nextSibling() {}
});

function component(file, dependencies = {}) {
  let text = fs.readFileSync(path.join(root, file), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  text = text.replace(/^import .*;\r?$/gm, '').replace('export default', 'module.exports =');
  const context = { ...api, ...dependencies, setTimeout, clearTimeout, module: { exports: {} } };
  vm.runInNewContext(text, context);
  return context.module.exports;
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach(item => walk(item, visit));
  if (node.type) visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (!['loc', 'start', 'end'].includes(key)) walk(value, visit);
  }
}

function pageDialogs(file, titles) {
  const source = fs.readFileSync(path.join(root, file), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const ast = parse(source, { sourceType: 'module' });
  const context = { uni, console, pageContext: {} };
  const dialogs = [];
  walk(ast, node => {
    if (node.type === 'ObjectMethod' && node.key?.name === 'goToLogin') {
      context.pageContext.goToLogin = vm.runInNewContext(`({${source.slice(node.start, node.end)}}).goToLogin`, context);
    }
  });
  walk(ast, node => {
    if (node.type !== 'CallExpression' || node.callee?.object?.name !== 'uni' || node.callee.property?.name !== 'showModal') return;
    const options = node.arguments[0];
    const title = options?.properties?.find(item => item.key?.name === 'title')?.value?.value;
    if (!titles.includes(title)) return;
    dialogs.push(vm.runInNewContext(`(function () { return (${source.slice(options.start, options.end)}); }).call(pageContext)`, context));
  });
  assert.equal(dialogs.length, titles.length, `${file}: expected page dialogs found`);
  return dialogs;
}

async function main() {
  api.installAppOverlays();
  api.installAppOverlays();
  uni.showModal({ title: 'startup' });
  assert.equal(nativeCalls, 1);
  const owner = {};
  stack = [{ route: 'pages/login/login', $vm: owner }];
  let displayed;
  const events = [];
  uni.showModal({ title: 'first', success: result => events.push(result), complete: () => events.push('complete') });
  const releaseHost = api.registerOverlayHost(owner, request => { displayed = request; });
  assert.equal(displayed.options.title, 'first', 'onLoad requests wait for the page host');
  const first = displayed;
  const secondResult = uni.showModal({ title: 'second' });
  assert.equal(displayed, first, 'requests queue without replacing an unanswered dialog');
  api.answerOverlay(owner, first, 'confirm');
  assert.equal(events[0].confirm, true);
  assert.equal(events[1], 'complete');
  assert.equal(displayed.options.title, 'second');
  api.answerOverlay(owner, first, 'confirm');
  assert.equal(events.length, 2, 'double completion cannot invoke callbacks again');
  api.answerOverlay(owner, displayed, 'cancel');
  assert.equal((await secondResult).cancel, true);

  const sheetResult = uni.showActionSheet({ itemList: ['编辑', '删除'] });
  api.answerOverlay(owner, displayed, 1);
  assert.equal((await sheetResult).tapIndex, 1);
  const cancelled = uni.showActionSheet({ itemList: ['编辑'] });
  const rejection = assert.rejects(cancelled, error => error.errMsg === 'showActionSheet:fail cancel');
  api.answerOverlay(owner, displayed, 'cancel');
  await rejection;
  let failCount = 0;
  uni.showActionSheet({ itemList: ['编辑'], fail: () => { failCount += 1; }, complete: () => { failCount += 1; } });
  api.answerOverlay(owner, displayed, 'cancel');
  assert.equal(failCount, 2);

  const removedPageResult = uni.showModal({ title: 'leave page' });
  const removal = assert.rejects(removedPageResult, error => error.errMsg === 'showModal:fail page closed');
  api.closePageOverlays(owner);
  await removal;
  assert.equal(displayed, null);

  let dismissals = 0;
  const releaseFirst = api.registerOverlayDismiss(owner, () => { dismissals += 1; });
  const releaseSecond = api.registerOverlayDismiss(owner, () => { dismissals += 10; });
  const navigationEvent = { from: 'navigateBack' };
  assert.equal(api.appOverlayPageMixin.onBackPress(navigationEvent), undefined);
  assert.equal(navigationEvent.appOverlayHandled, undefined);
  assert.equal(dismissals, 0, 'programmatic navigation does not dismiss or get intercepted by overlays');
  const backEvent = {};
  assert.equal(api.appOverlayPageMixin.onBackPress(backEvent), true);
  assert.equal(backEvent.appOverlayHandled, true);
  assert.equal(dismissals, 10, 'back dismisses only the top layer');
  releaseSecond();
  api.dismissCurrentOverlay();
  assert.equal(dismissals, 11);
  stack.push({ route: 'pages/register/register', $vm: {} });
  assert.equal(api.dismissCurrentOverlay(), false, 'hidden page overlays cannot consume current page back');
  stack.pop();
  releaseFirst();

  const incomingPage = { $mpType: 'page', route: 'pages/register/register' };
  assert.equal(api.resolveOverlayOwner({ $parent: incomingPage }), incomingPage);
  api.appOverlayPageMixin.onLoad.call(incomingPage);
  uni.showModal({ title: 'before stack update', success() {} });
  let incomingRequest;
  const releaseIncoming = api.registerOverlayHost(incomingPage, value => { incomingRequest = value; });
  assert.equal(incomingRequest.options.title, 'before stack update');
  api.answerOverlay(incomingPage, incomingRequest, 'confirm');
  api.appOverlayPageMixin.onUnload.call(incomingPage);
  releaseIncoming();

  const dialog = component('components/overlay/AppDialog.vue');
  const dialogEvents = [];
  const app = renderer.createApp({
    ...dialog, render: () => null,
    props: undefined,
    data() { return { ...dialog.data(), visible: true, showCancel: false, busy: false }; },
    methods: { ...dialog.methods },
    emits: dialog.emits
  }, {
    onConfirm: value => dialogEvents.push(['confirm', value]),
    onCancel: value => dialogEvents.push(['cancel', value])
  });
  const instance = app.mount({});
  assert.equal(api.dismissCurrentOverlay(), true);
  assert.equal(dialogEvents.length, 0, 'mandatory information cannot be dismissed by back');
  instance.answer('confirm');
  instance.answer('confirm');
  assert.equal(dialogEvents.length, 1);
  instance.busy = true;
  await nextTick();
  instance.answer('confirm');
  assert.equal(dialogEvents.length, 1);
  instance.busy = false;
  await nextTick();
  instance.answer('confirm');
  assert.equal(dialogEvents.length, 2, 'a failed async action can be retried after busy ends');
  app.unmount();
  await nextTick();
  assert.equal(api.dismissCurrentOverlay(), false);

  let navigationResults = [];
  uni.navigateBack = () => navigationResults.push(api.appOverlayPageMixin.onBackPress({ from: 'navigateBack' }));
  uni.removeStorageSync = () => {};
  const sheet = component('components/overlay/AppActionSheet.vue');
  async function checkCallbackNavigation(label, options, action, expectedNavigations, kind = 'dialog') {
    navigationResults = [];
    if (kind === 'dialog') uni.showModal(options);
    else uni.showActionSheet(options);
    const request = displayed;
    const callbackApp = renderer.createApp({ ...(kind === 'dialog' ? dialog : sheet), render: () => null }, {
      visible: true, deferAnswer: kind === 'dialog', showCancel: options.showCancel !== false, items: options.itemList || [],
      onConfirm: () => api.answerOverlay(owner, request, 'confirm'),
      onCancel: () => api.answerOverlay(owner, request, 'cancel'),
      onSelect: index => api.answerOverlay(owner, request, index)
    });
    const callbackInstance = callbackApp.mount({});
    if (options.showCancel === false) {
      assert.equal(api.appOverlayPageMixin.onBackPress({ from: 'backbutton' }), true, `${label}: physical back is consumed`);
      assert.equal(displayed, request, `${label}: physical back cannot confirm a mandatory notice`);
      assert.equal(navigationResults.length, 0);
    }
    // Both API dialogs and sheets finish their exit before invoking navigation.
    callbackInstance.answer(action, 0);
    {
      assert.equal(displayed, request, `${label}: keep request active during the close animation`);
      assert.equal(navigationResults.length, 0, `${label}: navigation waits for the close animation`);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.equal(displayed, null, `${label}: answer completes the request`);
    assert.equal(navigationResults.length, expectedNavigations, `${label}: expected navigation count`);
    assert.ok(navigationResults.every(result => !result), `${label}: callback navigation is allowed before unmount`);
    callbackApp.unmount();
    assert.equal(api.dismissCurrentOverlay(), false, `${label}: listener is cleaned up`);
  }

  const affectedPages = [
    ['pages-publish/preview/preview.vue', ['确认删除']],
    ['pages/register/register.vue', ['提示']],
    ['pages-tools/image-manager/image-manager.vue', ['权限不足', '错误']],
    ['pages-debug/test-menu/test-menu.vue', ['无权限']]
  ];
  assert.equal(fs.existsSync(path.join(root, 'pages-tools/feedback-admin/feedback-admin.vue')), false, 'retired feedback management page is removed');
  for (const [file, titles] of affectedPages) {
    for (const options of pageDialogs(file, titles)) {
      await checkCallbackNavigation(`${file}: ${options.title}`, options, 'confirm', 1);
      if (options.showCancel !== false) {
        await checkCallbackNavigation(`${file}: cancel ${options.title}`, options, 'cancel', 0);
      }
    }
  }
  await checkCallbackNavigation('modal cancel callback', { success: result => { if (result.cancel) uni.navigateBack(); } }, 'cancel', 1);
  await checkCallbackNavigation('modal complete callback', { complete: () => uni.navigateBack() }, 'confirm', 1);
  await checkCallbackNavigation('sheet selection', { itemList: ['返回'], success: () => uni.navigateBack() }, 'select', 1, 'sheet');
  await checkCallbackNavigation('sheet cancel callback', { itemList: ['返回'], fail: () => uni.navigateBack() }, 'cancel', 1, 'sheet');
  await checkCallbackNavigation('sheet complete callback', { itemList: ['返回'], complete: () => uni.navigateBack() }, 'select', 1, 'sheet');

  releaseHost();
  api.closePageOverlays(owner, true);
  stack = [{ route: 'uni_modules/example-plugin/pages/dialog', $vm: {} }];
  uni.showModal({ title: 'external upgrade page' });
  assert.equal(nativeCalls, 2);

  stack = [{ route: 'pages-tools/web-link/web-link', $vm: {} }];
  uni.showModal({ title: 'web-view notice' });
  uni.showActionSheet({ itemList: ['复制链接'] });
  assert.equal(nativeCalls, 4, 'web-view pages use platform overlays above the native web-view');

  // 不经过 easycom，使用真实宿主验证显式注册后的页面请求、显示数据与回调。
  const mainAst = parse(fs.readFileSync(path.join(root, 'main.js'), 'utf8'), { sourceType: 'module' });
  const hostImport = mainAst.program.body.find(node => node.type === 'ImportDeclaration'
    && node.source.value === '@/components/app-overlay-host/app-overlay-host.vue');
  assert.ok(hostImport, 'main.js must explicitly import the host for release builds');
  let hostRegistered = false;
  walk(mainAst, node => {
    if (node.type === 'CallExpression' && node.callee?.object?.name === 'app'
      && node.callee.property?.name === 'component' && node.arguments[0]?.value === 'app-overlay-host'
      && node.arguments[1]?.name === hostImport.specifiers[0].local.name) hostRegistered = true;
  });
  assert.ok(hostRegistered, 'main.js must register the imported host without depending on easycom');
  let updateSubscriber;
  const host = component('components/app-overlay-host/app-overlay-host.vue', {
    AppDialog: dialog, AppActionSheet: sheet, AppUpdateDialog: {}, AppToast: {},
    subscribeUpdateDialog(listener) { updateSubscriber = listener; listener({ update: null }); return () => { updateSubscriber = null; }; }
  });
  const hostApp = renderer.createApp({ mpType: 'page', render: () => h(resolveComponent('app-overlay-host')) });
  hostApp.component('app-overlay-host', { ...host, render: () => null });
  await uni.showLoading({ title: '发布中...', mask: true });
  const hostPage = hostApp.mount({});
  stack = [{ route: 'pages/login/login', $vm: hostPage }];
  api.appOverlayPageMixin.onShow.call(hostPage);
  const hostInstance = hostPage.$.subTree.component.proxy;
  assert.equal(hostInstance.toast.title, '发布中', 'a request before mount reaches the first page');
  assert.equal(hostInstance.toast.icon, 'loading');
  assert.equal(hostInstance.toast.mask, true);
  await time.tick(4500);
  assert.equal(hostInstance.toast.title, '发布中');
  const feedback = [];
  assert.equal(uni.showToast({
    title: '发布成功', duration: 2500,
    success: ({ errMsg }) => feedback.push(errMsg),
    complete: () => feedback.push('complete')
  }), undefined);
  await uni.hideLoading();
  assert.deepEqual(feedback, ['showToast:ok', 'complete']);
  assert.equal(hostInstance.toast.icon, 'success');
  assert.equal(hostInstance.toast.mask, false);
  await time.tick(2499);
  assert.equal(hostInstance.toast.title, '发布成功', 'finally hideLoading cannot dismiss a success');
  await time.tick(1);
  assert.equal(hostInstance.toast.leaving, true);
  await uni.showLoading({ title: '保存中 2/4' });
  await uni.hideToast();
  await time.tick(2000);
  assert.equal(hostInstance.toast.title, '保存中 2/4', 'a replaced toast cannot close the new spinner');
  assert.equal(hostInstance.toast.mask, false);
  await uni.hideLoading();
  assert.equal(hostInstance.toast, null);
  assert.equal((await uni.showToast({ title: '请稍候', icon: 'loading', duration: 500 })).errMsg, 'showToast:ok');
  await time.tick(620);
  assert.equal(hostInstance.toast, null, 'loading icon on showToast still obeys duration');
  const clipboardOptions = { data: '文本' };
  clipboard.invoke(clipboardOptions);
  assert.deepEqual(clipboardOptions, { data: '文本', showToast: false });
  updateSubscriber({ update: { version: '1.7.2' } });
  assert.equal(hostInstance.updateState.update.version, '1.7.2', 'host receives app update state');
  updateSubscriber({ update: null });
  const hostResult = uni.showModal({ title: '正式包确认框', content: '显式注册后继续流程' });
  await nextTick();
  assert.equal(hostInstance.request.options.title, '正式包确认框');
  hostInstance.confirm('confirmed');
  assert.equal((await hostResult).confirm, true, 'real host resolves the pending caller');
  assert.equal(hostInstance.request, null);
  const hostSheetResult = uni.showActionSheet({ itemList: ['第一项', '第二项'] });
  assert.equal(hostInstance.sheetItems.length, 2);
  hostInstance.select(1);
  assert.equal((await hostSheetResult).tapIndex, 1, 'API action sheets share the registered host');
  const nextPage = {};
  let nextToast;
  const releaseNext = api.registerOverlayHost(nextPage, () => {}, value => { nextToast = value; });
  await uni.showLoading({ title: '正在提交', mask: true });
  api.appOverlayPageMixin.onLoad.call(nextPage);
  api.appOverlayPageMixin.onHide.call(hostPage);
  assert.equal(hostInstance.toast, null);
  assert.equal(nextToast, null, 'loading must not block the incoming page');
  await uni.showToast({ title: '已保存', icon: 'none' });
  await time.tick(900);
  api.appOverlayPageMixin.onUnload.call(nextPage);
  releaseNext();
  api.appOverlayPageMixin.onShow.call(hostPage);
  assert.equal(nextToast, null);
  assert.equal(hostInstance.toast.title, '已保存', 'immediate back preserves the result');
  assert.equal(hostInstance.toast.icon, 'none');
  await time.tick(720);
  assert.equal(hostInstance.toast, null, 'returning does not restart the deadline');
  await uni.showToast({ title: '处理中', mask: true });
  await uni.hideToast();
  assert.equal(hostInstance.toast, null);
  assert.equal(time.pending(), 0);
  api.appOverlayPageMixin.onUnload.call(hostPage);
  hostApp.unmount();
  stack = [];

  // 运行个人页真实背景确认方法：取消不能写接口，确认后立即隐藏，写入成功才同步全局资料。
  const profileSource = fs.readFileSync(path.join(root, 'pages/profile/profile.vue'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const profileAst = parse(profileSource, { sourceType: 'module' });
  const backgroundCalls = [];
  let confirmBackground;
  const backgroundContext = {
    console,
    uni: {
      showModal() { assert.fail('background removal must use the bottom sheet'); },
      showToast() {}, showLoading() {}, hideLoading() {}
    },
    getOpenid: () => 'me',
    cloudCall(name, data) {
      backgroundCalls.push({ name, data });
      return new Promise(resolve => { confirmBackground = resolve; });
    },
    updateCurrentUserAppBackground: async (url, { mode }) => backgroundCalls.push({ url, mode }),
    invalidateMyInfo() {}
  };
  const backgroundPage = {
    appBackgroundResolvedUrl: '/static/background.jpg',
    refreshProfileAtomically: () => assert.fail('background change must preserve loaded pages')
  };
  const backgroundMethods = ['handleClearBackground', 'saveProfileBackground', 'showBackgroundActionSheet', 'finishBackgroundActionSheet',
    'handleBackgroundActionSheetSelect', 'handleBackgroundActionSheetCancel'];
  walk(profileAst, node => {
    if (node.type === 'ObjectProperty' && backgroundMethods.includes(node.key?.name)) {
      backgroundPage[node.key.name] = vm.runInNewContext(`(${profileSource.slice(node.value.start, node.value.end)})`, backgroundContext);
    }
  });
  const cancelledBackground = backgroundPage.handleClearBackground();
  assert.equal(backgroundPage.backgroundActionSheet.visible, true);
  assert.equal(backgroundPage.backgroundActionSheet.items[0].danger, true);
  assert.equal(backgroundCalls.length, 0, 'opening the confirmation must not remove the background');
  backgroundPage.handleBackgroundActionSheetCancel();
  await cancelledBackground;
  assert.equal(backgroundCalls.length, 0, 'cancelling leaves the background unchanged');
  const confirmedBackground = backgroundPage.handleClearBackground();
  backgroundPage.handleBackgroundActionSheetSelect(0);
  await Promise.resolve();
  assert.equal(backgroundPage.backgroundPreview.url, '', 'confirmation immediately hides the old background');
  assert.equal(backgroundCalls.length, 1, 'pending removal is not written to the global session');
  confirmBackground({ result: { success: true } });
  await confirmedBackground;
  assert.equal(backgroundPage.backgroundActionSheet.visible, false);
  assert.equal(backgroundCalls[0].name, 'updateUserProfile');
  assert.equal(backgroundCalls[0].data.clearAppBackground, true);
  assert.deepEqual(backgroundCalls[1], { url: '', mode: '' });
  assert.equal(backgroundPage.appBackgroundResolvedUrl, '');
  assert.equal(backgroundPage.backgroundPreview, null);
  assert.equal(backgroundCalls.length, 2);

  const config = parseJson(fs.readFileSync(path.join(root, 'pages.json'), 'utf8'));
  const routes = [...config.pages.map(page => page.path), ...config.subPackages.flatMap(group => group.pages.map(page => `${group.root}/${page.path}`))];
  for (const route of routes.filter(route => !route.startsWith('uni_modules/'))) {
    const page = fs.readFileSync(path.join(root, `${route}.vue`), 'utf8');
    assert.equal((page.match(/<app-overlay-host(?:\s+[^>]*)?\s*\/>/g) || []).length, 1, `${route}: one page host`);
  }
  console.log('[test-app-overlays] PASS: callbacks, promises, queue, page isolation, back, toast/loading, hosts, seven page dialogs and sheet navigation');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
