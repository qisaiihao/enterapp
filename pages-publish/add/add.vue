<template>
    <view
        v-show="!practicing"
        class="container"
        :class="{ 'container--series-compose': isSeriesComposeLayout, 'container--dark': appThemeMode === 'dark' }"
        :data-app-theme="appThemeMode"
        :style="appThemeVars"
        @tap="onPageTap"
    >
        <!-- 图片预览区域 -->
        <AddImageSection
            v-if="imageList.length > 0"
            :imageList="imageList"
            :maxImageCount="maxImageCount"
            :isDark="appThemeMode === 'dark'"
            @choose="handleChooseImage"
            @remove="removeImage"
            @error="onImageError"
        />

        <!-- 颜色选择弹层 -->
        <ColorPickerModal
            :show="showColorPicker"
            :colorPalettes="colorPalettes"
            :poemLines="poemLines"
            :selectedColorCombination="selectedColorCombination"
            :isDark="appThemeMode === 'dark'"
            @close="showColorPicker = false"
            @select="onColorSelect"
        />

        <!-- 内容输入区域 -->
        <view class="content-section" :class="{ 'content-section--poem': publishMode === 'poem', 'poem-horizontal': publishMode === 'poem' && !poemVertical }" :style="poemFontVars">
            <PoemLayoutControl v-if="isSeriesComposeLayout" :vertical="poemVertical" @change="setPoemVertical" />
            <!-- 主输入区域 -->
                <view class="main-input-area" @tap.stop="noop">
                <!-- 讨论模式：块级编辑器，直接交错正文/引用 -->
                <template v-if="publishMode === 'discussion'">
                    <scroll-view class="block-scroll" :scroll-y="true" :show-scrollbar="true" :scroll-into-view="discussionScrollTarget" @tap.stop="closeDiscussionInsertMenu">
                        <view class="block-editor">
                            <view
                                v-for="(block, idx) in blocks"
                                :key="idx"
                                :id="'discussion-block-' + idx"
                                class="block-card discussion-block"
                                :class="block.type"
                            >
                                <view class="discussion-block-header">
                                    <view class="discussion-block-title-row">
                                        <text class="discussion-order-label">{{ getDiscussionBlockLabel(block, idx) }}</text>
                                    </view>
                                    <view class="block-actions discussion-block-actions">
                                        <view class="icon-btn icon-btn--discussion" @tap.stop="moveBlock(idx, -1)" :class="{ disabled: idx === 0 }">
                                            <image
                                                class="discussion-action-image discussion-action-image--up"
                                                :class="{ 'discussion-action-image--muted': idx === 0 }"
                                                :src="idx === 0 ? '/pages-publish/static/images/up.png' : '/pages-publish/static/images/up_black.png'"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="icon-btn icon-btn--discussion" @tap.stop="moveBlock(idx, 1)" :class="{ disabled: idx === blocks.length - 1 }">
                                            <image
                                                class="discussion-action-image discussion-action-image--down"
                                                :class="{ 'discussion-action-image--muted': idx === blocks.length - 1 }"
                                                src="/pages-publish/static/images/down.png"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="icon-btn icon-btn--discussion" @tap.stop="confirmRemoveDiscussionBlock(idx)" :class="{ disabled: blocks.length === 1 && block.type === 'content' }">
                                            <image
                                                class="discussion-action-image discussion-action-image--delete"
                                                :class="{ 'discussion-action-image--muted': blocks.length === 1 && block.type === 'content' }"
                                                src="/static/images/newicons/delete.png"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="discussion-insert-anchor">
                                            <view class="icon-btn icon-btn--discussion" @tap.stop="toggleDiscussionInsertMenu(idx)">
                                                <image
                                                    class="discussion-action-image discussion-action-image--add"
                                                    src="/pages-publish/static/images/add_zushi.png"
                                                    mode="aspectFit"
                                                />
                                            </view>
                                            <view v-if="discussionInsertMenuIndex === idx" class="discussion-insert-menu" @tap.stop>
                                                <view class="discussion-insert-option" @tap.stop="addDiscussionBlockFromMenu('content')">正文</view>
                                                <view class="discussion-insert-option" @tap.stop="addDiscussionBlockFromMenu('quote')">引用</view>
                                            </view>
                                        </view>
                                    </view>
                                </view>
                                <PoemTextEditor
                                    :content="block.text || ''"
                                    :format-painter="formatPainter"
                                    @painter-change="formatPainter = $event"
                                    :styles="block.poemTextStyles || []"
                                    :font-size="block.poemFontSize || poemFontSize"
                                    :placeholder="block.type === 'quote' ? `${getDiscussionBlockLabel(block, idx)}：每行一句` : getDiscussionBlockLabel(block, idx)"
                                    :max-length="block.type === 'quote' ? 500 : 1500"
                                    @change="onDiscussionTextChange(idx, $event)"
                                />
                            </view>
                        </view>
                    </scroll-view>
                </template>
                <!-- 组诗模式：分块输入 -->
                <template v-else-if="isSeriesComposeLayout">
                    <scroll-view class="block-scroll" :scroll-y="true" :show-scrollbar="true">
                        <view class="block-editor">
                            <view
                                v-for="(block, idx) in seriesBlocks"
                                :key="block.id"
                                class="block-card series-block"
                            >
                                <view class="series-block-header">
                                    <view class="series-block-title-row">
                                        <text class="series-order-label">第{{ idx + 1 }}首 - </text>
                                        <input
                                            class="series-subtitle"
                                            placeholder-class="subtitle-placeholder"
                                            placeholder="（添加标题）"
                                            :value="block.subtitle"
                                            @input="onSeriesSubtitleInput(idx, $event)"
                                        />
                                    </view>
                                    <view class="block-actions series-block-actions">
                                        <view class="icon-btn icon-btn--series" @tap.stop="moveSeriesBlock(idx, -1)" :class="{ disabled: idx === 0 }">
                                            <image
                                                class="series-action-image series-action-image--up"
                                                :class="{ 'series-action-image--muted': idx === 0 }"
                                                :src="idx === 0 ? '/pages-publish/static/images/up.png' : '/pages-publish/static/images/up_black.png'"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="icon-btn icon-btn--series" @tap.stop="moveSeriesBlock(idx, 1)" :class="{ disabled: idx === seriesBlocks.length - 1 }">
                                            <image
                                                class="series-action-image series-action-image--down"
                                                :class="{ 'series-action-image--muted': idx === seriesBlocks.length - 1 }"
                                                src="/pages-publish/static/images/down.png"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="icon-btn icon-btn--series" @tap.stop="confirmRemoveSeriesBlock(idx)" :class="{ disabled: seriesBlocks.length === 1 }">
                                            <image
                                                class="series-action-image series-action-image--delete"
                                                :class="{ 'series-action-image--muted': seriesBlocks.length === 1 }"
                                                src="/static/images/newicons/delete.png"
                                                mode="aspectFit"
                                            />
                                        </view>
                                        <view class="icon-btn icon-btn--series" @tap.stop="addSeriesBlock(idx)" :class="{ disabled: seriesBlocks.length >= maxSeriesBlocks }">
                                            <image
                                                class="series-action-image series-action-image--add"
                                                :class="{ 'series-action-image--muted': seriesBlocks.length >= maxSeriesBlocks }"
                                                src="/pages-publish/static/images/add_zushi.png"
                                                mode="aspectFit"
                                            />
                                        </view>
                                    </view>
                                </view>
                                <PoemTextEditor
                                    :content="block.content"
                                    preserve-whitespace
                                    :format-painter="formatPainter"
                                    @painter-change="formatPainter = $event"
                                    :styles="block.poemTextStyles || []"
                                    :font-size="poemFontSize"
                                    :placeholder="`组诗段落 ${idx + 1}`"
                                    @change="onSeriesPoemTextChange(idx, $event)"
                                />
                            </view>
                        </view>
                    </scroll-view>
                </template>
                <!-- 普通/诗歌单段输入 -->
                <template v-else>
                    <view class="content-input-wrapper">
                        <PoemTextEditor
                            :preserve-whitespace="publishMode === 'poem'"
                            :format-painter="formatPainter"
                            @painter-change="formatPainter = $event"
                            :content="content"
                            :styles="poemTextStyles"
                            :font-size="poemFontSize"
                            :placeholder="currentPlaceholder"
                            @change="onPoemTextChange"
                        >
                            <template #under-toolbar>
                                <PoemLayoutControl v-if="publishMode === 'poem'" inline :vertical="poemVertical" @change="setPoemVertical" />
                            </template>
                        </PoemTextEditor>

                        <!-- 长按选择覆盖层 -->

                        <!-- 高光选择提示 -->
</view>
                </template>
                <!-- 右侧工具栏 -->
                <SideToolbar
                    :publishMode="publishMode"
                    :isSeries="isSeries"
                    :layoutVariant="sideToolbarLayoutVariant"
                    :isDark="appThemeMode === 'dark'"
                    @toggle-tags="toggleTagSelector"
                    @choose-image="handleChooseImage"
                    @switch-mode="switchMode"
                    @add-quote="addDiscussionQuoteBlock"
                    @toggle-series="toggleSeriesMode"
                    @toggle-highlight="toggleHighlightMode"
                    @select-color="onSelectColor"
                />
            </view>

            <view v-if="isActivityMode" class="activity-mode-banner">
                <text class="activity-mode-label">Publish to activity:</text>
                <text class="activity-mode-title">{{ activityTitle || 'Untitled Activity' }}</text>
            </view>

            <view class="helper-text" v-show="publishMode === 'discussion'" :class="{ 'fade-out': !showDiscussionHelper }">上方正文即为你的讨论内容</view>
        </view>

        <view v-show="!isKeyboardVisible" class="compose-actions compose-actions--editor">
            <view v-if="!isSeriesComposeLayout" class="back-btn" @tap.stop="goBack">
                <image class="back-icon" src="/pages-publish/static/images/share.svg" mode="aspectFit"></image>
            </view>
            <view class="floating-action-btn" @tap.stop="goToPreview">
                <view class="preview-btn">
                    <view class="preview-arrow"></view>
                </view>
            </view>
        </view>

        <!-- 模式选择器 -->
        <ModeSelectorModal
            :show="showModeSelector"
            :publishMode="publishMode"
            :isOriginal="isOriginal"
            :isSeries="isSeries"
            :isDark="appThemeMode === 'dark'"
            @close="showModeSelector = false"
            @select="onModeSelect"
        />

        <!-- 图片来源选择器，与发布模式共用底部弹窗 -->
        <AppActionSheet
            :visible="showImageSourceSelector"
            title="上传图片"
            :items="['拍摄', '选择图片']"
            :is-dark="appThemeMode === 'dark'"
            @cancel="showImageSourceSelector = false"
            @select="onImageSourceSelect"
        />

        <!-- 标签选择器 -->
        <TagSelectorModal
            :show="showTagSelector"
            :tagCategories="tagCategories"
            :selectedTags="selectedTags"
            :allExistingTags="allExistingTags"
            :isDark="appThemeMode === 'dark'"
            @close="showTagSelector = false"
            @update="onTagsUpdate"
        />

        <!-- 高光选择全屏弹窗（所有诗歌模式共用） -->
        <HighlightSelectorModal
            :show="highlightSelecting"
            :contentLines="highlightSourceLines && highlightSourceLines.length ? highlightSourceLines : highlightSelectionLines"
            :selectedLineIndices="highlightSelectedLineIndices"
            :isDark="appThemeMode === 'dark'"
            @close="highlightSelecting = false"
            @update="onHighlightUpdate"
            @confirm="onHighlightConfirm"
        />
    </view>
    <!-- 这个 </view> 是用来闭合最外层的 <view class="container"> 的 -->
    <WritingPractice v-if="practicing" ref="practice" :is-dark="appThemeMode === 'dark'" :style="appThemeVars" @done="practicing = false" />
    <view v-if="practiceInvite" class="practice-invite">
        <image src="/static/images/icons/activities.png" mode="aspectFit" />
        <text @tap="openPractice">拿我的诗试试？</text>
        <text class="practice-invite-close" @tap="practiceInvite = false">×</text>
    </view>
    <app-overlay-host />
</template>

<script>
import WritingPractice from './WritingPractice.vue';
import { guideStage, advanceGuide } from '@/utils/guideProgress.js';
import { hydrateTempUrls } from '@/_utils/hydrate-temp-urls';
import { emitPostUpdated, emitPostCreated } from '@/utils/events.js';
import { checkLoginOrPrompt, getCurrentUser } from '@/utils/authHelper.js';

// API函数导入
import { getAllTags } from '@/api-cache/tags.js';
import { getPostDetail, updatePostContent } from '@/api-cache/post.js';
import { checkDuplicatePoem as checkDuplicatePoemApi, contentAudit, saveDraft as saveDraftApi } from '@/api-cache/publish.js';
import { applyThemeMode, getThemeMode } from '@/utils/theme.js';
import { createPublishDraftSessionId, clearPublishDraftStorage } from '@/utils/publishDraft.js';

// 导入静态配置数据
import { colorPalettes } from '@/utils/colorPalettes.js';
import { tagCategories } from '@/utils/tagCategories.js';
import { poemLines } from '@/utils/poemLines.js';

// 导入拆分的组件
import ModeSelectorModal from '../../components/ModeSelectorModal.vue';
import AppActionSheet from '../../components/overlay/AppActionSheet.vue';
import ColorPickerModal from '../../components/ColorPickerModal.vue';
import TagSelectorModal from '../../components/TagSelectorModal.vue';
import HighlightSelectorModal from '../../components/HighlightSelectorModal.vue';
import AddImageSection from '../../components/add/AddImageSection.vue';
import SideToolbar from '../../components/add/SideToolbar.vue';
import PoemTextEditor from '../../components/add/PoemTextEditor.vue';
import PoemLayoutControl from '../../components/add/PoemLayoutControl.vue';
import { getPoemTypographyFields, getPoemFontVars } from '@/utils/poemTypography.js';
import { rpxToPx } from '@/utils/layout.js';
import { getCreationFields } from '@/utils/poemCreation.js';
import {
    addBlock as discussionAddBlock,
    removeBlock as discussionRemoveBlock,
    moveBlock as discussionMoveBlock,
    onQuoteBlockInput as discussionOnQuoteBlockInput,
    onBlockInput as discussionOnBlockInput,
    onDiscussionQuoteInput as discussionOnDiscussionQuoteInput,
    buildGroups as discussionBuildGroups
} from './useDiscussion.js';
import {
    toggleSeriesMode as seriesToggleMode,
    syncSeriesBlocks as seriesSync,
    addSeriesBlock as seriesAddBlock,
    removeSeriesBlock as seriesRemoveBlock,
    moveSeriesBlock as seriesMoveBlock,
    onSeriesSubtitleInput as seriesSubtitleInput,
    onSeriesContentInput as seriesContentInput
} from './useSeries.js';

// 纯函数工具
import {
    canPublish,
    computePlaceholder,
    hasAnyContent as hasAnyContentFn,
    hasDraftContent,
    buildDiscussionSentenceGroups,
    mergeDiscussionContent,
    normalizeSeriesBlocks,
    seriesBlocksToContent
} from './addPure.js';
import {
    compressImage as imagesCompressImage,
    compressImageWithCanvasDual as imagesCompressCanvasDual,
    uploadImagesAndSubmit as imagesUploadAndSubmit,
    uploadFile as imagesUploadFile,
    uploadFileViaCloudFunction as imagesUploadFileViaCF
} from './useImages.js';

import { decodeParamSafe } from '@/utils/activity.js';
import { submitPublishedPoemToSociety } from '@/utils/societySubmission.js';
import { dismissCurrentOverlay } from '@/utils/appOverlay.js';

const WORKING_DRAFT_KEY = 'publish_working_draft_v1';
const LEGACY_DRAFT_KEY = 'publish_draft';
const WORKING_DRAFT_EXPIRE_MS = 7 * 24 * 60 * 60 * 1000;
const WORKING_DRAFT_SAVE_DELAY = 500;

