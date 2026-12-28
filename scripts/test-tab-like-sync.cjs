const assert = require('node:assert/strict');
const { load, fakeTime } = require('./test-splash-startup.cjs');

const LIST_NAMESPACES = ['posts:list', 'posts:discover', 'posts:tag:poem', 'me:posts', 'userPosts:reader', 'myLikes'];
const CACHE_PAGES = 40;
const PAGE_FILES = ['pages/index/index.vue', 'pages/poem-square/poem-square.vue'];
const HOME_LISTS = ['postList', 'discoverPostList', 'discussionPostList', 'followingPostList'];

function posts(suffix = '') {
  return [
    { _id: 'liked', votes: 2, isVoted: false },
    { _id: 'unliked', votes: 1, isVoted: true },
    { _id: 'unchanged', votes: 2, isVoted: false },
    { _id: `uncached${suffix}`, votes: 9, isVoted: false },
    ...Array.from({ length: 8 }, (_, index) => ({ _id: `other-${suffix}-${index}`, votes: index, isVoted: false }))
  ];
}

function runtime(namespaces = LIST_NAMESPACES, pageCount = CACHE_PAGES) {
  const time = fakeTime(), storage = new Map(), listeners = new Map(), emitted = [];
  const writes = [];
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync(key, value) { writes.push(key); storage.set(key, value); },
    removeStorageSync(key) { writes.push(key); storage.delete(key); },
    $on(name, listener) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(listener);
    },
    $emit(name, payload) {
      emitted.push({ name, payload });
      for (const listener of listeners.get(name) || []) listener(payload);
    }
  };
  const base = { ...time.globals, uni };
  const likeIcon = load('utils/likeIcon.js');
  const seedManager = load('cache/core/manager.js', base);
  for (const name of namespaces) {
    const ns = seedManager.namespace(name, { persistent: true, maxItems: 256 });
    for (let page = 0; page < pageCount; page++) {
      ns.set(`page:${page}`, posts(`${name}-${page}`), { ttlMs: 90000 });
    }
  }
  const seedLikes = load('cache/stores/like-status.js', { ...base, cacheManager: seedManager, likeIcon });
  seedLikes.updateLikeStatus('liked', 12, true);
  seedLikes.updateLikeStatus('unliked', 0, false);
  seedLikes.updateLikeStatus('unchanged', 2, false);

  // Recreate handles so UI reconciliation must also work with cold memory and persisted likes.
  const cacheManager = load('cache/core/manager.js', base);
  for (const name of namespaces) cacheManager.namespace(name, { persistent: true, maxItems: 256 });
  const { updatePostLists } = load('cache/post-lists.js', { cacheManager });
  const likeStatusCache = load('cache/stores/like-status.js', { ...base, cacheManager, likeIcon, updatePostLists });
  const compatibility = load('utils/likeStatusSync.js', { likeStatusCache });
  writes.length = 0;
  return { base, storage, cacheManager, likeStatusCache, likeIcon, updatePostLists, compatibility, emitted,
    writes, writeCount: () => writes.length, resetWrites: () => { writes.length = 0; } };
}

function assertVisibleLikes(list) {
  assert.equal(list[0].votes, 12, 'latest cached like count reaches the visible page');
  assert.equal(list[0].isVoted, true);
  assert.equal(list[0].likeIcon, '/static/images/flowerplus.png');
  assert.equal(list[1].votes, 0, 'unlike count zero must not be ignored');
  assert.equal(list[1].isVoted, false);
  assert.equal(list[1].likeIcon, '/static/images/seed.png');
  assert.equal(list[2].votes, 2);
  assert.equal(list[2].isVoted, false);
  assert.equal(list[3].votes, 9, 'posts without a like record preserve their state');
  assert.equal(list[3].isVoted, false);
}

