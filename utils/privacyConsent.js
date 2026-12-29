// #ifdef APP-PLUS
import { prompt as androidPrivacyPrompt } from '../androidPrivacy.json';
// #endif

// 任一文件版本更新后，需要重新确认两份文件。
export const PRIVACY_POLICY_VERSION = '2026-12-22';
export const USER_AGREEMENT_VERSION = '1';
export const PRIVACY_CONSENT_VERSION = `${PRIVACY_POLICY_VERSION}:${USER_AGREEMENT_VERSION}`;
export const PRIVACY_CONSENT_STORAGE_KEY = 'privacyConsentVersion';
export const PRIVACY_POLICY_PATH = '/pages/privacy/privacy';
export const PRIVACY_CONSENT_ACCEPTED_EVENT = 'privacyConsentAccepted';

// 存储写入/读取异常时本次会话仍视为已同意，避免当场重复弹窗和门禁误拦。
let acceptedInSession = false;

function readNativePrivacyConsent() {
    // #ifdef APP-PLUS
    try {
        if (typeof plus === 'undefined' || !plus) return null;
        // Android 仅在启用了 DCloud 原生模板时读取原生弹窗的同意结果。
        if (plus.os?.name === 'Android' && androidPrivacyPrompt !== 'template') return null;
        const runtime = plus.runtime;
        if (runtime && typeof runtime.isAgreePrivacy === 'function') {
            return runtime.isAgreePrivacy() === true;
        }
    } catch (error) {}
    // #endif
    return null;
}

function syncNativePrivacyConsent(agreed) {
    // #ifdef APP-PLUS
    try {
        const runtime = typeof plus !== 'undefined' && plus ? plus.runtime : null;
        if (!runtime) {
            return;
        }
        const method = agreed ? 'agreePrivacy' : 'disagreePrivacy';
        if (typeof runtime[method] === 'function') {
            runtime[method]();
        }
    } catch (error) {}
    // #endif
}

function persistPrivacyConsent() {
    try {
        if (typeof uni !== 'undefined' && typeof uni.setStorageSync === 'function') {
            uni.setStorageSync(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION);
        }
    } catch (error) {}
}

export function hasAcceptedPrivacyConsent() {
    if (acceptedInSession) {
        return true;
    }
    // 热更新保留原生同意标记。已有版本记录时，先确认用户同意的是本版政策。
    try {
        const version = uni.getStorageSync(PRIVACY_CONSENT_STORAGE_KEY);
        if (version) return version === PRIVACY_CONSENT_VERSION;
    } catch (error) {
        return false;
    }
    if (readNativePrivacyConsent() === true) {
        acceptedInSession = true;
        persistPrivacyConsent();
        return true;
    }
    return false;
}

export function acceptPrivacyConsent() {
    const alreadyAccepted = hasAcceptedPrivacyConsent();
    acceptedInSession = true;
    persistPrivacyConsent();
    syncNativePrivacyConsent(true);
    if (!alreadyAccepted && typeof uni !== 'undefined' && typeof uni.$emit === 'function') {
        uni.$emit(PRIVACY_CONSENT_ACCEPTED_EVENT);
    }
}

export function declinePrivacyConsent() {
    syncNativePrivacyConsent(false);
}

// 已同意时立即执行，否则等同意事件；返回取消订阅函数。
export function runAfterPrivacyConsent(callback) {
    if (typeof callback !== 'function') {
        return () => {};
    }
    if (hasAcceptedPrivacyConsent()) {
        callback();
        return () => {};
    }
    if (typeof uni === 'undefined' || typeof uni.$on !== 'function') {
        return () => {};
    }
    const handler = () => callback();
    uni.$on(PRIVACY_CONSENT_ACCEPTED_EVENT, handler);
    return () => {
        if (typeof uni !== 'undefined' && typeof uni.$off === 'function') {
            uni.$off(PRIVACY_CONSENT_ACCEPTED_EVENT, handler);
        }
    };
}

export function openPrivacyPolicy() {
    if (typeof uni !== 'undefined' && typeof uni.navigateTo === 'function') {
        uni.navigateTo({ url: PRIVACY_POLICY_PATH });
    }
}

export function openUserAgreement() {
    if (typeof uni !== 'undefined' && typeof uni.navigateTo === 'function') {
        uni.navigateTo({ url: `${PRIVACY_POLICY_PATH}?document=agreement` });
    }
}

export default {
    PRIVACY_POLICY_VERSION,
    USER_AGREEMENT_VERSION,
    PRIVACY_CONSENT_VERSION,
    PRIVACY_CONSENT_STORAGE_KEY,
    PRIVACY_POLICY_PATH,
    PRIVACY_CONSENT_ACCEPTED_EVENT,
    hasAcceptedPrivacyConsent,
    acceptPrivacyConsent,
    declinePrivacyConsent,
    runAfterPrivacyConsent,
    openPrivacyPolicy,
    openUserAgreement
};
