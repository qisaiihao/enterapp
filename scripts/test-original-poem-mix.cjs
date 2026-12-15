'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const { load, fakeTime, deferred, drain } = require('./test-splash-startup.cjs');
cloud.init({ env: 'original-mix-test' });
const quiet = { log() {}, warn() {}, error() {} };

function service(posts, random = () => 0.37, options = {}) {
  const mem = memoryDb({ posts, users: [], votes_log: options.votes_log || [] }, cloud.database().command, { ...options, random });
  const filename = path.resolve(__dirname, '../functions/getPostList/index.js');
  const localRequire = createRequire(filename);
  const scope = { exports: {}, Date, console: quiet, require(id) {
    if (id === 'wx-server-sdk') return { init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: 'viewer' }) };
    if (id.includes('get-blocked-user-ids')) return async () => ['blocked'];
    return localRequire(id);
  } };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), scope, { filename });
  return { ...mem, async run(options = {}) {
    const result = await scope.exports.main({ isPoem: true, isOriginal: true, limit: 10, rawImages: true, ...options });
    assert.equal(result.success, true, JSON.stringify(result));
    return Array.from(result.posts);
  } };
}
const post = (_id, age, fields = {}) => ({ _id, _openid: 'author', title: _id, content: '诗行', isPoem: true, isOriginal: true, votes: 0, createTime: new Date(2000000000000 - age * 3600000), ...fields });

