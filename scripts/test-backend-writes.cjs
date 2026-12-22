const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'test-backend-writes' });
const command = cloud.database().command;
const owner = { _id: 'u', _openid: 'owner', nickName: 'Before', signatureUrl: 'sig' };
const timer = { Type: 'Timer', TriggerName: 'profile-sync-recovery' };
const wake = { userId: 'u', openid: 'owner' };
const quiet = { log() {}, error() {}, warn() {} };

function runtime(mem, name, options = {}) {
  const file = path.resolve(__dirname, '../functions', name, 'index.js');
  const local = createRequire(file);
  const sdk = {
    init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: options.timer ? '' : options.user || 'owner' }),
    async callFunction(request) {
      if (request.name === 'syncUserPostsMetadata') throw Error('lost wakeup');
      assert.equal(request.name, 'contentCheck');
      options.beforeAudit?.();
      return { result: { success: true, passed: true } };
    }
  };
  const scope = {
    exports: {}, process, console: quiet, global: options.tcb ? { tcb: sdk } : {},
    require: key => key === 'wx-server-sdk' ? sdk : local(key)
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), scope, { filename: file });
  return event => scope.exports.main(event, {});
}

async function comments() {
  const post = { _id: 'p', _openid: 'writer', isPoem: true, isOriginal: true, commentCount: 1 };
  const parent = { _id: 'r', _openid: 'parent', postId: 'p' };
  let failCounter = false;
  const mem = memoryDb({ users: [owner], posts: [post], comments: [parent], messages: [] }, command, {
    beforeWrite({ name }) { if (name === 'posts' && failCounter) throw Error('failed counter'); }
  });
  const submit = runtime(mem, 'addComment');
  const data = { postId: 'p', parentId: 'r', content: 'reply', requestId: 'client-submission-1' };
  const first = await submit(data);
  assert.equal(first.success, true);
  assert.equal(first.commentId, 'c_' + data.requestId);
  const replay = await submit({ ...data, retry: true });
  assert.equal(replay.replayed, true);
  assert.equal(replay.commentId, first.commentId);
  assert.equal(mem.tables.messages[0].toUserId, 'parent');
  assert.equal(mem.tables.messages.length, 1);
  assert.equal(mem.tables.posts[0].commentCount, 2);
  assert.equal((await submit({ ...data, content: 'different' })).code, 'COMMENT_CONFLICT');
  assert.equal((await runtime(mem, 'addComment', { user: 'different' })(data)).code, 'COMMENT_CONFLICT');

  failCounter = true;
  assert.equal((await submit({ ...data, requestId: 'fail-counter-123' })).success, false);
  assert.equal(mem.tables.comments.length, 2);
  assert.equal(mem.tables.posts[0].commentCount, 2);
  failCounter = false;
  assert.equal((await submit({ postId: 'p', content: 'legacy' })).success, true);
  assert.equal(mem.tables.messages[1].toUserId, 'writer');
  assert.equal(mem.tables.messages[1].contentType, 'original');
  await submit({ postId: 'p', content: 'anon', isAnonymous: true });
  assert.equal(mem.tables.messages.length, 2);

  const late = beforeAudit => runtime(mem, 'addComment', { beforeAudit })({ ...data, requestId: 'different-request' });
  assert.equal((await late(() => { mem.tables.comments[0].isDeleted = true; })).code, 'COMMENT_NOT_FOUND');
  assert.equal((await late(() => { mem.tables.posts[0].isHidden = true; })).code, 'POST_HIDDEN');
  mem.tables.posts[0].isHidden = false;
  assert.equal((await late(() => { mem.tables.posts[0].isDeleted = true; })).code, 'POST_NOT_FOUND');
  assert.equal(mem.tables.posts[0].commentCount, 4);
  assert.equal(mem.tables.messages.length, 2);
}

async function concurrentComments() {
  const mem = memoryDb({
    users: [owner], posts: [{ _id: 'p', _openid: 'writer', commentCount: 0 }], comments: [], messages: []
  }, command);
  const submit = runtime(mem, 'addComment');
  const payload = { postId: 'p', requestId: 'same-client-retry', content: 'one' };
  const results = await Promise.all([submit(payload), submit(payload), submit(payload)]);
  assert.ok(results.every(result => result.success && result.commentId === results[0].commentId));
  assert.equal(results.filter(result => !result.replayed).length, 1);
  assert.equal(mem.tables.comments.length, 1);
  assert.equal(mem.tables.posts[0].commentCount, 1);
  assert.equal(mem.tables.messages.length, 1);
  mem.tables.posts[0].visibility = 'self';
  assert.equal((await submit({ ...payload, retry: true })).code, 'POST_HIDDEN');
  assert.equal(mem.tables.messages.length, 1);
}

