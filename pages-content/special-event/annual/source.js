import { cloudCall } from '@/utils/cloudCall.js';
import { withTimeout } from '@/utils/asyncTimeout.js';
import { getAppState, getOpenid } from '@/utils/app-state.js';
import { prepareSignatureForCard } from '@/utils/shareCanvas.js';
import fileUrls from '@/cache/core/file-url.js';

const REQUEST_TIMEOUT_MS = 15000;

// 资料与 openid 在启动或切换账号时可能暂时不一致，登录页也会识别已保存的会话。
export function hasSession() {
    const state = getAppState();
    return !!(state.isLoggedIn || state.userInfo || uni.getStorageSync('userInfo'));
}

export function account() {
    const state = getAppState();
    const openid = getOpenid();
    const stored = uni.getStorageSync('userInfo');
    const user = state.userInfo || stored;
    const profileOpenid = user?._openid || user?.openid;
    if (!openid || openid === '123456' || !user || (profileOpenid && profileOpenid !== openid)) return null;
    const matching = stored && (stored._openid || stored.openid) === openid;
    return { openid, userId: user._id || (matching && stored._id) || '' };
}

export async function fetchSnapshot(context, owner, year) {
    if (!owner?.openid) throw new Error('AUTH_REQUIRED');
    const checkOwner = () => {
        const now = account();
        if (now?.openid !== owner.openid || now?.userId !== owner.userId) throw new Error('AUTH_REQUIRED');
    };
    const call = async (name, data) => {
        checkOwner();
        // SDK 的请求超时不包含调用前等待 CloudBase 登录的时间。
        const response = await withTimeout(cloudCall(name, { ...data, openid: owner.openid }, {
            pageTag: 'annual', context, silent: true, timeoutMs: REQUEST_TIMEOUT_MS
        }), REQUEST_TIMEOUT_MS);
        checkOwner();
        const result = response.result || response;
        if (!result.success) throw new Error(result.code);
        return result;
    };
    let userId = owner.userId;
    // #ifdef H5 || APP-PLUS || APP-HARMONY
    // 旧版轻量资料没有文档 ID。仅为本次读取补齐，不改写登录态或其他账号的缓存。
    if (!userId) {
        const { userProfiles } = await call('getBatchUserProfiles', { userIds: [owner.openid], rawAvatar: true });
        const user = Array.isArray(userProfiles) && userProfiles.length === 1 ? userProfiles[0] : null;
        if (user?._openid !== owner.openid || typeof user._id !== 'string' || !user._id) throw new Error('AUTH_REQUIRED');
        userId = user._id;
    }
    // #endif
    const read = async part => {
        const result = await call('getAnnualReport', { year, part, userId });
        if (result.part !== part || !Number.isInteger(result.parts) || result.parts < 1 || result.parts > 1000) {
            throw new Error('INVALID');
        }
        return result;
    };
    const first = await read(0);
    const chunks = [first.data];
    for (let i = 1; i < first.parts; i += 4) {
        const parts = await Promise.all(Array.from({ length: Math.min(4, first.parts - i) }, (_, j) => read(i + j)));
        chunks.push(...parts.map(part => part.data));
    }
    const report = JSON.parse(chunks.join(''));
    if (report.year !== year || report.version !== 1 || report.cards.length !== report.total) throw new Error('INVALID');
    return report;
}

async function imageInfo(url) {
    if (!url || url.startsWith('cloud://')) return null;
    const src = await prepareSignatureForCard(url);
    // #ifdef H5
    if (/^https?:\/\//.test(src) && !src.startsWith(location.origin + '/')) return null;
    // #endif
    return new Promise(resolve => uni.getImageInfo({
        src, success: info => resolve({ width: info.width, height: info.height, path: info.path || src }),
        fail: () => resolve(null)
    }));
}

export async function preloadArt(report) {
    const files = [report.avatar, report.signature].filter(Boolean);
    if (!files.length) return {};
    const map = await fileUrls.getTempUrls(files);
    const [avatar, signature] = await Promise.all([imageInfo(map[report.avatar]), imageInfo(map[report.signature])]);
    return { avatar, signature };
}
