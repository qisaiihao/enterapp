const assert = require('node:assert/strict');
const { load, fakeTime, deferred, drain } = require('./test-splash-startup.cjs');

function fixture() {
  const time = fakeTime();
  const calls = [];
  let viewer = 'reader';
  const globals = {
    ...time.globals, getOpenid: () => viewer, uni: { showToast() {} },
    cacheManager: load('cache/core/manager.js', time.globals),
    ...load('utils/postNormalizer.js', load('utils/defaultAvatar.js')),
    ...load('utils/commentUtils.js', { getLikeIcon: () => 'seed', formatRelativeTime: () => '' }),
    likeIcon: { getLikeIcon: () => 'seed' },
    ...load('api-cache/_shared/cloud-wrapper.js', {
      cloudCall(name, data) {
        const task = deferred();
        calls.push({ name, data, ...task });
        return task.promise;
      }
    })
  };
  const previews = load('api-cache/detail-preview.js', globals, [
    'stagePostPreview', 'takePostPreview', 'peekCommentPreview', 'pendingCommentPreview', 'beginCommentRefresh',
    'invalidateDetailPreview', 'invalidateCommentPreview', 'prefetchVisibleComments'
  ]);
  Object.assign(globals, previews);
  Object.assign(globals, load('api-cache/post.js', globals));
  Object.assign(globals, load('api-cache/comment.js', globals));
  const media = deferred();
  const { methods } = load('mixins/detailLoading.js', {
    ...globals, Date: class extends Date { static now() { return time.now(); } }, hydrateTempUrls: () => media.promise
  });
  function open(post, stage = true) {
    const vm = {
      ...methods, comments: [], isLoading: true, post: null, formatTime: () => '',
      setData(x) { Object.assign(this, x); }, prepareFollowState() { this.verified = true; }
    };
    if (stage) previews.stagePostPreview(post);
    vm.task = vm.loadPostDetail(post._id);
    return vm;
  }
  return { ...globals, time, calls, open, media, account: id => { viewer = id; },
    requests: name => calls.filter(c => c.name === name) };
}

const post = { _id: 'p', _openid: 'owner', authorName: '作者', content: '列表', commentCount: 4, isVoted: false };
const row = { _id: 'c', content: '首评', replies: [] };
const preview = { success: true, previews: [{ postId: 'p', comments: [row], commentCount: 4 }] };
const full = { success: true, comments: [{ ...row, replies: [{ _id: 'r', content: '回复' }] }], commentCount: 2 };

async function firstOpen() {
  const f = fixture();
  const warm = f.prefetchVisibleComments([post]);
  const vm = f.open(post);
  assert.equal(vm.post.content, '列表');
  assert.equal(vm.isLoading, false);
  assert.equal(vm.verified, undefined);
  await drain();
  assert.deepEqual(f.calls.map(c => c.name).sort(), ['getComments', 'getComments', 'getPostDetail']);
  f.calls[0].resolve(preview);
  await warm;
  await f.time.tick(350);
  assert.equal(vm.comments[0].content, '首评', '点击后才返回的首评也能及时显示');
  assert.equal(vm.showLoadSkeleton, false);
  vm._detailLoad.voteChanged = true;
  vm.post.isVoted = true;
  vm._detailLoad.changedLikes.add('c');
  Object.assign(vm.comments[0], { showAllReplies: true, liked: true, likes: 1 });
  f.requests('getComments')[1].resolve(full);
  await drain();
  assert.equal(vm.comments[0].replies[0].content, '回复');
  assert.equal(vm.comments[0].liked, true);
  assert.equal(vm.comments[0].showAllReplies, true);
  f.requests('getPostDetail')[0].resolve({ success: true, post: { ...post, content: '详情' } });
  await vm.task;
  assert.equal(vm.post.content, '详情', '换链尚未结束也能看到新正文');
  assert.equal(vm.post.isVoted, true);
  assert.equal(vm.commentCount, 2, '迟到的详情不能覆盖评论计数');
  assert.equal(vm.verified, true);
  const reopen = f.open({ ...post, isVoted: true });
  assert.equal(reopen.comments[0].replies.length, 1);
  await reopen.task;
  assert.equal(reopen.post.isVoted, true);
  assert.equal(f.requests('getPostDetail').length, 1);
  f.requests('getComments')[2].resolve({ success: false, code: 'POST_HIDDEN' });
  await drain();
  assert.equal(reopen.post, null);
  assert.equal(reopen.comments.length, 0);
  assert.equal(f.peekCommentPreview(post), undefined);
}