function testPageReconciliationDoesNotPersist() {
  for (const file of PAGE_FILES) {
    const app = runtime();
    const component = load(file, { ...app.base, ...app.compatibility, likeIcon: app.likeIcon });
    const keys = file === PAGE_FILES[0] ? HOME_LISTS : ['postList'];
    let renderUpdates = 0;
    const page = {
      ...Object.fromEntries(keys.map(key => [key, posts(key)])),
      setData(partial) { renderUpdates++; Object.assign(this, partial); },
      applyLocalState(partial) {
        renderUpdates++;
        return component.methods.applyLocalState.call(this, partial);
      }
    };
    const beforeStorage = Array.from(app.storage);
    component.methods.syncLikeStatusFromCache.call(page);
    for (const key of keys) assertVisibleLikes(page[key]);
    assert.equal(renderUpdates, 1, `${file} batches changed visible lists`);
    assert.equal(app.writeCount(), 0, `${file} must not persist ${LIST_NAMESPACES.length * CACHE_PAGES} cached lists during UI sync`);
    assert.deepEqual(Array.from(app.storage), beforeStorage, 'UI sync leaves persisted list data unchanged');

    component.methods.syncLikeStatusFromCache.call(page);
    assert.equal(renderUpdates, 1, 'returning without like changes avoids another render update');
    assert.equal(app.writeCount(), 0, 'repeated tab visits remain read-only');
  }
}

function testTargetedHomeEvent() {
  const app = runtime([]);
  const reads = [];
  const component = load('pages/index/index.vue', {
    ...app.base, likeIcon: app.likeIcon,
    getLatestLikeStatus(id) { reads.push(id); return app.compatibility.getLatestLikeStatus(id); }
  });
  const keys = [...HOME_LISTS, 'publishedPoems'];
  let renders = 0;
  const page = {
    ...component.methods, ...Object.fromEntries(keys.map(key => [key, posts(key)])),
    setData(next) { renders++; Object.assign(this, next); }
  };
  page.ensureGlobalEventBindings();
  const event = { postId: 'liked', votes: 12, isLiked: true };
  app.base.uni.$emit('like-changed', event);
  for (const key of keys) {
    assert.equal(page[key][0].votes, 12);
    assert.equal(page[key][0].isVoted, true);
    assert.equal(page[key][1].isVoted, true, '单帖变更不改其他帖子的操作中状态');
  }
  app.base.uni.$emit('like-changed', event);
  assert.equal(renders, 1, '重复事件不触发列表渲染');
  assert.equal(reads.length, 0, '完整点赞事件直接更新各列表，不逐条读取缓存');
  page.syncLikeStatusFromCache();
  for (const key of keys) assertVisibleLikes(page[key]);
}

function testPoemPaginationAndReturn() {
  const app = runtime([]);
  const followChecks = [];
  const component = load('pages/poem-square/poem-square.vue', {
    ...app.base, ...app.compatibility, likeIcon: app.likeIcon, ORIGINAL_POEMS_PAGE_SIZE: 10,
    attachPoemDisplayFields: post => post, updateTabBarStatus() {}, consumePoemSquareRefresh: () => ({}),
    async getFollowingPoems(options) { followChecks.push(options.filterByUserId); }
  });
  const page = { ...component.data(), ...component.methods, loadSquareBubble() {} };
  const post = i => ({ _id: `poem-${i}`, votes: 0, backgroundColor: '#abc' });
  const reads = [];
  const get = app.base.uni.getStorageSync;
  app.base.uni.getStorageSync = key => {
    if (key.startsWith('__cm__:like:status:')) reads.push(key);
    return get(key);
  };
  for (let n = 0; n < 20; n++) {
    const batch = Array.from({ length: 10 }, (_, i) => post(n * 10 + i));
    const before = reads.length;
    page.processPostList(batch);
    const keys = new Set(batch.map(item => `__cm__:like:status:${item._id}`));
    assert.ok(reads.slice(before).every(key => keys.has(key)), 'pagination must not reread earlier pages');
  }
  assert.equal(page.postList.length, 200);
  assert.ok(reads.length <= 400, 'at most two cold reads per poem for normalization and final reconciliation');
  console.log(`Poem pagination: ${reads.length} storage reads for 20 pages of ten uncached poems`);

  // A like may arrive during normalization. The appended range still needs its final check.
  page.convertCloudUrls = async () => app.likeStatusCache.updateLikeStatus('poem-200', 13, true);
  page.processPostList([post(200)]);
  assert.equal(page.postList[200].votes, 13);
  assert.equal(page.postList[200].isVoted, true);
  app.likeStatusCache.updateLikeStatus('poem-0', 7, true);
  page.showFollowingOnly = true;
  page.followingSelectedUserId = 'author-1';
  component.onShow.call(page);
  assert.equal(page.postList[0].votes, 7, 'returning to the tab still reconciles previous pages');
  page.followingSelectedUserId = null;
  component.onShow.call(page);
  assert.deepEqual(followChecks, ['author-1', undefined], 'returning checks only the current following filter');

  const current = page.postList;
  const saved = { postList: [post(0)] };
  page._poemModeStates = { original: saved };
  const event = { postId: 'poem-0', votes: 7, isLiked: true };
  page.onGlobalLikeChanged(event);
  assert.equal(saved.postList[0].isVoted, true, '隐藏模式也能收到点赞变更');
  const updated = saved.postList;
  page.applyPoemLikeState(event.postId, event);
  assert.equal(page.postList, current, '乐观更新与事件、回包一致时不重绘列表');
  assert.equal(saved.postList, updated, '重复同步不复制隐藏列表');
}

