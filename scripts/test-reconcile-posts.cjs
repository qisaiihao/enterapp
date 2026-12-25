'use strict';

const assert = require('node:assert/strict');
const { matches } = require('./helpers/posts-memory-db.cjs');
const {
  planChanges, audit, apply, derived, move, recountPost, restore, restoreOne, ensurePrivate, ARCHIVE
} = require('./reconcile-posts.cjs');

// 模拟 @cloudbase/node-sdk 的原生接口。读取只返回投影，事务只能通过 doc 写入。
const command = {
  gt: value => ({ $gt: value }), and: list => ({ $and: list }), or: list => ({ $or: list }),
  remove: () => Symbol.for('remove'), set: value => ({ [Symbol.for('replace')]: value })
};
function project(row, fields) {
  const result = { _id: row._id };
  for (const name of Object.keys(fields)) {
    const [key, child] = name.split('.');
    if (!Object.hasOwn(row, key)) continue;
    if (!child) result[key] = structuredClone(row[key]);
    else if (Object.hasOwn(row[key], child)) (result[key] ||= {})[child] = structuredClone(row[key][child]);
  }
  return result;
}

function memory(initial, inject = () => {}) {
  const tables = structuredClone({ [ARCHIVE]: [], ...initial });
  let tail = Promise.resolve();
  const db = {
    command, tables,
    collection(table) {
      return { where(filter) {
        const read = () => tables[table].filter(row => matches(row, filter));
        let fields = {}, limit = 500;
        return {
          field(value) { fields = value; return this; },
          orderBy(key, order) { assert.equal(key, '_id'); assert.equal(order, 'asc'); return this; },
          limit(n) { limit = n; return this; },
          async get() {
            const rows = read().sort((a, b) => a._id > b._id ? 1 : -1);
            return { data: rows.slice(0, limit).map(row => project(row, fields)) };
          },
          async count() {
            const result = { total: read().length };
            inject(table, 'count', result);
            return result;
          }
        };
      } };
    },
    runTransaction(work) {
      const job = tail.then(async () => {
        const draft = structuredClone(tables);
        const result = await work({ collection(table) {
          return { doc(id) {
            const rows = draft[table];
            const index = () => rows.findIndex(row => row._id === id);
            return {
              id,
              async get() {
                const data = structuredClone(rows[index()] || null);
                inject(table, 'get', data);
                return { data };
              },
              async set(value) {
                assert.equal(Object.hasOwn(value, '_id'), false);
                assert.equal(index(), -1, 'cannot overwrite a pre-existing document');
                rows.push({ ...structuredClone(value), _id: id });
                inject(table, 'set', value);
                return { updated: 1 };
              },
              async update(patch) {
                const row = rows[index()];
                if (!row) return { updated: 0 };
                for (const [key, value] of Object.entries(patch)) {
                  if (value === command.remove()) delete row[key];
                  else if (value?.[Symbol.for('replace')]) row[key] = structuredClone(value[Symbol.for('replace')]);
                  else if (key === 'growthCounts') row[key] = { ...row[key], ...structuredClone(value) };
                  else row[key] = structuredClone(value);
                }
                inject(table, 'update', row);
                return { updated: 1 };
              },
              async delete() {
                if (index() < 0) return { deleted: 0 };
                const [removed] = rows.splice(index(), 1);
                inject(table, 'delete', removed);
                return { deleted: 1 };
              }
            };
          } };
        } });
        Object.assign(tables, draft);
        return result;
      });
      tail = job.catch(() => {});
      return job;
    }
  };
  return db;
}

function seed() {
  return {
    post_cleanup_jobs: [],
    posts: [
      { _id: 'p', _openid: '123456', realAuthorOpenid: 'author', visibility: 'self', votes: 4, commentCount: 0 },
      { _id: 'other', _openid: 'author', isHidden: true, votes: 1, commentCount: 1 }
    ],
    comments: [
      { _id: 'c', postId: 'p' }, { _id: 'reply', parentId: 'c', postId: 'p' },
      { _id: 'lost', postId: 'gone', content: '保留原始内容', createTime: new Date(1234), imageUrls: ['file'] }
    ],
    votes_log: [
      { _id: 'a', type: 'post', postId: 'p' }, { _id: 'b', type: 'post', postId: 'other' },
      { _id: 'comment-like', type: 'comment', postId: 'p', commentId: 'reply' },
      { _id: 'gone-post', type: 'post', postId: 'gone' },
      { _id: 'gone-comment', type: 'comment', postId: 'gone', commentId: 'lost' }
    ],
    portfolio_items: [{ _id: 'item', folderId: 'f', postId: 'gone' }],
    portfolio_folders: [{ _id: 'f', itemCount: 1 }],
    favorites: [{ _id: 'fav', folderId: 'f', postId: 'gone' }, { _id: 'keep', folderId: 'f', postId: 'p' }],
    favorite_folders: [{ _id: 'f', itemCount: 2 }],
    users: [
      { _id: 'u', _openid: 'author', growthCounts: { seed: 1, leaf: 1, legacy: 3 } },
      { _id: 'v', _openid: '123456', growthCounts: { seed: 5 } }
    ]
  };
}

