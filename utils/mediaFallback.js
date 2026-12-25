import { shallowReactive } from 'vue';
import { callCloudAndUnwrap } from '@/api-cache/_shared/cloud-wrapper.js';
import { withTimeout } from '@/utils/asyncTimeout.js';
import { isPublicImageKey } from '@/functions/imageFallback/paths.mjs';

const BUCKET = '636c-cloud1-5gb0pbyl400845f5-1378788263';
const CDN = 'https://' + BUCKET + '.tcb.qcloud.la/';
const CLOUD = 'cloud://cloud1-5gb0pbyl400845f5.' + BUCKET + '/';
const AVATAR = '/static/images/avatar.png';
const PHOTO = '/static/images/post-placeholder.svg';
const CDN_WAIT = 1200;
const IMAGE_TIMEOUT = 8000;
const PROBE_INTERVAL = 5 * 60000;
const SIGNED_TTL = 12 * 60000;
const states = new Map();
const pending = new Map();
const queue = [];
let batchTimer;
let lastCdnFailure = 0;
let lastCdnSuccess = 0;
let preferCos = false;
let offline = false;
let listening = false;
let network = 0;
let probeTimer;
let nextCleanup = 0;
const recovered = new Map();

function primary(src) {
    if (typeof src !== 'string') return '';
    return src.startsWith(CLOUD) ? CDN + src.slice(CLOUD.length) : src;
}

