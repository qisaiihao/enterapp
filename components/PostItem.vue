<template>
    <view :class="'post-item-wrapper ' + (item.isOriginal ? 'original-post' : '')" :style="[readFontVars, poemFontVars]">
        <!-- 右上角三个点菜单按钮 -->
        <view 
            v-if="showMenu" 
            class="more-menu-btn-top-right" 
            @tap.stop.prevent="onShowActionMenu"
        >
            <view class="more-menu-dots-small">
                <view class="dot-small"></view>
                <view class="dot-small"></view>
                <view class="dot-small"></view>
            </view>
        </view>

        <!-- 展开/收起当前帖子 -->
        <view
            v-if="showExpandToggle"
            class="expand-toggle-btn"
            @tap.stop.prevent="onToggleExpand"
        >
            <view :class="['expand-triangle', { 'expand-triangle--down': expanded }]"></view>
        </view>

        <button
            v-if="showVisibilityLock || unlocking"
            class="post-lock-btn"
            :class="{ 'post-lock-btn--opening': unlocking }"
            :disabled="visibilityPending || unlocking"
            aria-label="取消隐藏"
            hover-class="none"
            @tap.stop.prevent="$emit('unhide', item._id)"
            @animationend="unlocking = false"
        >
            <view class="post-lock-shackle"></view>
            <view class="post-lock-body"></view>
        </button>

        <!-- 作者信息 -->
        <view class="author-info-outside">
            <image
                class="author-avatar"
                :src="mediaSrc(authorAvatarSrc, 'avatar')"
                mode="aspectFill"
                :alt="(item.isAnonymous ? '匿名用户' : (item.authorName || '作者')) + '头像'"
                :title="(item.isAnonymous ? '匿名用户' : (item.authorName || '作者')) + '头像'"
                @error="mediaError(authorAvatarSrc)"
                @load="mediaReady(authorAvatarSrc, $event, onAvatarLoad)"
                @tap.stop.prevent="onNavigateToUser"
            ></image>
            <text class="author-name">{{ item.isAnonymous ? '匿名用户' : item.authorName }}</text>
            <view v-if="item.isAnonymous" class="anonymous-tag">匿名</view>
        </view>

        <!-- 可点击的内容区域 - 跳转到详情页 -->
        <navigator class="post-content-navigator" :url="'/pages/post-detail/post-detail?id=' + item._id" hover-class="none">
            <view class="post-item" @tap="stageDetailPreview">
                <view v-if="hasDisplayTitle" class="post-title" :class="{ 'post-title--expanded': expanded }">
                    {{ profilePreview ? displayTitle : item.title }}
                </view>
                <!-- 诗歌作者信息 -->
                <view v-if="showPoemAuthor && item.isPoem && item.author" class="poem-author">{{ item.isAnonymous ? '匿名用户' : item.author }}</view>

                <!-- 图片显示逻辑 (已优化，使用 imageStyle 占位) -->
                <view
                    v-if="item.imageUrls && item.imageUrls.length > 0"
                    class="image-container-wrapper"
                    :style="imageWrapperStyle"
                    @tap.stop.prevent="onImageWrapperTap"
                    :data-src="item.imageUrls[0]"
                    :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                >
                    <!-- 单张图片 -->
                    <block v-if="item.imageUrls.length === 1">
                        <image
                            :id="'single-image-' + item._id"
                            class="post-image media-lazy"
                            :data-media="item.imageUrls[0]" :src="lazyMediaSrc(item.imageUrls[0])"
                            mode="aspectFill"
                            :lazy-load="true"
                            :alt="displayTitle || item.content || '帖子图片'"
                            :title="displayTitle || item.content || '帖子图片'"
                            @error="mediaError(item.imageUrls[0])"
                            @load="mediaReady(item.imageUrls[0], $event, onImageLoad)"
                            :data-postid="item._id"
                            :data-imgindex="0"
                            data-type="single"
                        />
                    </block>

                    <!-- 多张图片 -->
                    <block v-else-if="item.imageUrls.length > 1">
                        <swiper
                            :id="'swiper-' + item._id"
                            class="image-swiper"
                            :indicator-dots="true"
                            :circular="true"
                            @touchstart.stop="onMultiSwiperTouchStart"
                            @touchmove="onMultiSwiperTouchMove"
                            @touchend.stop="onMultiSwiperTouchEnd"
                            @touchcancel.stop="onMultiSwiperTouchEnd"
                            @mousedown.stop="onMultiSwiperMouseDown"
                            @change="onMultiSwiperChange"
                            @transition="onMultiSwiperTransition"
                        >
                            <block v-for="(img, imgindex) in item.imageUrls" :key="imgindex">
                                <swiper-item>
                                    <image
                                        class="post-image media-lazy"
                                        :data-media="img" :src="lazyMediaSrc(img)"
                                        mode="aspectFill"
                                        :lazy-load="true"
                                        :alt="displayTitle || item.content || '帖子图片'"
                                        :title="displayTitle || item.content || '帖子图片'"
                                        @error="mediaError(img)"
                                        @load="mediaReady(img, $event, onImageLoad)"
                                        @touchmove="onMultiSwiperTouchMove"
                                        @dragstart.prevent
                                        @tap.stop.prevent="onPreviewImageMulti"
                                        :data-src="img"
                                        :data-original-image-urls="item.originalImageUrls || item.imageUrls"
                                        :data-postid="item._id"
                                        :data-imgindex="imgindex"
                                        data-type="multi"
                                    />
                                </swiper-item>
                            </block>
                        </swiper>
                    </block>
                </view>

                <!-- 讨论帖子优先展示引用句子块，其次正文 -->
                <view v-if="item.isDiscussion && hasValidDiscussionGroups(item)" :class="'discussion-content ' + (profilePreview ? 'discussion-content--profile-preview' : '')">
                    <view v-if="profilePreview" class="profile-discussion-preview">
                        <view v-if="discussionPreviewSentence" class="post-content post-content--discussion-quote" :style="discussionPreviewGroup.sentenceTextStyles ? { fontStyle: 'normal', fontWeight: '400' } : {}"><PoemRichText :text="discussionPreviewSentence" :source-text="discussionPreviewGroup.sentences.join('\n')" :styles="discussionPreviewGroup.sentenceTextStyles || []" :base-font-size="discussionPreviewGroup.poemFontSize || item.poemFontSize" /></view>
                        <view v-if="discussionPreviewComment" class="post-content post-content--discussion-comment" :class="{ 'post-content--expanded': expanded }"><PoemRichText :text="discussionPreviewComment" :source-text="discussionPreviewGroup.comment" :styles="discussionPreviewGroup.commentTextStyles || []" :base-font-size="discussionPreviewGroup.poemFontSize || item.poemFontSize" /></view>
                    </view>
                    <!-- 只显示第一个有效的引用句子组 -->
                    <view v-else-if="getFirstValidDiscussionGroup(item)" class="discussion-sentence-group">
                        <view v-if="hasDiscussionSentences(getFirstValidDiscussionGroup(item))" class="discussion-sentence-card">
                            <view class="discussion-sentence-content">
                                <!-- 只显示第一句 -->
                                <view class="discussion-sentence-line" :style="getFirstValidDiscussionGroup(item).sentenceTextStyles ? { fontStyle: 'normal', fontWeight: '400' } : {}"><PoemRichText :text="getFirstValidDiscussionGroup(item).sentences[0]" :source-text="getFirstValidDiscussionGroup(item).sentences.join('\n')" :styles="getFirstValidDiscussionGroup(item).sentenceTextStyles || []" :base-font-size="getFirstValidDiscussionGroup(item).poemFontSize || item.poemFontSize" /></view>
                            </view>
                        </view>
                        <view v-if="getFirstValidDiscussionGroup(item).comment" class="discussion-comment-preview" :class="{ 'discussion-comment-preview--expanded': expanded }"><PoemRichText :text="getFirstValidDiscussionGroup(item).comment" :styles="getFirstValidDiscussionGroup(item).commentTextStyles || []" :base-font-size="getFirstValidDiscussionGroup(item).poemFontSize || item.poemFontSize" /></view>
                    </view>
                </view>
                <view v-else-if="isSeriesPost(item)" class="series-simple-preview">
                    <view class="post-content" :class="{ 'post-content--expanded': expanded }" style="white-space: pre-wrap"><PoemRichText :text="getSeriesPreviewText(item)" :styles="item.poemTextStyles || []" :source-text="item.content" :base-font-size="item.poemFontSize" :vertical="item.poemVertical" :max-vertical-columns="3" /></view>
                    <view class="series-meta-tag">组诗·{{ item.seriesBlockCount || (item.seriesBlocks && item.seriesBlocks.length) }}</view>
                </view>
                <view class="post-content" :class="{ 'post-content--expanded': expanded }" v-else-if="item.content" style="white-space: pre-wrap"><PoemRichText :text="item.content" :styles="item.poemTextStyles || []" :base-font-size="item.poemFontSize" :vertical="item.poemVertical" :max-vertical-columns="3" /></view>

                <PoemCreationMeta :post="item" />

                <!-- 标签显示 -->
                <view v-if="item.tags && item.tags.length > 0" class="post-tags">
                    <text 
                        class="post-tag" 
                        @tap.stop.prevent="onTagClick" 
                        :data-tag="tag" 
                        v-for="(tag, tagIndex) in item.tags" 
                        :key="tagIndex"
                    >
                        #{{ tag }}
                    </text>
                </view>
            </view>
        </navigator>

        <!-- 底部区域 - profile模式：时间 -->
        <view v-if="!showVoteSection" class="delete-section">
            <view class="time-left">
                <text class="post-time">{{ timeLabel }}{{ displayTime }}</text>
            </view>
        </view>

        <!-- 底部操作区域 - feed模式：评论+点赞 -->
        <view v-if="showVoteSection" class="vote-section">
            <view class="actions-left">
                <!-- 左侧留空，保持布局平衡 -->
            </view>
            <view class="button-group">
                <view class="comment-count" @tap.stop.prevent="onCommentClick">
                    <image class="comment-icon" src="/static/images/newicons/comment.png" mode="aspectFit" alt="评论" title="评论" />
                    <text class="action-text">{{ item.commentCount || 0 }}</text>
                </view>
                <view
                    class="like-icon-container" :key="'like-' + voteMotionVersion" :class="{ 'app-vote-pop': voteMotionVersion > 0 }"
                    @tap.stop.prevent="onVote"
                >
                    <image
                        :class="['like-icon', postLikeIcon.variant, item.isVoted ? 'like-icon--voted' : '']"
                        :src="postLikeIcon.src"
                        mode="aspectFit"
                        alt="点赞"
                        title="点赞"
                        @error="onLikeIconError"
                    ></image>
                </view>
                <view :key="'votes-' + voteMotionVersion" :class="['vote-count', { voted: item.isVoted, 'app-vote-number-pop': voteMotionVersion > 0 }]">
                    <text class="action-text">{{ item.votes || 0 }}</text>
                </view>
            </view>
        </view>
    </view>
