// 手动完成读写请求，验证两种周刊详情共用的评论预览。无网络或真实账号操作。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@vue/compiler-sfc');

const component = path.resolve(__dirname, '../pages-content/components/weekly/WeeklyFeatureDetailView.vue');
const { descriptor, errors } = parse(fs.readFileSync(component, 'utf8'));
assert.deepEqual(errors, []);
assert.match(descriptor.template.content, /comment\.sending/);
assert.match(descriptor.template.content, /retryComment\(draft\)/);

const requests = [];
const uploads = [];
const dialogs = [];
const counts = [];
let user = 'reader';
const page = {};
const pause = (queue, data) => new Promise((resolve, reject) => queue.push({ data, resolve, reject }));
const previews = [];
const details = [];
const context = {
  PoemStack: {}, WeeklyFeatureActionBar: {}, WeeklyShareCardModal: {}, FolderSelector: {},
  getCurrentUserId: () => user,
  getCurrentUser: () => ({ avatarUrl: 'avatar', nickName: '读者' }),
  getCurrentPages: () => [page],
  validateCommentInput: () => ({ isValid: true }),
  getThemeMode: () => 'light', getThemeVars: () => ({}),
  submitComment: data => pause(requests, data),
  getWeeklyCommentPreviews: ids => pause(previews, Array.from(ids)),
  getComments: () => assert.fail('不应回退到详情'),
  getPostDetail: id => pause(details, id),
  uploadFile: (_cloudPath, local) => pause(uploads, local),
  emitCommentCountChanged: ({ postId, commentCount }) => counts.push([postId, commentCount]),
  uni: { showModal: options => dialogs.push(options.title) },
  console
};
const script = descriptor.script.content.replace(/^import .*$/gm, '').replace('export default', 'const component =');
const view = vm.runInNewContext(script + '\ncomponent', context);
const state = {
  ...view.data(), ...view.methods,
  detail: { posts: [{ postId: 'a', comments: 3, isAnonymous: false }, { postId: 'b', isAnonymous: 'true' }, { postId: 'c' }] }
};
for (const [name, get] of Object.entries(view.computed)) Object.defineProperty(state, name, { get });
const ids = () => Array.from(state.selectedPostComments, item => item._id);
const flush = () => new Promise(resolve => setImmediate(resolve));
function send(text, images = []) {
  state.openCommentComposer();
  state.commentImages = images;
  state.onCommentInput({ detail: { value: text } });
  return state.onSubmitComment();
}

async function checkBatching() {
  const list = { ...view.data(), ...view.methods,
    detail: { posts: Array.from({ length: 10 }, (_, i) => ({ postId: 'p' + i })) } };
  for (const [name, get] of Object.entries(view.computed)) Object.defineProperty(list, name, { get });
  const calls = [];
  const rows = ids => ids.map(postId => ({ postId, comments: [], commentCount: 0 }));
  context.getWeeklyCommentPreviews = async ids => { calls.push([...ids]); return rows(ids); };
  await Promise.all([list.loadCommentPreviews(), list.ensureCommentPreview(list.selectedPost)]);
  assert.deepEqual(calls, [['p0', 'p1', 'p2']]);
  for (let i = 0; i < 10; i++) {
    list.shiftTopCard(1);
    await list.ensureCommentPreview(list.selectedPost);
  }
  assert.deepEqual(calls.slice(1), [['p3','p4','p5'], ['p6','p7','p8'], ['p9']]);
  const delayed = [];
  context.getWeeklyCommentPreviews = ids => pause(delayed, [...ids]);
  const initial = list.loadCommentPreviews();
  for (let i = 0; i < 5; i++) {
    list.shiftTopCard(1);
    await list.ensureCommentPreview(list.selectedPost);
  }
  assert.equal(delayed.length, 1);
  delayed[0].resolve(rows(delayed[0].data));
  await initial;
  assert.deepEqual(delayed[1].data, ['p5','p6','p7']);
  user = 'next';
  const switched = list.loadCommentPreviews();
  delayed[1].resolve([{ postId: 'p5', comments: [{ _id: 'old' }] }]);
  await flush();
  assert.deepEqual(Object.keys(list.commentsByPostId), []);
  delayed[2].reject(new Error('offline'));
  await switched;
  assert.equal(list.commentRetryId, 'p5');
  const retried = list.ensureCommentPreview(list.selectedPost);
  delayed[3].resolve(rows(delayed[3].data));
  await retried;
  assert.equal(list.commentRetryId, '');
  const previousIssue = list.loadCommentPreviews();
  list.detail = { posts: [{ postId: 'next-issue' }] };
  const nextIssue = list.loadCommentPreviews();
  delayed[4].resolve(rows(delayed[4].data));
  await previousIssue;
  assert.deepEqual(Object.keys(list.commentsByPostId), []);
  delayed[5].resolve(rows(delayed[5].data));
  await nextIssue;
  assert.deepEqual(Object.keys(list.commentsByPostId), ['next-issue']);
  const singles = [];
  context.getWeeklyCommentPreviews = async () => null;
  context.getComments = async id => { singles.push(id); return { comments: [], commentCount: 0 }; };
  await list.loadCommentPreviews();
  assert.deepEqual(singles, ['next-issue']);
}

