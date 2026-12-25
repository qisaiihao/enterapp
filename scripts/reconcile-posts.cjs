'use strict';

// Local management command. A read-only audit prints only counts and a digest.
// --apply requires the digest of the exact changes reviewed in this environment.
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { createManager, listCollectionNames, initialize } = require('./init-societies-db.cjs');
const { bucketOf } = require('../functions/_shared/post-cleanup');
const ARCHIVE = 'post_repair_archive';
const folders = { favorites: 'favorite_folders', portfolio_items: 'portfolio_folders' };
const key = () => randomUUID().replace(/-/g, '');
const valid = id => typeof id === 'string' && id.length > 0;
const check = (test, reason) => { if (!test) throw new Error(reason); };
const ref = (tx, table, id) => tx.collection(table).doc(id);
const owner = p => p.realAuthorOpenid || p._openid;
const unwrap = async doc => {
  const r = await doc.get();
  check(!r.code && (r.data === null || r.data?._id === doc.id), 'DOC_READ_FAILED');
  return r.data;
};

async function rows(db, table, projection, where = {}) {
  const result = [];
  let last;
  for (;;) {
    const filter = last ? db.command.and([where, { _id: db.command.gt(last) }]) : where;
    const response = await db.collection(table).where(filter).field({ _id: true, ...projection })
      .orderBy('_id', 'asc').limit(500).get();
    check(!response.code && Array.isArray(response.data), 'PAGE_FAILED');
    if (!response.data.length) break;
    for (const row of response.data) {
      check(valid(row._id) && (!last || row._id > last), 'INVALID_PAGE_ORDER');
      last = row._id;
      result.push(row);
    }
  }
  const count = await db.collection(table).where(where).count();
  check(result.length === count.total && !count.code, 'SCAN_CHANGED_RETRY');
  return result;
}

function planChanges({ posts, comments, votes_log, favorites, portfolio_items }) {
  const ids = new Set(posts.map(p => p._id));
  check(ids.size > 0 && ids.size === posts.length, 'POST_SCAN_INVALID');
  const replies = new Map(comments.map(c => [c._id, c.postId]));
  const counts = { votes: new Map(), commentCount: new Map() };
  const changes = [];
  const orphans = { postVotes: 0, commentVotes: 0, comments: 0, favorites: 0, portfolio_items: 0 };
  for (const [table, list] of Object.entries({ votes_log, comments, favorites, portfolio_items })) {
    for (const row of list) {
      const { postId, _id: id } = row;
      check(valid(postId), 'MISSING_POST_KEY');
      let kind = table;
      if (table === 'votes_log') {
        check(['comment', 'post'].includes(row.type), 'UNKNOWN_VOTE_TYPE');
        kind = row.type === 'comment' ? 'commentVotes' : 'postVotes';
        if (kind === 'commentVotes') check(replies.get(row.commentId) === postId, 'CHECK_COMMENT_PARENT');
      }
      if (!ids.has(postId)) {
        orphans[kind]++;
        changes.push({ kind: 'move', table, id, postId, ...row });
      } else {
        const counter = kind === 'postVotes' ? counts.votes : kind === 'comments' ? counts.commentCount : null;
        if (counter) counter.set(postId, (counter.get(postId) || 0) + 1);
      }
    }
  }
  const totals = { ...orphans, voteFixes: 0, commentFixes: 0, voteDelta: 0, commentDelta: 0 };
  for (const post of posts) {
    const before = {}, after = {};
    for (const prop of ['votes', 'commentCount']) {
      const actual = counts[prop].get(post._id) || 0;
      if ((post[prop] ?? 0) === actual) continue;
      check(Number.isSafeInteger(post[prop]), 'CHECK_NON_NUMERIC_COUNTER');
      before[prop] = post[prop];
      after[prop] = actual;
      const field = prop === 'votes' ? 'vote' : 'comment';
      totals[field + 'Fixes']++;
      totals[field + 'Delta'] += actual - post[prop];
    }
    if (Object.keys(after).length) changes.push({ kind: 'adjust', table: 'posts', id: post._id, before, after });
  }
  return { totals, changes };
}

