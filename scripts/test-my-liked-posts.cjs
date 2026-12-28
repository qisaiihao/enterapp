'use strict';

// 仅借用 SDK 构建查询表达式。云函数、页面和文件换链均走本地替身。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
cloud.init({ env: 'offline' });
const command = cloud.database().command;
const handler = path.resolve(__dirname, '../functions/getMyLikedPosts/index.js');
const localRequire = createRequire(handler);
const view = path.resolve(__dirname, '../pages-user/my-likes/my-likes.vue');
const plain = value => JSON.parse(JSON.stringify(value));
const ids = posts => Array.from(posts, item => item._id);
const post = (_id, fields) => ({ _id, _openid: 'author', title: _id, ...fields });
const vote = (postId, index, fields) => ({
  _id: 'v' + (9999 - index), _openid: 'alice', type: 'post', postId,
  createTime: new Date(1700000000000 - Math.floor(index / 64) * 1000), ...fields
});

function service(data, { openid = 'alice', imageError = false } = {}) {
  const memory = memoryDb(data, command);
  const files = [];
  const fake = {
    init() {},
    database: () => memory.db,
    getWXContext: () => ({ OPENID: openid }),
    async getTempFileURL({ fileList }) {
      files.push(...fileList);
      if (imageError) throw Error('offline');
      return { fileList: fileList.map(fileID => ({ fileID, status: 0, tempFileURL: fileID.replace('cloud://', 'https://') })) };
    }
  };
  const scope = { exports: {}, console, Date, require: id => id === 'wx-server-sdk' ? fake : localRequire(id) };
  vm.runInNewContext(fs.readFileSync(handler, 'utf8'), scope, { filename: handler });
  return { ...memory, files, run: scope.exports.main };
}

async function manyLikes() {
  // 插入顺序不能用来打破同毫秒内的并列。评论赞和他人的赞不应占位。
  const all = Array.from({ length: 2368 }, (_, i) => 'p' + i);
  const db = service({
    posts: [...all, 'comment-only', 'other'].map(id => post(id)),
    votes_log: [
      ...all.map((id, index) => vote(id, index)).reverse(),
      vote('comment-only', -1, { type: 'comment' }),
      vote('other', -2, { _openid: 'bob' })
    ]
  });
  let page = await db.run({ openid: 'bob' });
  assert.deepEqual(ids(page.posts), all.slice(0, 5));
  assert.deepEqual(plain(page.nextCursor), { id: vote(null, 4)._id, createTime: +vote(null, 4).createTime });
  const seen = ids(page.posts);
  while (page.hasMore) {
    const before = db.calls.length;
    page = await db.run({ limit: 100, cursor: plain(page.nextCursor), skip: 999999 });
    assert.equal(page.success, true);
    assert.equal(page.posts.length, Math.min(100, all.length - seen.length));
    assert.ok(db.calls.length - before <= 8, '续页不应从第一个赞开始扫描');
    seen.push(...ids(page.posts));
    assert.ok(seen.length <= all.length && page.posts.length);
  }
  assert.deepEqual(seen, all);
  assert.equal(page.nextCursor, null);
  assert.deepEqual(ids((await db.run({ skip: 2365 })).posts), all.slice(2365));
  assert.ok(db.calls.every(call => ['get', 'aggregate'].includes(call.op)));
}

