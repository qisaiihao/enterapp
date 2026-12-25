'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const { run: runIndexes } = require('./backend-read-indexes.cjs');

cloud.init({ env: 'read-test' });
const tick = () => new Promise(resolve => setImmediate(resolve));

function load(name, db, blocked = async () => []) {
  const filename = path.resolve(__dirname, '../functions', name, 'index.js');
  const local = createRequire(filename);
  const scope = { Date, exports: {}, console: { log() {}, warn() {}, error() {} }, require(id) {
    if (id === 'wx-server-sdk') return { init() {}, database: () => db, getWXContext: () => ({ OPENID: 'viewer', ENV: 'read-test' }) };
    if (id.includes('get-blocked-user-ids')) return blocked;
    return local(id);
  }};
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), scope, { filename });
  return scope.exports.main;
}

// 在每次读取结束前让出一次事件循环，用同时在途的操作验证并发，不依赖耗时阈值。
function reads(name, tables, fail) {
  const { db, calls } = memoryDb(tables, cloud.database().command);
  const active = new Set(), pairs = new Set();
  async function track(op, read) {
    for (const other of active) pairs.add([op, other].sort().join('+'));
    active.add(op);
    await tick();
    active.delete(op);
    if (op === fail) throw new Error('read failed');
    return read();
  }
  const collection = db.collection;
  function trace(table, query) {
    return new Proxy(query, { get(target, key) {
      const method = target[key];
      if (typeof method !== 'function') return method;
      if (['get', 'count', 'end'].includes(key)) return () => track(table + '.' + key, () => method.call(target));
      return (...args) => trace(table, method.apply(target, args));
    } });
  }
  db.collection = table => trace(table, collection(table));
  const run = load(name, db, () => track('blocks', () => ['blocked']));
  return { run, calls, together(a, b) {
    assert.ok(pairs.has([a, b].sort().join('+')), name + ' expected parallel reads of ' + a + ' and ' + b);
  } };
}

const posts = Array.from({ length: 12 }, (_, i) => ({
  _id: 'p' + i, _openid: 'author', title: '月', createTime: new Date(2026, 10, 25, -i),
  votes: 12 - i, auditStatus: 'approved', commentCount: 0
}));
const tables = {
  posts, users: [{ _openid: 'author', nickName: '诗友', signatureUrl: '/signature.png' }],
  votes_log: [{ _openid: 'viewer', type: 'post', postId: 'p0', createTime: new Date() }],
  follows: [{ followerId: 'viewer', followedId: 'author' }]
};

async function feed() {
  const args = { homeRanking: true, homeMix: true, rawImages: true, limit: 10 };
  const home = reads('getPostList', tables);
  const result = await home.run(args);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.posts.length, 10);
  assert.equal(result.posts[0].authorSignature, '/signature.png');
  assert.equal(result.posts[0].isVoted, true);
  home.together('posts.end', 'votes_log.end');
  home.together('posts.end', 'blocks');
  home.together('posts.end', 'posts.end');
  assert.deepEqual(home.calls.filter(c => c.name === 'votes_log').map(c => c.op), ['aggregate']);
  for (const rawImages of [true, false]) {
    const legacy = reads('getPostList', { ...tables, posts: [{ ...posts[0], imageUrl: [], originalImageUrls: [] }] });
    const response = await legacy.run({ ...args, rawImages });
    assert.equal(response.success, true);
    assert.equal(response.posts[0].imageUrls.length, 0);
    assert.equal(response.posts[0].imageUrl, '');
  }
  const short = reads('getPostList', tables, 'users.get');
  const page = await short.run({ ...args, limit: 5 });
  assert.equal(page.posts[0].isVoted, true, '签名读取失败仍保留点赞状态');
  short.together('users.get', 'votes_log.get');
  assert.equal(short.calls.filter(c => c.name === 'votes_log').length, 1, '小页只查本页点赞');
  const historyFailure = reads('getPostList', tables, 'votes_log.end');
  assert.equal((await historyFailure.run(args)).posts[0].isVoted, true, '历史读取失败后补查本页');
  const noVotes = await reads('getPostList', tables, 'votes_log.get').run({ ...args, limit: 5 });
  assert.equal(noVotes.posts[0].authorSignature, '/signature.png');
  assert.equal(noVotes.posts[0].isVoted, false);
  for (const size of [1000, 3000]) {
    const history = Array.from({ length: size }, (_, i) => ({
      _openid: 'viewer', type: 'post', postId: 'old-' + i, createTime: new Date(2028, 1, 1)
    }));
    const heavy = reads('getPostList', { ...tables, votes_log: [...history, ...tables.votes_log] });
    const older = await heavy.run(args);
    assert.equal(older.posts[0].isVoted, true, '仍要保留历史第一条点赞的真实状态');
    assert.deepEqual(heavy.calls.filter(c => c.name === 'votes_log').map(c => c.op),
      size === 1000 ? ['aggregate'] : ['aggregate', 'get']);
    const hot = heavy.calls.find(c => c.name === 'posts' && c.stages.some(([op, s]) => op === 'sort' && s.votes));
    assert.equal(JSON.stringify(hot.stages).split('"old-42"').length, 2, '两种帖子结构共用一份排除列表');
  }
}

