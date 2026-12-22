const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'comment-previews-test' });
const command = cloud.database().command;
const filename = path.resolve(__dirname, '../functions/getComments/index.js');
const localRequire = createRequire(filename);

function fixture() {
  const mem = memoryDb({
    posts: [
      { _id: 'p', _openid: 'author', visibility: 'public', commentCount: 5 },
      { _id: 'anon', _openid: '123456', realAuthorOpenid: 'secret', schemaVersion: 2, commentCount: 1 },
      { _id: 'empty', _openid: 'author', commentCount: 0 },
      { _id: 'hidden', _openid: 'author', isHidden: true },
      { _id: 'private', _openid: 'viewer', visibility: 'self' },
      { _id: 'society', _openid: 'author', visibility: 'society', visibilitySocietyId: 's' },
      { _id: 'scheduled', _openid: 'author', visibility: 'scheduled', hideAt: Date.now() + 60000 },
      { _id: 'pending', _openid: 'author', auditStatus: 'pending' },
      { _id: 'removed', _openid: 'author', isDeleted: true }
    ],
    comments: [
      { _id: 'c4', postId: 'p', _openid: 'author', createTime: 5, content: 'fourth' },
      { _id: 'c1', postId: 'p', _openid: 'viewer', createTime: 1, content: 'first', likes: 3,
        imageUrls: ['cloud://shared', 'https://external'], originalImageUrls: ['cloud://original'] },
      { _id: 'r1', postId: 'p', _openid: 'author', parentId: 'c1', replyToAuthorName: 'viewer', createTime: 2 },
      { _id: 'c2', postId: 'p', _openid: 'secret', parentId: null, createTime: 3,
        isAnonymous: true, authorName: 'secret', authorAvatar: 'cloud://secret', realAuthorOpenid: 'secret' },
      { _id: 'c3', postId: 'p', _openid: 'deleted', parentId: '', createTime: 4, authorDeleted: true },
      { _id: 'a1', postId: 'anon', _openid: 'secret', authorName: 'secret', replyToAuthorName: 'secret', createTime: 1 },
      { _id: 'removed1', postId: 'removed', _openid: 'secret', createTime: 1 },
      { _id: 'hidden1', postId: 'hidden', _openid: 'author', createTime: 1 }
    ],
    users: [
      { _openid: 'viewer', nickName: '读者', avatarUrl: 'cloud://shared' },
      { _openid: 'author', nickName: '作者', avatarUrl: 'https://author' },
      { _openid: 'secret', nickName: 'secret', avatarUrl: 'cloud://secret' }
    ],
    votes_log: [
      { _openid: 'viewer', type: 'comment', commentId: 'r1' },
      { _openid: 'viewer', type: 'comment', commentId: 'c1' },
      { _openid: 'viewer', type: 'post', commentId: 'c2' },
      { _openid: 'author', type: 'comment', commentId: 'c3' }
    ]
  }, command);
  const files = [];
  const sdk = {
    init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: sdk.viewer }),
    viewer: 'viewer',
    async getTempFileURL({ fileList }) {
      files.push([...fileList]);
      if (sdk.failMedia) throw Error('media unavailable');
      return { fileList: fileList.map(fileID => ({ fileID, tempFileURL: fileID.replace('cloud://', 'https://'), status: 0 })) };
    }
  };
  const sandbox = { exports: {}, console: { warn() {}, error: console.error },
    require: id => id === 'wx-server-sdk' ? sdk : localRequire(id) };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  return { ...mem, sdk, files, main: async event => structuredClone(await sandbox.exports.main(event)) };
}

