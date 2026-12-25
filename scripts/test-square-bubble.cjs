const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const root = path.join(__dirname, '..');
const bubbleApi = fs.readFileSync(path.join(root, 'api-cache/square-bubble.js'), 'utf8');
const { SQUARE_BUBBLE_TARGETS, ANNUAL_REPORT_TARGET } = vm.runInNewContext(
  bubbleApi.replace(/^import .*$/gm, '').replace(/^export /gm, '') + '\n({ SQUARE_BUBBLE_TARGETS, ANNUAL_REPORT_TARGET })',
  { cacheManager: { namespace: () => ({}) } }
);
const annualUrl = '/pages-content/special-event/special-event?type=annual-report&year=2026';
let ready = false, statusReads = 0;
let stored, admin = false, writes = 0;
const db = { command: {}, collection(name) {
  if (name === 'annual_reports') {
    return {
      where(filter) { assert.deepEqual({ ...filter }, { _id: 'prepare-2026', status: 'ready' }); return this; },
      field(fields) { assert.deepEqual({ ...fields }, { _id: true }); return this; },
      limit(n) { assert.equal(n, 1); return this; },
      async get() { statusReads++; return { data: ready ? [{ _id: 'prepare-2026' }] : [] }; }
    };
  }
  assert.equal(name, 'adminConfig');
  return {
    where() { return this; }, limit() { return this; },
    async get() { return { data: stored ? [stored] : [] }; },
    doc(id) { assert.equal(id, 'square_bubble'); return this; },
    async set({ data }) { stored = data; writes++; }
  };
} };
const context = { exports: {}, console, require(name) {
  return name === 'wx-server-sdk'
    ? { init() {}, database: () => db, getWXContext: () => ({ OPENID: 'user' }) }
    : { isAdminByPoemId: async () => admin };
} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'functions/squareBubbleConfig/index.js'), 'utf8'), context);