async function followingBar() {
  for (const n of [0, 21, 73, 101, 200]) {
    const users = Array.from({ length: n }, (_, i) => ({ _openid: 'u' + i }));
    const follows = users.map(({ _openid }, i) => ({ _id: 'f' + i, followerId: 'viewer', followedId: _openid, createTime: n - i }));
    const posts = users.slice(1).map(({ _openid }, i) => ({ _openid, createTime: i + 1, auditStatus: 'approved' }));
    for (const fields of [{ isAnonymous: true }, { isAnonymous: 'true' }, { isHidden: true }, { isDeleted: true },
      { visibility: 'society' }, { visibility: 'self' }, { visibility: 'scheduled', hideAt: Date.now() - 60000 }, { auditStatus: 'pending' }]) {
      posts.push({ _openid: 'u0', createTime: 1000, auditStatus: 'approved', ...fields });
    }
    if (n) posts.push({ _openid: 'u1', createTime: n - 1, auditStatus: 'approved' });
    const blocks = [{ blockerId: 'viewer', blockedId: 'u5' }];
    const probe = reads('getFollowingUsersWithUpdate', { users, follows, posts, blocks });
    const result = await probe.run({ limit: 50 });
    assert.equal(result.success, true, result.error);
    const expected = users.map(u => u._openid).filter(id => id !== 'u5' && id !== 'u1').reverse();
    if (n) expected.unshift('u1');
    assert.deepEqual(Array.from(result.users, u => u._openid), expected.slice(0, 50));
    if (n) probe.together('users.get', 'posts.end');
    if (n === 21) assert.equal(result.users.at(-1).lastPostTime, null);
  }
}

async function oldVotes() {
  const pool = Array.from({ length: 28 }, (_, i) => ({
    _id: 't' + i, _openid: 'author', votes: 100 - i, createTime: new Date(2026, 9, 28 - i)
  }));
  const args = { homeRanking: true, homeMix: true, rawImages: true };
  for (const n of [0, 1000, 1001, 2367, 3000, 3001, 4200]) {
    const votes_log = Array.from({ length: n }, (_, i) => ({
      _openid: 'viewer', type: 'post', postId: i === 0 ? 't6' : i === 1 ? 't0' : 'past-' + i,
      createTime: new Date(2025, 0, 1, 0, i)
    }));
    const scenario = { ...tables, posts: pool, votes_log };
    for (const fail of [undefined, 'votes_log.end']) {
      const result = await reads('getPostList', scenario, fail).run(args);
      assert.equal(result.success, true);
      assert.equal(new Set(result.posts.map(post => post._id)).size, 10);
      assert.equal(result.posts[0].isVoted, n > 0);
      assert.equal(result.posts[4]._id, n ? 't7' : 't6');
      if (n) assert.ok(!result.posts.some(post => post._id === 't6'), '历史点赞不得入选高赞或随机位');
    }
  }
  const failed = await reads('getPostList', { ...tables, posts: pool, votes_log: Array.from({ length: 3001 }, (_, i) =>
    ({ _openid: 'viewer', type: 'post', postId: 'past-' + i })) }, 'votes_log.get').run(args);
  assert.deepEqual(Array.from(failed.posts, post => post._id), pool.slice(0, 10).map(post => post._id));
}

