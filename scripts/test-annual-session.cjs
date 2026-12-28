'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { shallowRef } = require('vue');
const { initPreContext, preJs } = require('@dcloudio/uni-cli-shared');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

const a = { _openid: 'a', _id: 'doc-a' };
const b = { _openid: 'b', _id: 'doc-b' };
const restored = { _openid: 'a' }; // 修复前 getUserProfile(onlyProfile) 缓存的身份字段
const lookup = 'getBatchUserProfiles';
const snapshot = 'getAnnualReport';

function annualScript(file) {
  const text = fs.readFileSync(path.join(__dirname, '../pages-content/special-event/annual', file), 'utf8');
  const code = file.endsWith('.vue') ? text.match(/<script>([\s\S]*?)<\/script>/)[1] : text;
  return preJs(code, file).replace(/^import .*$/gm, '').replace('export default ', 'module.exports = ').replace(/^export /gm, '');
}

function runtime(initial, options = {}) {
  initPreContext('app', {}, options.platform || 'app-ios');
  const clock = fakeTime();
  const calls = [], routes = [], rendered = [];
  const app = { globalData: {} };
  const storage = new Map();
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    navigateTo: ({ url }) => routes.push(url)
  };
  const state = load('utils/app-state.js', { uni, getApp: () => app, shallowRef, ...clock.globals },
    ['getAppState', 'getActiveAccountId', 'setUserSession', 'clearUserSession', 'patchAppState',
      'markLoginProcessStarted', 'waitForLoginReady']);
  function setUser(user) {
    storage.clear();
    state.clearUserSession();
    if (user) {
      state.setUserSession({ ...user });
      storage.set('userInfo', { ...user });
      storage.set('userOpenId', user._openid);
    } else {
      state.patchAppState({ openid: 'anonymous-runtime' });
    }
    state.patchAppState({ _loginProcessCompleted: true });
  }
  setUser(initial);
  async function cloudCall(name, payload) {
    calls.push([name, structuredClone(payload)]);
    const { openid, userId, part } = payload;
    if (name === options.waitFor && openid === 'a') await options.pending.promise;
    if (name === lookup) return { result: { success: true, userProfiles: options.profiles || [a] } };
    if (name !== snapshot) throw new Error('Unexpected API ' + name);
    if (options.denied || ![a, b].some(user => user._id === userId && user._openid === openid)) {
      return { result: { success: false, code: 'AUTH_REQUIRED' } };
    }
    const data = JSON.stringify({ version: 1, year: 2026, nickname: openid, total: 0, cards: [] });
    const chunks = options.split ? [data.slice(0, 10), data.slice(10, 30), data.slice(30)] : [data];
    return { result: { success: true, part, parts: chunks.length, data: chunks[part] } };
  }
  const scope = vm.createContext({
    ...state, uni, cloudCall, module: {}, ...clock.globals,
    ...load('utils/asyncTimeout.js', clock.globals, ['withTimeout']),
    WorkSpread: {}, WritingDays: {}, PoemAppreciation: {}, dateText: String, timelineFont: '',
    hasAcceptedPrivacyConsent: () => options.consent !== false,
    fontManager: { ensureFontAvailable: async () => options.font?.promise },
    makePoster: async () => 'annual.png',
    markRaw: value => value, preparePlayback(data) { rendered.push(data.nickname); return data; }
  });
  vm.runInContext(annualScript('source.js'), scope, { filename: 'source.js' });
  vm.runInContext(annualScript('AnnualStory.vue'), scope, { filename: 'AnnualStory.vue' });
  const component = scope.module.exports;
  const page = {
    ...component.data(), ...component.methods, year: 2026, step: 0,
    get favorites() { return component.computed.favorites.call(this); },
    $nextTick: fn => fn(),
    $emit(name, step) { this.step = name === 'turn' ? step : 0; }
  };
  return { page, calls, routes, rendered, setUser, state, clock, storage };
}

async function testStartupAccount() {
  const run = runtime(null);
  run.storage.set('userInfo', a);
  run.state.patchAppState({ openid: a._openid });
  await run.page.start();
  assert.equal(run.page.status, '请先登录', '仅有残留资料和运行时标识不能读取年报');
  assert.deepEqual(run.calls, []);
  run.state.markLoginProcessStarted();
  const opening = run.page.start();
  await drain();
  assert.equal(run.page.status, '');
  assert.deepEqual(run.calls, []);
  run.setUser(b);
  await opening;
  assert.equal(run.page.report.nickname, 'b');
  assert.deepEqual(run.calls.map(([name]) => name), [snapshot]);
}