function normalized({ [ARCHIVE]: ignored, ...tables }) {
  return Object.fromEntries(Object.entries(tables).map(([name, rows]) =>
    [name, rows.slice().sort((a, b) => a._id.localeCompare(b._id))]));
}

async function roundtrip() {
  const db = memory(seed());
  const before = structuredClone(db.tables);
  const plan = await audit(db, 'offline');
  assert.deepEqual(db.tables, before, 'audit is read-only');
  assert.deepEqual(plan.totals, {
    postVotes: 1, commentVotes: 1, comments: 1, favorites: 1, portfolio_items: 1,
    voteFixes: 1, commentFixes: 2, voteDelta: -3, commentDelta: 1
  });
  assert.notEqual((await audit(db, 'other-env')).digest, plan.digest);
  assert.equal((await audit(db, 'offline')).digest, plan.digest);
  const run = 'roundtrip';
  await apply(db, run, plan);
  const { tables } = db;
  assert.deepEqual((await audit(db, 'offline')).changes, []);
  assert.equal(tables.posts[0].votes, 1, 'comment likes are excluded from post votes');
  assert.equal(tables.posts[0].commentCount, 2, 'replies are included');
  assert.equal(tables.posts[1].commentCount, 0);
  assert.deepEqual(tables.comments.map(c => c._id), ['c', 'reply']);
  assert.deepEqual(tables.votes_log.map(v => v._id), ['a', 'b', 'comment-like']);
  assert.equal(tables.favorite_folders[0].itemCount, 1);
  assert.deepEqual(tables.portfolio_folders[0], { _id: 'f', itemCount: 0, postCount: 0 });
  assert.deepEqual(tables.users[0].growthCounts, { seed: 2, leaf: 0, flower: 0, peach: 0, legacy: 3 });
  assert.deepEqual(tables.users[1], before.users[1]);
  assert.deepEqual(tables[ARCHIVE].find(a => a.target === 'lost').original, before.comments[2]);
  assert.equal(tables[ARCHIVE].length, 10);
  await derived(db, run);
  assert.equal(tables[ARCHIVE].length, 10, 'replaying derived counts must not duplicate backups');
  await restore(db, run);
  assert.deepEqual(normalized(tables), normalized(before), 'restore includes original IDs, dates and absent fields');
  assert.ok(tables[ARCHIVE].every(a => a.restoredAt instanceof Date));
  const restored = structuredClone(tables);
  await restore(db, run);
  await assert.rejects(derived(db, run), /UNKNOWN_OR_RESTORED_RUN/);
  assert.deepEqual(tables, restored);
  assert.equal((await audit(db, 'offline')).digest, plan.digest);
}

