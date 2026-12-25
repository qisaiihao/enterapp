'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { parse } = require('acorn');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'delete-comment-offline' });
const command = cloud.database().command;
const file = path.resolve(__dirname, '../functions/deleteComment/index.js');
const load = createRequire(file);
const source = fs.readFileSync(file, 'utf8');
parse(source, { ecmaVersion: 2018 });

function reply(id) {
  return { _id: id, parentId: 'root', _openid: 'peer', postId: 'p' };
}

function fixture(n = 1) {
  const replies = Array.from({ length: n }, (_, i) => reply('r' + i));
  if (n) replies[0].imageUrls = ['cloud://reply'];
  const notices = [
    { _id: 'root-msg', type: 'comment', postId: 'p', commentId: 'root' },
    { _id: 'legacy', type: 'comment', commentId: 'r0' },
    { _id: 'other-type', type: 'like', postId: 'p', commentId: 'root' },
    { _id: 'other-post', type: 'comment', postId: 'q', commentId: 'root' },
    { _id: 'unrelated', type: 'comment', postId: 'p', commentId: 'other' }
  ];
  const mem = memoryDb({
    posts: [{ _id: 'p', commentCount: n + 2, schemaVersion: 2, publishMode: 'poem' }, { _id: 'q', commentCount: 1 }],
    comments: [
      { _id: 'root', postId: 'p', _openid: 'owner', imageUrls: ['cloud://small'],
        originalImageUrls: ['cloud://large', 'cloud://small'] },
      ...replies,
      { _id: 'other', postId: 'p', _openid: 'owner' },
      { ...reply('cross-post'), postId: 'q', imageUrls: ['cloud://preserve'] }
    ],
    messages: notices, votes_log: structuredClone(notices)
  }, command);
  const state = { files: [], actor: 'owner', retries: 0, batches: [] };
  const conflict = Error('retry transaction');
  const db = {
    command,
    collection(name) {
      const ref = mem.db.collection(name);
      if (name === 'posts') throw Error('post writes must be transactional');
      return { where(filter) {
        const query = ref.where(filter);
        if (name === 'comments') return query;
        return { async remove() {
          if (state.fail === name) throw Error('cleanup interrupted');
          return query.remove();
        } };
      } };
    },
    async runTransaction(work) {
      const attempt = () => mem.db.runTransaction(async tx => {
        // wx-server-sdk 2.6.3 事务仅提供 doc，必须顺序读写。
        let writing = false;
        const removed = [];
        const result = await work({ collection(name) {
          return { doc(id) {
            const ref = tx.collection(name).doc(id);
            return {
              get() { assert.equal(writing, false); return ref.get(); },
              update(args) {
                writing = true;
                if (state.fail === name) throw Error('update interrupted');
                return ref.update(args);
              },
              remove() {
                assert.equal(name, 'comments');
                writing = true;
                removed.push(id);
                if (state.fail === id) throw Error('removal interrupted');
                return ref.remove();
              }
            };
          } };
        } });
        if (removed.length && state.conflict) throw conflict;
        if (removed.length) state.batches.push(removed);
        return result;
      });
      let result;
      try { result = await attempt(); }
      catch (error) {
        if (error !== conflict) throw error;
        state.retries++;
        state.conflict(mem.tables);
        state.conflict = null;
        result = await attempt();
      }
      if (result.removed && state.dropReply) throw Error('commit reply lost');
      return result;
    }
  };
  const scope = {
    exports: {}, console: { error() {} },
    require(id) {
      if (id !== 'wx-server-sdk') return load(id);
      return {
        init() {}, getWXContext: () => ({ OPENID: state.actor }),
        database(options) { assert.equal(options.throwOnNotFound, false); return db; },
        async deleteFile({ fileList }) {
          state.files.push(...fileList);
          if (state.fail === 'files') throw Error('file cleanup unavailable');
        }
      };
    }
  };
  vm.runInNewContext(source, scope, { filename: file });
  const remove = args => scope.exports.main({ commentId: 'root', postId: 'p', ...args });
  return { state, remove, tables: mem.tables };
}