async function testServer() {
  const eligible = [
    ...Array.from({ length: 20 }, (_, i) => post(`new-${i}`, i)),
    post('hot-a', 100, { votes: 100 }), post('hot-b', 101, { votes: 80 }),
    ...Array.from({ length: 10 }, (_, i) => post(`old-${i}`, 200 + i))
  ];
  eligible[1] = post('new-1', 1, { schemaVersion: 2, publishMode: 'poem', isPoem: undefined });
  const excluded = [
    post('non-original', -1, { isOriginal: false, votes: 999 }),
    post('normal', -1, { isPoem: false, votes: 999 }),
    post('v2-normal', -1, { schemaVersion: 2, publishMode: 'normal', votes: 999 }),
    post('hidden', -1, { isHidden: true, votes: 999 }), post('deleted', -1, { isDeleted: true, votes: 999 }),
    post('pending', -1, { auditStatus: 'pending', votes: 999 }), post('rejected', -1, { auditStatus: 'rejected' }),
    post('activity', -1, { isActivityPost: true }),
    post('blocked', -1, { _openid: 'blocked', votes: 999 }),
    post('blocked-anonymous', -1, { _openid: '123456', isAnonymous: true, realAuthorOpenid: 'blocked', votes: 999 })
  ];
  const expectedIds = eligible.map(row => row._id);

  // Default chronological original feed: no random sampling or interleaved cards.
  const app = service([...eligible, ...excluded]);
  const first = await app.run();
  assert.deepEqual(first.map(row => row._id), expectedIds.slice(0, 10), 'default original poems are strictly chronological');
  const sampleQueries = app.calls.filter(call => call.stages?.some(([op]) => op === 'sample'));
  assert.equal(sampleQueries.length, 0, 'default original poems never sample random cards');
  assert.ok(first.every(row => row.isPoem && row.isOriginal));

  const changedVotes = eligible.map((row, index) => ({ ...row, votes: 1000 - index }));
  assert.deepEqual((await service([...changedVotes, ...excluded]).run()).map(row => row._id), expectedIds.slice(0, 10), 'vote counts do not alter chronological order');
  assert.deepEqual((await service([...eligible, ...excluded], () => 0.91).run()).map(row => row._id), expectedIds.slice(0, 10), 'different RNG seeds keep identical chronological order');

  // Complete skip-based chronological pagination.
  const paged = [];
  for (let page = 0; page < 10; page++) {
    const rows = await app.run({ skip: page * 10 });
    paged.push(...rows.map(row => row._id));
    if (rows.length < 10) break;
  }
  assert.deepEqual(paged, expectedIds, 'skip pagination reaches every eligible poem in chronological order');
  assert.equal((await app.run({ skip: eligible.length })).length, 0);

  // Backward compatibility: legacy clients still sending originalMix: true + excludePostIds also receive pure chronological order.
  const legacyApp = service([...eligible, ...excluded]);
  const legacySeen = [];
  for (let page = 0; page < 10; page++) {
    const rows = await legacyApp.run({ originalMix: true, skip: page * 10, excludePostIds: legacySeen });
    assert.ok(rows.every(row => !legacySeen.includes(row._id)), 'legacy excludePostIds pagination never repeats poems');
    legacySeen.push(...rows.map(row => row._id));
    if (rows.length < 10) break;
  }
  assert.deepEqual(legacySeen, expectedIds, 'legacy originalMix callers paginate chronologically without random insertions');
  assert.equal(legacyApp.calls.filter(call => call.stages?.some(([op]) => op === 'sample')).length, 0, 'legacy originalMix never samples random cards');

  const few = service(Array.from({ length: 7 }, (_, i) => post(`few-${i}`, i)));
  const short = await few.run();
  assert.equal(short.length, 7, 'a short library returns its actual size');
  assert.deepEqual(short.map(row => row._id), Array.from({ length: 7 }, (_, i) => `few-${i}`));
  assert.equal((await service([]).run()).length, 0);
  assert.equal((await service(eligible).run({ limit: 5 })).length, 5, 'custom page sizes are respected');

  // Same createTime breaks ties deterministically by _id descending.
  const tied = [post('tie-a', 0), post('tie-c', 0), post('tie-b', 0)];
  assert.deepEqual((await service(tied).run()).map(row => row._id), ['tie-c', 'tie-b', 'tie-a']);

  const manySeen = [...Array.from({ length: 120 }, (_, i) => `seen-${i}`), ...first.map(row => row._id)];
  const afterMany = await app.run({ originalMix: true, excludePostIds: manySeen });
  assert.deepEqual(afterMany.map(row => row._id), expectedIds.slice(10, 20), 'long sessions preserve exclusions across query chunks in chronological order');

  const likedPool = [
    ...Array.from({ length: 6 }, (_, i) => post(`fresh-${i}`, i)),
    ...Array.from({ length: 10 }, (_, i) => post(`archive-${i}`, 100 + i))
  ];
  const viewerLiked = new Set(['fresh-0', 'archive-0', 'archive-1', 'archive-2', 'archive-3', 'archive-4', 'archive-5']);
  const votes_log = [
    ...[...viewerLiked].map((postId, i) => ({ _id: `vl-${i}`, _openid: 'viewer', postId, type: 'post', createTime: new Date(2000000000000 - i * 1000) })),
    { _id: 'vl-other', _openid: 'other-user', postId: 'archive-6', type: 'post', createTime: new Date(2000000000000) },
    { _id: 'vl-comment', _openid: 'viewer', postId: 'archive-7', type: 'comment', createTime: new Date(2000000000000) }
  ];
  const likedApp = service(likedPool, () => 0.999, { votes_log });
  const likedFirst = await likedApp.run();
  assert.deepEqual(likedFirst.map(row => row._id), likedPool.slice(0, 10).map(row => row._id),
    'liked poems stay in chronological order when no random slots are used');
  assert.equal(likedApp.calls.filter(call => call.stages?.some(([op]) => op === 'sample')).length, 0);

  const mostlyLikedLog = likedPool.filter(p => p._id !== 'archive-9').map((p, i) => ({
    _id: `ml-${i}`, _openid: 'viewer', postId: p._id, type: 'post', createTime: new Date(2000000000000 - i * 1000)
  }));
  const fallbackApp = service(likedPool, () => 0.999, { votes_log: mostlyLikedLog });
  const fb1 = await fallbackApp.run();
  assert.deepEqual(fb1.map(row => row._id), likedPool.slice(0, 10).map(row => row._id),
    'mostly liked poems still fill the first chronological page');
  const fb2 = await fallbackApp.run({ skip: 10, excludePostIds: fb1.map(r => r._id) });
  assert.deepEqual([...fb1, ...fb2].map(r => r._id), likedPool.map(r => r._id),
    'pagination visits every eligible poem in order even when most are liked');
}