async function checkReadState() {
  let config = { enabled: true, text: '来看看本期周刊', target: 'weekly' };
  const storage = new Map();
  const navigations = [];
  let activityVisits = 0;
  const globals = {
    module: { exports: {} }, console,
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      navigateTo(options) { navigations.push(options.url); options.success?.(); },
      switchTab(options) { navigations.push(options.url); options.success?.(); }
    }
  };
  let source = fs.readFileSync(path.join(root, 'pages/poem-square/poem-square.vue'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const imports = parse(source, { sourceType: 'module' }).program.body.filter(node => node.type === 'ImportDeclaration');
  for (const node of imports.reverse()) {
    for (const specifier of node.specifiers) globals[specifier.local.name] = {};
    source = source.slice(0, node.start) + source.slice(node.end);
  }
  const bubbleCalls = [];
  globals.getSquareBubbleConfig = async (_ctx, opts) => {
    bubbleCalls.push(opts || {});
    return { ...config };
  };
  globals.SQUARE_BUBBLE_TARGETS = SQUARE_BUBBLE_TARGETS;
  globals.ANNUAL_REPORT_TARGET = ANNUAL_REPORT_TARGET;
  globals.activityBadge = { markActivitySeen() { activityVisits++; } };
  globals.invalidatePostList = () => {};
  globals.invalidateFollowingPoems = () => {};
  vm.runInNewContext(source.replace('export default', 'module.exports ='), globals);
  const page = globals.module.exports;
  function newPage() {
    const instance = page.data();
    for (const [name, method] of Object.entries(page.methods)) instance[name] = method.bind(instance);
    for (const [name, getter] of Object.entries(page.computed)) Object.defineProperty(instance, name, { get: () => getter.call(instance) });
    return instance;
  }
  let instance = newPage();
  assert.equal(instance.showSquareBubble, false, '加载配置前不闪现气泡');
  await instance.loadSquareBubble();
  assert.equal(bubbleCalls.at(-1).forceRefresh, false, '普通加载使用 5 分钟缓存');
  assert.equal(instance.showSquareBubble, true, '首次显示未读气泡');
  instance.getIndexData = cb => cb && cb();
  globals.uni.stopPullDownRefresh = () => {};
  page.onPullDownRefresh.call(instance);
  await Promise.resolve();
  assert.equal(bubbleCalls.at(-1).forceRefresh, true, '下拉刷新强制跳过气泡缓存');
  instance.openSquareBubble();
  instance.openSquareBubble();
  assert.deepEqual(navigations, ['/pages-content/weekly-home/weekly-home'], '点击仍然跳转，连续点击不重复导航');
  assert.equal(instance.showSquareBubble, false);
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '返回广场重新加载配置也保持隐藏');
  instance = newPage();
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '重建页面从本地恢复已读状态');

  config = { ...config, text: '新的周刊来啦' };
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, true, '新文案重新提醒');
  instance.openSquareBubble();
  config = { ...config, target: 'activities' };
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, true, '跳转目标变化重新提醒');
  instance.openSquareBubble();
  assert.equal(activityVisits, 1, '活动气泡保留活动已读标记逻辑');
  instance.navigateToActivityList();
  assert.equal(activityVisits, 2, '气泡隐藏不影响活动页跳转');
  config = { ...config, target: 'feed' };
  await instance.loadSquareBubble();
  instance.openSquareBubble();
  assert.equal(navigations[navigations.length - 1], '/pages/index/index', 'TabBar 页面使用 switchTab 跳转');

  config = { ...config, enabled: false, text: '未开启的消息' };
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '后台关闭仍有效');
  config = { ...config, enabled: true, text: '' };
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '空文案不展示');

  const previousRead = storage.get('squareBubble:lastRead');
  config = { enabled: true, text: '我们做了年度报告', target: ANNUAL_REPORT_TARGET };
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '尚未确认报告就绪时不展示');
  config.annualReportReady = true;
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, true);
  const before = navigations.length;
  instance.openSquareBubble();
  instance.openSquareBubble();
  assert.deepEqual(navigations.slice(before), [annualUrl], '连续点击只打开一份报告');
  assert.equal(storage.get('squareBubble:lastRead'), previousRead, '年度报告不覆盖普通气泡的已读状态');
  instance = newPage();
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, true, '再次进入仍可查看年度报告');
  const navigate = globals.uni.navigateTo;
  globals.uni.showToast = () => {};
  globals.uni.navigateTo = options => options.fail();
  instance.openSquareBubble();
  globals.uni.navigateTo = navigate;
  instance.openSquareBubble();
  assert.deepEqual(navigations.slice(before), [annualUrl, annualUrl], '跳转失败可重试');
  config.enabled = false;
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '活动下线后隐藏');

  globals.uni.getStorageSync = () => { throw new Error('storage unavailable'); };
  globals.uni.setStorageSync = () => { throw new Error('storage full'); };
  config = { enabled: true, text: '本次会话提示', target: 'weekly' };
  await instance.loadSquareBubble();
  instance.openSquareBubble();
  await instance.loadSquareBubble();
  assert.equal(instance.showSquareBubble, false, '存储异常不阻断跳转，本次会话仍保持隐藏');

  // 管理员气泡页打开时必须跳过 5 分钟缓存拉取线上真实状态。
  const adminCalls = [];
  let adminSource = fs.readFileSync(path.join(root, 'pages-admin/square-bubble-management/square-bubble-management.vue'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1];
  const adminImports = parse(adminSource, { sourceType: 'module' }).program.body.filter(node => node.type === 'ImportDeclaration');
  const adminGlobals = { module: { exports: {} }, console, uni: { showToast() {} } };
  for (const node of adminImports.reverse()) {
    for (const specifier of node.specifiers) adminGlobals[specifier.local.name] = {};
    adminSource = adminSource.slice(0, node.start) + adminSource.slice(node.end);
  }
  adminGlobals.SQUARE_BUBBLE_TARGETS = SQUARE_BUBBLE_TARGETS;
  adminGlobals.ANNUAL_REPORT_TARGET = ANNUAL_REPORT_TARGET;
  adminGlobals.refreshAdminStatus = async () => true;
  adminGlobals.getSquareBubbleConfig = async (_ctx, opts) => {
    adminCalls.push(opts || {});
    return { enabled: true, text: '线上最新气泡', target: ANNUAL_REPORT_TARGET };
  };
  vm.runInNewContext(adminSource.replace('export default', 'module.exports ='), adminGlobals);
  const adminPage = adminGlobals.module.exports;
  const adminVm = adminPage.data();
  for (const [name, method] of Object.entries(adminPage.methods)) adminVm[name] = method.bind(adminVm);
  await adminVm.loadConfig();
  assert.equal(adminCalls.length, 1);
  assert.equal(adminCalls[0].forceRefresh, true, '管理员打开气泡管理页必须强制拉取线上最新配置');
  assert.equal(adminVm.form.text, '线上最新气泡');
}