async function main() {
  const firstLoad = state.ensureCommentPreview(state.selectedPost);
  const first = send('先发');
  assert.equal(state.isInputExpanded, false);
  assert.equal(state.newComment, '');
  assert.equal(state.selectedPostComments[0].sending, true);
  assert.equal(state.selectedPostComments[0].content, '先发');
  state.onSubmitComment();
  const second = send('后发');
  await flush();
  assert.equal(requests.length, 2, '重复点击不得重复发送');
  assert.equal(counts.length, 0);
  requests[1].resolve({ success: true, comment: { _id: 'second', content: '后发' } });
  await second;
  assert.equal(ids()[0], 'second', '服务器乱序返回不改变本次发送顺序');
  requests[0].resolve({ success: true, comment: { _id: 'first', content: '先发' } });
  await first;
  previews[0].resolve([{ postId: 'a', comments: [{ _id: 'old', content: '早期评论' }], commentCount: 3 }]);
  await firstLoad;
  assert.deepEqual(ids(), ['second', 'first', 'old']);
  assert.deepEqual(counts, [['a', 4], ['a', 5]]);
  assert.equal(previews.length, 1, '使用发布回包替换临时记录，无需二次请求');

  const photo = send('', [{ previewUrl: 'local' }]);
  assert.equal(state.selectedPostComments[0].imageUrls[0], 'local');
  assert.equal(uploads[0].data, 'local');
  uploads[0].reject(new Error('上传失败'));
  await photo;
  assert.deepEqual(ids(), ['second', 'first', 'old']);
  assert.equal(requests.length, 2);
  const failed = state.failedCommentDrafts[0];
  const retry = state.retryComment(failed);
  state.retryComment(failed);
  assert.equal(uploads.length, 2, '重试连点只发送一次');
  uploads[1].resolve('cloud://photo');
  await flush();
  assert.equal(requests[2].data.images[0].url, 'cloud://photo');
  state.openCommentComposer();
  state.onCommentInput({ detail: { value: '下一条草稿' } });
  requests[2].reject({ result: { reviewQueued: true } });
  await retry;
  assert.deepEqual(dialogs, ['已提交审核']);
  assert.equal(state.newComment, '下一条草稿');
  assert.equal(state.isInputExpanded, true);
  assert.equal(state.failedCommentDrafts.length, 0);
  assert.deepEqual(ids(), ['second', 'first', 'old']);
  assert.equal(counts.length, 2);

  const pending = state.onSubmitComment();
  state.shiftTopCard(1);
  assert.deepEqual(ids(), []);
  const secondLoad = state.ensureCommentPreview(state.selectedPost);
  const anonymous = send('不署名');
  assert.equal(state.selectedPostComments[0].authorAvatar, '');
  assert.equal(state.selectedPostComments[0]._openid, '');
  await flush();
  assert.equal(requests[4].data.isAnonymous, true);
  previews[1].resolve([{ postId: 'b', comments: [{ _id: 'anonymous', content: '不署名' }], commentCount: 1 }]);
  await secondLoad;
  assert.equal(ids().length, 1, '读请求提前读到待确认评论时不重复显示');
  assert.equal(state.selectedPostComments[0].sending, true);
  requests[3].reject(new Error('网络异常'));
  requests[4].resolve({ success: true, commentId: 'anonymous' });
  await Promise.all([pending, anonymous]);
  assert.deepEqual(ids(), ['anonymous']);
  assert.equal(state.failedCommentDrafts.length, 0);
  state.shiftTopCard(-1);
  assert.deepEqual(ids(), ['second', 'first', 'old']);
  assert.equal(state.failedCommentDrafts[0].content, '下一条草稿');
  const resend = state.retryComment(state.failedCommentDrafts[0]);
  await flush();
  requests[5].resolve({ success: true, comment: { _id: 'sent', content: '下一条草稿' } });
  await resend;
  assert.deepEqual(ids(), ['sent', 'second', 'first']);
  assert.deepEqual(counts, [['a', 4], ['a', 5], ['b', 1], ['a', 6]]);

  state.shiftTopCard(-1);
  const unknown = send('旧快照没有匿名标记');
  assert.equal(state.selectedPostComments[0].authorAvatar, '');
  await flush();
  assert.equal(requests.length, 6, '原帖信息尚未确认时不能实名发送');
  assert.equal(details[0].data, 'c');
  details[0].resolve({ post: { _id: 'c', isAnonymous: true } });
  await flush();
  assert.equal(requests[6].data.isAnonymous, true);
  requests[6].resolve({ success: true, commentId: 'confirmed' });
  await unknown;
  state.shiftTopCard(1);
  const late = send('旧用户', [{ previewUrl: 'private' }]);
  user = 'other';
  uploads[2].resolve('cloud://other');
  await late;
  assert.equal(requests.length, 7, '切换账号后不以新账号提交旧图片');
  assert.equal(state.commentDrafts.length, 0);
  await checkBatching();
  console.log('PASS 周刊即时评论、乱序回包、预览去重、图片、失败重试、审核、账号与作品隔离');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
