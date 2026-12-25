'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb, literal } = require('./helpers/posts-memory-db.cjs');
const { load } = require('./test-splash-startup.cjs');

cloud.init({ env: 'following-scale-offline' });
const num = i => String(i).padStart(4, '0');
const date = i => new Date(Date.UTC(2026, 11, 1, 0, 0, i));
const sortByTime = (a, b) => (b.createTime || 0) - (a.createTime || 0)
  || (a._id > b._id ? -1 : a._id < b._id ? 1 : 0);

function checkFilter(obj) {
  if (!obj || typeof obj !== 'object') return;
  for (const [field, value] of Object.entries(obj)) {
    if (field === '$in' || field === '$nin') assert.ok(value.length <= 100);
    else checkFilter(value);
  }
}

function fixture(n) {
  const follows = [], users = [], posts = [], blocks = [], votes_log = [];
  const base = { auditStatus: 'approved', isOriginal: true };
  for (let i = 0; i < n; i++) {
    const id = 'u' + num(i);
    follows.push({ _id: 'f' + num(i), followedId: id, followerId: 'me', createTime: date(n - i) });
    users.push({ _id: 'user' + num(i), _openid: id, nickName: 'author-' + i });
    if (i !== 0) posts.push({
      ...base, _id: 'p' + num(i), _openid: id, createTime: date(i === n - 1 ? 99 : i % 11),
      ...(i % 2 ? { schemaVersion: 2, publishMode: 'poem' } : { isPoem: true })
    });
  }
  const last = users.at(-1)._openid;
  follows.push({ _id: 'z', followedId: last, followerId: 'me', createTime: date(-1) });
  follows.push({ _id: 'other', followedId: 'stranger', followerId: 'other', createTime: date(20) });
  for (let i = 0; i < 100; i++) blocks.push({ _id: 'b' + i, blockerId: 'me', blockedId: 'unrelated' + i });
  blocks.push({ _id: 'last', blockerId: 'me', blockedId: 'u0005' });
  votes_log.push({ _openid: 'me', postId: posts.at(-1)._id, type: 'post' });
  const expected = posts.filter(p => p._openid !== 'u0005');
  const avatarOrder = expected.slice().sort((a, b) => b.createTime - a.createTime ||
    (a._openid < b._openid ? -1 : 1)).map(p => p._openid).concat('u0000');
  for (const [i, fields] of [{ isAnonymous: true }, { isAnonymous: 'true' }, { isHidden: true },
    { visibility: 'self' }, { visibility: 'society' }, { visibility: 'scheduled', hideAt: 0 },
    { auditStatus: 'pending' }, { isDeleted: true }, { _openid: 'stranger' }].entries()) {
    posts.push({ ...base, _id: 'excluded-' + i, _openid: 'u0000', createTime: date(500), ...fields });
  }
  posts.push({ ...base, _id: 'old-activity', _openid: last, createTime: date(1), isActivityPost: true });
  posts.push({ ...base, _id: 'v2-activity', _openid: last, createTime: date(1), schemaVersion: 2, activityId: 'act' });
  posts.push({ ...base, _id: 'real-owner-blocked', _openid: last, createTime: date(2), realAuthorOpenid: 'u0005' });
  for (let i = 0; i < 116; i++) {
    const extra = { ...base, _id: 'x' + num(i), _openid: last, createTime: date(i % 9), isPoem: true, isOriginal: false };
    posts.push(extra);
    expected.push(extra);
  }
  for (let i = 0; i < 13; i++) {
    const legacy = { ...base, _id: 'undated-' + num(i), _openid: last, isPoem: true };
    posts.push(legacy);
    expected.push(legacy);
  }
  const mem = memoryDb({ follows, users, posts, blocks, votes_log }, cloud.database().command);
  const collection = mem.db.collection;
  function cap(query, limit) {
    return new Proxy(query, { get(target, method) {
      if (method === 'get') return () => (limit ? target : target.limit(100)).get();
      if (['end', 'count'].includes(method)) return () => target[method]();
      if (typeof target[method] !== 'function') return target[method];
      return (...args) => {
        if (method === 'where' || method === 'match') checkFilter(literal(args[0]));
        if (method === 'limit') assert.ok(args[0] > 0 && args[0] <= 100);
        return cap(target[method](...args), method === 'limit' ? args[0] : limit);
      };
    } });
  }
  mem.db.collection = name => cap(collection(name));
  function entry(name) {
    const file = path.resolve(__dirname, '../functions', name, 'index.js');
    const local = createRequire(file);
    const context = { exports: {}, Date, console: { log() {}, warn() {}, error() {} }, require(id) {
      if (id === 'wx-server-sdk') return { init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: 'me' }) };
      return local(id);
    } };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
    return context.exports.main;
  }
  return { mem, last, expected: expected.sort(sortByTime), avatarOrder,
    feed: entry('getFollowingPosts'), avatars: entry('getFollowingUsersWithUpdate') };
}