function verify({ tables }) {
  assert.deepEqual(tables.comments.map(row => row._id), ['other', 'cross-post']);
  assert.deepEqual(tables.posts.map(row => row.commentCount), [1, 1]);
  for (const table of ['messages', 'votes_log']) {
    assert.deepEqual(tables[table].map(row => row._id), ['other-type', 'other-post', 'unrelated']);
  }
}

async function run() {
  {
    const h = fixture();
    const before = structuredClone(h.tables);
    h.state.actor = '';
    assert.equal((await h.remove()).code, 'NO_OPENID');
    h.state.actor = 'peer';
    assert.equal((await h.remove({ openid: 'owner' })).message, '无权删除该评论');
    h.state.actor = 'owner';
    assert.equal((await h.remove({ postId: 'q' })).success, false);
    assert.equal((await h.remove({ commentId: 'missing' })).success, false);
    assert.deepEqual(h.tables, before);
    assert.deepEqual(h.state.files, []);
  }
  {
    const h = fixture(1003);
    h.tables.posts[0].commentCount = -1;
    assert.equal((await h.remove({ postId: undefined })).deletedCount, 1004);
    verify(h);
    assert.ok(h.state.batches.every(batch => batch.length <= 8));
    assert.deepEqual(h.state.files.sort(), ['cloud://large', 'cloud://reply', 'cloud://small']);
    assert.equal((await h.remove()).success, false);
    verify(h);
  }
  {
    const h = fixture(2);
    h.state.actor = 'peer';
    assert.equal((await h.remove({ commentId: 'r0' })).deletedCount, 1);
    assert.equal(h.tables.posts[0].commentCount, 3);
    assert.deepEqual(h.tables.comments.map(row => row._id), ['root', 'r1', 'other', 'cross-post']);
    assert.deepEqual(h.state.files, ['cloud://reply']);
  }
  for (const step of ['comments', 'messages', 'votes_log', 'posts', 'root']) {
    const h = fixture();
    h.state.fail = step;
    assert.equal((await h.remove()).success, false, step);
    assert.equal(h.tables.posts[0].commentCount, 3, step);
    assert.equal(h.tables.comments.length, 4, step);
    if (step !== 'comments') assert.equal(h.tables.comments[0].isDeleted, true);
    h.state.fail = '';
    assert.equal((await h.remove()).deletedCount, 2);
    verify(h);
  }
  {
    const h = fixture(10);
    h.state.dropReply = true;
    assert.equal((await h.remove()).success, false);
    assert.equal(h.tables.posts[0].commentCount, 4);
    assert.ok(h.tables.comments.some(row => row._id === 'root'));
    h.state.dropReply = false;
    assert.equal((await h.remove()).deletedCount, 3);
    verify(h);
  }
  {
    const h = fixture();
    // 已在途的回复先提交，原事务回滚并重读，主评论必须等这条新回复清完才能删除。
    h.state.conflict = tables => {
      tables.comments.push({ ...reply('late'), imageUrls: ['cloud://late'] });
      tables.posts[0].commentCount++;
      tables.messages.push({ _id: 'late', type: 'comment', commentId: 'late', postId: 'p' });
    };
    assert.equal((await h.remove()).deletedCount, 3);
    assert.equal(h.state.retries, 1);
    assert.ok(h.state.files.includes('cloud://late'));
    verify(h);
  }
  {
    const h = fixture(18);
    const results = await Promise.all([h.remove(), h.remove()]);
    assert.equal(results.reduce((n, row) => n + (row.deletedCount || 0), 0), 19);
    verify(h);
  }
  {
    const h = fixture();
    h.state.fail = 'files';
    assert.equal((await h.remove()).success, true, '图片清理失败保留历史行为');
    verify(h);
  }
  console.log('评论删除测试通过，覆盖权限、跨帖、1003 条回复、并发新增及删除、事务回滚和重试。');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
