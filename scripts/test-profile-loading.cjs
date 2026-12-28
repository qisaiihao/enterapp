const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { shallowRef, watch } = require('vue');

const root = path.join(__dirname, '..');
const quiet = { log() {}, warn() {}, error() {} };
const drain = async () => { for (let i = 0; i < 70; i++) await Promise.resolve(); };
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function load(file, globals = {}, names = []) {
  let source = fs.readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.vue')) source = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const imports = {};
  for (const node of parse(source, { sourceType: 'module' }).program.body.reverse()) {
    if (node.type === 'ImportDeclaration') {
      node.specifiers.forEach(spec => { imports[spec.local.name] = {}; });
      source = source.slice(0, node.start) + source.slice(node.end);
    } else if (node.type === 'ExportNamedDeclaration') {
      source = source.slice(0, node.start) + source.slice(node.declaration ? node.declaration.start : node.end);
    } else if (node.type === 'ExportDefaultDeclaration') {
      source = source.slice(0, node.start) + 'module.exports = ' + source.slice(node.declaration.start);
    }
  }
  if (names.length) source += `\nmodule.exports = { ${names.join(', ')} };`;
  const scope = { ...imports, console: quiet, module: { exports: {} }, ...globals };
  vm.runInNewContext(source, scope, { filename: file });
  return scope.module.exports;
}

function runtime({ getTempUrl = async value => value, checkLoginOrPrompt = async () => false, logout } = {}) {
  const clock = { now: 100000 };
  class FakeDate extends Date { static now() { return clock.now; } }
  const storage = new Map(), calls = [], writes = [];
  const app = { globalData: { openid: 'me', isLoggedIn: true, _loginProcessCompleted: true,
    userInfo: { _openid: 'me', nickName: '本地名字', avatarUrl: '/local.png' } } };
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast() {}, hideTabBar() {}, stopPullDownRefresh() {}
  };
  const base = { uni, Date: FakeDate, getApp: () => app, shallowRef,
    setTimeout: () => 1, clearTimeout() {}, clearInterval() {},
    normalizeAppBackgroundMode: () => '', captureFavoriteRead: () => () => true };
  const state = load('utils/app-state.js', base, ['getOpenid', 'getAppState', 'patchAppState',
    'setUserSession', 'clearUserSession', 'getActiveAccountId']);
  const cacheManager = load('cache/core/manager.js', base);
  const api = load('api-cache/my.js', { ...base, ...state, cacheManager,
    avatarCache: { getSavedAvatar() {} }, fileUrlCache: { getTempUrl },
    ...load('utils/asyncTimeout.js', base, ['withTimeout']),
    callCloudAndUnwrap: (name, payload, options) => {
      const request = deferred(); calls.push({ name, payload, options, ...request }); return request.promise;
    }
  }, ['getMyInfo', 'getMyPosts', 'getMyFavorites', 'getMyFollowerCount', 'getCachedMyProfile',
    'invalidateMyInfo', 'invalidateMyPosts', 'invalidateMyFavorites', 'prefetchMyProfile', 'isMyProfilePreloading']);
  const definition = load('pages/profile/profile.vue', {
    ...base, ...state, ...api, checkLoginOrPrompt, logout, getThemeMode: () => 'light', applyThemeMode() {}, updateTabBarStatus() {},
    invalidateMyProfile() {}, resolveUserAvatar: value => value || '/avatar.png',
    getUserAvatarSeed: user => user._openid,
    extractGrowthStats: user => user.growthCounts || { seed: 0 },
    applyUserInfoWithAppBackground: async user => {
      writes.push(user); app.globalData.userInfo = user; storage.set('userInfo', user); return user;
    }
  });
  function page() {
    return Object.assign(definition.data(), definition.methods, {
      onShow: definition.onShow, onUnload: definition.onUnload,
      setData(updates) { Object.assign(this, updates); }, formatTime: String,
      ensureGlobalEventBindings() {}, releaseGlobalEventBindings() {},
      finishBackgroundActionSheet() {}
    });
  }
  function pending(kind, from = 0) {
    return calls.slice(from).filter(call => kind === 'followers' ? call.name === 'follow'
      : call.name === 'getMyProfileData' && (kind === 'header' ? call.payload.limit === undefined : call.payload.limit !== undefined));
  }
  function settleContent(from = 0, suffix = 'new') {
    for (const request of pending('header', from)) request.resolve({ userInfo: { nickName: suffix, avatarUrl: '/avatar.png' } });
    for (const request of pending('posts', from)) request.resolve({
      userInfo: { nickName: suffix, avatarUrl: '/avatar.png' }, posts: makePosts(suffix)
    });
  }
  async function seed() {
    const tasks = [api.getMyInfo(), api.getMyPosts({ pageSize: 5, originalOnly: false }), api.getMyFollowerCount()];
    await drain(); settleContent(0, 'cached');
    const { payload } = pending('followers')[0];
    assert.equal(payload.action, 'getFollowCounts');
    assert.equal(payload.limit, undefined);
    pending('followers')[0].resolve({ followerCount: 7, followingCount: 45 });
    await Promise.all(tasks);
    calls.length = 0;
  }
  return { clock, storage, calls, app, api, cacheManager, page, pending, settleContent, seed, writes, definition, state, uni };
}
const makePosts = prefix => Array.from({ length: 5 }, (_, i) => ({ _id: `${prefix}-${i}`, _openid: 'me', title: prefix }));
const ids = posts => Array.from(posts, post => post._id);