async function coldAndPrivate() {
  const f = fixture();
  const restricted = { ...post, visibility: 'society' };
  const vm = f.open(restricted);
  await f.time.tick(179);
  assert.equal(vm.post, null);
  assert.equal(vm.showLoadSkeleton, false);
  await f.time.tick(1);
  assert.equal(vm.showLoadSkeleton, true);
  f.requests('getComments')[0].resolve(full);
  await drain();
  assert.equal(vm.comments.length, 0);
  f.requests('getPostDetail')[0].resolve({ success: false, code: 'POST_HIDDEN' });
  await vm.task;
  assert.equal(vm.post, null);
  assert.equal(f.peekCommentPreview(post), undefined);
  const empty = f.open({ ...post, commentCount: 0 });
  assert.equal(empty.isCommentLoading, false);
  await drain();
  f.requests('getComments')[1].reject(new Error('offline'));
  f.requests('getPostDetail')[1].reject(new Error('offline'));
  await drain();
  assert.equal(empty.post.content, '列表');
  assert.equal(empty.commentLoadFailed, true);
  const retry = empty._detailLoad.readDetail();
  await drain();
  assert.equal(f.requests('getPostDetail').length, 3, '首屏断网保留预览时，评论可以重新核实匿名状态');
  f.requests('getPostDetail')[2].resolve({ success: true, post });
  assert.equal((await retry).post._id, 'p');
  assert.equal(empty._detailLoad.readDetail(), retry, '同页确认后不重复读取');
  empty.getComments('p');
  empty.cancelDetailLoad();
  f.requests('getComments')[2].resolve(full);
  await f.time.tick(200);
  assert.equal(empty.comments.length, 0);
  assert.equal(f.time.pending(), 0);
}

async function isolation() {
  const f = fixture();
  const first = f.open(post);
  await drain();
  f.requests('getPostDetail')[0].resolve({ success: true, post });
  f.requests('getComments')[0].resolve(full);
  await first.task;
  const anonymous = f.open({ ...post, isAnonymous: true });
  await drain();
  assert.equal(anonymous.post.authorName, '匿名用户');
  assert.equal(anonymous.comments.length, 0);
  assert.equal(f.requests('getPostDetail').length, 2, '实名旧缓存必须重新校验');
  f.requests('getPostDetail')[1].resolve({ success: true, post });
  await anonymous.task;
  assert.equal(anonymous.post.authorName, '匿名用户');
  f.stagePostPreview(post);
  const save = f.beginCommentRefresh('p');
  f.account('other');
  save(post, full);
  assert.equal(f.takePostPreview('p'), undefined);
  assert.equal(f.peekCommentPreview(post), undefined);
}

async function boundedPrefetch() {
  const f = fixture();
  const skip = [{ ...post, isHidden: true }, { ...post, visibility: 'scheduled' },
    { ...post, commentCount: 0 }, { ...post, auditStatus: 'pending' }];
  await f.prefetchVisibleComments(skip);
  assert.equal(f.calls.length, 0);
  const warm = f.prefetchVisibleComments([post, post, ...['a', 'b', 'c'].map(_id => ({ ...post, _id }))]);
  await f.prefetchVisibleComments([post]);
  assert.deepEqual(Array.from(f.calls[0].data.previewPostIds), ['p', 'a', 'b']);
  const save = f.beginCommentRefresh('p');
  save(post, full);
  f.calls[0].resolve(preview);
  await warm;
  assert.equal(f.peekCommentPreview(post).comments[0].replies.length, 1);
  for (const id of ['a', 'b', 'c', 'd']) {
    await f.time.tick(3000);
    const run = f.prefetchVisibleComments([{ ...post, _id: 'next-' + id }]);
    f.calls.at(-1).resolve({ success: true, previews: [] });
    await run;
  }
  assert.equal(f.calls.length, 4);
  await f.time.tick(60001);
  assert.equal(f.peekCommentPreview(post), undefined);
  const oldServer = f.prefetchVisibleComments([post]);
  f.calls.at(-1).resolve({ success: false, message: 'Post ID is required.' });
  await oldServer;
  await f.time.tick(60000);
  await f.prefetchVisibleComments([post]);
  assert.equal(f.calls.length, 5, '旧后端不支持预览时暂停重试');
}

