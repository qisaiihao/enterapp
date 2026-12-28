const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

function loadModule(file, globals = {}) {
  let source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  if (file.endsWith('.vue')) source = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const nodes = parse(source, { sourceType: 'module' }).program.body;
  const bindings = {};
  for (const node of nodes.slice().reverse()) {
    if (node.type === 'ImportDeclaration') {
      for (const specifier of node.specifiers) bindings[specifier.local.name] = {};
      source = source.slice(0, node.start) + source.slice(node.end);
    } else if (node.type === 'ExportNamedDeclaration') {
      source = source.slice(0, node.start) + source.slice(node.declaration ? node.declaration.start : node.end);
    } else if (node.type === 'ExportDefaultDeclaration') {
      source = source.slice(0, node.start) + 'module.exports = ' + source.slice(node.declaration.start);
    }
  }
  const sandbox = {
    ...bindings, ...globals, module: { exports: {} },
    console: { log() {}, warn() {}, error() {} }
  };
  vm.runInNewContext(source, sandbox, { filename: file });
  return sandbox.module.exports;
}

const listeners = new Map();
const uni = {
  $on(name, handler) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(handler);
  },
  $off(name, handler) { listeners.get(name)?.delete(handler); },
  $emit(name, payload) { listeners.get(name)?.forEach(handler => handler(payload)); },
  showToast() {}
};
const statuses = new Map();
const likeIcon = loadModule('utils/likeIcon.js');
const poemDisplay = loadModule('utils/poemDisplay.js');
const events = loadModule('utils/events.js', { uni });
let failVote = false;
const service = loadModule('utils/likeService.js', {
  getActiveAccountId: () => 'reader',
  uni, likeIcon, emitLikeChanged: events.emitLikeChanged,
  cacheManager: { getStats: () => ({}) },
  likeStatusCache: {
    updateLikeStatus(postId, votes, isVoted) { statuses.set(postId, { votes, isVoted }); }
  },
  async cloudCall(name, { postId }) {
    assert.equal(name, 'vote');
    if (failVote) return { result: { success: false } };
    const previous = statuses.get(postId) || { votes: 3, isVoted: false };
    return { result: {
      success: true, votes: previous.votes + (previous.isVoted ? -1 : 1), isLiked: !previous.isVoted
    } };
  }
});
const globals = {
  uni, likeIcon, ...poemDisplay, ...service,
  getLatestLikeStatus: id => statuses.get(id),
  syncLikeStatusForPosts() {},
  replayBuiltinHuiwenFontReady() {},
  isUserLoggedIn: () => true,
  formatErrorForLog: String
};
function createPage(file) {
  const options = loadModule(file, globals);
  const page = options.data();
  for (const [name, method] of Object.entries(options.methods)) page[name] = method.bind(page);
  return page;
}
const activity = createPage('pages-content/activity-detail/activity-detail.vue');
const square = createPage('pages/poem-square/poem-square.vue');
square.isBrokenSignatureUrl = () => false;
const poem = {
  _id: 'poem', isPoem: true, votes: 3, isVoted: false,
  content: '  第一行\n　第二行', backgroundColor: '#a4c4bd'
};
activity.postList = [activity.normalizePost({ _id: 'other' }), activity.normalizePost(poem)];
square.postList = [square.normalizePoemCardPost({ ...poem })];
activity.bindGlobalEvents();
uni.$on('like-changed', square.onGlobalLikeChanged);
const settle = () => new Promise(resolve => setImmediate(resolve));
function assertLikes(votes, isVoted) {
  for (const page of [activity, square]) {
    const post = page.postList.find(item => item._id === 'poem');
    assert.equal(post.votes, votes);
    assert.equal(post.isVoted, isVoted);
    assert.equal(post.likeIcon, likeIcon.getLikeIcon(votes, isVoted));
  }
}

