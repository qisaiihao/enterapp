const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const now = new Date('2026-09-09T02:00:00Z');
const start = new Date(now.getTime() - 7 * 86400000);
let posts = Array.from({ length: 1101 }, (_, index) => ({
  _id: `poem-${index}`, isPoem: true, isOriginal: index !== 1100,
  createTime: new Date(now.getTime() - index * 1000), votes: 0
}));
posts.push(
  { _id: 'boundary', isPoem: true, createTime: start },
  { _id: 'expired', isPoem: true, createTime: new Date(start.getTime() - 1) },
  { _id: 'future', isPoem: true, createTime: new Date(now.getTime() + 1) },
  { _id: 'hidden', isPoem: true, isHidden: true, createTime: now },
  { _id: 'disabled', isPoem: true, recommendationDisabled: true, createTime: now },
  { _id: 'deleted', isPoem: true, isDeleted: true, createTime: now },
  { _id: 'non-poem', isPoem: false, createTime: now }
);
const queriedIds = [];
const command = {
  aggregate: {}, neq: value => ({ neq: value }), lte: value => ({ end: value }),
  gte: value => ({ and: other => ({ start: value, end: other.end }) })
};
const db = {
  command,
  collection(name) {
    assert.equal(name, 'posts');
    let where, skip = 0, limit = 100;
    return {
      where(value) { where = value; return this; },
      orderBy() { return this; },
      skip(value) { skip = value; return this; },
      limit(value) { limit = value; return this; },
      async get() {
        assert.equal(where.createTime.end.getTime() - where.createTime.start.getTime(), 7 * 86400000);
        return { data: posts.filter(post => post.isPoem === where.isPoem &&
          post.isHidden !== where.isHidden.neq && post.isDeleted !== where.isDeleted.neq &&
          post.recommendationDisabled !== where.recommendationDisabled.neq &&
          (!where.isOriginal || post.isOriginal === where.isOriginal) &&
          post.createTime >= where.createTime.start && post.createTime <= where.createTime.end
        ).sort((a, b) => b.createTime - a.createTime).slice(skip, skip + limit) };
      }
    };
  }
};
const context = { exports: {}, console, require(name) {
  if (name === './_lib/posts/signatures') return require('../functions/getWeeklyContent/_lib/posts/signatures');
  if (name === './_lib/posts') return { createPostsDatabase: raw => raw, withPostResponse: handler => handler };
  assert.equal(name, 'wx-server-sdk');
  return { init() {}, database: () => db };
} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../functions/getWeeklyContent/index.js'), 'utf8'), context);
context.getPostStatsMap = async ids => {
  assert.ok(ids.length <= 100);
  queriedIds.push(...ids);
  return new Map(ids.map(id => [id, {
    votes: id === 'poem-1100' ? 1000 : 1,
    comments: id === 'poem-1' ? 4 : 0,
    views: id === 'poem-2' ? 7 : 0
  }]));
};

(async () => {
  // 未指定上限时聚合只返回 20 组，跨批统计也要覆盖全部 ID。
  command.in = ids => ids;
  command.aggregate.sum = value => value;
  const originalCollection = db.collection;
  db.collection = () => {
    let ids, limit = 20;
    return { aggregate() { return {
      match(filter) { ids = filter.postId || filter.issueId; return this; },
      group() { return this; },
      limit(value) { limit = value; return this; },
      async end() { return { list: ids.slice(0, limit).map(_id => ({ _id, count: 1 })) }; }
    }; } };
  };
  const ids = Array.from({ length: 201 }, (_, i) => 'item-' + i);
  for (const count of [0, 20, 21, 100, 101, 200, 201]) {
    const grouped = await context.aggregatePostCountMap('votes_log', ids.slice(0, count), { type: 'post' });
    assert.equal(grouped.size, count);
  }
  const views = await context.getIssueViewCountMap(ids.slice(0, 50));
  assert.equal(views.size, 50);
  db.collection = originalCollection;

  const ranking = await context.computeRecentWeeklyRanking({ now, limit: 20 });
  assert.equal(ranking.length, 20);
  assert.equal(ranking[0].postId, 'poem-1100', '第 1000 首以后的高分诗歌也能上榜');
  assert.equal(ranking[0].isOriginal, false, '所有公开诗歌均参与排名');
  assert.equal(ranking[1].postId, 'poem-1');
  assert.equal(ranking[2].postId, 'poem-2');
  assert.equal(ranking[0].score, 3000);
  assert.ok(queriedIds.includes('boundary'), '七天边界包含在内');
  for (const id of ['expired', 'future', 'hidden', 'disabled', 'deleted', 'non-poem']) assert.ok(!queriedIds.includes(id), id);
  assert.equal(new Set(queriedIds).size, 1102, '全部候选都统计热度');

  const recent = context.recentRankingPosts;
  context.recentRankingPosts = () => recent(now);
  Object.assign(context, {
    listPublishedIssues: async () => [], listPublishedTopics: async () => [],
    getConfiguredFeaturedIssueIds: async () => [], getIssueViewCountMap: async () => new Map(),
    getCallerOpenid: () => '', attachLikedStateToDetail: async () => {},
    attachLikedToSnapshotList: async items => items
  });
  const home = await context.exports.main({ mode: 'home' });
  const detail = await context.exports.main({ mode: 'ranking' });
  assert.equal(home.rankingItems.length, 10, '没有已发布周刊也能展示首页热榜');
  assert.equal(detail.rankingItems.length, 20);
  assert.deepEqual(Array.from(home.rankingItems, item => item.postId), Array.from(detail.rankingItems.slice(0, 10), item => item.postId));
  context.attachLikedToSnapshotList = () => assert.fail('预览热榜不读取个人点赞状态');
  const preview = await context.exports.main({ mode: 'ranking', homePreview: true });
  assert.deepEqual(Array.from(preview.rankingItems, item => ({ ...item })),
    Array.from(home.rankingItems, ({ postId, rank, title }) => ({ postId, rank, title })));
  context.attachLikedToSnapshotList = async items => items;
  // 头像、点赞等个人状态在共享缓存之外。即便先去掉隐藏帖，旧分数仍会漏掉刚入榜的诗。
  posts = Array.from({ length: 12 }, (_, i) => ({
    _id: 'entry-' + i, isPoem: true, createTime: new Date(+now - i * 1000)
  }));
  const interactions = new Map(posts.map((p, i) => [p._id, { views: 12 - i }]));
  const topIds = () => Array.from(context.rankWeeklyPosts(posts.filter(p => !p.isHidden), interactions, 10), p => p.postId);
  const cached = topIds();
  assert.ok(!cached.includes('entry-11'));
  interactions.get('entry-11').votes = 1;
  posts[0].isHidden = true;
  const fresh = topIds();
  assert.ok(!fresh.includes('entry-0'));
  assert.ok(fresh.includes('entry-11'));
  assert.notDeepEqual(fresh, cached.filter(id => id !== 'entry-0'));
  const { replay } = require('./replay-backend-cache.cjs');
  const calls = [0, 40, 1000, 59000, 60000].map(time => ({ time, instance: 1, ms: 60 }));
  calls.push({ time: 60001, instance: 2, ms: 60 });
  assert.deepEqual(replay(calls, 60000), { total: 6, computations: 3, concurrent: 1, reused: 2, p95AgeMs: 59000 });
  assert.equal(replay(calls, 0).computations, 5);

  posts = ['z', 'a'].map(_id => ({ _id, isPoem: true, createTime: now }));
  const tied = await context.exports.main({ mode: 'ranking' });
  assert.deepEqual(Array.from(tied.rankingItems, item => item.postId), ['a', 'z']);
  posts = [];
  const empty = await context.exports.main({ mode: 'ranking' });
  assert.equal(empty.rankingItems.length, 0, '没有近期诗歌时不回退到旧快照');
  console.log('最近七天自动热榜回归检查通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