async function testCache() {
  const time = fakeTime(), storage = new Map(), calls = [];
  const base = { ...time.globals, uni: { getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value), removeStorageSync: key => storage.delete(key) } };
  const cacheManager = load('cache/core/manager.js', base);
  const keys = load('cache/core/key-builder.js', base, ['buildCacheKey', 'parseCacheKey']);
  const { withTimeout } = load('utils/asyncTimeout.js', base, ['withTimeout']);
  const api = load('api-cache/post-list.js', { ...base, cacheManager, ...keys, withTimeout,
    callCloudAndUnwrap: async (_name, payload) => { calls.push(payload); return { posts: [{ _id: `response-${calls.length}` }] }; }
  }, ['getPostList', 'invalidatePostList']);
  const poems = load('api-cache/poems.js', { ...base, cacheManager, ...keys, getPostList: api.getPostList }, ['getOriginalPoems', 'peekOriginalPoems', 'getMountainPoems']);
  const ns = cacheManager.namespace('posts:list');

  await poems.getOriginalPoems(); await poems.getOriginalPoems();
  assert.equal(calls.length, 1, 'preload and page share the same chronological first-page cache');
  assert.equal(calls[0].originalMix, undefined, 'default original poems no longer pass originalMix');
  assert.equal(calls[0].randomPoems, undefined);
  assert.equal(calls[0].excludePostIds, undefined);
  assert.equal(poems.peekOriginalPoems()[0]._id, 'response-1');
  assert.equal(ns.get(keys.buildCacheKey({ page: 0, pageSize: 10, isPoem: true, isOriginal: true }))[0]._id, 'response-1');

  await poems.getOriginalPoems({ page: 1 });
  await poems.getOriginalPoems({ page: 1 });
  assert.equal(calls.length, 2, 'subsequent chronological pages reuse page cache');
  assert.equal(calls[1].skip, 10);
  assert.equal(calls[1].excludePostIds, undefined);

  await poems.getOriginalPoems({ forceRefresh: true });
  assert.equal(poems.peekOriginalPoems()[0]._id, 'response-3');
  api.invalidatePostList({ page: 0, isPoem: true, isOriginal: true });
  assert.equal(poems.peekOriginalPoems(), undefined, 'explicit first-page invalidation clears original poem cache');

  await poems.getMountainPoems();
  assert.equal(calls.at(-1).originalMix, undefined, 'non-original mountain feed keeps its existing query');

  const random = { randomPoems: true };
  const beforeRandom = calls.length;
  await poems.getOriginalPoems(random);
  await poems.getOriginalPoems(random);
  await poems.getOriginalPoems({ ...random, page: 1, excludePostIds: ['shown'] });
  assert.equal(calls.length, beforeRandom + 3, 'all random pages bypass the persistent cache');
  assert.equal(calls.at(-1).randomPoems, true);
  assert.equal(calls.at(-1).isOriginal, true);
  assert.equal(calls.at(-1).originalMix, undefined);
  assert.deepEqual(Array.from(calls.at(-1).excludePostIds), ['shown']);

  ns.set(keys.buildCacheKey({ page: 0, pageSize: 10, isPoem: true, isOriginal: true }), [{ _id: 'cached-chrono' }], { ttlMs: 90000 });
  await poems.getOriginalPoems();
  assert.equal(calls.length, beforeRandom + 3, 'random refresh leaves the normal chronological feed cache available');
}

async function testRandomServer() {
  const eligible = Array.from({ length: 13 }, (_, i) => post(`original-${i}`, i));
  eligible[0] = { ...eligible[0], schemaVersion: 2, publishMode: 'poem', isPoem: undefined };
  const corpus = [...eligible,
    post('reading-new', 0, { isOriginal: false }),
    post('reading-old', 2, { isOriginal: false }),
    post('hidden', 0, { isHidden: true }),
    post('private', 0, { visibility: 'self' }),
    post('deleted', 0, { isDeleted: true }),
    post('pending', 0, { auditStatus: 'pending' }),
    post('activity', 0, { schemaVersion: 2, publishMode: 'poem', activityId: 'activity' }),
    post('blocked', 0, { _openid: 'blocked' }),
    post('blocked-anonymous', 0, { isAnonymous: true, realAuthorOpenid: 'blocked' })
  ];
  const query = { randomPoems: true };
  const app = service(corpus);
  const first = await app.run(query);
  const firstIds = first.map(row => row._id);
  assert.equal(first.length, 10);
  const sample = app.calls.find(call => call.stages?.some(([op]) => op === 'sample'));
  assert.ok(sample);
  assert.ok(sample.stages.some(([op, value]) => op === 'sample' && value.size === 10));
  assert.ok(!sample.stages.some(([op]) => op === 'sort' || op === 'skip'));
  const next = await app.run({ ...query, skip: 10, excludePostIds: firstIds });
  assert.equal(next.length, 3);
  assert.deepEqual([...firstIds, ...next.map(row => row._id)].sort(), eligible.map(row => row._id).sort());
  const alternate = await service(corpus, () => 0.91).run(query);
  assert.notDeepEqual(alternate.map(row => row._id), firstIds, 'a new sample may produce different poems and order');
  assert.deepEqual((await app.run({ ...query, isOriginal: false })).map(row => row._id), ['reading-new', 'reading-old']);
}

