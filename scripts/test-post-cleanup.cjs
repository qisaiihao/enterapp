'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'post-cleanup-offline' });
const command = cloud.database().command;

function fixture(overrides = {}, options = {}) {
  const state = { actor: 'owner', files: [], storageError: false };
  const memory = memoryDb({
    adminConfig: [{ _id: 'admin', adminPoemIds: ['moderator'] }],
    users: [
      { _id: 'author', _openid: 'owner', growthCounts: { seed: 3, leaf: 2 }, password: 'test' },
      { _id: 'admin', _openid: 'staff', poemId: 'moderator' }
    ],
    posts: [
      { _id: 'p', _openid: '123456', realAuthorOpenid: 'owner', isAnonymous: true,
        schemaVersion: 2, publishMode: 'poem', votes: 7, imageUrls: ['cloud://post'] },
      { _id: 'q', _openid: 'reader', votes: 10 }
    ],
    comments: [{ _id: 'c', _openid: 'reader', postId: 'p', imageUrls: ['cloud://comment'] }],
    votes_log: [
      { _id: 'v1', postId: 'p', type: 'post' },
      { _id: 'v2', postId: 'p', commentId: 'c', type: 'comment' },
      { _id: 'legacy', commentId: 'c', type: 'comment' },
      { _id: 'other', postId: 'q', type: 'post' }
    ],
    favorites: [{ _id: 'f', postId: 'p', folderId: 'ff' }, { _id: 'fq', postId: 'q', folderId: 'ff' }],
    portfolio_items: [{ _id: 't', postId: 'p', folderId: 'pf' }, { _id: 'tq', postId: 'q', folderId: 'pf' }],
    favorite_folders: [{ _id: 'ff', itemCount: 99 }],
    portfolio_folders: [{ _id: 'pf', itemCount: 0, postCount: 12 }],
    messages: [{ _id: 'm', postId: 'p', commentId: 'c' }],
    post_reports: [{ _id: 'r', postId: 'p' }],
    post_cleanup_jobs: [],
    ...overrides
  }, command, options);
  const { db, tables } = memory;
  // Reproduce the older SDK's document-only transaction API and missing-doc exception.
  const transaction = db.runTransaction;
  db.runTransaction = action => transaction(tx => action({
    collection(name) {
      const table = tx.collection(name);
      return { doc(id) {
        const ref = table.doc(id);
        return { ...ref, async get() {
          const result = await ref.get();
          if (!result.data) throw new Error('document with _id ' + id + ' does not exist');
          return result;
        } };
      } };
    }
  }));

  function entry(name) {
    const filename = path.join(__dirname, '../functions', name, 'index.js');
    const load = createRequire(filename);
    const context = {
      exports: {}, Date, console: { log() {}, error() {}, warn() {} },
      require(id) {
        if (id !== 'wx-server-sdk') return load(id);
        return {
          init() {}, database: () => db, getWXContext: () => ({ OPENID: state.actor }),
          async deleteFile({ fileList }) {
            if (state.storageError && fileList.includes('cloud://comment')) throw new Error('offline');
            state.files.push(...fileList);
            return { fileList: fileList.map(fileID => ({ fileID, status: 0 })) };
          }
        };
      }
    };
    vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
    return context.exports.main;
  }
  const owner = entry('deletePost'), admin = entry('adminManager'), cancel = entry('cancelAccount');
  return {
    state, tables,
    remove: (postId = 'p') => owner({ postId, openid: 'owner' }),
    moderate: (postId = 'p') => admin({ action: 'deletePost', postId, openid: 'staff' }),
    cancel: (password = 'test') => cancel({ password })
  };
}

function verifyDeletion({ tables, state }) {
  for (const [table, ids] of Object.entries({
    posts: ['q'], comments: [], votes_log: ['other'], favorites: ['fq'], portfolio_items: ['tq'],
    messages: ['m'], post_reports: ['r'], post_cleanup_jobs: []
  })) assert.deepEqual(tables[table].map(row => row._id), ids, table);
  assert.deepEqual(tables.users[0].growthCounts, { seed: 3, leaf: 1 });
  assert.equal(tables.favorite_folders[0].itemCount, 1);
  assert.equal(tables.portfolio_folders[0].itemCount, 1);
  assert.equal(tables.portfolio_folders[0].postCount, 1);
  assert.deepEqual(state.files, [], 'ordinary deletions preserve cloud files, including saved drafts');
}