const ids = rows => Array.from(rows, row => row._id);
async function scale(n) {
  const { feed, avatars, expected, avatarOrder, last, mem } = fixture(n);
  const bar = await avatars({ limit: n });
  assert.equal(bar.success, true, bar.error);
  assert.deepEqual(Array.from(bar.users, u => u._openid), avatarOrder);
  assert.deepEqual(Array.from((await avatars({})).users, u => u._openid), avatarOrder.slice(0, 50));
  assert.equal(bar.users[0]._openid, last, 'the least recent follow has the newest public post');
  const first = await feed({ rawImages: true, limit: 10 });
  assert.equal(first.success, true, first.error);
  assert.equal(first.posts[0].authorName, 'author-' + (n - 1));
  assert.equal(first.posts[0].isVoted, true);
  assert.deepEqual(ids(first.posts), ids(expected.slice(0, 10)));
  const before = mem.calls.length;
  const wide = await feed({ includeTotal: false, limit: 102, rawImages: true });
  assert.equal('total' in wide, false);
  assert.equal(wide.hasMore, true);
  assert.deepEqual(ids(wide.posts), ids(expected.slice(0, 102)));
  assert.ok(!mem.calls.slice(before).some(call => call.op === 'count'));
  if (n > 400) return;
  for (const skip of [0, 10, 103, expected.length - 5, expected.length]) {
    const result = await feed({ skip, limit: 17, rawImages: true });
    assert.equal(result.total, expected.length);
    assert.deepEqual(ids(result.posts), ids(expected.slice(skip, skip + 17)));
    assert.equal(result.hasMore, skip + 17 < expected.length);
  }
  for (const id of ['u0005', 'stranger', '123456']) {
    assert.equal((await feed({ filterByUserId: id })).total, 0);
  }
  const selected = await feed({ filterByUserId: last, limit: 20, isPoem: true, isOriginal: false });
  assert.equal(selected.total, 116);
  assert.deepEqual(ids(selected.posts), ids(expected.filter(row => !row.isOriginal).slice(0, 20)));
  const poems = await feed({ isOriginal: true, isPoem: true });
  assert.equal(poems.total, expected.length - 116);

  // Inserts/deletions before the cursor cannot cause the next page to shift.
  const seen = ids(first.posts);
  mem.tables.posts.push({ ...expected[0], _id: 'newer', createTime: date(110) });
  mem.tables.posts = mem.tables.posts.filter(post => !seen.slice(0, 3).includes(post._id));
  let page = first;
  while (page.hasMore) {
    assert.ok(page.nextCursor);
    const cursor = JSON.parse(JSON.stringify(page.nextCursor));
    page = await feed({ skip: seen.length, limit: seen.length > expected.length - 33 ? 5 : 23, cursor, includeTotal: false });
    assert.equal(page.success, true, page.error);
    assert.ok(page.posts.length && seen.length <= expected.length, 'cursor always advances');
    seen.push(...ids(page.posts));
  }
  assert.deepEqual(seen, ids(expected), 'interleaved author batches, timestamp ties and undated posts');
}

async function client() {
  for (const [filename, method, list] of [
    ['following', 'getFollowingPosts', 'followingPostList'], ['poems', 'getFollowingPoems', 'postList']
  ]) {
    const requests = [], keys = [];
    const cache = {
      getVersion() { return 0; },
      getOrFetch(key, task, settings) {
        keys.push(key);
        assert.equal(settings.onBackgroundUpdate, undefined, 'page 2 cannot overwrite page 1');
        return task();
      }
    };
    const call = async (name, data) => {
      assert.equal(name, 'getFollowingPosts');
      requests.push(data);
      return { success: true, posts: [], hasMore: false };
    };
    const api = load('api-cache/' + filename + '.js', {
      cacheManager: { namespace: () => cache }, getOpenid: () => 'me', setTimeout, clearTimeout,
      cloudCall: async (...args) => ({ result: await call(...args) })
    }, [method]);
    for (const post of [{ _id: 'one', createTime: date(10) }, { _id: 'two' }]) {
      await api[method]({ page: 1, context: { [list]: [post] }, filterByUserId: 'selected', onBackgroundUpdate() {} });
    }
    assert.equal(requests[0].cursor.id, 'one');
    assert.equal(requests[1].cursor.createTime, null);
    assert.equal(requests[0].skip, 10);
    assert.equal(requests[0].includeTotal, false);
    assert.equal(requests[0].filterByUserId, 'selected');
    assert.notEqual(keys[0], keys[1]);
    if (filename === 'poems') assert.ok(requests[0].isPoem && requests[0].isOriginal);
  }
}

(async () => {
  for (const n of [101, 205, 405]) await scale(n);
  await client();
  console.log('PASS following feed: 101/205/405 follows, avatar ranking, 101 blocks, legacy skips, cursor continuity and both clients');
})().catch(error => { console.error(error); process.exitCode = 1; });