async function profileFields() {
  const sample = { _id: 'user-doc-1', _openid: 'viewer', nickName: '诗友', avatarUrl: '/a.png', password: 'old', passwordHash: 'hash', passwordSalt: 'salt' };
  const other = { _id: 'user-doc-2', _openid: 'other', nickName: '他者', avatarUrl: '/b.png', password: 'old' };
  const { db, calls } = memoryDb({ users: [sample, other], posts: [] }, cloud.database().command);
  for (const onlyProfile of [true, false]) {
    const result = await load('getMyProfileData', db)({ onlyProfile });
    assert.equal(result.success, true, JSON.stringify(result));
    assert.equal(result.userInfo._id, sample._id);
    assert.equal(result.userInfo._openid, sample._openid);
    assert.equal(result.userInfo.nickName, sample.nickName);
    for (const k of ['password', 'passwordHash', 'passwordSalt']) assert.ok(!(k in result.userInfo));
    if (onlyProfile) assert.ok(!calls.some(c => c.stages?.some(([op]) => op === 'lookup')));
  }
  const profile = load('getUserProfile', db);
  const ownerFull = await profile({ userId: sample._openid });
  assert.equal(ownerFull.success, true, JSON.stringify(ownerFull));
  assert.equal(ownerFull.userInfo._id, sample._id);
  const otherFull = await profile({ userId: other._openid });
  assert.equal(otherFull.success, true, JSON.stringify(otherFull));
  assert.equal('_id' in otherFull.userInfo, false);
}

async function following() {
  const feed = reads('getFollowingPosts', tables);
  const result = await feed.run({ limit: 5, rawImages: true });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.total, 12);
  assert.equal(result.hasMore, true);
  assert.equal(result.posts[0].authorName, '诗友');
  assert.equal(result.posts[0].isVoted, true);
  feed.together('blocks', 'follows.get');
  feed.together('posts.get', 'posts.count');
  feed.together('users.get', 'votes_log.get');
  const end = reads('getFollowingPosts', tables);
  const empty = await end.run({ skip: 12 });
  assert.equal(empty.posts.length, 0);
  assert.equal(empty.hasMore, false);
  assert.ok(!end.calls.some(c => c.name === 'users' || c.name === 'votes_log'));
}

async function blockVisibility() {
  const { db, tables: rows } = memoryDb({ ...tables, blocks: [] }, cloud.database().command);
  const home = require('../functions/getPostList/_lib/get-blocked-user-ids');
  const following = require('../functions/getFollowingPosts/_lib/get-blocked-user-ids');
  const check = async expected => {
    for (const reader of [home, following]) assert.deepEqual(await reader('viewer', db), expected);
  };
  await check([]);
  rows.blocks.push({ blockerId: 'viewer', blockedId: 'poet' });
  await check(['poet']);
  const feeds = [load('getPostList', db, home), load('getFollowingPosts', db, following)];
  rows.blocks.push({ blockerId: 'viewer', blockedId: 'author' });
  const args = { homeRanking: true, homeMix: true, includeTotal: false, rawImages: true };
  for (const run of feeds) assert.equal((await run(args)).posts.length, 0);
  rows.blocks.length = 0;
  await check([]);
  for (const run of feeds) assert.equal((await run(args)).posts.length, 10);
}

async function followingPages() {
  for (const n of [0, 10, 11, 73, 101, 201]) {
    const follows = Array.from({ length: n }, (_, i) => ({ _id: 'f' + i, createTime: 1,
      followerId: 'viewer', followedId: 'author' + i }));
    const visible = follows.map((row, i) => ({ _id: 'p' + String(i).padStart(3, '0'), createTime: 1,
      _openid: row.followedId, auditStatus: 'approved', isPoem: true, isOriginal: true }));
    const excluded = [{ isHidden: true }, { isDeleted: true }, { isAnonymous: 'true' }, { isAnonymous: true },
      { visibility: 'self' }, { visibility: 'society' }, { visibility: 'scheduled', hideAt: 1 },
      { realAuthorOpenid: 'blocked' }, { auditStatus: 'pending' }, { isActivityPost: true }]
      .map((props, i) => ({ ...visible[0], ...props, createTime: 5, _id: 'x' + i }));
    const sample = { follows, posts: [...excluded, ...visible] };
    const feed = reads('getFollowingPosts', sample);
    const args = { limit: 10, includeTotal: false, rawImages: true };
    const page = await feed.run(args);
    assert.equal(page.success, true, JSON.stringify(page));
    assert.equal('total' in page, false);
    assert.equal(page.hasMore, n > 10);
    const ids = visible.map(post => post._id).reverse();
    assert.deepEqual(Array.from(page.posts, row => row._id), ids.slice(0, 10));
    assert.equal(feed.calls.filter(c => c.name === 'follows' && c.op === 'get').length, Math.floor(n / 100) + 1);
    const last = await feed.run({ ...args, skip: Math.max(0, n - 10), isPoem: true, isOriginal: true });
    assert.equal(last.hasMore, false);
    assert.deepEqual(Array.from(last.posts, row => row._id), ids.slice(-10));
    assert.ok(!feed.calls.some(c => c.op === 'count'));
    const one = await feed.run({ ...args, filterByUserId: 'author0' });
    assert.equal(one.posts.length, n ? 1 : 0);
    const legacy = await feed.run({});
    assert.equal(legacy.total, n);
    assert.equal(legacy.hasMore, n > 10);
  }
}