function setupActions(app, bridgeFile, postId) {
  const events = load('utils/events.js', app.base);
  if (bridgeFile) {
    const { syncPostDetailCommentCount } = load('api-cache/post.js', { cacheManager: app.cacheManager });
    const bridge = load('cache/events.js', { ...app.base, EVENTS: events.EVENTS, syncPostDetailCommentCount,
      cacheManager: app.cacheManager, likeStatusCache: app.likeStatusCache, updatePostLists: app.updatePostLists });
    const entry = bridgeFile === 'cache/events.js' ? bridge : load(bridgeFile, bridge);
    entry.setupCacheEventBridges();
  }
  const service = load('utils/likeService.js', { ...app.base, likeIcon: app.likeIcon,
    getActiveAccountId: () => 'reader',
    cacheManager: app.cacheManager, likeStatusCache: app.likeStatusCache,
    emitLikeChanged: events.emitLikeChanged,
    async cloudCall(name, params) {
      assert.equal(name, 'vote'); assert.equal(params.postId, postId);
      return { result: { success: true, votes: 13, isLiked: true } };
    }
  });
  return { service, events };
}

async function testActualLikeStillUpdatesCaches() {
  const app = runtime();
  const { service, events } = setupActions(app, 'cache/events.js', 'liked');
  const result = await service.togglePostLike('liked');
  assert.equal(result.success, true);
  assert.ok(app.writeCount() > 0, 'actual like success still persists changed data');
  assert.equal(app.writes.filter(key => key.includes(':page:')).length, LIST_NAMESPACES.length * CACHE_PAGES,
    'each affected cache page is persisted once');
  assert.equal(app.likeStatusCache.getLikeStatus('liked').votes, 13);
  assert.equal(app.likeStatusCache.getLikeStatus('liked').isVoted, true);
  for (const name of LIST_NAMESPACES) {
    const ns = app.cacheManager.namespace(name);
    for (let page = 0; page < CACHE_PAGES; page++) {
      const key = `page:${page}`;
      const cached = ns.get(key)[0];
      const persisted = JSON.parse(app.storage.get(`__cm__:${name}:${key}`)).v[0];
      for (const post of [cached, persisted]) {
        assert.equal(post.votes, 13, `${name}:${key} receives the real like result`);
        assert.equal(post.isVoted, true);
        assert.equal(post.likeIcon, '/static/images/flowerplus.png');
      }
    }
  }
  assert.equal(app.emitted.length, 1);
  assert.equal(app.emitted[0].name, events.EVENTS.LIKE_CHANGED);
  assert.equal(app.emitted[0].payload.postId, 'liked');
}

async function testDetailIsolation() {
  const app = runtime(['posts:list'], 40);
  const postId = 'uncachedposts:list-0';
  const { service, events } = setupActions(app, 'api-cache/events.js', postId);
  const details = app.cacheManager.namespace('posts:detail');
  for (let i = 0; i < 40; i++) {
    details.set(JSON.stringify(['detail-' + i, 'user']), { post: { _id: 'detail-' + i } });
  }
  app.resetWrites();
  await service.togglePostLike(postId);
  assert.equal(app.writeCount(), 3, '点赞仅写目标页、点赞记录和新增记录索引');
  app.resetWrites();
  const comment = () => events.emitCommentCountChanged({ postId, commentCount: 5 });
  comment();
  assert.equal(app.writeCount(), 1, '评论数变化不写无关详情或索引');
  const key = JSON.stringify([postId, 'user']);
  details.set(key, { post: { _id: postId, commentCount: 2 }, commentCount: 2 });
  app.resetWrites();
  comment();
  assert.equal(app.writeCount(), 1, '只补齐同帖详情');
  assert.equal(details.get(key).post.commentCount, 5);
  assert.equal(details.get(key).commentCount, 5);
  app.resetWrites();
  comment();
  assert.equal(app.writeCount(), 0, '重复的评论数不再写任何数据');
}

