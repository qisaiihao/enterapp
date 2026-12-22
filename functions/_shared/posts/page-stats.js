'use strict';

// 旧版主页会一次传入数百篇帖子。限制单批查询规模，避免默认只有 20 个评论分组。
async function readCommentCounts(db, postIds) {
  const counts = new Map();
  for (let i = 0; i < postIds.length; i += 100) {
    const ids = postIds.slice(i, i + 100);
    try {
      const { list } = await db.collection('comments').aggregate()
        .match({ postId: db.command.in(ids) })
        .group({ _id: '$postId', count: db.command.aggregate.sum(1) })
        .limit(ids.length)
        .end();
      for (const row of list) counts.set(row._id, row.count);
    } catch (error) {
      console.error('批量获取评论数量失败:', error);
    }
  }
  return counts;
}

async function readPageVotes(db, openid, postIds) {
  const voted = new Set();
  for (let i = 0; i < postIds.length; i += 100) {
    const ids = postIds.slice(i, i + 100);
    try {
      const { data } = await db.collection('votes_log')
        .where({ _openid: openid, type: 'post', postId: db.command.in(ids) })
        .field({ postId: true }).limit(100).get();
      for (const row of data) voted.add(row.postId);
    } catch (error) {
      console.error('获取点赞状态失败:', error);
    }
  }
  return voted;
}

module.exports = { readCommentCounts, readPageVotes };
