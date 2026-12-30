import { getActiveAccountId } from './app-state.js';
import { resolveSignatureLayout } from './signatureLayout.js';

export function readShareSignature(post) {
    const full = resolveSignatureLayout(post)?.full;
    if (full) {
        return {
            signatureSize: full.size,
            signatureVisible: full.visible,
            signaturePosition: full.position
        };
    }
    // 作者尚未调整且旧诗没有单独布局时，沿用本机之前选过的导出设置。
    let saved;
    if (post._id) {
        try {
            saved = uni.getStorageSync(`share-signature:${getActiveAccountId() || 'guest'}:${post._id}`);
        } catch (error) {
            console.warn('读取诗歌签名设置失败', error);
        }
    }
    return {
        signatureSize: saved?.signatureSize || 100,
        signatureVisible: saved?.signatureVisible !== false,
        signaturePosition: null
    };
}
