// 用真实的页面方法、详情加载和评论 API，逐个放行请求，无线上读写。
const assert = require('node:assert/strict');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

const row = (_id, replies = []) => ({ _id, content: _id, canDelete: true, replies });
const ids = rows => Array.from(rows, item => item._id);

function fixture({ initial = [row('a'), row('b')], count = initial.length, anonymous = false, partial = false } = {}) {
  const calls = [], dialogs = [], notices = [], counts = [], uploads = [], saved = [];
  let user = 'reader';
  const globals = {
    ...load('utils/commentUtils.js', { getLikeIcon: () => 'seed', formatRelativeTime: () => '刚刚' }),
    getApp: () => ({}), getOpenid: () => user, getCurrentUserId: () => user,
    getCurrentUser: () => ({ nickName: 'reader-name', avatarUrl: 'secret-avatar' }),
    emitCommentCountChanged: data => counts.push(data.commentCount),
    beginCommentRefresh: () => (_, data) => saved.push(data),
    invalidatePostDetail() {}, invalidateCommentPreview() {}, clearTimeout() {}, likeIcon: { getLikeIcon: () => 'seed' },
    uni: { showModal: modal => dialogs.push(modal), showToast: toast => notices.push(toast.title) },
    uploadFile(path, file) {
      const request = deferred();
      uploads.push({ file, ...request });
      return request.promise;
    },
    ...load('api-cache/_shared/cloud-wrapper.js', {
      cloudCall(name, data) {
        const task = deferred();
        calls.push({ name, data, ...task });
        return task.promise;
      }
    })
  };
  Object.assign(globals, load('api-cache/comment.js', globals));
  const actions = load('mixins/commentActions.js', globals);
  const detail = load('mixins/detailLoading.js', globals);
  const page = load('pages/post-detail/post-detail.vue', globals);
  const vm = {
    ...page.data(), ...page.methods, ...detail.methods, ...actions.methods,
    _detailLoad: { id: 'p', user, full: !partial, confirmed: true, revision: 0, changedLikes: new Set(),
      readDetail: async () => ({ post: { _id: 'p', isAnonymous: anonymous } }) },
    post: { _id: 'p', isAnonymous: anonymous }, comments: initial, commentCount: count, isCommentLoading: partial,
    setData(patch, callback) { Object.assign(this, patch); callback?.(); }
  };
  Object.defineProperty(vm, 'visibleComments', { get: actions.computed.visibleComments });
  function send(content, parentId = null, images = []) {
    Object.assign(vm, { newComment: content, commentImages: images, isInputExpanded: true,
      replyToComment: parentId, replyToAuthor: parentId ? '作者' : '' });
    vm.updateSubmitState();
    return vm.onSubmitComment();
  }
  function remove(commentId, parentId = null, confirm = true) {
    vm.handleCommentDelete({ commentId, parentId });
    const modal = dialogs.pop();
    assert.equal(modal.title, '删除评论');
    return modal.success({ confirm });
  }
  return { vm, calls, dialogs, notices, counts, uploads, saved, send, remove, actions, account: next => { user = next; } };
}

async function concurrent() {
  const { vm, send, calls, counts, remove, notices } = fixture();
  remove('a', null, false);
  assert.deepEqual(ids(vm.visibleComments), ['a', 'b']);
  const first = send('第一条');
  vm.onSubmitComment();
  const second = send('第二条');
  const deletion = remove('a');
  assert.equal(vm.commentCount, 3);
  assert.equal(vm.isInputExpanded, false);
  assert.deepEqual(Array.from(vm.visibleComments, c => c.content), ['b', '第一条', '第二条']);
  await drain();
  assert.equal(calls.length, 3);
  assert.deepEqual(counts, [], '待确认的数量不广播');
  const adds = calls.filter(c => c.name === 'addComment');
  adds[1].resolve({ success: true, comment: row('second') });
  await second;
  calls.find(c => c.name === 'deleteComment').reject(new Error('offline'));
  await deletion;
  adds[0].resolve({ success: true, commentId: 'first' });
  await first;
  assert.deepEqual(ids(vm.visibleComments), ['a', 'b', 'first', 'second']);
  assert.deepEqual(notices, ['删除失败']);
  assert.equal(vm.commentCount, 4);
  assert.deepEqual(counts, [3, 4]);
  assert.equal(calls.length, 3, '完整列表无需提交后重读');
}