</template>

<script>
import { getPostLikeIcon } from '@/utils/postLikeIcon.js';
import { resolvePostAuthorAvatar } from '@/utils/defaultAvatar.js';
import PoemCreationMeta from '@/components/poem/PoemCreationMeta.vue';
import { getPoemFontVars } from '@/utils/poemTypography.js';
import PoemRichText from '@/components/poem/PoemRichText.vue';
import { stagePostPreview } from '@/api-cache/detail-preview.js';

export default {
    components: { PoemRichText, PoemCreationMeta },
    name: 'PostItem',
    data() {
        return {
            voteMotionVersion: 0,
            unlocking: false,
            multiPointerDown: false,
            multiTouchStartX: 0,
            multiTouchStartY: 0,
            multiSwipeMoved: false,
            lastMultiSwipeAt: 0
        };
    },
    emits: ['show-action-menu', 'unhide', 'avatar-error', 'avatar-load', 'navigate-to-user', 'preview-image', 'image-error', 'image-load', 'tag-click', 'vote', 'comment-click', 'like-icon-error', 'toggle-expand', 'inner-swiper-touch-change'],
    beforeUnmount() {
        this.unbindMultiMouseListeners();
        if (this.multiPointerDown) {
            this.multiPointerDown = false;
            this.$emit('inner-swiper-touch-change', false);
        }
    },
    props: {
        previewEnabled: Boolean,
        // 帖子数据
        item: {
            type: Object,
            required: true
        },
        // 帖子索引
        index: {
            type: Number,
            required: true
        },
        // swiper高度
        swiperHeight: {
            type: Number,
            default: 220
        },
        // 是否显示三点菜单
        showMenu: {
            type: Boolean,
            default: false
        },
        // 是否显示诗歌作者
        showPoemAuthor: {
            type: Boolean,
            default: true
        },
        // 时间标签前缀
        timeLabel: {
            type: String,
            default: '发布于'
        },
        // 显示的时间字段
        timeField: {
            type: String,
            default: 'formattedCreateTime'
        },
        // 是否显示互动区（评论/点赞）- feed模式
        showVoteSection: {
            type: Boolean,
            default: false
        },
        // 列表类型标识（用于点赞事件区分）
        listType: {
            type: String,
            default: 'home'
        },
        // 个人/他人主页列表摘要态，避免讨论和诗歌按详情页视觉展开
        profilePreview: {
            type: Boolean,
            default: false
        },
        // 内容是否处于全部展开状态（由父级统一控制）
        expanded: {
            type: Boolean,
            default: false
        },
        // 仅“我的帖子”提供取消隐藏入口
        showVisibilityLock: Boolean,
        visibilityPending: Boolean,
        // 是否显示展开/收起按钮
        showExpandToggle: {
            type: Boolean,
            default: false
        }
    },
    watch: {
        showVisibilityLock(visible, wasVisible) {
            // 等父页面确认取消隐藏后，保留按钮直到开锁动画结束。
            this.unlocking = wasVisible && !visible;
        },
        voteMotionState(next, previous) {
            if (!previous || next.id !== previous.id) { this.voteMotionVersion = 0; return; }
            if (next.id && (next.votes !== previous.votes || next.voted !== previous.voted)) this.voteMotionVersion += 1;
        }
    },
    computed: {
        postLikeIcon() { return getPostLikeIcon(this.item); },
        poemFontVars() { return getPoemFontVars(this.item, this.readFontVars); },
        voteMotionState() {
            return { id: this.item?._id, votes: this.item?.votes, voted: this.item?.isVoted };
        },
        displayTime() {
            return this.item[this.timeField] || '未知时间';
        },
        authorAvatarSrc() {
            return resolvePostAuthorAvatar(this.item);
        },
        imageWrapperStyle() {
            return (this.item && this.item.imageStyle) || 'height: 0; padding-bottom: 75%;';
        },
        displayTitle() {
            const title = this.normalizeText(this.item && this.item.title);
            if (!title) {
                return '';
            }
            if (this.profilePreview && this.item && this.item.isDiscussion && this.isGeneratedDiscussionTitle(title)) {
                return '';
            }
            if (this.profilePreview && this.item && this.item.isPoem && this.isTitleDuplicatedByContent(title, this.item.content)) {
                return '';
            }
            return title;
        },
        hasDisplayTitle() {
            return this.displayTitle.length > 0;
        },
        discussionPreviewGroup() {
            return this.getFirstValidDiscussionGroup(this.item);
        },
        discussionPreviewSentence() {
            const group = this.discussionPreviewGroup;
            if (!group || !Array.isArray(group.sentences)) {
                return '';
            }
            return this.normalizeText(group.sentences.find(line => this.normalizeText(line).length > 0));
        },
        discussionPreviewComment() {
            const group = this.discussionPreviewGroup;
            return this.normalizeText(group && group.comment);
        }
    },
    methods: {
        normalizeText(value) {
            if (value === undefined || value === null) {
                return '';
            }
            return String(value).trim();
        },
        isGeneratedDiscussionTitle(title) {
            return /^关于[「"][\s\S]+[」"]的讨论$/.test(title) || /^关于[\s\S]+的讨论$/.test(title);
        },
        isTitleDuplicatedByContent(title, content) {
            const normalizedTitle = this.normalizeText(title);
            const normalizedContent = this.normalizeText(content);
            if (!normalizedTitle || !normalizedContent) {
                return false;
            }
            const firstLine = this.normalizeText(normalizedContent.split(/\r?\n/).find(line => this.normalizeText(line)) || '');
            return firstLine === normalizedTitle;
        },
        hasDiscussionSentences(group) {
            return group && Array.isArray(group.sentences) && group.sentences.some(line => (line || '').trim().length > 0);
        },
        // 获取第一个有效的讨论句子组
        getFirstValidDiscussionGroup(post) {
            if (!post || !Array.isArray(post.sentenceGroups)) return null;
            return post.sentenceGroups.find(g => this.hasDiscussionSentences(g) || (g && g.comment && g.comment.trim().length > 0));
        },
        // 兼容：后端遗漏 isSeries 时，只要有分块也按组诗渲染
        isSeriesPost(post) {
            return !!(post && (post.isSeries || (Array.isArray(post.seriesBlocks) && post.seriesBlocks.length > 0)));
        },
        // 获取组诗预览文本（默认前三行，展开时显示全部）
        getSeriesPreviewText(post) {
            if (!post || !Array.isArray(post.seriesBlocks) || post.seriesBlocks.length === 0) {
                return post.content || '';
            }
            
            // 合并所有段落的内容
            const allContent = post.seriesBlocks
                .map(block => block.content || '')
                .join('\n\n')
                .trim();

            if (this.expanded) {
                return allContent;
            }
            
            // 分割成行并取前三行
            const lines = allContent.split(/\r?\n/).filter(line => line.trim());
            const previewLines = lines.slice(0, 3);
            
            // 如果内容超过三行，添加省略号
            const hasMore = lines.length > 3;
            const previewText = previewLines.join('\n');
            
            return hasMore ? previewText + '\n…' : previewText;
        },
        hasValidDiscussionGroups(post) {
            if (!post || !Array.isArray(post.sentenceGroups)) return false;
            return post.sentenceGroups.some(g => this.hasDiscussionSentences(g) || (g && g.comment && g.comment.trim().length > 0));
        },
        seriesCoverBlocks(post) {
            if (!post) return [];
            let blocks = [];
            if (Array.isArray(post.seriesBlocks) && post.seriesBlocks.length > 0) {
                blocks = post.seriesBlocks.slice(0, 3).map((b, idx) => {
                    const subtitle = (b.subtitle && b.subtitle.trim()) || `其${idx + 1}`;
                    const linesAll = (b.content || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                    const lines = linesAll.slice(0, 3);
                    const hasMore = linesAll.length > 3;
                    return { subtitle, lines, hasMore };
                });
            } else if (post.content) {
                // fallback: 若缺少seriesBlocks，尝试用正文分段生成至少2-3张卡片
                const parts = post.content.split(/\n\s*\n/).filter(p => p && p.trim()).slice(0, 3);
                parts.forEach((p, idx) => {
                    const linesAll = p.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
                    if (linesAll.length === 0) return;
                    blocks.push({
                        subtitle: `其${idx + 1}`,
                        lines: linesAll.slice(0, 3),
                        hasMore: linesAll.length > 3
                    });
                });
            }
            if (blocks.length === 0) {
                blocks = [{
                    subtitle: '其一',
                    lines: [post.highlightSentence || post.title || '组诗'],
                    hasMore: false
                }];
            }
            // 调试：输出叠层块数量
            try {
                if (blocks.length > 1) {
                    console.log('[PostItem] seriesCoverBlocks', post._id, 'count', blocks.length, blocks);
                }
            } catch (e) {}
            return blocks;
        },
        stackStyle(index) {
            // 阶梯向右下错位，露出底层边缘
            const offset = 20 * index;
            const dx = 12 * index;
            const dy = 12 * index;
            const scale = 1 - index * 0.04; // 0->1,1->0.96,2->0.92
            return `top:${offset}rpx; left:${offset}rpx; transform: translate(${dx}rpx, ${dy}rpx) scale(${scale}); z-index:${10 - index};`;
        },
        // 显示操作菜单
        onShowActionMenu() {
            this.$emit('show-action-menu', {
                postId: this.item._id,
                index: this.index,
                isHidden: this.item.isHidden === true
            });
        },
        // 切换全部帖子的展开/收起
        onToggleExpand() {
            this.$emit('toggle-expand');
        },
        // 头像加载失败
        onAvatarError(e) {
            this.$emit('avatar-error', e);
        },
        // 头像加载成功
        onAvatarLoad(e) {
            this.$emit('avatar-load', e);
        },
        // 跳转用户主页
        onNavigateToUser() {
            // 统一使用 _openid 字段
            const userId = this.item._openid;
            console.log('【PostItem】点击头像，帖子信息:', { 
                postId: this.item._id, 
                _openid: this.item._openid,
                authorName: this.item.authorName,
                isAnonymous: this.item.isAnonymous 
            });
            this.$emit('navigate-to-user', {
                userId: userId,
                authorName: this.item.authorName,
                isAnonymous: this.item.isAnonymous
            });
        },
        getPointerPoint(e) {
            if (!e) return null;
            const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
            if (touch) {
                const x = typeof touch.clientX === 'number' ? touch.clientX : Number(touch.pageX || 0);
                const y = typeof touch.clientY === 'number' ? touch.clientY : Number(touch.pageY || 0);
                return { x, y };
            }
            if (typeof e.clientX === 'number' || typeof e.pageX === 'number') {
                const x = typeof e.clientX === 'number' ? e.clientX : Number(e.pageX || 0);
                const y = typeof e.clientY === 'number' ? e.clientY : Number(e.pageY || 0);
                return { x, y };
            }
            return null;
        },
        bindMultiMouseListeners() {
            if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
                return;
            }
            this.unbindMultiMouseListeners();
            this._onWindowMultiMouseMove = (evt) => {
                this.onMultiSwiperTouchMove(evt);
            };
            this._onWindowMultiMouseUp = (evt) => {
                this.onMultiSwiperTouchEnd(evt);
            };
            window.addEventListener('mousemove', this._onWindowMultiMouseMove, true);
            window.addEventListener('mouseup', this._onWindowMultiMouseUp, true);
            window.addEventListener('dragend', this._onWindowMultiMouseUp, true);
            window.addEventListener('blur', this._onWindowMultiMouseUp, true);
        },
        unbindMultiMouseListeners() {
            if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') {
                return;
            }
            if (this._onWindowMultiMouseMove) {
                window.removeEventListener('mousemove', this._onWindowMultiMouseMove, true);
                this._onWindowMultiMouseMove = null;
            }
            if (this._onWindowMultiMouseUp) {
                window.removeEventListener('mouseup', this._onWindowMultiMouseUp, true);
                window.removeEventListener('dragend', this._onWindowMultiMouseUp, true);
                window.removeEventListener('blur', this._onWindowMultiMouseUp, true);
                this._onWindowMultiMouseUp = null;
            }
        },
        onMultiSwiperTouchStart(e) {
            const pt = this.getPointerPoint(e);
            this.multiPointerDown = true;
            this.multiSwipeMoved = false;
            this.multiTouchStartX = pt ? pt.x : 0;
            this.multiTouchStartY = pt ? pt.y : 0;
            this.$emit('inner-swiper-touch-change', true);
        },
        onMultiSwiperMouseDown(e) {
            if (e && typeof e.preventDefault === 'function') {
                e.preventDefault();
            }
            this.onMultiSwiperTouchStart(e);
            this.bindMultiMouseListeners();
        },
        onMultiSwiperTouchMove(e) {
            if (!this.multiPointerDown) {
                return;
            }
            const pt = this.getPointerPoint(e);
            if (!pt) {
                return;
            }
            const dx = Math.abs(pt.x - this.multiTouchStartX);
            const dy = Math.abs(pt.y - this.multiTouchStartY);
            if (dx > 6 || dy > 6) {
                this.multiSwipeMoved = true;
                this.lastMultiSwipeAt = Date.now();
            }
        },
        onMultiSwiperTouchEnd(e) {
            const pt = this.getPointerPoint(e);
            if (pt && this.multiPointerDown) {
                const dx = Math.abs(pt.x - this.multiTouchStartX);
                const dy = Math.abs(pt.y - this.multiTouchStartY);
                if (dx > 6 || dy > 6) {
                    this.multiSwipeMoved = true;
                }
            }
            if (this.multiSwipeMoved) {
                this.lastMultiSwipeAt = Date.now();
            }
            const wasDown = this.multiPointerDown;
            this.multiPointerDown = false;
            this.unbindMultiMouseListeners();
            if (wasDown) {
                this.$emit('inner-swiper-touch-change', false);
            }
        },
        onMultiSwiperTransition(e) {
            if (!this.multiPointerDown || !e || !e.detail) {
                return;
            }
            const dx = Math.abs(Number(e.detail.dx) || 0);
            const dy = Math.abs(Number(e.detail.dy) || 0);
            if (dx > 6 || dy > 6) {
                this.multiSwipeMoved = true;
                this.lastMultiSwipeAt = Date.now();
            }
        },
        onMultiSwiperChange(e) {
            const source = e && e.detail ? e.detail.source : '';
            if (!source || source === 'touch') {
                this.multiSwipeMoved = true;
                this.lastMultiSwipeAt = Date.now();
            }
        },
        shouldSuppressMultiTap() {
            return this.multiSwipeMoved || (Date.now() - this.lastMultiSwipeAt < 280);
        },
        onImageWrapperTap(e) {
            if (this.item && Array.isArray(this.item.imageUrls) && this.item.imageUrls.length > 1) {
                return;
            }
            this.onPreviewImage(e);
        },
        // 预览图片（单图/外层容器点击）
        onPreviewImage(e) {
            const originals = Array.isArray(this.item.originalImageUrls) ? this.item.originalImageUrls : [];
            const urls = this.item.imageUrls.map((url, index) => originals[index] || url);
            console.log('【PostItem】图片预览 - 单图:', {
                src: this.item.imageUrls[0],
                originalUrls: this.item.originalImageUrls,
                compressedUrls: this.item.imageUrls
            });
            this.$emit('preview-image', {
                src: urls[0],
                urls,
                event: e
            });
        },
        // 预览图片（多图swiper内点击）
        onPreviewImageMulti(e) {
            if (this.shouldSuppressMultiTap()) {
                this.multiSwipeMoved = false;
                return;
            }
            const dataset = e.currentTarget.dataset;
            const originals = Array.isArray(this.item.originalImageUrls) ? this.item.originalImageUrls : [];
            const urls = this.item.imageUrls.map((url, index) => originals[index] || url);
            console.log('【PostItem】图片预览 - 多图:', {
                clickedSrc: dataset.src,
                originalUrls: this.item.originalImageUrls,
                compressedUrls: this.item.imageUrls
            });
            // 直接使用 item 中的原图数组，避免 dataset 转换问题
            this.$emit('preview-image', {
                src: urls[dataset.imgindex] || urls[this.item.imageUrls.indexOf(dataset.src)] || urls[0],
                urls,
                event: e
            });
        },
        // 图片加载失败
        onImageError(e) {
            this.$emit('image-error', {
                postId: this.item._id,
                index: this.index,
                imgindex: e.currentTarget.dataset.imgindex,
                type: e.currentTarget.dataset.type,
                event: e
            });
        },
        // 图片加载成功
        onImageLoad(e) {
            this.$emit('image-load', {
                postId: this.item._id,
                index: this.index,
                imgindex: e.currentTarget.dataset.imgindex,
                type: e.currentTarget.dataset.type,
                event: e
            });
        },
        // 点击标签
        onTagClick(e) {
            const tag = e.currentTarget.dataset.tag;
            this.$emit('tag-click', { tag });
        },
        // 点赞
        onVote() {
            this.$emit('vote', {
                postId: this.item._id,
                index: this.index,
                listType: this.listType
            });
        },
        // 在内容点击冒泡到 navigator 之前保存快照，标签和图片仍单独处理。
        stageDetailPreview() {
            if (this.previewEnabled) stagePostPreview(this.item);
        },
        // 评论点击
        onCommentClick() {
            this.stageDetailPreview();
            this.$emit('comment-click', {
                postId: this.item._id
            });
        },
        // 点赞图标加载失败
        onLikeIconError(e) {
            this.$emit('like-icon-error', e);
        }
    }
};
</script>

