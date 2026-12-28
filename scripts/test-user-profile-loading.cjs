const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { reactive } = require('vue');
const { load } = require('./test-splash-startup.cjs');

const source = fs.readFileSync(path.join(__dirname, '../pages-user/user-profile/user-profile.vue'), 'utf8')
  .match(/<script>([\s\S]*?)<\/script>/)[1];
const options = parse(source, { sourceType: 'module' }).program.body
  .find(node => node.type === 'ExportDefaultDeclaration').declaration;
const timelineUtils = vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '../utils/timeline.js'), 'utf8').replace(/export default[\s\S]*$/, '').replace(/export /g, '') +
    '\n;({ processPostsForTimeline, groupPostsByMonth })'
);
const quiet = { log() {}, warn() {}, error() {} };
const user = () => ({ nickName: '作者', avatarUrl: '/avatar.png' });
const post = id => ({ _id: id, title: id, content: '诗歌', createTime: 1, isPoem: true, isOriginal: true });
const tab = value => ({ currentTarget: { dataset: { tab: value } } });
const tick = () => new Promise(resolve => setImmediate(resolve));

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function runtime(overrides = {}) {
  const calls = { timelines: [], info: [], posts: [], portfolios: [], urls: [], invalidations: [], writes: [], stopped: 0 };
  const services = {
    viewerId: 'viewer',
    info: async () => user(), posts: async () => [post('first')],
    timeline: async () => ({ posts: [], nextCursor: null }), portfolios: async () => [], urls: async () => ({}),
    ...overrides
  };
  const invalidate = key => userId => calls.invalidations.push([key, userId]);
  const fileUrlCache = { getTempUrls(ids) { calls.urls.push(ids); return services.urls(ids); } };
  const { hydrateTempUrls } = load('cache/core/hydrate.js', { fileUrlCache }, ['hydrateTempUrls']);
  const cacheManager = load('cache/core/manager.js');
  const { captureFavoriteSession } = load('cache/favorites.js', {
    cacheManager, getOpenid: () => services.viewerId, getActiveAccountId: () => services.viewerId
  }, ['captureFavoriteSession']);
  const component = vm.runInNewContext(`(${source.slice(options.start, options.end)})`, {
    console: quiet, PAGE_SIZE: 5,
    skeleton: {}, TimelineView: {}, PortfolioBook: {}, PostItem: {}, postGalleryMixin: {}, favoriteRefresh: {}, followInteraction: {},
    getUserProfileFirstPage({ userId, pageSize, context }) {
      const query = { userId, page: 0, pageSize, context };
      calls.info.push({ userId, context });
      calls.posts.push(query);
      return Promise.all([services.info(), services.posts(query)]);
    },
    async getUserTimelinePage(query) {
      calls.timelines.push(query);
      const value = await services.timeline(query);
      return Array.isArray(value) ? { posts: value, nextCursor: null } : value;
    },
    getUserPosts(query) { calls.posts.push(query); return services.posts(query); },
    getUserPortfolios(userId, context) { calls.portfolios.push({ userId, context }); return services.portfolios(); },
    getUserFavorites: async () => [], captureFavoriteRead: () => () => true,
    fileUrlCache, hydrateTempUrls, captureFavoriteSession, warmTempUrlsFromPosts() {},
    normalizeAppBackgroundMode: value => value || '',
    extractGrowthStats: () => ({ seed: 0, leaf: 0, flower: 0, peach: 0 }),
    resolvePostAuthorAvatar: () => '/avatar.png', formatRelativeTime: () => '刚刚',
    ...timelineUtils,
    avatarCache: { updateUserAvatar() {} },
    invalidateUserInfo: invalidate('info'), invalidateUserPosts: invalidate('posts'),
    invalidateUserPortfolios: invalidate('portfolios'), invalidateUserFavorites: invalidate('favorites'),
    uni: { showToast() {}, setNavigationBarTitle() {}, stopPullDownRefresh() { calls.stopped++; } }
  });
  const page = {
    ...component.data(), ...component.methods, targetUserId: 'author',
    setData(value) { calls.writes.push(value); Object.assign(this, value); },
    prepareFollowStateWithCache() {}, prepareBlockState() {}, fetchFollowCounts() {},
    clearH5PageShellRecoveryTimers() {}
  };
  return { page, calls, component, services, cacheManager };
}