async function visibilityAndDuplicates() {
  const hidden = [
    post('self', { visibility: 'self' }), post('members', { visibility: 'society' }),
    post('expired', { visibility: 'scheduled', hideAt: 1 }), post('deleted', { isDeleted: true }),
    post('hidden', { isHidden: true }), post('legacy', { isHidden: 'true' }),
    post('pending', { auditStatus: 'pending' }), post('rejected', { auditStatus: 'rejected' }),
    post('blocked', { _openid: 'blocked' }),
    post('blockedAnon', { _openid: '123456', isAnonymous: true, realAuthorOpenid: 'blocked' })
  ];
  const data = {
    posts: [
      ...hidden, post('a', { authorNameSnapshot: '作者', authorAvatarSnapshot: 'cloud://avatar',
        imageUrl: 'cloud://image', originalImageUrls: ['cloud://original'], votes: 3, commentCount: 2 }),
      post('b', { isAnonymous: true, _openid: 'secret-id', anonymousAuthorName: '笔名',
        authorName: 'secret-name', authorAvatar: 'cloud://secret-avatar' }),
      post('c', { schemaVersion: 2, authorName: '新作者', auditStatus: 'approved', visibility: 'public' }),
      post('d', { visibility: 'scheduled', hideAt: Date.now() + 86400000 }),
      post('onlyComment')
    ],
    blocks: [{ blockerId: 'alice', blockedId: 'blocked' }],
    votes_log: [
      vote('onlyComment', -1, { type: 'comment' }), vote('c', -2, { type: 'comment' }),
      ...[...ids(hidden), 'missing', 'a', 'a', 'b', 'a', 'c', 'b', 'd', 'a'].map((id, i) => vote(id, i))
    ]
  };
  const db = service(data);
  const page = await db.run({ limit: 2 });
  assert.deepEqual(ids(page.posts), ['a', 'b']);
  assert.equal(page.hasMore, true);
  assert.equal(page.nextCursor.id, vote('b', 13)._id);
  const [a, b] = page.posts;
  assert.deepEqual([a.authorName, a.authorAvatar, a.votes, a.commentCount, a.isVoted], ['作者', 'https://avatar', 3, 2, true]);
  assert.deepEqual(plain(a.imageUrls), ['https://image']);
  assert.deepEqual(plain(a.originalImageUrls), ['https://original']);
  assert.deepEqual(db.files.sort(), ['cloud://avatar', 'cloud://image', 'cloud://original']);
  assert.deepEqual([b._openid, b.authorName, b.commentCount], ['123456', '笔名', 0]);
  assert.doesNotMatch(JSON.stringify(b), /secret-|realAuthorOpenid/);
  const next = await db.run({ limit: 2, cursor: plain(page.nextCursor) });
  assert.deepEqual(ids(next.posts), ['c', 'd']);
  assert.equal(next.posts[0].authorName, '新作者');
  assert.equal(next.hasMore, false);
  assert.equal(next.nextCursor, null);
  assert.deepEqual(ids((await db.run({ limit: 2, skip: 1 })).posts), ['b', 'c']);
  assert.deepEqual(ids((await db.run({ skip: 4 })).posts), []);
  const noFiles = await service(data, { imageError: true }).run({});
  assert.equal(noFiles.posts[0].imageUrl, 'cloud://image');
  assert.equal((await db.run({ cursor: { createTime: 'bad', id: 'v' } })).code, 'INVALID_CURSOR');
  assert.equal((await service(data, { openid: '' }).run({})).code, 'NO_OPENID');
}

async function betweenPages() {
  const all = ['a', 'b', 'c', 'd', 'e'];
  const db = service({ posts: all.map(id => post(id)), votes_log: all.map((id, i) => vote(id, i)) });
  const first = await db.run({ limit: 2 });
  db.tables.posts.push(post('new'));
  db.tables.votes_log.splice(0, 2, vote('new', -1)); // 上一页末尾的赞已撤回
  const second = await db.run({ limit: 3, cursor: plain(first.nextCursor) });
  assert.deepEqual(ids(second.posts), ['c', 'd', 'e']);
  assert.equal(second.hasMore, false);
}

function client() {
  const source = fs.readFileSync(view, 'utf8').split('<script>')[1].split('</script>')[0]
    .replace(/^import .*;\r?$/gm, '').replace('export default', 'module.exports =');
  const state = { user: 'alice', calls: [], stopped: 0, listeners: new Map() };
  const scope = {
    module: {}, console, postGalleryMixin: {}, normalizePostList: list => list, getActiveAccountId: () => state.user,
    uni: {
      showToast() {}, stopPullDownRefresh() { state.stopped++; },
      $on(key, listener) { state.listeners.set(key, listener); },
      $off(key, listener) { assert.equal(state.listeners.get(key), listener); state.listeners.delete(key); }
    },
    cloudCall(name, data, opts) {
      assert.equal(name, 'getMyLikedPosts');
      assert.equal(opts.requireAuth, true);
      return new Promise((resolve, reject) => state.calls.push({
        data: plain(data), reject, reply: result => resolve({ result })
      }));
    }
  };
  vm.runInNewContext(source, scope, { filename: view });
  const component = scope.module.exports;
  const page = { ...component.data(), ...component.methods, setData(patch) { Object.assign(this, patch); } };
  return Object.assign(state, { page, component });
}

async function interactions() {
  const state = client();
  const { page, calls, component } = state;
  const cursor = { id: 'first', createTime: 100 };
  const first = component.onLoad.call(page);
  component.onShow.call(page);
  assert.equal(calls.length, 1);
  calls[0].reply({ success: true, posts: [post('a'), post('b')], hasMore: true, nextCursor: cursor });
  await first;
  assert.equal(page.hasMore, true);
  const failure = component.onReachBottom.call(page);
  page.loadNext();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].data, { limit: 5, skip: 5, cursor });
  calls[1].reject(Error('network'));
  await failure;
  assert.equal(page.likesLoadFailed, true);
  assert.deepEqual(ids(page.likedPosts), ['a', 'b']);
  const retry = page.retryLikedPosts();
  assert.deepEqual(calls[2].data, calls[1].data);
  calls[2].reply({ success: true, posts: [post('b'), post('c'), post('c')], hasMore: true,
    nextCursor: { id: 'second', createTime: 50 } });
  await retry;
  assert.equal(page.likesLoadFailed, false);
  assert.deepEqual(ids(page.likedPosts), ['a', 'b', 'c']);
  const stale = page.loadNext();
  state.user = 'bob';
  const changed = component.onShow.call(page);
  assert.deepEqual(ids(page.likedPosts), []);
  assert.deepEqual(calls[4].data, { limit: 5, skip: 0 });
  calls[3].reply({ success: true, posts: [post('alice-private')] });
  await stale;
  assert.deepEqual(ids(page.likedPosts), []);
  assert.equal(page.isLoading, true);
  calls[4].reply({ success: false });
  await changed;
  const reload = page.retryLikedPosts();
  assert.deepEqual(calls[5].data, calls[4].data);
  calls[5].reply({ success: true, posts: [post('bob')], hasMore: true, nextCursor: cursor });
  await reload;
  const more = page.loadNext();
  const refresh = component.onPullDownRefresh.call(page);
  calls[7].reply({ success: true, posts: [post('latest')], hasMore: false, nextCursor: null });
  await refresh;
  assert.equal(state.stopped, 1);
  calls[6].reply({ success: true, posts: [post('old')] });
  await more;
  await page.loadNext();
  assert.equal(calls.length, 8);
  assert.deepEqual(ids(page.likedPosts), ['latest']);
  assert.equal(page.isLoadingMore, false);
}

