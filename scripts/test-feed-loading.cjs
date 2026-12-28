const assert = require('node:assert/strict');
const { reactive } = require('vue');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

function fixture() {
  const clock = fakeTime(), storage = new Map(), reads = [];
  const uni = {
    getStorageSync(key) { reads.push(key); return storage.get(key); },
    setStorageSync(key, value) { storage.set(key, value); },
    removeStorageSync(key) { storage.delete(key); }
  };
  const base = { ...clock.globals, uni, getOpenid: () => 'viewer' };
  const cacheManager = load('cache/core/manager.js', base);
  const { buildCacheKey } = load('cache/core/key-builder.js', {}, ['buildCacheKey']);
  const fileUrlCache = load('cache/core/file-url.js', { ...base, cacheManager });
  const { hydrateTempUrls } = load('cache/core/hydrate.js', { fileUrlCache }, ['hydrateTempUrls']);
  const likeIcon = { getLikeIcon: () => 'like' };
  const { normalizePostList } = load('utils/postNormalizer.js', load('utils/defaultAvatar.js'));
  const { processPostListSync } = load('utils/postProcessor.js', {
    likeIcon, normalizePostList, getLatestLikeStatus: () => null
  }, ['processPostListSync']);
  return { clock, storage, reads, base: { ...base, cacheManager, buildCacheKey, fileUrlCache,
    processPostListSync, hydrateTempUrls, likeIcon } };
}

function home(base) {
  const page = load('pages/index/index.vue', base);
  return reactive({ ...page.data(), ...page.methods, setData(patch) { Object.assign(this, patch); } });
}

async function testSelectiveStorage() {
  const { base, reads } = fixture();
  const ns = base.cacheManager.namespace('posts:list', { persistent: true });
  for (let i = 1; i <= 240; i++) ns.set('old-' + i, [{ _id: i }], { ttlMs: 90000 });
  const key = base.buildCacheKey({ page: 0, pageSize: 10, homeRanking: true, homeMix: true });
  ns.set(key, [{ _id: 'fresh' }], { ttlMs: 90000 });
  const cacheManager = load('cache/core/manager.js', base);
  const api = load('api-cache/home-posts.js', { ...base, cacheManager }, ['getHomePosts', 'peekHomePosts']);
  const page = home({ ...base, ...api, cacheManager });
  reads.length = 0;
  page.getIndexData();
  assert.equal(page.postList[0]._id, 'fresh');
  assert.equal(page.isLoading, false);
  await drain();
  assert.deepEqual(reads.filter(k => k.startsWith('__cm__:posts:list:')), ['__cm__:posts:list:' + key],
    '240 页历史缓存不参与首屏读取');
  const list = cacheManager.namespace('posts:list');
  list.set(key, [{ _id: 'legacy' }]);
  assert.equal(api.peekHomePosts(), undefined, '按需淘汰旧版永久缓存');
  list.set(key, [{ _id: 'legacy' }]);
  assert.equal(await list.getOrFetch(key, async () => 'new', { ttlMs: 90000, requireTtl: true }), 'new');
  list.set('settings', true);
  assert.equal(list.get('settings'), true, '显式允许常驻的其他数据仍可读取');
}

async function testLateMedia() {
  const { base, clock } = fixture();
  const links = deferred();
  const post = { _id: 'p', content: '正文', imageUrls: ['cloud://photo'], authorAvatar: 'cloud://avatar' };
  base.fileUrlCache.setResolver(() => links.promise);
  const page = home({ ...base, peekHomePosts: () => undefined, getHomePosts: async () => [post] });
  page.getIndexData();
  await clock.tick(200);
  assert.equal(page.isLoading, false);
  assert.equal(page.postList[0].content, '正文');
  page.postList = [{ ...page.postList[0], votes: 2, commentCount: 5, authorAvatar: 'https://new-avatar' }];
  links.resolve({ 'cloud://photo': { url: 'https://photo' }, 'cloud://avatar': { url: 'https://old' } });
  await drain();
  assert.equal(page.postList[0].imageUrls[0], 'https://photo');
  assert.equal(page.postList[0].votes, 2);
  assert.equal(page.postList[0].commentCount, 5);
  assert.equal(page.postList[0].authorAvatar, 'https://new-avatar');
  assert.equal(post.imageUrls[0], 'cloud://photo', '显示链接不污染持久化对象');
  base.fileUrlCache.invalidate();
  const previous = deferred();
  base.fileUrlCache.setResolver(() => previous.promise);
  page.getIndexData();
  await clock.tick(200);
  page.postList = [{ ...post, content: '新筛选', imageUrls: ['cloud://photo'] }];
  previous.resolve({ 'cloud://photo': { url: 'https://obsolete' } });
  await drain();
  assert.equal(page.postList[0].imageUrls[0], 'cloud://photo', '旧请求不能改写新批次同一帖');
}