async function testProfileRedaction() {
  const { api, cacheManager, calls, pending } = runtime();
  const fields = { nickName: '诗友', password: 'old-field' };
  const info = cacheManager.namespace('me:info');
  const display = cacheManager.namespace('me:display:v1');
  info.set('user:me', { ...fields }, { ttlMs: 5000 });
  display.set('header:user:me', { userId: 'me', value: { ...fields } }, { ttlMs: 5000 });
  const check = user => {
    assert.equal(user.nickName, fields.nickName);
    assert.equal('password' in user, false);
  };
  check(api.getCachedMyProfile().userInfo);
  check(await api.getMyInfo());
  check(info.get('user:me'));
  check(display.get('header:user:me').value);
  assert.equal(calls.length, 0);
  const result = api.getMyInfo(null, { forceRefresh: true });
  await drain();
  pending('header')[0].resolve({ userInfo: fields });
  check(await result);
  check(api.getCachedMyProfile().userInfo);
}

async function testColdTabPrefetch() {
  for (const ready of [true, false]) {
    const app = runtime();
    const preload = app.api.prefetchMyProfile();
    await app.api.prefetchMyProfile();
    await drain();
    assert.equal(app.calls.length, 1, '资料和帖子只发一次合并请求');
    assert.equal(app.calls[0].payload.limit, 5);
    assert.equal(app.calls[0].options.silent, true);
    if (ready) { app.settleContent(); await preload; }
    const page = app.page(), loading = page.checkLoginAndFetchData();
    if (ready) assert.equal(page.myPosts.length, 5, '预取完成时首帧已有帖子');
    await drain();
    assert.equal(app.pending('posts').length, 1, '提前进入也复用在途请求');
    assert.equal(app.pending('header').length, 0);
    if (!ready) app.settleContent();
    await Promise.all([preload, loading]);
    assert.deepEqual(ids(page.myPosts), ids(makePosts('new')));
    assert.equal(page.userInfo.nickName, 'new');
    app.pending('followers')[0].resolve({ followerCount: 17 });
    await app.api.prefetchMyProfile();
    assert.equal(app.pending('posts').length, 1, '新鲜首批不预取');
  }
  for (const action of ['refresh', 'invalidate', 'switch']) {
    const app = runtime(), page = app.page();
    const preload = app.api.prefetchMyProfile().catch(() => {});
    await drain();
    if (action === 'invalidate') app.api.invalidateMyPosts();
    if (action === 'switch') {
      app.state.setUserSession({ _openid: 'other', nickName: 'other' });
    }
    const fresh = action === 'refresh' ? page.forceRefresh() : page.checkLoginAndFetchData();
    await drain();
    assert.equal(app.pending('posts').length, 2, action + ' 不复用旧请求');
    app.settleContent(1, 'fresh');
    app.pending('followers')[0].resolve({ followerCount: 2 });
    await fresh;
    app.settleContent(0, 'outdated');
    await preload;
    assert.equal(page.userInfo.nickName, 'fresh');
    assert.deepEqual(ids(app.api.getCachedMyProfile({ pageSize: 5 }).posts), ids(makePosts('fresh')));
  }
  const links = [];
  const app = runtime({ getTempUrl: id => {
    const task = deferred(); links.push({ id, ...task }); return task.promise;
  } });
  const loading = app.api.getMyInfo();
  await drain();
  app.pending('header')[0].resolve({ userInfo: {
    avatarUrl: 'cloud://face', updatedAt: 7, appBackgroundUrl: 'cloud://wall'
  } });
  await drain();
  assert.deepEqual(links.map(link => link.id), ['cloud://face', 'cloud://wall'], '头像背景同批提交');
  links[1].reject(new Error('unavailable'));
  links[0].resolve('https://cdn/face');
  const user = await loading;
  assert.equal(user.avatarUrl, 'https://cdn/face?v=7');
  assert.equal(user.appBackgroundUrl, 'cloud://wall');
}

