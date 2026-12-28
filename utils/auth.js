import { getActiveAccountId, getOpenid, markLoginProcessCompleted, setUserSession } from './app-state.js';

// 公共云请求也需要运行时标识。业务登录校验只能使用当前会话的账号。
export async function getOpenId() {
    return getOpenid();
}

export function setLoginState(userInfo = null, openid = null) {
    setUserSession(userInfo, openid);
    markLoginProcessCompleted();
}

export function getCurrentUserId() {
    return getActiveAccountId();
}

export const authUtils = { getOpenId, setLoginState, getCurrentUserId };

export default authUtils;
