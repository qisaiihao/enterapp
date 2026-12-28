// 手动放行压缩、上传、写入、审核和换链。只用内存中的个人资料和账号。
const assert = require('node:assert/strict');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

function fixture() {
  const app = { globalData: { openid: 'me', isLoggedIn: true, userInfo: {
    _openid: 'me', nickName: '旧名', appBackgroundUrl: 'cloud://old', appBackgroundMode: 'full'
  } } };
  const storage = new Map([['appBackgroundUrlCache', 'https://old']]);
  const compressions = [], uploads = [], requests = [], urls = [], events = [], notices = [];
  const pause = (queue, data) => {
    const task = deferred();
    queue.push({ ...task, data });
    return task.promise;
  };
  const uni = {
    setStorageSync: (key, value) => storage.set(key, value),
    getStorageSync: key => storage.get(key),
    removeStorageSync: key => storage.delete(key),
    showToast: opts => notices.push(opts.title),
    showModal: opts => notices.push(opts.title),
    navigateBack: () => notices.push('back'),
    compressImage: options => compressions.push(options),
    chooseImage: options => { uni.selection = options; }
  };
  const deps = {
    getApp: () => app, uni,
    getCurrentPlatform: () => 'app', getCurrentPages: () => [],
    STICKER_AVATAR_PATHS: [], normalizeStickerAvatarPath: value => value, isStickerAvatar: () => false,
    resolveGrowthStatsVisibility: user => !!user.showGrowthStats,
    emitAppBackgroundUpdated: event => events.push(event),
    emitAvatarUpdated: (id, payload) => events.push(payload),
    invalidateMyInfo: () => notices.push('invalidate'),
    writeLocalGrowthStatsVisibility: (id, value) => storage.set('growth', value),
    uploadFile: (_, path) => pause(uploads, path),
    cloudCall: (name, data) => pause(requests, { name, data }),
    fileUrlCache: { getTempUrl: id => pause(urls, id) }
  };
  Object.assign(deps, load('utils/app-state.js', { ...deps, shallowRef: require('vue').shallowRef },
    ['getAppState', 'setUserSession', 'getOpenid', 'getActiveAccountId', 'patchAppState']));
  Object.assign(deps, load('utils/appBackground.js', deps, [
    'updateCurrentUserAppBackground', 'getCachedAppBackgroundUrl', 'syncAppBackgroundFromUserInfo'
  ]));
  const profile = load('pages/profile/profile.vue', deps);
  const page = {
    ...profile.methods, userInfo: { ...app.globalData.userInfo },
    appBackgroundResolvedUrl: 'https://old', appBackgroundMode: 'full',
    page: 4, myPosts: [{ _id: 'visible' }], pendingRefreshToken: 1,
    get isFullBackground() { return this.appBackgroundMode === 'full'; },
    get isHeaderBackground() { return this.appBackgroundMode === 'header'; },
    setData(patch) { Object.assign(this, patch); }
  };
  for (const name of ['profileHeaderBackground', 'profileFullBackground']) {
    Object.defineProperty(page, name, { get: profile.computed[name] });
  }
  function editor() {
    uni.showLoading = () => {};
    uni.hideLoading = () => {};
    const definition = load('pages-user/profile-edit/profile-edit.vue', deps);
    const edit = {
      ...definition.data(), ...definition.methods,
      setData(patch) { Object.assign(this, patch); },
      moderateProfileContent: async () => ({ passed: true })
    };
    Object.defineProperty(edit, 'hasChanges', { get: definition.computed.hasChanges });
    return edit;
  }
  return { app, uni, deps, storage, compressions, uploads, requests, events, notices, urls, page, editor };
}

async function backgroundSuccess() {
  const { app, uni, deps, storage, compressions, uploads, requests, events, urls, page } = fixture();
  const stale = deps.syncAppBackgroundFromUserInfo(app.globalData.userInfo, { emit: true });
  page.handleReplaceBackground();
  const task = uni.selection.success({ tempFilePaths: ['local.jpg'] });
  assert.equal(page.backgroundPreview.url, 'local.jpg');
  assert.equal(page.profileHeaderBackground, true);
  assert.equal(page.profileFullBackground, false);
  assert.equal(app.globalData.userInfo.appBackgroundUrl, 'cloud://old');
  assert.equal(storage.get('appBackgroundUrlCache'), 'https://old');
  page.saveProfileBackground('second.jpg', 'me');
  assert.equal(compressions.length, 1, '同一张背景同步期间不能重复提交');
  compressions[0].success({ tempFilePath: 'compressed.jpg' });
  await drain();
  assert.equal(uploads[0].data, 'compressed.jpg');
  uploads[0].resolve('cloud://new');
  await drain();
  assert.equal(requests[0].data.name, 'updateUserProfile');
  assert.equal(requests[0].data.data.appBackgroundUrl, 'cloud://new');
  assert.equal(events.length, 0);
  requests[0].resolve({ result: { success: true } });
  await drain();
  assert.equal(page.backgroundPreview.url, 'local.jpg', '云文件链接尚未就绪时仍保留预览');
  urls[1].resolve('https://new');
  await task;
  assert.equal(page.backgroundPreview, null);
  assert.equal(page.appBackgroundResolvedUrl, 'https://new');
  assert.equal(storage.get('userInfo').appBackgroundUrl, 'cloud://new');
  assert.equal(page.page, 4);
  assert.equal(page.myPosts[0]._id, 'visible');
  assert.ok(page.pendingRefreshToken > 1);
  urls[0].resolve('https://old');
  await stale;
  assert.equal(storage.get('appBackgroundUrlCache'), 'https://new', '迟到的旧换链不能覆盖已确认的背景');
  assert.equal(events.length, 1);

  const remove = page.handleClearBackground();
  page.handleBackgroundActionSheetSelect(0);
  await drain();
  assert.equal(page.profileHeaderBackground, false);
  assert.equal(app.globalData.userInfo.appBackgroundUrl, 'cloud://new');
  requests[1].resolve({ result: { success: false } });
  await remove;
  assert.equal(page.profileHeaderBackground, true);
  assert.equal(page.appBackgroundResolvedUrl, 'https://new');
  assert.equal(events.length, 1, '云端业务拒绝不能清除全局缓存');
  const retry = page.saveProfileBackground('', 'me');
  requests[2].resolve({ result: { success: true } });
  await retry;
  assert.equal(page.profileHeaderBackground, false);
  assert.equal(storage.has('appBackgroundUrlCache'), false);
  assert.equal(events[1].cleared, true);
}

