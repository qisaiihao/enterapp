const assert = require('node:assert/strict');
const { computed, shallowRef, watch } = require('vue');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

function runtime() {
  const clock = fakeTime();
  const app = { globalData: {} };
  const storage = new Map([['openid', 'old-account']]);
  const dialogs = [], routes = [], reads = [];
  const uni = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    navigateTo: options => routes.push(options.url), navigateBack: () => routes.push('back'),
    showLoading() {}, hideLoading() {}, showToast() {}
  };
  const globals = {
    uni, getApp: () => app, ...clock.globals, shallowRef,
    showNativeModal: options => dialogs.push(options), getStatusBarHeightCompat: () => 0,
    getCurrentPlatform: () => 'app', getThemeMode: () => 'light', applyThemeMode: mode => mode
  };
  Object.assign(globals, load('utils/app-state.js', globals, [
    'getActiveAccountId', 'getAppState', 'getOpenid', 'patchAppState', 'setUserSession', 'clearUserSession',
    'markLoginProcessStarted', 'markLoginProcessCompleted', 'waitForLoginReady'
  ]));
  Object.assign(globals, load('utils/auth.js', globals, ['getCurrentUserId']));
  Object.assign(globals, load('utils/authHelper.js', globals, [
    'isUserLoggedIn', 'getCurrentUser', 'requireLogin', 'checkLoginOrPrompt'
  ]));
  Object.assign(globals, load('api-cache/messages.js', {
    ...globals, cacheManager: { namespace: () => ({}) }
  }, ['getMessageViewer']));
  globals.markLoginProcessStarted();
  globals.patchAppState({ openid: 'anonymous-runtime' });
  function page(file, deps = {}, overrides = {}) {
    const def = load(file, { ...globals, ...deps });
    const vm = {
      ...def.data(), ...def.methods, setData(patch) { Object.assign(this, patch); }, ...overrides
    };
    return { vm, def, show: () => def.onShow.call(vm) };
  }
  function login(id) {
    globals.setUserSession({ _openid: id, nickName: id });
    globals.markLoginProcessCompleted();
  }
  return { ...globals, storage, page, login, dialogs, routes, reads, clock };
}

async function testDeepLinks() {
  const run = runtime();
  const record = name => run.reads.push([name, run.getActiveAccountId()]);
  const messages = run.page('pages-tools/messages/messages.vue', {}, {
    markAllMessagesAsRead() { record('mark'); }, loadMessages() { record('messages'); }
  });
  const folders = run.page('pages-content/favorite-folders/favorite-folders.vue', {}, {
    async loadFolders() { record('folders'); }
  });
  const board = run.page('pages-content/board/board.vue', {
    async boardRequest() { record('board'); return { viewer: run.getActiveAccountId(), notes: [] }; }
  });
  const drafts = run.page('pages-content/draft-box/draft-box.vue', {}, {
    loadDrafts() { record('drafts'); }
  });
  const abandoned = run.page('pages-tools/messages/messages.vue', {}, {
    markAllMessagesAsRead: () => assert.fail('离开的消息页不能标记已读')
  });
  const pages = [messages, folders, board, drafts, abandoned];
  const opening = pages.map(page => page.show());
  abandoned.def.onUnload.call(abandoned.vm);
  await drain();
  assert.deepEqual(run.dialogs, []);
  assert.deepEqual(run.reads, [], '匿名运行时标识不能放行私有数据');
  run.login('alice');
  await Promise.all(opening);
  assert.deepEqual(run.reads.sort(), ['board', 'drafts', 'folders', 'mark', 'messages'].map(key => [key, 'alice']));
  assert.equal(board.vm.ready, true);
  assert.equal(folders.vm.folderOwner, 'alice');
  assert.deepEqual(run.dialogs, []);
  folders.vm.folders = [{ _id: 'private' }];
  run.login('bob');
  await folders.show();
  assert.equal(folders.vm.folders.length, 0);
  assert.deepEqual(run.reads.at(-1), ['folders', 'bob']);
}

async function testVisiblePagesAfterSlowStartup() {
  const run = runtime();
  const record = name => run.reads.push([name, run.getActiveAccountId()]);
  const pages = [
    run.page('pages-tools/messages/messages.vue', {}, {
      markAllMessagesAsRead() {}, loadMessages() { record('messages'); }
    }),
    run.page('pages-content/favorite-folders/favorite-folders.vue', {}, {
      async loadFolders() { record('folders'); }
    }),
    run.page('pages-content/draft-box/draft-box.vue', {}, { loadDrafts() { record('drafts'); } }),
    run.page('pages-content/board/board.vue', {
      async boardRequest() { record('board'); return { viewer: run.getActiveAccountId(), notes: [] }; }
    })
  ];
  const dispose = pages.map(({ def, vm }) =>
    watch(() => def.computed.pageAccountId.call(vm), def.watch.pageAccountId.bind(vm)));
  const pending = pages.map(page => page.show());
  await run.clock.tick(7000);
  await Promise.all(pending);
  assert.equal(run.dialogs.length, 0, '超时未确认的访客不误弹登录');
  for (const id of ['alice', 'bob']) {
    run.login(id);
    await drain();
    assert.deepEqual(run.reads.splice(0).sort(), ['board', 'drafts', 'folders', 'messages'].map(page => [page, id]));
  }
  for (const { vm, def } of pages) def.onHide.call(vm);
  run.login('carol');
  await drain();
  assert.deepEqual(run.reads, [], '隐藏的页面不发请求');
  dispose.forEach(stop => stop());
}