(async () => {
  for (const admin of [false, true]) {
    const h = fixture();
    h.state.actor = 'reader';
    assert.equal((await h.remove()).success, false);
    assert.equal((await h.moderate()).success, false);
    assert.equal(h.tables.posts.length, 2);
    assert.equal(h.tables.post_cleanup_jobs.length, 0);
    h.state.actor = admin ? 'staff' : 'owner';
    for (let i = 0; i < 105; i++) {
      h.tables.comments.push({ _id: 'reply-' + i, postId: 'p', parentId: 'c' });
      h.tables.votes_log.push({ _id: 'reply-like-' + i, type: 'comment', commentId: 'reply-' + i });
      h.tables.votes_log.push({ _id: 'like-' + i, type: 'post', postId: 'p' });
      h.tables.favorites.push({ _id: 'favorite-' + i, postId: 'p', folderId: i % 2 ? 'ff' : 'gone' });
      h.tables.portfolio_items.push({ _id: 'item-' + i, postId: 'p', folderId: 'pf' });
    }
    const action = admin ? h.moderate : h.remove;
    assert.equal((await action()).success, true);
    verifyDeletion(h);
    assert.equal((await action()).success, admin, 'preserve the original missing-post API contract');
    verifyDeletion(h);
  }

  {
    let fail = true;
    const h = fixture({}, { beforeWrite({ name }) {
      if (fail && name === 'post_cleanup_jobs') throw new Error('transaction interrupted');
    } });
    assert.equal((await h.remove()).success, false);
    assert.equal(h.tables.users[0].growthCounts.leaf, 2);
    assert.equal(h.tables.posts.length, 2);
    assert.equal(h.tables.comments.length, 1);
    fail = false;
    const results = await Promise.all([h.remove(), h.remove()]);
    assert.ok(results.some(result => result.success));
    verifyDeletion(h);
  }

  {
    let fail = true;
    const h = fixture({}, { beforeWrite({ name }) {
      if (name === 'post_cleanup_jobs') {
        // Interaction already committed when the delete transaction closes.
        h.tables.comments.push({ _id: 'last', postId: 'p' });
        h.tables.votes_log.push({ _id: 'last-like', commentId: 'last', type: 'comment' });
      }
      if (fail && name === 'portfolio_folders') throw new Error('folder update interrupted');
    } });
    assert.equal((await h.remove()).success, false);
    assert.equal(h.tables.posts.length, 1);
    assert.equal(h.tables.post_cleanup_jobs[0].kind, 'post');
    assert.equal(h.tables.portfolio_items.length, 2);
    assert.equal(h.tables.users[0].growthCounts.leaf, 1);
    h.state.actor = 'reader';
    assert.equal((await h.remove()).success, false);
    fail = false;
    h.state.actor = 'owner';
    assert.equal((await h.remove()).success, true);
    verifyDeletion(h);
  }

  {
    const h = fixture();
    h.state.storageError = true;
    assert.equal((await h.cancel()).code, 'CANCEL_INCOMPLETE');
    assert.equal(h.tables.post_cleanup_jobs[0].kind, 'account');
    assert.equal(h.tables.posts.length, 1);
    assert.equal(h.tables.comments.length, 1);
    assert.equal((await h.remove()).success, false);
    h.state.actor = 'staff';
    assert.equal((await h.moderate()).success, false);
    h.state.actor = 'owner';
    h.state.storageError = false;
    assert.equal((await h.cancel('wrong')).code, 'PASSWORD_MISMATCH');
    assert.equal((await h.cancel()).success, true);
    assert.equal(h.tables.post_cleanup_jobs.length, 0);
    assert.equal(h.tables.comments.length, 0);
    assert.deepEqual(h.state.files.sort(), ['cloud://comment', 'cloud://post']);
    assert.deepEqual(h.tables.users.map(row => row._id), ['admin']);
  }
  console.log('PASS post cleanup: owner/admin authorization, pagination, late interactions, growth rollback, retry, account file cleanup');
})().catch(error => { console.error(error); process.exitCode = 1; });
