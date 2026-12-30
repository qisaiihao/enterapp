import { shallowRef } from 'vue';
import { getActiveAccountId, getAppState } from './app-state.js';

export function defaultSignatureLayout() {
  return {
    excerpt: { size: 100, visible: true, position: null },
    full: { size: 100, visible: true, position: null }
  };
}

// 已加载的列表可能仍包含旧布局。资料保存成功后，立即刷新当前账号的卡片。
const savedLayout = shallowRef(null);

export function setProfileSignatureLayout(openid, layout) {
  if (!openid || openid !== getActiveAccountId()) return;
  savedLayout.value = { openid, session: getAppState()._sessionVersion, layout };
}

export function resolveSignatureLayout(post) {
  if (!post || post.isAnonymous || post.isOriginal === false) return null;
  const author = post._openid || post.authorId;
  if (author && author === getActiveAccountId()) {
    const saved = savedLayout.value;
    const state = getAppState();
    if (saved?.openid === author && saved.session === state._sessionVersion) return saved.layout;
    return post.signatureLayout || state.userInfo?.signatureLayout;
  }
  return post.signatureLayout;
}
