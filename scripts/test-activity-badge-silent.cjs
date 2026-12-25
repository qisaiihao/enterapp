const assert = require('node:assert/strict');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

async function testActivityBadgeSilentRefresh() {
  const storage = new Map([
    ['activityBadge:lastSeenToken', 'id:old'],
    ['activityBadge:latestToken', 'id:new']
  ]);
  const toasts = [], calls = [], events = [], writes = [];
  let offline = true;
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => { storage.set(key, value); writes.push(key); },
    removeStorageSync: key => storage.delete(key),
    showToast: options => toasts.push(options.title),
    $emit: (...args) => events.push(args),
    $tcb: {
      async callFunction() {
        if (offline) throw new Error('offline');
        return { result: { success: true, activities: [{ _id: 'new' }] } };
      }
    }
  };
  const cloud = load('utils/cloudCall.js', {
    uni, getCloudFunctionMethod: () => 'tcb',
    auth: { getOpenId: async () => 'viewer' },
    formatErrorForLog: String, prepareCloudPostImages() {},
    resolveCloudPostImages: async (_, response) => response,
    isLoginAuditRequest: () => false
  }, ['cloudCall']);
  const cacheManager = load('cache/core/manager.js', { uni });
  const activities = load('api-cache/activities.js', {
    cacheManager,
    cloudCall: (...args) => { calls.push(args); return cloud.cloudCall(...args); }
  }, ['getRecentActivities']);
  const badge = load('cache/stores/activity-badge.js', {
    uni, ...activities, formatErrorForLog: String
  });

  assert.equal(await badge.initActivityBadge(), true, '初始化失败保留本地已有红点');
  assert.equal(calls[0][2].silent, true, '红点后台请求透传 silent');
  assert.equal(toasts.length, 0, '后台失败不弹网络错误');
  assert.equal(storage.get('activityBadge:latestToken'), 'id:new');
  assert.equal(storage.get('activityBadge:lastSeenToken'), 'id:old');
  assert.equal(writes.length, 0, '失败不清空或覆盖已保存的活动状态');
  assert.equal(events.length, 0, '失败不广播错误的红点变化');

  await assert.rejects(activities.getRecentActivities(), error => error.code === 'CLOUD_CALL_FAILED');
  assert.equal(calls[1][2].silent, false, '活动页面正常加载保持默认错误提示');
  assert.equal(toasts.length, 1, '活动页面网络失败仍提示');

  await badge.refreshActivityBadge({ forceRefresh: true });
  assert.equal(calls[2][2].silent, true, '强制刷新红点仍为静默请求');
  assert.equal(badge.getHasNewActivity(), true);
  assert.equal(toasts.length, 1);

  offline = false;
  assert.equal(await badge.refreshActivityBadge(), true, '失败后允许正常重试');
  const totalCalls = calls.length;
  assert.equal(await badge.refreshActivityBadge(), true);
  assert.equal(calls.length, totalCalls, '成功结果继续复用活动缓存');
  badge.markActivitySeen();
  assert.equal(badge.getHasNewActivity(), false, '读取活动后仍可正常清除红点');
}

