const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./test-splash-startup.cjs');

const drain = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function runtime() {
  const requests = [], scrolls = [], invalidations = [], storage = new Map(), toasts = [];
  const control = { original: null, reading: null, following: null, random: null, hydrate: null, viewer: 'me', own: [] };
  const cacheManager = { namespace: () => ({ get: () => control.cached }) };
  const { isPublicPreview } = load('api-cache/detail-preview.js', { cacheManager }, ['isPublicPreview']);
  const fetch = mode => options => {
    requests.push({ mode, options });
    return control[mode]?.promise || Promise.resolve([{ _id: mode, content: mode }]);
  };
  const component = load('pages/poem-square/poem-square.vue', {
    clearTimeout, setTimeout, ORIGINAL_POEMS_PAGE_SIZE: 10,
    uni: {
      getStorageSync: key => storage.get(key),
      removeStorageSync: key => storage.delete(key),
      pageScrollTo: value => scrolls.push(value.scrollTop),
      stopPullDownRefresh() {}, showToast: options => toasts.push(options.title)
    },
    cacheManager, isPublicPreview, getActiveAccountId: () => control.viewer,
    checkLoginOrPrompt: async () => !!control.viewer,
    async getMyPosts(options) {
      requests.push({ mode: 'own', options });
      return control.own[options.page] || [];
    },
    peekMountainPoems: () => undefined,
    getOriginalPoems: options => fetch(options.randomPoems ? 'random' : 'original')(options),
    getMountainPoems: fetch('reading'), getFollowingPoems: async options => ({ posts: await fetch('following')(options), hasMore: true }),
    invalidatePostList: options => invalidations.push(options), invalidateFollowingPoems() {},
    getLatestLikeStatus: () => null,
    isUserLoggedIn: () => true,
    togglePostLike: () => control.vote.promise,
    likeIcon: { getLikeIcon: () => 'like' },
    generateRandomBackgroundColor: () => ({ index: 0, color: '#fff' }),
    attachPoemDisplayFields: post => ({ displayContent: post.content, displayHighlightLines: [], displaySeriesPoems: [] }),
    formatErrorForLog: String
  });
  const page = component.data();
  page.$refs = {};
  page.$nextTick = callback => callback();
  for (const [key, method] of Object.entries(component.methods)) page[key] = method.bind(page);
  for (const [key, getter] of Object.entries(component.computed)) Object.defineProperty(page, key, { get: () => getter.call(page) });
  page.convertCloudUrls = async () => { if (control.hydrate) await control.hydrate.promise; };
  return { page, component, control, requests, scrolls, invalidations, storage, toasts };
}

async function testModesAndFilters() {
  const app = runtime(), { page } = app;
  page.getIndexData(); await drain();
  assert.equal(page.postList[0]._id, 'original');
  page.showFollowingOnly = true;
  page.followingSelectedUserId = 'poet-user';
  page.getIndexData(); await drain();
  assert.equal(app.requests.at(-1).mode, 'following');
  assert.equal(app.requests.at(-1).options.filterByUserId, 'poet-user');
  page._poemScrollTop = 480;
  page.togglePoemMode(); await drain();
  assert.equal(page.isReadingMode, true);
  assert.equal(app.requests.at(-1).mode, 'reading', '读诗不使用原创关注筛选');
  assert.equal(page.postList[0]._id, 'reading');
  page.onPoetSelect('海子'); await drain();
  assert.equal(app.requests.at(-1).options.filterByPoet, '海子');
  page._poemScrollTop = 760;
  const requestCount = app.requests.length;
  page.togglePoemMode(); await drain();
  assert.equal(page.postList[0]._id, 'following');
  assert.equal(page.hasMore, true, '关注诗歌沿用服务端分页判断');
  assert.equal(page.followingSelectedUserId, 'poet-user');
  assert.equal(app.scrolls.at(-1), 480);
  page.togglePoemMode(); await drain();
  assert.equal(page.selectedPoetName, '海子');
  assert.equal(app.scrolls.at(-1), 760);
  assert.equal(app.requests.length, requestCount, '已加载模式恢复列表和分页，不重复请求');
  app.control.reading = deferred();
  page.getPostList(); await drain();
  assert.equal(page.isLoadingMore, true);
  page.togglePoemMode(); await drain();
  app.control.reading.resolve([{ _id: 'late-pagination' }]); await drain();
  app.control.reading = null;
  page.togglePoemMode(); await drain();
  assert.equal(page.postList[0]._id, 'reading', '加载更多期间切换仍保留已读列表');
  assert.equal(page.page, 1);
  assert.equal(page.isLoadingMore, false);
  let poetRefreshes = 0;
  page.$refs.poetAvatarBar = { refresh() { poetRefreshes++; } };
  app.component.onPullDownRefresh.call(page); await drain();
  assert.equal(app.invalidations[0].isOriginal, false);
  assert.equal(app.invalidations[0].excludeAnonymous, true);
  assert.equal(poetRefreshes, 1);
}

