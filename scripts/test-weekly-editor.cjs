const assert = require('node:assert/strict');
const weeklyAdmin = require('./helpers/weekly-admin.cjs');

async function test() {
  const { run, tables } = weeklyAdmin();
  const today = tables.posts[0].createTime;
  const dates = { periodStart: new Date(+today - 86400000), periodEnd: today };
  const large = weeklyAdmin(501);
  const last = large.tables.posts[500];
  large.tables.votes_log = large.tables.posts.map(p => ({ type: 'post', postId: p._id }));
  for (let i = 0; i < 10; i++) large.tables.votes_log.push({ type: 'post', postId: last._id });
  const rank = () => large.run({ action: 'generateWeeklyRanking', ...dates });
  const snapshot = await rank();
  assert.equal(snapshot.ranking[0].postId, last._id);
  assert.equal(snapshot.ranking[0].votes, 11);
  last.visibility = 'self';
  assert.ok(!(await rank()).ranking.some(p => p.postId === last._id));
  const page = (skip, limit) => run({ action: 'listWeeklyCandidatePosts', skip, limit, ...dates });
  const first = await page(0, 100);
  const second = await page(100, 100);
  assert.equal(first.total, 165);
  assert.ok(first.hasMore && !second.hasMore);
  assert.equal(new Set([...first.posts, ...second.posts].map(p => p.postId)).size, 165);
  assert.equal(first.posts[0].copy, '一整天的太阳');
  assert.equal(first.posts[0].content, tables.posts[0].content);
  const ids = tables.posts.map(p => p._id);
  const draft = { title: '冬天', ...dates, status: 'draft' };
  for (const [kind, field, limit] of [['Issue', 'featuredPostIds', 30], ['Topic', 'selectedPostIds', 50]]) {
    const create = input => run({ action: 'createWeekly' + kind, ...draft, [field]: input });
    assert.equal((await create(ids.slice(0, limit + 1))).success, false, '超限不能被悄悄截断');
    const result = await create(ids.slice(0, limit));
    assert.equal(result.success, true);
    const item = result.issue || result.topic;
    assert.equal(item[field].length, limit);
    const key = kind.toLowerCase();
    const collection = tables['weekly_' + key + 's'];
    const edition = { ...draft, [key + 'Id']: item._id, expectedUpdatedAt: +item.updatedAt, [field]: ['p3', 'p0'] };
    const publish = () => run({ action: 'releaseWeeklyEdition', kind: key, edition });
    const release = await publish();
    assert.equal(release.success, true, release.error);
    assert.equal(collection[0].status, 'published');
    assert.deepEqual(Array.from(collection[0].selectedSnapshots || collection[0].featuredSnapshots, p => p.postId), ['p3', 'p0']);
    assert.equal((await run({ ...edition, action: 'updateWeekly' + kind, draftOnly: true })).success, false);
    edition.title = '冬夜';
    assert.equal((await publish()).success, false, '过期版本不能覆盖新版本');
    edition.expectedUpdatedAt = +release.updatedAt;
    const original = JSON.stringify(collection[0]);
    tables.posts[3].isHidden = true;
    assert.equal((await publish()).success, false);
    assert.equal(JSON.stringify(collection[0]), original, '发布失败保留完整的线上版本');
    tables.posts[3].isHidden = false;
    const updated = await publish();
    assert.equal(updated.success, true, updated.error);
    assert.equal(collection[0].title, '冬夜');
    assert.equal(collection.length, 1);
    assert.equal(+collection[0].publishedAt, +new Date(JSON.parse(original).publishedAt));
  }
  tables.posts[1].visibility = 'society';
  tables.posts[2].isDeleted = true;
  const inspected = await run({ action: 'inspectWeeklyPosts', postIds: ['p3', 'p1', 'p2', 'p0'] });
  assert.deepEqual(Array.from(inspected.posts, p => p.postId), ['p3', 'p0']);
  assert.equal(inspected.posts[0].authorCount, 2);
  assert.equal((await page(0, 100)).total, 163);
  const newDraft = await run({ action: 'createWeeklyIssue', ...draft, featuredPostIds: ['p0'] });
  const save = title => run({
    action: 'updateWeeklyIssue', issueId: newDraft.issueId, title, draftOnly: true,
    expectedUpdatedAt: +newDraft.issue.updatedAt, featuredPostIds: ['p3']
  });
  const concurrent = await Promise.all([save('一稿'), save('二稿')]);
  assert.equal(concurrent.filter(result => result.success).length, 1, '同时提交同一版本只允许一份写入');
  const latest = concurrent.find(result => result.success);
  const published = await run({
    action: 'releaseWeeklyEdition', kind: 'issue',
    edition: { ...draft, title: '定稿', issueId: newDraft.issueId, expectedUpdatedAt: +latest.updatedAt, featuredPostIds: ['p4', 'p5'] }
  });
  assert.equal(published.success, true, published.error);
  assert.deepEqual(Array.from(tables.weekly_issues[1].featuredPostIds), ['p4', 'p5'], '采用确认时清单，不能沿用上次保存的草稿');
  const summary = await run({ action: 'listWeeklyIssues', summaryOnly: true });
  assert.equal(summary.issues.every(item => !item.featuredSnapshots.length), true);
  assert.ok((await run({ action: 'listWeeklyIssues' })).issues.every(item => item.featuredSnapshots.length));
  console.log('周刊和主题编辑回归检查通过');
}
test().catch(error => { console.error(error); process.exitCode = 1; });
