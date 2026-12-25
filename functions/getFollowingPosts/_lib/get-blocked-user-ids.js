'use strict';

// 屏蔽写操作在其他云函数中执行，热实例无法收到其内存失效通知，直接按 _id 游标读取全量屏蔽名单。
module.exports = async function getBlockedUserIds(blockerId, db) {
  const ids = new Set();
  let after;
  for (;;) {
    const where = { blockerId };
    if (after) where._id = db.command.gt(after);
    const { data } = await db.collection('blocks').where(where)
      .orderBy('_id', 'asc').field({ _id: true, blockedId: true }).limit(100).get();
    for (const row of data) if (row.blockedId) ids.add(row.blockedId);
    if (data.length < 100) return Array.from(ids);
    after = data[data.length - 1]._id;
  }
};
