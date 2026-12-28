const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { shallowRef } = require('vue');
const weeklyAdmin = require('./helpers/weekly-admin.cjs');

async function identity() {
  let user = 'editor';
  const requests = [];
  const storage = new Map();
  const ctx = {
    console, shallowRef, module: { exports: {} },
    getAppState: () => ({ userInfo: { _openid: user } }),
    getActiveAccountId: () => user, waitForLoginReady: async () => {},
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key)
    },
    cloudCall: name => new Promise(resolve => { assert.equal(name, 'checkAdmin'); requests.push(resolve); })
  };
  const source = fs.readFileSync(path.resolve(__dirname, '../utils/admin.js'), 'utf8');
  vm.runInNewContext(source.replace(/^import .*$/gm, '').split('export {')[0] + 'module.exports = adminUtils;', ctx);
  const api = ctx.module.exports;
  const visible = () => api.hasCachedAdminAccess(user);
  assert.equal(visible(), false);
  assert.equal(requests.length, 0, '读缓存不能主动触发校验');
  const first = api.refreshAdminStatus();
  const second = api.refreshAdminStatus();
  api.isAdminUser({ _openid: user });
  assert.equal(requests.length, 1);
  requests.shift()({ result: { isAdmin: true, openid: user } });
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.ok(visible() && visible());
  assert.equal(api.isCurrentUserAdmin(), true);
  assert.equal(requests.length, 0);
  storage.get('adminFlag').expireAt = Date.now() - 1000;
  assert.ok(visible(), '登录期间长时间阅读不会中断已确认的管理员入口');
  user = 'reader';
  assert.equal(visible(), false, '普通账号不能使用别人的管理员缓存');
  const stale = api.refreshAdminStatus();
  api.clearCachedAdminFlag();
  user = 'editor';
  const current = api.refreshAdminStatus();
  requests.pop()({ result: { isAdmin: true, openid: user } });
  await current;
  requests.shift()({ result: { isAdmin: false, openid: 'reader' } });
  await stale;
  assert.ok(visible(), '旧请求不能覆盖新账号');
  api.clearCachedAdminFlag();
  storage.set('adminFlag', { openid: user, isAdmin: true, expireAt: Date.now() - 1000 });
  assert.equal(visible(), false);
  assert.equal(requests.length, 0);
  api.clearCachedAdminFlag();
  storage.set('adminFlag', { openid: user, isAdmin: false, expireAt: Date.now() + 10000 });
  assert.equal(api.isCurrentUserAdmin(), false);
  assert.equal(visible(), false);
  assert.equal(requests.length, 0, '普通账号缓存命中时不再校验');
}