async function testCachedFirstAndIndependentFollowers() {
  const app = runtime();
  const empty = runtime();
  const zero = empty.api.getMyFollowerCount();
  await drain();
  empty.pending('followers')[0].resolve({ followerCount: 0, followingCount: 7 });
  assert.equal(await zero, 0);
  await app.seed(); app.clock.now += 61000;
  const page = app.page();
  const loading = page.checkLoginAndFetchData();
  assert.equal(page.hasInitialSnapshot, true, '缓存在网络请求完成前同步展示');
  assert.equal(page.userInfo.nickName, 'cached');
  assert.equal(page.followerCount, 7);
  assert.deepEqual(ids(page.myPosts), ids(makePosts('cached')));
  await drain();
  assert.equal(app.calls.length, 2, '过期后资料和帖子合并刷新，粉丝数独立刷新');
  assert.equal(app.pending('header').length, 0);
  assert.equal(app.pending('posts')[0].payload.skip, 0);
  app.settleContent();
  await loading;
  assert.equal(page.userInfo.nickName, 'new');
  assert.deepEqual(ids(page.myPosts), ids(makePosts('new')));
  assert.equal(page.isAtomicRefreshing, false, '粉丝请求仍未返回时列表已可交互');
  assert.equal(page.followerCount, 7);
  app.pending('followers')[0].resolve({ followerCount: 19 }); await drain();
  assert.equal(page.followerCount, 19, '后台新计数单独更新');

  const pagination = page.loadMyPosts(); await drain();
  app.pending('posts').at(-1).resolve({ posts: makePosts('older') }); await pagination;
  assert.equal(page.page, 2);
  const posts = page.myPosts, calls = app.calls.length;
  page.onShow(); await drain();
  assert.equal(page.myPosts, posts, '短时返回保留已加载的多页列表及引用');
  assert.equal(page.page, 2);
  assert.equal(app.calls.length, calls, '60 秒内返回命中缓存，不重复云请求');
  app.clock.now += 61000;
  page.swiperHeights = { 0: 123 };
  const heights = page.swiperHeights, agedStart = app.calls.length;
  page.onShow(); await drain();
  assert.equal(app.pending('posts', agedStart).length, 0, '翻页后长时返回只后台刷新头部，不改变 offset 分页边界');
  assert.equal(app.calls.length - agedStart, 2, '资料和粉丝独立刷新');
  assert.equal(app.pending('header', agedStart)[0].payload.onlyProfile, true, '已翻页时只更新资料');
  app.pending('header', agedStart)[0].resolve({ userInfo: { nickName: 'new profile' } });
  app.pending('followers', agedStart)[0].resolve({ followerCount: 21 }); await drain();
  assert.equal(page.userInfo.nickName, 'new profile');
  assert.equal(page.followerCount, 21);
  assert.equal(page.myPosts, posts);
  assert.equal(page.swiperHeights, heights, '回页保留已测量的图片布局');
  assert.equal(page.page, 2);
  const start = app.calls.length;
  const refresh = page.refreshProfileAtomically({ reason: 'pull-down', forceRefresh: true });
  await drain();
  assert.equal(app.calls.length - start, 2, '主动刷新合并资料和首屏，绕过所有新鲜网络缓存');
  assert.equal(app.pending('posts', start).length, 1);
  assert.equal(page.myPosts, posts, '主动刷新期间仍显示已有内容');
  app.pending('followers', start)[0].resolve({ followerCount: 23 }); await drain();
  assert.equal(page.followerCount, 23);
  app.settleContent(start, 'latest');
  await refresh;
  assert.equal(page.followerCount, 23, '头部快照迟到不会覆盖已更新的计数');
}

