import fileUrlCache from '@/cache/core/file-url';
import { emitAppBackgroundUpdated } from '@/utils/events.js';
import { setUserSession } from '@/utils/app-state.js';
import { commitLoginSession } from '@/utils/accountCacheReset.js';

const APP_BACKGROUND_STORAGE_KEY = 'appBackgroundUrlCache';

function getAppInstance() {
    if (typeof getApp !== 'function') {
        return null;
    }
    try {
        return getApp();
    } catch (_) {
        return null;
    }
}

function cloneUserInfo(userInfo) {
    return userInfo && typeof userInfo === 'object' ? { ...userInfo } : null;
}

export function normalizeAppBackgroundUrl(url) {
    return typeof url === 'string' ? url.trim() : '';
}

export function normalizeAppBackgroundMode(mode, backgroundUrl = '') {
    const normalizedUrl = normalizeAppBackgroundUrl(backgroundUrl);
    if (!normalizedUrl) {
        return '';
    }
    return typeof mode === 'string' && mode.trim().toLowerCase() === 'header' ? 'header' : 'full';
}

export function getRawAppBackgroundUrl(userInfo = null) {
    return normalizeAppBackgroundUrl(userInfo && userInfo.appBackgroundUrl);
}

export function getRawAppBackgroundMode(userInfo = null) {
    return normalizeAppBackgroundMode(userInfo && userInfo.appBackgroundMode, getRawAppBackgroundUrl(userInfo));
}

export function getCachedAppBackgroundUrl() {
    try {
        return normalizeAppBackgroundUrl(uni.getStorageSync(APP_BACKGROUND_STORAGE_KEY));
    } catch (_) {
        return '';
    }
}

export function setCachedAppBackgroundUrl(url) {
    const normalizedUrl = normalizeAppBackgroundUrl(url);
    try {
        if (normalizedUrl) {
            uni.setStorageSync(APP_BACKGROUND_STORAGE_KEY, normalizedUrl);
        } else {
            uni.removeStorageSync(APP_BACKGROUND_STORAGE_KEY);
        }
    } catch (_) {}
    return normalizedUrl;
}

export async function resolveAppBackgroundUrl(url) {
    const normalizedUrl = normalizeAppBackgroundUrl(url);
    if (!normalizedUrl) {
        return '';
    }
    if (!normalizedUrl.startsWith('cloud://')) {
        return normalizedUrl;
    }
    try {
        return await fileUrlCache.getTempUrl(normalizedUrl);
    } catch (error) {
        console.warn('[appBackground] resolve cloud url failed', error);
        return '';
    }
}

export async function syncAppBackgroundFromUserInfo(userInfo, { emit = false } = {}) {
    const rawUrl = getRawAppBackgroundUrl(userInfo);
    const mode = getRawAppBackgroundMode(userInfo);
    if (!rawUrl) {
        setCachedAppBackgroundUrl('');
        if (emit) {
            emitAppBackgroundUpdated({
                url: '',
                rawUrl: '',
                mode: '',
                cleared: true
            });
        }
        return { url: '', mode: '' };
    }

    // 换链期间用户可能已更换背景或账号，旧链接不能再写入共享缓存和其他页面。
    const session = getAppInstance()?.globalData;
    const owner = session?.openid;
    const version = session?._sessionVersion;
    const source = getRawAppBackgroundUrl(session?.userInfo);
    const resolvedUrl = await resolveAppBackgroundUrl(rawUrl);
    const latest = getAppInstance()?.globalData;
    if (latest?._sessionVersion !== version || latest?.openid !== owner || getRawAppBackgroundUrl(latest?.userInfo) !== source) {
        return { url: '', mode: '' };
    }
    setCachedAppBackgroundUrl(resolvedUrl);
    if (emit) {
        emitAppBackgroundUpdated({
            url: resolvedUrl,
            rawUrl,
            mode,
            cleared: !resolvedUrl
        });
    }
    return {
        url: resolvedUrl,
        mode
    };
}

function normalizeUserInfo(userInfo) {
    const normalizedUserInfo = cloneUserInfo(userInfo);
    if (normalizedUserInfo) {
        normalizedUserInfo.appBackgroundUrl = getRawAppBackgroundUrl(normalizedUserInfo);
        normalizedUserInfo.appBackgroundMode = getRawAppBackgroundMode(normalizedUserInfo);
    }
    return normalizedUserInfo;
}

export async function applyUserInfoWithAppBackground(userInfo, { emit = true, writeStorage = true, writeGlobal = true } = {}) {
    const normalizedUserInfo = normalizeUserInfo(userInfo);
    if (writeGlobal) {
        setUserSession(normalizedUserInfo, null, { writeStorage });
    } else if (writeStorage) {
        try {
            if (normalizedUserInfo) {
                uni.setStorageSync('userInfo', normalizedUserInfo);
            } else {
                uni.removeStorageSync('userInfo');
            }
        } catch (_) {}
    }

    await syncAppBackgroundFromUserInfo(normalizedUserInfo, { emit });
    return normalizedUserInfo;
}

export async function applyAuthenticatedUserSession(
    userInfo,
    {
        openid = null,
        emit = true,
        writeStorage = true,
        writeGlobal = true
    } = {}
) {
    const normalizedUserInfo = normalizeUserInfo(userInfo);
    let resolvedOpenid = normalizedUserInfo?._openid || normalizedUserInfo?.openid || openid || '';
    // 背景图换链可能比退出、切换账号更晚完成，会话必须在换链前一次写入。
    if (writeGlobal) {
        resolvedOpenid = commitLoginSession(normalizedUserInfo, resolvedOpenid, { writeStorage });
    } else if (writeStorage && normalizedUserInfo && resolvedOpenid) {
        try {
            uni.setStorageSync('userInfo', normalizedUserInfo);
            uni.setStorageSync('userOpenId', resolvedOpenid);
            uni.removeStorageSync('openid');
        } catch (_) {}
    }
    await syncAppBackgroundFromUserInfo(normalizedUserInfo, { emit });
    return {
        userInfo: normalizedUserInfo,
        openid: resolvedOpenid
    };
}

export async function updateCurrentUserAppBackground(rawUrl, { emit = true, mode } = {}) {
    const app = getAppInstance();
    let nextUserInfo = null;
    const normalizedRawUrl = normalizeAppBackgroundUrl(rawUrl);

    if (app && app.globalData && app.globalData.userInfo) {
        nextUserInfo = { ...app.globalData.userInfo, appBackgroundUrl: normalizedRawUrl };
    } else {
        try {
            const storedUserInfo = uni.getStorageSync('userInfo');
            if (storedUserInfo && typeof storedUserInfo === 'object') {
                nextUserInfo = { ...storedUserInfo, appBackgroundUrl: normalizedRawUrl };
            }
        } catch (_) {}
    }

    if (!nextUserInfo) {
        setCachedAppBackgroundUrl('');
        if (emit) {
            emitAppBackgroundUpdated({ url: '', rawUrl: '', mode: '', cleared: true });
        }
        return null;
    }

    nextUserInfo.appBackgroundMode = normalizeAppBackgroundMode(mode || nextUserInfo.appBackgroundMode, normalizedRawUrl);
    return applyUserInfoWithAppBackground(nextUserInfo, { emit, writeStorage: true, writeGlobal: true });
}