async function testLateResponses() {
  for (const delayAt of ['request', 'hydrate']) {
    const app = runtime(), { page, control } = app;
    const pending = deferred();
    if (delayAt === 'request') control.original = pending;
    else control.hydrate = pending;
    page.getIndexData(); await drain();
    control.hydrate = null;
    page.togglePoemMode(); await drain();
    assert.equal(page.postList[0]._id, 'reading');
    pending.resolve([{ _id: 'late-original' }]); await drain();
    assert.equal(page.postList[0]._id, 'reading', `${delayAt}: 原创迟到结果不能覆盖读诗`);
    assert.equal(page.page, 1);
    assert.equal(page.isLoading, false);
  }
  const app = runtime(), { page, control } = app;
  page.poemMode = 'reading';
  control.reading = deferred();
  page.onPoetSelect('海子'); await drain();
  const old = control.reading;
  control.reading = null;
  page.onPoetSelect('顾城'); await drain();
  old.resolve([{ _id: 'old-poet' }]); await drain();
  assert.equal(page.postList[0]._id, 'reading', '上一位诗人的结果不能覆盖新筛选');
  const staleUpdate = app.requests[0].options.onBackgroundUpdate;
  staleUpdate([{ _id: 'stale-swr' }]); await drain();
  assert.equal(page.postList[0]._id, 'reading', '旧筛选的后台更新保持隔离');
}

async function testRandomRefresh() {
  const app = runtime(), { page, control, requests, component } = app;
  page.setRandomPoemOrder(true); await drain();
  assert.equal(page.isRandomPoemOrder, true);
  assert.equal(page.postList[0]._id, 'random');
  const { options } = requests.at(-1);
  assert.equal(options.randomPoems, true);
  assert.deepEqual(Array.from(options.excludePostIds), []);
  assert.equal(app.scrolls.at(-1), 0);

  await page.getPostList();
  assert.deepEqual(Array.from(requests.at(-1).options.excludePostIds), ['random']);
  const pending = control.random = deferred();
  page.setRandomPoemOrder(true); await drain();
  assert.deepEqual(Array.from(requests.at(-1).options.excludePostIds), []);
  page.setRandomPoemOrder(false); await drain();
  pending.resolve([{ _id: 'stale-random' }]); await drain();
  assert.equal(page.postList[0]._id, 'original');

  control.random = null;
  page.setRandomPoemOrder(true); await drain();
  component.onPullDownRefresh.call(page); await drain();
  assert.equal(requests.at(-1).mode, 'random');
  assert.equal(requests.at(-1).options.page, 0);
  page.setPoemMode('reading'); await drain();
  assert.equal(page.isRandomPoemOrder, false);
  assert.equal(requests.at(-1).mode, 'reading');
  page.onPoetSelect('海子'); await drain();
  assert.equal(requests.at(-1).options.filterByPoet, '海子');
  page.setPoemMode('original'); await drain();
  assert.equal(page.isRandomPoemOrder, true);
  assert.equal(page.postList[0]._id, 'random');
  page.setFollowingFilterMode(true); await drain();
  assert.equal(requests.at(-1).mode, 'following');
  assert.equal(page.isRandomPoemOrder, false);
}

