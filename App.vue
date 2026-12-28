<script>
// #ifdef APP-PLUS
import { checkAndUpdate } from '@/utils/appUpdate.js';
import { requestPoemWidgetNext } from '@/uni_modules/poem-widget';
import { getPoemWidgetNextToken, getPoemWidgetPostId } from '@/utils/poemWidget.js';
import { queuePoemWidgetDetail } from '@/utils/poemWidgetNavigation.js';
import { refreshLayoutSnapshot, syncDeviceOrientationLock } from '@/utils/layout.js';
import { commitLoginSession } from '@/utils/accountCacheReset.js';
// #endif
// #ifdef APP-PLUS || H5
import { cancelTabTransition } from '@/utils/appTabTransition.js';
// #endif
import {
    getAppState,
    markLoginProcessCompleted,
    markLoginProcessStarted,
    patchAppState,
    prepareStartupSession,
    setUserSession,
    useStartupSession,
    waitForLoginReady
} from '@/utils/app-state.js';
import { formatErrorForLog } from '@/utils/error-log.js';
import { hasAcceptedPrivacyConsent, runAfterPrivacyConsent } from '@/utils/privacyConsent.js';
import { ensureRuntimeOpenid, ensureTcbAuthenticated, installRuntimeBindings } from '@/utils/runtime-bootstrap.js';
import { refreshAdminStatus } from '@/utils/admin.js';
import unreadBadge from '@/cache/stores/unread-badge.js';