async function safety() {
  for (const [modify, expected] of [
    [s => { s.posts = []; }, /POST_SCAN_INVALID/],
    [s => { s.votes_log[0].type = 'other'; }, /UNKNOWN_VOTE_TYPE/],
    [s => { s.votes_log[2].commentId = 'lost'; }, /CHECK_COMMENT_PARENT/],
    [s => { delete s.favorites[0].postId; }, /MISSING_POST_KEY/],
    [s => { s.posts[0].votes = '4'; }, /CHECK_NON_NUMERIC_COUNTER/]
  ]) {
    const input = seed();
    modify(input);
    assert.throws(() => planChanges(input), expected);
  }
  const plan = planChanges(seed());
  const orphan = plan.changes.find(c => c.id === 'gone-comment');
  const post = plan.changes.find(c => c.id === 'p');
  for (const [modify, fn, change, expected] of [
    [s => s.posts.push({ _id: 'gone' }), move, orphan, /POST_RESTORED/],
    [s => s.post_cleanup_jobs.push({ _id: 'gone' }), move, orphan, /CLEANUP_PENDING/],
    [s => { s.comments[2].postId = 'p'; }, move, orphan, /COMMENT_MOVED/],
    [s => { s.votes_log[4].postId = 'p'; }, move, orphan, /RELATION_CHANGED/],
    [s => { s.posts[0].votes++; }, recountPost, post, /COUNTER_CHANGED/],
    [s => s.comments.push({ _id: 'new', postId: 'p' }), recountPost, post, /DETAIL_CHANGED/]
  ]) {
    const input = seed();
    modify(input);
    const db = memory(input);
    await assert.rejects(fn(db, 'race', change), expected);
    assert.deepEqual(db.tables, { [ARCHIVE]: [], ...input });
  }
  for (const [table, operation, fn, change] of [
    [ARCHIVE, 'set', move, orphan], ['votes_log', 'delete', move, orphan], ['posts', 'update', recountPost, post]
  ]) {
    const db = memory(seed(), (name, op) => {
      if (name === table && op === operation) throw Error('injected failure');
    });
    await assert.rejects(fn(db, 'failure', change), /injected failure/);
    assert.deepEqual(db.tables, { [ARCHIVE]: [], ...seed() }, 'source and backup roll back together');
  }
  const corrupt = memory(seed(), (table, op, row) => {
    if (table === ARCHIVE && op === 'get' && row) row.original = {};
  });
  await assert.rejects(move(corrupt, 'bad', orphan), /BACKUP_MISMATCH/);
  assert.deepEqual(corrupt.tables, { [ARCHIVE]: [], ...seed() });
  const drift = memory(seed(), (table, op, result) => { if (op === 'count') result.total++; });
  await assert.rejects(audit(drift, 'offline'), /SCAN_CHANGED_RETRY/);

  const db = memory(seed());
  await move(db, 'undo', orphan);
  await recountPost(db, 'undo', post);
  db.tables.posts[0].votes = 2;
  db.tables.votes_log.push({ _id: orphan.id, postId: 'p' });
  const before = structuredClone(db.tables);
  for (const row of db.tables[ARCHIVE]) {
    await assert.rejects(restoreOne(db, 'different-run', row._id), /BAD_ARCHIVE/);
    await assert.rejects(restoreOne(db, 'undo', row._id), /RESTORE_CONFLICT/);
  }
  assert.deepEqual(db.tables, before, 'restore cannot overwrite later user edits');

  const mismatch = memory(seed(), (table, op, row) => {
    if (table === 'posts' && op === 'update' && row.votes === 4) row.votes = 9;
  });
  await recountPost(mismatch, 'verify', post);
  const adjusted = structuredClone(mismatch.tables);
  await assert.rejects(restoreOne(mismatch, 'verify', adjusted[ARCHIVE][0]._id), /RESTORE_MISMATCH/);
  assert.deepEqual(mismatch.tables, adjusted, 'restore verification failure rolls back the write and the marker');
}

async function pagesAndAcl() {
  const db = memory(seed());
  db.tables.comments.push(...Array.from({ length: 1001 }, (_, i) => ({ _id: 'page-' + i, postId: 'p' })));
  const plan = await audit(db, 'offline');
  assert.equal(plan.changes.find(c => c.id === 'p').after.commentCount, 1003);
  const manager = {
    database: { listCollections: async () => ({ Collections: [{ CollectionName: ARCHIVE }] }) },
    commonService: () => ({ call: async () => ({ AclTag: 'READONLY' }) })
  };
  await assert.rejects(ensurePrivate(manager, 'offline', true), /ARCHIVE_NOT_PRIVATE/);
  manager.commonService = () => ({ call: async () => ({ AclTag: 'ADMINONLY' }) });
  await ensurePrivate(manager, 'offline', false);
}

async function interruptedRun() {
  let fail = true;
  const db = memory(seed(), (table, op) => {
    if (fail && table === 'users' && op === 'update') throw new Error('interrupted');
  });
  await assert.rejects(apply(db, 'resume', await audit(db, 'offline')), /interrupted/);
  assert.deepEqual((await audit(db, 'offline')).changes, [], 'committed relations must not be moved twice');
  assert.equal(db.tables[ARCHIVE].filter(a => a.table === 'users').length, 0);
  assert.deepEqual(db.tables.users, seed().users);
  fail = false;
  await derived(db, 'resume');
  assert.equal(db.tables[ARCHIVE].length, 10);
  assert.equal(db.tables.users[0].growthCounts.seed, 2);
  await restore(db, 'resume');
  assert.deepEqual(normalized(db.tables), normalized(seed()));
}

(async () => {
  await pagesAndAcl();
  await safety();
  await roundtrip();
  await interruptedRun();
  console.log('PASS local post reconciliation, archive ACL, rollback, stale plans, counts and restore');
})().catch(error => { console.error(error); process.exitCode = 1; });
