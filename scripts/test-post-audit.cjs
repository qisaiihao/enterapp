'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EJSON } = require('bson');
const sdk = require('wx-server-sdk');
const { matches, expr } = require('./helpers/posts-memory-db.cjs');

sdk.init({ env: 'post-audit-offline' });
const local = sdk.database();
const timer = { Type: 'Timer', TriggerName: 'post-relations-audit' };

// Run the actual SDK's serialized stages in memory. Never call a remote end(),
// get() or count(). Only the operations used by the audit are exposed.
function evaluate(rows, stages, indexes) {
  for (const { stageKey, stageValue } of stages) {
    const spec = EJSON.parse(stageValue);
    if (stageKey === '$match') rows = rows.filter(row => matches(row, spec));
    else if (stageKey === '$group') {
      const groups = new Map();
      for (const row of rows) {
        const id = spec._id && typeof spec._id === 'object'
          ? Object.fromEntries(Object.entries(spec._id).map(([k, v]) => [k, expr(v, row)]))
          : expr(spec._id, row);
        const key = JSON.stringify(id);
        const group = groups.get(key) || { _id: id };
        for (const [k, v] of Object.entries(spec)) {
          if (k === '_id') continue;
          assert.ok('$sum' in v);
          const value = expr(v.$sum, row);
          group[k] = (group[k] || 0) + (typeof value === 'number' ? value : 0);
        }
        groups.set(key, group);
      }
      rows = [...groups.values()];
    } else if (stageKey === '$lookup') {
      assert.equal(spec.foreignField, '_id');
      rows = rows.map(row => {
        const match = indexes[spec.from].get(expr('$' + spec.localField, row));
        return { ...row, [spec.as]: match ? [match] : [] };
      });
    } else if (stageKey === '$limit') rows = rows.slice(0, spec);
    else throw new Error('Unexpected stage ' + stageKey);
  }
  return rows.slice(0, 20);
}

function load(tables) {
  const state = { wx: {}, env: {}, logs: [], reads: 0, fail: false };
  const indexes = Object.fromEntries(['posts', 'comments'].map(name =>
    [name, new Map(tables[name].map(row => [row._id, row]))]));
  const db = {
    command: local.command,
    collection(name) {
      const count = async (where = {}) => {
        state.reads++;
        return { total: tables[name].filter(row => matches(row, where)).length };
      };
      return {
        count, where: filter => ({ count: () => count(filter) }),
        aggregate() {
          let query = local.collection(name).aggregate();
          const chain = { async end() {
            state.reads++;
            if (state.fail) throw new Error('private-id and private-text');
            const stages = query._aggregate._stages;
            assert.equal(stages.at(-1).stageKey, '$limit');
            assert.equal(stages.at(-2).stageKey, '$group');
            assert.equal(EJSON.parse(stages.at(-2).stageValue)._id, null);
            return { list: evaluate(tables[name], stages, indexes) };
          } };
          for (const method of ['match', 'group', 'lookup', 'limit']) chain[method] = arg => {
            query = query[method](arg);
            return chain;
          };
          return chain;
        }
      };
    }
  };
  const log = (...args) => state.logs.push(args);
  const context = {
    exports: {}, process: { env: state.env }, console: { log, error: log },
    require(id) {
      assert.equal(id, 'wx-server-sdk');
      return { init() {}, getWXContext: () => state.wx, database: () => db };
    }
  };
  const file = path.resolve(__dirname, '../functions/auditPostRelations/index.js');
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  return { state, run: context.exports.main };
}

const empty = { posts: [], comments: [], votes_log: [], favorites: [], portfolio_items: [], post_cleanup_jobs: [] };
(async () => {
  const tables = structuredClone(empty);
  const { run, state } = load(tables);
  for (const input of [{}, { ...timer, Type: 'HTTP' }, { ...timer, TriggerName: 'other' },
    { ...timer, openid: 'user' }, { ...timer, userInfo: { openId: 'user' } }]) {
    assert.equal((await run(input)).code, 'FORBIDDEN');
  }
  for (const claim of [{ OPENID: 'user' }, { UID: 'user' }, { TCB_UUID: 'user' }, { SOURCE: 'wx_client' },
    { claims: { openid: 'user' } }, { CUSTOM_USER_ID: 'user' }]) {
    state.wx = claim;
    assert.equal((await run(timer)).code, 'FORBIDDEN');
  }
  state.wx = {};
  for (const context of [{ environment: '{"TCB_UUID":"user"}' }, { environ: 'WX_OPENID=user;key=value' }, { OPENID: 'user' }]) {
    assert.equal((await run(timer, context)).code, 'FORBIDDEN');
  }
  state.env.TCB_UUID = 'user';
  assert.equal((await run(timer)).code, 'FORBIDDEN');
  delete state.env.TCB_UUID;
  assert.equal(state.reads, 0);
  assert.equal(state.logs.length, 0);
  const result = await run(timer);
  assert.equal(result.success, true, JSON.stringify(state.logs));
  assert.ok(Object.entries(result).every(([k, v]) => k === 'success' || v === 0));

  for (let i = 0; i < 2671; i++) {
    const postId = 'private-id-' + i;
    tables.posts.push({ _id: postId, content: 'private-text', isHidden: true, votes: 5, commentCount: i < 1334 ? 1 : 0 });
    for (let j = 0; j < 5; j++) tables.votes_log.push({ type: 'post', postId });
    if (i < 1334) tables.comments.push({ _id: 'c' + i, postId });
  }
  Object.assign(tables.posts[0], { votes: 6, commentCount: 3 });
  Object.assign(tables.posts[1], { votes: 4, commentCount: 0 });
  tables.posts.push({ _id: 'empty', votes: 5, commentCount: 2 });
  tables.comments.push({ _id: 'orphan', postId: 'gone' });
  tables.votes_log.push({ type: 'post', postId: 'gone' }, { type: 'unknown' });
  for (const [commentId, postId] of [['c0', 'private-id-0'], ['gone', 'private-id-0'],
    ['c0', 'private-id-1'], ['orphan', 'gone'], ['gone', 'gone']]) {
    tables.votes_log.push({ type: 'comment', commentId, postId });
  }
  tables.favorites.push({ postId: 'gone' }, { postId: 'private-id-0' });
  tables.portfolio_items.push({ postId: 'gone' }, { postId: 'gone' });
  tables.post_cleanup_jobs.push({ _id: 'gone' });
  const h = load(tables);
  const totals = await h.run(timer);
  assert.deepEqual({ ...totals }, {
    success: true, posts: 2672, postVotes: 13356, commentVotes: 5, comments: 1335,
    favorites: 2, portfolioItems: 2, orphanPostVotes: 1, orphanCommentVotes: 4,
    missingCommentVotes: 2, wrongParentVotes: 1, orphanComments: 1, orphanFavorites: 1,
    orphanPortfolioItems: 2, voteFixes: 3, commentFixes: 3, voteDelta: -5, commentDelta: -3,
    pendingCleanupJobs: 1, unknownVoteTypes: 1
  });
  assert.equal(h.state.reads, 8);
  h.state.fail = true;
  assert.equal((await h.run(timer)).code, 'AUDIT_FAILED');
  assert.doesNotMatch(JSON.stringify(h.state.logs), /private-id|private-text/);
  console.log('PASS post audit: timer gate, read-only SDK aggregation, hidden posts, missing targets, stale counters and safe errors');
})().catch(error => { console.error(error); process.exitCode = 1; });
