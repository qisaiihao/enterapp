import { shallowRef } from 'vue';

// 业务账号和云调用的运行时 openid 分开。访客也可以有运行时 openid。
let activeAccount;
function accountIdOf(state) {
  if (!state.isLoggedIn) return '';
  const owner = profileId(state.userInfo);
  return owner && owner === state.openid ? owner : '';
}

export function getActiveAccountId() {
  if (!activeAccount) activeAccount = shallowRef(accountIdOf(ensureState()));
  return activeAccount.value;
}

const OPENID_KEYS = ['userOpenId', 'openid'];
const LOGGED_OUT_KEY = 'sessionLoggedOut';
const loginWaiters = new Set();
const LOGIN_WAIT_MS = 6000;
let startupUser = null;
let loginDeadline = 0;
let signedOut = false;

const DEFAULT_STATE = {
  userInfo: null,
  openid: null,
  isLoggedIn: false,
  _sessionVersion: 0,
  _loginProcessStarted: false,
  _loginProcessCompleted: false,
  _loginProcessFailed: false
};

function getAppInstance() {
  if (typeof getApp !== 'function') {
    return null;
  }
  try {
    return getApp();
  } catch (error) {
    return null;
  }
}

function ensureState() {
  const app = getAppInstance();
  if (!app) {
    return { ...DEFAULT_STATE };
  }
  app.globalData = app.globalData || {};
  Object.keys(DEFAULT_STATE).forEach((key) => {
    if (typeof app.globalData[key] === 'undefined') {
      app.globalData[key] = DEFAULT_STATE[key];
    }
  });
  return app.globalData;
}

function readStorage(key) {
  try { return uni.getStorageSync(key); } catch (_) { return null; }
}

function writeStorageValue(key, value) {
  try {
    if (value == null) uni.removeStorageSync(key);
    else uni.setStorageSync(key, value);
  } catch (_) {
    // 存储不可用时，本次运行仍以全局会话为准。
  }
}

function validId(value) {
  return typeof value === 'string' && value.trim() && value.trim() !== '123456' ? value.trim() : null;
}

function profileId(user) {
  return validId(user?._openid) || validId(user?.openid);
}

function readOpenidFromStorage() {
  for (const key of OPENID_KEYS) {
    const value = validId(readStorage(key));
    if (value) return value;
  }
  return null;
}

export function getAppState() {
  return ensureState();
}

export function patchAppState(partial = {}) {
  const state = ensureState();
  Object.keys(partial).forEach((key) => {
    state[key] = partial[key];
  });
  if (activeAccount) activeAccount.value = accountIdOf(state);
  if (!isRestoring(state)) loginWaiters.forEach(done => done());
  return state;
}

function isRestoring(state) {
  return state._loginProcessStarted && !state._loginProcessCompleted && !state.isLoggedIn;
}

// 直达业务页可能早于开屏，多个入口等待同一轮结果，不重复发起认证或轮询。
export function waitForLoginReady() {
  if (!isRestoring(ensureState())) return Promise.resolve();
  const remaining = loginDeadline - Date.now();
  if (remaining <= 0) {
    useStartupSession();
    return Promise.resolve();
  }
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      loginWaiters.delete(done);
      resolve();
    };
    const timer = setTimeout(() => {
      useStartupSession();
      done();
    }, remaining);
    loginWaiters.add(done);
  });
}

function normalizeUser(userInfo, openid) {
  if (!openid || !userInfo || typeof userInfo !== 'object' || Array.isArray(userInfo)) return null;
  if (userInfo._openid === openid && !('password' in userInfo) &&
      (!userInfo.openid || userInfo.openid === openid)) return userInfo;
  const user = { ...userInfo, _openid: openid };
  if (user.openid) user.openid = openid;
  delete user.password;
  return user;
}

// 仅在隐私同意后读取。先对齐首屏请求使用的身份，正常开屏仍等资料核验完成。
export function prepareStartupSession() {
  loginDeadline = Date.now() + LOGIN_WAIT_MS;
  signedOut = signedOut || readStorage(LOGGED_OUT_KEY) === true;
  const cached = !signedOut && readStorage('userInfo');
  const openid = profileId(cached);
  startupUser = normalizeUser(cached, openid);
  if (startupUser) {
    patchAppState({ openid });
    if (startupUser !== cached) writeStorageValue('userInfo', startupUser);
    writeStorageValue('userOpenId', openid);
    writeStorageValue('openid', null);
  } else if (cached || signedOut) {
    writeStorageValue('userInfo', null);
  }
  return { userInfo: startupUser, loggedOut: signedOut };
}

// 手动跳过、超时或直达页面时沿用本次启动读取的会话，后台核验仍可更新或撤销它。
export function useStartupSession() {
  const state = ensureState();
  if (startupUser && isRestoring(state) && state.openid === startupUser._openid) {
    patchAppState({ userInfo: startupUser, isLoggedIn: true });
  }
}

export function setUserSession(userInfo, openid = null, { writeStorage = true } = {}) {
  const resolvedOpenid = profileId(userInfo) || validId(openid);
  const user = normalizeUser(userInfo, resolvedOpenid);
  const state = ensureState();
  startupUser = null;
  if (user) signedOut = false;
  if (writeStorage) {
    writeStorageValue('userInfo', user);
    writeStorageValue('userOpenId', resolvedOpenid);
    writeStorageValue('openid', null);
    if (user) writeStorageValue(LOGGED_OUT_KEY, null);
  }
  return patchAppState({
    userInfo: user,
    openid: resolvedOpenid,
    isLoggedIn: !!user,
    _sessionVersion: state._sessionVersion + (accountIdOf(state) !== (user?._openid || '') ? 1 : 0),
    _loginProcessFailed: false
  });
}

export function clearUserSession() {
  startupUser = null;
  signedOut = true;
  // 微信端退出后再次取到的运行时 openid 可能与原账号相同，不能据此自动登录。
  writeStorageValue(LOGGED_OUT_KEY, true);
  for (const key of ['userInfo', ...OPENID_KEYS, 'github_access_token', 'appBackgroundUrlCache', 'adminFlag']) {
    writeStorageValue(key, null);
  }
  return patchAppState({
    _sessionVersion: ensureState()._sessionVersion + 1,
    userInfo: null,
    openid: null,
    isLoggedIn: false,
    _loginProcessStarted: false,
    _loginProcessCompleted: false,
    _loginProcessFailed: false
  });
}

export function markLoginProcessStarted() {
  startupUser = null;
  loginDeadline = Date.now() + LOGIN_WAIT_MS;
  return patchAppState({
    _sessionVersion: ensureState()._sessionVersion + 1,
    _loginProcessCompleted: false,
    _loginProcessFailed: false,
    _loginProcessStarted: true
  });
}

export function markLoginProcessCompleted() {
  startupUser = null;
  return patchAppState({
    _loginProcessStarted: true,
    _loginProcessCompleted: true
  });
}

export function getOpenid() {
  const state = ensureState();
  if (state.openid) {
    return state.openid;
  }

  if (signedOut || readStorage(LOGGED_OUT_KEY) === true) return null;
  const cachedOpenid = readOpenidFromStorage();
  if (cachedOpenid) {
    patchAppState({ openid: cachedOpenid });
    return cachedOpenid;
  }

  return null;
}
