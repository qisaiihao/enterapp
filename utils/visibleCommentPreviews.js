import { prefetchVisibleComments } from '@/api-cache/detail-preview.js';
import { impressionViewer, recordImpression } from '@/utils/feedImpressions.js';

const MIN_VISIBLE_RATIO = 0.15;
const DWELL_MS = 550;
const IMPRESSION_MS = 1000;

// 每个前台列表只用一个观察器。不要在滚动回调里跨视图层测量整页卡片。
export function watchVisibleCommentPreviews(vm, getPosts, getLayout, getSource) {
    if (typeof uni.createIntersectionObserver !== 'function') return;

    // observeAll 只绑定当时已渲染的节点，翻页、重排和重新挂载后要重建。
    vm.$watch(() => {
        const posts = getPosts();
        if (!posts?.length) return '';
        const source = getSource();
        const viewer = source && impressionViewer();
        const ids = posts.map(post => post?.commentCount > 0 ? '+' + post._id : viewer ? post?._id : '');
        return ids.some(Boolean) ? [getLayout(), source, viewer, ...ids].join(',') : '';
    }, (key, previous, onCleanup) => {
        if (!key) return;
        const source = getSource();
        const viewer = source && impressionViewer();
        const dwell = new Map();
        let observer;
        let timer;
        let disposed = false;
        const visible = new Set();
        onCleanup(() => {
            disposed = true;
            clearTimeout(timer);
            dwell.forEach(id => clearTimeout(id));
            observer?.disconnect();
        });

        function schedule({ dataset, intersectionRatio }) {
            const index = Number(dataset?.index);
            if (disposed || !Number.isInteger(index)) return;
            const post = getPosts()?.[index];
            if (!post?._id) return;
            const inView = intersectionRatio >= MIN_VISIBLE_RATIO;
            if (visible.has(index) === inView) return;
            if (inView) {
                visible.add(index);
                if (viewer) dwell.set(index, setTimeout(() => {
                    dwell.delete(index);
                    if (!disposed && getPosts()?.[index]?._id === post._id && source === getSource()) {
                        recordImpression(viewer, source, post._id, index + 1);
                    }
                }, IMPRESSION_MS));
            } else {
                visible.delete(index);
                clearTimeout(dwell.get(index));
                dwell.delete(index);
            }

            if (!(post.commentCount > 0)) return;
            clearTimeout(timer);
            if (visible.size) {
                timer = setTimeout(() => {
                    const posts = getPosts();
                    if (disposed || !posts) return;
                    const batch = Array.from(visible, i => posts[i]).filter(post => post?.commentCount > 0);
                    if (batch.length) Promise.resolve(prefetchVisibleComments(batch)).catch(() => {});
                }, DWELL_MS);
            }
        }

        vm.$nextTick(() => {
            if (disposed) return;
            try {
                observer = uni.createIntersectionObserver(vm, { observeAll: true, thresholds: [MIN_VISIBLE_RATIO] });
                observer.relativeToViewport({ top: -60, bottom: -60 }).observe('.comment-preview-card', schedule);
            } catch (_) {
                // 不支持观察器的平台保留正常点击加载。
                observer?.disconnect();
            }
        });
    }, { immediate: true });
}