async function testActivityRefresh() {
  const clock = fakeTime();
  const start = clock.now();
  const activityId = 'activity-123';
  const storage = new Map([['shouldRefreshActivityDetailId', activityId]]);
  const details = [], posts = [], toasts = [];
  const routeCover = deferred();
  let stopped = 0;
  function request(list, args) {
    const task = { ...deferred(), args, at: clock.now() - start };
    list.push(task);
    return task.promise;
  }
  const options = loadModule('pages-content/activity-detail/activity-detail.vue', {
    ...globals,
    uni: {
      ...uni,
      getStorageSync: key => storage.get(key),
      removeStorageSync: key => storage.delete(key),
      stopPullDownRefresh() { stopped++; },
      showToast({ title }) { toasts.push(title); }
    },
    decodeParamSafe: value => value || '',
    isActivityOngoing: () => true,
    fileUrlCache: { getTempUrl: () => routeCover.promise },
    invalidateActivityPosts() {},
    getActivityDetail: args => request(details, args),
    getActivityPosts: args => request(posts, args)
  });
  const page = { ...options.data(), ...options.methods };
  const visible = () => Array.from(options.computed.displayPostList.call(page), post => post._id);
  const pull = () => options.onPullDownRefresh.call(page);
  const show = () => options.onShow.call(page);
  const closed = { activity: {
    title: '展示活动', coverImage: 'https://new-cover', allowUserSubmission: false, visiblePostCount: 1, postCount: 2
  } };
  const open = { activity: { title: '投稿活动', allowUserSubmission: true } };
  const submission = { _id: 'submission', joinedActivityId: activityId };
  const pinned = { _id: 'pinned', activityId, isActivityPost: true };
  const list = { posts: [submission, pinned], hasMore: true };

  assert.equal(page.isLoading, true, '首次渲染不能闪现空列表');
  options.onLoad.call(page, { activityId, coverImage: 'cloud://old-cover', postCount: '1' });
  show();
  options.onReachBottom.call(page);
  assert.equal(storage.size, 0);
  assert.deepEqual(details.map(task => task.at), [0]);
  assert.deepEqual(posts.map(task => task.at), [0], '两路请求在进页时各启动一次');
  assert.equal(page.isLoading, true);
  clock.globals.setTimeout(() => posts[0].resolve(list), 1600);
  clock.globals.setTimeout(() => details[0].resolve(closed), 1800);
  await clock.tick(1600);
  assert.deepEqual(visible(), [], '列表先返回也必须等待本轮活动权限');
  assert.equal(page.isLoading, true);
  await clock.tick(200);
  assert.equal(page.isLoading, false);
  assert.deepEqual(visible(), ['pinned']);
  routeCover.resolve('https://old-cover');
  await drain();
  assert.equal(page.activityCover, closed.activity.coverImage);

  // 翻页被刷新取代，合并重复下拉。详情先到时页头可以先更新。
  const more = page.loadMore();
  assert.equal(posts[1].args.page, 1);
  const refresh = pull();
  assert.equal(pull(), refresh);
  assert.equal(details.length, 2);
  assert.equal(posts.length, 3);
  assert.equal(posts[2].args.page, 0);
  assert.equal(posts[2].args.forceRefresh, true);
  assert.deepEqual(visible(), ['pinned']);
  assert.equal(options.computed.displayPostCount.call(page), 1);
  details[1].resolve(open);
  await drain();
  assert.equal(page.activityTitle, open.activity.title);
  assert.deepEqual(visible(), ['pinned'], '禁止把上次被隐藏的投稿重新展示');
  posts[2].resolve(list);
  await refresh;
  assert.equal(stopped, 1);
  assert.deepEqual(visible(), ['pinned', 'submission']);
  posts[1].resolve({ posts: [{ _id: 'obsolete' }], hasMore: false });
  await more;
  assert.equal(page.page, 1);
  assert.equal(page.hasMore, true);
  assert.deepEqual(visible(), ['pinned', 'submission']);

  // 发布返回触发更新，迟到的下拉响应不能覆盖新权限，也不能提前结束刷新。
  const old = pull();
  assert.deepEqual(visible(), ['pinned']);
  storage.set('shouldRefreshActivityList', true);
  show();
  details[3].resolve(closed);
  details[2].resolve(open);
  posts[3].reject(new Error('过期请求'));
  await old;
  assert.equal(page.isLoading, true);
  assert.equal(stopped, 1);
  assert.equal(page.activityTitle, closed.activity.title);
  assert.deepEqual(toasts, []);
  posts[4].resolve(list);
  await drain();
  assert.equal(stopped, 2);
  assert.deepEqual(visible(), ['pinned']);

  for (const failure of ['missing', 'permission', 'detail', 'posts']) {
    const task = pull();
    if (failure === 'detail') details.at(-1).reject(new Error('详情失败'));
    else if (failure === 'permission') details.at(-1).resolve({ activity: {} });
    else details.at(-1).resolve(failure === 'missing' ? { activity: null } : open);
    if (failure === 'posts') posts.at(-1).reject(new Error('帖子失败'));
    else posts.at(-1).resolve(list);
    await task;
    assert.equal(page.loadFailed, true);
    assert.equal(page.isLoading, false);
    assert.deepEqual(visible(), []);
    assert.equal(page.activityDetailLoaded, failure === 'posts');
  }
  assert.equal(stopped, 6);
  assert.equal(toasts.length, 4);
  const retry = page.refreshActivity();
  details.at(-1).resolve(open);
  posts.at(-1).resolve(list);
  await retry;
  assert.equal(page.loadFailed, false);
  assert.deepEqual(visible(), ['pinned', 'submission']);
  const last = page.refreshActivity();
  options.onUnload.call(page);
  details.at(-1).resolve(closed);
  posts.at(-1).resolve({ posts: [] });
  await last;
  assert.equal(page.activityTitle, open.activity.title);
  assert.equal(page.postList.length, 2);
  console.log('Activity detail: simulated 1800 ms detail + 1600 ms posts ready at 1800 ms, refresh and visibility passed.');
}

