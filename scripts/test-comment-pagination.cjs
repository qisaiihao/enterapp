'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'comment-pagination-offline' });
const command = cloud.database().command;
const filename = path.resolve(__dirname, '../functions/getComments/index.js');
const load = createRequire(filename);
const { membershipId } = require('../functions/societyManager/lib/common');
const source = fs.readFileSync(filename, 'utf8');
const id = i => 'c' + (5 - Math.floor(i / 37)) + '-' + String(i).padStart(3, '0');

function fixture({ length = 143, dates = true } = {}) {
  // 每 37 条同一毫秒，下一组的 ID 更小，避免只按时间或只按 ID 翻页也能通过。
  const rows = Array.from({ length }, (_, i) => {
    const time = Date.UTC(2026, 11, 1) + Math.floor(i / 37);
    const row = {
      _id: id(i), postId: 'p', createTime: dates ? new Date(time) : time,
      _openid: i % 2 ? 'writer' : 'reader', content: 'comment-' + i, likes: i
    };
    if (i === 1 || i === 29 || (i >= 30 && i < 60) || i === 117) row.parentId = id(0);
    if (i === 61 || i === 119) row.parentId = id(60);
    if (i === 2 || i === 30) Object.assign(row, {
      isAnonymous: true, realAuthorOpenid: 'private-marker', authorName: 'private-marker',
      authorAvatar: 'cloud://private-marker', replyToAuthorName: 'private-marker'
    });
    if (i === 30) row.imageUrls = ['cloud://next-page'];
    return row;
  });
  const mem = memoryDb({
    posts: [
      { _id: 'p', _openid: 'writer', visibility: 'public', commentCount: rows.length },
      { _id: 'q', _openid: '123456', realAuthorOpenid: 'private-marker', schemaVersion: 2, commentCount: 2 },
      { _id: 'empty', _openid: 'writer', commentCount: 0 }
    ],
    comments: [
      ...rows.slice().reverse(),
      { _id: 'q1', _openid: 'reader', postId: 'q', createTime: 10, authorName: 'private-marker' },
      { _id: 'q2', _openid: 'writer', postId: 'q', createTime: 11, parentId: 'q1', replyToAuthorName: 'private-marker' }
    ],
    users: [
      { _openid: 'reader', nickName: '读者', avatarUrl: 'cloud://reader' },
      { _openid: 'writer', nickName: '作者', avatarUrl: 'https://writer' }
    ],
    votes_log: [
      { _openid: 'reader', type: 'comment', commentId: id(1) },
      { _openid: 'reader', type: 'comment', commentId: id(30) },
      { _openid: 'reader', type: 'comment', commentId: id(117) },
      { _openid: 'reader', type: 'post', commentId: id(2) },
      { _openid: 'writer', type: 'comment', commentId: id(0) }
    ],
    societies: [{ _id: 's', status: 'active' }],
    society_members: [{ _id: membershipId('s', 'reader'), status: 'active' }]
  }, command);
  const queries = [], files = [];
  const db = { ...mem.db, collection(name) {
    const table = mem.db.collection(name);
    if (name !== 'comments') return table;
    return { where(filter) {
      let query = table.where(filter);
      const read = { order: [] };
      return {
        orderBy(key, direction) {
          read.order.push([key, direction]);
          query = query.orderBy(key, direction);
          return this;
        },
        limit(n) { read.limit = n; query = query.limit(n); return this; },
        async get() { queries.push(read); return query.get(); }
      };
    } };
  } };
  const sdk = {
    viewer: 'reader', init() {}, database: () => db, getWXContext: () => ({ OPENID: sdk.viewer }),
    async getTempFileURL({ fileList }) {
      files.push(...fileList);
      return { fileList: fileList.map(fileID => ({ fileID, status: 0, tempFileURL: fileID.replace('cloud://', 'https://') })) };
    }
  };
  const scope = { exports: {}, Date, console, require: key => key === 'wx-server-sdk' ? sdk : load(key) };
  vm.runInNewContext(source, scope, { filename });
  async function read(args = {}) {
    const event = { postId: 'p', pageSize: 30, ...args };
    const start = mem.calls.length;
    const before = queries.length;
    const result = structuredClone(await scope.exports.main(event));
    if (result.success) {
      assert.deepEqual(queries.slice(before), [{
        order: [['createTime', 'asc'], ['_id', 'asc']], limit: event.pageSize + 1
      }], '每页只读取本页及一条用于判断后续数据的记录');
      const reads = mem.calls.slice(start).filter(call => ['posts', 'comments'].includes(call.name));
      assert.deepEqual(reads.map(call => [call.name, call.op]), [['posts', 'get'], ['comments', 'get']]);
    }
    return result;
  }
  return { rows, read, queries, files, sdk, tables: mem.tables };
}

