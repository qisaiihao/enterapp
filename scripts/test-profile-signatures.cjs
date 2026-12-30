const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const { works } = require('../functions/societyManager/lib/public');

cloud.init({ env: 'test-profile-signatures' });
const plain = value => JSON.parse(JSON.stringify(value));
const legacy = {
  excerpt: { visible: false, size: 75, position: null },
  full: { visible: true, size: 80, position: { x: 0.4, y: 0.7 } }
};
const poem = { _openid: 'author', isPoem: true, isOriginal: true, content: '第一行', authorName: '作者',
  authorAvatar: '/a.png', authorSignature: '/old.png', signatureLayout: legacy, createTime: new Date(),
  commentCount: 0, auditStatus: 'approved' };
const snapshots = [{ postId: 'old', signatureLayout: legacy }, { postId: 'anonymous' }];
const mem = memoryDb({
  users: [{ _id: 'u', _openid: 'author', avatarUrl: '/a.png', signatureUrl: '/new.png' }],
  posts: [
    { ...poem, _id: 'old', joinedActivityId: 'activity' },
    { ...poem, _id: 'new', schemaVersion: 2, publishMode: 'poem', signatureLayout: null, authorSignature: '' },
    { ...poem, _id: 'joined', isPoem: false, joinedActivityId: 'activity' },
    { ...poem, _id: 'anonymous', isAnonymous: true },
    { ...poem, _id: 'repost', isOriginal: false }
  ],
  follows: [{ followerId: 'reader', followedId: 'author' }],
  portfolio_folders: [{ _id: 'collection', _openid: 'author' }],
  portfolio_items: [{ _id: 'item', _openid: 'author', folderId: 'collection', postId: 'old' }],
  societies: [{ _id: 's', status: 'active' }],
  society_publications: [{ societyId: 's', status: 'published', postId: 'old', authorId: 'author' }],
  weekly_issues: [{ _id: 'issue', status: 'published', featuredSnapshots: snapshots }],
  weekly_topics: [{ _id: 'topic', status: 'published', selectedSnapshots: snapshots }]
}, cloud.database().command);

function endpoint(name, viewer = 'reader') {
  const file = path.resolve(__dirname, '../functions', name, 'index.js');
  const local = createRequire(file);
  const sdk = {
    init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: viewer }),
    callFunction: async () => ({})
  };
  const scope = { Date, Buffer, process, exports: {}, global: {}, console: { log() {}, warn() {}, error() {} },
    require: key => key === 'wx-server-sdk' ? sdk : local(key) };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), scope, { filename: file });
  return event => scope.exports.main(event, {});
}

(async () => {
  const detail = endpoint('getPostDetail');
  const save = endpoint('updateUserProfile', 'author');
  const read = async postId => (await detail({ postId })).post;
  assert.deepEqual(plain((await read('old')).signatureLayout), legacy);
  assert.equal((await save({ signatureLayout: legacy })).code, 'INVALID_SIGNATURE_LAYOUT');
  assert.equal((await save({ signatureLayout: { full: {} } })).code, 'INVALID_SIGNATURE_LAYOUT');
  assert.equal((await endpoint('updateUserProfile')({ signatureLayout: { full: {}, excerpt: {} } })).code, 'USER_NOT_FOUND');

  const layout = {
    excerpt: { size: 25, visible: false, position: { x: 0, bottom: 0 } },
    full: { size: 150, visible: true, position: { x: 0.7, bottom: 42.5 } }
  };
  const result = await save({ signatureLayout: {
    excerpt: { size: 3, visible: false, position: { x: -1, bottom: -100 } },
    full: { size: 200, position: { x: 0.7, bottom: 42.5 }, unrelated: 'discard' }
  } });
  assert.ok(result.success, JSON.stringify(result));
  assert.deepEqual(mem.tables.users[0].signatureLayout, layout);
  assert.equal(mem.tables.background_jobs?.length || 0, 0);
  const check = post => {
    assert.ok(post);
    assert.deepEqual(plain(post.signatureLayout), layout);
    assert.equal(post.authorSignature, '/new.png');
  };
  check(await read('old'));
  check(await read('new'));
  for (const id of ['anonymous', 'repost']) {
    const post = await read(id);
    assert.ok(!post.authorSignature && !post.signatureLayout);
  }
  for (const name of ['getUserProfile', 'getMyProfileData']) {
    const call = endpoint(name, name === 'getUserProfile' ? 'reader' : 'author');
    for (const onlyProfile of [true, false]) {
      const response = await call({ userId: 'author', onlyProfile });
      assert.ok(response.success, JSON.stringify(response));
      assert.deepEqual(plain(response.userInfo.signatureLayout), layout);
      if (!onlyProfile) check(response.posts.find(row => row._id === 'old'));
    }
  }
  for (const name of ['getPostList', 'getFollowingPosts', 'getPoemContentFeed']) {
    mem.calls.length = 0;
    const response = await endpoint(name)({ isPoem: true, rawImages: true });
    assert.ok(response.success, JSON.stringify(response));
    check(response.posts.find(row => row._id === 'old'));
    check(response.posts.find(row => row._id === 'new'));
    assert.equal(mem.calls.filter(c => c.name === 'users').length, 1, '每页合并读取签名');
  }
  const activity = await endpoint('getPostList')({ includeActivity: true, activityId: 'activity' });
  check(activity.posts.find(row => row._id === 'old'));
  check(activity.posts.find(row => row._id === 'joined'));
  for (const name of ['getPortfolioItems', 'getOtherPortfolioItems']) {
    const response = await endpoint(name)({ folderId: 'collection', userId: 'author' });
    check(response.portfolioItems[0]);
  }
  check((await works(mem.db, { societyId: 's' })).works[0]);
  const weekly = endpoint('getWeeklyContent');
  for (const id of ['issue', 'topic']) {
    const response = await weekly({ id, mode: id + 'Detail' });
    assert.ok(response.success, JSON.stringify(response));
    check(response.detail.posts[0]);
    assert.ok(!response.detail.posts[0]._openid);
    assert.ok(!response.detail.posts[1].authorSignature && !response.detail.posts[1].signatureLayout);
  }
  const ranking = await weekly({ mode: 'ranking' });
  check(ranking.rankingItems.find(item => item.postId === 'old'));
  assert.deepEqual(mem.tables.weekly_issues[0].featuredSnapshots, snapshots);

  const reset = { excerpt: { size: 100, position: null, visible: true }, full: { size: 100, position: null, visible: true } };
  assert.ok((await save({ signatureLayout: reset })).success);
  assert.deepEqual(plain((await read('old')).signatureLayout), reset);
  assert.ok((await save({ signatureUrl: '/replacement.png', signatureLayout: layout })).success);
  assert.deepEqual(plain((await read('old')).signatureLayout), layout);
  assert.equal((await read('old')).authorSignature, '/replacement.png');
  assert.ok((await save({ signatureUrl: '' })).success);
  assert.equal((await read('old')).authorSignature, '');
  assert.deepEqual(mem.tables.posts[0].signatureLayout, legacy, '读取资料布局不能修改旧帖快照');
  console.log('PASS 账号签名布局保存、原图替换与移除、历史帖、列表、关注、详情、资料、作品集、诗社、周刊与匿名保护');
})().catch(error => { console.error(error); process.exitCode = 1; });