async function main() {
  {
    const first = deferred(), next = deferred();
    const cached = { ...post('first'), authorAvatar: 'cloud://old-avatar', imageUrls: ['https://ready', 'cloud://first'] };
    const { page: rawPage, calls } = runtime({
      posts: async ({ page }) => page === 0
        ? [cached, post('2'), post('3'), post('4'), post('5')]
        : [cached, { ...post('next'), imageUrls: ['cloud://next'] }],
      urls: ids => ids.includes('cloud://first') ? first.promise : next.promise
    });
    const page = reactive(rawPage);
    let finished = false;
    page.loadUserProfile().then(() => { finished = true; });
    await tick();
    assert.equal(finished, true, 'first-screen completion does not wait for links');
    assert.equal(page.isLoading, false, 'unresolved image links must not block the profile');
    assert.equal(page.userInfo.nickName, user().nickName);
    assert.equal(page.userPosts[0].content, cached.content);
    assert.equal(page.userPosts[0].imageUrls[0], 'https://ready');
    assert.equal(page.userPosts[0].authorAvatar, user().avatarUrl);
    assert.deepEqual(Array.from(calls.urls[0]), ['cloud://first'], 'do not resolve an obsolete post avatar');
    assert.equal(page.hasMore, true);
    page.userPosts[0] = { ...page.userPosts[0], votes: 7, commentCount: 2 };
    finished = false;
    page.loadUserPosts().then(() => { finished = true; });
    await tick();
    assert.equal(finished, true, 'pagination completion does not wait for links');
    assert.equal(page.userPosts.length, 6, 'append unique posts before the new links resolve');
    assert.equal(page.hasMore, false);
    assert.deepEqual(Array.from(calls.urls[1]), ['cloud://next'], 'only resolve newly appended posts');
    assert.equal(calls.urls.length, 2);
    next.resolve({ 'cloud://next': 'https://next' });
    await tick();
    assert.equal(page.userPosts[5].imageUrls[0], 'https://next');
    first.resolve({ 'cloud://first': 'https://first' });
    await tick();
    assert.equal(page.userPosts[0].imageUrls[1], 'https://first');
    assert.equal(page.userPosts[0].votes, 7);
    assert.equal(page.userPosts[0].commentCount, 2);
    assert.equal(page.userPosts[5].imageUrls[0], 'https://next');
    assert.equal(cached.imageUrls[1], 'cloud://first', 'do not mutate the cache with display URLs');
  }

  for (const view of ['initial', 'more']) {
    const pending = deferred();
    const { page, calls, services } = runtime({ posts: () => pending.promise });
    if (view === 'more') Object.assign(page, { page: 1, userPosts: [post('existing')] });
    const previous = view === 'initial' ? page.loadUserProfile() : page.loadUserPosts();
    services.viewerId = 'another-viewer';
    pending.resolve([{ ...post('stale'), imageUrls: ['cloud://stale'] }]);
    await previous;
    assert.equal(page.userPosts.length, view === 'initial' ? 0 : 1);
    assert.equal(calls.urls.length, 0, 'an old viewer response cannot start new image requests');
    assert.equal(page.isLoading, false);
  }

  for (const action of ['refresh', 'unload', 'author', 'viewer', 'session', 'replace-image']) {
    const urls = deferred();
    const { page, component, services, cacheManager, calls } = runtime({
      posts: async () => [{ ...post('same-id'), imageUrls: ['cloud://old'] }],
      urls: () => urls.promise
    });
    await page.loadUserProfile();
    if (action === 'refresh') {
      services.urls = async () => ({});
      await component.onPullDownRefresh.call(page);
      assert.equal(calls.stopped, 1);
    }
    if (action === 'unload') component.onUnload.call(page);
    if (action === 'author') page.targetUserId = 'another-author';
    if (action === 'viewer') services.viewerId = 'another-viewer';
    if (action === 'session') cacheManager.clearAll();
    if (action === 'replace-image') page.userPosts[0].imageUrls = ['https://replacement'];
    const before = page.userPosts[0].imageUrls[0];
    urls.resolve({ 'cloud://old': 'https://obsolete' });
    await tick();
    assert.equal(page.userPosts[0].imageUrls[0], before, 'ignore obsolete image after ' + action);
  }

  {
    const { page } = runtime({
      posts: async () => [{ ...post('offline'), imageUrls: ['cloud://offline'] }],
      urls: async () => { throw new Error('offline'); }
    });
    await page.loadUserProfile();
    await tick();
    assert.equal(page.userPosts[0]._id, 'offline', 'a link failure must not discard text');
    assert.equal(page.isLoading, false);
  }

  {
    const info = deferred(), posts = deferred(), portfolios = deferred(), urls = deferred(), timeline = deferred();
    const { page, calls } = runtime({
      info: () => info.promise, timeline: () => timeline.promise, posts: async () => posts.promise,
      portfolios: () => portfolios.promise, urls: () => urls.promise
    });
    const initial = page.loadUserProfile();
    assert.equal(page.isLoading, true);
    assert.equal(calls.portfolios.length, 0, 'opening posts must not request hidden portfolios');
    info.resolve(user()); posts.resolve([post('first')]);
    await initial;
    assert.equal(page.isLoading, false, 'profile and posts can finish while portfolio services remain deferred');
    assert.equal(page.userPosts[0]._id, 'first');
    assert.equal(calls.urls.length, 0, 'hidden portfolio covers must not consume first-screen URL work');

    const visiblePortfolio = page.switchTab(tab('portfolio'));
    assert.equal(calls.portfolios.length, 1);
    assert.equal(calls.portfolios[0].context, page, 'preserve the App request context');
    assert.equal(page.portfolioLoading, true);
    assert.equal(page.isLoading, false, 'a slow visible portfolio never restores the full-page skeleton');
    await page.switchTab(tab('posts'));
    await page.switchTab(tab('portfolio'));
    assert.equal(calls.portfolios.length, 1, 'switching back during a request must not submit it twice');
    portfolios.resolve([{ _id: 'book', cover: 'cloud://cover', postsCount: 3 }]);
    await tick();
    assert.equal(calls.urls.length, 1);
    assert.equal(page.portfolioLoading, true, 'cover hydration is tracked by the portfolio spinner');
    assert.equal(page.userPosts[0]._id, 'first');
    urls.resolve({ 'cloud://cover': 'https://images.example/cover' });
    timeline.resolve([post('timeline')]);
    await visiblePortfolio;
    assert.equal(page.portfolioList[0].coverImage, 'https://images.example/cover');
    assert.equal(page.portfolioList[0].postCount, 3);
    assert.equal(page.portfolioHasEverLoaded, true);
    await page.switchTab(tab('posts'));
    await page.switchTab(tab('portfolio'));
    assert.equal(calls.portfolios.length, 1, 'successfully loaded portfolios are reused on tab switches');
  }

  {
    const failed = deferred();
    const { page, calls, services } = runtime({ portfolios: () => failed.promise });
    await page.loadUserProfile();
    const pending = page.switchTab(tab('portfolio'));
    failed.reject(new Error('offline'));
    await pending;
    assert.equal(page.portfolioLoading, false);
    assert.equal(page.portfolioError, true);
    assert.equal(page.portfolioHasEverLoaded, false, 'a failed request cannot be cached as an empty success');
    services.portfolios = async () => [];
    await page.loadUserPortfolios();
    assert.equal(calls.portfolios.length, 2, 'the visible retry action issues a fresh request');
    assert.equal(page.portfolioError, false);
    assert.equal(page.portfolioHasEverLoaded, true, 'an empty successful portfolio is a completed load');
    await page.switchTab(tab('posts'));
    await page.switchTab(tab('portfolio'));
    assert.equal(calls.portfolios.length, 2, 'an empty successful portfolio is reused too');
  }

  {
    const oldPortfolio = deferred();
    const { page, calls, component } = runtime({ portfolios: () => oldPortfolio.promise });
    await page.loadUserProfile();
    const previous = page.switchTab(tab('portfolio'));
    await page.switchTab(tab('posts'));
    await component.onPullDownRefresh.call(page);
    assert.equal(calls.portfolios.length, 1, 'refreshing posts keeps hidden portfolios lazy');
    assert.equal(calls.stopped, 1);
    assert.equal(calls.invalidations.length, 4);
    const writes = calls.writes.length;
    oldPortfolio.resolve([{ _id: 'stale', coverImage: 'cloud://stale' }]);
    await previous;
    assert.equal(calls.writes.length, writes, 'a pre-refresh portfolio cannot write into the refreshed page');
    assert.equal(calls.urls.length, 0, 'cancelled portfolio data must not start cover requests');
    assert.equal(page.portfolioHasEverLoaded, false);
  }

  {
    const freshPortfolio = deferred(), timeline = deferred();
    const { page, calls, component } = runtime({
      portfolios: () => freshPortfolio.promise,
      timeline: () => timeline.promise, posts: async () => [post('refreshed')]
    });
    Object.assign(page, {
      currentTab: 'portfolio', portfolioHasEverLoaded: true, portfolioList: [{ _id: 'old' }],
      timelinePosts: [post('old-timeline')], timelineGroups: { old: [] }, collapsedMonths: { old: true }
    });
    const refresh = component.onPullDownRefresh.call(page);
    await tick();
    assert.equal(page.isLoading, false, 'the refreshed header and posts are rendered before portfolio work finishes');
    assert.equal(page.userPosts[0]._id, 'refreshed');
    assert.equal(calls.portfolios.length, 1, 'refresh reloads the current portfolio tab');
    assert.equal(page.timelinePosts.length, 0, 'refresh discards the stale timeline');
    assert.equal(Object.keys(page.collapsedMonths).length, 0);
    assert.equal(calls.stopped, 0, 'pull refresh stays pending until visible tab data settles');
    freshPortfolio.resolve([{ _id: 'fresh-book' }]); timeline.resolve([post('fresh-timeline')]);
    await refresh;
    assert.equal(page.portfolioList[0]._id, 'fresh-book');
    assert.equal(page.timelinePosts[0]._id, 'fresh-timeline');
    assert.equal(calls.stopped, 1);
  }

  {
    const firstInfo = deferred(), firstPosts = deferred(), nextInfo = deferred(), nextPosts = deferred();
    const { page, calls, component, services } = runtime({
      info: () => firstInfo.promise, posts: () => firstPosts.promise
    });
    const firstRefresh = component.onPullDownRefresh.call(page);
    services.info = () => nextInfo.promise;
    services.posts = () => nextPosts.promise;
    const nextRefresh = component.onPullDownRefresh.call(page);
    firstInfo.resolve(user()); firstPosts.resolve([post('stale-first-screen')]);
    await firstRefresh;
    assert.equal(calls.stopped, 0, 'a superseded first-screen request cannot stop the newer refresh');
    nextInfo.resolve(user()); nextPosts.resolve([post('latest-first-screen')]);
    await nextRefresh;
    assert.equal(page.userPosts[0]._id, 'latest-first-screen');
    assert.equal(calls.stopped, 1, 'only the current completed request stops pull refresh');
  }

  {
    const firstPortfolio = deferred(), firstTimeline = deferred(), nextPortfolio = deferred(), nextTimeline = deferred();
    const { page, calls, component, services } = runtime({
      portfolios: () => firstPortfolio.promise,
      timeline: () => firstTimeline.promise, posts: async () => [post('first')]
    });
    page.currentTab = 'portfolio';
    const firstRefresh = component.onPullDownRefresh.call(page);
    await tick();
    assert.equal(calls.portfolios.length, 1);
    services.portfolios = () => nextPortfolio.promise;
    services.timeline = () => nextTimeline.promise;
    services.posts = async () => [post('latest')];
    const nextRefresh = component.onPullDownRefresh.call(page);
    await tick();
    assert.equal(calls.portfolios.length, 2);
    firstPortfolio.resolve([{ _id: 'stale-book' }]); firstTimeline.resolve([post('stale-timeline')]);
    await firstRefresh;
    assert.equal(calls.stopped, 0, 'a superseded refresh waiting for child requests cannot stop the newer refresh');
    assert.equal(page.portfolioLoading, true);
    nextPortfolio.resolve([{ _id: 'latest-book' }]); nextTimeline.resolve([post('latest-timeline')]);
    await nextRefresh;
    assert.equal(page.portfolioList[0]._id, 'latest-book');
    assert.equal(page.timelinePosts[0]._id, 'latest-timeline');
    assert.equal(calls.stopped, 1, 'the latest refresh stops normally after its visible children complete');
  }

  {
    const info = deferred(), posts = deferred();
    const { page, calls, component } = runtime({ info: () => info.promise, posts: () => posts.promise });
    const initial = component.onPullDownRefresh.call(page);
    component.onUnload.call(page);
    const writes = calls.writes.length;
    info.resolve(user()); posts.resolve([post('late')]);
    await initial;
    assert.equal(calls.writes.length, writes, 'unloading rejects late first-screen results and finally-state writes');
    assert.equal(calls.portfolios.length, 0, 'an unloaded page cannot start hidden child requests');
    assert.equal(calls.stopped, 0, 'an unloaded first-screen request cannot stop another page\'s pull refresh');
  }

  {
    const portfolios = deferred(), timeline = deferred();
    const { page, calls, component } = runtime({
      portfolios: () => portfolios.promise,
      timeline: () => timeline.promise, posts: async () => [post('first')]
    });
    page.currentTab = 'portfolio';
    const refresh = component.onPullDownRefresh.call(page);
    await tick();
    assert.equal(calls.portfolios.length, 1, 'unload occurs while the refresh awaits visible child requests');
    component.onUnload.call(page);
    const writes = calls.writes.length;
    portfolios.resolve([{ _id: 'late-book' }]); timeline.resolve([post('late-timeline')]);
    await refresh;
    assert.equal(calls.writes.length, writes);
    assert.equal(calls.stopped, 0, 'unloading while waiting for children must not stop another page\'s pull refresh');
  }

  {
    const urls = deferred();
    const { page, calls, component } = runtime({
      portfolios: async () => [{ _id: 'late', coverImage: 'cloud://late' }], urls: () => urls.promise
    });
    await page.loadUserProfile();
    const pending = page.switchTab(tab('portfolio'));
    await tick();
    assert.equal(calls.urls.length, 1);
    component.onUnload.call(page);
    const writes = calls.writes.length;
    urls.resolve({ 'cloud://late': 'https://images.example/late' });
    await pending;
    assert.equal(calls.writes.length, writes, 'unloading during cover hydration rejects the data and spinner writes');
    assert.equal(page.portfolioList.length, 0);
  }

  {
    const boundary = new Date(2026, 11, 1, 12);
    const first = { ...post('a'), createTime: boundary };
    const cursor = { id: 'a', createTime: boundary };
    const { page, services, component, calls } = runtime({ timeline: async () => ({ posts: [first], nextCursor: cursor }) });
    await page.switchTab(tab('portfolio'));
    assert.equal(calls.posts.length, 0);
    assert.equal(calls.timelines.length, 1);
    assert.equal(calls.timelines[0].cursor, null);
    page.collapsedMonths = { '2026-12': true };
    services.timeline = async () => { throw Error('offline'); };
    const load = component.onReachBottom.call(page);
    component.onReachBottom.call(page);
    await load;
    assert.equal(calls.timelines.length, 2);
    assert.equal(page.timelineError, true);
    assert.equal(page.timelinePosts.length, 1);
    assert.equal(page.timelineCursor, cursor);
    services.timeline = async () => ({ posts: [
      first, { ...post('b'), createTime: +boundary - 1000 }, { ...post('c'), createTime: new Date(2026, 10, 28) }
    ], nextCursor: null });
    await page.loadTimelineData();
    assert.deepEqual(Array.from(page.timelinePosts, p => p._id), ['a', 'b', 'c']);
    assert.deepEqual(Object.keys(page.timelineGroups), ['2026-12', '2026-11']);
    assert.equal(page.timelineGroups['2026-12'][1].showDate, false);
    assert.equal(page.collapsedMonths['2026-12'], true);
    component.onReachBottom.call(page);
    assert.equal(calls.timelines.length, 3);
  }
  console.log('[test-user-profile-loading] PASS: text before media, out-of-order pagination, session guards, lazy covers, tab deduplication, empty reuse, retry, refresh and unload');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