async function audit(db, envId) {
  const tables = {};
  for (const [table, fields] of Object.entries({
    posts: { votes: true, commentCount: true },
    comments: { postId: true }, votes_log: { postId: true, commentId: true, type: true },
    favorites: { postId: true, folderId: true }, portfolio_items: { postId: true, folderId: true }
  })) tables[table] = await rows(db, table, fields);
  const plan = planChanges(tables);
  const digest = createHash('sha256').update(JSON.stringify([envId, plan.changes])).digest('hex');
  return { ...plan, digest };
}

// Transactional archive, no plaintext backup on the local disk. Read the backup
// back before removing or adjusting its source. Unknown responses always abort.
async function save(tx, run, record) {
  const slot = ref(tx, ARCHIVE, key());
  const value = { run, ...record, recordedAt: new Date() };
  await slot.set(value);
  const copy = await unwrap(slot);
  check(copy && isDeepStrictEqual(copy.original, record.original), 'BACKUP_MISMATCH');
}
async function patch(tx, run, table, data, next) {
  const fields = Object.keys(next).filter(k => !isDeepStrictEqual(data[k], next[k]));
  if (!fields.length) return;
  const original = {}, after = {};
  for (const field of fields) {
    if (Object.hasOwn(data, field)) original[field] = data[field];
    after[field] = next[field];
  }
  await save(tx, run, { kind: 'adjust', table, target: data._id, original, after });
  const updated = await ref(tx, table, data._id).update(after);
  check(updated.updated === 1, 'PATCH_FAILED');
}
async function move(db, run, change) {
  const { table, id, postId } = change;
  await db.runTransaction(async tx => {
    const doc = ref(tx, table, id);
    const row = await unwrap(doc);
    check(!await unwrap(ref(tx, 'posts', postId)), 'POST_RESTORED');
    check(!await unwrap(ref(tx, 'post_cleanup_jobs', postId)), 'CLEANUP_PENDING');
    check(row && Object.keys(change).filter(k => !['kind','id','table'].includes(k))
      .every(k => isDeepStrictEqual(row[k], change[k])), 'RELATION_CHANGED');
    if (row.type === 'comment' && table === 'votes_log') {
      const comment = await unwrap(ref(tx, 'comments', row.commentId));
      check(comment?.postId === postId, 'COMMENT_MOVED');
    }
    await save(tx, run, { kind: 'move', table, target: id, original: row });
    check((await doc.delete()).deleted === 1, 'MOVE_FAILED');
  });
}
async function count(db, table, where) {
  const result = await db.collection(table).where(where).count();
  check(!result.code && Number.isSafeInteger(result.total) && result.total >= 0, 'COUNT_FAILED');
  return result.total;
}

async function recountPost(db, run, change) {
  return db.runTransaction(async tx => {
    const row = await unwrap(ref(tx, 'posts', change.id));
    check(row, 'POST_CHANGED');
    for (const k of Object.keys(change.before)) {
      check(row[k] === change.before[k], 'COUNTER_CHANGED');
      // Writers also update this post in their transaction. Checking the live
      // count after reading the post prevents overwriting a later interaction.
      const vote = k === 'votes';
      const actual = await count(db, vote ? 'votes_log' : 'comments',
        { postId: change.id, ...(vote ? { type: 'post' } : {}) });
      check(actual === change.after[k], 'DETAIL_CHANGED');
    }
    await patch(tx, run, 'posts', row, change.after);
  });
}

