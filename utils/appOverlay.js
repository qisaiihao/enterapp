// 业务弹层适配器。原生权限授权不经过此模块。
const pages = new Map();
let installed = false;
let nativeModal;
let nativeSheet;
let activeOwner = null;
let toast = null;
let toastTimer;

export function isDangerousOverlayAction(text = '') {
  return /删除|清空|移除|解绑|拉黑|注销/.test(text);
}

function currentOwner() {
  if (activeOwner) return activeOwner;
  const stack = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  const page = stack[stack.length - 1];
  return page && (page.$vm || page);
}

function pageState(owner) {
  if (!pages.has(owner)) pages.set(owner, { requests: [], render: null, dismissers: [] });
  return pages.get(owner);
}

function render(state) {
  if (state.render) state.render(state.requests[0] || null);
}

function callback(fn, value) {
  if (typeof fn !== 'function') return;
  try {
    Promise.resolve(fn(value)).catch(error => console.error('[app-overlay] callback failed', error));
  } catch (error) {
    console.error('[app-overlay] callback failed', error);
  }
}

// 轻提示不进入确认框队列。相邻两次调用直接替换，旧操作的 hideLoading 不关闭结果提示。
function displayToast(value) {
  clearTimeout(toastTimer);
  toast = value;
  pages.get(currentOwner())?.renderToast?.(value);
}

function showFeedback(method, options = {}) {
  const loading = method === 'showLoading';
  const title = String(options.title ?? '');
  displayToast({
    loading,
    title: loading ? title.replace(/(?:\.{3}|…+)$/, '') || '加载中' : title,
    icon: loading ? 'loading' : options.icon || 'success',
    mask: !!options.mask
  });
  if (!loading) {
    toastTimer = setTimeout(() => {
      displayToast({ ...toast, mask: false, leaving: true });
      // 与 styles/overlay-motion.css 的退出时长一致。
      toastTimer = setTimeout(() => displayToast(null), 120);
    }, options.duration ?? 1500);
  }
  return feedbackResult(method, options);
}

function hideFeedback(method, options = {}) {
  if (toast && toast.loading === (method === 'hideLoading')) displayToast(null);
  return feedbackResult(method, options);
}

function feedbackResult(method, options) {
  const result = { errMsg: method + ':ok' };
  if (![options.success, options.fail, options.complete].some(fn => typeof fn === 'function')) {
    return Promise.resolve(result);
  }
  Promise.resolve().then(() => {
    callback(options.success, result);
    callback(options.complete, result);
  });
}

function activatePage(owner) {
  if (activeOwner === owner) return;
  if (activeOwner) {
    // 操作完成后立即返回时，普通提示在新页面显示剩余时间，加载和拦截点击的遮罩留在原页。
    if (toast?.loading || toast?.mask || toast?.leaving) displayToast(null);
    else pages.get(activeOwner)?.renderToast?.(null);
  }
  activeOwner = owner;
  if (owner) pages.get(owner)?.renderToast?.(toast);
}

function finish(owner, request, result, failed = false) {
  const state = pages.get(owner);
  if (!state || !state.requests.includes(request)) return;
  state.requests.splice(state.requests.indexOf(request), 1);
  render(state);
  callback(failed ? request.options.fail : request.options.success, result);
  callback(request.options.complete, result);
  if (failed) request.reject?.(result);
  else request.resolve?.(result);
}

function requestOverlay(kind, options = {}) {
  const owner = currentOwner();
  const stack = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  const route = owner?.route || stack[stack.length - 1]?.route || '';
  // web-view 的原生层级高于自绘弹层；网页页与启动、第三方页面使用平台弹窗。
  if (!owner || route.startsWith('uni_modules/') || route === 'pages-tools/web-link/web-link') {
    return (kind === 'dialog' ? nativeModal : nativeSheet)(options);
  }
  const state = pageState(owner);
  const request = { kind, options: { ...options } };
  const hasCallbacks = ['success', 'fail', 'complete'].some(key => typeof options[key] === 'function');
  const promise = hasCallbacks ? undefined : new Promise((resolve, reject) => {
    request.resolve = resolve;
    request.reject = reject;
  });
  state.requests.push(request);
  render(state);
  return promise;
}

