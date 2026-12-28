const assert = require('node:assert/strict');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

function fixture() {
  let account = 'writer';
  const storage = new Map(), rows = [], reads = [], lists = [], likes = [], opened = [];
  const uni = {
    getStorageSync: key => storage.get(key), removeStorageSync: key => storage.delete(key),
    setStorageSync: (key, value) => storage.set(key, value), hideTabBar() {}, showToast() {}
  };
  const { normalizePostList } = load('utils/postNormalizer.js', {
    formatRelativeTime: () => '', resolvePostAuthorAvatar: post => post.isAnonymous ? 'anonymous' : 'writer'
  });
  const { isPublicPreview } = load('api-cache/detail-preview.js', { cacheManager: { namespace() {} } }, ['isPublicPreview']);
  const likeIcon = { getLikeIcon: (_, liked) => liked ? 'yes' : 'no' };
  const { processPostListSync } = load('utils/postProcessor.js', {
    likeIcon, normalizePostList, getLatestLikeStatus: () => null,
    hydrateTempUrls: async posts => posts, warmTempUrlsFromPosts() {}
  }, ['processPostListSync']);
  const definition = load('pages/index/index.vue', {
    ...fakeTime().globals, uni, isPublicPreview, processPostListSync, hydrateTempUrls: async posts => posts,
    likeIcon, getLatestLikeStatus: () => null,
    getOpenid: () => account, getActiveAccountId: () => account,
    isUserLoggedIn: () => true, updateTabBarStatus() {}, invalidateHomePosts() {},
    poemOutboxRows: () => rows.filter(row => row.account === account),
    dismissPoem(id) { const i = rows.findIndex(row => row.id === id); if (i !== -1) rows.splice(i, 1); },
    getPostDetail(postId, options) {
      const task = deferred(); reads.push({ ...task, postId, options }); return task.promise;
    },
    getHomePosts(options) {
      const task = deferred(); lists.push({ ...task, options }); return task.promise;
    },
    togglePostLike(postId) { const task = deferred(); likes.push({ ...task, postId }); return task.promise; },
    navigateToPostDetail: id => opened.push(id)
  });
  const page = {
    ...definition.data(), ...definition.methods, pageLoadStartTime: 1, page: 2, isLoading: false,
    postList: [{ _id: 'earlier', votes: 8 }], feedVisible: true, homeHasEverLoaded: true,
    setData(patch, next) {
      for (const [key, value] of Object.entries(patch)) {
        const path = key.replace(/\[(\d+)\]/g, '.$1').split('.');
        const leaf = path.pop();
        path.reduce((obj, name) => obj[name], this)[leaf] = value;
      }
      next?.();
    },
    preloadImages() {}
  };
  for (const [key, get] of Object.entries(definition.computed)) Object.defineProperty(page, key, { get });
  const show = () => definition.onShow.call(page);
  function publish(postId) {
    rows.unshift({ id: 'job-' + postId, postId, state: 'published', account });
    storage.set('shouldRefreshIndex', true);
    page.onPublishedPoem({ postId, userId: account });
  }
  return {
    page, reads, lists, likes, opened, rows, publish, show, storage,
    ids: () => Array.from(page.homeFeedPosts, post => post._id),
    switchAccount(user) { account = user; show(); },
    scroll(offset) {
      const prev = page.canShowPublishedPoems;
      page.onHomeFeedScroll(offset);
      if (prev !== page.canShowPublishedPoems) definition.watch.canShowPublishedPoems.call(page, page.canShowPublishedPoems);
    }
  };
}

const poem = id => ({ _id: id, isPoem: true, isOriginal: true, title: id, content: '雨后' });

