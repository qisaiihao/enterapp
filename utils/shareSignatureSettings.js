import { getActiveAccountId } from './app-state.js';

export function readShareSignature(post) {
    const full = post.signatureLayout?.full;
    if (full) {
        return {
            signatureSize: full.size,
            signatureVisible: full.visible,
            signaturePosition: full.position
        };
    }
    // 尚未设置发布版式的旧诗，沿用本机之前选过的导出大小和显示状态。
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