// 显式绕过自绘弹层；保留平台 API 的回调与 Promise 行为。
export function showNativeModal(options = {}) {
  if (nativeModal) return nativeModal(options);
  return uni.showModal(options);
}

export function installAppOverlays() {
  if (installed) return;
  installed = true;
  nativeModal = uni.showModal.bind(uni);
  nativeSheet = uni.showActionSheet.bind(uni);
  uni.showModal = options => requestOverlay('dialog', options);
  uni.showActionSheet = options => requestOverlay('sheet', options);
  uni.showToast = options => showFeedback('showToast', options);
  uni.hideToast = options => hideFeedback('hideToast', options);
  uni.showLoading = options => showFeedback('showLoading', options);
  uni.hideLoading = options => hideFeedback('hideLoading', options);

  // 复制成功后由业务回调展示文案，避免平台再弹一次“内容已复制”。
  uni.addInterceptor?.('setClipboardData', {
    invoke(options) { options.showToast = false; },
    // #ifdef MP-WEIXIN
    success(result) {
      wx.hideToast({ noConflict: true });
      return result;
    }
    // #endif
  });
}

export function registerOverlayHost(owner, update, updateToast) {
  const state = pageState(owner);
  state.render = update;
  state.renderToast = updateToast;
  render(state);
  if (owner === currentOwner()) updateToast?.(toast);
  return () => {
    if (state.render === update) {
      state.render = null;
      state.renderToast = null;
    }
  };
}

export function resolveOverlayOwner(component) {
  const stack = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  let parent = component;
  while (parent) {
    // 新页面 mounted 时，部分平台的 getCurrentPages 仍停留在上一页。
    if (parent.$mpType === 'page' || parent.$options?.mpType === 'page') return parent;
    const page = stack.find(item => item.$vm === parent || item === parent);
    if (page) return page.$vm || page;
    parent = parent.$parent;
  }
  return currentOwner();
}

export function answerOverlay(owner, request, action, content = '') {
  if (!request) return;
  if (request.kind === 'sheet') {
    const cancelled = action === 'cancel';
    finish(owner, request, cancelled
      ? { errMsg: 'showActionSheet:fail cancel' }
      : { errMsg: 'showActionSheet:ok', tapIndex: action }, cancelled);
  } else {
    finish(owner, request, {
      errMsg: 'showModal:ok', confirm: action === 'confirm', cancel: action !== 'confirm', content
    });
  }
}

export function registerOverlayDismiss(owner, dismiss) {
  const state = pageState(owner);
  state.dismissers.push(dismiss);
  return () => {
    const index = state.dismissers.indexOf(dismiss);
    if (index >= 0) state.dismissers.splice(index, 1);
  };
}

export function dismissCurrentOverlay() {
  const state = pages.get(currentOwner());
  const dismiss = state && state.dismissers[state.dismissers.length - 1];
  if (!dismiss) return false;
  dismiss();
  return true;
}

export function closePageOverlays(owner, unload = false) {
  const state = pages.get(owner);
  if (!state) return;
  for (const request of state.requests.slice()) {
    finish(owner, request, {
      errMsg: `${request.kind === 'dialog' ? 'showModal' : 'showActionSheet'}:fail page closed`
    }, true);
  }
  if (unload) pages.delete(owner);
}

export const appOverlayPageMixin = {
  onLoad() { activatePage(this); },
  onShow() { activatePage(this); },
  onHide() {
    if (activeOwner === this) activatePage(null);
    closePageOverlays(this);
  },
  onUnload() {
    if (activeOwner === this) activatePage(null);
    closePageOverlays(this, true);
  },
  onBackPress(event = {}) {
    // 弹窗回调可能在组件卸载前主动返回；只拦截用户返回键。
    if (event.from === 'navigateBack') return;
    if (dismissCurrentOverlay()) {
      event.appOverlayHandled = true;
      return true;
    }
  }
};
