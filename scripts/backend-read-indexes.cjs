'use strict';

// node scripts/backend-read-indexes.cjs                   只读核对
// node scripts/backend-read-indexes.cjs --apply messages  仅补齐指定集合
const { createManager } = require('./init-societies-db.cjs');
const { envId } = require('../cloudbaserc.json');

const indexes = {
  messages: {
    recipient_unread: { toUserId: 1, isRead: 1 },
    recipient_recent: { toUserId: 1, createTime: -1 }
  },
  comments: {
    post_chronological: { postId: 1, createTime: 1 }
  },
  votes_log: {
    viewer_post: { _openid: 1, type: 1, postId: 1 },
    viewer_recent: { _openid: 1, type: 1, createTime: -1 }
  }
};

async function run(database, args, log = console.log) {
  const apply = args.length === 2 && args[0] === '--apply' && Object.hasOwn(indexes, args[1]);
  if (args.length && !apply) {
    throw new Error('用法 node scripts/backend-read-indexes.cjs [--apply messages|comments|votes_log]');
  }
  for (const table of apply ? [args[1]] : Object.keys(indexes)) {
    const { Indexes: current } = await database.describeCollection(table);
    const missing = [];
    for (const [name, fields] of Object.entries(indexes[table])) {
      const keys = Object.entries(fields).map(([Name, direction]) => ({ Name, Direction: String(direction) }));
      const exists = current.find(index => index.Keys?.length === keys.length &&
        keys.every((k, i) => index.Keys[i].Name === k.Name && String(index.Keys[i].Direction) === k.Direction));
      if (exists) {
        log(table, '已存在', exists.Name);
        continue;
      }
      if (current.some(index => index.Name === name)) throw new Error(table + ' 同名索引字段不同 ' + name);
      log(table, '缺少', name, fields);
      missing.push({ IndexName: name, MgoKeySchema: { MgoIndexKeys: keys, MgoIsUnique: false } });
    }
    if (apply && missing.length) {
      await database.updateCollection(table, { CreateIndexes: missing });
      log(table, '已提交创建', missing.length);
    }
  }
}

if (require.main === module) {
  createManager({ envId }).then(manager => run(manager.database, process.argv.slice(2)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { run };
