const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const root = path.join(__dirname, '..');

function load(file, globals = {}, named = []) {
  let source = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.vue')) source = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes = parse(source, { sourceType: 'module' }).program.body;
  for (const node of nodes.reverse()) {
    if (node.type === 'ImportDeclaration' || (node.type === 'ExportNamedDeclaration' && !node.declaration)) {
      source = source.slice(0, node.start) + source.slice(node.end);
    } else if (node.type === 'ExportNamedDeclaration') {
      source = source.slice(0, node.start) + source.slice(node.declaration.start);
    } else if (node.type === 'ExportDefaultDeclaration') {
      source = source.slice(0, node.start) + 'module.exports = ' + source.slice(node.declaration.start);
    }
  }
  if (named.length) source += `\nmodule.exports = { ${named.join(', ')} };`;
  const context = { module: { exports: {} }, console: { log() {}, warn() {}, error() {} }, ...globals };
  vm.runInNewContext(source, context, { filename: file });
  return context.module.exports;
}

function runtime(shared = null) {
  const listeners = shared ? shared.listeners : new Map();
  const timers = new Map();
  let nextTimer = 0;
  const state = { isLoggedIn: true, openid: 'user-a', now: 1000, count: 3, calls: 0, prefetches: 0, fail: false, pending: null };
  const uni = shared ? shared.uni : {
    $on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    },
    $emit(event, payload) { listeners.get(event)?.forEach(handler => handler(payload)); }
  };
  const EVENTS = { UNREAD_CHANGED: 'unread-changed' };
  const cacheManager = load('cache/core/manager.js');
  const api = load('api-cache/unread.js', {
    cacheManager,
    emitUnreadChanged: payload => uni.$emit(EVENTS.UNREAD_CHANGED, payload),
    async callCloudAndUnwrap(name, data, options) {
      assert.equal(name, 'getUnreadMessageCount');
      assert.equal(options.silent, true, '自动刷新失败不弹出网络提示');
      state.calls++;
      if (state.fail) throw new Error('offline');
      if (state.pending) return state.pending;
      return { count: state.count };
    }
  }, ['getUnreadCount', 'invalidateUnread', 'updateUnreadCache', 'getCachedUnreadCount']);
  const store = load('cache/stores/unread-badge.js', {
    Date: { now: () => state.now },
    uni, EVENTS, fetchUnreadCount: api.getUnreadCount, invalidateUnread: api.invalidateUnread,
    prefetchMessages(context, options) {
      assert.equal(options.forceRefresh, true);
      state.prefetches++;
    },
    getAppState: () => state, formatErrorForLog: error => error.message,
    setInterval(callback, delay) {
      assert.equal(delay, 120000, '前台每两分钟轮询');
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
    clearInterval(id) { timers.delete(id); }
  });
  return { store, state, timers, uni, api };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

async function testStore() {
  const { store, state, timers, uni, api } = runtime();
  const first = [], second = [];
  const unsubscribe = store.subscribe(count => first.push(count));
  store.subscribe(count => second.push(count));
  await Promise.all([store.initUnreadCount(), store.refreshUnreadCount(), store.initUnreadCount()]);
  assert.equal(state.calls, 1, '启动和多个顶部栏并发刷新只请求一次');
  assert.equal(state.prefetches, 1, '确认有新未读时预取消息首页');
  assert.deepEqual(first, [0, 3], '先挂载的顶部栏在初始化完成时收到未读数');
  assert.deepEqual(second, [0, 3]);
  await store.refreshUnreadCount({ forceRefresh: false });
  await store.refreshUnreadCount({ forceRefresh: false });
  assert.equal(state.calls, 1, '不同时间挂载顶部栏复用近期成功结果');

  uni.$emit('unread-changed', { count: 1 });
  assert.equal(store.getUnreadCount(), 1, '消息页事件同步全局状态');
  uni.$emit('unread-changed', { delta: -1 });
  assert.equal(store.getUnreadCount(), 0, '多订阅者不会重复应用增量');
  assert.equal(first.at(-1), 0);
  const remounted = [];
  store.subscribe(count => remounted.push(count));
  assert.deepEqual(remounted, [0], '新顶部栏不会恢复旧的未读数');

  state.count = 4;
  const beforeInvalidation = state.calls;
  api.invalidateUnread();
  api.invalidateUnread();
  await flush();
  assert.equal(state.calls, beforeInvalidation + 1, '消息页和反馈同时刷新共用一次云调用');
  assert.equal(store.getUnreadCount(), 4, '原有缓存失效刷新仍能驱动红点');
  const beforeRefresh = state.calls;
  state.count = 5;
  await store.refreshUnreadCount();
  assert.equal(state.calls, beforeRefresh + 1, '强制刷新不使用缓存、不重复云调用');
  assert.equal(store.getUnreadCount(), 5);
  state.fail = true;
  await store.refreshUnreadCount();
  assert.equal(store.getUnreadCount(), 5, '断网保留已有红点');
  state.fail = false;
  state.count = 0;
  await store.refreshUnreadCount();
  assert.equal(store.getUnreadCount(), 0, '网络恢复后可重新刷新');

  let resolveRequest;
  state.pending = new Promise(resolve => { resolveRequest = resolve; });
  const pendingRefresh = store.refreshUnreadCount();
  await flush();
  uni.$emit('unread-changed', { count: 0 });
  resolveRequest({ count: 8 });
  await pendingRefresh;
  state.pending = null;
  assert.equal(store.getUnreadCount(), 0, '已读操作之后的旧响应不能重新点亮红点');

  unsubscribe();
  const length = first.length;
  state.now += 120000;
  state.count = 2;
  store.startPolling();
  store.startPolling();
  await flush();
  assert.equal(timers.size, 1, '重复显示不会创建多个定时器');
  assert.equal(store.getUnreadCount(), 2, '进入前台立即检查未读');
  state.count = 6;
  state.now += 120000;
  await [...timers.values()][0]();
  assert.equal(store.getUnreadCount(), 6, '停留前台可获取其他用户的新点赞/评论');
  assert.equal(first.length, length, '销毁顶部栏后取消订阅');
  store.stopPolling();
  assert.equal(timers.size, 0, '进入后台停止轮询');
  state.count = 7;
  const beforeReturn = state.calls;
  store.startPolling();
  await flush();
  assert.equal(state.calls, beforeReturn, '短时间切回前台不重复查询');
  assert.equal(store.getUnreadCount(), 6);
  store.stopPolling();
  state.now += 120000;
  store.startPolling();
  await flush();
  assert.equal(store.getUnreadCount(), 7, '后台返回立即获取新消息');
  store.stopPolling();
  state.isLoggedIn = true;
  state.openid = 'user-b';
  state.count = 9;
  await store.refreshUnreadCount({ forceRefresh: false });
  assert.equal(store.getUnreadCount(), 9, '账号切换不能复用上个账号的刷新时间');

  let finishOldRequest;
  state.pending = new Promise(resolve => { finishOldRequest = resolve; });
  const oldRequest = store.refreshUnreadCount();
  await flush();
  state.openid = 'user-c';
  state.pending = null;
  state.count = 1;
  await store.refreshUnreadCount({ forceRefresh: false });
  finishOldRequest({ count: 99 });
  await oldRequest;
  assert.equal(store.getUnreadCount(), 1, '旧账号的迟到响应不能覆盖当前账号');
  state.isLoggedIn = false;
  const callsBeforeLogout = state.calls;
  store.startPolling();
  await [...timers.values()][0]();
  assert.equal(state.calls, callsBeforeLogout, '未登录时不轮询云函数');
  assert.equal(store.getUnreadCount(), 0);
  store.stopPolling();
}

async function testCrossInstanceAndAcknowledge() {
  const listeners = new Map();
  const uni = {
    $on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    },
    $emit(event, payload) { listeners.get(event)?.forEach(handler => handler(payload)); }
  };
  const shared = { listeners, uni };
  const topBar = runtime(shared);
  const page = runtime(shared);
  const seen = [];
  topBar.store.subscribe(count => seen.push(count));
  await topBar.store.initUnreadCount();
  assert.equal(topBar.store.getUnreadCount(), 3, 'Top bar instance holds the current unread count');

  page.store.clearUnread();
  await flush();
  assert.equal(topBar.store.getUnreadCount(), 0, 'Clearing in one module instance must reach the other through the event bridge');
  assert.equal(seen.at(-1), 0);

  const local = runtime();
  await local.store.initUnreadCount();
  assert.equal(local.store.getUnreadCount(), 3);
  local.store.acknowledgeAllRead();
  assert.equal(local.store.getUnreadCount(), 0, 'acknowledgeAllRead clears immediately');
  const callsBefore = local.state.calls;
  await local.store.refreshUnreadCount({ forceRefresh: false });
  assert.equal(local.state.calls, callsBefore, 'Recent acknowledge suppresses non-forced refresh so stale counts cannot re-light the dot');
  local.state.count = 5;
  await local.store.refreshUnreadCount();
  assert.equal(local.state.calls, callsBefore + 1, 'Forced refresh still queries the server');
  assert.equal(local.store.getUnreadCount(), 5);
}

