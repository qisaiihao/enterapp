const assert = require('node:assert/strict');
const { reactive, shallowReactive, watch } = require('vue');
const { load, fakeTime, deferred, drain } = require('./test-splash-startup.cjs');

function runtime() {
  const time = fakeTime(), requests = [], suggestions = [], stats = [], history = [], toasts = [];
  const cacheManager = load('cache/core/manager.js', time.globals);
  const { searchCache } = load('cache/stores/search.js', { cacheManager });
  const page = load('pages-tools/search/search.vue', {
    ...time.globals, Date, searchCache,
    uni: { showToast: item => toasts.push(item.title) },
    SearchHighlighter: load('utils/searchHighlighter.js'),
    normalizePostList: posts => posts,
    ...load('cache/core/hydrate.js', {}, ['hydrateTempUrls']),
    searchHistoryCache: {
      addSearchHistory(word) { history.unshift(word); },
      getDisplayHistory: () => history.slice()
    },
    recordSearchStatsApi: async word => stats.push(word),
    getSearchSuggestionsApi(word) {
      const task = deferred();
      suggestions.push({ word, ...task });
      return task.promise;
    },
    searchPosts(word, params) {
      const task = deferred();
      requests.push({ word, ...params, ...task });
      return task.promise;
    }
  });
  const vm = Object.assign(page.data(), page.methods, {
    setData(patch, callback) { Object.assign(this, patch); callback?.(); }
  });
  const input = value => vm.onSearchInput({ detail: { value } });
  const confirm = (value = vm.searchKeyword) => vm.onSearchConfirm({ detail: { value } });
  const filter = filter => vm.setFilter({ currentTarget: { dataset: { filter } } });
  const bottom = () => page.onReachBottom.call(vm);
  return { vm, input, confirm, filter, bottom, unload: () => page.onUnload.call(vm),
    time, requests, suggestions, stats, history, toasts, searchCache };
}

const result = (title, count = 1) => ({ posts: Array.from({ length: count }, (_, i) => ({
  _id: title + i, title, createTime: i + 1, relevanceScore: count - i
})) });

async function testConfirmationAndFilter() {
  const app = runtime();
  app.input('春');
  await app.time.tick(400);
  app.input('春天');
  await app.time.tick(800);
  app.confirm();
  app.confirm(' 春天 ');
  assert.equal(app.requests.length, 1, '自动搜索开始后，确认键复用在途请求');
  assert.deepEqual(app.stats, ['春天']);
  assert.deepEqual(app.history, ['春天']);
  assert.deepEqual(app.suggestions.map(item => item.word), ['春天']);
  app.suggestions[0].resolve({ suggestions: ['春天来了'] });
  app.requests[0].resolve(result('春天'));
  await drain();
  assert.match(app.vm.searchResults[0].highlightedTitle, /<mark/);
  assert.equal(app.vm.searchSuggestions[0], '春天来了');
  app.input('雪');
  app.filter('poetry');
  await app.time.tick(1000);
  assert.equal(app.requests.length, 2, '点筛选后不再触发输入定时器');
  assert.equal(app.requests[1].filter, 'poetry');
  app.filter('recent');
  app.requests[1].resolve(result('旧筛选'));
  await drain();
  assert.equal(app.vm.isSearching, true, '旧请求不能关闭新请求的加载状态');
  assert.equal(app.searchCache.get('雪', 'recent'), null);
  app.requests[2].resolve(result('新筛选'));
  await drain();
  assert.equal(app.vm.searchResults[0].title, '新筛选');
  assert.deepEqual(app.stats, ['春天', '雪'], '切换筛选不重复统计同一次搜索');
}

async function testSupersededSearch() {
  const app = runtime();
  app.input('雨');
  await app.time.tick(800);
  app.input('雾');
  app.confirm();
  app.requests[1].resolve(result('雾'));
  await drain();
  app.requests[0].resolve(result('雨'));
  app.suggestions[0].resolve({ suggestions: ['雨点'] });
  await drain();
  assert.equal(app.vm.searchResults[0].title, '雾');
  assert.equal(app.vm.searchSuggestions.length, 0);
  app.input('山');
  app.confirm();
  app.vm.clearSearch();
  app.requests[2].reject(new Error('旧请求失败'));
  await drain();
  assert.equal(app.vm.searchResults.length, 0);
  assert.deepEqual(app.toasts, []);
  app.input('风');
  app.confirm();
  app.unload();
  app.requests[3].resolve(result('风'));
  await app.time.tick(1000);
  assert.equal(app.vm.searchResults.length, 0);
  assert.equal(app.searchCache.get('风'), null);
  assert.equal(app.requests.length, 4);
}

