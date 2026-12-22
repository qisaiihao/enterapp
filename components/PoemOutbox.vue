<template>
    <view v-if="visibleRows.length" class="poem-outbox">
        <view v-for="row in visibleRows" :key="row.id" class="outbox-entry">
            <view class="outbox-author">
                <image class="outbox-avatar" :src="mediaSrc(row.avatar, 'avatar')" @load="mediaReady(row.avatar)" @error="mediaError(row.avatar)" mode="aspectFill" />
                <text class="outbox-name">{{ row.authorName }}</text>
                <text v-if="!row.postId" class="outbox-private">仅自己可见</text>
            </view>
            <view class="outbox-main" @tap="open(row)">
                <view class="outbox-text">
                    <text class="outbox-title">{{ row.title }}</text>
                    <view v-if="row.excerpt && row.excerpt !== row.title" class="outbox-excerpt" :style="fontVars(row)">
                        <PoemRichText :text="row.excerpt" :styles="row.poemTextStyles" :base-font-size="row.poemFontSize"
                            :vertical="row.poemVertical" :max-vertical-columns="3" />
                    </view>
                </view>
                <image v-if="row.thumbnail" class="outbox-thumbnail" :src="mediaSrc(row.thumbnail)" @load="mediaReady(row.thumbnail)" @error="mediaError(row.thumbnail)" mode="aspectFill" />
            </view>
            <view class="outbox-status">
                <text v-if="row.state === 'uploading'">发布中</text>
                <text :class="['outbox-state', { 'outbox-error': row.state === 'failed', 'outbox-step': row.state === 'uploading' }]">{{ row.state === 'failed' ? row.message : labels[row.state] }}</text>
                <text v-if="row.state === 'publishing'" class="outbox-step">正在提交审核</text>
                <text v-if="row.progress != null" class="outbox-percent">{{ row.progress }}%</text>
            </view>
            <view v-if="row.progress != null" class="outbox-track" role="progressbar" aria-label="发布进度"
                aria-valuemin="0" aria-valuemax="100" :aria-valuenow="row.progress">
                <view class="outbox-fill" :style="{ width: row.progress + '%' }"></view>
            </view>
            <view v-if="row.state === 'failed' || row.postId || row.state === 'review'" class="outbox-actions">
                <text v-if="row.state === 'failed'" class="outbox-action retry" @tap="retry(row.id)">重试</text>
                <text v-if="row.state === 'failed'" class="outbox-action copy" @tap="copy(row.id)">复制全文</text>
                <text v-if="row.postId" class="outbox-action" @tap="open(row)">查看</text>
                <text class="outbox-action dismiss" @tap="dismiss(row)">{{ row.state === 'failed' ? '移除' : '关闭' }}</text>
            </view>
        </view>
    </view>
</template>

<script>
import { poemOutboxRows, retryPoem, dismissPoem, savedPoemText } from '@/utils/poemOutbox.js';
import { getAppState, getOpenid } from '@/utils/app-state.js';
import { resolveFile } from '@/utils/collage/storage.js';
import { resolvePostAuthorAvatar } from '@/utils/defaultAvatar.js';
import { getPoemFontVars } from '@/utils/poemTypography.js';
import PoemRichText from '@/components/poem/PoemRichText.vue';