async function testAndroidSlowFont() {
  const font = deferred(), pending = deferred();
  const { page, clock, calls } = runtime(restored, { platform: 'app-android', waitFor: snapshot, pending, font });
  const loading = page.start();
  await drain();
  page.advance();
  page.advance();
  pending.resolve();
  await clock.tick(500);
  assert.equal(page.step, 1, '报告返回后立即打开一次，无需等待字体注册');
  assert.equal(page.report.nickname, 'a');
  assert.deepEqual(calls.map(([name]) => name), [lookup, snapshot]);
  await page.preparePoster(page._run);
  assert.equal(page.poster, '', '字体加载期间不提前绘制海报');
  font.resolve();
  await loading;
  await clock.tick(200);
  assert.equal(page.poster, 'annual.png');
  assert.equal(page.step, 1);
}

async function testAndroidRequestTimeout() {
  const options = { platform: 'app-android', waitFor: snapshot, pending: deferred() };
  const { page, clock, calls, rendered } = runtime(a, options);
  page.start();
  page.advance();
  await clock.tick(15000);
  assert.equal(page.status, '轻触重试', '认证或云端请求没有回调时允许重试');
  options.waitFor = null;
  page.advance();
  await drain();
  assert.equal(page.status, '轻触开启');
  page.advance();
  assert.equal(page.step, 1);
  options.pending.resolve();
  await drain();
  assert.deepEqual(rendered, ['a']);
  assert.equal(calls.length, 2);
}

async function testRestoredSession() {
  const { page, calls, routes } = runtime(restored, { split: true });
  await page.start({ openid: 'b', userId: 'doc-b' });
  assert.deepEqual(calls, [
    [lookup, { openid: 'a', userIds: ['a'], rawAvatar: true }],
    ...[0, 1, 2].map(part => [snapshot, { openid: 'a', userId: 'doc-a', year: 2026, part }])
  ]);
  assert.equal(page.status, '轻触开启');
  assert.equal(page.report.nickname, 'a');
  page.advance();
  assert.equal(page.step, 1);
  assert.deepEqual(routes, []);
}

async function testInvalidProfiles() {
  for (const profiles of [[], [b], [restored], [a, { ...a, _id: 'duplicate' }]]) {
    const { page, calls, routes } = runtime(restored, { profiles });
    await page.start();
    assert.deepEqual(calls.map(([name]) => name), [lookup]);
    assert.equal(page.report, null);
    assert.equal(page.status, '轻触重试');
    assert.deepEqual(routes, []);
  }
}

async function testRetryAndGuest() {
  const options = { denied: true };
  const { page, calls, routes } = runtime(a, options);
  await page.start();
  assert.equal(page.status, '轻触重试');
  options.denied = false;
  page.advance();
  await drain();
  assert.equal(page.report.nickname, 'a');
  assert.deepEqual(calls.map(([name]) => name), [snapshot, snapshot]);
  assert.deepEqual(routes, []);

  const guest = runtime(null);
  await guest.page.start();
  assert.equal(guest.page.status, '请先登录');
  guest.page.advance();
  assert.deepEqual(guest.routes, ['/pages/login/login']);
  assert.deepEqual(guest.calls, []);
}

async function testChangingSession() {
  const app = runtime(null);
  await app.page.start();
  app.setUser(a);
  await app.page.advance();
  assert.equal(app.page.report.nickname, 'a');
  assert.deepEqual(app.routes, []);

  const switching = runtime(a);
  switching.state.patchAppState({ openid: 'b' });
  await switching.page.start();
  switching.page.advance();
  await drain();
  assert.equal(switching.page.status, '轻触重试');
  assert.deepEqual(switching.routes, []);
  assert.deepEqual(switching.calls, []);

  const unconfirmed = runtime(restored, { consent: false });
  await unconfirmed.page.start();
  assert.deepEqual(unconfirmed.calls, []);
  assert.deepEqual(unconfirmed.routes, []);
}

async function testLateResponses() {
  for (const waitFor of [lookup, snapshot]) {
    for (const next of [b, null]) {
      const pending = deferred();
      const { page, calls, rendered, setUser } = runtime(waitFor === lookup ? restored : a, { waitFor, pending });
      const previous = page.start();
      await drain();
      assert.equal(calls.at(-1)[0], waitFor);
      setUser(next);
      page.checkOwner();
      await drain();
      pending.resolve();
      await previous;
      assert.deepEqual(rendered, next ? ['b'] : []);
      assert.equal(page.report?.nickname, next?._openid);
      if (waitFor === lookup) {
        assert.ok(!calls.some(([name, data]) => name === snapshot && data.openid === 'a'));
      }
    }
  }
}

(async () => {
  for (const test of [testStartupAccount, testRestoredSession, testInvalidProfiles, testRetryAndGuest, testChangingSession, testLateResponses,
    testAndroidSlowFont, testAndroidRequestTimeout]) {
    await test();
    console.log('PASS', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