async function testPageRetryAndCache() {
  const app = runtime();
  app.confirm('山');
  app.requests[0].resolve(result('山', 20));
  await drain();
  app.bottom();
  app.vm.loadMore();
  assert.equal(app.requests.length, 2, '触底和点击同时发生只加载一页');
  app.requests[1].reject(new Error('断网'));
  await drain();
  assert.equal(app.vm.currentPage, 1);
  assert.equal(app.vm.searchResults.length, 20);
  app.bottom();
  assert.equal(app.requests.length, 2, '失败后等用户手动重试');
  app.vm.loadMore();
  assert.equal(app.requests[2].page, 2);
  app.vm.setSort({ currentTarget: { dataset: { sort: 'time' } } });
  app.requests[2].resolve(result('山下', 3));
  await drain();
  assert.equal(app.vm.searchResults.length, 23);
  assert.equal(app.vm.searchResults[0].createTime, 20);
  assert.equal(app.vm.searchResults.at(-1).createTime, 1);
  assert.equal(app.searchCache.get('山', 'all', 'relevance', 2).posts.length, 3, '只存单页新增数据');
  assert.equal(app.searchCache.get('山', 'all', 'time', 2), null, '按发起请求时的条件入缓存');
  app.vm.setSort({ currentTarget: { dataset: { sort: 'relevance' } } });
  app.vm.clearSearch();
  app.confirm('山');
  app.vm.loadMore();
  await drain();
  assert.equal(app.requests.length, 3, '再次查看第二页复用本次首屏对应的缓存');
  assert.equal(app.vm.searchResults.length, 23);
  assert.equal(app.vm.hasMore, false);
}

async function testFreshFirstPage() {
  const app = runtime();
  app.confirm('月');
  app.requests[0].reject(new Error('断网'));
  await drain();
  assert.equal(app.vm.searchFailed, true);
  app.vm.performSearch();
  app.requests[1].resolve(result('月', 20));
  await app.time.tick(1000);
  assert.equal(app.vm.searchFailed, false);
  app.bottom();
  app.requests[2].resolve(result('旧月'));
  await app.time.tick(299001);
  app.vm.clearSearch();
  app.confirm('月');
  app.requests[3].resolve(result('新月', 20));
  await drain();
  app.bottom();
  assert.equal(app.requests.length, 5, '首屏已过期，第二页虽仍在有效期内也不能拼到新首屏');
  app.input('海');
  app.requests[4].resolve(result('晚到的第二页'));
  await drain();
  assert.equal(app.vm.searchResults.length, 0);
  assert.equal(app.vm.isSearching, true);
}

// 走真实搜索 API、云调用、图片批处理和 Vue 响应式更新，只模拟网络和时间。
function imageRuntime() {
  const time = fakeTime(), requests = [], batches = [];
  const globals = {
    ...time.globals, auth: { getOpenId: async () => 'reader' },
    getCloudFunctionMethod: () => 'tcb', isLoginAuditRequest: () => false, formatErrorForLog: String,
    uni: { $tcb: { async callFunction({ name, data }) {
      if (name !== 'searchPosts') return { result: { success: true } };
      requests.push(data);
      const { keyword, page } = data;
      const posts = result(keyword, keyword === '山' && page === 1 ? 20 : 1).posts.map((post, i) => {
        const src = `cloud://${keyword}/${page}-${i}`;
        return { ...post, _id: `${page}-${i}`, content: keyword, authorAvatar: src + '-avatar',
          imageUrls: [src], originalImageUrls: [src + '-original'] };
      });
      return { result: { success: true, posts } };
    } } }
  };
  globals.cacheManager = load('cache/core/manager.js', globals);
  globals.fileUrlCache = load('cache/core/file-url.js', globals);
  globals.fileUrlCache.setResolver(ids => {
    batches.push(ids.length);
    const urls = Object.fromEntries(ids.map(id => [id, { url: id.replace('cloud://', 'https://') }]));
    return new Promise(resolve => globals.setTimeout(() => resolve(urls), 3000));
  });
  Object.assign(globals, load('cache/core/hydrate.js', globals, ['hydrateTempUrls']));
  Object.assign(globals, load('utils/cloudPostImages.js', globals, ['prepareCloudPostImages', 'resolveCloudPostImages']));
  Object.assign(globals, load('utils/cloudCall.js', globals), load('cache/stores/search.js', globals));
  Object.assign(globals, load('api-cache/_shared/cloud-wrapper.js', globals));
  const api = load('api-cache/search.js', globals);
  const { mediaSource } = load('utils/mediaFallback.js', { ...globals, shallowReactive,
    ...load('functions/imageFallback/paths.mjs', {}, ['isPublicImageKey']) }, ['mediaSource']);
  const page = load('pages-tools/search/search.vue', {
    ...globals, ...api, Date, SearchHighlighter: load('utils/searchHighlighter.js'),
    ...load('utils/postNormalizer.js', { ...load('utils/defaultAvatar.js'), formatRelativeTime: String }),
    recordSearchStatsApi: api.recordSearchStats, getSearchSuggestionsApi: api.getSearchSuggestions,
    searchHistoryCache: { addSearchHistory() {}, getDisplayHistory: () => [] }
  });
  const vm = reactive({ ...page.data(), ...page.methods, mediaSrc: mediaSource, lazyMediaSrc: mediaSource,
    setData(patch) { Object.assign(this, patch); } });
  return { time, api, requests, batches, vm, unload: () => page.onUnload.call(vm), fileUrlCache: globals.fileUrlCache };
}

