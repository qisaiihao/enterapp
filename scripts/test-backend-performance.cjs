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
  const scope = { exports: {}, console: { log() {}, warn() {}, error() {} }, require(id) {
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
  home.together('posts.end', 'votes_log.get');
  home.together('users.get', 'votes_log.get');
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
  assert.equal(short.calls.filter(c => c.name === 'votes_log').length, 1, '小页只查本页点赞');
  const noVotes = await reads('getPostList', tables, 'votes_log.get').run(args);
  assert.equal(noVotes.posts[0].authorSignature, '/signature.png');
  assert.equal(noVotes.posts[0].isVoted, false);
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

async function search() {
  const query = reads('searchPosts', tables);
  const result = await query.run({ keyword: '月' });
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
  existing[1].Keys[1].Direction = '1';
  await assert.rejects(run('--apply', 'messages'), /同名索引/);
}

(async () => {
  for (const test of [feed, following, messages, search, eventBatch, indexes]) {
    await test();
    console.log('PASS', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