export default {
    components: { PoemRichText },
    emits: ['visibility-change'],
    props: { active: Boolean, postIds: { type: Array, default: () => [] } },
    data() {
        return {
            rows: [],
            labels: { ready: '发布中', uploading: '正在上传图片', publishing: '发布中', review: '已提交审核，通过后自动发布', published: '已发布' }
        };
    },
    computed: {
        visibleRows() {
            return this.rows.filter(row => !row.postId || !this.postIds.includes(row.postId));
        }
    },
    watch: {
        active() { this.refresh(); },
        'visibleRows.length'(count) { this.$emit('visibility-change', count > 0); }
    },
    mounted() {
        uni.$on('poem-outbox-changed', this.refresh);
        uni.$on('poem-outbox-progress', this.updateProgress);
        this.refresh();
        this.$emit('visibility-change', this.visibleRows.length > 0);
    },
    beforeUnmount() {
        uni.$off('poem-outbox-changed', this.refresh);
        uni.$off('poem-outbox-progress', this.updateProgress);
        this.rows = [];
    },
    methods: {
        fontVars(row) {
            return getPoemFontVars(row, this.readFontVars);
        },
        refresh() {
            const rows = this.active ? poemOutboxRows() : [];
            if (!rows.length) {
                this.rows = [];
                return;
            }
            const userId = getOpenid();
            const profile = getAppState().userInfo || {};
            const user = !profile._openid || profile._openid === userId ? profile : {};
            const previous = new Map(this.rows.map(row => [row.id, row.thumbnail]));
            this.rows = rows.map(row => ({
                ...row,
                authorName: row.isAnonymous ? '匿名用户' : user.nickName || '我',
                avatar: resolvePostAuthorAvatar(row.isAnonymous ? row : { ...user, _openid: userId }),
                thumbnail: row.imageRef && previous.get(row.id)
            }));
            for (const row of this.rows) {
                if (!row.imageRef || row.thumbnail) continue;
                resolveFile(row.imageRef).then(url => {
                    if (getOpenid() === userId && this.rows.includes(row)) row.thumbnail = url;
                }).catch(() => {}); // 图片丢失时仍显示诗文，支持复制和移除。
            }
        },
        updateProgress({ id, progress }) {
            const row = this.rows.find(entry => entry.id === id);
            if (row?.state === 'uploading') row.progress = progress;
        },
        retry(id) {
            retryPoem(id);
        },
        copy(id) {
            const data = savedPoemText(id);
            if (data) uni.setClipboardData({ data });
        },
        open(row) {
            if (row.postId) uni.navigateTo({ url: '/pages/post-detail/post-detail?id=' + encodeURIComponent(row.postId) });
        },
        dismiss(row) {
            if (row.state !== 'failed') return dismissPoem(row.id);
            uni.showModal({
                title: '移除本机记录',
                content: '这会移除本机保存的作品和图片，已提交的内容不受影响。确定移除吗？',
                confirmText: '移除',
                success: res => { if (res.confirm) dismissPoem(row.id); }
            });
        }
    }
};
</script>

<style scoped>
.poem-outbox { background: var(--app-post-section-bg, #fff); }
.outbox-entry { padding: 20rpx 40rpx 30rpx; border-bottom: 1rpx solid var(--app-border-color, #eee); }
.outbox-author, .outbox-main, .outbox-actions, .outbox-status { display: flex; align-items: center; }
.outbox-author { padding-right: 76rpx; gap: 14rpx; }
.outbox-avatar { width: 60rpx; height: 60rpx; border-radius: 50%; flex-shrink: 0; }
.outbox-name, .outbox-title { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.outbox-name { font-size: 28rpx; font-weight: 500; color: var(--app-post-author-color, #333); }
.outbox-private, .outbox-step { font-size: 23rpx; color: var(--app-post-meta-color, #777); flex-shrink: 0; }
.outbox-main { align-items: flex-start; margin: 26rpx 0; gap: 24rpx; }
.outbox-text { flex: 1; min-width: 0; }
.outbox-title { font-weight: bold; font-size: 36rpx; color: var(--app-post-title-color, #333); }
.outbox-excerpt { margin-top: 12rpx; font-size: var(--app-read-post-size, 28rpx); line-height: 1.36; max-height: 4.1em; overflow: hidden; color: var(--app-post-content-color, #666); white-space: pre-wrap; word-break: break-word; }
.outbox-thumbnail { width: 132rpx; height: 132rpx; flex-shrink: 0; border-radius: 10rpx; }
.outbox-status { gap: 14rpx; color: var(--app-post-author-color, #333); font-size: 25rpx; }
.outbox-percent { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 600; }
.outbox-track { margin-top: 14rpx; height: 8rpx; border-radius: 4rpx; background: var(--app-border-color, #eee); overflow: hidden; }
.outbox-fill { height: 100%; border-radius: 4rpx; background: var(--app-accent-color, #809076); transition: width 150ms ease-out; }
.outbox-error { color: var(--app-danger-color, #bc5c54); word-break: break-word; }
.outbox-actions { margin: 6rpx -14rpx -18rpx; }
.outbox-action { padding: 20rpx 14rpx; font-size: 26rpx; font-weight: 600; color: var(--app-primary-text, #333); }
.dismiss { margin-left: auto; color: var(--app-post-meta-color, #777); font-weight: normal; }
</style>