async function testQuickReturn() {
  const f = fixture();
  f.page.feedVisible = false;
  f.storage.set('revealPoemOutbox', 'writer');
  f.publish('new');
  assert.equal(f.reads.length, 0);
  f.show();
  f.show();
  assert.equal(f.reads.length, 1);
  assert.equal(f.reads[0].options.silent, true);
  assert.equal(f.lists.length, 0, '纯文本先于首页返回时，优先读取真实详情');
  f.reads[0].resolve({ post: { ...poem('new'), isAnonymous: true, realAuthorOpenid: 'writer', authorName: '真名' }, commentCount: 2 });
  await drain();
  assert.deepEqual(f.ids(), ['new', 'earlier']);
  assert.equal(f.page.homeFeedPosts[0].authorName, '匿名用户');
  assert.equal(f.page.homeFeedPosts[0].realAuthorOpenid, undefined);
  assert.equal(f.page.homeFeedPosts[0].commentCount, 2);
  assert.equal(f.page.page, 2);
  assert.equal(f.rows.length, 0);
  f.page.handleVote({ postId: 'new', listType: 'home', index: 0 });
  assert.equal(f.page.homeFeedPosts[0].votes, 1);
  assert.equal(f.page.postList[0].votes, 8);
  f.likes[0].resolve({ success: true, votes: 3, isLiked: true, likeIcon: 'yes' });
  await drain();
  assert.equal(f.page.homeFeedPosts[0].votes, 3);
  f.page.handleCommentClick({ postId: 'new' });
  assert.deepEqual(f.opened, ['new']);
  f.page.updatePostCommentCount('new', 4);
  assert.equal(f.page.homeFeedPosts[0].commentCount, 4);
  const more = f.page.getPostList();
  assert.deepEqual(Array.from(f.lists[0].options.excludePostIds), ['new', 'earlier']);
  f.lists[0].resolve([poem('new'), poem('another')]);
  await more;
  assert.deepEqual(f.ids(), ['new', 'earlier', 'another']);
  assert.equal(f.page.page, 3);
  const refresh = f.page.onHomeRefresh();
  f.lists[1].resolve([poem('fresh')]);
  await refresh;
  assert.deepEqual(f.ids(), ['fresh']);
  assert.equal(f.page.publishedPoems.length, 0);
}

async function testResponses() {
  for (const code of ['POST_HIDDEN', 'POST_NOT_FOUND', 'NOT_FOUND']) {
    const f = fixture();
    f.page.postList.push(poem('hidden'));
    f.publish('hidden');
    f.reads[0].reject(Object.assign(new Error(), { code }));
    await drain();
    assert.equal(f.lists.length, 0, '权限拒绝不能走列表兜底');
    assert.deepEqual(f.ids(), ['earlier']);
    assert.equal(f.rows.length, 0);
  }
  const f = fixture();
  f.publish('missing');
  f.reads[0].reject(new Error('offline'));
  await drain();
  f.lists[0].resolve([]);
  await drain();
  f.show();
  f.show();
  assert.equal(f.reads.length, 1, '返回首页不循环重试失败的详情');
  assert.equal(f.rows.length, 1, '断网保留已发布摘要');
  f.publish('fallback');
  f.reads[1].resolve({});
  await drain();
  f.lists[1].resolve([poem('unrelated'), poem('fallback')]);
  await drain();
  assert.deepEqual(f.ids(), ['fallback', 'earlier']);
  f.switchAccount('someone-else');
  assert.deepEqual(f.ids(), ['earlier']);
}

async function testReadingAndSession() {
  const f = fixture();
  f.publish('older');
  f.publish('latest');
  f.reads[1].resolve({ post: poem('latest') });
  await drain();
  f.scroll(330);
  f.reads[0].resolve({ post: poem('older') });
  await drain();
  assert.deepEqual(f.ids(), ['latest', 'earlier'], '阅读中不插入卡片');
  f.scroll(0);
  assert.deepEqual(f.ids(), ['latest', 'older', 'earlier'], '迟到回包不打乱提交顺序');
  assert.equal(f.reads.length, 2);
  f.publish('delayed');
  f.switchAccount('someone-else');
  f.reads[2].resolve({ post: poem('delayed') });
  await drain();
  assert.deepEqual(f.ids(), ['earlier'], '切换账号后旧投稿不能出现在新账号的首页');
}

(async () => {
  await testQuickReturn();
  await testResponses();
  await testReadingAndSession();
  console.log('PASS 首页新诗快速回包、正式卡片互动、匿名、分页去重、读中不重排、权限与账号隔离');
})().catch(error => { console.error(error); process.exitCode = 1; });