async function checkPreviews() {
  const { main, calls, files } = fixture();
  // 内存数据库的 get 在记录调用后立即返回 Promise。下一轮微任务前应已发起两个查询。
  let parallel = false;
  const record = calls.push.bind(calls);
  calls.push = entry => {
    if (entry.name === 'users') queueMicrotask(() => { parallel = calls.some(call => call.name === 'votes_log'); });
    return record(entry);
  };
  const result = await main({ previewPostIds: ['anon', 'p', 'empty'], openid: 'author' });
  assert.equal(result.success, true);
  assert.equal(parallel, true, '查询点赞状态不应等待作者资料返回');
  assert.deepEqual(result.previews.map(row => [row.postId, row.commentCount]), [['anon', 1], ['p', 5], ['empty', 0]]);
  const [anonymous, regular, empty] = result.previews;
  assert.equal(anonymous.isAnonymous, true);
  assert.equal(regular.isAnonymous, false);
  assert.deepEqual(regular.comments.map(row => row._id), ['c1', 'c2', 'c3']);
  assert.ok(regular.comments.every(row => !row.replies.length));
  assert.deepEqual(empty.comments, []);
  const [one, two, three] = regular.comments;
  assert.equal(one.authorName, '读者');
  assert.equal(one.canDelete, true);
  assert.equal(one.liked, true);
  assert.equal(one.likes, 3);
  assert.equal(one.authorAvatar, 'https://shared');
  assert.deepEqual(one.imageUrls, ['https://shared', 'https://external']);
  assert.deepEqual(one.originalImageUrls, ['https://original']);
  assert.deepEqual(files, [['cloud://shared', 'cloud://original']]);
  assert.equal(three.authorName, '已注销用户');
  assert.equal(three.liked, false);
  for (const item of [two, anonymous.comments[0]]) {
    assert.equal(item._openid, '123456');
    assert.equal(item.authorName, '匿名用户');
    assert.equal(item.canDelete, false);
    assert.equal(item.liked, false);
  }
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.deepEqual(calls.map(row => row.name).sort(), ['posts', 'users', 'votes_log']);
  const lookup = calls.find(row => row.name === 'posts').stages.find(([op]) => op === 'lookup')[1];
  assert.equal(lookup.from, 'comments');
  assert.equal(lookup.pipeline.find(stage => stage.$limit).$limit, 3, '每篇独立取前三条顶层评论');
}

async function checkAccess() {
  const { main, sdk, calls } = fixture();
  for (const previewPostIds of [[], ['p', 'anon', 'empty', 'hidden'], [null], [{}], 'p']) {
    assert.equal((await main({ previewPostIds })).success, false);
  }
  assert.equal(calls.length, 0);
  for (const previewPostIds of [['private', 'society', 'scheduled'], ['hidden', 'pending', 'missing'], ['removed']]) {
    assert.deepEqual((await main({ previewPostIds })).previews, []);
  }
  assert.equal(calls.some(row => row.name === 'comments'), false);
  assert.equal((await main({ previewPostIds: ['p', 'p', 'hidden'] })).previews.length, 1);
  assert.equal((await main({ postId: 'hidden' })).code, 'POST_HIDDEN');
  assert.equal((await main({ postId: 'society' })).code, 'POST_HIDDEN');
  assert.equal((await main({ postId: 'missing' })).code, 'POST_NOT_FOUND');
  assert.equal((await main({ postId: 'removed' })).code, 'POST_NOT_FOUND');
  assert.equal((await main({ postId: 'private' })).success, true);
  const privateRead = await main({ postId: 'hidden', openid: 'author' });
  assert.equal(privateRead.code, 'POST_HIDDEN', '请求参数不能覆盖当前查看者身份');
  sdk.viewer = '';
  assert.equal((await main({ previewPostIds: ['p'] })).code, 'NO_OPENID');
  assert.equal((await main({ postId: 'hidden', openid: 'author' })).comments[0].canDelete, true);
}