async function testStartupRetryAndComponents() {
  const { store, state } = runtime();
  state.fail = true;
  await store.initUnreadCount();
  state.fail = false;
  await store.initUnreadCount();
  assert.equal(store.getUnreadCount(), 3, '首次加载失败后允许重试初始化');

  let starts = 0, stops = 0, refreshes = 0, unsubscribed = 0;
  const optionsSeen = [];
  const unreadBadge = {
    startPolling() { starts++; }, stopPolling() { stops++; },
    getUnreadCount: () => 2,
    refreshUnreadCount(options) { optionsSeen.push(options); refreshes++; return Promise.resolve(2); },
    subscribe(callback) { callback(2); return () => { unsubscribed++; }; }
  };
  let cancelledTransitions = 0;
  const app = load('App.vue', { unreadBadge, cancelTabTransition: () => cancelledTransitions++ });
  app.onShow.call({ runWhenPlusReady() {} });
  app.onHide.call({});
  assert.equal(starts, 1);
  assert.equal(stops, 1);
  assert.equal(cancelledTransitions, 1, '进入后台同时释放 Tab 过渡画面');
  const component = load('components/top-bar/top-bar.vue', { unreadBadge, DEFAULT_STATUS_BAR_HEIGHT: 44 });
  const instance = { ...component.data(), ...component.methods, getSafeAreaTop() {}, updateCapsuleAvoidance() {} };
  component.mounted.call(instance);
  assert.equal(instance.unreadMessageCount, 2);
  assert.equal(refreshes, 1, '挂载顶部栏主动获取未读数');
  await instance.refreshUnreadCount();
  assert.equal(refreshes, 2, '暴露的刷新方法请求新数据');
  assert.equal(optionsSeen[0].forceRefresh, false, '挂载复用近期结果');
  assert.equal(optionsSeen[1].forceRefresh, false, '普通刷新复用近期结果');
  await instance.forceRefreshUnreadCount();
  assert.equal(optionsSeen[2], undefined, '主动刷新保留强制查询');
  component.beforeUnmount.call(instance);
  assert.equal(unsubscribed, 1);
}

(async () => {
  await testStore();
  await testCrossInstanceAndAcknowledge();
  await testStartupRetryAndComponents();
  console.log('[test-unread-badge] PASS: initialization, events, read state, cross-instance sync, refresh, retry, concurrency, polling and lifecycle');
})().catch(error => { console.error(error); process.exitCode = 1; });