async function testSessionAndFailure() {
  const app = runtime(), page = app.page();
  const loading = page.checkLoginAndFetchData();
  assert.equal(page.hasInitialSnapshot, true, '没有帖子缓存也先显示当前账号头部');
  assert.equal(page.userInfo.nickName, '本地名字');
  assert.equal(page.isAtomicRefreshing, true, '空列表继续显示加载提示');
  await drain();
  assert.equal(app.pending('header').length, 0, '冷启动没有重复的资料请求');
  app.pending('posts')[0].reject(new Error('offline'));
  app.pending('followers')[0].reject(new Error('offline'));
  await loading; await drain();
  assert.equal(page.userInfo.nickName, '本地名字');
  assert.equal(page.postsLoadError, true, '失败与成功的空列表区分');

  const cached = runtime(); await cached.seed(); cached.clock.now += 61000;
  const cachedPage = cached.page(); const refresh = cachedPage.checkLoginAndFetchData(); await drain();
  assert.equal(cached.pending('header').length, 0, '缓存过期时也只发完整请求');
  cached.pending('posts')[0].reject(new Error('offline'));
  cached.pending('followers')[0].reject(new Error('offline'));
  await refresh; await drain();
  assert.equal(cachedPage.myPosts.length, 5, '刷新失败不清空已显示的帖子');
  assert.equal(cachedPage.followerCount, 7);
  const reopened = cached.page();
  const reopening = reopened.checkLoginAndFetchData();
  assert.deepEqual(ids(reopened.myPosts), ids(makePosts('cached')),
    '网络强刷失败后重新进入页面仍可立即读取成功快照');
  await drain();
  for (const request of cached.calls) request.reject(new Error('still offline'));
  await reopening; await drain();
  assert.equal(reopened.myPosts.length, 5);
}

async function testLatestResponseAndUnload() {
  const app = runtime(), page = app.page();
  const older = page.refreshProfileAtomically({ forceRefresh: true }); await drain();
  const from = app.calls.length;
  const newer = page.refreshProfileAtomically({ forceRefresh: true }); await drain();
  app.settleContent(from, 'newest');
  app.pending('followers', from)[0].resolve({ followerCount: 40 });
  await newer; await drain();
  app.pending('posts')[0].resolve({ userInfo: { nickName: 'obsolete' }, posts: makePosts('obsolete') });
  app.pending('followers')[0].resolve({ followerCount: 1 });
  await older; await drain();
  assert.equal(page.userInfo.nickName, 'newest');
  assert.equal(page.followerCount, 40);
  assert.deepEqual(ids(app.api.getCachedMyProfile({ pageSize: 5, originalOnly: false }).posts), ids(makePosts('newest')),
    '迟到请求也不能污染下次进页面的展示缓存');

  const start = app.calls.length;
  const leaving = page.refreshProfileAtomically({ forceRefresh: true }); await drain();
  page.onUnload(); const writes = app.writes.length;
  app.settleContent(start, 'after-unload');
  app.pending('followers', start)[0].resolve({ followerCount: 99 }); await leaving; await drain();
  assert.equal(page.userInfo.nickName, 'newest');
  assert.equal(page.followerCount, 40);
  assert.equal(app.writes.length, writes, '卸载后的响应不再同步用户会话');
}

async function testAccountIsolationAndInvalidation() {
  const app = runtime(); await app.seed();
  const page = app.page(); await page.checkLoginAndFetchData();
  const pending = page.refreshProfileAtomically({ forceRefresh: true }); await drain();
  app.state.setUserSession({ _openid: 'other', nickName: '另一个账号' });
  const from = app.calls.length;
  const next = page.checkLoginAndFetchData();
  assert.equal(page.userInfo.nickName, '另一个账号');
  assert.equal(page.myPosts.length, 0);
  assert.equal(page.followerCount, 0, '账号切换不显示前一人的粉丝数');
  assert.equal(app.api.getCachedMyProfile({ pageSize: 5, originalOnly: false }).posts, undefined);
  await drain();
  for (const request of app.calls.slice(0, from)) {
    request.resolve(request.name === 'follow' ? { followerCount: 99 }
      : { userInfo: { nickName: '旧账号' }, posts: makePosts('private') });
  }
  await pending; await drain();
  assert.equal(page.userInfo.nickName, '另一个账号');
  assert.equal(page.myPosts.length, 0);
  app.settleContent(from, 'other-fresh'); app.pending('followers', from)[0].resolve({ followerCount: 2 });
  await next; await drain();
  assert.equal(page.userInfo._openid, 'other');
  assert.equal(page.followerCount, 2);
  app.api.invalidateMyInfo(); app.api.invalidateMyPosts();
  const cached = app.api.getCachedMyProfile({ pageSize: 5, originalOnly: false });
  assert.equal(cached.userInfo, undefined, '资料失效同步清除展示快照');
  assert.equal(cached.posts, undefined, '删帖等失效操作不会从展示快照复活旧帖子');
}

