// #ifdef H5 || APP-PLUS || APP-HARMONY
import { shallowRef } from 'vue';

// 仅在有按账号保存的显示偏好被使用时跟踪身份，匿名会话共用访客偏好。
let activeAccount;
function accountIdOf(state) {
  if (!state.isLoggedIn) return '';
  return state.openid || state.userInfo?._openid || state.userInfo?.openid || '';
}

export function getActiveAccountId() {
  if (!activeAccount) activeAccount = shallowRef(accountIdOf(ensureState()));
  return activeAccount.value;
}
// #endif

const OPENID_KEYS = ['userOpenId', 'openid'];

const DEFAULT_STATE = {
  userInfo: null,
  openid: null,
  isLoggedIn: false,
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

function readOpenidFromStorage() {
  if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') {
    return null;
  }
  for (const key of OPENID_KEYS) {
    try {
      const value = uni.getStorageSync(key);
      if (value) {
        return value;
      }
    } catch (error) {}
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
  // #ifdef H5 || APP-PLUS || APP-HARMONY
  if (activeAccount) activeAccount.value = accountIdOf(state);
  // #endif
  return state;
}

export function setUserSession(userInfo, openid = null) {
  const resolvedOpenid = openid || (userInfo && (userInfo._openid || userInfo.openid)) || null;
  const nextState = {
    userInfo: userInfo || null,
    isLoggedIn: !!userInfo,
    _loginProcessFailed: false
  };
  if (resolvedOpenid) {
    nextState.openid = resolvedOpenid;
  }
  return patchAppState(nextState);
}

export function clearUserSession() {
  return patchAppState({
    userInfo: null,
    openid: null,
    isLoggedIn: false,
    _loginProcessStarted: false,
    _loginProcessCompleted: false,
    _loginProcessFailed: false
  });
}

export function markLoginProcessStarted() {
  return patchAppState({
    _loginProcessCompleted: false,
    _loginProcessFailed: false,
    _loginProcessStarted: true
  });
}

export function markLoginProcessCompleted() {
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

  const cachedOpenid = readOpenidFromStorage();
  if (cachedOpenid) {
    patchAppState({ openid: cachedOpenid });
    return cachedOpenid;
  }

  return null;
}