async function main() {
  await testActivityRefresh();
  activity.activityId = 'activity-123';
  // 截图中的历史帖：普通入口关联活动，作者名为匿名用户，但旧匿名标记为 false。
  const submission = {
    _id: 'normal-submission', publishMode: 'normal', isPoem: false,
    isAnonymous: false, authorName: '匿名用户', content: '《废稿》\n\n我认识他时',
    joinedActivityId: activity.activityId, backgroundColor: '#a4c4bd', imageUrls: []
  };
  for (const isAnonymous of [false, true]) {
    const card = activity.normalizePost({ ...submission, isAnonymous });
    assert.equal(activity.isPoemCard(card), true);
    assert.equal(card.backgroundColor, '#a4c4bd');
    assert.equal(card.publishMode, 'normal', 'Presentation must not reclassify stored post type');
    assert.equal(card.isAnonymous, isAnonymous, 'Do not infer anonymity from author name');
  }
  for (const patch of [
    { joinedActivityId: '' }, { joinedActivityId: 'another-activity' },
    { isActivityPost: true }, { isDiscussion: true }, { publishMode: 'discussion' },
    { content: '  \n' }, { imageUrls: ['image.jpg'] }, { imageUrl: 'legacy.jpg' },
    { originalImageUrls: ['original.jpg'] }, { originalImageUrl: 'legacy-original.jpg' }
  ]) {
    assert.equal(activity.isPoemCard(activity.normalizePost({ ...submission, ...patch })), false,
      `Keep normal card for ${JSON.stringify(patch)}`);
  }
  assert.equal(activity.isPoemCard({ activityId: activity.activityId, content: '活动公告' }), false);
  assert.equal(activity.isPoemCard({ publishMode: 'poem', imageUrls: ['poem.jpg'] }), true);
  assert.equal(activity.isPoemCard({ isSeries: true }), true);
  const poemCard = loadModule('components/poem/PoemCard.vue', globals);
  assert.equal(poemCard.computed.canShowSignature.call({
    showSignature: true, post: { isAnonymous: true, authorSignature: 'private-signature' }
  }), false);

  // 展示顺序与原始顺序不同时，展开及点赞均须命中同一帖子。
  activity.handlePoemCardTap({ postId: 'poem', index: 0 });
  assert.equal(activity.postList[1].isExpanded, true);
  assert.equal(activity.postList[0].isExpanded, false);
  activity.handleVote({ postId: 'poem', index: 0 });
  await settle();
  assertLikes(4, true);
  assert.equal(square['postList[0]'], undefined);
  square.onVote({ postId: 'poem', index: 0 });
  await settle();
  assertLikes(3, false);

  failVote = true;
  activity.handleVote({ postId: 'poem', index: 0 });
  await settle();
  assertLikes(3, false);
  assert.equal(activity.votingInProgress.poem, false);
  failVote = false;

  // 后到达的旧列表和关注列表缓存不能覆盖最近一次点赞。
  statuses.set('poem', { votes: 4, isVoted: true });
  const stale = square.normalizePoemCardPost({ ...poem });
  assert.equal(stale.isVoted, true);
  assert.equal(stale.votes, 4);
  square.convertCloudUrls = async () => { statuses.set('poem', { votes: 3, isVoted: false }); };
  square.page = 0;
  await square.processPostList([{ ...poem }]);
  assert.equal(square.postList[0].isVoted, false);
  assert.equal(square.postList[0].votes, 3);
  activity.syncLikeStatusFromCache();
  assertLikes(3, false);

  const series = activity.normalizePost({
    _id: 'series', seriesBlocks: [{ content: '　甲' }, { content: '  乙' }]
  });
  assert.equal(series.seriesPoems[0].content, '　甲');
  assert.equal(series.seriesPoems[1].content, '  乙');
  activity.postList.push(series);
  activity.handlePoemCardTap({ postId: 'series', index: 0 });
  assert.equal(activity.postList[2].seriesExpanded, true);
  activity.handlePoemCardTap({ postId: 'series', index: 0 });
  assert.equal(activity.postList[2].currentSeriesIndex, 1);
  activity.handlePoemCardTap({ postId: 'series', index: 0 });
  assert.equal(activity.postList[2].seriesExpanded, false);
  assert.equal(activity.postList[2].currentSeriesIndex, 0);
  activity.unbindGlobalEvents();
  assert.equal(listeners.get('like-changed').size, 1);
  console.log('Activity/poem-square: bidirectional likes, rollback, stale loads and card interactions passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