async function paginateReplies() {
  const f = fixture();
  const vm = f.open(post);
  await drain();
  const page = () => f.requests('getComments').at(-1);
  assert.equal(page().data.pageSize, 30);
  const nextCursor = { postId: 'p', id: 'd', createTime: 2 };
  const first = { success: true, comments: [{ ...row, createTime: 1 }], hasMore: true, nextCursor,
    detachedReplies: [{ _id: 'd', parentId: 'e', createTime: 2 }], commentCount: 5 };
  page().resolve(first);
  f.requests('getPostDetail')[0].resolve({ success: true, post });
  await vm.task;
  await drain();
  assert.equal(vm.hasMoreComments, true);
  Object.assign(vm.comments[0], { showAllReplies: true, liked: true });
  const attempt = vm.loadMoreComments();
  await vm.loadMoreComments();
  assert.equal(f.requests('getComments').length, 2);
  assert.deepEqual(page().data.cursor, nextCursor);
  page().reject(new Error('offline'));
  await attempt;
  assert.equal(vm.moreCommentsFailed, true);
  assert.equal(vm.comments.length, 1);
  const retry = vm.loadMoreComments();
  assert.deepEqual(page().data.cursor, nextCursor);
  const r = { _id: 'r', parentId: 'c', createTime: 3 };
  page().resolve({ success: true, comments: [{ _id: 'e', replies: [], createTime: 2 }],
    detachedReplies: [r, r], hasMore: false, nextCursor: null, commentCount: 4 });
  await retry;
  assert.deepEqual(Array.from(vm.comments, group => Array.from(group.replies, item => item._id)), [['r'], ['d']]);
  assert.ok(vm.comments[0].showAllReplies && vm.comments[0].liked);
  assert.equal(vm.commentCount, 4);
  assert.equal(vm.hasMoreComments, false);
  assert.equal(vm.moreCommentsFailed, false);
  assert.equal(f.peekCommentPreview(post).comments.length, 1, '仅缓存首屏');
  await vm.loadMoreComments();
  assert.equal(f.requests('getComments').length, 3);

  const refresh = vm.getComments('p');
  page().resolve(first);
  await refresh;
  const more = vm.loadMoreComments();
  page().resolve({ success: false, code: 'POST_HIDDEN' });
  await more;
  assert.equal(vm.post, null);
  assert.equal(vm.comments.length, 0);
  assert.equal(f.peekCommentPreview(post), undefined);
}

async function mutations() {
  for (const action of ['deleteComment', 'submitComment', 'likeComment']) {
    const f = fixture();
    const late = f.beginCommentRefresh('p');
    const task = action === 'submitComment' ? f.submitComment({ postId: 'p', content: '新' }) : f[action]('c', 'p');
    f.calls[0].resolve({ success: true });
    await task;
    late(post, full);
    assert.equal(f.peekCommentPreview(post), undefined);
  }
}

async function anonymityDuringPage() {
  const f = fixture();
  const vm = f.open(post);
  await drain();
  f.requests('getPostDetail')[0].resolve({ success: true, post });
  f.requests('getComments')[0].resolve({ ...full, postIsAnonymous: false, hasMore: true,
    nextCursor: { postId: 'p', id: 'r', createTime: 1 } });
  await vm.task;
  await drain();
  assert.equal(vm.comments.length, 1);
  const more = vm.loadMoreComments();
  f.requests('getComments')[1].resolve({ success: true, comments: [], postIsAnonymous: true, hasMore: false });
  await more;
  assert.equal(vm.post, null);
  assert.equal(vm.comments.length, 0);
  assert.equal(f.peekCommentPreview(post), undefined);
}

(async () => {
  for (const test of [firstOpen, coldAndPrivate, isolation, boundedPrefetch, paginateReplies, anonymityDuringPage, mutations]) {
    await test();
    console.log('PASS detail loading:', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