// Read affected targets from the archive so that derived counts can also be
// repaired after an interrupted run, without a second move or counter change.
async function derived(db, run) {
  const backups = await rows(db, ARCHIVE, { table: true, kind: true, target: true, restoredAt: true,
    'original.folderId': true, 'original.votes': true, 'after.votes': true }, { run });
  const affected = new Map(), authors = new Set();
  check(backups.length && backups.every(entry => !entry.restoredAt), 'UNKNOWN_OR_RESTORED_RUN');
  for (const record of backups) {
    if (record.kind === 'move' && folders[record.table] && valid(record.original?.folderId)) {
      const id = record.original.folderId;
      affected.set(record.table + '/' + id, [record.table, id]);
    }
    if (record.table === 'posts' && record.after?.votes !== undefined &&
      bucketOf(record.original.votes) !== bucketOf(record.after.votes)) {
      const { data } = await db.collection('posts').where({ _id: record.target })
        .field({ _openid: true, realAuthorOpenid: true }).limit(1).get();
      const id = data.length && owner(data[0]);
      if (id && id !== '123456' && id !== 'deleted_user') authors.add(id);
    }
  }
  for (const [source, folderId] of affected.values()) {
    const table = folders[source];
    await db.runTransaction(async tx => {
      const folder = await unwrap(ref(tx, table, folderId));
      if (!folder) return;
      const n = await count(db, source, { folderId });
      await patch(tx, run, table, folder, { itemCount: n, ...(source === 'portfolio_items' ? { postCount: n } : {}) });
    });
  }
  for (const id of authors) {
    const { data } = await db.collection('users').where({ _openid: id }).field({ _id: true }).limit(2).get();
    if (!data.length) continue;
    check(data.length === 1, 'AMBIGUOUS_AUTHOR');
    await db.runTransaction(async tx => {
      const user = await unwrap(ref(tx, 'users', data[0]._id));
      check(user?._openid === id, 'AUTHOR_CHANGED');
      const posts = await rows(db, 'posts', { votes: true, _openid: true, realAuthorOpenid: true },
        db.command.or([{ _openid: id }, { realAuthorOpenid: id }]));
      const growthCounts = { ...user.growthCounts, seed: 0, leaf: 0, flower: 0, peach: 0 };
      for (const p of posts) {
        const bucket = bucketOf(Number(p.votes) || 0);
        if (owner(p) === id && bucket) growthCounts[bucket]++;
      }
      await patch(tx, run, 'users', user, { growthCounts });
    });
  }
  return { folders: affected.size, authors: authors.size };
}

async function eachBatch(list, work) {
  for (let i = 0; i < list.length; i += 6) {
    const results = await Promise.allSettled(list.slice(i, i + 6).map(work));
    const failed = results.find(x => x.status === 'rejected');
    if (failed) throw failed.reason;
    if ((i + 6) % 120 === 0) console.log('processed', i + 6, '/', list.length);
  }
}
async function apply(db, run, plan) {
  for (const table of ['votes_log','comments','favorites','portfolio_items']) {
    await eachBatch(plan.changes.filter(x => x.table === table), x => move(db, run, x));
  }
  for (const x of plan.changes.filter(x => x.table === 'posts')) await recountPost(db, run, x);
  return derived(db, run);
}

const allowedFields = { posts: ['votes', 'commentCount'], users: ['growthCounts'],
  favorite_folders: ['itemCount'], portfolio_folders: ['itemCount','postCount'] };