async function testLinkTimeout() {
  const { base: { fileUrlCache }, clock } = fixture();
  const late = deferred();
  fileUrlCache.setResolver(() => late.promise);
  const pending = fileUrlCache.getTempUrls(['cloud://a']);
  await clock.tick(8200);
  assert.equal((await pending)['cloud://a'], undefined);
  fileUrlCache.setResolver(async () => ({ 'cloud://a': { url: 'https://new' } }));
  const retry = fileUrlCache.getTempUrl('cloud://a');
  await clock.tick(200);
  assert.equal(await retry, 'https://new');
  late.resolve({ 'cloud://a': { url: 'https://obsolete' } });
  await drain();
  assert.equal(await fileUrlCache.getTempUrl('cloud://a'), 'https://new');
}

async function testBlockInvalidation() {
  const { base } = fixture();
  const keys = ['posts:list', 'posts:discover', 'following:posts', 'poems:following', 'following:users'];
  const flags = new Set();
  const { toggleBlockRelation } = load('api-cache/relation.js', {
    ...base, createActionCaller: () => async () => ({ isBlocked: true }),
    setRefreshFlag: name => flags.add(name)
  }, ['toggleBlockRelation']);
  for (const key of keys) base.cacheManager.namespace(key).set('old', [1]);
  await toggleBlockRelation({ targetOpenid: 'poet' });
  for (const key of keys) assert.equal(base.cacheManager.namespace(key).get('old'), undefined);
  assert.ok(flags.has('shouldRefreshBlockedFeeds') && flags.has('shouldRefreshBlockedPoems'));
}

async function testFollowingPagination() {
  for (const [file, name] of [['following', 'getFollowingPosts'], ['poems', 'getFollowingPoems']]) {
    const { base } = fixture();
    const calls = [];
    let viewer = 'a';
    const delayed = deferred();
    const api = load('api-cache/' + file + '.js', {
      ...base, getOpenid: () => viewer,
      cloudCall: async (_, data) => {
        calls.push(data);
        assert.equal(data.includeTotal, false);
        assert.equal(data.isPoem, file === 'poems' ? true : undefined);
        if (data.filterByUserId === 'pending') return delayed.promise;
        return { result: { success: true, hasMore: false,
          posts: Array.from({ length: 10 }, (_, i) => ({ _id: viewer + i })) } };
      }
    }, [name]);
    const a = await api[name]();
    assert.equal(a.posts.length, 10);
    assert.equal(a.hasMore, false, '完整末页不再额外请求空页');
    assert.equal((await api[name]()).posts[0]._id, 'a0');
    const waiting = api[name]({ filterByUserId: 'pending' });
    await drain();
    viewer = 'b';
    assert.equal((await api[name]()).posts[0]._id, 'b0');
    delayed.resolve({ result: { success: true, posts: [{ _id: 'a' }], hasMore: false } });
    assert.equal((await waiting).posts.length, 0);
    assert.equal(calls.length, 3);
  }
}