async function nestedWrites() {
  const { vm, send, remove, calls, counts } = fixture({
    initial: [row('parent', [row('r1'), row('r2'), row('r3')]), row('b')], count: 5
  });
  const reply = send('第四条回复', 'parent');
  assert.equal(vm.visibleComments[0].showAllReplies, true);
  const child = remove('r1', 'parent');
  const parent = remove('parent');
  assert.equal(vm.commentCount, 1);
  assert.deepEqual(ids(vm.visibleComments), ['b']);
  await drain();
  assert.equal(calls.length, 2, '级联删除先等同楼正在提交的回复');
  calls.find(c => c.name === 'addComment').resolve({ success: true, comment: row('r4') });
  calls.find(c => c.data.commentId === 'r1').resolve({ success: true, deletedCount: 1 });
  await Promise.all([reply, child]);
  await drain();
  assert.equal(vm.commentCount, 1);
  assert.equal(calls[2].data.commentId, 'parent');
  calls[2].resolve({ success: false });
  await parent;
  assert.deepEqual(ids(vm.visibleComments[0].replies), ['r2', 'r3', 'r4']);
  assert.equal(vm.commentCount, 5);
  const retry = remove('parent');
  assert.equal(vm.commentCount, 1);
  await drain();
  calls[3].resolve({ success: true, deletedCount: 4 });
  await retry;
  assert.equal(counts.at(-1), 1);
  assert.deepEqual(ids(vm.comments), ['b']);
}

async function mediaAndReview() {
  const { vm, send, calls, counts, dialogs, uploads } = fixture({ anonymous: true });
  const photo = { previewUrl: 'preview.jpg', originalPath: 'local.jpg' };
  const task = send('  回复内容  ', 'a', [photo]);
  const pending = vm.visibleComments[0].replies[0];
  assert.equal(pending.authorName, '匿名用户');
  assert.equal(pending.replyToAuthorName, '匿名用户');
  assert.equal(pending.imageUrls[0], 'preview.jpg');
  assert.doesNotMatch(JSON.stringify(pending), /secret-avatar|reader/);
  assert.equal(calls.length, 0);
  uploads[0].reject(new Error('offline'));
  await task;
  assert.equal(vm.newComment, '  回复内容  ');
  assert.equal(vm.replyToComment, 'a');
  assert.equal(vm.commentImages[0], photo);
  assert.equal(vm.visibleComments[0].replies.length, 0);
  const retry = vm.onSubmitComment();
  uploads[1].resolve('cloud://image');
  await drain();
  assert.equal(calls[0].data.imageUrls[0], 'cloud://image');
  assert.equal(calls[0].data.isAnonymous, true);
  vm.newComment = '另一条草稿';
  calls[0].resolve({ success: false, reviewQueued: true });
  await retry;
  assert.equal(dialogs[0].title, '已提交审核');
  assert.equal(vm.newComment, '另一条草稿');
  assert.equal(vm.failedComments.length, 0);
  assert.equal(vm.commentCount, 2);
  assert.deepEqual(counts, []);
}

async function retryAfterLostResponse() {
  const { vm, send, calls, uploads } = fixture();
  const first = send('丢失响应', null, [{ originalPath: 'photo.jpg', previewUrl: 'photo.jpg' }]);
  uploads[0].resolve('cloud://photo');
  await drain();
  const key = calls[0].data.requestId;
  assert.ok(key);
  calls[0].reject(new Error('lost response'));
  await first;
  const retry = vm.onSubmitComment();
  await drain();
  assert.equal(uploads.length, 1);
  assert.equal(calls[1].data.requestId, key);
  assert.equal(calls[1].data.retry, true);
  calls[1].resolve({ success: true, replayed: true, comment: row('confirmed') });
  await retry;
  assert.equal(vm.commentCount, 3);
  const second = send('相同内容');
  await drain();
  calls[2].reject(new Error('lost response'));
  await second;
  const edited = send('修改后重新提交');
  await drain();
  assert.notEqual(calls[2].data.requestId, calls[3].data.requestId);
  calls[3].resolve({ success: true, comment: row('edited') });
  await edited;
}

async function previewRace() {
  const { vm, calls, saved, remove, counts } = fixture({ initial: [row('a')], count: 5, partial: true });
  const old = vm.getComments('p');
  const deletion = remove('a');
  assert.equal(vm.isCommentLoading, false);
  assert.equal(vm.commentCount, 4);
  calls[0].resolve({ success: true, comments: [row('a')], commentCount: 5 });
  await old;
  assert.equal(vm.visibleComments.length, 0);
  assert.equal(saved.length, 0);
  calls[1].resolve({ success: true, deletedCount: 4 });
  await deletion;
  assert.equal(vm.commentCount, 1, '按云端删除的实际回复数量修正');
  assert.deepEqual(counts, [1]);
  assert.equal(calls[2].name, 'getComments');
  calls[2].resolve({ success: true, comments: [row('b')], commentCount: 1 });
  await drain();
  assert.deepEqual(ids(vm.visibleComments), ['b']);
  assert.equal(saved.length, 1);
}