export default {
    data() {
        return {
            appState: {
                userInfo: null,
                openid: null,
                isLoggedIn: false,
                _loginProcessStarted: false,
                _loginProcessCompleted: false,
                _loginProcessFailed: false
            }
        };
    },

    onLaunch(options = {}) {
        installRuntimeBindings(this);
        markLoginProcessStarted();
        this.syncGlobalDataFromAppState();
        // #ifdef APP-PLUS
        this.runWhenPlusReady((plusInstance) => {
            syncDeviceOrientationLock(refreshLayoutSnapshot(), { force: true });
            this.dispatchNativeUrlScheme(this.getPlusRuntimeArguments(plusInstance));
        }, 'handle launch args');
        // #endif

        try { uni.removeStorageSync('cachedPostList'); } catch (_) {}

        // #ifdef MP-WEIXIN
        if (!this.appState._mpBuiltinFontPreloadStarted) {
            this.applyAppState({ _mpBuiltinFontPreloadStarted: true });
        }
        // #endif

        // 在首个页面 onLoad 之前同步选定账号。未同意隐私协议时仍等待用户确认。
        if (hasAcceptedPrivacyConsent()) this.runPrivacyGatedStartup(options);
        else this.$nextTick(() => this.runPrivacyGatedStartup(options));
    },

    onShow() {
        unreadBadge.startPolling();
        // #ifdef APP-PLUS
        this.runWhenPlusReady((plusInstance) => {
            syncDeviceOrientationLock(refreshLayoutSnapshot());
            this.dispatchNativeUrlScheme(this.getPlusRuntimeArguments(plusInstance));

            if (!this._newintentListenerAdded && plusInstance.globalEvent && plusInstance.globalEvent.addEventListener) {
                plusInstance.globalEvent.addEventListener('newintent', () => {
                    this.dispatchNativeUrlScheme(this.getPlusRuntimeArguments(plusInstance), true);
                });
                this._newintentListenerAdded = true;
            }
        }, 'handle app show');
        // #endif
    },

    onHide() {
        // #ifdef APP-PLUS || H5
        cancelTabTransition();
        // #endif
        unreadBadge.stopPolling();
    },

    methods: {
        // 小程序原生 TabBar 不经过 Vue 模块打包，通过 App 复用同一个等待入口。
        waitForLoginReady() {
            return waitForLoginReady();
        },

        syncGlobalDataFromAppState() {
            this.appState = getAppState();
        },

        applyAppState(partial = {}) {
            patchAppState(partial);
            this.syncGlobalDataFromAppState();
        },

        // 隐私政策确认前不登录、不检查更新，同意后由事件放行。
        runPrivacyGatedStartup(options = {}) {
            if (hasAcceptedPrivacyConsent()) {
                this.startConsentedStartup(options);
                return;
            }
            this._privacyConsentRelease = runAfterPrivacyConsent(() => {
                this._privacyConsentRelease = null;
                this.startConsentedStartup(options);
            });
            // #ifdef H5
            const path = (options.path || '').replace(/^\//, '');
            if (path && path !== 'pages/splash/splash' && path !== 'pages/privacy/privacy') {
                uni.reLaunch({ url: '/pages/splash/splash' });
            }
            // #endif
        },

        startConsentedStartup(options = {}) {
            if (!getAppState()._loginProcessCompleted) {
                this.loginAndCheckUser();
                const path = (options.path || '').replace(/^\//, '');
                if (path && path !== 'pages/splash/splash') useStartupSession();
            }
            // #ifdef APP-PLUS
            this.runWhenPlusReady(() => {
                checkAndUpdate().catch((error) => {
                    console.warn(`[App] update check failed: ${formatErrorForLog(error)}`);
                });
            }, 'check app update');
            // #endif
        },

        finishLoginProcess(extra = {}) {
            // 最终会话先写入，再发布完成状态，入口不能把恢复中的用户当作访客。
            patchAppState({ ...extra, _loginProcessFailed: !!(extra && extra._loginProcessFailed) });
            markLoginProcessCompleted();
            this.syncGlobalDataFromAppState();
        },

        runWhenPlusReady(handler, taskLabel) {
            // #ifdef APP-PLUS
            const execute = (plusInstance) => {
                try {
                    handler && handler(plusInstance);
                } catch (error) {
                    console.warn(`[App] ${taskLabel || 'app-plus task'} failed: ${formatErrorForLog(error)}`);
                }
            };

            if (typeof plus !== 'undefined' && plus && plus.runtime) {
                execute(plus);
                return;
            }

            const start = Date.now();
            const timer = setInterval(() => {
                if (typeof plus !== 'undefined' && plus && plus.runtime) {
                    clearInterval(timer);
                    execute(plus);
                    return;
                }

                if (Date.now() - start >= 10000) {
                    clearInterval(timer);
                    console.warn(`[App] ${taskLabel || 'app-plus task'} skipped: plus not ready`);
                }
            }, 50);
            // #endif
        },

        getPlusRuntimeArguments(plusInstance) {
            try {
                return plusInstance && plusInstance.runtime ? (plusInstance.runtime.arguments || '') : '';
            } catch (error) {
                console.warn(`[App] read plus runtime arguments failed: ${formatErrorForLog(error)}`);
                return '';
            }
        },

        dispatchNativeUrlScheme(args, fromNewIntent = false) {
            // #ifdef APP-PLUS
            const postId = getPoemWidgetPostId(args);
            if (postId) {
                // onShow 可能带上上次的启动参数，newintent 允许再次点击同一首诗。
                if (fromNewIntent || this._lastPoemWidgetDetailArgs !== args) {
                    this._lastPoemWidgetDetailArgs = args;
                    queuePoemWidgetDetail(postId);
                }
                return;
            }
            this._lastPoemWidgetDetailArgs = '';
            if (typeof args !== 'string' || !args) return;
            if (args.includes('github-callback')) {
                runAfterPrivacyConsent(() => this.handleUrlScheme({ path: args }));
                return;
            }
            const token = getPoemWidgetNextToken(args);
            if (token) {
                runAfterPrivacyConsent(() => {
                    try {
                        requestPoemWidgetNext(token);
                    } catch (error) {
                        console.warn(`[App] poem widget action failed: ${formatErrorForLog(error)}`);
                    }
                });
            }
            // #endif
        },

        handleUrlScheme(options) {
            // #ifdef APP-PLUS
            if (!(options && options.path) || !options.path.includes('github-callback')) {
                return;
            }

            try {
                const params = {};
                const queryString = options.path.split('?')[1];
                if (queryString) {
                    queryString.split('&').forEach((pair) => {
                        const [key, value] = pair.split('=');
                        params[key] = decodeURIComponent(value || '');
                    });
                }

                const type = params.type;
                const data = params.data;

                if (type === 'register') {
                    try {
                        uni.setStorageSync('github_temp_data', JSON.parse(data));
                    } catch (error) {
                        console.warn(`[App] parse github register payload failed: ${formatErrorForLog(error)}`);
                    }

                    uni.showToast({ title: '欢迎！请完成注册', icon: 'none', duration: 2000 });
                    setTimeout(() => {
                        uni.reLaunch({
                            url: `/pages/register/register?fromGithub=true&githubData=${encodeURIComponent(data)}`
                        });
                    }, 500);
                    return;
                }

                if (type === 'login') {
                    const loginData = JSON.parse(data || '{}');
                    const userInfo = loginData.user;

                    commitLoginSession(userInfo, userInfo && (userInfo._openid || userInfo.openid));
                    this.syncGlobalDataFromAppState();
                    uni.setStorageSync('github_access_token', loginData.accessToken);
                    refreshAdminStatus().catch(() => {});

                    uni.showToast({ title: '登录成功！', icon: 'success', duration: 2000 });
                    setTimeout(() => {
                        uni.reLaunch({ url: '/pages/poem-square/poem-square' });
                    }, 500);
                    return;
                }

                if (type === 'error') {
                    const errorInfo = JSON.parse(data || '{}');
                    uni.showModal({
                        title: 'GitHub 登录失败',
                        content: errorInfo.message || 'GitHub 登录失败，请重试',
                        showCancel: false,
                        confirmText: '知道了',
                        success: () => {
                            uni.reLaunch({ url: '/pages/login/login' });
                        }
                    });
                }
            } catch (error) {
                console.error(`[App] handle github callback failed: ${formatErrorForLog(error)}`);
                uni.showToast({
                    title: '授权失败，请重试',
                    icon: 'none',
                    duration: 2000
                });
            }
            // #endif
        },

        getCurrentPagePath() {
            try {
                const pages = getCurrentPages();
                const currentPage = pages[pages.length - 1];
                if (currentPage) {
                    return currentPage.route || currentPage.$page?.fullPath || '';
                }
            } catch (error) {
                console.warn(`[App] get current page failed: ${formatErrorForLog(error)}`);
            }
            return '';
        },

        isAllowedPageForUnauthenticated() {
            return true;
        },

        async loginAndCheckUser() {
            const { userInfo: saved, loggedOut } = prepareStartupSession();
            let version = getAppState()._sessionVersion;
            // 在等待云端期间，用户可能通过登录页、原生回调或设置切换了账号。
            const current = () => {
                const state = getAppState();
                return state._sessionVersion === version && !state._loginProcessCompleted;
            };
            const finish = (user, openid) => {
                setUserSession(user, openid);
                this.finishLoginProcess();
                if (user) refreshAdminStatus().catch(() => {});
            };
            let fallback = saved;
            try {
                installRuntimeBindings(this);
                if (!this.$tcb) throw new Error('runtime tcb unavailable');
                await ensureTcbAuthenticated(this.$tcb);
                if (!current()) return;
                let openid = await ensureRuntimeOpenid();
                if (!current()) return;

                if (saved) {
                    // 只查本人资料，保持与首屏预加载使用同一账号。
                    openid = saved._openid;
                    const res = await this.$tcb.callFunction({
                        name: 'getUserProfile',
                        data: { userId: openid, onlyProfile: true }
                    });
                    if (!current()) return;
                    const result = res?.result;
                    const latest = result?.userInfo;
                    if (result?.success && latest && (latest._openid || latest.openid) === openid) {
                        // 轻量接口没有返回的注册进度等字段仍属于当前账号。
                        const sameRecord = !latest._id || !saved._id || latest._id === saved._id;
                        finish(sameRecord ? { ...saved, ...latest } : latest, openid);
                        return;
                    }
                    const missing = (result?.success && latest === null) ||
                        result?.code === 'USER_NOT_FOUND' || result?.message === '用户不存在';
                    if (!missing && !latest && !['USER_BLOCKED', 'AUTH_REQUIRED', 'NO_OPENID'].includes(result?.code)) {
                        throw new Error(result?.error || '暂时无法核验用户资料');
                    }
                    // 账号失效后立即撤销提前进入时使用的缓存，后续查询失败也不能恢复它。
                    fallback = null;
                    version = setUserSession(null, openid)._sessionVersion;
                    if (!missing) {
                        this.finishLoginProcess();
                        return;
                    }
                }

                if (!openid) {
                    const res = await this.$tcb.callFunction({ name: 'login', __skipOpenidGuard: true });
                    if (!current()) return;
                    openid = res?.result?.openid || res?.openid || res?.result?.uid;
                }
                if (!openid) throw new Error('云函数 login 未返回 openid');
                if (loggedOut) {
                    finish(null, openid);
                    return;
                }

                patchAppState({ openid });
                const db = this.$tcb.database();
                const users = await db.collection('users').where({ _openid: openid }).get();
                if (!current()) return;
                if (!Array.isArray(users?.data)) throw new Error('用户查询结果无效');
                const user = users.data[0] || null;
                if (user && (user._openid || user.openid) !== openid) throw new Error('用户身份不匹配');
                finish(user, openid);
            } catch (error) {
                if (!current()) return;
                console.warn(`[App] login bootstrap failed: ${formatErrorForLog(error)}`);
                if (fallback) {
                    // 网络、SDK 或云端临时错误不应让已保存的账号退出。
                    setUserSession(fallback, fallback._openid);
                    this.finishLoginProcess();
                    return;
                }
                this.finishLoginProcess({ _loginProcessFailed: true });
                if (this.$tcb) uni.showToast({ icon: 'none', title: '登录失败，请稍后重试' });
            }
        }
    }
};
</script>

<style>
@import './styles/overlay-motion.css';
@import './styles/responsive-layout.css';
page,
body,
#app,
uni-page,
uni-page-body {
    background: var(--app-page-bg, #ffffff);
    color: var(--app-primary-text, #111111);
}

view,
text {
    box-sizing: border-box;
}

/* #ifdef H5 || APP-PLUS || APP-HARMONY */
/* 实心图标视觉上偏重，只缩小图案，保留点击范围和计数位置。 */
.like-icon--grouped.like-icon--voted {
    --like-icon-scale: 0.88;
    transform: scale(var(--like-icon-scale));
}
/* #endif */

/* 搜索关键词高亮：仅加粗提示，去掉 <mark> 浏览器默认黄色背景 */
.search-highlight {
    background: transparent;
    color: inherit;
    font-weight: 700;
}

/* 全局字体预加载 - 仅用于诗歌内容 */
/* 小程序不支持 CSS @font-face 加载本地字体，只在 H5 和 APP 环境使用 */
/* #ifndef MP-WEIXIN */
@font-face {
  font-family: '汇文明朝';
  src: url('/static/fonts/Huiwen-mincho-compressed.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
/* #endif */

/* 全局样式：修改下拉刷新的loading转圈圈颜色为黑色 */
/* #ifdef MP-WEIXIN */
.wx-pull-refresh {
    color: #000000 !important;
}

.wx-pull-refresh .wx-pull-refresh-spinner {
    color: #000000 !important;
}

.wx-pull-refresh .wx-pull-refresh-spinner::before {
    color: #000000 !important;
}
/* #endif */

/* #ifdef H5 */
/* uni 大图预览默认层级为 999，需要覆盖自定义底部栏的 1000。 */
#u-a-p > div {
    z-index: 10000 !important;
}

.uni-pull-refresh {
    color: #000000 !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner {
    color: #000000 !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner::before {
    color: #000000 !important;
}
/* #endif */

/* #ifdef APP-PLUS */
.uni-pull-refresh {
    color: #000000 !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner {
    color: #000000 !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner::before {
    color: #000000 !important;
}
/* #endif */

.uni-pull-refresh,
.wx-pull-refresh,
.pull-refresh {
    color: #000000 !important;
}

/* ========== 阅读字号缩放 ========== */
/* 字号/行高由页面根注入的 CSS 变量控制（utils/fontSize.js 按档位预计算），
   行高随字号同步放大，避免放大后文字行间挤压。 */
.post-content {
    font-size: var(--app-read-post-size, 28rpx) !important;
    line-height: var(--app-read-post-line, 38rpx) !important;
}

/* 横排诗的可用行宽取自预览卡片，外层页面可以有不同的边距。 */
.poem-horizontal {
    --poem-line-width: 510rpx;
    --poem-text-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
}

.post-item-wrapper.poem-horizontal .post-content,
.post-detail-wrapper.poem-horizontal .post-content {
    font-family: var(--poem-text-family);
    font-weight: 400;
    tab-size: 4;
    word-break: normal;
    overflow-wrap: break-word;
}

/* 预览卡片整体限宽，详情页由 PoemRichText 按段落限宽和对齐。 */
.post-item-wrapper.poem-horizontal .post-content {
    max-width: var(--poem-line-width);
    margin-left: auto;
    margin-right: auto;
}

/* 和可滚动的编辑器一样，首尾段落的外边距留在正文内。 */
.poem-horizontal .post-content.expanded .poem-rich-text,
.post-detail-wrapper.poem-horizontal .post-content .poem-rich-text {
    display: flow-root;
}

.highlight-line {
    font-size: var(--app-read-post-size, 28rpx) !important;
    line-height: var(--app-read-post-line, 38rpx) !important;
}

.stack-poem-copy {
    font-size: var(--app-read-copy-size, 26rpx) !important;
    line-height: var(--app-read-copy-line, 44rpx) !important;
}

.discussion-sentence-line {
    font-size: var(--app-read-sentence-size, 28rpx) !important;
    line-height: var(--app-read-sentence-line, 40rpx) !important;
}

.timeline-post-content {
    font-size: var(--app-read-timeline-size, 28rpx) !important;
    line-height: var(--app-read-timeline-line, 38rpx) !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner,
.wx-pull-refresh .wx-pull-refresh-spinner,
.pull-refresh .pull-refresh-spinner {
    color: #000000 !important;
    border-color: #000000 !important;
}

.uni-pull-refresh .uni-pull-refresh-spinner::before,
.wx-pull-refresh .wx-pull-refresh-spinner::before,
.pull-refresh .pull-refresh-spinner::before {
    color: #000000 !important;
    border-color: #000000 !important;
}

.uni-pull-refresh-indicator,
.wx-pull-refresh-indicator {
    color: #000000 !important;
}

.uni-pull-refresh-indicator .uni-pull-refresh-spinner,
.wx-pull-refresh-indicator .wx-pull-refresh-spinner {
    color: #000000 !important;
    border-color: #000000 !important;
}

[data-app-theme="dark"] .uni-pull-refresh,
[data-app-theme="dark"] .wx-pull-refresh,
[data-app-theme="dark"] .pull-refresh,
[data-app-theme="dark"] .uni-pull-refresh-indicator,
[data-app-theme="dark"] .wx-pull-refresh-indicator {
    color: #f4f1ea !important;
    background: var(--app-page-bg, #0f1115) !important;
}

[data-app-theme="dark"] .uni-pull-refresh .uni-pull-refresh-spinner,
[data-app-theme="dark"] .wx-pull-refresh .wx-pull-refresh-spinner,
[data-app-theme="dark"] .pull-refresh .pull-refresh-spinner,
[data-app-theme="dark"] .uni-pull-refresh-indicator .uni-pull-refresh-spinner,
[data-app-theme="dark"] .wx-pull-refresh-indicator .wx-pull-refresh-spinner {
    color: #f4f1ea !important;
    border-color: #f4f1ea !important;
}

/* #ifdef H5 */
[data-app-theme="dark"] .uni-page-head {
    background: var(--app-page-bg, #0f1115) !important;
    border-bottom-color: var(--app-border-color, rgba(255,255,255,0.12)) !important;
    color: var(--app-primary-text, #f4f1ea) !important;
}

[data-app-theme="dark"] .uni-page-head__title,
[data-app-theme="dark"] .uni-page-head .uni-page-head__title {
    color: var(--app-primary-text, #f4f1ea) !important;
}

[data-app-theme="dark"] .uni-page-head-btn,
[data-app-theme="dark"] .uni-page-head-btn i,
[data-app-theme="dark"] .uni-page-head .uni-btn-icon {
    color: var(--app-primary-text, #f4f1ea) !important;
}

[data-app-theme="dark"] .uni-page-head svg,
[data-app-theme="dark"] .uni-page-head path {
    fill: var(--app-primary-text, #f4f1ea) !important;
    stroke: var(--app-primary-text, #f4f1ea) !important;
}

html[data-app-theme="dark"],
body[data-app-theme="dark"],
[data-app-theme="dark"] {
    scrollbar-color: rgba(255, 255, 255, 0.24) var(--app-page-bg, #0f1115);
}

html[data-app-theme="dark"]::-webkit-scrollbar,
body[data-app-theme="dark"]::-webkit-scrollbar,
[data-app-theme="dark"] ::-webkit-scrollbar {
    width: 10px;
    height: 10px;
}

html[data-app-theme="dark"]::-webkit-scrollbar-track,
body[data-app-theme="dark"]::-webkit-scrollbar-track,
[data-app-theme="dark"] ::-webkit-scrollbar-track {
    background: var(--app-page-bg, #0f1115);
}

html[data-app-theme="dark"]::-webkit-scrollbar-thumb,
body[data-app-theme="dark"]::-webkit-scrollbar-thumb,
[data-app-theme="dark"] ::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.24);
    border-radius: 999px;
}

html[data-app-theme="dark"]::-webkit-scrollbar-corner,
body[data-app-theme="dark"]::-webkit-scrollbar-corner,
[data-app-theme="dark"] ::-webkit-scrollbar-corner {
    background: var(--app-page-bg, #0f1115);
}

[data-app-theme="dark"] .uni-modal {
    background: var(--app-elevated-bg, rgba(24, 28, 36, 0.96)) !important;
    color: var(--app-primary-text, #f4f1ea) !important;
    border: 1rpx solid var(--app-border-color, rgba(255,255,255,0.12)) !important;
}

[data-app-theme="dark"] .uni-modal__title {
    color: var(--app-primary-text, #f4f1ea) !important;
}

[data-app-theme="dark"] .uni-modal__bd {
    color: var(--app-secondary-text, #c9ced8) !important;
}

[data-app-theme="dark"] .uni-modal__ft {
    border-top-color: var(--app-border-color, rgba(255,255,255,0.12)) !important;
}

[data-app-theme="dark"] .uni-modal__btn {
    color: var(--app-primary-text, #f4f1ea) !important;
}

[data-app-theme="dark"] .uni-modal__btn::after {
    border-color: var(--app-border-color, rgba(255,255,255,0.12)) !important;
}

[data-app-theme="dark"] .uni-modal__btn_primary {
    color: var(--app-accent-color, #c9ad73) !important;
}
/* #endif */
</style>