async function testFollowingAndWeeklyCache() {
  let user = 'reader';
  const calls = [];
  const cacheManager = load('cache/core/manager.js');
  const env = { cacheManager, getOpenid: () => user, hydrateTempUrls: async () => {},
    withTimeout: promise => promise, callCloudAndUnwrap: (name, payload) => {
      const request = deferred(); calls.push({ name, payload, ...request }); return request.promise;
    } };
  const { getFollowingUsers, invalidateFollowingUsers } = load('api-cache/following-users.js', env);
  const { getWeeklyRanking, getWeeklyHomePreview } = load('api-cache/weekly.js', env);
  const read = async (task, value) => {
    await drain();
    calls.at(-1).resolve(value);
    return task;
  };
  await read(getFollowingUsers(), { users: ['one'] });
  assert.equal(calls[0].name, 'getFollowingUsersWithUpdate');
  await read(getFollowingUsers({ forceRefresh: true }), { users: ['two'] });
  assert.deepEqual(await getFollowingUsers(), ['two']);
  assert.equal(calls.length, 2);
  const failed = getFollowingUsers({ forceRefresh: true });
  await drain();
  calls.at(-1).reject(new Error('offline'));
  await assert.rejects(failed, /offline/);
  const late = getFollowingUsers({ forceRefresh: true });
  await drain();
  const request = calls.at(-1);
  user = 'other';
  request.resolve({ users: ['late'] });
  await assert.rejects(late, /账号已切换/);
  assert.deepEqual(await read(getFollowingUsers(), { users: ['three'] }), ['three']);
  invalidateFollowingUsers();
  assert.deepEqual(await read(getFollowingUsers(), { users: [] }), []);
  assert.equal(calls.length, 6);
  await read(getWeeklyHomePreview(), { topics: [] });
  await read(getWeeklyRanking(), { rankingItems: [{ liked: true }] });
  assert.equal(calls.at(-1).payload.openid, 'other');
  user = 'reader';
  await getWeeklyHomePreview();
  const fresh = await read(getWeeklyRanking(), { rankingItems: [{ liked: false }] });
  assert.equal(fresh.rankingItems[0].liked, false);
  assert.equal(calls.length, 9);
  const old = getWeeklyRanking({ forceRefresh: true });
  await drain();
  user = null;
  calls.at(-1).resolve({ rankingItems: [{ liked: true }] });
  assert.equal((await old).rankingItems, undefined);
}

async function testLogoutClearsVisibleData() {
  for (const nextId of ['anonymous', null]) {
    const app = runtime(); await app.seed();
    const page = app.page(); await page.checkLoginAndFetchData();
    const old = page.refreshProfileAtomically({ forceRefresh: true }); await drain();
    app.state.patchAppState({ openid: nextId, isLoggedIn: false, userInfo: null });
    page.onShow();
    assert.equal(Object.keys(page.userInfo).length, 0, '没有新 session 的登出也立即清除头部');
    assert.equal(page.myPosts.length, 0);
    assert.equal(page.followerCount, 0);
    const writes = app.writes.length;
    app.settleContent(0, 'late-private');
    app.pending('followers')[0].resolve({ followerCount: 88 });
    await old; await drain();
    assert.equal(page.myPosts.length, 0, '登出前的迟到响应不得恢复前账号数据');
    assert.equal(Object.keys(page.userInfo).length, 0);
    assert.equal(page.followerCount, 0);
    assert.equal(app.writes.length, writes);
  }
}

async function testMountedProfileSession() {
  for (const loginWhileVisible of [false, true]) {
    const prompt = deferred(), guest = deferred();
    const app = runtime({ checkLoginOrPrompt: () => prompt.promise, logout: () => guest.promise });
    const page = app.page(), { state, definition } = app;
    state.clearUserSession();
    state.patchAppState({ openid: 'guest' });
    const stop = watch(definition.computed.profileAccountId, definition.watch.profileAccountId.bind(page));
    const entering = page.onShow();
    await drain();
    assert.equal(app.calls.length, 0, '匿名 openid 不触发个人主页请求');
    if (!loginWhileVisible) {
      prompt.resolve(false);
      await entering;
      page._profilePageVisible = false;
    }
    const pendingGuest = page.reinitializeAnonymousOpenid();
    state.setUserSession({ _openid: 'me', nickName: '登录后' });
    await drain();
    if (loginWhileVisible) {
      prompt.resolve(true);
    } else {
      assert.equal(app.calls.length, 0, '隐藏的 Tab 等到显示时读取账号数据');
      page.onShow();
    }
    guest.resolve({ anonymousOpenid: 'expired' });
    await pendingGuest;
    await drain();
    assert.equal(state.getOpenid(), 'me');
    assert.equal(app.storage.get('userOpenId'), 'me');
    assert.equal(page.userInfo.nickName, '登录后');
    assert.equal(app.pending('posts').length, 1, '恢复和显示回调只读一次主页');
    app.settleContent();
    app.pending('followers')[0].resolve({ followerCount: 2 });
    await entering;
    await drain();
    assert.equal(page.myPosts.length, 5);
    state.clearUserSession();
    state.patchAppState({ openid: 'me' });
    await drain();
    assert.equal(page.myPosts.length, 0, '匿名身份沿用相同 openid 时也立即清空主页');
    stop();
  }
}

