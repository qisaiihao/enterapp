'use strict';

const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { indexName } = require('../functions/_shared/poem-id');

const fields = [{ Name: 'poemId', Direction: '1' }];
// 缺失、null 和空字符串都不占用 Poem ID，不能退回全量唯一或稀疏唯一索引。
const filter = { poemId: { $gt: '' } };

function matchesFilter(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return false; }
  }
  return isDeepStrictEqual(value, filter);
}

async function readIndex(database) {
  const result = await database.describeCollection('users');
  const indexes = result?.Indexes;
  assert(Array.isArray(indexes) && indexes.every(item => item?.Name && Array.isArray(item.Keys) && item.Keys.length),
    '未取得完整的 users 索引列表');
  const sameKey = item => item.Keys.length === 1 && item.Keys[0]?.Name === 'poemId';
  const matches = item => sameKey(item) && String(item.Keys[0].Direction) === '1' &&
    item.Unique === true && item.Sparse !== true && matchesFilter(item.PartialFilterExpression);
  const named = indexes.find(item => item.Name === indexName);
  assert(!named || matches(named), '同名索引的字段、方向、唯一性或部分过滤条件不符，未能验证 Poem ID 索引');
  const existing = named || indexes.find(matches);
  assert(existing || !indexes.some(sameKey), '已有 poemId 单字段索引，但定义不符或无法验证，请核对现有索引');
  return existing;
}

async function countDuplicates(db) {
  const _ = db.command;
  // 旧字段也参与账号占用检查。同一账号的两个字段值相同只算一次，结果只返回组数。
  const result = await db.collection('users').aggregate()
    .project({ ids: _.aggregate.setUnion([['$poemId'], ['$poemid']]) })
    .unwind('$ids')
    .match({ ids: _.gt('') })
    .group({ _id: '$ids', records: _.aggregate.sum(1) })
    .match({ records: _.gt(1) })
    .count('groups').end();
  const rows = result?.data ?? result?.list;
  assert(!result?.code && !result?.errCode && Array.isArray(rows) && rows.length <= 1, '未取得 Poem ID 重号统计');
  const groups = rows.length ? rows[0]?.groups : 0;
  assert(Number.isSafeInteger(groups) && groups >= 0, 'Poem ID 重号统计结果异常');
  return groups;
}

async function run(args, connect, wait = delay) {
  assert(args.length === 0 || (args.length === 1 && args[0] === '--apply'),
    '用法：npm run init:poem-id-index [-- --apply]');
  const { envId, database, db } = await connect();
  const existing = await readIndex(database);
  const duplicateGroups = await countDuplicates(db);
  assert.equal(duplicateGroups, 0, `仍有 ${duplicateGroups} 组完全相同的 Poem ID（含旧字段 poemid），请先处理重号`);
  const report = index => ({ envId, indexName: index?.Name || indexName, ready: !!index, duplicateGroups });
  if (existing || args.length === 0) return report(existing);

  await database.updateCollection('users', { CreateIndexes: [{ IndexName: indexName, MgoKeySchema: {
    MgoIndexKeys: fields, MgoIsUnique: true, MgoIsSparse: false, PartialFilterExpression: JSON.stringify(filter)
  } }] });
  for (let attempt = 0; attempt < 12; attempt++) {
    if (attempt) await wait(1500);
    const created = await readIndex(database);
    if (created) return report(created);
  }
  assert.fail('索引创建已提交，尚未在索引列表中查到，请稍后重新运行只读检查');
}

async function connect() {
  const cloudbase = require('@cloudbase/node-sdk');
  const { createManager } = require('./init-societies-db.cjs');
  const { envId } = require('../cloudbaserc.json');
  const { region } = require('./app-versions/config.json');
  const manager = await createManager({ envId, region });
  const { secretId, secretKey, token, proxy } = manager.getManagerConfig();
  const db = cloudbase.init({ env: envId, region, secretId, secretKey, sessionToken: token, proxy }).database();
  return { envId, database: manager.database, db };
}

if (require.main === module) {
  run(process.argv.slice(2), connect).then(result => console.log(JSON.stringify(result))).catch(error => {
    // 云端重复键错误可能包含用户标识，不直接打印 SDK 的错误正文。
    console.error('Poem ID 索引检查失败', error instanceof assert.AssertionError ? error.message : error.code || '请核对云端请求');
    process.exitCode = 1;
  });
}
module.exports = { run };