async function testFollowingPreload() {
  const { base, clock } = fixture();
  const gate = deferred(), sources = [];
  let viewer = 'reader', calls = 0;
  const { getFollowingPosts } = load('api-cache/following.js', {
    ...base, getOpenid: () => viewer,
    async cloudCall() {
      if (++calls === 2) await gate.promise;
      return { result: { success: true, posts: [{ _id: 'item' + calls }], hasMore: false } };
    }
  }, ['getFollowingPosts']);
  const preload = () => getFollowingPosts({ preload: true, onSource: source => sources.push(source) });
  await preload();
  assert.equal(calls, 0, '未访问过关注页不发请求');
  await getFollowingPosts();
  await preload();
  assert.equal(calls, 1, '有效缓存不再取数');
  await clock.tick(91000);
  viewer = 'other';
  await preload();
  assert.equal(calls, 1, '不跨账号预取');
  viewer = 'reader';
  const pending = preload();
  await drain();
  const visible = getFollowingPosts({ onSource: source => sources.push(source) });
  gate.resolve();
  await pending;
  assert.equal((await visible).posts[0]._id, 'item2');
  assert.deepEqual(sources, ['cache', 'network', 'pending']);
  assert.equal(calls, 2, '前台复用在途预取');
  const instance = home({ ...base, getFollowingPosts });
  Object.assign(instance, { pageLoadStartTime: clock.now(), postList: [{ _id: 'p' }], feedVisible: true,
    $nextTick: fn => fn(), swiperCurrent: 0 });
  await clock.tick(91000);
  instance.markHomeReadable('request');
  await clock.tick(599);
  assert.equal(calls, 2);
  await clock.tick(1);
  assert.equal(calls, 3);
  await clock.tick(7 * 86400000);
  await preload();
  assert.equal(calls, 3, '预取不延长最近使用记录');
}

async function testFollowingOwnPoems() {
  const { base } = fixture();
  const { isPublicPreview } = load('api-cache/detail-preview.js', base, ['isPublicPreview']);
  const bar = load('components/following-avatar-bar/following-avatar-bar.vue');
  const requests = [], filters = [], toasts = [], pending = deferred();
  const poem = { _id: 'poem', _openid: 'viewer', publishMode: 'poem', isOriginal: true };
  const pages = [
    Array.from({ length: 10 }, (_, i) => ({ ...poem, _id: 'hidden' + i, isHidden: true })),
    [poem, { ...poem, _id: 'normal', publishMode: 'normal' }, { ...poem, _id: 'copy', isOriginal: false },
      { ...poem, _id: 'anonymous', isAnonymous: true }, { ...poem, _id: 'private', visibility: 'self' },
      { ...poem, _id: 'other', _openid: 'author' }, { ...poem, _id: 'deleted', isDeleted: true },
      { ...poem, _id: 'pending', auditStatus: 'pending' }, { ...poem, _id: 'club', visibility: 'society' },
      { ...poem, _id: 'legacy-anonymous', _openid: '123456' }],
    [{ _id: 'legacy', _openid: 'viewer', isPoem: true, isOriginal: true }]
  ];
  let viewer = 'viewer', ownPages = pages;
  const page = load('pages/index/index.vue', {
    ...base, isPublicPreview, getActiveAccountId: () => viewer,
    getCurrentUser: () => ({ _openid: 'viewer', avatarUrl: '/self.jpg' }),
    uni: { ...base.uni, showToast: data => toasts.push(data) },
    invalidateFollowingPosts() {}, poemOutboxRows: () => [],
    async getMyPosts({ page, pageSize, originalOnly, forceRefresh }) {
      requests.push([page, pageSize, originalOnly, forceRefresh]);
      return ownPages[page] || [];
    },
    async getFollowingPosts({ filterByUserId }) {
      filters.push(filterByUserId);
      return { posts: [{ _id: filterByUserId || 'all' }], hasMore: false };
    }
  });
  const vm = reactive({ ...page.data(), ...page.methods, swiperCurrent: 1, currentPage: 'following', feedVisible: true,
    $refs: {}, $nextTick: fn => fn(), setData(patch, done) { Object.assign(this, patch); done?.(); } });
  for (const name of ['followingViewerId', 'followingSelf', 'showingOwnPoems']) {
    Object.defineProperty(vm, name, { get: page.computed[name] });
  }
  const ids = () => Array.from(vm.followingPostList, post => post._id);
  assert.equal(vm.followingSelf.avatarUrl, '/self.jpg');
  const users = [{ _openid: 'author' }, { _openid: 'viewer' }];
  assert.deepEqual(bar.computed.visibleUsers.call({ users, selfUser: vm.followingSelf }), [users[0]]);
  assert.equal(bar.computed.visibleUsers.call({ users, selfUser: null }), users);

  vm.onFollowingUserSelect(vm.followingSelf._openid);
  await drain();
  assert.deepEqual(filters, [], '查看自己不依赖关注关系');
  assert.deepEqual(requests, [[0, 10, true, false], [1, 10, true, false]]);
  assert.deepEqual(ids(), ['poem'], '跳过整页隐藏作品，只显示公开原创诗歌');
  vm.loadFollowingPosts();
  await drain();
  assert.equal(requests[2][0], 2);
  assert.deepEqual(ids(), ['poem', 'legacy']);
  assert.equal(vm.followingHasMore, false);
  vm.onPublishedVisibility({ postId: 'poem', isHidden: true });
  assert.deepEqual(ids(), ['legacy']);

  ownPages = [];
  vm.onFollowingRefresh();
  await drain();
  assert.deepEqual(requests[3], [0, 10, true, true]);
  assert.equal(vm.showingOwnPoems, true);
  assert.deepEqual(ids(), []);
  assert.deepEqual(toasts, [], '自己没有诗歌时不提示关注的人未发帖');
  vm.onFollowingAvatarBarBack();
  await drain();
  assert.deepEqual(ids(), ['all']);

  ownPages = [pending.promise];
  vm.onFollowingUserSelect('viewer');
  vm.onFollowingUserSelect('author');
  pending.resolve([poem]);
  await drain();
  assert.deepEqual(filters, [undefined, 'author']);
  assert.deepEqual(ids(), ['author'], '迟到的自己作品不能覆盖其他作者的列表');
  viewer = '';
  page.watch.followingViewerId.call(vm);
  await drain();
  assert.equal(vm.followingSelf, null);
  assert.equal(vm.followingSelectedUserId, null);
}

