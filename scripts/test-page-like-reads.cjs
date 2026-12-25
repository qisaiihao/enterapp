const assert = require('node:assert/strict');
const { load, fakeTime, deferred, drain } = require('./test-splash-startup.cjs');

function runtime() {
  const storage = new Map();
  const writes = [];
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync(key, value) { writes.push(key); storage.set(key, value); },
    removeStorageSync(key) { writes.push(key); storage.delete(key); }
  };
  const base = { uni, ...fakeTime().globals };
  const cacheManager = load('cache/core/manager.js', base);
  const likeIcon = load('utils/likeIcon.js');
  const likeStatusCache = load('cache/stores/like-status.js', { ...base, cacheManager, likeIcon });
  const likes = load('utils/likeStatusSync.js', { likeStatusCache });
  likes.updateLikeStatus('liked', 7, true);
  likes.updateLikeStatus('unliked', 0, false);
  writes.length = 0;
  return { globals: { ...base, ...likes, likeIcon }, writes };
}

function stalePosts() {
  return [
    { _id: 'liked', votes: 6, isVoted: false },
    { _id: 'unliked', votes: 1, isVoted: true },
    { _id: 'new', votes: 3, isVoted: false }
  ];
}

function assertVisible(posts, likeIcon) {
  for (const [index, votes, liked] of [[0, 7, true], [1, 0, false]]) {
    assert.equal(posts[index].votes, votes);
    assert.equal(posts[index].isVoted, liked);
    assert.equal(posts[index].likeIcon, likeIcon.getLikeIcon(votes, liked));
  }
  assert.equal(posts[2].votes, 3);
}

function testReturn(name) {
  const { globals, writes } = runtime();
  let scans = 0;
  const component = load(`pages-content/${name}/${name}.vue`, {
    ...globals,
    syncLikeStatusForPosts() { scans++; }
  });
  const key = name === 'weekly-ranking' ? 'rankingItems' : 'postList';
  const original = stalePosts();
  if (key === 'rankingItems') original[0] = { postId: 'liked', votes: 6, isVoted: false };
  const page = {
    [key]: original,
    syncLikeStatusFromCache: component.methods.syncLikeStatusFromCache,
    loadRanking() {}, // 隔离周榜网络请求，只测试返回时的点赞同步。
    setData(patch) { Object.assign(this, patch); }
  };
  component.onShow.call(page);
  assertVisible(page[key], globals.likeIcon);
  assert.equal(original[0].votes, 6, '同步只更新页面，不原地修改传入的快照');
  assert.equal(page[key][2], original[2], '未变的帖子保留原对象');
  const visible = page[key];
  component.onShow.call(page);
  assert.equal(page[key], visible, '重复返回时不替换相同的列表');
  assert.equal(scans, 0, `${name} 返回时不扫描全局分页`);
  assert.deepEqual(writes, [], `${name} 返回时不写缓存`);
}

async function testTagFilter() {
  const { globals, writes } = runtime();
  const raw = [...stalePosts(), { _id: 'no-status' }];
  const component = load('pages-tools/tag-filter/tag-filter.vue', {
    ...globals,
    getTagPosts: async () => raw,
    normalizePostList: posts => posts.map(post => ({ ...post })),
    hydrateTempUrls: async posts => posts
  });
  const page = { setData(patch) { Object.assign(this, patch); } };
  const loadPosts = () => component.methods.loadTagPosts.call(page, { page: 0 });
  await loadPosts();
  assertVisible(page.postList, globals.likeIcon);
  assert.equal(globals.getLatestLikeStatus('liked').votes, 7);
  assert.equal(globals.getLatestLikeStatus('liked').isVoted, true);
  assert.equal(globals.getLatestLikeStatus('unliked').votes, 0);
  assert.equal(globals.getLatestLikeStatus('unliked').isVoted, false);
  assert.equal(globals.getLatestLikeStatus('new').votes, 3, '仍为缺少本地记录的帖子补充状态');
  assert.equal(globals.getLatestLikeStatus('no-status'), null);
  writes.length = 0;
  await loadPosts();
  assertVisible(page.postList, globals.likeIcon);
  assert.deepEqual(writes, [], '再次打开相同的标签分页不重写点赞缓存');
}

async function testTagMedia() {
  const { globals } = runtime();
  const links = [];
  const { hydrateTempUrls } = load('cache/core/hydrate.js', {
    fileUrlCache: { getTempUrls(ids) {
      const task = deferred();
      links.push({ ids: Array.from(ids), resolve: task.resolve });
      return task.promise;
    } }
  }, ['hydrateTempUrls']);
  const { getTagPosts } = load('api-cache/tag-posts.js', {
    ...globals, cacheManager: load('cache/core/manager.js', globals), buildCacheKey: JSON.stringify,
    cloudCall: async (name, payload, options) => {
      assert.equal(name, 'getPostList');
      assert.equal(options.deferPostImages, true);
      const post = id => ({ _id: id, content: '正文', imageUrls: ['cloud://' + id] });
      return { result: { success: true, posts: payload.skip ? [post('one'), post('two')] : [post('one')] } };
    }
  }, ['getTagPosts']);
  const component = load('pages-tools/tag-filter/tag-filter.vue', {
    ...globals, getTagPosts, hydrateTempUrls, normalizePostList: posts => posts.map(post => ({ ...post }))
  });
  const page = { tag: '冬', postList: [], setData(patch) { Object.assign(this, patch); } };
  const read = number => component.methods.loadTagPosts.call(page, { page: number });
  let ready = false;
  const initial = read(0).then(() => { ready = true; });
  await drain();
  assert.ok(ready, '链接未返回时标签页应结束骨架状态');
  await initial;
  assert.equal(page.postList[0].content, '正文');
  page.postList[0] = { ...page.postList[0], votes: 12 };
  await read(1);
  assert.deepEqual(links.map(item => item.ids), [['cloud://one'], ['cloud://two']], '去重后只补新增图片');
  links[1].resolve({ 'cloud://two': 'https://cdn/two' });
  links[0].resolve({ 'cloud://one': 'https://cdn/one' });
  await drain();
  assert.equal(page.postList[0].votes, 12);
  assert.deepEqual(Array.from(page.postList, row => row.imageUrls[0]), ['https://cdn/one', 'https://cdn/two']);
  await read(0);
  await read(0);
  links[2].resolve({ 'cloud://one': 'https://cdn/late' });
  await drain();
  assert.equal(page.postList[0].imageUrls[0], 'cloud://one', '刷新后不复用旧链接结果');
  component.onUnload.call(page);
  links[3].resolve({ 'cloud://one': 'https://cdn/disposed' });
  await drain();
  assert.equal(page.postList[0].imageUrls[0], 'cloud://one', '卸载后不再写回');
}

(async () => {
  for (const name of ['portfolio-detail', 'other-portfolio', 'weekly-ranking']) testReturn(name);
  await testTagFilter();
  await testTagMedia();
  console.log('PASS 作品集和周榜返回只读点赞，标签分页保留近期点赞及取消状态');
})().catch(error => { console.error(error); process.exitCode = 1; });
