/**
 * 认证辅助工具
 * 提供统一的登录检查和提示功能
 */
import { getActiveAccountId, getAppState, waitForLoginReady } from '@/utils/app-state.js';
// #ifdef APP-PLUS
import { showNativeModal } from '@/utils/appOverlay.js';
// #endif

// 恢复、登录和退出统一由会话模块写入。页面只读取，避免从旧缓存复活已失效的账号。
export function isUserLoggedIn() {
    return !!getActiveAccountId();
}

export function getCurrentUser() {
    return isUserLoggedIn() ? getAppState().userInfo : null;
}

function restoringLogin() {
    const state = getAppState();
    return !state.isLoggedIn && state._loginProcessStarted && !state._loginProcessCompleted;
}

/**
 * 要求用户登录的通用方法
 * @param {Object} options 配置选项
 * @param {string} options.title 弹窗标题，默认为"需要登录"
 * @param {string} options.content 弹窗内容，默认为"此操作需要登录，请先登录"
 * @param {string} options.confirmText 确认按钮文字，默认为"去登录"
 * @param {string} options.cancelText 取消按钮文字，默认为"取消"
 * @param {Function} options.onConfirm 确认登录后的回调
 * @param {Function} options.onCancel 取消登录后的回调
 * @param {Function} options.isCurrent 页面或操作是否仍有效
 * @returns {Promise<boolean>} 返回Promise，resolve(true)表示用户选择登录，resolve(false)表示取消
 */
export async function requireLogin(options = {}) {
    const { isCurrent = () => true } = options;
    if (!isCurrent()) return false;
    if (restoringLogin()) {
        const origin = typeof getCurrentPages === 'function' && getCurrentPages().slice(-1)[0];
        await waitForLoginReady();
        if (isUserLoggedIn() || !isCurrent() || (origin && getCurrentPages().slice(-1)[0] !== origin)) return false;
        if (restoringLogin()) {
            uni.showToast({ title: '正在恢复登录状态，请稍后再试', icon: 'none' });
            return false;
        }
    }
    const {
        title = '需要登录',
        content = '此操作需要登录，请先登录',
        confirmText = '去登录',
        cancelText = '取消',
        onConfirm,
        onCancel
    } = options;
    
    return new Promise((resolve) => {
        let showLoginModal = modalOptions => uni.showModal(modalOptions);
        // #ifdef APP-PLUS
        // 正式包的登录拦截使用系统弹窗，不依赖页面弹层挂载与渲染时机。
        showLoginModal = showNativeModal;
        // #endif
        showLoginModal({
            title,
            content,
            confirmText,
            cancelText,
            success: (res) => {
                if (!isCurrent()) return resolve(false);
                if (res.confirm) {
                    // 用户选择登录
                    uni.navigateTo({
                        url: '/pages/login/login'
                    });
                    if (typeof onConfirm === 'function') {
                        onConfirm();
                    }
                    resolve(true);
                } else {
                    // 用户取消
                    if (typeof onCancel === 'function') {
                        onCancel();
                    }
                    resolve(false);
                }
            },
            fail: () => {
                resolve(false);
            }
        });
    });
}

/**
 * 检查登录状态，如果未登录则提示登录
 * @param {Object} options 配置选项，同requireLogin
 * @returns {Promise<boolean>} 只有已登录才能执行后续操作，打开登录页不代表登录成功。
 */
export async function checkLoginOrPrompt(options = {}) {
    if (isUserLoggedIn()) return true;
    const origin = typeof getCurrentPages === 'function' && getCurrentPages().slice(-1)[0];
    await requireLogin(options);
    return isUserLoggedIn() && (!options.isCurrent || options.isCurrent()) &&
        (!origin || getCurrentPages().slice(-1)[0] === origin);
}

/**
 * 装饰器函数：为需要登录的方法添加登录检查
 * @param {Function} fn 需要登录的方法
 * @param {Object} options 登录提示选项
 * @returns {Function} 包装后的方法
 */
export function requireLoginDecorator(fn, options = {}) {
    return async function(...args) {
        const isLoggedIn = await checkLoginOrPrompt(options);
        if (isLoggedIn) {
            return fn.apply(this, args);
        }
        return null;
    };
}
