import { cloudCall } from './cloudCall.js';
import { shallowRef } from 'vue';
import { getActiveAccountId, getAppState, waitForLoginReady } from './app-state.js';

const ADMIN_FLAG_STORAGE_KEY = 'adminFlag';
const ADMIN_FLAG_TTL = 30 * 60 * 1000;

const memoryFlag = shallowRef(null);
let sessionFlag = null;
let pendingCheck = null;

function getCurrentUserInfo() {
    return getActiveAccountId() ? getAppState().userInfo : null;
}

function normalizePoemId(poemId) {
    return typeof poemId === 'string' ? poemId.trim() : '';
}

function readCachedAdminFlag() {
    if (memoryFlag.value) {
        return memoryFlag.value;
    }
    if (typeof uni === 'undefined' || typeof uni.getStorageSync !== 'function') {
        return null;
    }
    try {
        const raw = uni.getStorageSync(ADMIN_FLAG_STORAGE_KEY);
        if (raw && typeof raw === 'object') {
            memoryFlag.value = raw;
            return raw;
        }
    } catch (error) {}
    return null;
}

function saveCachedAdminFlag(flag) {
    sessionFlag = flag;
    memoryFlag.value = flag;
    if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
        try {
            uni.setStorageSync(ADMIN_FLAG_STORAGE_KEY, flag);
        } catch (error) {}
    }
}

function clearCachedAdminFlag() {
    pendingCheck = null;
    sessionFlag = null;
    if (typeof uni !== 'undefined' && typeof uni.removeStorageSync === 'function') {
        try {
            uni.removeStorageSync(ADMIN_FLAG_STORAGE_KEY);
        } catch (error) {}
    }
    memoryFlag.value = null;
}

function isFlagFresh(flag, openid) {
    if (!flag || typeof flag !== 'object') {
        return false;
    }
    if (flag.openid && flag.openid !== openid) {
        return false;
    }
    if (typeof flag.expireAt !== 'number') {
        return false;
    }
    return Date.now() < flag.expireAt;
}

// 收藏面板仅读取当前账号已有的身份结果。登录检查尚未完成时，响应式更新入口。
function hasCachedAdminAccess(openid) {
    if (!openid || openid !== getActiveAccountId()) return false;
    const flag = readCachedAdminFlag();
    // 本次登录已确认的入口随身份变更更新，避免长时间读诗中途消失。跨启动缓存必须仍有效。
    return !!(openid && flag?.openid === openid && flag.isAdmin === true && (flag === sessionFlag || isFlagFresh(flag, openid)));
}

async function refreshAdminStatus() {
    if (!getActiveAccountId()) await waitForLoginReady();
    const openid = getActiveAccountId();
    if (!openid) {
        return false;
    }

    if (pendingCheck?.openid === openid) return pendingCheck.promise;
    const check = { openid };
    pendingCheck = check;
    check.promise = requestAdminStatus(check);
    try {
        return await check.promise;
    } finally {
        if (pendingCheck === check) pendingCheck = null;
    }
}

async function requestAdminStatus(check) {
    const { openid } = check;
    try {
        const res = await cloudCall('checkAdmin', {}, {
            pageTag: 'admin-status',
            requireAuth: false,
            silent: true
        });
        const result = res && res.result && typeof res.result === 'object' ? res.result : res;
        if (pendingCheck !== check || getActiveAccountId() !== openid || (result?.openid && result.openid !== openid)) return false;
        const isAdmin = !!(result && result.isAdmin);
        saveCachedAdminFlag({
            isAdmin,
            openid,
            expireAt: Date.now() + ADMIN_FLAG_TTL
        });
        return isAdmin;
    } catch (error) {
        console.warn('[admin] refresh admin status failed:', error);
        return null;
    }
}

function resolveAdminFlag() {
    const openid = getActiveAccountId();
    const flag = readCachedAdminFlag();
    if (openid && flag?.openid === openid) {
        if (isFlagFresh(flag, openid)) {
            return { isAdmin: !!flag.isAdmin, needsRefresh: false };
        }
        return { isAdmin: !!flag.isAdmin, needsRefresh: true };
    }
    return { isAdmin: false, needsRefresh: true };
}

function isCurrentUserAdmin() {
    const { isAdmin, needsRefresh } = resolveAdminFlag();
    if (needsRefresh) {
        refreshAdminStatus().catch(() => {});
    }
    return isAdmin;
}

function isAdminUser(userInfo) {
    if (!userInfo) {
        return false;
    }

    const openid = (userInfo._openid || userInfo.openid || '').trim();
    if (!openid || openid !== getActiveAccountId()) return false;
    const flag = readCachedAdminFlag();
    if (flag?.openid === openid) {
        if (isFlagFresh(flag, openid)) {
            return !!flag.isAdmin;
        }
        refreshAdminStatus().catch(() => {});
        return !!flag.isAdmin;
    }
    refreshAdminStatus().catch(() => {});
    return false;
}

function isAdminPoemId(poemId) {
    const userInfo = getCurrentUserInfo();
    if (!userInfo || !poemId) {
        return false;
    }
    if (normalizePoemId(userInfo.poemId) !== normalizePoemId(poemId)) {
        return false;
    }
    return isCurrentUserAdmin();
}

const adminUtils = {
    getCurrentUserInfo,
    hasCachedAdminAccess,
    isAdminPoemId,
    isAdminUser,
    isCurrentUserAdmin,
    refreshAdminStatus,
    clearCachedAdminFlag
};

export {
    getCurrentUserInfo,
    hasCachedAdminAccess,
    isAdminPoemId,
    isAdminUser,
    isCurrentUserAdmin,
    refreshAdminStatus,
    clearCachedAdminFlag
};

export default adminUtils;

if (typeof module !== 'undefined' && module.exports) {
    module.exports = adminUtils;
    module.exports.default = adminUtils;
}
