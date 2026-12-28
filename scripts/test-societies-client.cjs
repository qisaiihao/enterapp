const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load: loadModule } = require('./test-splash-startup.cjs');

async function main() {
  let actor = 'alice';
  const calls = [];
  let transportFailure = null;
  let loginPrompts = 0;
  let respond = async () => ({ result: { success: true } });
  const dependencies = {
    cacheManager: loadModule('cache/core/manager.js'),
    uni: { getStorageSync: () => null, setStorageSync() {}, removeStorageSync() {} },
    getCurrentUserId: () => actor,
    waitForLoginReady: async () => {},
    requireLogin: async () => { loginPrompts++; return true; },
    cloudCall: async (name, payload, options) => { calls.push({ name, payload, options }); if (transportFailure) { const failure = transportFailure; transportFailure = null; throw failure; } return respond(); },
    unwrapResult(response) { if (!response.result.success) throw Object.assign(new Error(response.result.message), { result: response.result }); return response.result; },
    fileUrlCache: { getTempUrls: async () => ({}) }, hydrateTempUrls: async () => {}
  };
  const api = loadModule('api-cache/societies.js', dependencies, ['societyRequest']);

  actor = '';
  await assert.rejects(api.societyRequest('mine', {}, null, { showLoginPrompt: false }), { code: 'AUTH_REQUIRED' });
  assert.equal(calls.length, 0, '访客不能以运行时身份访问私有数据');
  await api.societyRequest('home');
  assert.equal(calls.at(-1).payload.action, 'home');
  actor = 'alice';

  await api.societyRequest('myApplication');
  assert.equal(calls.at(-1).payload.societyToken, undefined, 'no secondary credential is sent');
  assert.equal(calls.at(-1).payload.openid, undefined, 'the shared cloudCall injects the logged-in account');
  await api.societyRequest('updateSociety');
  assert.equal(calls.at(-1).options.timeoutMs, 310000, 'profile moderation gets the same wait budget as content publishing');

  let resolve;
  respond = () => new Promise(done => { resolve = done; });
  const oldRequest = api.societyRequest('myApplication');
  actor = 'bob';
  resolve({ result: { success: true, application: { phone: 'private' } } });
  await assert.rejects(oldRequest, /账号已切换/, 'late private response is discarded');

  actor = 'alice';
  respond = async () => ({ result: { success: false, code: 'AUTH_REQUIRED', message: '请先登录' } });
  await assert.rejects(api.societyRequest('myApplication'), error => error.code === 'AUTH_REQUIRED');
  assert.equal(loginPrompts, 1, 'a request without a logged-in account prompts login');
  await Promise.all([api.societyRequest('myApplication').catch(() => {}), api.societyRequest('mine').catch(() => {})]);
  assert.equal(loginPrompts, 2, 'parallel failures share one login prompt');
  const publish = loadModule('api-cache/societies.js', dependencies, ['societyRequest']);
  await Promise.all([
    assert.rejects(api.societyRequest('mine'), { code: 'AUTH_REQUIRED' }),
    assert.rejects(publish.societyRequest('submitWork'), { code: 'AUTH_REQUIRED' })
  ]);
  assert.equal(loginPrompts, 3, 'community and publish subpackages share the same pending login prompt');

  const preview = loadModule('pages-publish/preview/preview.vue', { societyRequest: publish.societyRequest });
  function createEditor() {
    const page = { ...preview.data(), ...preview.methods, post: { editData: { publishMode: 'poem' } } };
    for (const [name, get] of Object.entries(preview.computed)) Object.defineProperty(page, name, { get });
    return page;
  }
  const modes = page => Array.from(page.poemVisibilityOptions, option => option.value);
  const editor = createEditor();
  const loading = editor.loadVisibilitySocieties();
  assert.deepEqual(modes(editor), ['public', 'self'], '加载期间不显示诗社选项');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../pages-publish/preview/preview.vue'), 'utf8'),
    /正在加载诗社|诗社加载中|加入诗社后可选/, '发布页静默查询诗社身份');
  await loading;
  assert.deepEqual({ ...calls.at(-1).payload }, { action: 'mine' }, '弹窗选项只在客户端使用');
  assert.equal(loginPrompts, 3, '发布预览加载可见范围失败时，不应再次引导登录');
  assert.equal(editor.visibilitySocietiesError, true, '诗社列表应允许在原页重试');
  assert.equal(editor.visibilitySocietiesLoading, false);
  assert.equal(preview.computed.visibilitySelection.call(editor).mode, 'public');
  assert.deepEqual(modes(editor), ['public', 'self'], '加载失败时不显示诗社选项');
  respond = async () => ({ result: { success: true, societies: [
    { _id: 'joined', role: 'member' }, { _id: 'followed' }
  ] } });
  await editor.loadVisibilitySocieties();
  assert.equal(editor.visibilitySocietiesError, false);
  assert.equal(preview.computed.canSelectSocietyVisibility.call(editor), true);
  assert.deepEqual(Array.from(editor.visibilitySocieties, item => item._id), ['joined'], '只允许选择已加入的诗社');
  assert.deepEqual(modes(editor), ['public', 'self', 'society'], '已加入诗社的用户可选诗社成员可见');

  for (const societies of [[], [{ _id: 'followed', following: true, role: '' }]]) {
    respond = async () => ({ result: { success: true, societies } });
    const nonMember = createEditor();
    await nonMember.loadVisibilitySocieties();
    assert.deepEqual(modes(nonMember), ['public', 'self'], '未加入或仅关注诗社时只显示常规选项');
    nonMember.post.editData.poemVisibility = { mode: 'society', societyId: 'former' };
    assert.equal(nonMember.visibilitySelection.mode, 'self', '退社后恢复旧草稿时保持私密');
  }

  let reviews = 0;
  respond = async () => ++reviews === 1
    ? { result: { success: false, code: 'SERVICE_ERROR', message: 'temporary failure' } }
    : { result: { success: true } };
  await api.societyRequest('reviewJoin', { requestId: 'request-a', revision: 1, decision: 'approved' });
  assert.equal(reviews, 2, 'a transient review failure is retried once');

  reviews = 0;
  respond = async () => ++reviews === 1
    ? { result: { success: false, code: 'SERVICE_ERROR' } }
    : { result: { success: true, alreadyReviewed: true } };
  assert.equal((await api.societyRequest('reviewJoin', { requestId: 'request-a', revision: 1, decision: 'approved' })).alreadyReviewed, true,
    'a retry accepts the idempotent result when the first review may have committed');
  assert.equal(reviews, 2);

  transportFailure = Object.assign(new Error('response lost after commit'), { code: 'CLOUD_CALL_FAILED' });
  const originalCloudCall = calls.length;
  respond = async () => ({ result: { success: true, alreadyReviewed: true } });
  assert.equal((await api.societyRequest('reviewJoin', { requestId: 'request-a', revision: 1, decision: 'approved' })).alreadyReviewed, true);
  assert.equal(calls.length - originalCloudCall, 2, 'an uncertain transport result is retried only once');

  reviews = 0;
  respond = async () => { reviews++; return { result: { success: false, code: 'FORBIDDEN', message: 'not allowed' } }; };
  await assert.rejects(api.societyRequest('reviewJoin', { requestId: 'request-a', revision: 1, decision: 'approved' }), error => error.code === 'FORBIDDEN');
  assert.equal(reviews, 1, 'authorization failures are not retried');

  transportFailure = Object.assign(new Error('SDK details must remain private'), { code: 'TCB_AUTH_FAILED' });
  await assert.rejects(api.societyRequest('saveContent'), error =>
    error.code === 'TCB_AUTH_FAILED' && /TCB_AUTH_FAILED/.test(error.message) && !/SDK details/.test(error.message));
  transportFailure = null;
  respond = async () => ({ result: { success: false, code: 'SERVICE_ERROR', message: '诗社服务暂时不可用，请稍后重试' } });
  await assert.rejects(api.societyRequest('saveContent'), error =>
    error.code === 'SERVICE_ERROR' && /SERVICE_ERROR/.test(error.message));
  console.log('societies client: PASS — login-only requests, login prompts, account isolation, stale responses and idempotent review retry');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