async function messages() {
  const inbox = reads('getMessages', { users: tables.users, messages: [
    { toUserId: 'viewer', fromUserId: 'author', type: 'like', isRead: false },
    { toUserId: 'viewer', type: 'follow', isRead: false },
    { toUserId: 'other', type: 'like', isRead: false }
  ] });
  const result = await inbox.run({ type: 'like' });
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].fromUserName, '诗友');
  assert.equal(result.unreadCount, 2);
  inbox.together('messages.get', 'messages.count');
}

async function timeline() {
  const time = new Date(2026, 11, 1);
  const poem = { _openid: 'author', title: '月', content: '正文', isOriginal: true, isPoem: true, createTime: time };
  const visible = Array.from({ length: 61 }, (_, i) => ({
    ...poem, _id: 'p' + (100 + i),
    ...(i % 2 ? { schemaVersion: 2, publishMode: 'poem', isPoem: undefined } : {}),
    ...(i < 11 ? { createTime: new Date(2026, 10, 26) } : {})
  }));
  const excluded = [{ isHidden: true }, { visibility: 'self' }, { visibility: 'society' },
    { visibility: 'scheduled', hideAt: Date.now() - 1 }, { isAnonymous: true }, { isAnonymous: 'true' },
    { auditStatus: 'pending' }, { isActivityPost: true }, { isOriginal: false }, { isDeleted: true },
    { isPoem: false }, { _openid: 'other' }];
  const mem = memoryDb({ users: tables.users, posts: visible.concat(excluded.map((p,i) => ({
    ...poem, _id: 'x' + i, ...p
  }))) }, cloud.database().command);
  const run = load('getUserProfile', mem.db);
  const page = cursor => run({ userId: 'author', timeline: true, cursor });
  const first = await page();
  assert.equal(first.success, true, first.error);
  assert.equal(first.posts.length, 30);
  assert.deepEqual(Object.keys(first.posts[0]).sort(), ['_id','createTime','title']);
  assert.equal(first.nextCursor.id, 'p131');
  mem.tables.posts.push({ ...poem, _id: 'new', createTime: new Date(+time + 1) });
  mem.tables.posts = mem.tables.posts.filter(p => p._id !== first.nextCursor.id);
  const second = await page(JSON.parse(JSON.stringify(first.nextCursor)));
  const last = await page(second.nextCursor);
  assert.deepEqual([...first.posts,...second.posts,...last.posts].map(p => p._id), visible.reverse().map(p => p._id));
  assert.equal(last.nextCursor, null);
  assert.ok(mem.calls.every(c => ['users', 'posts', 'blocks'].includes(c.name)));
  assert.equal((await page({ id: 'p', createTime: 'bad' })).code, 'INVALID_CURSOR');
  mem.tables.users.push({ _openid: 'viewer' });
  mem.tables.posts.push({ ...poem, _id: 'private', _openid: 'viewer', isHidden: true, visibility: 'self' });
  assert.equal((await run({ userId: 'viewer', timeline: true })).posts[0]._id, 'private');
  mem.tables.blocks.push({ blockerId: 'viewer', blockedId: 'author' });
  assert.equal((await page()).code, 'USER_BLOCKED');
}