async function failedUploadAndAccountSwitch() {
  const f = fixture();
  const task = f.page.saveProfileBackground('local.jpg', 'me');
  f.compressions[0].fail();
  await drain();
  assert.equal(f.uploads[0].data, 'local.jpg');
  f.uploads[0].reject(new Error('offline'));
  await task;
  assert.equal(f.page.backgroundPreview, null);
  assert.equal(f.page.profileFullBackground, true);
  assert.equal(f.requests.length, 0);
  assert.equal(f.notices.at(-1), '背景更新失败，请重试');
  const next = f.page.saveProfileBackground('other.jpg', 'me');
  f.compressions[1].fail();
  await drain();
  f.deps.setUserSession({ _openid: 'other' }, 'other');
  f.uploads[1].resolve('cloud://other');
  await next;
  assert.equal(f.requests.length, 0, '不以新账号写入旧图片');
  assert.equal(f.events.length, 0);
}

async function saveProfile() {
  const f = fixture();
  const edit = f.editor();
  const read = edit.fetchUserProfile();
  edit.nickName = '改名';
  edit.processAvatar('local.jpg');
  f.requests[0].resolve({ result: { success: true, userInfo: { nickName: '旧名', bio: '简介', avatarUrl: 'avatar' } } });
  await read;
  assert.equal(edit.avatarUrl, 'local.jpg');
  assert.equal(edit.nickName, '改名');
  assert.equal(edit.originalData.nickName, '旧名');
  assert.equal(edit.bio, '简介');
  const upload = edit.onSaveChanges();
  await drain();
  f.uploads[0].resolve('');
  await upload;
  assert.equal(edit.tempAvatarPath, 'local.jpg');
  assert.equal(f.requests.length, 1, '未成功上传头像时不提交资料');
  edit.avatarUrl = edit.originalData.avatarUrl;
  edit.tempAvatarPath = null;
  edit.showGrowthStats = true;
  const review = deferred();
  edit.moderateProfileContent = () => review.promise;
  const pending = edit.onSaveChanges();
  edit.onSaveChanges();
  assert.equal(f.events.length, 0);
  review.resolve({ passed: false });
  await pending;
  assert.equal(f.requests.length, 1);
  assert.equal(f.storage.has('growth'), false);
  edit.moderateProfileContent = async () => ({ passed: true });
  const failed = edit.onSaveChanges();
  await drain();
  f.requests[1].resolve({ result: { success: false, message: '保存失败' } });
  await failed;
  assert.equal(edit.nickName, '改名');
  assert.equal(f.storage.has('growth'), false);
  assert.equal(f.notices.includes('back'), false);
  const retry = edit.onSaveChanges();
  await drain();
  assert.equal(f.events.length, 0);
  f.requests[2].resolve({ result: { success: true } });
  await retry;
  assert.equal(f.events[0].profile.nickName, '改名');
  assert.equal(f.storage.get('growth'), true);
  assert.equal(f.app.globalData.userInfo.nickName, '改名');
  assert.equal(f.notices.at(-1), 'back', '云端确认后立即返回，不依赖定时器');
}

async function editAfterAccountSwitch() {
  const f = fixture();
  const edit = f.editor();
  const read = edit.fetchUserProfile();
  edit.nickName = '旧账号输入';
  f.deps.setUserSession({ _openid: 'other' }, 'other');
  f.requests[0].resolve({ result: { success: true, userInfo: { nickName: '旧账号' } } });
  await read;
  await edit.onSaveChanges();
  assert.equal(f.requests.length, 1);
  assert.equal(f.notices.at(-1), '账号已切换，请重新打开资料页');
  assert.equal(f.app.globalData.userInfo.nickName, undefined);
}

(async () => {
  await backgroundSuccess();
  await failedUploadAndAccountSwitch();
  await saveProfile();
  await editAfterAccountSwitch();
  console.log('PASS 背景即时预览、失败复原、换链隔离、资料审核、隐私确认与保存后立即返回');
})().catch(error => { console.error(error); process.exitCode = 1; });