<style scoped>
/* 帖子项包装器样式 */
.post-item-wrapper {
    position: relative;
    background: var(--app-post-wrapper-bg, #fff);
    margin: var(--app-post-wrapper-margin, 0 0 20rpx 0);
    padding: 0;
    box-shadow: var(--app-post-wrapper-shadow, none);
    border-radius: var(--app-post-wrapper-radius, 0);
    border: var(--app-post-wrapper-border, none);
    border-bottom: var(--app-post-wrapper-divider, 1rpx solid #f0f0f0);
    border-left: none;
    overflow: hidden;
    /* 列表项淡入动画 */
    animation: postFadeIn 0.35s ease-out;
    transform-origin: center top;
}

@keyframes postFadeIn {
    from {
        opacity: 0;
        transform: translateY(15rpx);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

/* 原创帖子特殊样式 */
.post-item-wrapper.original-post {
    background: var(--app-post-original-bg, linear-gradient(90deg, rgba(235, 200, 141, 0.05) 0%, rgba(255, 255, 255, 0) 100%));
    border-left: none;
    position: relative;
}

/* 右上角三个点菜单按钮（缩小版） */
.more-menu-btn-top-right {
    position: absolute;
    top: 20rpx;
    right: 20rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8rpx;
    cursor: pointer;
    transition: all 0.2s ease;
    z-index: 10;
}

.more-menu-btn-top-right:active {
    transform: scale(0.9);
    opacity: 0.7;
}

.more-menu-dots-small {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4rpx;
}

.more-menu-dots-small .dot-small {
    width: 8rpx;
    height: 8rpx;
    border-radius: 50%;
    background-color: var(--app-post-menu-dot-color, #666);
}

/* 展开/收起全部帖子按钮 */
.expand-toggle-btn {
    position: absolute;
    top: 12rpx;
    right: 76rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40rpx;
    height: 40rpx;
    padding: 8rpx;
    box-sizing: border-box;
    cursor: pointer;
    transition: all 0.2s ease;
    z-index: 10;
}

.expand-toggle-btn:active {
    transform: scale(0.9);
    opacity: 0.7;
}

.expand-triangle {
    width: 0;
    height: 0;
    border-left: 12rpx solid transparent;
    border-right: 12rpx solid transparent;
    border-bottom: 18rpx solid var(--app-post-menu-dot-color, #666);
    transform-origin: center center;
    transition: transform 0.3s cubic-bezier(0.33, 1, 0.68, 1);
}

.expand-triangle--down {
    transform: rotate(180deg);
}

.post-lock-btn,
.post-lock-btn[disabled] {
    position: absolute;
    z-index: 10;
    top: 2rpx;
    right: 118rpx;
    width: 60rpx;
    height: 60rpx;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--app-post-menu-dot-color, #666);
}

.post-lock-btn::after {
    border: none;
}

.post-lock-btn:active,
.post-lock-btn[disabled] {
    opacity: 0.55;
}

.post-lock-shackle {
    box-sizing: border-box;
    width: 18rpx;
    height: 14rpx;
    margin-bottom: -1rpx;
    border: 3rpx solid currentColor;
    border-bottom: none;
    border-radius: 10rpx 10rpx 0 0;
    transform-origin: 90% 100%;
    transition: transform 220ms cubic-bezier(0.2, 0.9, 0.3, 1.3);
}

.post-lock-body {
    width: 24rpx;
    height: 17rpx;
    border-radius: 4rpx;
    background: currentColor;
    display: flex;
    align-items: center;
    justify-content: center;
}

.post-lock-body::after {
    content: '';
    width: 4rpx;
    height: 8rpx;
    border-radius: 4rpx;
    background: var(--app-page-bg, #fff);
}

.post-lock-btn--opening .post-lock-shackle {
    transform: rotate(38deg);
}

.post-lock-btn--opening {
    animation: postUnlock 520ms ease-in forwards;
}

@keyframes postUnlock {
    0%, 60% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: translateY(-6rpx) scale(0.7); }
}

@media (prefers-reduced-motion: reduce) {
    .post-lock-btn--opening { animation-duration: 1ms; }
    .post-lock-shackle { transition: none; }
}

/* 外部作者信息样式 */
.author-info-outside {
    display: flex;
    align-items: center;
    padding: 20rpx 40rpx 10rpx 40rpx;
    background: var(--app-post-section-bg, #fff);
    border-radius: 0;
    box-shadow: none;
}

.author-info-outside .author-avatar {
    width: 60rpx;
    height: 60rpx;
    border-radius: 50%;
    margin-right: 15rpx;
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    cursor: pointer;
}

.author-info-outside .author-name {
    font-size: 28rpx;
    color: var(--app-post-author-color, #333);
    font-weight: 500;
}

.post-lock-btn + .author-info-outside {
    padding-right: 186rpx;
}

.post-lock-btn + .author-info-outside .author-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 匿名标签样式 */
.anonymous-tag {
    background: #ff6b6b;
    color: white;
    font-size: 20rpx;
    padding: 4rpx 8rpx;
    border-radius: 10rpx;
    margin-left: 10rpx;
    font-weight: 500;
}

/* 内容导航器样式 */
.post-content-navigator {
    display: block;
    background: transparent;
}

/* 导航器点击效果 - 更明显的反馈 */
.navigator-hover {
    background-color: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.04));
    transform: scale(0.995);
    transition: all 0.12s ease;
}

.post-item {
    width: 100%;
    background: var(--app-post-section-bg, #fff);
    border-radius: 0;
    box-shadow: none;
    box-sizing: border-box;
    padding: 20rpx 40rpx 30rpx 40rpx;
}

.post-title {
    font-size: 36rpx;
    font-weight: bold;
    color: var(--app-post-title-color, #333333);
    margin-bottom: 15rpx;
    line-height: 1.4;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
}

/* 展开后标题不再截断 */
.post-title--expanded {
    display: block;
    overflow: visible;
    -webkit-line-clamp: 1000;
    line-clamp: 1000;
}

/* 诗歌作者样式 */
.poem-author {
    font-size: 32rpx;
    color: var(--app-post-poem-author-color, #000);
    text-align: center;
    margin: 5rpx 0 15rpx 0;
    letter-spacing: 2rpx;
}

/* 图片容器占位样式 */
.image-container-wrapper {
    position: relative;
    width: 100%;
    background-color: var(--app-subtle-surface-bg, #f0f0f0);
    overflow: hidden;
    border-radius: 8px;
    margin: 20rpx 0;
}

/* 让图片或swiper填充整个占位容器 */
.image-container-wrapper .post-image,
.image-container-wrapper .image-swiper {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    height: 100%;
}

/* 多张图片的swiper样式 */
.image-swiper {
    width: 100%;
    height: 100%;
    background-color: var(--app-post-section-bg, #fff);
    user-select: none;
    -webkit-user-select: none;
}

.image-swiper .post-image {
    -webkit-user-drag: none;
    user-select: none;
    -webkit-user-select: none;
}

/* #ifndef MP-WEIXIN */
.image-swiper :deep(img) {
    -webkit-user-drag: none;
    user-select: none;
    -webkit-user-select: none;
}
/* #endif */

.swiper-item {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
}

.post-image {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
    /* 图片加载淡入动画 */
    opacity: 0;
    animation: imageFadeIn 0.4s ease forwards;
}

@keyframes imageFadeIn {
    from {
        opacity: 0;
        transform: scale(0.98);
    }
    to {
        opacity: 1;
        transform: scale(1);
    }
}

.post-image:active {
    transform: scale(1.02);
    transition: transform 0.15s ease;
}

.post-image.single-image {
    width: 100%;
    height: auto;
    display: block;
    object-fit: cover;
}

.post-content {
    font-size: var(--app-read-post-size, 28rpx);
    color: var(--app-post-content-color, #666666);
    line-height: var(--app-read-post-line, 38rpx);
    margin-top: 15rpx;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
}

/* 展开后正文不再截断 */
.post-content.post-content--expanded,
.discussion-comment-preview.discussion-comment-preview--expanded {
    display: block;
    overflow: visible;
    -webkit-line-clamp: 1000;
    line-clamp: 1000;
}

/* 标签样式 */
.post-tags {
    margin-top: 30rpx;
    margin-bottom: 10rpx;
    line-height: 1.5;
}

.post-tag {
    color: #24375f;
    font-size: 26rpx;
    margin-right: 10rpx;
    transition: all 0.2s ease;
    cursor: pointer;
}

.post-tag:active {
    color: #1a2a4a;
    opacity: 0.8;
}

/* 删除按钮区域样式 */
.delete-section {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 20rpx;
    padding: 0 40rpx 30rpx 40rpx;
    background: var(--app-post-section-bg, transparent);
}

/* 左侧时间区域 */
.time-left {
    flex: 1;
}

.button-group {
    display: flex;
    align-items: center;
}

.post-time {
    font-size: 24rpx;
    color: var(--app-post-time-color, #999);
}

/* ========== 互动区样式（feed模式） ========== */
.vote-section {
    display: flex;
    justify-content: space-between;
    align-items: center;
    /* 上移一点：收紧与内容的垂直间距 */
    margin-top: -8rpx;
    padding: 10rpx 60rpx 15rpx 60rpx;
    background: var(--app-post-section-bg, transparent);
}

.vote-count,
.comment-count {
    display: flex;
    align-items: center;
    font-size: 28rpx;
    color: var(--app-post-action-color, #999);
    margin-left: 10rpx;
    transition: color 0.2s ease;
}

.comment-icon {
    width: 60rpx;
    height: 60rpx;
    flex: 0 0 60rpx;
    display: block;
    margin-right: 8rpx;
    filter: var(--app-post-action-icon-filter, none);
    opacity: var(--app-post-action-icon-opacity, 1);
}

.vote-count {
    margin-left: 2rpx;
}

.actions-left {
    display: flex;
    align-items: center;
}

.action-text {
    font-size: 28rpx;
    color: inherit;
}

.like-icon-container {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 60rpx;
    height: 68rpx;
    padding: 0;
    border-radius: 8rpx;
    margin-left: 20rpx;
    transition: transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275);
}

.like-icon-container:active {
    transform: scale(0.85);
}

.like-icon {
    width: 52rpx;
    height: 52rpx;
    display: block;
    filter: none;
    opacity: 1;
    transition: transform 0.2s ease;
}

.like-icon--voted {
    filter: none;
    opacity: 1;
}

/* #ifdef H5 || APP-PLUS || APP-HARMONY */
.like-icon--grouped {
    width: 60rpx;
    height: 60rpx;
}
/* #endif */

.like-icon--seed {
    width: 60rpx;
    height: 60rpx;
    transform: translateY(-1rpx);
}

.like-icon--seed:not(.like-icon--voted),
.like-icon--leaf:not(.like-icon--voted),
.like-icon--flower:not(.like-icon--voted),
.like-icon--peach:not(.like-icon--voted) {
    filter: none;
    opacity: 1;
}

.like-icon--seedplus {
    width: 56rpx;
    height: 56rpx;
    transform: translateY(1rpx);
}

.like-icon--leaf,
.like-icon--leafplus {
    width: 48rpx;
    height: 48rpx;
}

.like-icon--flower,
.like-icon--flowerplus {
    width: 44rpx;
    height: 44rpx;
    transform: translateY(2rpx);
}

.like-icon--peach {
    width: 44rpx;
    height: 44rpx;
    transform: translateY(-2rpx);
}

.like-icon--peachplus {
    width: 48rpx;
    height: 48rpx;
    transform: translateY(-1rpx);
}

/* 点赞数字变化动画 */
.vote-count {
    transition: color 0.2s ease, transform 0.15s ease;
}

.vote-count.voted {
    color: #111111;
}

[data-app-theme="dark"] .vote-count.voted {
    color: #ffffff;
}



/* 组诗简单预览 */
.series-simple-preview {
    margin-top: 16rpx;
}
.series-meta-tag {
    margin-top: 16rpx;
    font-size: 24rpx;
    color: var(--app-post-meta-color, #999);
    font-style: italic;
}

/* 讨论类型帖子样式 */
.discussion-content {
    margin: 20rpx 0;
}

.discussion-content--profile-preview {
    margin: 0;
}

.profile-discussion-preview .post-content:first-child {
    margin-top: 15rpx;
}

.discussion-sentence-group {
    margin-bottom: 30rpx;
}

.discussion-sentence-card {
    background: var(--app-post-discussion-quote-bg, var(--app-subtle-surface-bg, #f5f5f5));
    border-radius: 12rpx;
    padding: 30rpx;
    margin-bottom: 20rpx;
    width: 100%;
    min-height: 120rpx;
    position: relative;
    box-sizing: border-box;
    max-width: 100%;
}

.discussion-sentence-content {
    position: relative;
    width: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    box-sizing: border-box;
    max-width: 100%;
}

.discussion-sentence-line {
    font-family: 'Inter', sans-serif;
    font-style: italic;
    font-weight: 600;
    font-size: 40rpx;
    line-height: 48rpx;
    color: var(--app-post-discussion-color, #989090);
    display: block;
    margin-bottom: 8rpx;
    word-wrap: break-word;
    word-break: break-all;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-wrap: break-word;
}

.discussion-sentence-line:last-child {
    margin-bottom: 0;
}

/* 讨论评论预览样式 - 与普通帖子正文保持一致 */
.discussion-comment-preview {
    font-size: 28rpx;
    color: var(--app-post-content-color, #666666);
    line-height: 1.6;
    margin-top: 15rpx;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
}
</style>