async function pageStats() {
  const ids = Array.from({length: 201}, (_, i) => 'm' + i);
  const comments = ids.map(postId => ({ postId }));
  const votes_log = ids.map(postId => ({ postId, type: 'post', _openid: 'viewer' }));
  const { db } = memoryDb({ comments, votes_log }, cloud.database().command);
  const { readCommentCounts, readPageVotes } = require('../functions/_shared/posts/page-stats');
  assert.equal((await readCommentCounts(db, ids)).size, ids.length);
  assert.equal((await readPageVotes(db, 'viewer', ids)).size, ids.length);
  const query = reads('searchPosts', { comments, votes_log, posts: ids.slice(0, 31).map(_id => ({
    _id, _openid: 'author', title: '月', createTime: new Date()
  })) });
  const result = await query.run({ keyword: '月', limit: 31 });
  assert.equal(result.posts.length, 31);
  assert.ok(result.posts.every(p => p.commentCount === 1 && p.isVoted));
  query.together('comments.end', 'votes_log.get');
}

async function search() {
  const query = reads('searchPosts', { ...tables, posts: [
    { ...posts[0], _id: 'hidden', isHidden: true },
    { ...posts[0], _id: 'deleted', isDeleted: true },
    ...posts
  ] });
  const result = await query.run({ keyword: '月', limit: 12 });
  assert.ok(result.posts.every(p => !p.isHidden && !p.isDeleted));
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.posts.length, 12);
  assert.equal(query.calls.filter(c => c.name === 'posts').length, 1, '单字搜索不执行样本查询');
}

async function eventBatch() {
  let active = 0, peak = 0, writes = 0, retries = 0;
  const db = { command: { max: n => n }, collection: () => ({
    async add({ data }) {
      assert.ok(data._id.startsWith('ev_viewer_'));
      const i = ++writes;
      peak = Math.max(peak, ++active);
      await tick();
      active--;
      if (i < 3) throw new Error('retry');
    },
    doc: () => ({
      async update() { if (++retries === 2) throw new Error('failed'); return { stats: { updated: 1 } }; }
    })
  }) };
  const events = Array.from({ length: 100 }, (_, i) => ({ postId: 'p' + i }));
  const result = await load('recordEventBatch', db)({ events });
  assert.equal(peak, 20);
  assert.equal(writes, 100);
  assert.equal(retries, 2);
  assert.equal(result.accepted, 100);
  assert.equal(result.ok, 99);
  assert.equal(result.failed, 1);
  assert.equal(result.success, false);
  const repeated = { command: db.command, collection: () => ({
    async add() { throw new Error('duplicate'); },
    doc: () => ({
      async update() { return { stats: { updated: 0 } }; },
      async get() { return { data: { duration: 7 } }; }
    })
  }) };
  const retry = await load('recordEventBatch', repeated)({ events: [{ postId: 'p', duration: 3 }] });
  assert.equal(retry.ok, 1, '较短的重复浏览已被原记录覆盖');
}

async function legacyMedia() {
  const scope = {
    module: {}, setTimeout(fn, ms) { scope.fire = fn; scope.ms = ms; return 1; },
    clearTimeout(id) { if (id) scope.fire = null; }
  };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../functions/_shared/posts/feed-media.js'), 'utf8'), scope);
  const resolve = scope.module.exports;
  const post = () => ({ authorAvatar: 'cloud://a', authorSignature: 'cloud://s',
    imageUrls: ['cloud://p'], originalImageUrls: [], imageUrl: 'cloud://p' });
  const success = { fileList: ['a', 's', 'p'].map(id => ({ fileID: 'cloud://' + id, status: 0, tempFileURL: 'https://' + id })) };
  const ok = post();
  await resolve({ getTempFileURL: async ({ fileList }) => {
    assert.equal(fileList.length, 3);
    return success;
  } }, [ok], {}, 1000, true);
  assert.deepEqual([ok.authorAvatar, ok.authorSignature, ok.imageUrls[0], ok.imageUrl], ['https://a', 'https://s', 'https://p', 'https://p']);
  assert.equal(scope.ms, 800);
  assert.equal(scope.fire, null);
  const slow = post(), timing = {};
  let finish;
  const task = resolve({ getTempFileURL: () => new Promise(fn => { finish = fn; }) }, [slow], timing, 125, false);
  assert.equal(scope.ms, 125);
  scope.fire();
  await task;
  finish(success);
  await tick();
  assert.equal(timing.mediaTimeout, true);
  assert.equal(slow.authorAvatar, '/static/images/avatar.png');
  assert.equal(slow.authorSignature, '');
  assert.equal(slow.imageUrl, 'cloud://p');
  const late = post(), noTime = {};
  let calls = 0;
  await resolve({ getTempFileURL() { calls++; } }, [late], noTime, 0, false);
  assert.equal(calls, 0);
  assert.equal(noTime.mediaTimeout, true);
  const failure = post(), error = {};
  failure.authorAvatar = 'https://existing';
  await resolve({ getTempFileURL: async () => { throw Error('offline'); } }, [failure], error, 800, true);
  assert.equal(error.mediaFailed, true);
  assert.equal(failure.authorAvatar, 'https://existing');
  assert.equal(failure.imageUrls[0], 'cloud://p');
}