async function testGuestReturn() {
  for (const file of ['pages-publish/add/add.vue', 'pages-content/favorite-folders/favorite-folders.vue']) {
    const run = runtime();
    run.markLoginProcessCompleted();
    const { def, vm, show } = run.page(file, {
      getCreationFields: () => ({}), getPoemTypographyFields: () => ({}), createPublishDraftSessionId: () => 'draft'
    }, {
      loadFolders: () => assert.fail('访客不能读取收藏夹'),
      loadAllExistingTags: () => assert.fail('访客不能进入编辑页初始化')
    });
    const entering = def.onLoad ? def.onLoad.call(vm, {}) : show();
    await drain();
    assert.equal(run.dialogs.length, 1);
    run.dialogs[0].success({ confirm: true });
    await entering;
    assert.deepEqual(run.routes, ['/pages/login/login'], '选择登录不能同时返回上页');
    await show();
    assert.deepEqual(run.routes, ['/pages/login/login', 'back'], '取消登录返回未初始化页面时只退一次');
  }
}

async function testReactiveIdentity() {
  const run = runtime();
  const poet = run.page('pages-user/poet-profile/poet-profile.vue');
  const editable = computed(() => poet.def.computed.canEdit.call(poet.vm));
  const profile = run.page('pages-user/user-profile/user-profile.vue');
  const current = () => [editable.value, profile.vm.getCurrentUserId(), run.getCurrentUserId({ openid: 'old-account' })];
  assert.deepEqual(current(), [false, '', '']);
  run.login('alice');
  assert.deepEqual(current(), [true, 'alice', 'alice']);
  run.clearUserSession();
  run.patchAppState({ openid: 'alice' });
  assert.deepEqual(current(), [false, '', ''], '退出后匿名标识与之前账号相同也不能编辑');
}

async function testAdminPage() {
  const run = runtime();
  let checks = 0, loads = 0;
  const permissions = deferred();
  const page = run.page('pages-tools/image-manager/image-manager.vue', {
    refreshAdminStatus() { checks++; return permissions.promise; }
  }, { loadImageHistory() { loads++; } });
  const opening = page.def.onLoad.call(page.vm);
  await drain();
  assert.equal(checks, 0);
  run.login('alice');
  await drain();
  assert.equal(checks, 1);
  assert.equal(loads, 0);
  permissions.resolve(true);
  await opening;
  assert.equal(loads, 1);
  assert.equal(page.def.computed.isAdmin.call(page.vm), true);
  run.login('bob');
  assert.equal(page.def.computed.isAdmin.call(page.vm), false, '不能复用上个账号的管理员权限');
}

async function testLateProfileWrites() {
  const run = runtime();
  run.login('alice');
  const response = deferred();
  const setup = run.page('pages-user/profile-setup/profile-setup.vue',
    { cloudCall: () => response.promise }, { canSubmit: true, leaveForHome: () => assert.fail('旧账号不能导航') });
  await setup.def.onLoad.call(setup.vm);
  const pending = setup.vm.onSubmit();
  run.login('bob');
  response.resolve({ result: { success: true, userInfo: { _openid: 'alice' } } });
  await pending;
  assert.equal(run.getCurrentUserId(), 'bob');
  assert.equal(run.storage.get('userInfo')._openid, 'bob');
  const verification = deferred();
  let updates = 0;
  const edit = run.page('pages-user/profile-edit/profile-edit.vue', {}, {
    _profileOwnerId: 'bob', newPhoneNumber: '13800000000', smsCode: '123456',
    $tcb: { callFunction: () => verification.promise },
    callCloudFunction: () => { updates++; return { result: { success: true } }; }
  });
  const updating = edit.vm.handleEditPhoneConfirm();
  run.login('carol');
  verification.resolve({ result: { success: true } });
  await updating;
  assert.equal(updates, 0, '不能为新账号提交上一账号的手机号');
  assert.equal(run.storage.get('userInfo').phoneNumber, undefined);
}

(async () => {
  for (const test of [testDeepLinks, testVisiblePagesAfterSlowStartup, testGuestReturn, testReactiveIdentity, testAdminPage, testLateProfileWrites]) {
    await test();
    console.log('PASS ' + test.name);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
