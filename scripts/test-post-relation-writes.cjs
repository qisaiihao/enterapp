'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const cloud = require('wx-server-sdk');

cloud.init({ env: 'relation-write-local-test' });
const command = cloud.database().command;

function fixture(name, { retry, fail, seed, caller = 'viewer' } = {}) {
  const folder = { _id: 'folder', _openid: 'viewer', itemCount: 0 };
  const mem = memoryDb({
    posts: [{ _id: 'p', _openid: 'author', schemaVersion: 2, publishMode: 'poem', isOriginal: true }],
    comments: [{ _id: 'c', _openid: 'author', postId: 'p', likes: 0 }],
    users: [{ _openid: 'viewer', nickName: '读者' }],
    votes_log: [], messages: [], favorites: [], portfolio_items: [],
    favorite_folders: [folder], portfolio_folders: [{ ...folder, postCount: 0 }],
    ...seed
  }, command, {
    beforeWrite({ name: table }) {
      if (table === fail) throw new Error('injected write failure');
    }
  });
  const conflict = new Error('retry transaction');
  const reads = [];
  let retried = false;
  const db = {
    ...mem.db,
    async runTransaction(work) {
      const run = () => mem.db.runTransaction(async tx => {
        // 只暴露旧版事务支持的文档操作。where/count 只能由普通数据库执行。
        const attempt = [];
        reads.push(attempt);
        const result = await work({
          collection(table) {
            const ref = tx.collection(table);
            return {
              add: ref.add,
              doc(id) {
                const doc = ref.doc(id);
                return { ...doc, async get() {
                  attempt.push(table);
                  const data = await doc.get();
                  if (!data.data && name === 'getMyProfileData') throw new Error('document does not exist');
                  return data;
                } };
              }
            };
          }
        });
        if (retry && !retried) throw conflict;
        return result;
      });
      try { return await run(); }
      catch (error) {
        if (error !== conflict) throw error;
        retried = true;
        retry(mem.tables);
        return run();
      }
    }
  };
  const filename = path.resolve(__dirname, '../functions', name, 'index.js');
  const local = createRequire(filename);
  const quiet = { log() {}, warn() {}, error() {} };
  const scope = { exports: {}, Date, console: quiet, require(id) {
    if (id === 'wx-server-sdk') return { init() {}, database: () => db, getWXContext: () => ({ OPENID: caller }) };
    if (id === './handlers/favorites') {
      const file = local.resolve(id);
      const module = { exports: {} };
      vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
        module, Date, console: quiet, require: createRequire(file)
      }, { filename: file });
      return module.exports;
    }
    return local(id);
  } };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), scope, { filename });
  const run = args => scope.exports.main({
    openid: 'viewer', postId: 'p', commentId: 'c', folderId: 'folder', action: 'addToFavorite', ...args
  }, {});
  return { run, tables: mem.tables, reads };
}

async function main() {
  for (const [name, counter, relation, id] of [
    ['likeComment', 'comments', 'votes_log'],
    ['getMyProfileData', 'favorite_folders', 'favorites', 'favoriteId'],
    ['addToPortfolio', 'portfolio_folders', 'portfolio_items', 'portfolioId']
  ]) {
    for (const options of [
      { seed: { posts: [] } },
      { seed: { posts: [{ _id: 'p', isDeleted: true }] } },
      { retry: tables => { tables.posts = []; } }
    ]) {
      const app = fixture(name, options);
      const before = structuredClone(app.tables[counter]);
      assert.equal((await app.run()).code, 'POST_NOT_FOUND', name);
      assert.equal(app.reads.length, options.retry ? 2 : 1);
      assert.ok(app.reads.every(attempt => attempt.includes('posts')));
      assert.equal(app.tables[relation].length, 0);
      assert.deepEqual(app.tables[counter], before);
      assert.equal(app.tables.messages.length, 0);
    }

    const failing = fixture(name, { fail: counter });
    const before = structuredClone(failing.tables);
    assert.equal((await failing.run()).success, false);
    assert.deepEqual(failing.tables, before, name + ' counter failure must roll back the relation');

    const saved = fixture(name, { retry() {}, caller: '' });
    const response = await saved.run();
    assert.equal(response.success, true, name);
    assert.equal(saved.tables[relation].length, 1);
    assert.equal(saved.tables.messages.length, name === 'addToPortfolio' ? 0 : 1);
    assert.deepEqual(saved.reads, [['posts', counter], ['posts', counter]]);
    if (id) {
      assert.equal(response[id], saved.tables[relation][0]._id);
      assert.equal((await saved.run()).success, false, 'duplicate in same folder');
      assert.equal(saved.tables[relation].length, 1);
      assert.equal(saved.tables[counter][0].itemCount, 1);
      if (name === 'addToPortfolio') assert.equal(saved.tables[counter][0].postCount, 1);
      else assert.equal(saved.tables.messages[0].contentType, 'original');
      for (const folder of [[], [{ _id: 'folder', _openid: 'other' }]]) {
        const invalid = fixture(name, { seed: { [counter]: folder } });
        assert.equal((await invalid.run()).code, 'FOLDER_NOT_FOUND');
        assert.equal(invalid.tables[relation].length, 0);
      }
    } else {
      assert.equal(response.likes, 1);
      assert.equal(saved.tables.comments[0].likes, 1);
      assert.equal(saved.tables.votes_log[0].type, 'comment');
      assert.equal((await saved.run()).likes, 0);
      assert.equal(saved.tables.comments[0].likes, 0);
      assert.equal(saved.tables.votes_log.length, 0);
      assert.equal(saved.tables.messages.length, 1);
    }
  }

  for (const comments of [[], [{ _id: 'c', postId: 'other' }], [{ _id: 'c', postId: 'p', isDeleted: true }]]) {
    const app = fixture('likeComment', { seed: { comments } });
    assert.equal((await app.run()).code, 'COMMENT_NOT_FOUND');
    assert.equal(app.tables.votes_log.length, 0);
    assert.equal(app.tables.messages.length, 0);
  }
  const legacy = fixture('likeComment', { seed: { votes_log: [
    { _id: 'random-legacy-id', _openid: 'viewer', type: 'comment', commentId: 'c' },
    { _id: 'post-vote', _openid: 'viewer', type: 'post', postId: 'p' }
  ] } });
  assert.equal((await legacy.run()).likes, 0, 'historical undercount cannot become negative');
  assert.deepEqual(legacy.tables.votes_log.map(row => row._id), ['post-vote']);

  const likes = fixture('likeComment');
  for (const isLiked of [false, true, true, false, false]) {
    const result = await likes.run({ isLiked });
    assert.equal(result.likes, Number(isLiked));
    assert.equal(likes.tables.comments[0].likes, Number(isLiked));
    assert.equal(likes.tables.votes_log.length, Number(isLiked));
  }
  assert.equal(likes.tables.messages.length, 1, '重复请求同一目标状态不应再次发通知');
  const simultaneous = fixture('likeComment');
  const both = await Promise.all([simultaneous.run({ isLiked: true }), simultaneous.run({ isLiked: true })]);
  assert.deepEqual(both.map(result => result.likes), [1, 1]);
  assert.equal(simultaneous.tables.votes_log.length, 1);
  assert.equal(simultaneous.tables.messages.length, 1);

  for (const name of ['getMyProfileData', 'likeComment']) {
    const app = fixture(name, { fail: 'messages' });
    assert.equal((await app.run()).success, true, 'optional notification failed after commit');
  }
  console.log('PASS post relation writes, transaction retries, deletion, rollback, old IDs and notifications');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
