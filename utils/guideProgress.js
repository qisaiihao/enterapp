import { getActiveAccountId, getAppState } from './app-state.js';
import { cloudCall } from './cloudCall.js';
import { needsProfileSetup } from './profileSetup.js';

export function showGuideReplayHint() {
    uni.showToast({ title: '可在「我 → 设置 → 新手引导」重看', icon: 'none', duration: 2500 });
}

export function guideStage() {
    const user = getAppState().userInfo;
    return user && getActiveAccountId() && !needsProfileSetup(user) ? user.newUserGuide : '';
}

// 本地状态用于跳过无关请求。换设备时以云端实际推进的阶段为准。
export async function advanceGuide(step) {
    const openid = getActiveAccountId();
    if (!openid || !guideStage() || guideStage() === 'done') return '';
    try {
        const response = await cloudCall('updateUserProfile', {
            action: 'advanceGuide', step, openid
        }, { pageTag: 'new-user-guide' });
        const result = response?.result || response;
        if (!result?.success || !result.stage || getActiveAccountId() !== openid) return '';
        getAppState().userInfo.newUserGuide = result.stage;
        const cached = uni.getStorageSync('userInfo');
        if (cached && (cached._openid || cached.openid) === openid) {
            uni.setStorageSync('userInfo', { ...cached, newUserGuide: result.stage });
        }
        return result.from || '';
    } catch (error) {
        console.warn('新手引导进度暂未同步', error.message);
        return '';
    }
}