async function legacyAndUnload() {
  const { page, calls, component } = client();
  const first = component.onLoad.call(page);
  calls[0].reply({ success: true, posts: [post('a'), post('a')] });
  await first;
  assert.equal(page.hasMore, true);
  const second = page.loadNext();
  assert.deepEqual(calls[1].data, { skip: 5, limit: 5 });
  calls[1].reply({ success: true, posts: [] }); // 旧服务的中间页全为已失效记录
  await second;
  assert.equal(page.hasMore, true);
  const third = page.loadNext();
  assert.deepEqual(calls[2].data, { skip: 10, limit: 5 });
  calls[2].reply({ success: true, posts: [], message: '暂无更多点赞记录' });
  await third;
  assert.equal(page.hasMore, false);
  const refresh = page.refresh();
  component.onUnload.call(page);
  calls[3].reply({ success: true, posts: [post('stale')] });
  await refresh;
  assert.deepEqual(ids(page.likedPosts), ['a']);
}

async function detailChanges() {
  const { page, calls, component, listeners } = client();
  const first = component.onLoad.call(page);
  const cursor = { id: 'first', createTime: 123 };
  calls[0].reply({ success: true, posts: [post('a'), post('b')], hasMore: true, nextCursor: cursor });
  await first;
  page.swiperHeights = { 0: 100, 1: 200 };
  const changed = listeners.get('like-changed');
  const servicePath = path.resolve(__dirname, '../utils/likeService.js');
  const script = fs.readFileSync(servicePath, 'utf8').split('export { togglePostLike')[0].replace(/^import .*;\r?$/gm, '');
  const ctx = {
    console: { warn() {} }, likeIcon: { getLikeIcon: () => '' }, emitLikeChanged: changed, getActiveAccountId: () => 'reader',
    cloudCall: async () => ({ result: ctx.result })
  };
  vm.runInNewContext(script, ctx, { filename: servicePath });
  const options = { currentVotes: 3, currentIsLiked: true, updateCache: false, showErrorToast: false };
  component.onHide.call(page);
  ctx.result = { success: false };
  const failure = await ctx.togglePostLike('a', options);
  assert.equal(failure.rollback.isLiked, true);
  component.onShow.call(page);
  assert.deepEqual(ids(page.likedPosts), ['a', 'b']);
  assert.equal(calls.length, 1);
  component.onHide.call(page);
  ctx.result = { success: true, votes: 2, isLiked: false };
  await ctx.togglePostLike('a', options);
  component.onShow.call(page);
  assert.deepEqual(ids(page.likedPosts), ['b']);
  assert.deepEqual(plain(page.swiperHeights), { 0: 200 });
  const stale = page.loadNext();
  assert.deepEqual(calls[1].data, { limit: 5, skip: 4, cursor });
  component.onHide.call(page);
  changed({ postId: 'b', isLiked: false });
  changed({ postId: 'b', isLiked: true });
  assert.equal(calls.length, 2);
  const refresh = component.onShow.call(page);
  assert.deepEqual(calls[2].data, { limit: 5, skip: 0 });
  calls[1].reply({ success: true, posts: [post('stale')] });
  await stale;
  assert.deepEqual(ids(page.likedPosts), []);
  calls[2].reply({ success: true, posts: [post('b')], hasMore: false, nextCursor: null });
  await refresh;
  assert.deepEqual(ids(page.likedPosts), ['b']);
  changed({ postId: 'b', isLiked: false });
  assert.deepEqual(ids(page.likedPosts), []);
  component.onUnload.call(page);
  component.beforeUnmount.call(page);
  assert.equal(listeners.size, 0);
  changed({ postId: 'b', isLiked: true });
  assert.equal(calls.length, 3);
}

(async () => {
  await visibilityAndDuplicates();
  await betweenPages();
  await interactions();
  await legacyAndUnload();
  await detailChanges();
  await manyLikes();
  console.log('我的点赞离线回归通过（2368 赞、可见性、去重、游标、旧版、切号与重试）');
})().catch(error => { console.error(error); process.exitCode = 1; });
