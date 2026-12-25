'use strict';

const assert = require('node:assert/strict');
const { run } = require('./init-poem-id-index.cjs');
const { saveWithPoemIdCheck } = require('../functions/_shared/poem-id');

const name = 'users_poem_id_unique';
const keys = [{ Name: 'poemId', Direction: '1' }];
const filter = { poemId: { $gt: '' } };
const index = {
  Name: name, Keys: keys, Unique: true, Sparse: false, PartialFilterExpression: JSON.stringify(filter)
};
const request = { CreateIndexes: [{ IndexName: name, MgoKeySchema: {
  MgoIndexKeys: keys, MgoIsUnique: true, MgoIsSparse: false, PartialFilterExpression: JSON.stringify(filter)
} }] };

// 只用本地 SDK 编码管道。模拟 end 和管理接口，不加载 CLI 登录信息。
const sdk = require('@cloudbase/node-sdk').init({ env: 'offline-poem-id' }).database();
function fixture({ indexes = [], created = index, result = { data: [] }, lag = 0 } = {}) {
  const state = { connects: 0, writes: 0, scans: 0, waits: 0 };
  const database = {
    async describeCollection(table) {
      assert.equal(table, 'users');
      if (state.writes && state.waits >= lag) return { Indexes: [created] };
      return { Indexes: indexes };
    },
    async updateCollection(table, body) {
      assert.equal(table, 'users');
      assert.deepEqual(body, request);
      state.writes++;
    }
  };
  const db = {
    command: sdk.command,
    collection(table) {
      assert.equal(table, 'users');
      return { aggregate() {
        const pipeline = sdk.collection(table).aggregate();
        pipeline.end = async () => {
          state.scans++;
          const stages = JSON.parse(JSON.stringify(pipeline.done()), (_, value) =>
            value?.$numberInt ? Number(value.$numberInt) : value);
          assert.deepEqual(stages, [
            { $project: { ids: { $setUnion: [['$poemId'], ['$poemid']] } } },
            { $unwind: '$ids' },
            { $match: { ids: { $gt: '' } } },
            { $group: { _id: '$ids', records: { $sum: 1 } } },
            { $match: { records: { $gt: 1 } } },
            { $count: 'groups' }
          ]);
          return result;
        };
        return pipeline;
      } };
    }
  };
  const connect = async () => { state.connects++; return { envId: 'offline', database, db }; };
  const execute = (...args) => run(args, connect, async () => { state.waits++; });
  return { state, execute };
}

async function main() {
  const app = fixture({ lag: 2 });
  await assert.rejects(app.execute('--apply', '--apply'), /用法/);
  assert.equal(app.state.connects, 0);
  assert.deepEqual(await app.execute(), { envId: 'offline', indexName: name, ready: false, duplicateGroups: 0 });
  assert.equal(app.state.writes, 0);
  assert.equal((await app.execute('--apply')).ready, true);
  assert.equal(app.state.waits, 2);
  assert.equal((await app.execute('--apply')).ready, true);
  assert.equal(app.state.writes, 1);

  const alias = fixture({ indexes: [{ ...index, Name: 'legacy_unique', Keys: [{ Name: 'poemId', Direction: 1 }],
    PartialFilterExpression: filter }], result: { list: [{ groups: 0 }] } });
  assert.deepEqual(await alias.execute('--apply'), {
    envId: 'offline', indexName: 'legacy_unique', ready: true, duplicateGroups: 0
  });
  assert.equal(alias.state.writes, 0);
  assert.equal(alias.state.scans, 1);

  for (const patch of [
    { Keys: [{ Name: 'poemid', Direction: '1' }] }, { Keys: [...keys, { Name: '_id', Direction: '1' }] },
    { Keys: [{ Name: 'poemId', Direction: '-1' }] }, { Unique: false }, { Sparse: true },
    { PartialFilterExpression: undefined }, { PartialFilterExpression: 'invalid' },
    { PartialFilterExpression: { poemId: { $gte: '' } } }, { PartialFilterExpression: { ...filter, active: true } },
    { Name: 'ordinary', Unique: false }
  ]) {
    const conflict = fixture({ indexes: [{ ...index, ...patch }] });
    await assert.rejects(conflict.execute('--apply'), /同名索引|单字段索引/);
    assert.equal(conflict.state.writes, 0);
  }
  for (const result of [null, {}, { code: 'ERROR', data: [] }, { data: [{}] }, { data: [{ groups: '0' }] },
    { list: [{ groups: -1 }] }, { data: [{ groups: 0 }, { groups: 1 }] }]) {
    const bad = fixture({ result });
    await assert.rejects(bad.execute('--apply'), /重号统计/);
    assert.equal(bad.state.writes, 0);
  }
  for (const indexes of [[], [index]]) {
    const duplicate = fixture({ indexes, result: { data: [{ groups: 2 }] } });
    await assert.rejects(duplicate.execute('--apply'), /2 组完全相同/);
    assert.equal(duplicate.state.writes, 0);
  }
  await assert.rejects(fixture({ indexes: null }).execute('--apply'), /索引列表/);
  await assert.rejects(fixture({ created: { ...index, Unique: false } }).execute('--apply'), /同名索引/);
  await assert.rejects(fixture({ lag: Infinity }).execute('--apply'), /尚未/);

  // 预查通过后发生并发冲突，云端错误码不是数字 11000。
  const db = { collection: () => ({ where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }) }) };
  const error = Object.assign(new Error('E11000 duplicate key error index: users_poem_id_unique'), {
    code: 'DATABASE_REQUEST_FAILED'
  });
  await assert.rejects(saveWithPoemIdCheck(db, 'Alpha', null, async () => { throw error; }), { code: 'POEM_ID_EXISTS' });
  console.log('Poem ID 索引离线检查通过，已覆盖查重、兼容名称、定义冲突、回读和并发冲突。');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