async function testPage() {
  const calls = [], toasts = [];
  const batch = prefix => Array.from({ length: 10 }, (_, i) => ({ _id: `${prefix}-${i}` }));
  let response = batch('first'), cached, urlWait, readKey;
  const options = load('pages/poem-square/poem-square.vue', {
    ...fakeTime().globals,
    ORIGINAL_POEMS_PAGE_SIZE: 10,
    getOriginalPoems: async params => { calls.push(params); return response; },
    cacheManager: { namespace: () => ({ get: key => { readKey = key; return cached; } }) },
    uni: { showToast: options => toasts.push(options.title) },
    formatErrorForLog: String
  });
  const page = options.data();
  for (const [name, fn] of Object.entries(options.methods)) page[name] = fn.bind(page);
  for (const [name, getter] of Object.entries(options.computed)) Object.defineProperty(page, name, { get: () => getter.call(page) });
  page.applyLocalState = patch => Object.assign(page, patch);
  page.$nextTick = callback => Promise.resolve().then(callback);
  page.normalizePoemCardPost = value => value;
  page.syncLikeStatusFromCache = () => {};
  page.convertCloudUrls = async () => { if (urlWait) await urlWait; };

  await page.getPostList();
  assert.equal(calls[0].randomPoems, false);
  assert.equal(calls[0].excludePostIds, undefined, 'default chronological mode omits excludePostIds');
  response = batch('second');
  await page.getPostList();
  assert.equal(calls[1].page, 1);
  assert.equal(calls[1].excludePostIds, undefined);
  assert.equal(page.postList.length, 20);

  const pending = deferred();
  response = pending.promise;
  let staleCallback = false;
  const oldRequest = page.getPostList(() => { staleCallback = true; });
  assert.equal(calls[2].page, 2);
  cached = batch('cached-refresh');
  page.getIndexData();
  assert.equal(readKey, 'page:0:size:10:poem:true:orig:true', 'poem-square reads standard chronological cache key');
  pending.resolve(batch('old-page'));
  await oldRequest;
  assert.deepEqual(Array.from(page.postList, row => row._id), cached.map(row => row._id), 'refreshing from cache discards an in-flight old page');
  assert.equal(staleCallback, false);
  assert.equal(page._loadingLock, false);

  page.page = 0;
  response = batch('network-refresh');
  await page.getPostList(undefined, { forceRefresh: true });
  assert.equal(calls.at(-1).page, 0);
  assert.equal(calls.at(-1).excludePostIds, undefined);
  assert.equal(page.postList[0]._id, 'network-refresh-0');

  const images = deferred();
  urlWait = images.promise;
  page.page = 0;
  response = batch('stale-images');
  const oldImages = page.getPostList();
  await drain();
  urlWait = null;
  cached = batch('new-session');
  page.getIndexData();
  images.resolve();
  await oldImages;
  assert.equal(page.postList[0]._id, 'new-session-0', 'slow image conversion cannot overwrite a newer reading session');

  // Random mode still forwards displayed IDs on load-more and clears them on page 0 refresh.
  page.randomPoemOrder = true;
  page.page = 0;
  response = batch('rand-first');
  await page.getPostList();
  assert.equal(calls.at(-1).randomPoems, true);
  assert.deepEqual(Array.from(calls.at(-1).excludePostIds), []);
  response = batch('rand-second');
  await page.getPostList();
  assert.deepEqual(Array.from(calls.at(-1).excludePostIds), batch('rand-first').map(row => row._id), 'random mode forwards every displayed ID when loading more');
  page.page = 0;
  response = batch('rand-refresh');
  await page.getPostList(undefined, { forceRefresh: true });
  assert.deepEqual(Array.from(calls.at(-1).excludePostIds), [], 'random mode refresh clears seen IDs');
  assert.deepEqual(toasts, []);
}

async function main() {
  await testServer(); await testRandomServer(); await testCache(); await testPage();
  console.log('original poem order: PASS — chronological default without random insertions, legacy originalMix compatibility, visibility, V1/V2, pagination, cache and refresh races');
  console.log('random poem refresh: PASS — database sampling, visibility, pagination and cache bypass');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