function verifyPage(result, rows, end, total) {
  assert.equal(result.success, true, result.message);
  assert.equal(result.commentCount, total);
  assert.equal(result.hasMore, end < total);
  const last = rows.at(-1);
  assert.deepEqual(result.nextCursor, result.hasMore ? {
    postId: 'p', id: last._id, createTime: last.createTime instanceof Date ? last.createTime.toISOString() : last.createTime
  } : null);
  const parents = rows.filter(row => !row.parentId).map(row => row._id);
  assert.deepEqual(result.comments.map(row => row._id), parents);
  for (const row of result.comments) {
    assert.deepEqual(row.replies.map(reply => reply._id), rows.filter(c => c.parentId === row._id).map(c => c._id));
  }
  const detached = rows.filter(row => row.parentId && !parents.includes(row.parentId));
  assert.deepEqual(result.detachedReplies.map(row => [row._id, row.parentId]), detached.map(row => [row._id, row.parentId]));
  assert.ok(!JSON.stringify(result).includes('private-marker'));
}

async function checkPages(dates, pageSize) {
  const h = fixture({ dates });
  let cursor;
  for (let start = 0; start < h.rows.length; start += pageSize) {
    const result = await h.read({ pageSize, cursor });
    const page = h.rows.slice(start, start + pageSize);
    verifyPage(result, page, start + page.length, h.rows.length);
    cursor = result.nextCursor;
    if (start === 0) {
      const first = result.comments[0];
      assert.equal(first.canDelete, true);
      assert.equal(first.liked, false);
      assert.equal(first.authorAvatar, 'https://reader');
      assert.equal(first.replies[0].liked, true);
      assert.equal(first.replies[0].canDelete, false);
      assert.equal(result.comments[1].liked, false);
      assert.equal(result.comments[1]._openid, '123456');
      if (pageSize === 30) assert.ok(!h.files.includes('cloud://next-page'), '不应为下一页预先换链');
    }
    if (start === 30) {
      assert.deepEqual(result.comments, [], '整页都是前一楼的回复，也必须继续翻页');
      const [reply] = result.detachedReplies;
      assert.equal(reply._openid, '123456');
      assert.equal(reply.authorName, '匿名用户');
      assert.equal(reply.replyToAuthorName, '匿名用户');
      assert.equal(reply.canDelete, true);
      assert.equal(reply.liked, true);
      assert.equal(reply.likes, 30);
      assert.deepEqual(reply.imageUrls, ['https://next-page']);
    }
    if (start <= 117 && start + pageSize > 117) {
      assert.equal(result.detachedReplies.find(row => row._id === id(117)).liked, true);
    }
  }
}

async function checkAccess() {
  const h = fixture();
  const { nextCursor: cursor } = await h.read();
  const post = h.tables.posts[0];
  Object.assign(post, { visibility: 'society', visibilitySocietyId: 's', isHidden: true });
  assert.equal((await h.read({ cursor })).success, true);
  h.tables.society_members[0].status = 'left';
  assert.equal((await h.read({ cursor, openid: 'writer' })).code, 'POST_HIDDEN');
  post.visibility = 'self';
  assert.equal((await h.read({ cursor })).code, 'POST_HIDDEN');
  post.isDeleted = true;
  assert.equal((await h.read({ cursor })).code, 'POST_NOT_FOUND');
  h.sdk.viewer = '';
  assert.equal((await h.read({ cursor })).code, 'NO_OPENID');
  assert.equal(h.queries.length, 2, '权限失效后不再读取评论');

  h.sdk.viewer = 'reader';
  const first = await h.read({ postId: 'q', pageSize: 1 });
  const next = await h.read({ postId: 'q', pageSize: 1, cursor: first.nextCursor });
  assert.equal(next.postIsAnonymous, true);
  assert.equal(first.comments[0].canDelete, true);
  assert.equal(next.detachedReplies[0]._openid, '123456');
  assert.equal(next.detachedReplies[0].canDelete, false);
  assert.ok(!JSON.stringify([first, next]).includes('private-marker'));
}

async function run() {
  await checkPages(true, 30);
  await checkPages(false, 50);
  await checkAccess();
  const h = fixture({ length: 62 });
  const { nextCursor: cursor } = await h.read();
  // 删除游标本身和它之前的一行，下一页首行仍是第 31 条。
  h.tables.comments = h.tables.comments.filter(row => ![id(3), cursor.id].includes(row._id));
  h.tables.posts[0].commentCount = 60;
  const next = await h.read({ cursor });
  verifyPage(next, h.rows.slice(30, 60), 58, 60);
  verifyPage(await h.read({ cursor: next.nextCursor }), h.rows.slice(60), 60, 60);
  verifyPage(await h.read({ postId: 'empty' }), [], 0, 0);
  const exact = fixture({ length: 30 });
  verifyPage(await exact.read(), exact.rows, 30, 30);
  const invalid = fixture();
  for (const pageSize of [0, -1, 51, 1.5, '30', true, null]) {
    assert.equal((await invalid.read({ pageSize })).success, false, '非法 pageSize ' + pageSize);
  }
  for (const bad of [{}, 'cursor', [], { ...cursor, postId: 'q' }, { ...cursor, id: '' },
    { ...cursor, id: 123 }, { ...cursor, createTime: 'not-a-date' }, { ...cursor, createTime: null }]) {
    assert.equal((await invalid.read({ cursor: bad })).success, false, '非法游标 ' + JSON.stringify(bad));
  }
  assert.equal(invalid.queries.length, 0);
  console.log('评论分页测试通过，包含同毫秒排序、跨页回复、匿名、权限变化、删除游标、点赞和参数校验。');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
