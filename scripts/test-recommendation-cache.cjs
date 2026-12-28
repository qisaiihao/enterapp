const assert = require('node:assert/strict');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

const post = { _id: 'item', _openid: 'writer', title: '春', isPoem: true, isOriginal: true };
const disabled = { ...post, recommendationDisabled: true };

function runtime() {
  const storage = new Map(), handlers = new Map();
  const uni = {
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key), getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
    $on(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); },
    $off(name, fn) { handlers.get(name)?.delete(fn); },
    $emit(name, data) { handlers.get(name)?.forEach(fn => fn(data)); },
    hideTabBar() {}
  };
  const cacheManager = load('cache/core/manager.js', { uni });
  const base = { uni, cacheManager, setTimeout, clearTimeout, getOpenid: () => 'writer', getActiveAccountId: () => 'writer' };
  Object.assign(base, load('utils/events.js', base), load('utils/refresh-flags.js', base),
    load('api-cache/detail-preview.js', base, ['invalidateDetailPreview', 'isPublicPreview']));
  Object.assign(base, load('api-cache/post.js', base, ['invalidatePostDetail']), load('cache/post-lists.js', base));
  load('cache/events.js', base).setupCacheEventBridges();
  return { base, storage, change: recommendationDisabled =>
    base.emitPostRecommendationChanged({ postId: post._id, recommendationDisabled }) };
}

async function testInvalidation() {
  const { base, storage, change } = runtime();
  const ns = name => base.cacheManager.namespace(name, { persistent: true });
  const publicLists = ['posts:list', 'posts:discover', 'posts:collage', 'discussion:posts', 'poem:content-reco',
    'following:posts', 'poems:following', 'activities:posts:a', 'weekly:content', 'poetPosts:b'];
  const kept = ['me:posts', 'userPosts:writer', 'me:favorites', 'userFavorites:writer', 'search:history'];
  const previous = load('cache/core/manager.js', base);
  const detail = ns('posts:detail');
  for (const name of kept) ns(name).set('page', [post]);
  const { consumePoemSquareRefresh } = load('utils/splashPreload.js', {
    ...base, invalidatePostList() {}, invalidateFollowingPoems() {}
  }, ['consumePoemSquareRefresh']);
  for (const value of [true, false]) {
    for (const name of publicLists) ns(name).set('page', [post]);
    previous.namespace('poetPosts:cold', { persistent: true }).set('page', [post]);
    detail.set('item', { post });
    detail.set('other', { post: { _id: 'other' } });
    const late = deferred();
    const pending = ns('posts:list').getOrFetch('next', () => late.promise);
    change(value);
    late.resolve([post]);
    await pending;
    for (const name of publicLists) assert.equal(ns(name).keys().length, 0, name);
    assert.equal(storage.has('__cm__:poetPosts:cold:page'), false);
    assert.equal(base.cacheManager.getStats()['poetPosts:cold'], undefined);
    for (const name of kept) assert.equal(ns(name).get('page')[0]._id, 'item', name);
    assert.equal(ns('me:posts').get('page')[0].recommendationDisabled, value);
    assert.deepEqual({ ...ns('me:favorites').get('page')[0] }, { ...post, recommendationDisabled: value });
    assert.equal(detail.get('item'), undefined);
    assert.ok(detail.get('other'));
    const refresh = consumePoemSquareRefresh();
    assert.ok(refresh.original && refresh.reading);
    assert.ok(base.consumeRefreshFlag('shouldRefreshBlockedFeeds'), '首页和原创分别刷新');
  }
}