async function checkFullComments() {
  const { main, sdk, tables } = fixture();
  const full = await main({ postId: 'p' });
  assert.equal(full.commentCount, 5);
  assert.deepEqual(full.comments.map(item => item._id), ['c1', 'c2', 'c3', 'c4']);
  const reply = full.comments[0].replies[0];
  assert.equal(reply._id, 'r1');
  assert.equal(reply.liked, true);
  assert.equal(reply.canDelete, false);
  assert.equal(reply.replyToAuthorName, 'viewer');
  assert.ok(!JSON.stringify(full).includes('secret'));
  assert.deepEqual(await main({ postId: 'empty' }), { success: true, comments: [], commentCount: 0 });
  tables.posts.find(post => post._id === 'p').commentCount = 200;
  assert.equal((await main({ postId: 'p' })).commentCount, 200);
  sdk.viewer = 'secret';
  const mine = await main({ postId: 'anon' });
  assert.equal(mine.comments[0].canDelete, true);
  assert.ok(!JSON.stringify(mine).includes('secret'));
  sdk.failMedia = true;
  assert.equal((await main({ postId: 'p' })).comments[0].content, 'first');
}

async function checkWeekly() {
  const { main, tables, files } = fixture();
  const preview = ids => main({ previewPostIds: ids, previewMode: 'weekly' });
  tables.posts[0].commentCount = 0;
  tables.comments.find(c => c._id === 'c3').content = 'third';
  tables.comments.find(c => c._id === 'a1').content = 'anonymous';
  tables.comments.push(
    { _id: 'photo', postId: 'p', _openid: 'author', createTime: 6, imageUrls: ['cloud://photo'] },
    { _id: 'blank', postId: 'p', _openid: 'author', createTime: 7, content: '   ' },
    { _id: 'reply', postId: 'p', _openid: 'viewer', createTime: 8, content: 'reply', parentId: 'c1' }
  );
  const result = await preview(['p', 'anon', 'empty']);
  assert.equal(result.previewMode, 'weekly');
  const [post, anon, empty] = result.previews;
  assert.equal(post.commentCount, 8);
  assert.deepEqual(post.comments.map(c => c._id), ['photo', 'c4', 'c3']);
  assert.deepEqual(files, [['cloud://photo']]);
  assert.equal(anon.isAnonymous, true);
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.deepEqual(empty.comments, []);
  assert.deepEqual((await preview(['hidden', 'society', 'private'])).previews, []);
  for (let i = 0; i < 110; i++) {
    tables.comments.push({ _id: 'm' + i, postId: 'p', _openid: 'viewer', createTime: 10 + i, content: 'post' });
  }
  tables.posts[0].commentCount = 118;
  const full = await main({ postId: 'p' });
  const [busy] = (await preview(['p'])).previews;
  assert.equal(busy.commentCount, full.commentCount);
  assert.deepEqual(busy.comments.map(c => c._id), full.comments.slice(-3).reverse().map(c => c._id));
  assert.equal(busy.comments[0].canDelete, true);
}

async function checkBusyThreads() {
  const { main, tables, calls } = fixture();
  for (let i = 0; i < 110; i++) {
    tables.comments.push({ _id: 'busy-' + i, postId: 'p', _openid: 'author', createTime: i + 10 });
  }
  const response = await main({ previewPostIds: ['p', 'anon'] });
  assert.deepEqual(response.previews.map(row => row.comments.length), [3, 1]);
  assert.equal(calls.filter(row => row.name === 'posts').length, 1);
  assert.equal(calls.filter(row => row.name === 'comments').length, 0);
  tables.posts.find(post => post._id === 'p').commentCount = 115;
  const full = await main({ postId: 'p' });
  assert.equal(full.comments.length, 99);
  assert.equal(full.comments[0].replies.length, 1);
  assert.equal(full.commentCount, 115);
}

(async () => {
  await checkPreviews();
  await checkAccess();
  await checkFullComments();
  await checkWeekly();
  await checkBusyThreads();
  console.log('PASS getComments batch previews, public access, anonymity, viewer state, media and full threads');
})().catch(error => { console.error(error); process.exitCode = 1; });
