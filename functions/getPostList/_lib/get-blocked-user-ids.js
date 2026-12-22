'use strict';

// 屏蔽写操作在其他云函数中执行，热实例无法收到其内存失效通知。
module.exports = async function getBlockedUserIds(blockerId, db) {
  const ids = [];
  for (let offset = 0; ; offset += 100) {
    const { data } = await db.collection('blocks').where({ blockerId })
      .field({ blockedId: true }).skip(offset).limit(100).get();
    for (const row of data) if (row.blockedId) ids.push(row.blockedId);
    if (data.length < 100) return ids;
  }
};
