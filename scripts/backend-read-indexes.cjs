'use strict';

// node scripts/backend-read-indexes.cjs                   只读核对
// node scripts/backend-read-indexes.cjs --apply messages  仅补齐指定集合的基础索引
// node scripts/backend-read-indexes.cjs --preview follows followers_recent
// node scripts/backend-read-indexes.cjs --apply follows followers_recent
const { createManager } = require('./init-societies-db.cjs');
const { envId } = require('../cloudbaserc.json');

const indexes = {
  background_jobs: {
    profile_due: { nextAt: 1 }
  },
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

// 试验索引只允许按名称逐个创建，不随集合的基础索引一起提交。
const candidates = {
  comments: { post_cursor: { postId: 1, createTime: 1, _id: 1 } },
  blocks: { blocker_cursor: { blockerId: 1, _id: 1 } },
  follows: {
    following_cursor: { followerId: 1, _id: 1 },
    followers_recent: { followedId: 1, createTime: -1 },
    following_recent: { followerId: 1, createTime: -1 }
  },
  votes_log: {
    post_type: { postId: 1, type: 1 },
    viewer_cursor: { _openid: 1, type: 1, createTime: -1, _id: -1 }
  },
  posts: {
    author_timeline: { _openid: 1, createTime: -1, _id: -1 },
    weekly_recent: { createTime: -1, _id: -1 }
  }
};

async function run(database, args, log = console.log) {
  const [action, tableName, indexName] = args;
  const apply = action === '--apply';
  const definitions = { ...indexes[tableName], ...candidates[tableName] };
  const single = args.length === 3 && (apply || action === '--preview') && Object.hasOwn(definitions, indexName);
  const group = args.length === 2 && apply && Object.hasOwn(indexes, tableName);
  if (args.length && !single && !group) {
    throw new Error('用法 node scripts/backend-read-indexes.cjs [--apply 集合 | --preview 集合 索引名 | --apply 集合 索引名]');
  }
  for (const table of args.length ? [tableName] : Object.keys(indexes)) {
    const { Indexes: current } = await database.describeCollection(table);
    const missing = [];
    const desired = single ? { [indexName]: definitions[indexName] } : indexes[table];
    for (const [name, fields] of Object.entries(desired)) {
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