export default {
    // 写诗、练习和投稿的路由参数统一由 onLoad 读取。
    inheritAttrs: false,
    components: {
        WritingPractice,
        ModeSelectorModal,
        AppActionSheet,
        ColorPickerModal,
        TagSelectorModal,
        HighlightSelectorModal,
        AddImageSection,
        SideToolbar,
        PoemTextEditor,
        PoemLayoutControl
    },
    data() {
        return {
            practicing: false,
            practiceInvite: false,
            content: '',
            title: '', // 标题（在预览页面编辑）
            // 选择颜色
            selectedBackgroundColor: '#a4c4bd',
            selectedTextColor: '#333333',
            selectedColorCombination: null,
            showColorPicker: false,
            colorPickerStep: 'palette', // 'palette' 或 'colors'
            selectedPalette: null,
            
            // 诗歌句子数组（从配置文件导入）
            poemLines: poemLines,
            
            // 色卡数据（从配置文件导入）
            colorPalettes: colorPalettes,

            // 高光选择
            highlightSelecting: false,
            highlightSelectedLineIndices: [],
            highlightLines: [],
            // 高光句（兼容旧字段）
            highlightSentence: '',
            // 高光上下文
            highlightSourceLines: [],

            // 新的覆盖层相关状态
            // 高光弹窗触摸相关变量
            imageList: [],
            showImageSourceSelector: false,

            // 图片列表，包含原图和压缩图信息
            maxImageCount: 9,

            // 最大图片数量
            publishMode: 'normal',
            // ??????
            isActivityMode: false,
            activityId: '',
            activityTitle: '',
            fromAdminActivity: false,
            joinActivityEnabled: false,
            joinedActivityId: '',
            joinedActivityTitle: '',
            societyCallId: '',
            poemVisibility: null,

            // 'normal' | 'poem' | 'discussion' 普通模式 | 诗歌模式 | 讨论模式
            isOriginal: false,
            ...getCreationFields(),
            signatureLayout: null,
            ...getPoemTypographyFields(),
            formatPainter: null,
            // 组诗模式
            isSeries: false,
            seriesBlocks: [{ id: Date.now(), subtitle: '', content: '', highlightSentence: '' }],
            maxSeriesBlocks: 20,
            
            // 当前placeholder文字
            currentPlaceholder: '此刻你想要分享...\n分享诗歌请在右边切换发布模式',

            // 是否原创
        showModeSelector: false,

        // 是否显示模式选择器

        // 讨论模式相关
        isDiscussion: false,
        showQuotePopup: false,
        discussionInsertMenuIndex: -1,
        discussionScrollTarget: '',
        parentPostId: '',
        parentPostInfo: null,
        canPublish: false,
        showDiscussionHelper: true, // 讨论模式提示文字显示状态
        discussionHelperTimer: null, // 讨论模式提示文字定时器

            // 是否可以发布
            selectedTags: [],

            // 选中的标签
            customTag: '',

            // 自定义标签输入
            showTagSelector: false,

            // 是否显示标签选择器
            currentCategoryIndex: 0,

            // 当前选中的分类索引
            allExistingTags: [],

            // 所有已有标签
            matchedTags: [],

            // 匹配的标签
            showMatchedTags: false,

            // 是否显示匹配的标签
            isPublished: false,

            // 是否已发布成功，用于避免发布后再次询问保存草稿
            isTemporaryHide: false,

            // 是否正在导航，用于防止onBackPress递归调用
            isNavigating: false,
            discardWorkingDraftOnExit: false,

            // 是否临时隐藏（如选择图片），用于避免触发草稿保存
            author: '',

            // 讨论模式：统一块列表（content | quote），默认一个正文块
            blocks: [{ type: 'content', text: '' }],

            isKeyboardVisible: false,

            // 编辑模式相关
            isEditMode: false,
            editingPostId: '',
            editingPost: null,

            // 标签分类数据（从配置文件导入）
            tagCategories: tagCategories,

            tags: [],
            draftSessionId: createPublishDraftSessionId(),
            draftRevision: 0,
            workingDraftSaveTimer: null,
            draftStateRestoring: false
        };
    },
    computed: {
        poemFontVars() {
            if (this.publishMode !== 'poem' || this.poemVertical) return getPoemFontVars(this);
            const vars = getPoemFontVars(this, this.readFontVars);
            // Quill 的字号、字距和段间距均以编辑时的 px 保存，只缩放编辑区的显示。
            const size = rpxToPx(parseFloat(vars['--app-read-post-size']), this.appLayout.windowWidth);
            return { ...vars, '--poem-editor-scale': size / this.poemFontSize };
        },
        isSeriesComposeLayout() {
            return this.publishMode === 'poem' && this.isSeries;
        },
        sideToolbarLayoutVariant() {
            return this.isSeriesComposeLayout ? 'series-compose' : 'default';
        },
        highlightSelectionLines() {
            // 组诗：拼所有段落
            if (this.isSeries && Array.isArray(this.seriesBlocks)) {
                return this.seriesBlocks
                    .map(b => (b.content || '').split(/\r?\n/))
                    .flat();
            }
            // 讨论模式：拼正文/引用
            if (this.publishMode === 'discussion') {
                return (this.blocks || []).map(b => b.text || '').join('\n').split(/\r?\n/);
            }
            // 普通/诗歌：直接正文
            return (this.content || '').split(/\r?\n/);
        },
        splitContentLines() {
            // 高光模式来源：组诗取首段，讨论取首个正文块，其余取content
            let source = '';
            if (this.isSeries && Array.isArray(this.seriesBlocks) && this.seriesBlocks.length > 0) {
                source = this.seriesBlocks[0].content || '';
            } else if (this.publishMode === 'discussion') {
                source = (this.blocks.find(b => b.type === 'content') || { text: '' }).text;
            } else {
                source = this.content || '';
            }
            return source.split(/\r?\n/);
        },
        placeholderText() {
            if (this.publishMode === 'normal') {
                return '此刻你想要分享...\n分享诗歌请在右边切换发布模式';
            } else if (this.publishMode === 'poem' && this.isOriginal) {
                return '在这里写下你的原创诗歌~';
            } else if (this.publishMode === 'poem' && !this.isOriginal) {
                return '在这里分享你喜欢的诗歌~\n分享原创诗歌请在右边切换发布模式';
            } else if (this.publishMode === 'discussion') {
                return '在这里说说你想要讨论的吧~';
            }
            return '此刻你想要分享...';
        },
        // 将正文拆分为段（空行分隔）以支持内容/引用交错
        contentBlocks() {
            return this.blocks.filter(b => b.type === 'content').map(b => b.text).filter(t => t && t.trim());
        },
        // 多段引用：每段拆成句子行
        discussionSentencesBlocks() {
            return this.blocks
                .filter(b => b.type === 'quote')
                .map(block =>
                    (block.text || '')
                        .split(/\r?\n/)
                        .map(line => line.trim())
                        .filter(Boolean)
                );
        },
        // 扁平化引用句
        discussionSentences() {
            return this.discussionSentencesBlocks.flat();
        },
        // 是否有任意内容
        hasAnyContent() {
            return hasAnyContentFn({
                content: this.content,
                blocks: this.blocks,
                seriesBlocks: this.seriesBlocks,
                publishMode: this.publishMode,
                isSeries: this.isSeries
            });
        }
    },
    watch: {
        publishMode: {
            handler(newVal, oldVal) {
                this.updatePlaceholder();
                
                // 讨论模式：显示提示并5秒后淡出
                if (newVal === 'discussion') {
                    // 清除之前的定时器
                    if (this.discussionHelperTimer) {
                        clearTimeout(this.discussionHelperTimer);
                    }
                    // 显示提示
                    this.setData({ showDiscussionHelper: true });
                    // 5秒后开始淡出
                    this.discussionHelperTimer = setTimeout(() => {
                        this.setData({ showDiscussionHelper: false });
                    }, 5000);
                } else {
                    // 非讨论模式：立即隐藏提示
                    if (this.discussionHelperTimer) {
                        clearTimeout(this.discussionHelperTimer);
                        this.discussionHelperTimer = null;
                    }
                    this.setData({ showDiscussionHelper: false });
                }
            },
            immediate: true
        },
        isOriginal: {
            handler(newVal, oldVal) {
                this.updatePlaceholder();
            },
            immediate: true
        }
    },
    async onLoad(options) {
        options = options || {};
        
        // 使用新的登录检查工具
        const isLoggedIn = await checkLoginOrPrompt({
            content: '发帖前请先登录',
            isCurrent: () => !this._editorDisposed,
            onConfirm: () => { this._openingLogin = true; },
            onCancel: () => {
                uni.navigateBack();
            }
        });
        
        if (!isLoggedIn || this._editorDisposed) {
            return;
        }

        this.setData({
            selectedBackgroundColor: this.selectedBackgroundColor || '#a4c4bd',
            selectedTextColor: this.selectedTextColor || '#333333',
            selectedColorCombination: this.selectedColorCombination || { backgroundColor: '#a4c4bd', textColor: '#333333' },
            showColorPicker: false,
            colorPickerStep: 'palette',
            selectedPalette: null,
            highlightSentence: this.highlightSentence || ''
        });

        this.loadAllExistingTags();

        const activityId = typeof options.activityId === 'string' ? options.activityId.trim() : '';
        let activityTitle = '';
        if (typeof options.activityTitle === 'string') {
            try {
                activityTitle = decodeURIComponent(options.activityTitle);
            } catch (error) {
                activityTitle = options.activityTitle;
            }
        }
        const fromAdminActivity = options.fromAdminActivity === '1' || options.fromAdminActivity === 'true';
        const isActivityMode = !!activityId;

        if (isActivityMode) {
            this.setData({
                isActivityMode: true,
                activityId,
                activityTitle: activityTitle || '',
                fromAdminActivity,
                joinActivityEnabled: false,
                joinedActivityId: '',
                joinedActivityTitle: '',
                publishMode: 'normal',
                isOriginal: false,
                isDiscussion: false,
                isSeries: false,
                showModeSelector: false,
                formatPainter: null,
                maxImageCount: 9
            });
        }

        let restoredDraft = false;

        if (options.mode === 'edit' && options.postId) {
            this.setData({
                isEditMode: true,
                editingPostId: options.postId
            });
            this.loadPostForEdit(options.postId);
        } else if (options.mode === 'edit') {
            restoredDraft = this.loadEditingDraft();
        } else {
            restoredDraft = this.loadDraft({
                isActivityMode,
                activityId
            });
        }

        const joinActivityId = decodeParamSafe(options.joinActivityId).trim();
        const societyCallId = decodeParamSafe(options.societyCallId).trim();
        if (societyCallId && !isActivityMode && options.mode !== 'edit') {
            this.onModeSelect({ mode: 'poem', isOriginal: true });
            this.setData({ societyCallId, joinActivityEnabled: false, joinedActivityId: '', joinedActivityTitle: '' });
        } else if (joinActivityId && !isActivityMode && options.mode !== 'edit') {
            // 显式投稿入口优先于草稿类型和上次参加的活动。
            this.setData({
                joinActivityEnabled: true,
                joinedActivityId: joinActivityId,
                joinedActivityTitle: decodeParamSafe(options.joinActivityTitle)
            });
            this.onModeSelect({ mode: 'poem', isOriginal: true });
        } else if (!isActivityMode && !(options.mode === 'edit' && options.postId) && !restoredDraft) {
            if (options.practice === '1') this.onModeSelect({ mode: 'poem', isOriginal: true });
            else this.setDefaultPublishMode();
        } else {
            this.updatePlaceholder();
            this.checkCanPublish();
        }

        this.preventPageScroll();
        if (options.practice === '1') {
            this.openPractice();
            advanceGuide('practice');
        } else if (!restoredDraft && !options.mode && !activityId && !joinActivityId && !societyCallId) {
            this._canOfferPractice = true;
            this.offerPractice();
        }
    },

    onShow: function () {
        // 登录成功会切换到首页，取消登录返回时退出尚未初始化的编辑页。
        if (this._openingLogin) {
            this._openingLogin = false;
            uni.navigateBack();
            return;
        }
        const mode = applyThemeMode(getThemeMode());
        this.appThemeMode = mode;
        // #ifdef APP-PLUS
        if (typeof plus !== 'undefined' && plus.os.name === 'Android' && !this._composeKeyboardListener) {
            // 键盘会压缩可视区，隐藏底部按钮栏以给编辑器留出空间。
            this._composeKeyboardListener = ({ height }) => {
                this.isKeyboardVisible = height > 0;
            };
            uni.onKeyboardHeightChange(this._composeKeyboardListener);
        }
        // #endif
        // 每次显示页面时都确保页面不会滚动
        this.preventPageScroll();
    },
    onUnload: function () {
        this._editorDisposed = true;
        this.stopComposeKeyboardListener();
        // 清除讨论模式提示定时器
        if (this.discussionHelperTimer) {
            clearTimeout(this.discussionHelperTimer);
            this.discussionHelperTimer = null;
        }
        
        // 只有真正退出发布页时提示保存草稿（已发布的不提示）
        if (!this.practicing && !this.isPublished && !this.discardWorkingDraftOnExit && this.hasContent()) {
            // 在onUnload中不调用exitWithOptionalSave，避免无限递归
            // 直接清除草稿即可
            try {
                this.flushWorkingDraft && this.flushWorkingDraft();
            } catch (e) {
                console.error('清除草稿失败:', e);
            }
        }
    },
    onHide: function () {
        this.stopComposeKeyboardListener();
        // 其它情况不再提示，仅重置临时隐藏标志
        if (!this.practicing && !this.isPublished && !this.discardWorkingDraftOnExit) {
            this.flushWorkingDraft && this.flushWorkingDraft();
        }
        this.setData({ isTemporaryHide: false });
    },
    // App/H5：拦截物理返回，优先弹出草稿提示
    onBackPress: function (event = {}) {
        if (this.practicing) {
            this.practicing = false;
            return true;
        }
        // 已处理草稿选择的主动返回不能再被尚未卸载的弹窗拦截。
        if (event.from === 'navigateBack' && this.isNavigating) return false;
        if (event.appOverlayHandled || dismissCurrentOverlay()) return true;
        if (this.isNavigating) {
            return false; // 如果正在导航，允许默认返回行为
        }
        if (!this.isPublished && this.hasContent()) {
            this.exitWithOptionalSave();
            return true; // 阻止默认返回行为，因为我们会在exitWithOptionalSave中处理
        }
        return false; // 允许默认返回行为
    },
    methods: {
        openPractice() {
            uni.hideKeyboard();
            this.practiceInvite = false;
            this.practicing = true;
        },
        async offerPractice() {
            if (!this._canOfferPractice || this.publishMode !== 'poem' || !this.isOriginal) return;
            this._canOfferPractice = false;
            if (!['write', 'invite'].includes(guideStage())) return;
            const stage = await advanceGuide('practice');
            if (this.publishMode !== 'poem' || !this.isOriginal) return;
            if (stage === 'write' && !this.hasContent()) this.openPractice();
            else if (stage) this.practiceInvite = true;
        },
        stopComposeKeyboardListener() {
            // #ifdef APP-PLUS
            if (!this._composeKeyboardListener) return;
            uni.offKeyboardHeightChange(this._composeKeyboardListener);
            this._composeKeyboardListener = null;
            this.isKeyboardVisible = false;
            // #endif
        },

        // 更新placeholder文字
        updatePlaceholder() {
            this.setData({
                currentPlaceholder: computePlaceholder(this.publishMode, this.isOriginal)
            });
        },

        // 页面点击事件 - 点击外部区域退出键盘
        onPageTap() {
            uni.hideKeyboard();
            this.closeDiscussionInsertMenu();
        },

        // 空函数，用于阻止事件冒泡
        noop() {},

        buildDefaultBlocks(draftData = {}) {
            if (Array.isArray(draftData.blocks) && draftData.blocks.length > 0) {
                return draftData.blocks;
            }

            const groups = draftData.sentenceGroups || draftData.discussionSentences;
            if (Array.isArray(groups) && groups.length) {
                const blocks = [];
                for (const group of groups) {
                    if ((group.sentences || []).some(line => line.trim())) blocks.push({ type: 'quote', text: group.sentences.join('\n'), poemTextStyles: group.sentenceTextStyles || [], poemFontSize: group.poemFontSize || draftData.poemFontSize || 14 });
                    if ((group.comment || '').trim()) blocks.push({ type: 'content', text: group.comment, poemTextStyles: group.commentTextStyles || [], poemFontSize: group.poemFontSize || draftData.poemFontSize || 14 });
                }
                if (!blocks.some(block => block.type === 'content')) blocks.unshift({ type: 'content', text: '' });
                return blocks;
            }

            const quoteBlocks = Array.isArray(draftData.discussionQuoteBlocks)
                ? draftData.discussionQuoteBlocks.map(text => ({ type: 'quote', text: text || '' }))
                : ((draftData.discussionQuoteText || '').trim()
                    ? [{ type: 'quote', text: draftData.discussionQuoteText }]
                    : []);

            return [
                { type: 'content', text: draftData.content || '', poemTextStyles: draftData.poemTextStyles || [], poemFontSize: draftData.poemFontSize || 14 },
                ...quoteBlocks
            ];
        },

        buildDefaultSeriesBlocks(draftData = {}) {
            if (Array.isArray(draftData.seriesBlocks) && draftData.seriesBlocks.length > 0) {
                return draftData.seriesBlocks.map(block => ({
                    ...block,
                    id: block.id || `series-${Date.now()}-${Math.random()}`,
                    subtitle: block.subtitle || '',
                    content: block.content || '',
                    highlightSentence: block.highlightSentence || '',
                    highlightLines: Array.isArray(block.highlightLines) ? block.highlightLines : []
                }));
            }

            return [{
                id: `series-${Date.now()}`,
                subtitle: '',
                content: draftData.content || '',
                highlightSentence: draftData.highlightSentence || '',
                highlightLines: Array.isArray(draftData.highlightLines) ? draftData.highlightLines : []
            }];
        },

        buildWorkingDraftData() {
            return {
                version: 1,
                draftSessionId: this.draftSessionId,
                draftRevision: this.draftRevision,
                title: this.title || '',
                content: this.content || '',
                imageList: Array.isArray(this.imageList) ? this.imageList : [],
                publishMode: this.publishMode || 'normal',
                poemVisibility: this.poemVisibility,
                isOriginal: !!this.isOriginal,
                ...getCreationFields(this),
                signatureLayout: this.signatureLayout || null,
                ...getPoemTypographyFields(this),
                isDiscussion: !!this.isDiscussion,
                isSeries: !!this.isSeries,
                seriesBlocks: Array.isArray(this.seriesBlocks) ? this.seriesBlocks : [],
                selectedTags: Array.isArray(this.selectedTags) ? this.selectedTags : [],
                customTag: this.customTag || '',
                author: this.author || '',
                selectedBackgroundColor: this.selectedBackgroundColor || '#a4c4bd',
                selectedTextColor: this.selectedTextColor || '#333333',
                selectedColorCombination: this.selectedColorCombination || {
                    backgroundColor: this.selectedBackgroundColor || '#a4c4bd',
                    textColor: this.selectedTextColor || '#333333'
                },
                blocks: Array.isArray(this.blocks) ? this.blocks : [],
                highlightLines: Array.isArray(this.highlightLines) ? this.highlightLines : [],
                highlightSentence: this.highlightSentence || '',
                highlightSelectedLineIndices: Array.isArray(this.highlightSelectedLineIndices) ? this.highlightSelectedLineIndices : [],
                joinActivityEnabled: !!this.joinActivityEnabled,
                joinedActivityId: this.joinedActivityId || '',
                joinedActivityTitle: this.joinedActivityTitle || '',
                isActivityMode: !!this.isActivityMode,
                activityId: this.activityId || '',
                activityTitle: this.activityTitle || '',
                fromAdminActivity: !!this.fromAdminActivity,
                isEditMode: !!this.isEditMode,
                editingPostId: this.editingPostId || '',
                maxImageCount: this.maxImageCount,
                updatedAt: Date.now(),
                saveTime: Date.now()
            };
        },

        setPoemVertical(vertical) {
            this.poemVertical = vertical;
            this.scheduleWorkingDraftSave();
        },

        onPoemTextChange(value) {
            const blocks = (this.blocks || []).slice();
            const index = blocks.findIndex(block => block.type === 'content');
            const block = { type: 'content', text: value.content, poemTextStyles: value.poemTextStyles, poemFontSize: this.poemFontSize };
            if (index >= 0) blocks[index] = { ...blocks[index], ...block };
            else blocks.unshift(block);
            this.setData({ content: value.content, poemTextStyles: value.poemTextStyles, blocks });
            this.checkCanPublish();
            this.scheduleWorkingDraftSave();
        },

        onSeriesPoemTextChange(index, value) {
            seriesContentInput(this, index, value.content, value.poemTextStyles);
        },

        onDiscussionTextChange(index, value) {
            discussionOnBlockInput(this, index, value.content, value.poemTextStyles);
        },

        hasWorkingDraftState(draftData = {}) {
            return hasDraftContent(draftData);
        },

        syncWorkingDraftSession(draftData = this.buildWorkingDraftData()) {
            const { draftSessionId, draftRevision, updatedAt, saveTime, ...state } = draftData;
            const stateKey = JSON.stringify(state);
            if (this._workingDraftStateKey && this._workingDraftStateKey !== stateKey) {
                this.draftRevision += 1;
            }
            this._workingDraftStateKey = stateKey;
            return this.draftSessionId;
        },

        getStoredWorkingDraft(matchOptions = {}) {
            try {
                const draftData = uni.getStorageSync(WORKING_DRAFT_KEY);
                if (!draftData || typeof draftData !== 'object') {
                    return null;
                }

                const savedAt = Number(draftData.updatedAt || draftData.saveTime || 0);
                if (savedAt && Date.now() - savedAt > WORKING_DRAFT_EXPIRE_MS) {
                    uni.removeStorageSync(WORKING_DRAFT_KEY);
                    return null;
                }

                if (matchOptions.mode === 'create' && draftData.isEditMode) {
                    return null;
                }

                if (matchOptions.isEditMode) {
                    if (!draftData.isEditMode) {
                        return null;
                    }
                    if (matchOptions.editingPostId && draftData.editingPostId !== matchOptions.editingPostId) {
                        return null;
                    }
                }

                if (matchOptions.isActivityMode === true) {
                    if (!draftData.isActivityMode) {
                        return null;
                    }
                    if (matchOptions.activityId && draftData.activityId && draftData.activityId !== matchOptions.activityId) {
                        return null;
                    }
                }

                if (matchOptions.isActivityMode === false && draftData.isActivityMode) {
                    return null;
                }

                return draftData;
            } catch (error) {
                console.error('读取工作草稿失败:', error);
                return null;
            }
        },

        saveWorkingDraft({ silent = true } = {}) {
            if (this.draftStateRestoring || this.isPublished || this.discardWorkingDraftOnExit) {
                return false;
            }

            const draftData = this.buildWorkingDraftData();
            this.syncWorkingDraftSession(draftData);
            draftData.draftRevision = this.draftRevision;
            if (!this.hasWorkingDraftState(draftData)) {
                try {
                    uni.removeStorageSync(WORKING_DRAFT_KEY);
                } catch (_) {}
                return false;
            }

            try {
                uni.setStorageSync(WORKING_DRAFT_KEY, draftData);
                if (!silent) {
                    uni.showToast({ title: '已自动保存', icon: 'success' });
                }
                return true;
            } catch (error) {
                console.error('保存工作草稿失败:', error);
                return false;
            }
        },

        scheduleWorkingDraftSave() {
            if (this.draftStateRestoring || this.isPublished || this.discardWorkingDraftOnExit) {
                return;
            }
            if (this.workingDraftSaveTimer) {
                clearTimeout(this.workingDraftSaveTimer);
            }
            this.workingDraftSaveTimer = setTimeout(() => {
                this.workingDraftSaveTimer = null;
                this.saveWorkingDraft({ silent: true });
            }, WORKING_DRAFT_SAVE_DELAY);
        },

        flushWorkingDraft() {
            if (this.workingDraftSaveTimer) {
                clearTimeout(this.workingDraftSaveTimer);
                this.workingDraftSaveTimer = null;
            }
            return this.saveWorkingDraft({ silent: true });
        },

        restoreDraftState(draftData, { removeEditingDraft = false } = {}) {
            if (!draftData) return false;

            const publishMode = draftData.publishMode || 'normal';
            const isSeries = !!draftData.isSeries;
            const blocks = this.buildDefaultBlocks(draftData);
            const seriesBlocks = this.buildDefaultSeriesBlocks(draftData);
            const discussionFirstContent = (blocks.find(block => block.type === 'content') || {}).text || '';
            const mergedSeriesContent = seriesBlocksToContent(seriesBlocks);
            const content = publishMode === 'discussion'
                ? (draftData.content || discussionFirstContent)
                : (isSeries ? (draftData.content || mergedSeriesContent) : (draftData.content || ''));

            this.draftStateRestoring = true;
            this.setData({
                draftSessionId: draftData.draftSessionId || this.draftSessionId,
                draftRevision: Number(draftData.draftRevision || 0),
                title: draftData.title || '',
                content,
                imageList: Array.isArray(draftData.imageList) ? draftData.imageList : [],
                publishMode,
                poemVisibility: draftData.poemVisibility || null,
                isOriginal: !!draftData.isOriginal,
                ...getCreationFields(draftData),
                signatureLayout: draftData.signatureLayout || null,
                ...getPoemTypographyFields(draftData),
                isDiscussion: publishMode === 'discussion',
                isSeries,
                seriesBlocks,
                selectedTags: Array.isArray(draftData.selectedTags) ? draftData.selectedTags : [],
                customTag: draftData.customTag || '',
                author: draftData.author || '',
                selectedBackgroundColor: draftData.selectedBackgroundColor || '#a4c4bd',
                selectedTextColor: draftData.selectedTextColor || '#333333',
                selectedColorCombination: draftData.selectedColorCombination || {
                    backgroundColor: draftData.selectedBackgroundColor || '#a4c4bd',
                    textColor: draftData.selectedTextColor || '#333333'
                },
                blocks,
                highlightLines: Array.isArray(draftData.highlightLines) ? draftData.highlightLines : [],
                highlightSentence: draftData.highlightSentence || '',
                highlightSelectedLineIndices: Array.isArray(draftData.highlightSelectedLineIndices) ? draftData.highlightSelectedLineIndices : [],
                joinActivityEnabled: !!draftData.joinActivityEnabled,
                joinedActivityId: draftData.joinedActivityId || '',
                joinedActivityTitle: draftData.joinedActivityTitle || '',
                isActivityMode: !!draftData.isActivityMode,
                activityId: draftData.activityId || '',
                activityTitle: draftData.activityTitle || '',
                fromAdminActivity: !!draftData.fromAdminActivity,
                isEditMode: !!draftData.isEditMode,
                editingPostId: draftData.editingPostId || '',
                maxImageCount: draftData.maxImageCount || (publishMode === 'poem' ? 1 : 9)
            });
            this.draftStateRestoring = false;
            // 恢复未改动的内容延续原版本，迟到的发布结果仍能正确结束这份草稿。
            this._workingDraftStateKey = null;
            this.syncWorkingDraftSession();

            this.updatePlaceholder();
            this.checkCanPublish();

            if (removeEditingDraft) {
                try {
                    uni.removeStorageSync('editing_draft');
                } catch (_) {}
            }

            return true;
        },

        // 检查是否有内容
        hasContent() {
            return hasDraftContent(this);
        },

        // 讨论模式：生成句子组数据（内容/引用交错）
        buildDiscussionSentenceGroups() {
            if (this.publishMode !== 'discussion') return [];
            return discussionBuildGroups(this.blocks, this.content);
        },

        // 根据来源页面设置默认发布模式
        setDefaultPublishMode: function() {
            if (this.isActivityMode) {
                return;
            }
            const pages = getCurrentPages();
            if (pages.length > 1) {
                const prevPage = pages[pages.length - 2];
                const prevRoute = prevPage.route;
                
                if (prevRoute === 'pages/poem-square/poem-square') {
                    // 诗歌页沿用当前浏览模式设置原创属性
                    this.setData({
                        publishMode: 'poem',
                        isOriginal: (prevPage.$vm || prevPage).poemMode !== 'reading',
                        maxImageCount: 1,
                        imageList: this.imageList.length > 1 ? [this.imageList[0]] : this.imageList // 限制图片数量
                    });
                } else if (prevRoute === 'pages/mountain/mountain') {
                    // 从mountain进入，设置为非原创诗歌模式
                    this.setData({
                        publishMode: 'poem',
                        isOriginal: false,
                        maxImageCount: 1,
                        imageList: this.imageList.length > 1 ? [this.imageList[0]] : this.imageList // 限制图片数量
                    });
                }
                // 从其他页面进入时，保持草稿中的设置或默认设置
            }
        },
        // 加载所有已有标签
        async loadAllExistingTags() {
            try {
                const tags = await getAllTags(this);
                this.allExistingTags = tags;
            } catch (err) {
                console.error('Failed to load all existing tags:', err);
            }
        },
        // 加载帖子数据用于编辑
        loadPostForEdit: function (postId) {
            uni.showLoading({ title: '加载中...' });
            
            getPostDetail(postId, { context: this, injectOpenId: false })
                .then(async (detail) => {
                    if (detail && detail.post) {
                        const post = detail.post;
                        console.log('【Add】加载到的帖子数据:', post);
                        
                        // 处理图片：将fileID转换为本地预览URL
                        const imageList = [];
                        if (post.imageUrls && post.imageUrls.length > 0) {
                            try {
                                // 在转换之前保存原始的fileID（如果存在）
                                const originalImageUrls = post.imageUrls.map(url => 
                                    typeof url === 'string' && url.startsWith('cloud://') ? url : null
                                );
                                const originalOriginalImageUrls = post.originalImageUrls ? 
                                    post.originalImageUrls.map(url => 
                                        typeof url === 'string' && url.startsWith('cloud://') ? url : null
                                    ) : null;
                                
                                // 使用hydrate-temp-urls工具将fileID转换为临时URL（用于预览）
                                await hydrateTempUrls([post]);
                                
                                // 将图片URL添加到imageList（编辑模式下保存原始fileID用于提交）
                                for (let i = 0; i < post.imageUrls.length; i++) {
                                    // 优先使用原始fileID，如果没有则使用转换后的URL
                                    const originalFileID = originalImageUrls[i];
                                    const originalOriginalFileID = originalOriginalImageUrls && originalOriginalImageUrls[i];
                                    
                                    imageList.push({
                                        previewUrl: post.imageUrls[i], // 用于预览的临时URL
                                        compressedPath: originalFileID || post.imageUrls[i], // 编辑模式下使用原始fileID
                                        originalPath: originalOriginalFileID || (post.originalImageUrls && post.originalImageUrls[i]) || post.imageUrls[i],
                                        needCompression: false, // 编辑模式下不需要压缩
                                        isFromEdit: true, // 标记来自编辑模式
                                        originalFileID: originalFileID, // 保存原始fileID
                                        originalOriginalFileID: originalOriginalFileID // 保存原始原图fileID
                                    });
                                }
                            } catch (err) {
                                console.error('【Add】处理图片URL失败:', err);
                            }
                        }
                        
                        // 处理高光句
                        let highlightLines = [];
                        let highlightSelectedLineIndices = [];
                        if (post.highlightLines && Array.isArray(post.highlightLines) && post.highlightLines.length > 0) {
                            highlightLines = post.highlightLines;
                            // 如果content存在，尝试找到高光行的索引
                            if (post.content) {
                                const lines = post.content.split(/\r?\n/);
                                highlightSelectedLineIndices = highlightLines.map(hl => {
                                    const index = lines.findIndex(line => line.trim() === hl.trim());
                                    return index >= 0 ? index : -1;
                                }).filter(idx => idx >= 0);
                            }
                        } else if (post.highlightSentence) {
                            // 兼容旧版本的高光句字段
                            highlightLines = [post.highlightSentence];
                            if (post.content) {
                                const lines = post.content.split(/\r?\n/);
                                const index = lines.findIndex(line => line.trim() === post.highlightSentence.trim());
                                if (index >= 0) {
                                    highlightSelectedLineIndices = [index];
                                }
                            }
                        }
                        
                        // 设置编辑数据
                        const isOfficialActivityPost = !!(post.isActivityPost && post.activityId);
                        const officialActivityTitle = post.activityTitleSnapshot || '';
                        const joinedActivityId = post.joinedActivityId || '';
                        const joinedActivityTitle = post.joinedActivityTitleSnapshot || '';

                        const isPoemPost = post.isPoem === true || post.publishMode === 'poem' || post.isSeries === true;
                        const editPublishMode = isPoemPost ? 'poem' : (post.isDiscussion ? 'discussion' : 'normal');
                        const editBlocks = this.buildDefaultBlocks(post);
                        const firstBody = editBlocks.find(block => block.type === 'content');

                        this.setData({
                            content: editPublishMode === 'discussion' ? firstBody.text : (post.content || ''),
                            blocks: editBlocks,
                            title: post.title || '',
                            author: post.author || '',
                            selectedTags: post.tags || [],
                            selectedBackgroundColor: post.backgroundColor || '#a4c4bd',
                            selectedTextColor: post.textColor || '#333333',
                            selectedColorCombination: post.backgroundColor && post.textColor ? {
                                backgroundColor: post.backgroundColor,
                                textColor: post.textColor
                            } : { backgroundColor: '#a4c4bd', textColor: '#333333' },
                            highlightLines: highlightLines,
                            highlightSelectedLineIndices: highlightSelectedLineIndices,
                            highlightSentence: highlightLines[0] || '',
                            imageList: imageList,
                            publishMode: editPublishMode,
                            isOriginal: post.isOriginal || false,
                            ...getCreationFields(post),
                            // 详情返回的是作者当前的展示布局，仅供预览。旧草稿仍可恢复原有的单篇设置。
                            signatureLayout: null,
                            ...getPoemTypographyFields(post),
                            maxImageCount: isPoemPost ? 1 : 9,
                            editingPost: post,
                            isActivityMode: isOfficialActivityPost,
                            activityId: isOfficialActivityPost ? (post.activityId || '') : '',
                            activityTitle: isOfficialActivityPost ? officialActivityTitle : '',
                            fromAdminActivity: isOfficialActivityPost,
                            joinActivityEnabled: !isOfficialActivityPost && !!joinedActivityId,
                            joinedActivityId: isOfficialActivityPost ? '' : joinedActivityId,
                            joinedActivityTitle: isOfficialActivityPost ? '' : joinedActivityTitle
                        });
                        const editWorkingDraft = this.getStoredWorkingDraft({
                            isEditMode: true,
                            editingPostId: postId
                        });
                        if (editWorkingDraft) {
                            this.restoreDraftState({
                                ...editWorkingDraft,
                                isEditMode: true,
                                editingPostId: postId
                            });
                        }
                        
                        // 更新发布模式相关的placeholder
                        this.updatePlaceholder();
                        
                        // 检查是否可以发布
                        this.checkCanPublish();
                        
                        uni.hideLoading();
                    } else {
                        throw new Error('帖子不存在');
                    }
                })
                .catch((err) => {
                    console.error('【Add】加载帖子失败:', err);
                    uni.hideLoading();
                    uni.showToast({
                        title: '加载失败',
                        icon: 'none'
                    });
                    setTimeout(() => {
                        uni.navigateBack();
                    }, 1500);
                });
        },

        // 退出前提示是否保存草稿并自动返回
        exitWithOptionalSave: function () {
            if ( !this.hasContent()) { 
                this.setData({ isNavigating: true });
                try { uni.navigateBack(); } catch (e) {} 
                return; 
            } 
            uni.showModal({
                title: '保存草稿',
                content: '检测到你有未完成的内容，是否保存为草稿？',
                confirmText: '保存',
                cancelText: '不保存',
                success: (res) => {
                    this.setData({ isNavigating: true });
                    if (res.confirm) {
                        this.setData({ discardWorkingDraftOnExit: false });
                        try {
                            const p = this.saveDraft && this.saveDraft();
                            if (p && typeof p.finally === 'function') {
                                p.then((saved) => {
                                    if (saved === true) {
                                        this.setData({ discardWorkingDraftOnExit: true });
                                        this.clearDraft({ resetForm: true });
                                    }
                                }).finally(() => { try { uni.navigateBack(); } catch (e) {} });
                            } else {
                                setTimeout(() => { try { uni.navigateBack(); } catch (e) {} }, 500);
                            }
                        } catch (_) { try { uni.navigateBack(); } catch (e) {} }
                    } else {
                        this.setData({ discardWorkingDraftOnExit: true });
                        try { this.clearDraft && this.clearDraft({ resetForm: true }); } catch (_) {}
                        try { uni.navigateBack(); } catch (e) {}
                    }
                }
            });
        },
        // 兼容性文件上传方法
        uploadFile(cloudPath, filePath) {
            return imagesUploadFile(this, cloudPath, filePath);
        },

        // 通过云函数上传文件（解决H5环境multipart/form-data问题）
        uploadFileViaCloudFunction(cloudPath, filePath, retryCount = 0) {
            return imagesUploadFileViaCF(this, cloudPath, filePath, retryCount);
        },

        preventPageScroll: function () {
            // 尝试禁用页面滚动
            try {
                uni.pageScrollTo({
                    scrollTop: 0,
                    duration: 0
                });
            } catch (e) {
                console.log('CatchClause', e);
                console.log('CatchClause', e);
                console.log('preventPageScroll error:', e);
            }
        },

  
        onContentInput: function (event) {
            const { value } = event.detail;
            // 将第一个正文块同步为主要正文，保持高光模式兼容
            const blocks = (this.blocks || []).slice();
            const firstContentIndex = blocks.findIndex(b => b.type === 'content');
            if (firstContentIndex >= 0) {
                blocks[firstContentIndex] = { ...blocks[firstContentIndex], text: value };
            } else {
                blocks.unshift({ type: 'content', text: value });
            }
            this.setData({
                content: value,
                blocks
            });
            this.checkCanPublish();
            this.scheduleWorkingDraftSave();
        },

        onTitleInput(event) {
            this.setData({
                title: event.detail.value || ''
            });
            this.scheduleWorkingDraftSave();
        },

        onAuthorInput(event) {
            this.setData({
                author: event.detail.value || ''
            });
            this.scheduleWorkingDraftSave();
        },

        onContainerTap: function (event) {
            // 点击空白区域退出输入法，但不要立即隐藏，给textarea一点时间
            console.log('容器被点击，准备隐藏键盘');
            setTimeout(() => {
                uni.hideKeyboard();
            }, 100);
        },

        onTextareaTap: function (event) {
            // 确保输入框能正常获取焦点
            console.log('textarea被点击，应该获取焦点');
        },

  
        // 检查是否可以发布
        checkCanPublish: function () {
            const publishData = {
                content: this.content,
                images: this.imageList,
                publishMode: this.publishMode,
                isOriginal: this.isOriginal,
                author: this.author,
                isSeries: this.isSeries,
                seriesBlocks: this.seriesBlocks
            };

            // 讨论模式下允许“只引用无正文”，用引用拼接作为验证内容
            if (this.publishMode === 'discussion') {
                const groups = buildDiscussionSentenceGroups(this.blocks, this.content);
                publishData.content = mergeDiscussionContent(groups, this.content);
            }
            // 组诗模式：合并段落作为验证内容
            if (this.isSeries) {
                publishData.content = seriesBlocksToContent(this.seriesBlocks);
            }

            const canPublishValue = canPublish(publishData);
            this.setData({
                canPublish: canPublishValue
            });
        },

        // 切换发布模式
        switchMode: function () {
            if (this.societyCallId) return;
            if (this.isActivityMode) {
                uni.showToast({
                    title: 'Activity mode locked',
                    icon: 'none'
                });
                return;
            }
            this.setData({
                showModeSelector: !this.showModeSelector,
                showTagSelector: false // ???????????
            });
        },
        // ???????
        toggleSeriesMode() {
            if (this.isActivityMode) {
                uni.showToast({
                    title: 'Activity mode locked',
                    icon: 'none'
                });
                return;
            }
            seriesToggleMode(this);
        },

        // 打开/关闭引用句悬浮窗（讨论模式）
        toggleQuotePopup() {},
        closeQuotePopup() {},
        addBlock(afterIndex, type) {
            this.closeDiscussionInsertMenu();
            this.setData({ discussionScrollTarget: '' });
            discussionAddBlock(this, afterIndex, type);
            this.$nextTick(() => {
                this.setData({ discussionScrollTarget: `discussion-block-${afterIndex + 1}` });
            });
        },
        addDiscussionQuoteBlock() {
            this.addBlock(this.blocks.length - 1, 'quote');
        },
        removeBlock(idx) {
            this.closeDiscussionInsertMenu();
            discussionRemoveBlock(this, idx);
        },
        moveBlock(idx, direction) {
            this.closeDiscussionInsertMenu();
            discussionMoveBlock(this, idx, direction);
        },
        toggleDiscussionInsertMenu(idx) {
            this.setData({
                discussionInsertMenuIndex: this.discussionInsertMenuIndex === idx ? -1 : idx
            });
        },
        closeDiscussionInsertMenu() {
            if (this.discussionInsertMenuIndex !== -1) {
                this.setData({ discussionInsertMenuIndex: -1 });
            }
        },
        addDiscussionBlockFromMenu(type) {
            const afterIndex = this.discussionInsertMenuIndex;
            if (afterIndex < 0) return;
            this.addBlock(afterIndex, type);
        },
        confirmRemoveDiscussionBlock(idx) {
            const block = (this.blocks || [])[idx] || {};
            if ((this.blocks || []).length === 1 && block.type === 'content') {
                return;
            }
            this.closeDiscussionInsertMenu();
            uni.showModal({
                title: '确认删除',
                content: '确定要删除这个段落吗？',
                confirmText: '删除',
                cancelText: '取消',
                success: (res) => {
                    if (res.confirm) {
                        this.removeBlock(idx);
                    }
                }
            });
        },
        getDiscussionBlockLabel(block, idx) {
            const type = block && block.type === 'quote' ? 'quote' : 'content';
            const count = (this.blocks || [])
                .slice(0, idx + 1)
                .filter(item => (item && item.type === 'quote' ? 'quote' : 'content') === type)
                .length;
            return `${type === 'quote' ? '引用段' : '正文段'} ${count}`;
        },
        // 组诗：同步段落列表并更新高光
        syncSeriesBlocks(blocks, manualSeriesHighlights = null) {
            seriesSync(this, blocks, manualSeriesHighlights);
        },
        addSeriesBlock(afterIndex = -1) {
            seriesAddBlock(this, afterIndex);
        },
        confirmRemoveSeriesBlock(idx) {
            uni.showModal({
                title: '确认删除',
                content: '确定要删除这个段落吗？',
                confirmText: '删除',
                cancelText: '取消',
                success: (res) => {
                    if (res.confirm) {
                        this.removeSeriesBlock(idx);
                    }
                }
            });
        },
        removeSeriesBlock(idx) {
            seriesRemoveBlock(this, idx);
        },
        moveSeriesBlock(idx, direction) {
            seriesMoveBlock(this, idx, direction);
        },
        onSeriesSubtitleInput(idx, e) {
            seriesSubtitleInput(this, idx, e.detail.value);
        },
        onSeriesContentInput(idx, e) {
            seriesContentInput(this, idx, e.detail.value);
        },
        onQuoteBlockInput(idx, e) {
            discussionOnQuoteBlockInput(this, idx, e.detail.value);
        },
        onBlockInput(idx, e) {
            discussionOnBlockInput(this, idx, e.detail.value);
        },

        // 选择发布模式（组件事件处理）
        onModeSelect: function ({ mode, isOriginal }) {
            if (this.societyCallId && (mode !== 'poem' || isOriginal !== true)) {
                this.setData({ showModeSelector: false });
                return;
            }
            if (this.isActivityMode) {
                uni.showToast({
                    title: 'Activity mode locked',
                    icon: 'none'
                });
                this.setData({ showModeSelector: false });
                return;
            }
            // 设置讨论模式标志
            const isDiscussion = mode === 'discussion';

            this.setData({
                publishMode: mode,
                isOriginal: isOriginal === null ? false : isOriginal,
                isDiscussion: isDiscussion,
                showModeSelector: false,
                showQuotePopup: false,
                blocks: isDiscussion
                    ? (this.blocks && this.blocks.length ? this.blocks : [{ type: 'content', text: '' }])
                    : this.blocks // 保留原块数据，普通模式仍只用 content 变量
            });

            if (isDiscussion) {
                const firstContent = (this.blocks || []).find(b => b.type === 'content');
                this.setData({ content: firstContent ? firstContent.text || '' : '', poemTextStyles: firstContent ? firstContent.poemTextStyles || [] : [] });
            }

            this.practiceInvite = false;
            this.offerPractice();
            // 根据模式设置图片限制
            if (mode === 'poem') {
                // 诗歌模式：最多1张图片
                this.setData({
                    maxImageCount: 1,
                    imageList: this.imageList.length > 1 ? [this.imageList[0]] : this.imageList
                });
            } else {
                // 普通帖子和讨论帖子：最多9张图片
                this.setData({
                    maxImageCount: 9
                });
            }

            console.log('【Add】选择发布模式:', {
                mode: mode,
                isOriginal: isOriginal,
                isDiscussion: isDiscussion
            });

            this.checkCanPublish();
            this.scheduleWorkingDraftSave();
        },

        // 讨论模式：引用诗句输入（兼容旧调用，写入当前块列表中第一个引用块，没有则插入一个）
        onDiscussionQuoteInput(e) {
            discussionOnDiscussionQuoteInput(this, e);
        },

        handleChooseImage: function () {
            if (this.imageList.length >= this.maxImageCount) {
                uni.showToast({
                    title: `最多只能上传${this.maxImageCount}张图片`,
                    icon: 'none'
                });
                return;
            }
            this.setData({ showImageSourceSelector: true });
        },

        onImageSourceSelect: function (index) {
            this.setData({ showImageSourceSelector: false });
            const sourceType = ['camera', 'album'][index];
            if (sourceType) this.chooseImageFromSource(sourceType);
        },

        chooseImageFromSource: function (sourceType) {
            const that = this;
            const remainingCount = this.maxImageCount - this.imageList.length;
            if (remainingCount <= 0) {
                uni.showToast({
                    title: `最多只能上传${this.maxImageCount}张图片`,
                    icon: 'none'
                });
                return;
            }

            // 设置临时隐藏标志，避免触发草稿保存
            this.setData({
                isTemporaryHide: true
            });
            uni.chooseImage({
                count: remainingCount,
                // 关键修改1：强制使用原图，把压缩控制权完全交给自己的代码
                sizeType: ['compressed'],
                sourceType: [sourceType],
                success: (res) => {
                    uni.showLoading({
                        title: '处理中...'
                    });

                    // 关键修改2：不再使用 res.tempFilePaths，而是使用包含size的 res.tempFiles
                    console.log('wx.chooseImage 返回的详细文件信息:', res.tempFiles);
                    const imagePromises = res.tempFiles.map((file) => {
                        // 现在 file 是一个对象，例如 {path: '...', size: 12345}
                        const tempFilePath = file.path;
                        const sizeInBytes = file.size;
                        console.log(`获取到图片 ${tempFilePath} 的原始大小:`, (sizeInBytes / 1024).toFixed(2), 'KB');
                        
                        // 所有图片都需要压缩处理（原图80%，压缩图更激进）
                        const imageInfo = {
                            originalPath: tempFilePath,
                            imageSize: sizeInBytes,
                            needCompression: true, // 始终需要压缩
                            previewUrl: tempFilePath,
                            compressedPath: tempFilePath,
                            originalCompressedPath: tempFilePath, // 新增：80%质量压缩后的"原图"
                            originalUrl: '',
                            compressedUrl: ''
                        };
                        // 所有图片都走双重压缩流程
                        return that.compressImage(imageInfo);
                    });
                    Promise.all(imagePromises)
                        .then((newImages) => {
                            uni.hideLoading();
                            that.updateImageList(newImages);
                            that.checkCanPublish();
                        })
                        .catch((err) => {
                            uni.hideLoading();
                            console.error('图片处理失败:', err);
                            
                            // 显示更详细的错误信息
                            let errorMessage = '图片处理失败';
                            if (err.message && err.message.includes('图片文件过大')) {
                                errorMessage = err.message;
                            } else if (err.message) {
                                errorMessage = `图片处理失败: ${err.message}`;
                            }
                            
                            uni.showModal({
                                title: '错误',
                                content: errorMessage,
                                showCancel: false,
                                confirmText: '确定'
                            });
                        });
                },
                fail: (err) => {
                    console.log('选择图片取消或失败:', err);
                    // 重置临时隐藏标志
                    this.setData({
                        isTemporaryHide: false
                    });
                }
            });
        },

        compressImage: function (imageInfo) {
            return imagesCompressImage(this, imageInfo);
        },

        // H5环境使用Canvas双重压缩图片
        compressImageWithCanvasDual: function (imageInfo) {
            return imagesCompressCanvasDual(imageInfo);
        },

        updateImageList: function (newImages) {
            const currentList = this.imageList;
            const updatedList = currentList.concat(newImages);
            this.setData({
                imageList: updatedList
            });
            this.scheduleWorkingDraftSave();
        },

        removeImage: function (e) {
            const index = typeof e === 'number' ? e : (e && e.currentTarget ? e.currentTarget.dataset.index : -1);
            if (index < 0) return;
            const imageList = this.imageList.slice();
            imageList.splice(index, 1);
            this.setData({
                imageList: imageList
            });
            this.checkCanPublish();
            this.scheduleWorkingDraftSave();
        },

        // 发布功能已移至预览页面
        submitPost: function () {
            // 直接跳转到预览页面进行发布
            this.goToPreview();
        },

        // 检查重复诗歌
        checkDuplicatePoem: function () {
            uni.showLoading({
                title: '检查中...'
            });
            checkDuplicatePoemApi(this.title.trim(), this.author.trim(), this.isOriginal, { context: this, pageTag: 'add' })
                .then((result) => {
                    uni.hideLoading();
                    console.log('重复检查结果:', result);
                    if (result.isDuplicate) {
                        this.showDuplicateConfirmDialog(result.duplicateCount);
                    } else {
                        this.proceedWithPublish();
                    }
                }).catch((err) => {
                    uni.hideLoading();
                    console.error('检查重复失败:', err);
                    uni.showToast({
                        title: '网络错误，请重试',
                        icon: 'none'
                    });
                });
        },

        // 显示重复确认对话框
        showDuplicateConfirmDialog: function (duplicateCount) {
            uni.showModal({
                title: '发现重复诗歌',
                content: `已有 ${duplicateCount} 篇相同的诗歌发布，是否继续发布？`,
                confirmText: '继续发布',
                cancelText: '取消发布',
                success: (res) => {
                    if (res.confirm) {
                        // 用户选择继续发布
                        this.proceedWithPublish();
                    } else {
                        // 用户选择取消发布
                        console.log('用户取消发布重复诗歌');
                    }
                }
            });
        },

        // 继续发布流程
        proceedWithPublish: function () {
            uni.showLoading({
                title: '发布中...'
            });
            if (this.imageList.length > 0) {
                this.uploadImagesAndSubmit();
            } else {
                this.submitTextOnly();
            }
        },

        uploadImagesAndSubmit: function () {
            return imagesUploadAndSubmit(this);
        },

        submitToDatabase: function (uploadResults) {
            const seriesBlocks = this.isSeries && Array.isArray(this.seriesBlocks)
                ? this.seriesBlocks.filter(block => block && ((block.content || '').trim() || (block.subtitle || '').trim()))
                : [];
            const normalizedPublishMode = (this.isSeries || this.isPoem || this.publishMode === 'poem') ? 'poem' : (this.publishMode || 'normal');
            // 发布时至少有两首非空诗歌才标记为组诗。
            const normalizedIsSeries = seriesBlocks.length > 1;
            const normalizedTitle = this.title || (seriesBlocks.length === 1 ? seriesBlocks[0].subtitle : '') || '';
            const normalizedIsDiscussion = normalizedPublishMode === 'discussion' && !normalizedIsSeries;
            const normalizedIsPoem = normalizedPublishMode === 'poem' || normalizedIsSeries;
            const normalizedIsOriginal = normalizedIsPoem ? !!this.isOriginal : false;

            console.log('提交到数据库:', {
                uploadResults: uploadResults,
                title: this.title,
                content: this.content,
                publishMode: normalizedPublishMode,
                isPoem: normalizedIsPoem,
                isOriginal: normalizedIsOriginal,
                isEditMode: this.isEditMode
            });
            console.log('uploadResults详细信息:', uploadResults);
            console.log('uploadResults长度:', uploadResults.length);
            
            const imageUrls = uploadResults.map((result) => result.compressedUrl);
            const originalImageUrls = uploadResults.map((result) => result.originalUrl);
            
            console.log('处理后的图片URLs:', {
                imageUrls: imageUrls,
                originalImageUrls: originalImageUrls,
                imageUrlsType: imageUrls.map(url => typeof url),
                originalImageUrlsType: originalImageUrls.map(url => typeof url),
                imageUrlsValues: imageUrls.map(url => url ? url.substring(0, 50) + '...' : 'null/undefined')
            });

            // 讨论模式：预构建句子组与高光行
            const discussionSentenceGroups = this.buildDiscussionSentenceGroups();
            const mergedDiscussionHighlight = (this.highlightLines && this.highlightLines.length > 0)
                ? this.highlightLines
                : (discussionSentenceGroups.length > 0
                    ? discussionSentenceGroups.reduce((acc, g) => acc.concat(g.sentences || []), [])
                    : []);

            // 如果需要把引用诗句直接拼进正文内容，构建一个最终内容
            let finalContent = this.publishMode === 'discussion'
                ? mergeDiscussionContent(discussionSentenceGroups, this.content)
                : (this.content || '');
            if (this.isSeries) {
                finalContent = seriesBlocks.map(block => block.content || block.subtitle || '').filter(value => value.trim()).join('\n\n');
            }

            const typographyData = getPoemTypographyFields({ poemFontSize: this.poemFontSize, poemTextStyles: this.poemTextStyles, poemVertical: this.poemVertical, publishMode: this.publishMode, isSeries: this.isSeries, seriesBlocks: this.seriesBlocks, content: finalContent, sentenceGroups: discussionSentenceGroups });

            // 检查编辑模式状态
            console.log('【Add】编辑模式检查:', {
                isEditMode: this.isEditMode,
                editingPostId: this.editingPostId,
                editingPost: this.editingPost,
                shouldUpdate: this.isEditMode && this.editingPostId
            });

            // 如果是编辑模式，调用更新接口
            if (this.isEditMode && this.editingPostId) {
                console.log('【Add】进入编辑模式，准备更新帖子');
                // 确定作者信息
                let authorName = '';
                if (this.publishMode === 'poem') {
                    if (this.isOriginal) {
                        // 原创诗歌：如果填写了作者就用填写的，否则使用用户昵称
                        const userInfo = getCurrentUser();
                        const userNickName = userInfo ? userInfo.nickName : '匿名用户';
                        authorName = this.author && this.author.trim() ? this.author.trim() : userNickName;
                    } else {
                        // 非原创诗歌：必须使用填写的作者
                        authorName = this.author && this.author.trim() ? this.author.trim() : '';
                    }
                }
                
                // 准备更新数据
                const updateData = {
                    title: normalizedTitle,
                    content: finalContent,
                    tags: this.selectedTags || [],
                    backgroundColor: this.selectedBackgroundColor || '',
                    textColor: this.selectedTextColor || '#000000',
                    highlightSentence: this.highlightLines && this.highlightLines.length > 0 ? this.highlightLines[0] : (mergedDiscussionHighlight[0] || ''),
                    highlightLines: (this.highlightLines && this.highlightLines.length > 0) ? this.highlightLines : mergedDiscussionHighlight,
                    author: authorName,
                    isAnonymous: this.editingPost && this.editingPost.isAnonymous || false,
                    anonymousAuthorName: this.editingPost && this.editingPost.anonymousAuthorName || '',
                    publishMode: normalizedPublishMode,
                    isPoem: normalizedIsPoem,
                    isOriginal: normalizedIsOriginal,
                    ...getCreationFields(this),
                    ...(this.signatureLayout ? { signatureLayout: this.signatureLayout } : {}),
                    ...typographyData,
                    isDiscussion: normalizedIsDiscussion,
                    isSeries: normalizedIsSeries,
                    seriesBlocks: normalizedIsSeries ? seriesBlocks : [],
                    seriesBlockCount: normalizedIsSeries ? seriesBlocks.length : 0,
                    sentenceGroups: normalizedIsDiscussion ? discussionSentenceGroups : undefined,
                    discussionSentences: normalizedIsDiscussion ? discussionSentenceGroups.map(g => ({
                        sentences: g.sentences,
                        comment: (g.comment || '').trim()
                    })) : undefined
                };
                
                // 处理图片
                if (imageUrls.length > 0) {
                    updateData.fileIDs = imageUrls;
                    updateData.originalFileIDs = originalImageUrls.length > 0 ? originalImageUrls : imageUrls;
                } else {
                    // 如果没有图片，清空图片字段
                    updateData.fileIDs = [];
                    updateData.originalFileIDs = [];
                }
                
                console.log('【Add】编辑模式：准备更新帖子，数据:', {
                    postId: this.editingPostId,
                    updateData: updateData,
                    imageUrls: imageUrls,
                    originalImageUrls: originalImageUrls
                });
                
                // 调用更新接口
                return updatePostContent(this.editingPostId, { data: updateData }, { context: this, pageTag: 'add' })
                    .then(() => {
                        this.publishSuccess({
                            _id: this.editingPostId
                        });
                    }).catch((err) => {
                    console.error('更新帖子失败:', err);
                    this.publishFail(err);
                });
            }
            
            // 如果不是编辑模式，或者编辑模式检查失败，则创建新帖子
            console.log('【Add】非编辑模式，准备创建新帖子');
            
            // 原有的创建帖子逻辑
            // 确定作者信息
            let authorName = '';
            if (this.publishMode === 'poem') {
                if (this.isOriginal) {
                    // 原创诗歌：如果填写了作者就用填写的，否则使用用户昵称
                    const userInfo = getCurrentUser();
                    const userNickName = userInfo ? userInfo.nickName : '匿名用户';
                    authorName = this.author && this.author.trim() ? this.author.trim() : userNickName;
                } else {
                    // 非原创诗歌：必须使用填写的作者
                    authorName = this.author && this.author.trim() ? this.author.trim() : '';
                }
            }
            
            // 准备提交数据
            const postData = {
                title: normalizedTitle,
                content: finalContent,
                createTime: new Date(),
                votes: 0,
                // 新增诗歌相关字段
                publishMode: normalizedPublishMode,
                isPoem: normalizedIsPoem,
                isOriginal: normalizedIsOriginal,
                isSeries: normalizedIsSeries,
                ...getCreationFields(this),
                signatureLayout: this.signatureLayout || null,
                ...typographyData,
                seriesBlocks: normalizedIsSeries ? seriesBlocks : [],
                seriesBlockCount: normalizedIsSeries ? seriesBlocks.length : 0,
                // 讨论模式字段
                isDiscussion: normalizedIsDiscussion,
                // 新增作者字段
                author: authorName,
                // 新增标签字段
                tags: this.selectedTags || [],
                backgroundColor: this.selectedBackgroundColor || '',
                textColor: this.selectedTextColor || '#000000',
                highlightSentence: this.highlightLines && this.highlightLines.length > 0 ? this.highlightLines[0] : (this.highlightSentence || ''),
                highlightLines: this.highlightLines || []
            };
            
            if (normalizedIsDiscussion && discussionSentenceGroups.length > 0) {
                postData.sentenceGroups = discussionSentenceGroups;
                postData.discussionSentences = discussionSentenceGroups.map(g => ({
                    sentences: g.sentences,
                    comment: (g.comment || '').trim()
                }));
                // 若未单独设置高光，使用引用句子作为高光
                if (!postData.highlightLines || postData.highlightLines.length === 0) {
                    postData.highlightLines = mergedDiscussionHighlight;
                }
                if (!postData.highlightSentence && postData.highlightLines.length > 0) {
                    postData.highlightSentence = postData.highlightLines[0];
                }
            }
            
            if (imageUrls.length > 0) {
                postData.imageUrl = imageUrls[0];
                postData.imageUrls = imageUrls;
                postData.originalImageUrl = originalImageUrls[0];
                postData.originalImageUrls = originalImageUrls;

                // 如果是诗歌模式，第一张图片作为背景图
                if (normalizedIsPoem && imageUrls.length > 0) {
                    postData.poemBgImage = imageUrls[0];
                }
            }
            
            // 使用contentCheck云函数提交数据（现在已禁用审核，直接创建帖子）
            const fileIDs = imageUrls.filter(url => url); // 过滤掉null值
            const originalFileIDs = originalImageUrls.filter(url => url); // 过滤掉null值
            
            console.log('传递给云函数的参数:', {
                fileIDs: fileIDs,
                originalFileIDs: originalFileIDs,
                fileIDsLength: fileIDs.length,
                originalFileIDsLength: originalFileIDs.length
            });
            
            const auditParams = {
                title: normalizedTitle,
                content: finalContent,
                fileIDs: fileIDs,
                originalFileIDs: originalFileIDs, // 添加原图URL数组
                publishMode: normalizedPublishMode,
                isPoem: normalizedIsPoem,
                isOriginal: normalizedIsOriginal,
                author: this.author,
                ...getCreationFields(this),
                signatureLayout: this.signatureLayout || null,
                ...typographyData,
                tags: this.selectedTags || [],
                isDiscussion: normalizedIsDiscussion,
                isSeries: normalizedIsSeries,
                seriesBlocks: normalizedIsSeries ? seriesBlocks : [],
                parentPostId: this.parentPostId || '',
                sentenceGroups: normalizedIsDiscussion ? discussionSentenceGroups : [],
                discussionSentences: normalizedIsDiscussion ? discussionSentenceGroups.map(g => ({
                    sentences: g.sentences,
                    comment: (g.comment || '').trim()
                })) : [],
                // 添加颜色信息
                backgroundColor: this.selectedBackgroundColor || '',
                textColor: this.selectedTextColor || '#000000',
                // 添加高光信息
                highlightSentence: this.highlightLines && this.highlightLines.length > 0 ? this.highlightLines[0] : (this.highlightSentence || mergedDiscussionHighlight[0] || ''),
                highlightLines: this.highlightLines && this.highlightLines.length > 0 ? this.highlightLines : mergedDiscussionHighlight || [],
                activityId: this.activityId || '',
                activityTitleSnapshot: this.activityTitle || '',
                joinActivityId: this.joinedActivityId || '',
                joinActivityTitleSnapshot: this.joinedActivityTitle || ''
            };
            
            return contentAudit(auditParams, { context: this, pageTag: 'add' }).then((result) => {
                console.log('数据库提交成功:', result);
                if (result.code === 0 || result.success === true) {
                    this.publishSuccess({
                        _id: result.postId
                    });
                } else {
                    console.error('【Add】contentCheck 返回失败:', result);
                    this.publishFail(new Error(result.msg || result.message || '云函数返回失败'));
                }
            }).catch((err) => {
                console.error('数据库提交失败:', err);
                this.publishFail(err);
            });
        },

        submitTextOnly: function () {
            this.submitWithContentCheck([]);
        },

        // 新增：带内容审核的提交函数
        submitWithContentCheck: function (uploadResults) {
            const that = this;
            console.log('开始内容审核和提交:', {
                uploadResults: uploadResults,
                title: this.title,
                content: this.content,
                publishMode: this.publishMode,
                isOriginal: this.isOriginal,
                author: this.author,
                tags: this.selectedTags
            });

            // TODO: 暂时关闭内容审核，腾讯云内容审核服务未续费
            // 未来续费后可以重新启用以下代码
            console.log('⚠️ 内容审核已暂时关闭，直接发布内容');
            
            // 直接发布，跳过审核
            return that.submitToDatabase(uploadResults);

            /* 
            // 以下是原来的内容审核逻辑，暂时注释掉，未来续费后可以重新启用
            // 准备审核参数
            const fileIDs = uploadResults.map((result) => result.compressedUrl);
            const auditParams = {
                title: this.title,
                content: this.content,
                fileIDs: fileIDs,
                publishMode: this.publishMode,
                isOriginal: this.isOriginal,
                author: this.author,
                tags: this.selectedTags || [],
                // 添加颜色信息
                backgroundColor: this.selectedBackgroundColor || '',
                textColor: this.selectedTextColor || '#000000',
            };

            // 调用内容审核云函数
            that.callCloudFunction('contentCheck', auditParams)
                .then((res) => {
                    console.log('内容审核结果:', res);
                    const result = (res && res.result) ? res.result : {};
                    const ok = result.code === 0 || result.success === true;
                    if (ok) {
                        // 审核通过，发布成功
                        that.publishSuccess({
                            _id: result.postId
                        });
                    } else {
                        // 审核不通过，显示错误信息
                        uni.hideLoading();
                        uni.showModal({
                            title: '发布失败',
                            content: result.msg || result.message || '内容审核不通过，请检查内容后重试',
                            showCancel: false
                        });
                    }
                })
                .catch((err) => {
                    console.error('内容审核失败:', err);
                    that.publishFail(err);
                });
            */
        },

        publishSuccess: function (res) {
            uni.hideLoading();
            const societyCallId = this.societyCallId;
            const successMessage = this.isEditMode ? '编辑成功！' : '发布成功！';
            uni.showToast({
                title: successMessage
            });
            // 新增：设置各页面需要刷新标记
            try {
                uni.setStorageSync('shouldRefreshIndex', true);
                uni.setStorageSync('shouldRefreshProfile', true);
                uni.setStorageSync('shouldRefreshPoem', true);
                uni.setStorageSync('shouldRefreshMountain', true);
                if (this.isActivityMode && this.fromAdminActivity) {
                    uni.setStorageSync('shouldRefreshAdminActivityPosts', true);
                }
                const appInstance = getApp();
                const userId = appInstance && appInstance.globalData && appInstance.globalData.openid;
                if (this.isEditMode) {
                    // 编辑模式：发送帖子更新事件
                    try { emitPostUpdated(res._id); } catch (e) { if (uni.$emit) { uni.$emit('post-updated', { postId: res._id }); } }
                } else {
                    // 创建模式：发送帖子创建事件
                    try { emitPostCreated(userId); } catch (e) { if (userId && uni.$emit) { uni.$emit('post-created', { userId }); } }
                }
            } catch (e) {
                console.log('CatchClause', e);
                console.log('CatchClause', e);
            }
            // 设置发布成功标记，避免后续检查草稿
            this.setData({
                isPublished: true
            });
            // 发布成功后清除草稿（编辑模式也清除）
            this.clearDraft({ resetForm: true, sessionId: this.draftSessionId, revision: this.draftRevision });
            if (societyCallId && !this.isEditMode) {
                this.completeSocietySubmission(societyCallId, res && res._id);
                return;
            }
            uni.navigateBack({
                delta: 1
            });
        },

        async completeSocietySubmission(callId, postId) {
            const result = await submitPublishedPoemToSociety(callId, postId, this);
            if (result.submitted) {
                uni.showToast({ title: '投稿成功', icon: 'success' });
            } else {
                await new Promise(resolve => uni.showModal({ title: '投稿未完成', content: `诗歌已发表，投稿未完成：${result.error && result.error.message || '请返回征稿页重试'}`, showCancel: false, success: resolve, fail: resolve }));
            }
            uni.navigateBack({ delta: 1 });
        },

        publishFail: function (err) {
            uni.hideLoading();
            if (err && err.result && err.result.reviewQueued) {
                uni.showModal({
                    title: '已提交审核',
                    content: '您发布的内容已进入人工审核，通过后将自动发布',
                    showCancel: false,
                    confirmText: '知道了'
                });
                return;
            }
            console.error('[发布流程] 失败：', err);
            
            // 显示更详细的错误信息
            let errorMessage = '发布失败';
            if (err && err.message) {
                errorMessage = `发布失败: ${err.message}`;
            } else if (err && err.errMsg) {
                errorMessage = `发布失败: ${err.errMsg}`;
            }
            
            uni.showModal({
                title: '发布失败',
                content: errorMessage,
                showCancel: false,
                confirmText: '确定'
            });
        },

        // 新增：图片加载失败反馈
        onImageError: function (e) {
            uni.showToast({
                title: '图片加载失败',
                icon: 'none'
            });
            console.error('图片加载失败', e);
        },

        // 标签相关功能
        toggleTagSelector: function () {
            this.setData({
                showTagSelector: !this.showTagSelector
            });
        },

        goBack: function () {
            // 如果正在导航中，直接返回
            if (this.isNavigating) {
                return;
            }
            
            // 如果有内容且未发布，提示保存草稿
            if (!this.isPublished && this.hasContent()) {
                this.exitWithOptionalSave();
                return;
            }
            
            // 没有内容，直接返回
            this.setData({ isNavigating: true });
            
            // 获取页面栈
            const pages = getCurrentPages();
            console.log('当前页面栈长度:', pages.length);
            
            if (pages.length > 1) {
                // 有上一页，正常返回
                uni.navigateBack({
                    delta: 1,
                    fail: () => {
                        console.log('navigateBack失败，尝试switchTab');
                        // 如果返回失败，尝试跳转到首页
                        uni.switchTab({
                            url: '/pages/index/index'
                        });
                    }
                });
            } else {
                // 没有上一页，跳转到首页
                console.log('没有上一页，跳转到首页');
                uni.switchTab({
                    url: '/pages/index/index'
                });
            }
        },

        // 去预览：把当前编辑内容带到预览页，仅展示不提交
        goToPreview: function () {
            // 讨论模式：构造句子组与高光行
            this.flushWorkingDraft();
            const previewSentenceGroups = this.publishMode === 'discussion' ? this.buildDiscussionSentenceGroups() : [];
            const previewHighlight = (this.highlightLines && this.highlightLines.length > 0)
                ? this.highlightLines
                : (previewSentenceGroups.length > 0 ? previewSentenceGroups.reduce((acc, g) => acc.concat(g.sentences || []), []) : []);

            // 组诗模式：准备段落与高光
            const previewSeriesBlocks = this.isSeries ? (this.seriesBlocks || []) : [];
            const { highlightLines: seriesHighlight } = normalizeSeriesBlocks(previewSeriesBlocks, this.highlightLines, true);

            // 拼装预览正文
            let previewContent = this.publishMode === 'discussion'
                ? mergeDiscussionContent(previewSentenceGroups, this.content)
                : (this.content || '');

            if (this.isSeries) {
                previewContent = seriesBlocksToContent(previewSeriesBlocks);
            }

            const previewPost = {
                _id: 'preview-temp-id',
                isOriginal: this.isOriginal,
                isPoem: this.publishMode === 'poem',
                ...getCreationFields(this),
                signatureLayout: this.signatureLayout || null,
                ...getPoemTypographyFields({ poemFontSize: this.poemFontSize, poemTextStyles: this.poemTextStyles, poemVertical: this.poemVertical, publishMode: this.publishMode, isSeries: this.isSeries, seriesBlocks: this.seriesBlocks, content: previewContent, sentenceGroups: previewSentenceGroups }),
                content: previewContent || '',
                author: this.author || '',
                title: this.title || '', // 标题（编辑模式下已有值，新建模式下在预览页面输入）
                isAnonymous: !!(this.isEditMode && this.editingPost && this.editingPost.isAnonymous),
                anonymousAuthorName: (this.isEditMode && this.editingPost && this.editingPost.anonymousAuthorName) || '匿名用户',
                textColor: this.selectedTextColor || '#000000',
                backgroundColor: this.selectedBackgroundColor || '#ffffff',
                isExpanded: true,
                likeIcon: '/static/images/seed.png',
                imageUrls: (this.imageList || []).map(i => i.previewUrl),
                isSeries: this.isSeries,
                seriesBlocks: this.isSeries ? previewSeriesBlocks : [],
                highlightLines: (this.highlightLines && this.highlightLines.length > 0)
                    ? this.highlightLines
                    : (this.isSeries ? seriesHighlight : previewHighlight),
                // 传递当前编辑的数据供预览页面使用
                editData: {
                    draftSessionId: this.draftSessionId,
                    draftRevision: this.draftRevision,
                    selectedBackgroundColor: this.selectedBackgroundColor,
                    selectedTextColor: this.selectedTextColor,
                    selectedColorCombination: this.selectedColorCombination,
                    imageList: this.imageList,
                    publishMode: this.publishMode,
                    isOriginal: this.isOriginal,
                    isSeries: this.isSeries,
                    ...getCreationFields(this),
                    signatureLayout: this.signatureLayout || null,
                    ...getPoemTypographyFields(this),
                    seriesBlocks: previewSeriesBlocks,
                    selectedTags: this.selectedTags,
                    author: this.author,
                    highlightLines: (this.highlightLines && this.highlightLines.length > 0)
                        ? this.highlightLines
                        : (this.isSeries ? seriesHighlight : previewHighlight),
                    highlightSelectedLineIndices: this.highlightSelectedLineIndices,
                    isEditMode: this.isEditMode, // 传递编辑模式标记
                    editingPostId: this.editingPostId, // 传递编辑的帖子ID
                    sentenceGroups: previewSentenceGroups,
                    blocks: this.blocks,
                    isActivityMode: this.isActivityMode,
                    activityId: this.activityId || '',
                    activityTitle: this.activityTitle || '',
                    fromAdminActivity: this.fromAdminActivity,
                    joinActivityEnabled: !!this.joinActivityEnabled,
                    joinedActivityId: this.joinedActivityId || '',
                    joinedActivityTitle: this.joinedActivityTitle || '',
                    societyCallId: this.societyCallId || '',
                    poemVisibility: this.poemVisibility
                }
            };

            // 调试：输出预览数据
            console.log('【Add】准备跳转到预览，数据:', previewPost);
            console.log('【Add】publishMode:', this.publishMode);
            console.log('【Add】editData.publishMode:', previewPost.editData.publishMode);

            try { uni.setStorageSync('preview_post', previewPost); } catch (e) {}

            uni.navigateTo({
                url: '/pages-publish/preview/preview',
                success: (res) => {
                    try { res.eventChannel.emit('preview-data', { post: previewPost }); } catch (e) {}
                }
            });
        },

        // 选择颜色
        onSelectColor: function () {
            this.setData({ 
                showColorPicker: !this.showColorPicker,
                colorPickerStep: 'palette' // 重置到色卡选择步骤
            });
        },

        /* 颜色选择相关方法已移至 ColorPickerModal.vue 组件 */


        // 为整首（含组诗）选择高光：把所有段落拼在一起
        toggleHighlightMode: function () {
            if (this.publishMode !== 'poem') {
                return;
            }

            let lines = this.highlightSelectionLines;
            if (this.isSeries && Array.isArray(this.seriesBlocks)) {
                const hasAny = this.seriesBlocks.some(b => (b.content || '').trim());
                if (hasAny && (!lines || lines.length === 0 || !lines.some(l => (l || '').trim()))) {
                    lines = this.seriesBlocks
                        .map(b => (b.content || '').split(/\r?\n/))
                        .flat();
                }
            }

            const availableLines = (lines || [])
                .map(line => (typeof line === 'string' ? line : String(line || '')))
                .filter(line => line.trim().length > 0);

            if (availableLines.length === 0) {
                uni.showToast({ title: '先写内容再选高光', icon: 'none' });
                return;
            }

            const indices = [];
            if (this.highlightLines && this.highlightLines.length > 0) {
                availableLines.forEach((line, i) => {
                    if (this.highlightLines.includes(line)) indices.push(i);
                });
            }
            this.setData({
                highlightSelecting: true,
                highlightSourceLines: availableLines,
                highlightSelectedLineIndices: indices.slice(0, 3)
            });
        },

        // 高光选择更新（组件事件处理）
        onHighlightUpdate: function (indices) {
            this.setData({ highlightSelectedLineIndices: indices });
            this.scheduleWorkingDraftSave();
        },

        // 高光选择确认（组件事件处理）
        onHighlightConfirm: function (indices) {
            const lines = (this.highlightSourceLines && this.highlightSourceLines.length > 0)
                ? this.highlightSourceLines
                : this.highlightSelectionLines;
            const picked = indices.map(i => lines[i] || '').filter(line => (line || '').trim());

            // 写回整体高光（适配组诗/普通诗）
            this.setData({ 
                highlightLines: picked, 
                highlightSentence: picked[0] || '' 
            });

            // 如果是组诗，同步第一段高光用于封面提示
            if (this.isSeries && this.seriesBlocks && this.seriesBlocks.length > 0) {
                const next = (this.seriesBlocks || []).slice();
                next[0] = { 
                    ...next[0], 
                    highlightLines: picked, 
                    highlightSentence: picked[0] || '' 
                };
                this.syncSeriesBlocks(next, picked);
            }

            this.setData({
                highlightSelecting: false,
                highlightSelectedLineIndices: indices,
                highlightSourceLines: []
            });
            this.scheduleWorkingDraftSave();
            uni.showToast({ title: '已设置高光', icon: 'success' });
        },

        /* 高光弹窗相关方法已移至 HighlightSelectorModal.vue 组件 */


        // 选择颜色（组件事件处理）
        onColorSelect: function (color) {
            this.setData({ 
                selectedBackgroundColor: color.backgroundColor,
                selectedTextColor: color.textColor,
                selectedColorCombination: color,
                showColorPicker: false
            });
            this.scheduleWorkingDraftSave();
            uni.showToast({ title: '已设置颜色搭配', icon: 'success' });
        },

        noop() {},

        // 标签更新（组件事件处理）
        onTagsUpdate: function (tags) {
            this.setData({ selectedTags: tags });
            this.scheduleWorkingDraftSave();
        },

        /* 标签选择相关方法已移至 TagSelectorModal.vue 组件 */

        // 保存草稿
        saveDraft: function () {
            return new Promise((resolve) => {
                this.flushWorkingDraft();
                const { draftSessionId, draftRevision } = this;
                const draftData = {
                    title: this.title,
                    content: this.content,
                    imageList: this.imageList,
                    publishMode: this.publishMode,
                    poemVisibility: this.poemVisibility,
                    isOriginal: this.isOriginal,
                    selectedTags: this.selectedTags,
                    ...getCreationFields(this),
                    signatureLayout: this.signatureLayout || null,
                    ...getPoemTypographyFields(this),
                    customTag: this.customTag,
                    author: this.author,
                    selectedBackgroundColor: this.selectedBackgroundColor,
                    selectedTextColor: this.selectedTextColor,
                    selectedColorCombination: this.selectedColorCombination,
                    blocks: this.blocks,
                    // 兼容旧草稿字段
                    discussionQuoteText: this.blocks.filter(b => b.type === 'quote').map(b => b.text).join('\n\n'),
                    saveTime: new Date()
                };
                uni.showLoading({ title: "保存中..." });
                draftData.isDiscussion = this.isDiscussion;
                draftData.isSeries = this.isSeries;
                draftData.seriesBlocks = this.seriesBlocks;
                draftData.highlightLines = this.highlightLines;
                draftData.highlightSentence = this.highlightSentence;
                draftData.highlightSelectedLineIndices = this.highlightSelectedLineIndices;
                draftData.joinActivityEnabled = !!this.joinActivityEnabled;
                draftData.joinedActivityId = this.joinedActivityId || '';
                draftData.joinedActivityTitle = this.joinedActivityTitle || '';
                draftData.isActivityMode = !!this.isActivityMode;
                draftData.activityId = this.activityId || '';
                draftData.activityTitle = this.activityTitle || '';
                draftData.fromAdminActivity = !!this.fromAdminActivity;
                saveDraftApi(draftData, { context: this, pageTag: 'add' }).then(() => {
                    uni.hideLoading();
                    uni.showToast({ title: "草稿已保存", icon: "success" });
                    // 等待云端时可能已继续编辑，保留新版本及其待执行的自动保存。
                    clearPublishDraftStorage(draftSessionId, draftRevision);
                    resolve(true);
                }).catch((err) => {
                    uni.hideLoading();
                    console.error("保存草稿失败:", err);
                    uni.showToast({ title: "网络错误，保存失败", icon: "none" });
                    resolve(false);
                });
            });
        },

        // 加载草稿
        loadDraft: function ({ isActivityMode = false, activityId = '' } = {}) {
            try {
                const workingDraft = this.getStoredWorkingDraft({
                    mode: 'create',
                    isActivityMode,
                    activityId
                });
                if (workingDraft) {
                    this.restoreDraftState(workingDraft);
                    return true;
                }

                const legacyDraft = uni.getStorageSync(LEGACY_DRAFT_KEY);
                if (legacyDraft && typeof legacyDraft === 'object') {
                    const savedAt = Number(legacyDraft.updatedAt || legacyDraft.saveTime || 0);
                    if (savedAt && Date.now() - savedAt > WORKING_DRAFT_EXPIRE_MS) {
                        this.clearDraft();
                        return false;
                    }

                    if (!legacyDraft.isEditMode) {
                        if ((isActivityMode && !!legacyDraft.isActivityMode) || (!isActivityMode && !legacyDraft.isActivityMode)) {
                            this.restoreDraftState(legacyDraft);
                            try { uni.removeStorageSync(LEGACY_DRAFT_KEY); } catch (_) {}
                            return true;
                        }
                    }
                }
                return false;
            } catch (e) {
                console.log('CatchClause', e);
                console.log('CatchClause', e);
                console.error('加载草稿失败:', e);
                return false;
            }
        },

        // 加载编辑中的草稿
        loadEditingDraft: function () {
            try {
                const explicitDraft = uni.getStorageSync('editing_draft');
                if (explicitDraft) {
                    this.restoreDraftState(explicitDraft, { removeEditingDraft: true });
                    return true;
                }
                return false;
            } catch (e) {
                console.log('CatchClause', e);
                console.log('CatchClause', e);
                console.error('加载编辑草稿失败:', e);
                uni.showToast({
                    title: '加载草稿失败',
                    icon: 'none'
                });
                return false;
            }
        },

        // 清除草稿
        clearDraft: function ({ resetForm = false, sessionId = '', revision = Infinity } = {}) {
            try {
                if (this.workingDraftSaveTimer) {
                    clearTimeout(this.workingDraftSaveTimer);
                    this.workingDraftSaveTimer = null;
                }
                clearPublishDraftStorage(sessionId, revision);
            } catch (e) {
                console.log('CatchClause', e);
                console.log('CatchClause', e);
                console.error('清除草稿失败:', e);
            }
            // 仅在结束编辑时清空输入，手动保存草稿后仍可继续编辑。
            if (resetForm) {
                this.setData({
                    ...getCreationFields(),
                    signatureLayout: null,
                    ...getPoemTypographyFields(),
                    content: '',
                    title: '',
                    author: '',
                    imageList: [],
                    blocks: [{ type: 'content', text: '' }],
                    seriesBlocks: [{ id: Date.now(), subtitle: '', content: '', highlightSentence: '' }],
                    selectedTags: [],
                    customTag: '',
                    highlightLines: [],
                    highlightSentence: '',
                    highlightSelectedLineIndices: [],
                    highlightSourceLines: [],
                    highlightSelecting: false,
                    discussionInsertMenuIndex: -1,
                    parentPostId: '',
                    parentPostInfo: null,
                    editingPost: null,
                    poemVisibility: null,
                    canPublish: false
                });
            }
        }
    }
};
</script>
<style>
.practice-invite {
    position: fixed; bottom: calc(102px + env(safe-area-inset-bottom)); left: 22px; padding: 7px 12px;
    display: flex; align-items: center; gap: 10px; border-radius: 24px; z-index: 90; cursor: pointer;
    color: #292920; background: #fffcf4; box-shadow: 0 4px 20px rgba(0,0,0,.16); font-size: 15px;
}
.practice-invite image { width: 40px; height: 34px; }
.practice-invite-close { font-size: 20px; padding: 4px; }
page {
    height: 100vh;
    overflow: hidden; /* 页面级别禁止滚动 */
    background: var(--app-page-bg, #fff);
}

.container {
    background: var(--app-page-bg, #fff);
    height: 100vh; /* 改为固定高度，确保在iOS下正确计算 */
    display: flex;
    flex-direction: column;
    padding: 100rpx 0 0 0; /* 与preview页面保持一致的顶部边距 */
    padding-right: 0; /* 移除右边距，让工具栏紧贴右边缘 */
    box-sizing: border-box; /* 确保padding计算在内 */
    overflow: hidden; /* 防止整个页面滚动 */
    position: relative; /* 确保定位上下文 */
}



/* 内容输入区域 */
.content-section {
    padding: 30rpx;
    padding-bottom: 30rpx;
    background: var(--app-page-bg, #fff);
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: visible; /* 改为visible，允许浮动按钮显示 */
    position: relative;
}

/* 主输入区域 - 响应式布局 */
.content-section--poem .main-input-area .content-textarea {
    font-size: var(--app-read-post-size, 28rpx);
    line-height: var(--app-read-post-line, 38rpx);
}

.main-input-area {
    flex: 1;
    display: flex;
    position: relative;
    min-height: 0;
    overflow: visible; /* 改为visible，允许浮动按钮显示 */
    padding: 0 30rpx 0 30rpx; /* 只保留左边距，右边距为0 */
}

.content-input-wrapper {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    margin-right: 70rpx; /* 移除右边距 */
    min-height: 0;
    overflow: hidden;
    /* 移除固定宽度，让输入框自适应 */
}

.content-textarea {
    flex: 1;
    width: 100%;
    height: 100%;
    border: none;
    font-size: 32rpx; /* 对应16px */
    line-height: 1.5; /* 对应19px行高 */
    padding: 60rpx; /* 对应30px内边距 */
    background: var(--app-input-bg, #E8E8E8);
    resize: none;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-appearance: none;
    appearance: none;
    -webkit-box-sizing: border-box;
    box-sizing: border-box;
    -webkit-user-select: text;
    user-select: text;
    -webkit-touch-callout: default;
    border-radius: 20rpx; /* 对应10px圆角 */
    outline: none;
    -webkit-overflow-scrolling: touch;
    position: relative;
    color: var(--app-input-text, #989090); /* 使用CSS中定义的文字颜色 */
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    font-weight: 300;
    /* 精确尺寸：314px宽，383px高 */
    min-height: 766rpx; /* 对应383px */
    max-height: 766rpx;
}

/* 当高光模式启用时，隐藏textarea的文字内容 */
.content-input-wrapper[data-highlight-mode="true"] .content-textarea {
    color: transparent;
}

.char-count {
    position: absolute;
    bottom: 10rpx; /* 移到textarea外面，给文字留出空间 */
    right: 110rpx; /* leave space for side toolbar */
    font-size: 24rpx;
    color: var(--app-secondary-text, #666);
    background: var(--app-elevated-bg, #fdfdfd);
    padding: 8rpx 12rpx;
    border-radius: 6rpx;
    box-shadow: none;
    pointer-events: none; /* 防止遮挡textarea的点击 */
}


/* 模式选择器样式已移至 ModeSelectorModal.vue 组件 */

/* 标签选择区域样式 */
.tag-section {
    position: fixed; /* 确保标签选择器是基于窗口定位的 */
    bottom: 120rpx; /* 初始位置在工具栏上方 */
    left: 0;
    right: 100rpx; /* 为右侧工具栏预留空间 */
    background: var(--app-elevated-bg, #f8f9fa);
    border-radius: 12rpx;
    padding: 20rpx;
    z-index: 90; /* z-index 比工具栏低，但比内容高 */
    transition: bottom 0.3s ease-out; /* 为位置变化添加过渡 */
}

.tag-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10rpx 0rpx;
    border-bottom: 1px solid var(--app-border-color, #eee);
    margin-bottom: 20rpx;
}

.tag-title {
    font-size: 30rpx;
    font-weight: bold;
    color: var(--app-primary-text, #333);
}

.tag-count {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
}

.tag-toggle {
    font-size: 26rpx;
    color: var(--app-link-color, #333333);
}

.selected-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 10rpx;
    margin-bottom: 20rpx;
}

.selected-tag {
    display: flex;
    align-items: center;
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    padding: 10rpx 20rpx;
    border-radius: 44rpx;
    font-size: 24rpx;
    font-weight: 500;
    box-shadow: none;
}

.remove-tag {
    margin-left: 8rpx;
    font-size: 20rpx;
    font-weight: bold;
    cursor: pointer;
}

/* 标签选择弹层样式已移至 TagSelectorModal.vue 组件 */

/* 底部操作共用尺寸与基线，左右留白对称。 */
.back-btn,
.floating-action-btn {
    position: fixed;
    bottom: calc(74rpx + env(safe-area-inset-bottom));
    width: 132rpx;
    height: 98rpx;
    background: transparent;
    border: none;
    display: block;
    z-index: 10;
    transition: all 0.2s ease;
    box-sizing: border-box;
}

.back-btn {
    left: 56rpx;
    display: flex;
    align-items: center;
    justify-content: center;
}

.back-btn:active,
.floating-action-btn:active {
    transform: scale(0.95);
}

.back-icon {
    width: 144rpx;
    height: 144rpx;
    flex-shrink: 0;
    display: block;
    object-fit: contain;
    /* 补偿 SVG 内部留白，让可见笔画贴齐左边距并垂直居中。 */
    transform: translate(-20%, -7%) scaleX(-1);
    filter: var(--app-add-action-icon-filter, none);
    opacity: var(--app-add-action-icon-opacity, 1);
}

/* 浮动操作按钮 */
.floating-action-btn {
    right: 56rpx;
}

.preview-btn {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 28rpx;
    background: rgba(0, 0, 0, 0.8);
    box-shadow: 0 8rpx 12rpx rgba(0, 0, 0, 0.25);
}

.preview-arrow {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 74rpx;
    height: 11rpx;
    background: #ffffff;
    border-radius: 999rpx;
    transform: translate(-58%, -50%);
}

.preview-arrow::before {
    content: '';
    position: absolute;
    top: 50%;
    right: 0;
    width: 34rpx;
    height: 34rpx;
    border-top: 11rpx solid #ffffff;
    border-right: 11rpx solid #ffffff;
    transform: translateY(-50%) rotate(45deg);
    box-sizing: border-box;
}

.compose-actions--editor {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    padding: 28rpx 56rpx calc(36rpx + env(safe-area-inset-bottom));
    box-sizing: border-box;
}

.compose-actions--editor .back-btn,
.compose-actions--editor .floating-action-btn {
    position: relative;
    top: auto;
    right: auto;
    bottom: auto;
    left: auto;
}

.compose-actions--editor .floating-action-btn {
    margin-left: auto;
}

/* 让正文为右侧工具栏预留空间及计数避让 */
.content-input-wrapper { 
    padding-right: 0rpx; /* 减少右边距，让输入框更宽 */
}

.char-count { 
    right: 130rpx; /* 调整字符计数位置 */
}

/* 颜色选择弹层样式已移至 ColorPickerModal.vue 组件 */

/* 高光选择全屏弹窗样式已移至 HighlightSelectorModal.vue 组件 */

/* 高光选择覆盖层样式 */
.highlight-overlay {
    border: none;
}

.hl-done {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border-radius: 44rpx;
    font-weight: 500;
    box-shadow: none;
    padding: 12rpx 28rpx;
}

.hl-clear {
    background: var(--app-control-soft-bg, #f5f6f7);
    color: var(--app-link-color, #333333);
    border-radius: 44rpx;
}

/* 新的覆盖层样式 */






/* 高光选择提示 */



/* 调整textarea的z-index，确保在覆盖层下方 */
.content-textarea {
    z-index: 0;
}

/* 当高光模式启用时，textarea的样式调整 */
.content-input-wrapper {
    position: relative;
}

/* 讨论模式：引用诗句输入与预览 */
.discussion-editor {
    margin: 20rpx 30rpx 10rpx 30rpx;
    /* 与上方灰色正文输入框保持同宽 */
    margin-right: 30rpx;
    /* 适度留白避免覆盖退出/Enter 按钮 */
    margin-bottom: 160rpx;
    padding: 24rpx;
    background: var(--app-surface-bg, #f8f9fa);
    border: var(--app-surface-border-line, none);
    border-radius: 16rpx;
    box-sizing: border-box;
}

.section-title {
    font-size: 30rpx;
    font-weight: 600;
    color: var(--app-primary-text, #333);
    margin-bottom: 12rpx;
}

.quote-textarea {
    width: 100%;
    min-height: 120rpx;
    border: 1rpx solid var(--app-border-color, #e0e0e0);
    border-radius: 16rpx;
    padding: 20rpx;
    box-sizing: border-box;
    font-size: 30rpx;
    line-height: 1.6;
    color: var(--app-input-text, #333);
    background: var(--app-input-bg, #fff);
}

.quote-count {
    text-align: right;
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
    margin-top: 8rpx;
}

/* 引用句悬浮窗 */
.quote-popup {
    position: fixed;
    right: 40rpx;
    bottom: 200rpx;
    width: 440rpx;
    background: var(--app-elevated-bg, #ffffff);
    border-radius: 16rpx;
    box-shadow: var(--app-surface-shadow, 0 16rpx 40rpx rgba(0, 0, 0, 0.12));
    border: var(--app-surface-border-line, none);
    padding: 24rpx;
    z-index: 1100;
    box-sizing: border-box;
}

.quote-popup-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12rpx;
}

.quote-popup-title {
    font-size: 30rpx;
    font-weight: 700;
    color: var(--app-primary-text, #333);
}

.quote-popup-close {
    font-size: 32rpx;
    color: var(--app-muted-text, #999);
    padding: 8rpx;
}

.quote-popup-textarea {
    width: 100%;
    min-height: 150rpx;
    border: 1rpx solid var(--app-border-color, #e0e0e0);
    border-radius: 12rpx;
    padding: 16rpx;
    box-sizing: border-box;
    font-size: 30rpx;
    line-height: 1.6;
    color: var(--app-input-text, #333);
    background: var(--app-input-bg, #fafafa);
}

.quote-popup-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 12rpx;
}

.quote-popup-count {
    font-size: 24rpx;
    color: var(--app-muted-text, #999);
}

.quote-block {
    margin-bottom: 20rpx;
}

.quote-block-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12rpx;
}

.quote-popup-actions {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16rpx;
    margin-top: 12rpx;
}

.quote-popup-btn {
    padding: 0 24rpx;
    height: 64rpx;
    line-height: 64rpx;
    border-radius: 44rpx;
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    font-size: 26rpx;
    font-weight: 500;
    box-shadow: none;
}

.block-editor {
    display: flex;
    flex-direction: column;
    gap: 20rpx;
    width: 100%;
    box-sizing: border-box;
}

.block-card {
    padding: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    border: none;
}

.block-card.quote {
    border-color: var(--app-border-color, #dddddd);
    background: var(--app-subtle-surface-bg, #f5f6f7);
}

.block-actions,
.insert-actions,
.block-add-tail {
    display: flex;
    gap: 12rpx;
    flex-wrap: wrap;
    margin-top: 20rpx;
    justify-content: flex-end; /* 靠右对齐 */
}

.insert-actions,
.block-add-tail {
    justify-content: center;
}

/* 图标按钮样式 */
.icon-btn {
    width: 60rpx;
    height: 60rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--app-subtle-surface-bg, #f5f5f5);
    border-radius: 50%;
    transition: all 0.2s ease;
    cursor: pointer;
}

.icon-btn:active {
    transform: scale(0.9);
    background: var(--app-control-active-bg, #e0e0e0);
}

.icon-btn.disabled {
    opacity: 0.3;
    pointer-events: none;
}

.arrow-icon {
    font-size: 32rpx;
    color: var(--app-primary-text, #333);
    font-weight: bold;
    line-height: 1;
}

.action-icon {
    width: 40rpx;
    height: 40rpx;
    filter: var(--app-add-action-icon-filter, none);
}

.block-scroll {
    flex: 1;
    min-height: 0;
    max-height: calc(100vh - 360rpx); /* 稍微增高，让编辑区更贴近其他板块高度 */
    margin-right: 70rpx; /* 与 content-input-wrapper 保持一致，为右侧工具栏留出空间 */
    padding-right: 0;
    padding-bottom: 24rpx;
    overflow-y: auto; /* 容器可滚动 */
    overflow-x: hidden;
}

.block-card .content-textarea {
    min-height: 260rpx; /* 比之前略高，贴齐整体编辑区域比例 */
}

.block-card .quote-textarea {
    min-height: 220rpx;
}

.discussion-block {
    position: relative;
    padding-top: 8rpx;
    background: transparent;
}

.discussion-block.quote {
    background: transparent;
    border-color: transparent;
}

.discussion-block-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20rpx;
    margin-bottom: 18rpx;
}

.discussion-block-title-row {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
}

.discussion-order-label {
    flex-shrink: 0;
    font-size: 30rpx;
    line-height: 44rpx;
    color: var(--app-secondary-text, #4a4a4a);
}

.discussion-block-actions {
    position: relative;
    flex-shrink: 0;
    margin-top: 0;
    margin-bottom: 0;
    gap: 14rpx;
    flex-wrap: nowrap;
    align-items: center;
}

.icon-btn--discussion {
    width: 60rpx;
    height: 60rpx;
    background: transparent;
    border-radius: 14rpx;
}

.icon-btn--discussion:active {
    background: var(--app-control-press-bg, rgba(0, 0, 0, 0.06));
}

.icon-btn--discussion.disabled {
    opacity: 1;
    pointer-events: none;
}

.discussion-action-image {
    display: block;
    flex-shrink: 0;
    filter: var(--app-add-action-icon-filter, none);
    opacity: var(--app-add-action-icon-opacity, 1);
}

.discussion-action-image--muted {
    opacity: 0.32;
}

.discussion-action-image--up,
.discussion-action-image--down {
    width: 44rpx;
    height: 22rpx;
    transform: translateY(-1rpx);
}

.discussion-action-image--delete {
    width: 60rpx;
    height: 74rpx;
    transform: translateY(-4rpx);
}

.discussion-action-image--add {
    width: 32rpx;
    height: 42rpx;
    transform: translateY(-1rpx);
}

.discussion-insert-anchor {
    position: relative;
    width: 60rpx;
    height: 60rpx;
    flex-shrink: 0;
}

.discussion-insert-menu {
    position: absolute;
    top: 64rpx;
    right: 0;
    min-width: 144rpx;
    padding: 8rpx;
    border-radius: 14rpx;
    background: var(--app-elevated-bg, #ffffff);
    border: var(--app-surface-border-line, 1rpx solid rgba(0, 0, 0, 0.08));
    box-shadow: var(--app-surface-shadow, 0 12rpx 32rpx rgba(0, 0, 0, 0.14));
    z-index: 20;
    box-sizing: border-box;
}

.discussion-insert-option {
    height: 58rpx;
    padding: 0 20rpx;
    border-radius: 10rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 28rpx;
    color: var(--app-primary-text, #222);
    white-space: nowrap;
}

.discussion-insert-option:active {
    background: var(--app-control-active-bg, #f0f0f0);
}

.discussion-block .content-textarea,
.discussion-block .quote-textarea {
    width: 100%;
    height: auto;
    max-height: none;
    border: none;
    border-radius: 22rpx;
    padding: 52rpx 46rpx;
    background: var(--app-input-bg, #e8e8e8);
    color: var(--app-input-text, #9b9b9b);
    font-size: 32rpx;
    line-height: 1.5;
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    font-weight: 300;
    resize: none;
    overflow-y: auto;
    overflow-x: hidden;
    -webkit-appearance: none;
    appearance: none;
    box-sizing: border-box;
    outline: none;
    -webkit-overflow-scrolling: touch;
}

.discussion-block .content-textarea {
    min-height: 300rpx;
}

.discussion-block .quote-textarea {
    min-height: 240rpx;
}

/* 组诗样式 */
.series-block .series-subtitle {
    width: 100%;
    border: none;
    border-radius: 0;
    padding: 16rpx 60rpx; /* 与正文左右对齐 */
    margin-bottom: 32rpx; /* 增加与正文的距离 */
    font-size: 32rpx; /* 与正文一致 */
    background: transparent;
    line-height: 1.5;
    color: var(--app-input-text, #989090); /* 与正文颜色一致 */
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    font-weight: 700; /* 加粗 */
    height: auto;
    min-height: 60rpx;
    display: flex;
    align-items: center;
    box-sizing: border-box;
}

/* 小标题的 placeholder 样式 */
.subtitle-placeholder {
    color: var(--app-input-placeholder, #d0d0d0) !important; /* 更浅的颜色 */
    font-weight: 400 !important; /* placeholder 不加粗 */
}

.series-block .series-subtitle::-webkit-input-placeholder {
    color: var(--app-input-placeholder, #d0d0d0); /* 更浅的颜色 */
}

.series-block .series-subtitle::-moz-placeholder {
    color: var(--app-input-placeholder, #d0d0d0);
}

.series-block .series-subtitle:-ms-input-placeholder {
    color: var(--app-input-placeholder, #d0d0d0);
}

.series-block .series-subtitle::placeholder {
    color: var(--app-input-placeholder, #d0d0d0);
}

.container--series-compose .content-section {
    padding-left: 24rpx;
    padding-right: 24rpx;
}

.container--series-compose .main-input-area {
    padding-left: 18rpx;
    padding-right: 0;
}

.container--series-compose .block-scroll {
    max-height: none;
    margin-right: 108rpx;
    padding-bottom: 24rpx;
}

.container--series-compose .block-editor {
    gap: 28rpx;
}

.container--series-compose .series-block {
    padding-top: 8rpx;
}

.container--series-compose .series-block-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20rpx;
    margin-bottom: 18rpx;
}

.container--series-compose .series-block-title-row {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
}

.container--series-compose .series-order-label {
    flex-shrink: 0;
    font-size: 30rpx;
    line-height: 44rpx;
    color: var(--app-secondary-text, #4a4a4a);
}

.container--series-compose .series-block .series-subtitle {
    flex: 1;
    min-width: 0;
    margin-bottom: 0;
    padding: 0;
    font-size: 30rpx;
    line-height: 44rpx;
    color: var(--app-input-text, #6a6a6a);
    font-weight: 400;
}

.container--series-compose .subtitle-placeholder {
    color: var(--app-input-placeholder, #8c8c8c) !important;
    font-weight: 400 !important;
}

.series-block .series-highlight {
    width: 100%;
    border: 1rpx solid var(--app-border-color, #e0e0e0);
    border-radius: 12rpx;
    padding: 12rpx 16rpx;
    margin-bottom: 12rpx;
    font-size: 28rpx;
    background: var(--app-input-bg, #f7f9fb);
    line-height: 1.5;
    color: var(--app-primary-text, #333);
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    font-weight: 300;
    box-sizing: border-box;
}

.series-block .block-actions,
.series-block .insert-actions {
    margin-top: 20rpx;
    margin-bottom: 40rpx; /* 增加段落之间的间距 */
    justify-content: flex-end; /* 靠右对齐 */
}

.series-block .content-textarea {
    width: 100%;
    border: none;
    border-radius: 20rpx; /* 与普通诗歌一致 */
    padding: 60rpx; /* 与普通诗歌一致 */
    font-size: 32rpx; /* 与普通诗歌一致 */
    background: var(--app-input-bg, #E8E8E8); /* 与普通诗歌一致 */
    line-height: 1.5;
    color: var(--app-input-text, #989090);
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
    font-weight: 300;
    height: 450rpx; /* 固定高度 */
    resize: none;
    overflow-y: auto; /* 内容超出时显示滚动条 */
    overflow-x: hidden;
    -webkit-appearance: none;
    appearance: none;
    box-sizing: border-box;
    outline: none;
    -webkit-overflow-scrolling: touch;
}

.container--series-compose .series-block .content-textarea {
    min-height: 540rpx;
    height: 540rpx;
    padding: 52rpx 46rpx;
    border-radius: 22rpx;
    background: var(--app-input-bg, #e8e8e8);
    color: var(--app-input-text, #9b9b9b);
}

.container--series-compose .series-block-actions {
    flex-shrink: 0;
    margin-top: 0;
    margin-bottom: 0;
    gap: 14rpx;
    flex-wrap: nowrap;
    align-items: center;
}

.container--series-compose .icon-btn--series {
    width: 60rpx;
    height: 60rpx;
    background: transparent;
    border-radius: 14rpx;
}

.container--series-compose .icon-btn--series:active {
    background: var(--app-control-press-bg, rgba(0, 0, 0, 0.06));
}

.container--series-compose .icon-btn--series.disabled {
    opacity: 1;
    pointer-events: none;
}

.container--series-compose .series-action-image {
    display: block;
    flex-shrink: 0;
    filter: var(--app-add-action-icon-filter, none);
    opacity: var(--app-add-action-icon-opacity, 1);
}

.container--series-compose .series-action-image--muted {
    opacity: 0.32;
}

.container--series-compose .series-action-image--up,
.container--series-compose .series-action-image--down {
    width: 44rpx;
    height: 22rpx;
    transform: translateY(-1rpx);
}

.container--series-compose .series-action-image--delete {
    width: 60rpx;
    height: 74rpx;
    transform: translateY(-4rpx);
}

.container--series-compose .series-action-image--add {
    width: 32rpx;
    height: 42rpx;
    transform: translateY(-1rpx);
}

.discussion-preview {
    margin-top: 20rpx;
}

.discussion-sentence-card {
    background: var(--app-subtle-surface-bg, #f5f5f5);
    border-radius: 12rpx;
    padding: 24rpx;
}

.discussion-sentence-content {
    display: flex;
    flex-direction: column;
    gap: 8rpx;
}

.discussion-sentence-line {
    font-family: 'Inter', sans-serif;
    font-style: italic;
    font-weight: 600;
    font-size: 32rpx;
    line-height: 42rpx;
    color: var(--app-secondary-text, #6b6b6b);
    word-break: break-word;
}

.activity-mode-banner {
    margin-top: 12rpx;
    margin-bottom: 8rpx;
    padding: 14rpx 18rpx;
    border-radius: 12rpx;
    background: var(--app-subtle-surface-bg, #f5f6f7);
    border: 1rpx solid var(--app-border-color, #dddddd);
    text-align: center;
}

.activity-mode-label {
    font-size: 24rpx;
    color: var(--app-secondary-text, #666666);
}

.activity-mode-title {
    font-size: 24rpx;
    color: var(--app-primary-text, #333333);
    font-weight: 600;
}

.helper-text {
    margin-top: 12rpx;
    font-size: 24rpx;
    color: var(--app-muted-text, #888);
    text-align: center;
    opacity: 1;
    transition: opacity 1s ease-out;
}

.helper-text.fade-out {
    opacity: 0;
}

/* 响应式设计 - 小屏幕适配 */
@media screen and (max-width: 750rpx) {
    .content-textarea {
        font-size: 28rpx;
        padding: 20rpx;
        min-height: 180rpx;
    }
    
    .back-btn,
    .floating-action-btn {
        bottom: calc(68rpx + env(safe-area-inset-bottom));
        width: 124rpx;
        height: 92rpx;
    }

    .back-btn { left: 50rpx; }
    .floating-action-btn { right: 50rpx; }
    .back-icon { width: 136rpx; height: 136rpx; }
}

/* 响应式设计 - 大屏幕适配 */
@media screen and (min-width: 1200rpx) {
    .content-textarea {
        font-size: 32rpx;
        padding: 30rpx;
        min-height: 250rpx;
    }
    
    .back-btn,
    .floating-action-btn {
        width: 138rpx;
        height: 104rpx;
    }

    .back-icon { width: 152rpx; height: 152rpx; }
}

/* 响应式设计 - 超小屏幕适配 */
@media screen and (max-width: 600rpx) {
    .main-input-area {
        flex-direction: column;
    }
    
    .content-input-wrapper {
        margin-right: 0;
        margin-bottom: 20rpx;
    }
    
    .container--series-compose .block-scroll {
        margin-right: 0;
        padding-bottom: 24rpx;
    }

    .back-btn,
    .floating-action-btn {
        bottom: calc(64rpx + env(safe-area-inset-bottom));
    }

    .back-btn { left: 44rpx; }
    .floating-action-btn { right: 44rpx; }
}

.publish-input-placeholder {
    color: var(--app-input-placeholder, #d0d0d0);
}

.container--dark {
    background: #0f1115;
    color: #f4f1ea;
}

.container--dark .content-section {
    background: #0f1115;
}

.container--dark .content-textarea,
.container--dark .quote-textarea,
.container--dark .quote-popup-textarea,
.container--dark .discussion-block .content-textarea,
.container--dark .discussion-block .quote-textarea,
.container--dark .series-block .content-textarea,
.container--dark .series-highlight {
    background: #20252d;
    color: #d9dde6;
    border-color: rgba(255, 255, 255, 0.12);
}

.container--dark .series-subtitle,
.container--dark.container--series-compose .series-block .series-subtitle {
    color: #d9dde6;
}

.container--dark .subtitle-placeholder,
.container--dark .publish-input-placeholder {
    color: #737c89 !important;
}

.container--dark .discussion-editor,
.container--dark .tag-section,
.container--dark .quote-popup,
.container--dark .discussion-insert-menu {
    background: rgba(24, 28, 36, 0.96);
    border: 1rpx solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 10rpx 30rpx rgba(0, 0, 0, 0.28);
}

.container--dark .tag-header {
    border-bottom-color: rgba(255, 255, 255, 0.12);
}

.container--dark .tag-title,
.container--dark .section-title,
.container--dark .quote-popup-title,
.container--dark .discussion-insert-option,
.container--dark .activity-mode-title,
.container--dark .discussion-order-label,
.container--dark .series-order-label {
    color: #f4f1ea;
}

.container--dark .tag-count,
.container--dark .quote-count,
.container--dark .quote-popup-close,
.container--dark .quote-popup-count,
.container--dark .helper-text,
.container--dark .activity-mode-label {
    color: #8e96a3;
}

.container--dark .selected-tag,
.container--dark .hl-done,
.container--dark .quote-popup-btn {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
}

.container--dark .hl-clear,
.container--dark .icon-btn,
.container--dark .discussion-insert-option:active,
.container--dark .icon-btn:active {
    background: rgba(255, 255, 255, 0.10);
    color: #f4f1ea;
}

.container--dark .discussion-action-image,
.container--dark .series-action-image,
.container--dark .back-icon,
.container--dark .action-icon {
    filter: brightness(0) invert(1);
    opacity: 0.92;
}

.container--dark .activity-mode-banner,
.container--dark .discussion-sentence-card,
.container--dark .block-card.quote {
    background: rgba(255, 255, 255, 0.08);
    border-color: rgba(255, 255, 255, 0.12);
}

.container--dark .discussion-sentence-line {
    color: #c9ced8;
}

.selected-tag:active, .hl-done:active, .quote-popup-btn:active { opacity: 0.65; }

@media screen and (min-width: 680px) {
    .container {
        padding-left: calc(24px + var(--app-safe-area-left, 0px));
        padding-right: calc(24px + var(--app-safe-area-right, 0px));
        box-sizing: border-box;
    }

    .content-section {
        max-width: 760px;
        margin-left: auto;
        margin-right: auto;
        width: 100%;
    }
}
</style>