async function candidates() {
  let user = 'reader', checks = 0, failClear = false;
  const errors = [];
  const { run, tables, calls } = weeklyAdmin(156, {
    user: () => user,
    isAdmin: ({ openid }) => { checks++; return openid === 'editor' || openid === 'other'; },
    beforeWrite({ name, data }) {
      if (failClear && name === 'weekly_configs' && data.postIds?.length === 0) throw Error('clear failed');
    },
    onError(...args) { errors.push(args.at(-1).message); }
  });
  const set = (postId, included = true) => run({ action: 'setWeeklyCandidate', postId, included, openid: 'editor' });
  const list = (props = {}) => run({ action: 'listWeeklySavedCandidates', openid: 'editor', ...props });
  const ids = async props => Array.from((await list(props)).posts, p => p.postId);
  assert.equal((await set('p1')).success, false);
  assert.equal((await list()).success, false);
  assert.equal(checks, 2);
  assert.equal(calls.length, 0);
  user = 'editor';
  tables.favorite_folders = [{ _id: 'mine', name: '周刊候选' }];
  tables.favorites = [{ _id: 'fav', folderId: 'mine', postId: 'p0' }];
  tables.weekly_configs = [{ _id: 'featured_issues', issueIds: ['previous'] }];
  assert.deepEqual(await ids(), []);
  checks = 0;
  const duplicate = await Promise.all([set('p0'), set('p0')]);
  assert.equal(checks, 2, '每个云函数调用只校验一次管理员');
  assert.deepEqual(duplicate.map(r => r.changed).sort(), [false, true]);
  assert.equal(calls.filter(r => r.name === 'weekly_configs' && r.op === 'set').length, 1);
  await set('p1');
  await set('p2');
  tables.posts[1].isHidden = true;
  tables.posts[3].visibility = 'society';
  tables.posts[4].isDeleted = true;
  tables.posts[5].isOriginal = false;
  tables.posts[6].publishMode = 'normal';
  for (const id of ['p1', 'p3', 'p4', 'p5', 'p6', 'missing']) assert.equal((await set(id)).success, false, id);
  assert.deepEqual(await ids({ periodStart: '2020-01-01', periodEnd: '2020-01-02' }), ['p2', 'p0']);
  assert.deepEqual(await ids({ keyword: '一整天的太阳' }), ['p0']);
  assert.equal((await set('p1', false)).changed, true);
  assert.equal((await set('p1', false)).changed, false);
  for (let i = 10; i <= 120; i++) await set('p' + i);
  tables.posts[119].isHidden = true;
  const first = await list({ limit: 100 }), last = await list({ skip: 100, limit: 100 });
  assert.ok(first.hasMore && !last.hasMore);
  assert.equal(first.total, 112);
  assert.equal(new Set([...first.posts, ...last.posts].map(p => p.postId)).size, 112);
  assert.deepEqual(await ids({ skip: 110, limit: 10 }), ['p2', 'p0']);
  user = 'other';
  assert.deepEqual(await ids({ folderOwner: 'editor' }), []);
  await set('p0');
  user = 'editor';
  const today = tables.posts[0].createTime;
  const info = { title: '候选测试', status: 'draft', periodStart: today, periodEnd: today };
  const newIssue = () => run({ action: 'createWeeklyIssue', ...info, featuredPostIds: ['p0'] });
  const { issue } = await newIssue();
  const publish = (expectedUpdatedAt = +issue.updatedAt) => run({
    action: 'releaseWeeklyEdition', kind: 'issue',
    edition: { ...info, issueId: issue._id, expectedUpdatedAt, featuredPostIds: ['p0'] }
  });
  const { topic } = await run({ action: 'createWeeklyTopic', ...info, selectedPostIds: ['p0'] });
  assert.equal((await run({ action: 'releaseWeeklyEdition', kind: 'topic',
    edition: { ...info, topicId: topic._id, expectedUpdatedAt: +topic.updatedAt, selectedPostIds: ['p0'] }
  })).success, true);
  assert.equal((await list()).total, 112, '草稿和发布主题不清空候选');
  assert.equal((await publish(0)).success, false);
  failClear = true;
  assert.equal((await publish()).success, false);
  assert.deepEqual(errors, ['clear failed']);
  assert.equal(tables.weekly_issues[0].status, 'draft', '清空失败时发布也回滚');
  assert.equal((await list()).total, 112);
  failClear = false;
  const result = await publish();
  assert.equal(result.success, true, result.error);
  assert.deepEqual(await ids(), []);
  assert.deepEqual(tables.weekly_issues[0].featuredPostIds, ['p0']);
  await set('p2');
  assert.equal((await publish()).success, false);
  assert.equal((await publish(+result.updatedAt)).success, true);
  assert.deepEqual(await ids(), ['p2'], '重复请求及更新往期不影响下一期候选');
  const legacy = await newIssue();
  assert.equal((await run({ action: 'publishWeeklyIssue', issueId: legacy.issueId })).success, true);
  assert.deepEqual(await ids(), []);
  user = 'other';
  assert.deepEqual(await ids(), ['p0'], '只清理发布人的候选');
  assert.deepEqual(tables.weekly_configs.find(r => r._id === 'featured_issues').issueIds, ['previous']);
  assert.ok(!calls.some(r => ['favorite_folders', 'favorites'].includes(r.name)));
  assert.equal(tables.favorites[0].folderId, 'mine');
}

identity().then(candidates).then(() => console.log('周刊候选权限、去重、隔离、分页和事务发布通过'))
  .catch(error => { console.error(error); process.exitCode = 1; });
