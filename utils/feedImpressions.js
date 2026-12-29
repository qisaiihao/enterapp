import { shallowRef } from 'vue';
import { getActiveAccountId } from '@/utils/app-state.js';
import { hasAcceptedPrivacyConsent } from '@/utils/privacyConsent.js';
import { cloudCall } from '@/utils/cloudCall.js';

const BATCH_SIZE = 50;
const FLUSH_MS = 120000;
const REPEAT_MS = 30 * 60000;
const foreground = shallowRef(true);
const recent = new Map();
let listening = false;
let viewer = '';
let pending = [];
let timer;

export function impressionViewer() {
    if (!listening) {
        if (!hasAcceptedPrivacyConsent()) return '';
        listening = true;
        const hide = () => {
            foreground.value = false;
            flushImpressions();
        };
        const show = () => { foreground.value = true; };
        // #ifdef H5
        if (typeof document !== 'undefined') {
            foreground.value = !document.hidden;
            document.addEventListener('visibilitychange', () => document.hidden ? hide() : show());
        }
        // #endif
        // #ifndef H5
        uni.onAppHide(hide);
        uni.onAppShow(show);
        // #endif
    }
    return foreground.value && getActiveAccountId();
}

export function recordImpression(openid, source, postId, position) {
    if (!openid || !postId || openid !== impressionViewer()) return;
    if (viewer !== openid) {
        clearTimeout(timer);
        recent.clear();
        pending = [];
        viewer = openid;
    }
    const ts = Date.now();
    const key = source + ':' + postId;
    if (recent.has(key) && ts - recent.get(key) < REPEAT_MS) return;
    recent.set(key, ts);
    pending.push({ postId, source, position, ts });
    if (pending.length === 1) timer = setTimeout(flushImpressions, FLUSH_MS);
    if (pending.length >= BATCH_SIZE) flushImpressions();
}

async function flushImpressions() {
    clearTimeout(timer);
    if (!pending.length) return;
    const impressions = pending;
    pending = [];
    if (!viewer || viewer !== getActiveAccountId()) return;
    const now = Date.now();
    for (const [key, ts] of recent) if (now - ts >= REPEAT_MS) recent.delete(key);
    const batchId = now.toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    try {
        await cloudCall('recordEventBatch', { openid: viewer, batchId, impressions }, {
            pageTag: 'feedImpressions', silent: true, injectOpenId: false, retry: 1
        });
    } catch (_) {
        // 统计失败不阻塞阅读，也不持续重试。
    }
}