function fixture(options) {
  const posts = Array.from({ length: 35 }, (_, i) => ({
    _id: 'p' + String(i).padStart(2, '0'), _openid: 'owner', authorName: 'Before', authorSignature: 'sig', schemaVersion: i % 2 + 1
  }));
  posts.push({ _id: 'anon', _openid: 'owner', isAnonymous: 'true', authorName: 'secret' },
    { _id: 'anonymous', _openid: 'owner', isAnonymous: true }, { _id: 'other', _openid: 'other' });
  const mem = memoryDb({ users: [owner], posts, background_jobs: [] }, command, options);
  return { mem, save: runtime(mem, 'updateUserProfile'), sync: runtime(mem, 'syncUserPostsMetadata'),
    tick: runtime(mem, 'syncUserPostsMetadata', { timer: true }) };
}

async function profiles() {
  const { mem, save, sync, tick } = fixture();
  const tcb = runtime(mem, 'updateUserProfile', { tcb: true });
  assert.ok((await save({ nickName: 'After', avatarUrl: 'one' })).success);
  assert.ok((await tcb({ avatarUrl: 'two', signatureUrl: '' })).success);
  assert.ok((await save({ avatarUrl: 'three' })).success);
  assert.ok((await save({ nickName: 'After', avatarUrl: 'three' })).success);
  assert.equal(mem.tables.background_jobs.length, 1);
  assert.equal(mem.tables.background_jobs[0].version, 3);
  assert.equal((await sync({ ...wake, openid: 'other' })).code, 'FORBIDDEN');
  const results = await Promise.all([tick(timer), sync(wake)]);
  assert.equal(results.reduce((n, result) => n + result.updated, 0), 35);
  for (const post of mem.tables.posts.slice(0, 35)) {
    assert.equal(post.authorName, 'After');
    assert.equal(post.authorAvatar, 'three');
    assert.equal(post.authorSignature, post.schemaVersion === 2 ? undefined : '');
    assert.equal(post.authorNameSnapshot, post.schemaVersion === 2 ? undefined : 'After');
  }
  assert.equal(mem.tables.posts[35].authorName, 'secret');
  assert.ok(mem.tables.posts.slice(35).every(post => !post.authorAvatar));
  assert.equal(mem.tables.background_jobs.length, 0);
  assert.equal((await tick(timer)).processed, 0);
  await save({ nickName: 'pending' });
  mem.tables.users.length = 0;
  assert.equal((await tick(timer)).updated, 0);
  assert.equal(mem.tables.background_jobs.length, 0);
  assert.equal(mem.tables.users.length, 0);

  const failed = fixture({ beforeWrite({ name }) { if (name === 'background_jobs') throw Error('no queue'); } });
  assert.equal((await failed.save({ nickName: 'no commit' })).success, false);
  assert.equal(failed.mem.tables.users[0].nickName, 'Before');
}

async function recovery() {
  let broken = true;
  const { mem, save, tick } = fixture({
    beforeWrite({ name, op }) {
      if (broken && name === 'posts' && op === 'update' && mem.tables.background_jobs[0].cursor) throw Error('offline');
    }
  });
  await save({ nickName: 'recovered' });
  await tick(timer);
  const job = () => mem.tables.background_jobs[0];
  assert.ok(job().cursor);
  assert.equal(job().attempts, 1);
  assert.equal((await tick(timer)).processed, 0);
  broken = false;
  job().nextAt = Date.now() - 1;
  job().status = 'running';
  job().token = 'expired';
  const result = await tick(timer);
  assert.ok(result.updated > 0 && result.updated < 35);
  assert.ok(mem.tables.posts.slice(0, 35).every(post => post.authorName === 'recovered'));
  broken = true;
  await save({ nickName: 'failure' });
  for (const delay of [15, 60, 240, null]) {
    job().nextAt = 0;
    assert.equal((await tick(timer)).failed, 1);
    if (delay) assert.ok(Math.abs(job().nextAt - Date.now() - delay * 60000) < 5000);
  }
  assert.equal(job().status, 'failed');
  assert.equal(job().nextAt, undefined);
  broken = false;
  await save({ nickName: 'newest' });
  assert.equal((await tick(timer)).updated, 35);
}

async function superseded() {
  const { mem, save, sync } = fixture();
  await save({ nickName: 'old' });
  const run = mem.db.runTransaction;
  let updated = false;
  mem.db.runTransaction = async callback => {
    const result = await run(callback);
    if (result?.status === 'running' && !updated) {
      updated = true;
      await save({ nickName: 'new' });
    }
    return result;
  };
  const stale = await sync(wake);
  assert.ok(stale.updated > 0 && stale.updated < 35);
  assert.equal(mem.tables.background_jobs[0].cursor, '');
  assert.equal((await sync(wake)).updated, 35);
  assert.ok(mem.tables.posts.slice(0, 35).every(post => post.authorName === 'new'));
}

(async () => {
  for (const test of [comments, concurrentComments, profiles, recovery, superseded]) {
    await test();
    console.log('PASS backend writes:', test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