function storageKey(url) {
    if (!url.startsWith(CDN)) return '';
    const raw = url.slice(CDN.length).split(/[?#]/)[0];
    if (/%2f/i.test(raw)) return '';
    try {
        const key = decodeURIComponent(raw);
        return isPublicImageKey(key) ? key : '';
    } catch (_) {
        return '';
    }
}

// 列表里同一个人的头像共用一次重试。签名地址仅留在内存，不写入帖子、个人资料或草稿。
async function flush() {
    batchTimer = null;
    const keys = queue.splice(0, 30);
    if (queue.length) batchTimer = setTimeout(flush, 100);
    let urls;
    try {
        const request = callCloudAndUnwrap('imageFallback', { keys }, {
            pageTag: 'media', injectOpenId: false, silent: true, timeoutMs: 6000
        });
        urls = (await withTimeout(request, 6500)).urls;
    } catch (_) {
        // 签名服务不可用时仍会重试原地址。
    }
    for (const key of keys) {
        pending.get(key).resolve(urls?.[key] || '');
        pending.delete(key);
    }
}

function backup(key) {
    if (pending.has(key)) return pending.get(key).promise;
    const task = {};
    task.promise = new Promise(resolve => { task.resolve = resolve; });
    pending.set(key, task);
    queue.push(key);
    if (!batchTimer) batchTimer = setTimeout(flush, 160);
    return task.promise;
}

// 确认两张不同图片都由 COS 补齐后，才改变当前网络的新图路由。
function confirmBackup(state) {
    if (preferCos || offline || state.network !== network || state.started <= lastCdnSuccess) return;
    const now = Date.now();
    for (const [key, time] of recovered) {
        if (now - time > 15000) recovered.delete(key);
    }
    recovered.set(state.key, now);
    if (recovered.size >= 2) {
        preferCos = true;
        scheduleProbe();
    }
}

function scheduleProbe() {
    clearTimeout(probeTimer);
    if (preferCos && !offline) probeTimer = setTimeout(probeCdn, PROBE_INTERVAL);
}

async function probeCdn() {
    const generation = network;
    const src = CDN + 'sticker/winggrab_raven.png?probe=' + Date.now();
    try {
        const load = new Promise((success, fail) => uni.getImageInfo({ src, success, fail }));
        await withTimeout(load, 3500);
        if (generation !== network) return;
        preferCos = false;
        recovered.clear();
        lastCdnFailure = 0;
        lastCdnSuccess = Date.now();
    } catch (_) {
        if (generation === network) scheduleProbe();
    }
}

function listenForNetwork() {
    if (listening || typeof uni === 'undefined' || !uni.onNetworkStatusChange) return;
    listening = true;
    uni.onNetworkStatusChange(({ isConnected, networkType }) => {
        network++;
        offline = isConnected === false || networkType === 'none';
        clearTimeout(probeTimer);
        recovered.clear();
        lastCdnSuccess = lastCdnFailure = 0;
        if (offline) return;
        if (preferCos) probeCdn();
        for (const state of states.values()) {
            if (!state.key || !state.started || state.loaded || state.until <= Date.now()) continue;
            clearTimeout(state.timer);
            state.stage = preferCos ? 'deferred' : 'cdn';
            state.view.src = preferCos ? '' : state.url;
            start(state);
        }
    });
}

function active(url) {
    const state = states.get(url);
    return state && state.until > Date.now() ? state : null;
}

function createState(url, key) {
    const now = Date.now();
    if (states.size >= 300 && now >= nextCleanup) {
        nextCleanup = now + 60000;
        for (const [id, state] of states) if (state.until <= now) states.delete(id);
    }
    const direct = key && preferCos && !offline;
    const state = {
        url, key, stage: direct ? 'deferred' : 'cdn', started: 0, loaded: false,
        view: shallowReactive({ src: direct ? '' : url }), until: now + SIGNED_TTL
    };
    states.set(url, state);
    return state;
}

function start(state) {
    if (state.loaded || offline) return;
    state.network = network;
    state.started = Date.now();
    if (state.stage === 'deferred') {
        if (preferCos) {
            useBackup(state);
            return;
        }
        state.stage = 'cdn';
        state.view.src = state.url;
    }
    // 同一批有 CDN 图片正常返回时，不把单张大图加载慢当成整条线路故障。
    state.timer = setTimeout(() => {
        if (offline || state.loaded || state.stage !== 'cdn') return;
        if (state.started > lastCdnSuccess) useBackup(state, true);
        else state.timer = setTimeout(() => useBackup(state, true), IMAGE_TIMEOUT - CDN_WAIT);
    }, CDN_WAIT);
}

function waitForImage(state) {
    state.timer = setTimeout(() => {
        if (states.get(state.url) === state && !state.loaded) retryMedia(state.url);
    }, IMAGE_TIMEOUT);
}

// 慢请求在取签名期间仍可完成。只有真正下载成功才影响后续路由。
async function useBackup(state, slow = false) {
    if (offline || state.loaded || states.get(state.url) !== state) return;
    const generation = state.network;
    state.stage = slow ? 'slow' : 'waiting';
    if (!slow) state.view.src = '';
    lastCdnFailure = Date.now();
    const alternate = await backup(state.key);
    if (generation !== network || state.loaded || states.get(state.url) !== state) return;
    if (!alternate) return retryPrimary(state);
    state.stage = 'backup';
    state.view.src = alternate;
    state.until = Date.now() + SIGNED_TTL;
    waitForImage(state);
}

async function retryPrimary(state) {
    state.stage = 'waiting';
    state.view.src = '';
    const generation = state.network;
    await new Promise(resolve => setTimeout(resolve, 600));
    if ((state.key && generation !== network) || state.loaded) return;
    state.stage = 'retry';
    state.view.src = state.url;
    state.until = Date.now() + 60000;
    waitForImage(state);
}

export function shouldSkipMediaPreload() {
    return offline || preferCos || (lastCdnFailure > lastCdnSuccess && Date.now() - lastCdnFailure < 60000);
}

export function mediaSource(src, kind, lazyOwner) {
    const url = primary(src);
    const state = url ? active(url) || createState(url, storageKey(url)) : null;
    if (state?.key) {
        listenForNetwork();
        if (!state.started && !state.loaded && !offline) {
            if (lazyOwner) watchLazy(lazyOwner, url);
            else start(state);
        }
    }
    if (kind === 'optional') return state?.view.src || '';
    return (state && state.view.src) || (kind === 'avatar' ? AVATAR : PHOTO);
}

export function mediaLoaded(src) {
    const state = active(primary(src));
    if (!state) return true;
    if (!state.view.src) return false;
    if (state.loaded) return true;
    clearTimeout(state.timer);
    state.loaded = true;
    if (state.stage === 'slow') state.stage = 'cdn';
    if (state.key && state.network === network) {
        if (state.stage === 'backup') confirmBackup(state);
        else {
            lastCdnSuccess = Date.now();
            recovered.clear();
        }
    }
    return true;
}

export async function retryMedia(src) {
    const url = primary(src);
    if (!url) return;
    const state = active(url) || createState(url, storageKey(url));
    if (['slow', 'waiting', 'failed', 'deferred'].includes(state.stage)) return;
    clearTimeout(state.timer);
    state.loaded = false;
    state.network = network;
    if (!state.started) state.started = Date.now();
    if (offline || state.stage === 'retry' || !/^https?:\/\//i.test(url)) {
        state.stage = 'failed';
        state.view.src = '';
        state.until = Date.now() + 30000;
        return;
    }
    if (state.stage === 'cdn' && state.key) return useBackup(state);
    return retryPrimary(state);
}

// 原生 lazy-load 会把屏幕外的下载推迟到滚动后。只给实际进入视口的图片计时。
function watchLazy(vm, url) {
    if (typeof uni.createIntersectionObserver !== 'function') {
        start(states.get(url));
        return;
    }
    const watch = vm._lazyImages || (vm._lazyImages = { urls: new Set() });
    if (watch.urls.has(url)) return;
    watch.urls.add(url);
    if (watch.scheduled) return;
    watch.scheduled = true;
    vm.$nextTick(() => {
        watch.scheduled = false;
        if (watch !== vm._lazyImages) return;
        watch.observer?.disconnect();
        const observer = uni.createIntersectionObserver(vm, { observeAll: true, thresholds: [0] });
        watch.observer = observer;
        observer.relativeToViewport().observe('.media-lazy', entry => {
            if (watch.observer !== observer || entry.intersectionRatio <= 0) return;
            const src = primary(entry.dataset?.media);
            const state = states.get(src);
            watch.urls.delete(src);
            if (state && !state.started) start(state);
            if (!watch.urls.size) observer.disconnect();
        });
    });
}

// 预览经常使用与缩略图不同的原图路径。分发域名正常时维持同步打开。
export function previewSources(urls) {
    const needsBackup = urls.some(src => {
        const url = primary(src);
        return storageKey(url) && (preferCos || active(url)?.stage === 'backup' || Date.now() - lastCdnFailure < 60000);
    });
    if (!needsBackup) return urls;
    return Promise.all(urls.map(async src => {
        const url = primary(src);
        const key = storageKey(url);
        if (!key) return src;
        const state = active(url);
        if (state?.stage === 'backup') return state.view.src;
        return (await backup(key)) || src;
    }));
}