async function testOwnPoems() {
  const { page, component, control, requests, invalidations } = runtime();
  const mine = { _id: 'mine', _openid: 'me', isOriginal: true, isPoem: true, content: '一首诗' };
  const hidden = Array.from({ length: 10 }, (_, i) => ({ ...mine, _id: 'hidden' + i, isHidden: true }));
  control.cached = [{ _id: 'public' }];
  control.own = [hidden, [mine, ...hidden.slice(1)], [{ ...mine, _id: 'series', isPoem: false, isSeries: true }]];
  const ids = () => Array.from(page.postList, post => post._id);
  page.getIndexData();
  control.viewer = '';
  await page.setOwnPoemFilter();
  assert.deepEqual(ids(), ['public'], '未登录时保留全部诗歌');
  assert.equal(requests.length, 0);

  control.viewer = 'me';
  page.setRandomPoemOrder(true); await drain();
  await page.setOwnPoemFilter(); await drain();
  assert.equal(page.isRandomPoemOrder, false);
  assert.deepEqual(ids(), ['mine'], '绕过公共缓存和整页隐藏作品');
  assert.equal(page.page, 2);
  assert.equal(page.hasMore, true);
  await page.getPostList();
  assert.deepEqual(ids(), ['mine', 'series']);
  assert.equal(page.hasMore, false);
  assert.deepEqual(requests.filter(r => r.mode === 'own').map(({ options: o }) =>
    [o.page, o.originalOnly, o.pageSize]), [[0, true, 10], [1, true, 10], [2, true, 10]]);

  page.setPoemMode('reading'); await drain();
  assert.deepEqual(ids(), ['reading']);
  page.setPoemMode('original'); await drain();
  assert.deepEqual(ids(), ['mine', 'series']);
  control.own = [];
  component.onPullDownRefresh.call(page); await drain();
  assert.equal(requests.at(-1).options.forceRefresh, true);
  assert.deepEqual(ids(), []);
  assert.equal(invalidations.length, 0, '刷新自己的诗不清除公共列表');

  const pending = deferred();
  control.own = [pending.promise];
  component.onPullDownRefresh.call(page); await drain();
  assert.equal(requests.at(-1).options.forceRefresh, true, '空列表也能重新获取新作');
  page.setFollowingFilterMode(true); await drain();
  pending.resolve([mine]); await drain();
  assert.deepEqual(ids(), ['following'], '迟到的本人作品不能覆盖关注列表');
  page.exitFollowingMode(); await drain();
  await page.setOwnPoemFilter(); await drain();
  assert.deepEqual(ids(), ['mine']);
  page.setPoemMode('reading'); await drain();
  control.viewer = 'another';
  component.watch.poemViewerId.call(page);
  page.setPoemMode('original'); await drain();
  assert.deepEqual(ids(), ['public'], '换账号不能恢复原账号的个人列表');
}

async function testNavigation() {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../pages.json'), 'utf8'));
  assert.deepEqual(config.tabBar.list.map(item => item.text), ['广场', '诗歌', '活动', '我']);
  assert.equal(config.tabBar.list[2].pagePath, 'pages/activity/activity');
  const calls = [], saved = new Map();
  const uni = { switchTab: options => calls.push(options.url), setStorageSync: (key, value) => saved.set(key, value) };
  load('pages/mountain/mountain.vue', { uni }).onLoad();
  assert.equal(saved.get('poemFeed:openMode'), 'reading');
  assert.equal(calls.pop(), '/pages/poem-square/poem-square');
  load('pages-content/activity-list/activity-list.vue', { uni }).onLoad();
  assert.equal(calls.pop(), '/pages/activity/activity');
  let selected, seen = 0;
  const activity = load('pages/activity/activity.vue', {
    uni: { hideTabBar() {} }, updateTabBarStatus: (_, value) => { selected = value; },
    activityBadge: { markActivitySeen() { seen++; } }
  });
  activity.onShow.call({ fetchNotices() {} });
  assert.equal(selected, 2);
  assert.equal(seen, 1);
  for (const mode of ['original', 'reading']) {
    const publisher = load('pages-publish/add/add.vue', {
      getCurrentPages: () => [{ route: 'pages/poem-square/poem-square', $vm: { poemMode: mode } }, {}]
    });
    const composer = { imageList: ['cover', 'extra'], setData(value) { Object.assign(this, value); } };
    publisher.methods.setDefaultPublishMode.call(composer);
    assert.equal(composer.publishMode, 'poem');
    assert.equal(composer.isOriginal, mode === 'original', '发布入口沿用当前诗歌模式');
    assert.equal(composer.imageList.length, 1);
  }
}

async function testLikeDuringModeSwitch() {
  for (const success of [true, false]) {
    const { page, control } = runtime();
    page.getIndexData(); await drain();
    control.vote = deferred();
    page.onVote({ postId: 'original', index: 0 });
    assert.equal(page.postList[0].votes, 1);
    page.togglePoemMode(); await drain();
    control.vote.resolve({ success, votes: 1, isLiked: true, likeIcon: 'like' }); await drain();
    assert.equal(page.postList[0]._id, 'reading');
    page.togglePoemMode(); await drain();
    assert.equal(page.postList[0].votes, success ? 1 : 0, '切换期间点赞结果仍更新对应模式');
    assert.equal(page.postList[0].isVoted, success);
  }
}

async function testModeTabs() {
  const { page } = runtime();
  page.getIndexData(); await drain();
  page.setPoemMode('original'); await drain();
  assert.equal(page.isReadingMode, false, '选择当前模式不切换');
  page.setPoemMode('reading'); await drain();
  assert.equal(page.isReadingMode, true);
  page.setPoemMode('reading'); await drain();
  assert.equal(page.isReadingMode, true, '重复选择同一模式不切换');
  page.setPoemMode('original'); await drain();
  assert.equal(page.isReadingMode, false);
}

(async () => {
  for (const test of [testModesAndFilters, testLateResponses, testRandomRefresh, testOwnPoems, testNavigation, testLikeDuringModeSwitch, testModeTabs]) {
    await test(); console.log('PASS ' + test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