async function testSparseListUpdates(bridgeFile) {
  const app = runtime(['posts:list'], 100);
  const ns = app.cacheManager.namespace('posts:list');
  const postId = 'uncachedposts:list-0'; // Only page 0 contains this post.
  const { service, events } = setupActions(app, bridgeFile, postId);
  const untouched = ns.getVersion('page:99');
  const pageKey = '__cm__:posts:list:page:0';
  const persisted = () => JSON.parse(app.storage.get(pageKey)).v;
  const stats = {};
  function record(action) {
    const lists = app.writes.filter(key => key.startsWith('__cm__:posts:list:') && !key.endsWith(':__keys__'));
    stats[action] = {
      target: lists.filter(key => key === pageKey).length,
      unrelated: lists.filter(key => key !== pageKey).length,
      status: app.writes.filter(key => key === `__cm__:like:status:${postId}`).length
    };
    const count = app.writeCount();
    app.resetWrites();
    return count;
  }

  const result = await service.togglePostLike(postId);
  const likeWrites = record('like');
  assert.ok(result.success);
  assert.equal(app.emitted.length, 1);
  assert.equal(app.likeStatusCache.getLikeStatus(postId).votes, 13);
  for (const list of [ns.get('page:0'), persisted()]) {
    const post = list.find(item => item._id === postId);
    assert.equal(post.votes, 13);
    assert.equal(post.isVoted, true);
    assert.equal(post.likeIcon, '/static/images/flowerplus.png');
  }
  if (bridgeFile) {
    const comment = () => events.emitCommentCountChanged({ postId, commentCount: 0 });
    comment();
    const commentWrites = record('comment');
    for (const list of [ns.get('page:0'), persisted()]) {
      assert.equal(list.find(item => item._id === postId).commentCount, 0);
    }
    comment();
    record('repeatComment');

    // A standalone event must update caches even without a preceding service call.
    ns.set('page:98', { count: 100 }, { ttlMs: 90000 }); // Non-array records must also be skipped.
    app.resetWrites();
    const unlike = () => events.emitLikeChanged({ postId, votes: 0, isLiked: false });
    unlike();
    record('event');
    assert.equal(app.likeStatusCache.getLikeStatus(postId).isVoted, false);
    for (const list of [ns.get('page:0'), persisted()]) {
      const post = list.find(item => item._id === postId);
      assert.equal(post.votes, 0);
      assert.equal(post.isVoted, false);
      assert.equal(post.likeIcon, '/static/images/seed.png');
    }
    unlike();
    record('repeatEvent');
    const hide = () => events.emitPostVisibilityChanged({ postId, isHidden: true });
    hide();
    const hideWrites = record('hide');
    for (const list of [ns.get('page:0'), persisted()]) {
      assert.equal(list.some(item => item._id === postId), false);
      assert.equal(list.length, 11);
    }
    hide();
    record('repeatHide');
    console.log(`${bridgeFile} (100 pages, one matching): like ${likeWrites}, comment ${commentWrites}, hide ${hideWrites} storage writes`);
    for (const action of ['event', 'comment', 'hide']) {
      assert.deepEqual(stats[action], { target: 1, unrelated: 0, status: action === 'event' ? 1 : 0 }, action);
    }
    for (const action of ['repeatEvent', 'repeatComment', 'repeatHide']) {
      assert.equal(stats[action].target + stats[action].unrelated, 0, `${action} must not rewrite unchanged lists`);
    }
  }
  assert.deepEqual(stats.like, { target: 1, unrelated: 0, status: 1 }, bridgeFile || 'standalone service');
  assert.equal(ns.getVersion('page:99'), untouched, 'unrelated page versions survive cache synchronization');
}

(async () => {
  testPageReconciliationDoesNotPersist();
  testTargetedHomeEvent();
  console.log('PASS tab UI like sync: two real pages, 240 cached lists, zero storage writes');
  testPoemPaginationAndReturn();
  await testDetailIsolation();
  await testActualLikeStillUpdatesCaches();
  console.log('PASS actual like: service and event bridge update memory, persisted lists and like status');
  for (const bridge of ['api-cache/events.js', 'cache/events.js', null]) await testSparseListUpdates(bridge);
  console.log('PASS sparse updates: one write per changed list, zero writes for unrelated or unchanged lists');
})().catch(error => { console.error(error); process.exitCode = 1; });