async function testMountedSettingsSession() {
  const { state, uni, storage } = runtime();
  state.clearUserSession();
  const reads = [], save = deferred(), invalidations = [];
  const settings = load('pages/settings/settings.vue', {
    ...state, uni, getUserInfo: userId => {
      const task = deferred(); reads.push({ ...task, userId }); return task.promise;
    },
    updateProfileVisibility: () => save.promise,
    invalidateMyInfo: () => invalidations.push('info'), invalidateMyPosts: () => invalidations.push('posts'),
    invalidateUserInfo: id => invalidations.push(id), invalidateUserPosts: id => invalidations.push(id)
  });
  const page = { ...settings.methods };
  for (const name of ['settingsAccountId', 'isLoggedIn']) {
    Object.defineProperty(page, name, { get: settings.computed[name] });
  }
  const stop = watch(() => page.settingsAccountId, settings.watch.settingsAccountId.bind(page));
  settings.onShow.call(page);
  assert.equal(page.isLoggedIn, false);
  state.setUserSession({ _openid: 'a' });
  await drain();
  assert.equal(page.isLoggedIn, true);
  page.openCancelAccount();
  const pending = page.saveProfileVisibility(true);
  state.setUserSession({ _openid: 'b' });
  await drain();
  assert.deepEqual(reads.map(r => r.userId), ['a', 'b']);
  assert.equal(page.showCancelExplain, false);
  reads[1].resolve({ showNonOriginalPoems: false });
  reads[0].resolve({ showNonOriginalPoems: true });
  save.resolve();
  await pending;
  assert.equal(page.showNonOriginalPoems, false);
  assert.equal(storage.get('userInfo').showNonOriginalPoems, undefined, '旧账号保存结果不能改写新缓存');
  assert.equal(invalidations.length, 0);
  await page.saveProfileVisibility(true);
  assert.equal(storage.get('userInfo').showNonOriginalPoems, true);
  assert.equal(state.getAppState().userInfo.showNonOriginalPoems, true);
  state.clearUserSession();
  assert.equal(page.isLoggedIn, false);
  stop();
}

async function testMountedHomeAccount() {
  const { state, uni } = runtime();
  let reads = 0;
  const home = load('pages/index/index.vue', { ...state, uni, poemOutboxRows() { reads++; return []; } });
  const page = { ...home.methods, openid: 'first-render', feedVisible: true, resetFollowingFeed() {} };
  const stop = watch(home.computed.followingViewerId, home.watch.followingViewerId.bind(page));
  assert.equal(page.getCurrentUserId(), 'me');
  page.resumePublishedPoems();
  page.publishedPoems = [{ _id: 'mine' }];
  state.clearUserSession();
  state.patchAppState({ openid: 'me' });
  await drain();
  assert.equal(page.getCurrentUserId(), '', '访客与之前用户的运行时 openid 相同也不能判断为本人');
  assert.equal(page.publishedPoems.length, 0);
  assert.equal(reads, 1, '退出后不再读取该用户发件箱');
  state.setUserSession({ _openid: 'another' });
  await drain();
  assert.equal(page.getCurrentUserId(), 'another');
  assert.equal(reads, 2);
  stop();
}

(async () => {
  for (const test of [testProfileRedaction, testColdTabPrefetch, testCachedFirstAndIndependentFollowers, testSessionAndFailure,
    testLatestResponseAndUnload, testAccountIsolationAndInvalidation, testLogoutClearsVisibleData, testFollowingAndWeeklyCache,
    testMountedProfileSession, testMountedSettingsSession, testMountedHomeAccount]) {
    await test(); console.log(`PASS ${test.name}`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