async function isolation() {
  const a = fixture();
  const upload = a.send('私有图片', null, [{ previewUrl: 'local.jpg' }]);
  a.account('other');
  a.uploads[0].resolve('cloud://file');
  await upload;
  assert.equal(a.calls.length, 0);
  const b = fixture();
  b.vm.quickCommentText = '快捷评论';
  b.vm.onQuickCommentSubmit();
  assert.equal(b.vm.visibleComments[2].content, '快捷评论');
  await drain();
  b.vm.cancelDetailLoad();
  b.calls[0].resolve({ success: false, reviewQueued: true });
  await drain();
  assert.deepEqual(b.dialogs, []);
  const c = fixture({ partial: true });
  const pending = c.vm.getComments('p');
  const send = c.send('新的评论');
  c.calls[0].resolve({ success: false, code: 'POST_HIDDEN' });
  await pending;
  assert.equal(c.vm.post, null, '即使在乐观操作中，明确的权限拒绝仍需清空页面');
  await send;
  assert.equal(c.calls.length, 1, '权限拒绝后不再提交本地评论');
  assert.equal(c.vm.comments.length, 0);
  assert.deepEqual(c.notices, ['该作品目前不可见']);
}

async function lateFeedback() {
  const a = fixture();
  const task = a.send('审核中');
  a.actions.onHide.call(a.vm);
  await drain();
  a.calls[0].resolve({ success: false, reviewQueued: true });
  await task;
  assert.equal(a.dialogs.length, 0, '不在其他页面显示审核结果');
  a.actions.onShow.call(a.vm);
  assert.equal(a.dialogs[0].title, '已提交审核');
  assert.equal(a.vm.commentCount, 2);
  const b = fixture();
  const reply = b.send('失败的回复', 'a');
  const deletion = b.remove('a');
  await drain();
  b.calls[0].reject(new Error('offline'));
  await reply;
  await drain();
  b.calls[1].resolve({ success: true, deletedCount: 1 });
  await deletion;
  assert.equal(b.vm.replyToComment, null);
  assert.equal(b.vm.newComment, '失败的回复');
  assert.equal(b.calls.length, 2, '不得自动将回复改为顶层评论提交');
  assert.match(b.notices.at(-1), /原评论已删除/);
}

async function sendBeforeFirstPage() {
  for (const parent of [null, 'a']) {
    const { vm, calls, send } = fixture({ partial: true, initial: [row('a')], count: 40 });
    const pending = send('最新发言', parent);
    await drain();
    const saved = { ...row('new'), parentId: parent, createTime: 99 };
    calls[0].resolve({ success: true, comment: saved });
    await pending;
    calls[1].resolve({ success: true, comments: [{ ...row('a'), createTime: 1 }], hasMore: true,
      nextCursor: { postId: 'p', id: 'a', createTime: 1 }, commentCount: 41 });
    await drain();
    const list = () => ids(parent ? vm.comments[0].replies : vm.comments);
    assert.ok(list().includes('new'));
    const more = vm.loadMoreComments();
    calls[2].resolve({ success: true, comments: parent ? [] : [saved], detachedReplies: parent ? [saved] : [],
      hasMore: false, commentCount: 41 });
    await more;
    assert.equal(list().filter(id => id === 'new').length, 1);
  }
}

async function likeOnce() {
  const { vm, calls } = fixture();
  const tap = () => vm.toggleLikeComment({ currentTarget: { dataset: { commentId: 'a' } } });
  const first = tap();
  tap();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.isLiked, true);
  calls[0].resolve({ success: true, likes: 1 });
  await first;
  assert.equal(vm.comments[0].liked, true);
  const unlike = tap();
  assert.equal(calls[1].data.isLiked, false);
  calls[1].reject(new Error('offline'));
  await unlike;
  assert.equal(vm.comments[0].liked, true);
  assert.equal(vm.comments[0].likes, 1);
  const retry = tap();
  calls[2].resolve({ success: true, likes: 0 });
  await retry;
  assert.equal(vm.comments[0].liked, false);
}

async function writeDuringPage() {
  const { vm, calls, send } = fixture();
  const first = vm.getComments('p');
  const nextCursor = { postId: 'p', id: 'a', createTime: 1 };
  calls[0].resolve({ success: true, comments: [{ ...row('a'), createTime: 1 }], hasMore: true, nextCursor, commentCount: 2 });
  await first;
  const more = vm.loadMoreComments();
  const write = send('新评论');
  await drain();
  calls[1].resolve({ success: true, comments: [row('stale')], commentCount: 2 });
  await more;
  assert.equal(vm.comments[1].pending, true);
  const saved = { ...row('new'), createTime: 3 };
  calls[2].resolve({ success: true, comment: saved });
  await write;
  assert.deepEqual(calls[3].data.cursor, nextCursor);
  calls[3].resolve({ success: true, comments: [{ ...row('b'), createTime: 2 }, saved], hasMore: false, commentCount: 3 });
  await drain();
  assert.deepEqual(ids(vm.comments), ['a', 'b', 'new']);
  assert.equal(vm.loadingMoreComments, false);
  assert.equal(vm.commentCount, 3);
}

(async () => {
  for (const test of [concurrent, nestedWrites, mediaAndReview, retryAfterLostResponse, previewRace, isolation, lateFeedback,
    sendBeforeFirstPage, writeDuringPage, likeOnce]) {
    await test();
    console.log('PASS optimistic comments:', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