async function slowRead() {
  const waiting = new Set(), warnings = [];
  const scope = {
    module: {}, console: { warn: (...args) => warnings.push(args) },
    setTimeout(handler, ms) { assert.equal(ms, 1500); waiting.add(handler); return handler; },
    clearTimeout(handler) { waiting.delete(handler); }
  };
  const file = path.resolve(__dirname, '../functions/_shared/posts/slow-read.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), scope);
  const watch = scope.module.exports;
  let finish;
  const pending = watch('blocks.target', new Promise(resolve => { finish = resolve; }));
  assert.equal(await watch('follows.list', Promise.resolve(5)), 5);
  await assert.rejects(watch('media.urls', Promise.reject(new Error('offline'))), /offline/);
  assert.equal(waiting.size, 1);
  assert.equal(warnings.length, 0);
  waiting.forEach(handler => handler());
  assert.deepEqual(warnings.map(row => row.slice(0, 2)), [['[slow-read]', 'blocks.target']]);
  finish('done');
  assert.equal(await pending, 'done');
  assert.equal(waiting.size, 0);
}

async function indexes() {
  const writes = [];
  const existing = [{ Name: 'old_name', Keys: [{ Name: 'toUserId', Direction: 1 }, { Name: 'isRead', Direction: 1 }] }];
  const db = {
    describeCollection: async table => ({ Indexes: table === 'messages' ? existing : [] }),
    async updateCollection(table, { CreateIndexes }) {
      writes.push(table);
      assert.equal(CreateIndexes.length, 1);
      const [{ IndexName, MgoKeySchema }] = CreateIndexes;
      assert.equal(MgoKeySchema.MgoIsUnique, false);
      assert.deepEqual(MgoKeySchema.MgoIndexKeys, [{ Name: 'toUserId', Direction: '1' }, { Name: 'createTime', Direction: '-1' }]);
      existing.push({ Name: IndexName, Keys: MgoKeySchema.MgoIndexKeys });
    }
  };
  const run = (...args) => runIndexes(db, args, () => {});
  await run();
  await assert.rejects(run('--apply'), /用法/);
  assert.equal(writes.length, 0);
  await run('--apply', 'messages');
  await run('--apply', 'messages');
  assert.deepEqual(writes, ['messages']);
  const created = [];
  const trial = {
    describeCollection: async () => ({ Indexes: created }),
    async updateCollection(table, { CreateIndexes }) {
      assert.equal(table, 'follows');
      assert.equal(CreateIndexes.length, 1);
      const schema = CreateIndexes[0].MgoKeySchema;
      assert.equal(schema.MgoIsUnique, false);
      assert.deepEqual(schema.MgoIndexKeys, [{ Name: 'followedId', Direction: '1' }, { Name: 'createTime', Direction: '-1' }]);
      created.push({ Name: 'other_name', Keys: schema.MgoIndexKeys });
    }
  };
  const select = (...args) => runIndexes(trial, args, () => {});
  await select('--preview', 'follows', 'followers_recent');
  await assert.rejects(select('--apply', 'follows'), /用法/);
  await assert.rejects(select('--apply', 'votes_log', 'unknown'), /用法/);
  assert.equal(created.length, 0);
  await select('--apply', 'follows', 'followers_recent');
  await select('--apply', 'follows', 'followers_recent');
  assert.equal(created.length, 1);
  existing[1].Keys[1].Direction = '1';
  await assert.rejects(run('--apply', 'messages'), /同名索引/);
}

(async () => {
  for (const test of [profileFields, feed, oldVotes, blockVisibility, following, followingPages, followingBar, messages, timeline, pageStats, search, eventBatch, legacyMedia, slowRead, indexes]) {
    await test();
    console.log('PASS', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