(async () => {
  const main = context.exports.main;
  assert.equal((await main()).config.target, 'weekly');
  let result = await main({ action: 'save', enabled: true, text: '活动开始啦', target: 'activities' });
  assert.equal(result.success, false);
  assert.equal(writes, 0, '普通用户不能写配置');
  admin = true;
  for (const input of [
    { text: '', target: 'weekly' }, { text: '字'.repeat(33), target: 'weekly' },
    { text: '跳转', target: 'https://example.com' }, { text: '跳转', target: '/pages-admin/admin-menu/admin-menu' }
  ]) {
    assert.equal((await main({ action: 'save', enabled: true, ...input })).success, false);
  }
  assert.equal(writes, 0);
  for (const target of ['weekly', 'weekly-selection', 'ranking', 'topics', 'activities', 'societies', 'collage', 'search', 'messages', 'favorites', 'portfolio', 'feed', 'mine', 'feedback', 'contact']) {
    result = await main({ action: 'save', enabled: true, text: ' 新消息 ', target });
    assert.equal(result.success, true);
    assert.equal(result.config.text, '新消息');
    const read = await main();
    assert.equal(read.config.target, target);
    assert.equal(read.config.updatedBy, undefined, '公共接口只返回展示字段');
  }
  assert.equal((await main({ action: 'save', enabled: false, text: '', target: 'weekly' })).success, true);
  assert.equal((await main()).config.enabled, false);
  assert.equal(statusReads, 0, '普通气泡不读取年度任务');
  const annual = { action: 'save', enabled: true, text: '我们做了年度报告', target: ANNUAL_REPORT_TARGET };
  const current = { action: 'get', annualReportYear: 2026 };
  assert.equal((await main(annual)).config.annualReportReady, false);
  assert.equal(stored.annualReportReady, undefined, '不把任务状态写入运营配置');
  assert.equal((await main(current)).config.annualReportReady, false);
  ready = true;
  assert.equal((await main()).config.enabled, false, '旧客户端不会出现无效入口');
  assert.equal((await main({ annualReportYear: 2025 })).config.enabled, false);
  assert.equal(statusReads, 2, '旧客户端无需检查就绪状态');
  const active = (await main(current)).config;
  assert.equal(active.annualReportReady, true);
  assert.equal(active.target, ANNUAL_REPORT_TARGET);
  assert.equal(active.enabled, true);
  assert.equal((await main({ ...annual, enabled: false })).config.enabled, false);
  assert.equal((await main(current)).config.enabled, false);
  assert.equal(statusReads, 3, '已关闭时不再读取任务');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pages.json'), 'utf8'));
  const routes = new Set([...manifest.pages.map(p => '/' + p.path),
    ...manifest.subPackages.flatMap(pkg => pkg.pages.map(p => '/' + pkg.root + '/' + p.path))]);
  assert.equal(SQUARE_BUBBLE_TARGETS.find(t => t.value === ANNUAL_REPORT_TARGET).url, annualUrl);
  for (const { url } of SQUARE_BUBBLE_TARGETS) {
    const page = url.split('?')[0];
    assert.ok(fs.existsSync(path.join(root, page + '.vue')), page);
    assert.ok(routes.has(page), '未注册的跳转页面 ' + page);
  }
  await checkReadState();
  console.log('广场气泡：权限、配置、跳转、点击已读持久化、更新重新显示和活动入口检查通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