async function testPersonalSources() {
  const { base, change } = runtime();
  const first = [disabled], rows = [{ id: 'job', postId: post._id, state: 'published' }];
  const oldDetail = deferred();
  const { getOwnPoemPage } = load('api-cache/own-poems.js', {
    ...base, getMyPosts: async ({ page }) => page === 0 ? first : [{ ...post, _id: 'next' }]
  }, ['getOwnPoemPage']);
  const page = await getOwnPoemPage({ page: 0, pageSize: 1, isCurrent: () => true });
  assert.equal(page.posts[0]._id, 'next');
  assert.equal(first[0], disabled, '不修改主页原始分页');
  assert.ok(base.isPublicPreview(disabled), '主页和详情仍可预览');
  const home = load('pages/index/index.vue', {
    ...base, updateTabBarStatus() {}, invalidateHomePosts() {},
    poemOutboxRows: () => rows, dismissPoem: () => rows.splice(0),
    getPostDetail: () => oldDetail.promise
  });
  const vm = { ...home.data(), pageLoadStartTime: 1, feedVisible: true, canShowPublishedPoems: true,
    setData(patch) { Object.assign(this, patch); } };
  for (const [name, method] of Object.entries(home.methods)) vm[name] = method.bind(vm);
  vm.ensureGlobalEventBindings();
  vm.resumePublishedPoems();
  oldDetail.resolve({ post: disabled });
  await drain();
  assert.equal(rows.length, 0, '已设为不推荐的详情不能从已发布队列回到广场');
  assert.equal(vm.publishedPoems.length, 0);
  for (const key of ['postList', 'publishedPoems', 'followingPostList', 'discussionPostList']) vm[key] = [post];
  let refreshes = 0;
  vm.getIndexData = () => refreshes++;
  change(true);
  assert.equal(vm.publishedPoems.length, 0);
  home.onShow.call(vm);
  assert.equal(refreshes, 1);
  for (const key of ['postList', 'followingPostList', 'discussionPostList']) assert.equal(vm[key].length, 0);
  vm.releaseGlobalEventBindings();
}

async function testSearch() {
  const { base, change } = runtime();
  const profile = load('pages/profile/profile.vue', base);
  const rows = { myPosts: [{ ...post }], favoriteList: [{ ...post, favoriteId: 'saved' }], profileSearchKeyword: '春' };
  const searchProfile = () => profile.computed.profileSearchResults.call({ ...rows, visibleFavoriteList: rows.favoriteList });
  assert.equal(searchProfile().length, 2);
  profile.methods.syncRecommendation.call(rows, { postId: post._id, recommendationDisabled: true });
  assert.equal(searchProfile().length, 0);
  assert.equal(rows.myPosts[0]._id, post._id);
  assert.equal(rows.favoriteList[0].favoriteId, 'saved');
  profile.methods.syncRecommendation.call(rows, { postId: post._id, recommendationDisabled: false });
  assert.equal(searchProfile().length, 2);
  const { searchCache } = load('cache/stores/search.js', base);
  const late = deferred(), suggestions = deferred();
  let calls = 0;
  const component = load('pages-tools/search/search.vue', {
    ...base, searchCache, getThemeMode() {}, applyThemeMode() {}, normalizePostList: rows => rows,
    SearchHighlighter: load('utils/searchHighlighter.js'), hydrateTempUrls: async () => {},
    getSearchSuggestionsApi: () => calls ? { suggestions: [] } : suggestions.promise,
    searchPosts: async () => ++calls === 1 ? late.promise : { posts: calls === 3 ? [post] : [] }
  });
  const vm = { ...component.data(), searchHistory: ['春'] };
  for (const [name, method] of Object.entries(component.methods)) vm[name] = method.bind(vm);
  Object.assign(vm, { setupHeaderLayout() {}, loadSearchHistory() {}, recordSearchStats() {} });
  searchCache.set('春', 'all', 'relevance', 1, { posts: [post] });
  component.onLoad.call(vm);
  assert.equal(searchCache.get('春'), null, '重新进入搜索页不沿用上次的结果');
  searchCache.set('旧', 'all', 'relevance', 1, { posts: [post] });
  const request = vm.performSearch('春');
  change(true);
  assert.equal(searchCache.get('旧'), null);
  late.resolve({ posts: [post] });
  suggestions.resolve({ suggestions: ['春'] });
  await request;
  assert.equal(searchCache.get('春'), null);
  assert.equal(vm.searchSuggestions.length, 0);
  assert.equal(vm.searchResults.length, 0);
  component.onShow.call(vm);
  await drain();
  assert.equal(calls, 2);
  change(false);
  component.onShow.call(vm);
  await drain();
  assert.equal(vm.searchResults[0]._id, 'item');
  await vm.onSearchConfirm({ detail: { value: '春' } });
  assert.equal(vm.searchResults.length, 0, '其他设备修改后再次确认关键词可获取最新结果');
  assert.deepEqual(vm.searchHistory, ['春']);
  component.onUnload.call(vm);
}

(async () => {
  await testInvalidation();
  await testPersonalSources();
  await testSearch();
  console.log('PASS 不推荐及恢复时清理公开列表、搜索和在途请求，主页与收藏保持可见');
})().catch(error => { console.error(error); process.exitCode = 1; });