async function testActivityFirstFrame() {
  const time = fakeTime(), calls = [], storage = new Map();
  let stopped = 0;
  const uni = {
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key), stopPullDownRefresh: () => stopped++, showToast() {}
  };
  const base = { uni, ...time.globals };
  const cacheManager = load('cache/core/manager.js', base);
  const cloudCall = async (name, payload) => {
    const task = deferred();
    calls.push({ payload, ...task });
    return { result: { success: true, ...await task.promise } };
  };
  const api = load('api-cache/activities.js', { ...base, cacheManager, cloudCall, buildCacheKey: JSON.stringify }, [
    'getRecentActivities', 'peekRecentActivities', 'invalidateRecentActivities', 'getActivityPosts'
  ]);
  const notices = load('api-cache/activity-notices.js', {
    ...base, cacheManager, cloudCall, normalizeActivityNoticeLink: value => value || ''
  }, ['peekActivityNotices', 'getActivityNotices', 'invalidateActivityNotices']);
  const activityBadge = load('cache/stores/activity-badge.js', { uni, ...api, formatErrorForLog: String });
  const component = load('pages/activity/activity.vue', { ...base, ...api, ...notices, activityBadge });
  function enter() {
    const page = Object.assign(component.data(), component.methods, { scheduleViewportFillCheck() {} });
    component.onLoad.call(page);
    return page;
  }
  const badge = activityBadge.refreshActivityBadge();
  await drain();
  assert.equal(calls[0].payload.limit, 1, '红点不扩为整页查询');
  calls[0].resolve({ activities: [{ _id: 'preview' }], hasMore: true });
  await badge;
  const page = enter();
  assert.equal(page.activities[0]._id, 'preview', '进入活动页同步复用红点的首张海报');
  assert.equal(page.page, 0);
  await time.tick(3000);
  await page.loadMore();
  assert.equal(calls.length, 3, '预览期间不翻页或重复请求');
  assert.equal(calls[1].payload.noticeOnly, true);
  assert.equal(calls[2].payload.limit, 10);
  calls[1].resolve({ notices: [{ _id: 'notice', title: '公告' }] });
  calls[2].resolve({ activities: [{ _id: 'first' }, { _id: 'second' }], hasMore: false });
  await drain();
  assert.deepEqual(Array.from(page.activities, row => row._id), ['first', 'second']);
  assert.equal(page.page, 1);
  assert.equal(page.hasMore, false);
  const warm = enter();
  assert.equal(warm.activities.length, 2, '整页缓存优先于单条预览');
  assert.equal(warm.noticeItems[0].title, '公告');
  await drain();
  assert.equal(calls.length, 3, '新鲜列表和公告无需重取');

  await time.tick(61000);
  const expired = enter();
  assert.equal(expired.activities.length, 0, '过期活动不展示');
  assert.equal(expired.noticeItems.length, 0);
  await drain();
  const pull = expired.refresh(true);
  await drain();
  assert.equal(calls.length, 7, '下拉刷新跳过在途列表和公告');
  calls[5].resolve({ notices: [{ _id: 'fresh-notice', title: '新公告' }] });
  calls[6].resolve({ activities: [{ _id: 'fresh' }] });
  await pull;
  calls[3].resolve({ notices: [{ _id: 'late-notice', title: '迟到公告' }] });
  calls[4].resolve({ activities: [{ _id: 'late' }] });
  await drain();
  assert.equal(expired.activities[0]._id, 'fresh');
  assert.equal(expired.noticeItems[0].title, '新公告');
  assert.equal(stopped, 1);
  assert.equal(api.peekRecentActivities()[0]._id, 'fresh');

  await time.tick(91000); // 超过 60 秒有效期和 30 秒后台更新窗口
  const options = { silent: true, timeoutMs: 8000 };
  const preloads = Promise.allSettled([api.getRecentActivities(options), notices.getActivityNotices(options)]);
  await drain();
  const failed = enter();
  await drain();
  assert.equal(calls.length, 9, '转场中的列表和公告请求由页面复用');
  calls[7].resolve({ success: false });
  calls[8].resolve({ success: false });
  assert.ok((await preloads).every(result => result.status === 'rejected'));
  await drain();
  assert.equal(failed.loadFailed, true, '真实加载失败应提供重试入口');
  const retry = failed.refresh();
  await drain();
  assert.equal(calls.length, 11, '接口失败不占用缓存，重试立即发起');
  calls[9].resolve({ notices: [] });
  calls[10].resolve({ activities: [], hasMore: false });
  await retry;
  assert.equal(failed.loadFailed, false, '正常空列表可以缓存');
  await Promise.all([api.getRecentActivities(), notices.getActivityNotices()]);
  assert.equal(calls.length, 11);
  const posts = api.getActivityPosts({ activityId: 'demo' });
  await drain();
  calls[11].resolve({ success: false });
  await assert.rejects(posts, /加载活动作品失败/);
  assert.equal(time.pending(), 0);
}

testActivityBadgeSilentRefresh().then(async () => {
  console.log('PASS testActivityBadgeSilentRefresh');
  await testActivityFirstFrame();
  console.log('PASS testActivityFirstFrame');
}).catch(error => { console.error(error); process.exitCode = 1; });
