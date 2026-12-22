const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../functions/getWeeklyContent/index.js'), 'utf8');
const context = {
  exports: {}, console,
  require: name => name === 'wx-server-sdk'
    ? { init() {}, database: () => ({ command: { aggregate: {} } }) }
    : require(path.join(__dirname, '../functions/getWeeklyContent', name))
};
vm.createContext(context);
vm.runInContext(source, context);
const latest = { _id: 'latest', title: '新一期', heroItems: [] };
const older = { _id: 'older', title: '往期精选' };
Object.assign(context, {
  listPublishedIssues: async () => [latest],
  listPublishedTopics: async () => [],
  getConfiguredFeaturedIssueIds: async () => ['deleted'],
  fetchPublishedIssuesByIds: async () => [],
  getIssueViewCountMap: async () => new Map(),
  getPostStatsMap: async () => new Map(),
  recentRankingPosts: async () => [],
  getCallerOpenid: () => '',
  attachLikedStateToDetail: async () => {},
  attachLikedToSnapshotList: async items => items
});

(async () => {
  let result = await context.exports.main({ mode: 'home' });
  assert.equal(result.success, true);
  assert.equal(result.issues[0].id, 'latest', '精选配置全部失效时回退到最新已发布周刊');
  assert.equal(result.currentIssue.id, 'latest');

  context.fetchPublishedIssuesByIds = async () => [older];
  result = await context.exports.main({ mode: 'home' });
  assert.equal(result.issues[0].id, 'older', '有效精选配置继续生效');
  assert.equal(result.currentIssue.id, 'latest', '当前周刊不能被精选列表中的旧期替代');
  assert.equal(result.issues.length, 1, '当前刊不能追加到配置好的精选列表中');

  const batches = [], likes = [];
  latest.featuredSnapshots = [{ postId: 'shared' }, { postId: 'latest-only' }];
  older.featuredPostIds = ['shared'];
  context.recentRankingPosts = async () => [{ _id: 'shared' }, { _id: 'rank-only' }];
  context.listPublishedTopics = async () => [{ _id: 'theme', selectedPostIds: ['shared', 'topic-only'] }];
  context.getPostStatsMap = async ids => {
    batches.push([...ids]);
    return new Map(ids.map(id => [id, { votes: 2, comments: 3, views: 4 }]));
  };
  context.getCallerOpenid = () => 'reader';
  context.getLikedPostIdsMap = async (ids, viewer) => {
    likes.push([viewer, [...ids].sort()]);
    return new Map([['shared', true]]);
  };
  result = await context.exports.main({ mode: 'home' });
  assert.deepEqual(batches, [['shared', 'rank-only', 'latest-only', 'topic-only']]);
  assert.deepEqual(likes, [['reader', ['latest-only', 'rank-only', 'shared']]]);
  assert.equal(result.issues[0].likes, 2);
  assert.equal(result.topics[0].comments, 6);
  assert.equal(result.currentIssue.featuredSnapshots[0].isVoted, true);
  assert.equal(result.rankingItems.find(row => row.postId === 'shared').isVoted, true);
  assert.equal(result.rankingItems.length, 2);
  context.listPublishedTopics = async () => [];
  context.recentRankingPosts = async () => [];
  context.getLikedPostIdsMap = async () => new Map();

  context.listPublishedIssues = async () => [];
  context.fetchPublishedIssuesByIds = async () => [];
  result = await context.exports.main({ mode: 'home' });
  assert.equal(result.success, true);
  assert.equal(result.currentIssue, null);
  assert.equal(result.issues.length, 0);

  const unexpected = () => assert.fail('首屏不能等待热榜、实时统计或点赞查询');
  Object.assign(context, {
    listPublishedIssues: async ({ limit }) => {
      assert.equal(limit, 3);
      return [latest];
    },
    fetchPublishedIssuesByIds: async () => [older],
    getIssueViewCountMap: unexpected, applyFreshIssueStats: unexpected, applyFreshTopicStats: unexpected,
    recentRankingPosts: unexpected, computeRecentWeeklyRanking: unexpected, attachLikedStateToDetail: unexpected, attachLikedToSnapshotList: unexpected,
    listPublishedTopics: async ({ limit }) => {
      assert.equal(limit, 5);
      return [{ _id: 'spring', title: '春', dateRange: '本月', selectedSnapshots: [{ content: '正文' }] }];
    }
  });
  latest.featuredSnapshots = [{ imageUrls: ['cloud://cover'], content: '诗歌正文' }];
  latest.heroItems = [{ text: '新一期' }];
  const preview = await context.exports.main({ mode: 'home', homePreview: true });
  assert.equal(preview.success, true);
  assert.equal(preview.currentIssue.coverImage, 'cloud://cover');
  assert.equal(preview.heroItems[0].text, '新一期');
  assert.equal(preview.issues[0].id, 'older');
  assert.equal(preview.topics[0].dateRange, '本月');
  assert.ok(!('rankingItems' in preview), '未计算的榜单与空榜区分');
  assert.doesNotMatch(JSON.stringify(preview), /正文|Snapshots/);
  context.fetchPublishedIssuesByIds = async () => [];
  const fallback = await context.exports.main({ mode: 'home', homePreview: true });
  assert.equal(fallback.issues[0].id, 'latest');

  console.log('周刊首页回归检查通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