async function testSlowImagePages() {
  const baseline = imageRuntime();
  const start = baseline.time.now();
  let elapsed;
  baseline.api.searchPosts('山').then(() => { elapsed = baseline.time.now() - start; });
  await baseline.time.tick(6200);
  assert.equal(elapsed, 6200, '默认同步转换需等待 200ms 合批及两批各 3 秒的链接');

  const { vm, time, requests, batches } = imageRuntime();
  vm.performSearch('山');
  await time.tick(0);
  assert.equal(requests[0].rawImages, true);
  assert.equal(vm.isSearching, false);
  assert.equal(vm.searchResults.length, 20, '搜索页在正文返回后立即结束加载');
  const first = vm.searchResults[0];
  assert.match(first.highlightedContent, /<mark/);
  assert.equal(vm.searchMediaSrc(first.authorAvatar, 'avatar'), '/static/images/avatar.png');
  assert.equal(vm.searchMediaSrc(first.imageUrls[0]), '/static/images/post-placeholder.svg');
  const updates = [];
  const stop = watch(() => first.imageUrls[0], url => updates.push(url));
  vm.setSort({ currentTarget: { dataset: { sort: 'time' } } });
  vm.loadMore();
  await time.tick(0);
  assert.equal(vm.searchResults.length, 21);
  assert.equal(vm.isLoadingMore, false);
  assert.equal(vm.searchResults[19], first);
  await time.tick(3200);
  assert.deepEqual(updates, ['https://山/1-0'], '首批图片先显示，无需等待其余链接');
  assert.equal(vm.searchMediaSrc(first.authorAvatar, 'avatar'), 'https://山/1-0-avatar');
  assert.equal(first.originalImageUrls[0], 'https://山/1-0-original');
  await time.tick(3000);
  assert.equal(vm.searchResults[0].imageUrls[0], 'https://山/1-19');
  assert.equal(vm.searchResults[20].imageUrls[0], 'https://山/2-0');
  assert.deepEqual(batches, [50, 13], '两页同时补图仍按 50 条合批');
  stop();
}

async function testImageQueryIsolation() {
  const { vm, time, requests, batches, unload } = imageRuntime();
  vm.performSearch('雨');
  await time.tick(0);
  const old = vm.searchResults[0];
  vm.performSearch('雪');
  await time.tick(3200);
  assert.equal(old.imageUrls[0], 'cloud://雨/1-0', '过期回调不能修改旧结果');
  assert.equal(vm.searchResults[0].imageUrls[0], 'https://雪/1-0', '同一帖子 ID 也不能串图');
  vm.performSearch('雨');
  await time.tick(0);
  assert.equal(vm.searchResults[0].imageUrls[0], 'https://雨/1-0', '重新命中旧搜索后仍补图');
  assert.equal(requests.length, 2);
  assert.deepEqual(batches, [6], '复用已解析的文件链接');
  vm.performSearch('风');
  await time.tick(0);
  unload();
  await time.tick(3200);
  assert.equal(vm.searchResults[0].imageUrls[0], 'cloud://风/1-0');
}

async function testImageTimeoutAndRetry() {
  const { vm, time, requests, fileUrlCache } = imageRuntime();
  fileUrlCache.setResolver(() => new Promise(() => {}));
  vm.performSearch('云');
  await time.tick(8200);
  assert.equal(vm.searchFailed, false);
  assert.equal(vm.searchResults[0].content, '云');
  assert.equal(vm.searchMediaSrc(vm.searchResults[0].imageUrls[0]), '/static/images/post-placeholder.svg');
  fileUrlCache.setResolver(async () => ({ 'cloud://云/1-0': { url: 'https://example.com/photo.jpg' } }));
  vm.performSearch('云');
  await time.tick(200);
  assert.equal(requests.length, 1, '重看相同关键词只重试缺失链接');
  assert.equal(vm.searchResults[0].imageUrls[0], 'https://example.com/photo.jpg');
}

(async () => {
  for (const test of [testConfirmationAndFilter, testSupersededSearch, testPageRetryAndCache, testFreshFirstPage,
    testSlowImagePages, testImageQueryIsolation, testImageTimeoutAndRetry]) {
    await test();
    console.log('PASS ' + test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
