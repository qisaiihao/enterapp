import { cloudCall } from '@/utils/cloudCall.js';
import { getAppState, getOpenid } from '@/utils/app-state.js';
import { prepareSignatureForCard } from '@/utils/shareCanvas.js';
import fileUrls from '@/cache/core/file-url.js';

export function account() {
    const state = getAppState();
    const openid = getOpenid();
    const stored = uni.getStorageSync('userInfo');
    const user = state.userInfo || stored;
    if (!openid || !user || (user._openid && user._openid !== openid)) return null;
    const matching = stored && (stored._openid || stored.openid) === openid;
    return { openid, userId: user._id || (matching && stored._id) || '' };
}

export async function fetchSnapshot(context, owner, year) {
    const read = async part => {
        if (!owner || owner.openid !== account()?.openid) throw new Error('AUTH_REQUIRED');
        const response = await cloudCall('getAnnualReport', { year, part, userId: owner.userId }, {
            pageTag: 'annual', context, silent: true, timeoutMs: 15000
        });
        const result = response.result || response;
        if (!result.success) throw new Error(result.code);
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