async function testTimeoutAndRetry() {
  for (const [file, name] of [['home-posts', 'getHomePosts'], ['following', 'getFollowingPosts'],
    ['discussion', 'getDiscussionPosts'], ['poems', 'getFollowingPoems']]) {
    const { base, clock } = fixture();
    const late = deferred();
    let calls = 0;
    const cloudCall = async (_, data, options) => {
      calls++;
      assert.equal(options.deferPostImages, true);
      assert.equal(data.deferPostImages, undefined);
      if (calls === 1) return late.promise;
      return { result: { success: true, posts: [{ _id: 'new' }] } };
    };
    const api = load('api-cache/' + file + '.js', { ...base, cloudCall,
      callCloudAndUnwrap: async (...args) => (await cloudCall(...args)).result
    }, [name]);
    async function readPosts() {
      const result = await api[name]();
      return file === 'following' || file === 'poems' ? result.posts : result;
    }
    const first = api[name]().catch(error => error.code);
    const second = api[name]().catch(error => error.code);
    await clock.tick(8000);
    assert.equal(await first, 'TIMEOUT');
    assert.equal(await second, 'TIMEOUT');
    assert.equal(calls, 1);
    assert.equal((await readPosts())[0]._id, 'new');
    late.resolve({ result: { success: true, posts: [{ _id: 'old' }] } });
    await drain();
    assert.equal((await readPosts())[0]._id, 'new');
    assert.equal(calls, 2);
  }
}

(async () => {
  // 假时钟下悬挂的 Promise 不会保持 Node 进程存活，需要显式检测。
  const watchdog = setTimeout(() => { throw Error('信息流任务没有结算'); }, 10000);
  try {
    for (const test of [testSelectiveStorage, testLateMedia, testLinkTimeout, testBlockInvalidation, testFollowingPagination, testFollowingPreload, testFollowingOwnPoems, testTimeoutAndRetry]) {
      await test();
      console.log('PASS ' + test.name);
    }
  } finally { clearTimeout(watchdog); }
})().catch(error => { console.error(error); process.exitCode = 1; });