async function restoreOne(db, run, archiveId) {
  await db.runTransaction(async tx => {
    const slot = ref(tx, ARCHIVE, archiveId);
    const a = await unwrap(slot);
    check(a && a.run === run && valid(a.target), 'BAD_ARCHIVE');
    if (a.restoredAt) return;
    const dest = ref(tx, a.table, a.target);
    const current = await unwrap(dest);
    if (a.kind === 'move') {
      check(['votes_log','comments','favorites','portfolio_items'].includes(a.table) &&
        a.original._id === a.target && !current, 'RESTORE_CONFLICT');
      const { _id, ...data } = a.original;
      await dest.set(data);
      check(isDeepStrictEqual(await unwrap(dest), a.original), 'RESTORE_MISMATCH');
    } else {
      const data = {};
      for (const field of Object.keys(a.after)) {
        check(current && allowedFields[a.table]?.includes(field) &&
          isDeepStrictEqual(current[field], a.after[field]), 'RESTORE_CONFLICT');
        data[field] = !Object.hasOwn(a.original, field) ? db.command.remove()
          : field === 'growthCounts' ? db.command.set(a.original[field]) : a.original[field];
      }
      check((await dest.update(data)).updated === 1, 'RESTORE_FAILED');
      const restored = await unwrap(dest);
      for (const field of Object.keys(data)) {
        check(isDeepStrictEqual(restored[field], a.original[field]), 'RESTORE_MISMATCH');
      }
    }
    check((await slot.update({ restoredAt: new Date() })).updated === 1, 'RESTORE_FAILED');
  });
}
async function restore(db, run) {
  const items = await rows(db, ARCHIVE, { kind: true, table: true, restoredAt: true }, { run });
  check(items.length, 'UNKNOWN_RUN');
  for (const table of ['comments','votes_log','favorites','portfolio_items','posts','users','favorite_folders','portfolio_folders']) {
    await eachBatch(items.filter(x => x.table === table && !x.restoredAt), x => restoreOne(db, run, x._id));
  }
}
async function ensurePrivate(manager, envId, create) {
  if (!(await listCollectionNames(manager.database)).has(ARCHIVE)) {
    check(create, 'NO_ARCHIVE');
    await initialize(manager, envId, () => {}, [ARCHIVE]);
  }
  const acl = await manager.commonService().call({
    Action: 'DescribeSafeRule', Param: { EnvId: envId, CollectionName: ARCHIVE }
  });
  check(acl?.AclTag === 'ADMINONLY', 'ARCHIVE_NOT_PRIVATE');
}
async function main(args) {
  const [action, token] = args;
  check(!args.length || args.length === 2 && (action === '--apply' && /^[a-f0-9]{64}$/.test(token)
    || ['--restore','--derived'].includes(action) && /^[a-f0-9]{32}$/.test(token)), 'INVALID_ARGUMENTS');
  const { envId } = require('../cloudbaserc.json');
  const { region } = require('./app-versions/config.json');
  const manager = await createManager({ envId, region });
  const { secretId, secretKey, token: sessionToken, proxy } = manager.getManagerConfig();
  const db = require('@cloudbase/node-sdk').init({ env: envId, region, secretId, secretKey, sessionToken, proxy }).database();
  if (action === '--restore' || action === '--derived') {
    await ensurePrivate(manager, envId, false);
    if (action === '--restore') await restore(db, token);
    else console.log('derived', await derived(db, token));
  }
  const plan = await audit(db, envId);
  console.log(JSON.stringify({ ...plan.totals, digest: plan.digest }));
  if (action !== '--apply') return;
  check(plan.digest === token, 'PLAN_CHANGED_RUN_AUDIT');
  if (!plan.changes.length) return;
  await ensurePrivate(manager, envId, true);
  const run = key();
  console.log('archive run', run);
  console.log('derived', await apply(db, run, plan));
  console.log('archived', await count(db, ARCHIVE, { run }));
  const after = await audit(db, envId);
  console.log('after', JSON.stringify(after.totals));
  check(!after.changes.length, 'RESIDUAL_CHANGES_RUN_AUDIT');
}
if (require.main === module) main(process.argv.slice(2)).catch(e => {
  const reason = String(e.code || e.message);
  console.error('Reconciliation stopped', /^[A-Z_0-9.]+$/.test(reason) ? reason : e.name,
    (e.stack || '').split('\n').find(line => line.includes('reconcile-posts.cjs:'))?.trim() || '');
  process.exitCode = 1;
});
module.exports = { planChanges, audit, apply, move, recountPost, derived, restore, restoreOne, ensurePrivate, ARCHIVE };
