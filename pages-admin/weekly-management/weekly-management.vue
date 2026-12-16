<template>
  <view class="weekly-admin-page" :style="[appThemeVars, pageInlineStyle]" :data-app-theme="appThemeMode">
    <view class="desk-header">
      <button class="plain back" aria-label="返回" @tap="back" :disabled="busy">‹</button>
      <text class="header-title">{{ heading }}</text>
      <button v-if="screen === 'home'" class="plain header-link" @tap="refreshAll" :disabled="busy || refreshing">刷新</button>
      <button v-else-if="draftKey" class="plain save-state" :class="{ danger: draftFailed }" :disabled="busy" @tap="leaveEditor">{{ busy ? '处理中…' : draftFailed ? '暂存失败 · 重试' : '暂存本机并退出' }}</button>
    </view>

    <template v-if="screen === 'home'">
      <view class="tabs">
        <button v-for="tab in tabs" :key="tab.id" :class="['plain', 'tab', { active: activeTab === tab.id }]" @tap="switchTab(tab.id)">{{ tab.label }}</button>
      </view>
      <scroll-view v-if="activeTab === 'featured'" class="scroll" scroll-y>
        <view class="section">
          <text class="hint">周刊首页展示前三期，留空时展示最新发布的三期。</text>
          <view v-for="(id, i) in featuredSelectedIds" :key="id" class="row">
            <text class="number">{{ i + 1 }}</text>
            <text class="grow name">{{ featuredNames[id] || '已隐藏或已删除' }}</text>
            <button class="plain icon" :disabled="!i || busy" @tap="moveFeatured(i, -1)">↑</button>
            <button class="plain icon" :disabled="i === featuredSelectedIds.length - 1 || busy" @tap="moveFeatured(i, 1)">↓</button>
            <button class="plain icon" :disabled="busy" @tap="toggleFeatured(id)">×</button>
          </view>
          <text class="subhead">已发布周刊</text>
          <view v-for="issue in publishedIssues" :key="issue._id" class="row" @tap="toggleFeatured(issue._id)">
            <text class="grow">{{ issue.title }}</text>
            <text class="positive">{{ featuredSelectedIds.includes(issue._id) ? '已推荐 ✓' : '＋ 推荐' }}</text>
          </view>
          <text v-if="!publishedIssues.length" class="empty">暂无已发布周刊</text>
        </view>
      </scroll-view>
      <view v-if="activeTab === 'featured'" class="dock">
        <button class="primary" :disabled="busy || refreshing || !featuredReady || !!homeError" @tap="saveFeatured">保存推荐顺序</button>
      </view>
      <scroll-view v-else class="scroll" scroll-y :key="activeTab">
        <view class="section">
          <view v-if="homeError" class="notice danger" @tap="refreshAll">{{ homeError }} · 点此重试</view>
          <view class="spread">
            <text v-if="topic" class="subhead">从活动投稿中选稿</text>
            <button v-else class="secondary compact open-candidates" @tap="openCandidateFolder">周刊候选 ›</button>
            <button class="primary compact create" @tap="startNew">＋ 新建{{ kindName }}</button>
          </view>
          <button v-if="!topic && legacyAvailable && !homeError && !refreshing" class="plain link" @tap="importLegacy">找回这台设备上的旧版周刊草稿 ›</button>
          <view v-if="resumeItems.length" class="draft-section">
            <view v-for="item in resumeItems" :key="item.key" class="resume" @tap="resume(item)">
              <view class="spread">
                <text class="note">{{ item.form.status === 'published' ? '修改中 · 线上版本不变' : item.fromFolder ? '本机草稿 · 周刊候选' : '本机草稿' }}</text>
                <button class="plain icon" aria-label="草稿操作" @tap.stop="draftOptions(item)">···</button>
              </view>
              <text class="name">{{ item.form.title || '未命名' + kindName }}</text>
              <text class="note">{{ rangeText(item.form) }}　·　已读 {{ item.count + item.held.length + item.skipped.length }} 首</text>
              <view class="spread">
                <text class="note">已选 {{ item.count }} 首 · 待定 {{ item.held.length }} 首</text>
                <text class="link">继续选诗 ›</text>
              </view>
            </view>
          </view>
          <view class="filters">
            <button v-for="status in statusOptions" :key="status.value" :class="['plain', { active: homeStatus === status.value }]" @tap="homeStatus = status.value">{{ status.label }}</button>
          </view>
          <view v-for="item in history" :key="item._id" class="row entry" @tap="openEdition(item)">
            <view class="grow">
              <text class="name">{{ item.title }}</text>
              <text class="note">{{ rangeText(item) }}　·　{{ item.count }} 首</text>
            </view>
            <text class="note">{{ item.status === 'draft' ? '继续编辑' : '编辑' }}</text>
            <button v-if="!topic || item.status === 'published'" class="plain icon" aria-label="更多操作" @tap.stop="editionOptions(item)">···</button>
          </view>
          <text v-if="!history.length && !homeError" class="empty">{{ refreshing ? '正在加载…' : homeStatus === 'draft' ? (resumeItems.length ? '暂无其他后台草稿' : '还没有草稿') : '暂无' + currentStatusText + '的' + kindName }}</text>
        </view>
      </scroll-view>
    </template>

    <template v-else-if="screen === 'source'">
      <scroll-view class="scroll" scroll-y>
        <view class="section">
          <template v-if="topic">
            <input class="field" v-model="activitySearch" placeholder="搜索活动名称" />
            <text v-if="activityError" class="notice danger" @tap="loadTopicSubmissionActivities">活动加载失败，点击重试</text>
            <text v-if="topicSubmissionActivitiesLoading" class="empty">正在加载活动…</text>
            <view v-for="activity in activityChoices" :key="activity._id" class="row" @tap="sourceActivity = activity._id">
              <view class="grow">
                <text class="name">{{ activity.title }}</text>
                <text v-if="activity.startTime" class="note">{{ rangeText(activity) }}</text>
              </view>
              <text class="positive" v-if="sourceActivity === activity._id">已选 ✓</text>
            </view>
          </template>
          <template v-else>
            <view v-if="sourceFrom !== 'info'" class="filters">
              <button :class="['plain', { active: !sourceFolder }]" @tap="sourceFolder = false">按发表日期</button>
              <button :class="['plain', 'choose-candidates', { active: sourceFolder }]" @tap="sourceFolder = true">周刊候选</button>
            </view>
            <text class="subhead">{{ sourceFolder ? '周刊统计周期' : '作品发表日期' }}</text>
            <view class="quick">
              <button class="secondary" @tap="setRange(7)">近 7 天</button>
              <button class="secondary" @tap="setRange(14)">近 14 天</button>
              <button class="secondary" @tap="setRange(0)">上周</button>
            </view>
            <view class="dates">
              <picker mode="date" :value="sourceStart" @change="sourceStart = $event.detail.value"><view class="field">{{ sourceStart }} ▾</view></picker>
              <text>至</text>
              <picker mode="date" :value="sourceEnd" @change="sourceEnd = $event.detail.value"><view class="field">{{ sourceEnd }} ▾</view></picker>
            </view>
            <text v-if="sourceFolder" class="hint">按加入候选的时间从新到旧阅读。日期只用于周刊和热榜统计，不过滤候选作品。</text>
            <text v-else class="hint">按发表时间从新到旧阅读，包含起止两天的原创诗歌。</text>
          </template>
          <text v-if="selectedIds.length || held.length" class="notice">切换范围会保留已选和待定作品。</text>
        </view>
      </scroll-view>
      <view class="dock"><button class="primary start" :disabled="topic && sourceActivity === null" @tap="applySource">{{ sourceFrom === 'info' ? '确定日期' : '开始选诗' }}</button></view>
    </template>

    <template v-else-if="screen === 'read' || screen === 'list'">
      <view class="source-bar">
        <button class="plain scope" @tap="editSource"><text class="clip">{{ sourceLabel }}</text> ▾</button>
        <button class="plain link" @tap="toggleList">{{ screen === 'read' ? '☷  作品列表' : '继续读诗 ›' }}</button>
      </view>
      <template v-if="screen === 'list'">
        <view class="search">
          <input class="field grow" :value="searchText" placeholder="搜索标题、作者、正文或标签" @input="search($event.detail.value)" />
          <button class="plain icon" v-if="searchText" @tap="search('')">清除</button>
        </view>
        <view class="filters inset">
          <button v-for="filter in filters" :key="filter.id" :class="['plain', { active: listFilter === filter.id }]" @tap="setFilter(filter.id)">{{ filter.label }}</button>
        </view>
        <scroll-view class="scroll" scroll-y @scrolltolower="moreList" :scroll-top="listPosition" @scroll="rememberList">
          <view class="section flush">
            <text v-if="listFilter === 'held'" class="hint">本稿全部待定作品，跨日期和活动保留。</text>
            <text v-if="listFilter === 'held' && checkError" class="notice danger" @tap="checkSelection(true)">{{ checkError }} · 点击重试</text>
            <view v-for="post in listRows" :key="post.postId" class="row" @tap="readPost(post)">
              <view class="grow">
                <text class="name">{{ displayTitle(post) }}</text>
                <text class="note">{{ byline(post) }}</text>
                <text class="excerpt">{{ post.copy }}</text>
              </view>
              <button v-if="post.missing" class="plain danger" @tap.stop="removeHeld(post.postId)">移除</button>
              <view v-else-if="fromFolder && listFilter !== 'held'" class="candidate-actions">
                <text :class="['flag', post.mark]">{{ post.label }} ›</text>
                <button class="plain remove-candidate" @tap.stop="removeCandidate(post.postId)" :disabled="busy || listLoading || advancing">移出候选</button>
              </view>
              <text v-else :class="['flag', post.mark]">{{ post.label }} ›</text>
            </view>
            <text v-if="listLoading" class="empty">正在加载作品…</text>
            <text v-else-if="readError" class="empty danger" @tap="retryReading">{{ readError }} · 点击重试</text>
            <button v-else-if="canAppend" class="plain link full" @tap="moreList">继续加载 · {{ pool.length }} / {{ poolTotal }}</button>
            <text v-else-if="!listRows.length" class="empty">{{ emptyPoolText }}</text>
            <text v-else class="empty">共 {{ listRows.length }} 首</text>
          </view>
        </scroll-view>
      </template>
      <template v-else>
        <view class="context" v-if="reviewMode || searchText">
          <text class="grow clip">{{ reviewLabel }}</text>
          <button class="plain link" @tap="exitReview">{{ reviewMode ? '返回清单' : '清除搜索' }}</button>
        </view>
        <scroll-view class="scroll" scroll-y :key="currentId || 'empty'" :scroll-top="readerTop" @scroll="rememberReader">
          <view class="paper" v-if="currentPost && !currentPost.missing">
            <view class="birds"></view>
            <view class="counter"><text>{{ progress }}</text><text :class="['flag', currentMark]">{{ markText(currentMark) }}</text></view>
            <text class="poem-title">{{ displayTitle(currentPost) }}</text>
            <text class="note">{{ byline(currentPost) }}</text>
            <template v-if="currentPost.seriesBlocks && currentPost.seriesBlocks.length">
              <view v-for="(part, i) in currentPost.seriesBlocks" :key="i" class="stanza">
                <text v-if="part.subtitle" class="part">{{ part.subtitle }}</text>
                <text class="poem">{{ part.content }}</text>
              </view>
            </template>
            <text v-else class="poem stanza">{{ currentPost.content || currentPost.copy }}</text>
            <view class="spread tail">
              <text class="note">{{ currentPost.votes || 0 }} 赞　{{ currentPost.comments || 0 }} 评论</text>
              <button class="plain link" @tap="viewPostDetail(currentId)">查看原帖 ›</button>
            </view>
          </view>
          <view v-else class="empty">
            <text v-if="listLoading || advancing">正在寻找下一首…</text>
            <text v-else-if="readError" class="danger" @tap="retryReading">{{ readError }} · 点击重试</text>
            <template v-else>
              <text>{{ pool.length ? '当前范围已读完' : emptyPoolText }}</text>
              <button class="plain link full" @tap="showList('all')">查看作品列表</button>
              <button v-if="held.length" class="plain link full" @tap="showList('held')">复审待定作品</button>
            </template>
          </view>
        </scroll-view>
        <view class="decisions">
          <button class="plain" :disabled="advancing || (!undoStep && !canPrev)" @tap="undoOrPrevious">{{ undoStep ? '↶ 撤销' : '上一首' }}</button>
          <button class="secondary skip" :disabled="!canDecide" @tap="decide('skipped')">跳过</button>
          <button class="secondary hold" :disabled="!canDecide" @tap="decide('held')">待定</button>
          <button class="primary pick" :disabled="!canDecide" @tap="decide('picked')">{{ currentMark === 'picked' ? '保留并继续' : '选入并继续' }} →</button>
        </view>
      </template>
      <view class="dock counts">
        <button class="plain" @tap="showList('held')">待定 {{ held.length }}</button>
        <button class="plain" @tap="showOrder">已选 {{ selectedIds.length }} / {{ limit }}</button>
        <button class="plain link" @tap="showOrder">编排与发布 ›</button>
      </view>
    </template>

    <template v-else-if="screen === 'order'">
      <view class="source-bar">
        <text>已选 {{ selectedIds.length }} / {{ limit }} 首</text>
        <button class="plain link" :disabled="!undoStep" @tap="undoOrPrevious">↶ 撤销上一步</button>
      </view>
      <scroll-view class="scroll" scroll-y>
        <view class="section flush">
          <text class="hint" v-if="checking">正在核对作品…</text>
          <text class="notice danger" v-if="checkError" @tap="checkSelection()">{{ checkError }} · 点击重试</text>
          <view v-for="(post, i) in ordered" :key="post.postId" class="row">
            <text class="number">{{ i + 1 }}</text>
            <view class="grow" @tap="readSelected(post)">
              <text class="name">{{ displayTitle(post) }}</text>
              <text class="note">{{ byline(post) }}</text>
              <text v-if="post.warning" :class="['warning', { danger: post.missing }]">{{ post.warning }}</text>
            </view>
            <view class="moves">
              <button class="plain icon" :disabled="!i" @tap="movePoem(i, -1)">↑</button>
              <button class="plain icon" :disabled="i === ordered.length - 1" @tap="movePoem(i, 1)">↓</button>
              <button class="plain icon" aria-label="移出已选" @tap="removePoem(i)">×</button>
            </view>
          </view>
          <text v-if="!selectedIds.length" class="empty">还没有选入作品</text>
          <button class="plain link full" v-if="held.length" @tap="showList('held')">回看待定的 {{ held.length }} 首 ›</button>
          <button class="plain link full" @tap="returnToReading">＋ 继续选诗</button>
        </view>
      </scroll-view>
      <view class="dock">
        <button class="primary" @tap="screen = 'info'">填写{{ kindName }}信息 →</button>
      </view>
    </template>

    <template v-else-if="screen === 'info'">
      <scroll-view class="scroll" scroll-y>
        <view class="section">
          <text class="label">{{ kindName }}标题</text>
          <input class="field" v-model="form.title" @blur="form.title = $event.detail.value" maxlength="48" :placeholder="topic ? '填写主题名称' : '如 什么周刊 · 第 28 期'" />
          <template v-if="topic">
            <text class="label">主题摘要（选填）</text>
            <textarea class="field area" v-model="form.summary" @blur="form.summary = $event.detail.value" maxlength="200" placeholder="介绍这一组作品" />
          </template>
          <template v-else>
            <text class="label">书架小标题（选填）</text>
            <input class="field" v-model="form.shelfTitle" @blur="form.shelfTitle = $event.detail.value" maxlength="8" placeholder="如 第 28 期，最多 8 个字" />
          </template>
          <text class="label">{{ topic ? '主题展示日期 · 不影响活动投稿范围' : '周刊日期 · 与选稿范围同步' }}</text>
          <view class="dates" v-if="topic">
            <picker mode="date" :value="form.periodStart" @change="onTopicPeriodStartChange"><view class="field">{{ form.periodStart }} ▾</view></picker>
            <text>至</text>
            <picker mode="date" :value="form.periodEnd" @change="onTopicPeriodEndChange"><view class="field">{{ form.periodEnd }} ▾</view></picker>
          </view>
          <view v-else class="field spread" @tap="editSource"><text>{{ rangeText(form) }}</text><text class="link">更改 ›</text></view>
          <text class="label">封面（选填）</text>
          <view class="cover-row">
            <view class="cover" @tap="chooseCoverImage(topic ? 'topic' : 'issue')">
              <image v-if="cover" :src="cover" class="cover-image" mode="aspectFill" @error="coverError = true" />
              <text v-else>＋</text>
            </view>
            <view class="grow">
              <button class="plain link" @tap="chooseCoverImage(topic ? 'topic' : 'issue')">{{ cover ? '更换封面' : '上传封面' }}</button>
              <text class="note">裁剪为 3:4 竖版</text>
              <text class="danger note" v-if="coverError">封面暂不可用，请重新选择或移除。</text>
              <button v-if="cover || form.coverImage" class="plain" @tap="removeCover">移除</button>
            </view>
          </view>
          <template v-if="!topic">
            <text class="label">首页轮播文案（选填）</text>
            <textarea class="field area" v-model="form.heroItemsText" @blur="form.heroItemsText = $event.detail.value" maxlength="726" placeholder="每行一条，最多 6 条，每条 120 字" />
          </template>
          <text v-if="form.status !== 'draft'" class="notice">修改只暂存在本机，确认发布后才会对读者生效。</text>
        </view>
      </scroll-view>
      <view class="dock">
        <button class="secondary" @tap="saveDraft" :disabled="busy">保存草稿</button>
        <button class="primary preview-btn" @tap="preview" :disabled="busy || checking">{{ checking ? '核对中…' : '预览发布' }}</button>
      </view>
    </template>

    <template v-else-if="screen === 'preview'">
      <scroll-view class="scroll" scroll-y>
        <view class="section">
          <view class="cover-row">
            <view class="cover">
              <image v-if="previewCover" class="cover-image" :src="previewCover" mode="aspectFill" />
              <text v-else class="book-title">{{ form.title }}</text>
            </view>
            <view class="grow">
              <text class="name">{{ form.title }}</text>
              <text class="note">{{ rangeText(form) }} · {{ ordered.length }} 首</text>
              <text class="hint">{{ topic ? form.summary : form.shelfTitle }}</text>
            </view>
          </view>
          <text v-if="!topic && form.heroItemsText" class="notice pre">{{ form.heroItemsText }}</text>
          <text v-if="!topic && form.status === 'draft'" class="notice">发布成功后会清空你的「周刊候选」，包括未选入的作品。普通收藏不受影响。</text>
          <WeeklyPreview :items="ordered" :theme="appThemeMode" @open="readSelected" />
          <view class="spread"><text class="subhead">收录顺序</text><button class="plain link" @tap="showOrder" :disabled="busy">调整顺序 ›</button></view>
          <view v-for="(post, i) in ordered" :key="post.postId" class="row" @tap="readSelected(post)">
            <text class="number">{{ i + 1 }}</text>
            <view class="grow"><text class="name">{{ displayTitle(post) }}</text><text class="note">{{ byline(post) }}</text><text class="warning" v-if="post.warning">{{ post.warning }}</text></view>
          </view>
          <text v-if="held.length" class="hint">另有 {{ held.length }} 首待定，不会发布。</text>
        </view>
      </scroll-view>
      <view class="dock">
        <button class="secondary" @tap="saveDraft" :disabled="busy">保存草稿</button>
        <button class="primary release" @tap="confirmRelease" :disabled="busy">{{ busy ? '发布中…' : form.status === 'published' ? '确认更新' : '确认发布' }}</button>
      </view>
    </template>
  </view>
  <app-overlay-host />
</template>

<script>
import WeeklyPreview from './WeeklyPreview.vue';
import { getCurrentUserId } from '@/utils/auth.js';
import { getSystemInfoCompat } from '@/utils/system-info.js';
import { uploadFile } from '@/utils/uploader.js';
import fileUrlCache from '@/_utils/file-url-cache';
import { listAdminActivities } from '@/api-cache/admin-activities.js';
import { setWeeklyCandidate } from '@/api-cache/weekly-candidates.js';
import {
  inspectAdminWeeklyPosts,
  listAdminWeeklyIssues,
  createAdminWeeklyIssue,
  updateAdminWeeklyIssue,
  publishAdminWeeklyIssue,
  archiveAdminWeeklyIssue,
  deleteAdminWeeklyIssue,
  listAdminWeeklyCandidatePosts,
  listAdminWeeklySubmissionPosts,
  listAdminWeeklyFeaturedIssues,
  updateAdminWeeklyFeaturedIssues,
  listAdminWeeklyTopics,
  createAdminWeeklyTopic,
  updateAdminWeeklyTopic,
  publishAdminWeeklyTopic,
  archiveAdminWeeklyTopic
} from '@/api-cache/admin-weekly.js';
import { invalidateWeeklyContent } from '@/api-cache/weekly.js';

function splitLines(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map(item => item.trim())
    .filter(Boolean);
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// 未设置日期时使用包含今天在内的最近七个自然日。
function applyDefaultPeriod(form) {
  if (String(form.periodStart || '').trim() || String(form.periodEnd || '').trim()) return;
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 6);
  form.periodStart = formatDate(start);
  form.periodEnd = formatDate(end);
}

function createIssueForm() {
  return {
    issueId: '',
    title: '',
    coverImage: '',
    shelfTitle: '',
    periodStart: '',
    periodEnd: '',
    status: 'draft',
    heroItemsText: '',
    featuredPostIds: [],
    topicIds: [],
    expectedUpdatedAt: 0
  };
}

function createTopicForm() {
  return {
    topicId: '',
    title: '',
    coverImage: '',
    summary: '',
    periodStart: '',
    periodEnd: '',
    status: 'draft',
    expectedUpdatedAt: 0,
    selectedPostIds: []
  };
}


function validPeriod(start, end) {
  const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && formatDate(value + 'T00:00:00') === value;
  return valid(start) && valid(end) && start <= end;
}

const toast = title => uni.showToast({ title, icon: 'none' });
const copy = value => JSON.parse(JSON.stringify(value));
const unique = ids => [...new Set(ids.filter(Boolean))];

function newSession() {
  return {
    draftKey: '', draftFailed: false, sourceFrom: 'home', sourceStart: '', sourceEnd: '', sourceActivity: null,
    fromFolder: false, sourceFolder: false,
    activitySearch: '', activeId: '', held: [], skipped: [], undoStep: null, currentId: '', reviewedFrom: '',
    reviewMode: '', reviewQueue: [], resumeId: '', listFilter: 'all', listFrom: 'read',
    listPosition: 0, readerTop: 0, lastListTop: 0, lastReaderTop: 0, fromList: false,
    poolTotal: 0, periodMore: false, periodOffset: 0, topicOffset: 0,
    book: {}, periodPosts: [], topicSubmissions: [], periodKeyword: '', topicSubmissionKeyword: '',
    topicSubmissionActivityId: '', topicSubmissionsHasMore: false, advancing: false,
    periodPostsLoading: false, topicSubmissionsLoading: false, readError: '', checkError: '', checking: false,
    issueForm: createIssueForm(), topicForm: createTopicForm(),
    issueCoverPendingPath: '', topicCoverPendingPath: '', issueCoverPreview: '', topicCoverPreview: '',
    coverError: false, fallbackCover: ''
  };
}

export default {
  components: { WeeklyPreview },
  data() {
    return {
      ...newSession(),
      pageInlineStyle: {}, activeTab: 'issues', screen: 'home', homeStatus: 'draft',
      tabs: [{ id: 'issues', label: '周刊选诗' }, { id: 'topics', label: '主题精选' }, { id: 'featured', label: '往期推荐' }],
      statusOptions: [{ value: 'draft', label: '草稿' }, { value: 'published', label: '已发布' }, { value: 'archived', label: '已隐藏' }],
      filters: [{ id: 'all', label: '全部' }, { id: 'todo', label: '待读' }, { id: 'held', label: '待定' }, { id: 'skipped', label: '已跳过' }],
      issues: [], topics: [], owner: '', drafts: [], legacyAvailable: false, homeError: '', refreshing: false,
      topicSubmissionActivities: [], topicSubmissionActivitiesLoading: false, activityError: false,
      periodRequestId: 0, topicSubmissionRequestId: 0, session: 0, inspectId: 0,
      featuredSelectedIds: [], featuredReady: false, busy: false, topicSaving: false, topicPublishing: false
    };
  },
  computed: {
    topic() { return this.activeTab === 'topics'; },
    kindName() { return this.topic ? '主题' : '周刊'; },
    form() { return this.topic ? this.topicForm : this.issueForm; },
    limit() { return this.topic ? 50 : 30; },
    cover() { return this.topic ? this.topicCoverPreview : this.issueCoverPreview; },
    previewCover() { return this.cover || this.fallbackCover; },
    selectedIds() { return this.topic ? this.topicForm.selectedPostIds : this.issueForm.featuredPostIds; },
    pool() { return this.topic ? this.topicSubmissions : this.periodPosts; },
    searchText() { return this.topic ? this.topicSubmissionKeyword : this.periodKeyword; },
    canAppend() { return this.listFilter !== 'held' && this.hasMore; },
    hasMore() { return this.topic ? this.topicSubmissionsHasMore : this.periodMore; },
    listLoading() { return this.topic ? this.topicSubmissionsLoading : this.periodPostsLoading; },
    heading() {
      const labels = { home: '周刊管理', source: this.topic ? '选择投稿活动' : '选稿范围', order: '已选编排', info: this.kindName + '信息', preview: '发布预览' };
      return labels[this.screen] || (this.topic ? '主题精选' : '周刊选诗');
    },
    currentStatusText() { return this.statusOptions.find(o => o.value === this.homeStatus).label; },
    resumeItems() { return this.drafts.filter(d => d.tab === this.activeTab); },
    history() {
      return (this.topic ? this.topics : this.issues)
        .filter(item => item.status === this.homeStatus && !(item.status === 'draft' && this.resumeItems.some(d => d.id === item._id)))
        .map(item => ({ ...item, count: (item.selectedPostIds || item.featuredPostIds || []).length }));
    },
    publishedIssues() { return this.issues.filter(item => item.status === 'published'); },
    featuredNames() { return Object.fromEntries(this.publishedIssues.map(item => [item._id, item.title])); },
    topicSubmissionActivityOptions() {
      return [{ _id: '', title: '全部活动' }, ...this.topicSubmissionActivities];
    },
    topicSubmissionActivityIndex() {
      return Math.max(0, this.topicSubmissionActivityOptions.findIndex(item => item._id === this.topicSubmissionActivityId));
    },
    activityChoices() {
      return this.topicSubmissionActivityOptions.filter(a => !a._id || a.title.includes(this.activitySearch.trim()));
    },
    sourceLabel() {
      if (this.fromFolder) return '周刊候选 · ' + this.poolTotal + ' 首';
      if (this.topic && this.topicSubmissionActivityId && !this.topicSubmissionActivityIndex) return '原活动 · 投稿';
      return this.topic ? (this.topicSubmissionActivityOptions[this.topicSubmissionActivityIndex].title + ' · 投稿') :
        this.form.periodStart.slice(5) + ' — ' + this.form.periodEnd.slice(5) + ' · 原创';
    },
    emptyPoolText() {
      if (this.searchText || this.listFilter !== 'all') return '暂无匹配作品';
      return this.fromFolder ? '暂无候选。读到喜欢的原创诗歌时，点「收藏」加入「周刊候选」。' : '这个范围内暂无作品';
    },
    marks() {
      const map = {};
      this.skipped.forEach(id => { map[id] = 'skipped'; });
      this.held.forEach(id => { map[id] = 'held'; });
      this.selectedIds.forEach(id => { map[id] = 'picked'; });
      return map;
    },
    currentMark() { return this.marks[this.currentId] || 'todo'; },
    currentPost() { return this.book[this.currentId]; },
    canDecide() { return !!(!this.advancing && !this.listLoading && this.currentPost && !this.currentPost.missing); },
    readIds() { return this.reviewMode ? this.reviewQueue : this.pool.map(p => p.postId); },
    canPrev() { return this.readIds.indexOf(this.currentId) > 0; },
    progress() {
      const n = this.readIds.indexOf(this.currentId) + 1;
      return n ? n + ' / ' + (this.reviewMode ? this.readIds.length : this.poolTotal || this.pool.length) : '复读';
    },
    reviewLabel() {
      if (this.reviewMode) return this.reviewMode === 'held' ? '复审待定' : '复读已选';
      return '搜索 · ' + this.searchText;
    },
    listRows() {
      const keyword = this.searchText.trim().toLowerCase();
      const records = this.listFilter === 'held' ? this.held.map(id => this.postFor(id)) : this.pool;
      return records.map(p => {
        const mark = this.marks[p.postId] || 'todo';
        return { ...p, mark, label: this.markText(mark) };
      }).filter(p => {
        if (this.listFilter === 'held') return !keyword || [p.title, p.content, p.authorName, p.activityTitle].join(' ').toLowerCase().includes(keyword);
        return this.listFilter === 'all' || p.mark === this.listFilter;
      });
    },
    pastSelections() {
      const map = {};
      for (const entry of [...this.issues, ...this.topics]) {
        if (entry.status !== 'published' || entry._id === this.activeId) continue;
        for (const id of entry.featuredPostIds || entry.selectedPostIds || []) {
          if (!map[id]) map[id] = entry.title;
        }
      }
      return map;
    },
    ordered() {
      return this.selectedIds.map(id => {
        const post = this.postFor(id);
        const warnings = [];
        if (post.missing) warnings.push('已隐藏或删除，请移出');
        if (post.authorCount > 1) warnings.push('同作者 ' + post.authorCount + ' 首');
        if (this.pastSelections[id]) warnings.push('曾收录于《' + this.pastSelections[id] + '》');
        const date = formatDate(post.createTime);
        if (this.topic && post.activityId && this.topicSubmissionActivityId && post.activityId !== this.topicSubmissionActivityId) warnings.push('来自其他活动');
        if (!this.topic && date && (date < this.form.periodStart || date > this.form.periodEnd)) warnings.push('不在当期日期内');
        return { ...post, warning: warnings.join(' · ') };
      });
    }
  },
  watch: {
    form: { deep: true, handler() { this.persist(); } }
  },
  onLoad(options = {}) {
    this.setupHeaderLayout();
    this.owner = getCurrentUserId() || '';
    this.restoreDrafts();
    // 从「我的收藏」直接看候选时只取清单，开始选稿后再加载往期信息。
    this._historyDeferred = options.source === 'candidates';
    if (this._historyDeferred) this.openCandidateFolder();
    else this.refreshAll();
    uni.$on('weekly-cover-cropped', this.onWeeklyCoverCropped);
    uni.$on('weekly-topic-cover-cropped', this.onTopicCoverCropped);
  },
  onShow() {
    const owner = getCurrentUserId() || '';
    if (owner !== this.owner) {
      this.resetEditor();
      this.owner = owner;
      this.issues = [];
      this.topics = [];
      this.restoreDrafts();
      this.refreshAll();
    }
  },
  onBackPress(e) {
    if (e.from === 'navigateBack' || this.screen === 'home') return false;
    this.back();
    return true;
  },
  onHide() { this.persist(); },
  onUnload() {
    this.persist();
    this.stopRequests();
    uni.$off('weekly-cover-cropped', this.onWeeklyCoverCropped);
    uni.$off('weekly-topic-cover-cropped', this.onTopicCoverCropped);
  },
  methods: {
    setupHeaderLayout() {
      try {
        const systemInfo = getSystemInfoCompat();
        const safeAreaTop = (systemInfo.safeAreaInsets && systemInfo.safeAreaInsets.top) || systemInfo.statusBarHeight || 0;
        if (safeAreaTop > 0) {
          this.pageInlineStyle = { '--weekly-admin-safe-area-top': `${safeAreaTop}px` };
        }
      } catch (error) {
        console.warn('[weekly-management] setup header layout failed:', error);
      }
    },

    formatDate,
    rangeText(item) { return [formatDate(item.periodStart || item.startTime), formatDate(item.periodEnd || item.endTime)].filter(Boolean).join(' — '); },
    displayTitle(post) { return post.title && post.title !== 'Untitled' ? post.title : '无标题'; },
    markText(mark) { return ({ picked: '已选', held: '待定', skipped: '已跳过', todo: '待读' })[mark]; },
    byline(post) {
      return [post.authorName, this.topic && post.activityTitle, formatDate(post.createTime)].filter(Boolean).join(' · ');
    },
    postFor(postId) { return this.book[postId] || { postId, title: '正在核对…' }; },
    getPostTitle(id) { return this.book[id]?.title || '无标题'; },
    remember(posts) {
      posts.forEach(post => {
        const postId = post.postId || post._id;
        if (postId) this.book[postId] = { authorCount: this.book[postId]?.authorCount || 0, ...post, postId };
      });
    },
    async fetchEditions(topic) {
      const rows = [];
      const list = topic ? listAdminWeeklyTopics : listAdminWeeklyIssues;
      while (true) {
        const res = await list({ context: this, limit: 50, skip: rows.length, summaryOnly: true });
        const page = (topic ? res.topics : res.issues) || [];
        rows.push(...page);
        if (!res.hasMore || !page.length) return rows;
      }
    },
    async loadIssues() { this.issues = await this.fetchEditions(false); },
    async loadTopics() { this.topics = await this.fetchEditions(true); },
    async refreshAll() {
      if (this.refreshing) return;
      this._historyDeferred = false;
      this.refreshing = true;
      this.homeError = '';
      try {
        await Promise.all([this.loadIssues(), this.loadTopics(), this.loadFeatured()]);
      } catch (error) {
        this.homeError = error.message || '加载失败';
        toast(this.homeError);
      } finally {
        this.refreshing = false;
      }
    },
    async loadFeatured() {
      this.featuredReady = false;
      const result = await listAdminWeeklyFeaturedIssues({ context: this });
      this.featuredSelectedIds = unique(result.issueIds || []);
      this.featuredReady = true;
    },
    switchTab(tab) {
      if (this.busy) return;
      this.activeTab = tab;
      this.homeStatus = 'draft';
    },
    toggleFeatured(id) {
      if (this.busy) return;
      const i = this.featuredSelectedIds.indexOf(id);
      if (i >= 0) this.featuredSelectedIds.splice(i, 1);
      else if (this.featuredSelectedIds.length >= 20) toast('最多保留 20 期推荐');
      else this.featuredSelectedIds.push(id);
    },
    moveFeatured(i, step) { this.featuredSelectedIds.splice(i + step, 0, this.featuredSelectedIds.splice(i, 1)[0]); },
    async saveFeatured() {
      if (this.busy || !this.featuredReady) return;
      this.busy = true;
      try {
        await updateAdminWeeklyFeaturedIssues(this.featuredSelectedIds, { context: this });
        invalidateWeeklyContent();
        toast('已更新往期推荐');
      } catch (error) { toast(error.message || '保存失败'); }
      finally { this.busy = false; }
    },

    // 只在本机保存编辑元数据与作品 ID。每次恢复重新获取公开作品，避免展示已隐藏的正文。
    restoreDrafts() {
      this.drafts = [];
      this.legacyAvailable = false;
      if (!this.owner) return;
      try {
        const saved = uni.getStorageSync('WEEKLY_DESK_1:' + this.owner);
        if (Array.isArray(saved)) this.drafts = saved;
        if (this.drafts.length) this.activeTab = this.drafts[0].tab;
        const old = uni.getStorageSync('WEEKLY_ADMIN_ISSUE_DRAFT');
        this.legacyAvailable = !!(old?.issueFormVisible && old.issueForm);
      } catch (_) { toast('读取本机草稿失败'); }
    },
    importLegacy() {
      uni.showModal({
        title: '导入旧版草稿',
        content: '旧版没有记录编辑账号。确认是你在这台设备上的草稿后，将它另存为新稿，不会改动已发布周刊。',
        confirmText: '导入',
        success: res => {
          if (!res.confirm) return;
          const old = uni.getStorageSync('WEEKLY_ADMIN_ISSUE_DRAFT');
          if (!old?.issueForm) return;
          const { title, shelfTitle, heroItemsText, coverImage, periodStart, periodEnd, featuredPostIds, topicIds } = old.issueForm;
          const form = {
            ...createIssueForm(), title: title || '', shelfTitle: shelfTitle || '', heroItemsText: heroItemsText || '',
            periodStart, periodEnd, coverImage: coverImage || '', topicIds: topicIds || [], featuredPostIds: unique(featuredPostIds || [])
          };
          applyDefaultPeriod(form);
          this.resume({ key: this.newKey(), id: '', form, held: [], skipped: [], currentId: '', search: old.periodKeyword });
          if (!this.draftFailed) {
            uni.removeStorageSync('WEEKLY_ADMIN_ISSUE_DRAFT');
            this.legacyAvailable = false;
          }
        }
      });
    },
    writeDrafts(rows) {
      this.drafts = rows;
      try {
        uni.setStorageSync('WEEKLY_DESK_1:' + this.owner, rows);
        this.draftFailed = false;
        return true;
      } catch (_) {
        if (!this.draftFailed) toast('本机暂存失败，请及时保存草稿');
        this.draftFailed = true;
        return false;
      }
    },
    persist() {
      if (!this.draftKey || this.screen === 'home') return;
      if (!this.owner) { this.draftFailed = true; return; }
      const draft = {
        key: this.draftKey, id: this.activeId, tab: this.activeTab, form: copy(this.form), count: this.selectedIds.length,
        currentId: this.reviewMode ? this.resumeId : this.currentId, search: this.searchText, fromFolder: this.fromFolder,
        held: [...this.held], skipped: [...this.skipped], activityId: this.topicSubmissionActivityId,
        pending: this.topic ? this.topicCoverPendingPath : this.issueCoverPendingPath
      };
      this.writeDrafts([draft, ...this.drafts.filter(d => d.key !== draft.key)]);
    },
    discard(key) {
      if (this.owner) this.writeDrafts(this.drafts.filter(d => d.key !== key));
    },
    draftOptions(item) {
      const choices = item.id ? ['另存为新稿', '放弃本机修改'] : ['删除本机草稿'];
      uni.showActionSheet({ itemList: choices, success: ({ tapIndex }) => {
        if (item.id && tapIndex === 0) {
          const draft = copy(item);
          draft.id = '';
          draft.key = this.newKey();
          draft.form[this.topic ? 'topicId' : 'issueId'] = '';
          draft.form.status = 'draft';
          draft.form.expectedUpdatedAt = 0;
          this.resume(draft);
          return;
        }
        uni.showModal({ title: choices[tapIndex], content: '仅移除此设备上的编辑进度，后台内容会保留。', confirmText: '确认移除',
          success: res => { if (res.confirm) this.discard(item.key); } });
      } });
    },
    editionOptions(item) {
      const topic = this.topic;
      const choices = [];
      if (item.status === 'published') choices.push({ name: '隐藏', run: topic ? archiveAdminWeeklyTopic : archiveAdminWeeklyIssue });
      if (!topic) choices.push({ name: '删除', run: deleteAdminWeeklyIssue });
      if (!choices.length) return this.openEdition(item);
      uni.showActionSheet({ itemList: choices.map(c => c.name), success: ({ tapIndex }) => {
        const choice = choices[tapIndex];
        uni.showModal({
          title: choice.name + (topic ? '主题' : '周刊'),
          content: '确认' + choice.name + '《' + item.title + '》？' + (choice.name === '删除' ? '删除后无法在此恢复。' : '读者将无法访问。'),
          confirmText: '确认' + choice.name,
          success: async res => {
            if (!res.confirm || this.busy) return;
            this.busy = true;
            try {
              await choice.run({ [topic ? 'topicId' : 'issueId']: item._id, context: this });
              invalidateWeeklyContent();
              await this.refreshAll();
              toast('已' + choice.name);
            } catch (error) { toast(error.message || '操作失败'); }
            finally { this.busy = false; }
          }
        });
      } });
    },
    newKey() { return this.activeTab + ':' + Date.now() + ':' + Math.random().toString(36).slice(2); },
    leaveEditor() {
      if (this.busy) return;
      this.persist();
      if (this.draftFailed) {
        return uni.showModal({
          title: '暂存失败',
          content: '最新进度未写入本机。可以继续编辑并重试，或放弃未保存的进度。',
          confirmText: '继续编辑', cancelText: '仍然退出',
          success: result => { if (result.cancel) this.resetEditor(); }
        });
      }
      this.resetEditor();
    },
    stopRequests() {
      clearTimeout(this.searchTimer);
      this.periodRequestId++;
      this.topicSubmissionRequestId++;
      this.session++;
      this.inspectId++;
    },
    resetEditor() {
      this.stopRequests();
      this.screen = 'home';
      Object.assign(this, newSession());
    },
    back() {
      if (this.busy) return;
      if (this.screen === 'home') return this.goBack();
      if (this.fromFolder && !this.draftKey && (this.screen === 'list' || (this.screen === 'read' && !this.fromList))) {
        return this._historyDeferred ? this.goBack() : this.resetEditor();
      }
      if (this.screen === 'preview') this.screen = 'info';
      else if (this.screen === 'info') this.showOrder();
      else if (this.screen === 'order') this.returnToReading();
      else if (this.screen === 'list') this.toggleList();
      else if (this.screen === 'source' && this.sourceFrom !== 'home') this.screen = this.sourceFrom;
      else if (this.reviewMode) this.exitReview();
      else if (this.screen === 'read' && this.fromList) this.screen = 'list';
      else this.leaveEditor();
    },
    startNew() {
      this.resetEditor();
      applyDefaultPeriod(this.form);
      this.editSource();
    },
    openCandidateFolder() {
      this.resetEditor();
      applyDefaultPeriod(this.form);
      this.fromFolder = true;
      this.screen = 'list';
      return this.beginReading();
    },
    ensureDraft() {
      if (!this.draftKey) this.draftKey = this.newKey();
      if (this._historyDeferred) this.refreshAll();
    },
    editSource() {
      if (this.advancing || this.busy) return;
      this.sourceFrom = this.screen;
      this.sourceFolder = this.fromFolder;
      this.activitySearch = '';
      this.sourceStart = this.form.periodStart;
      this.sourceEnd = this.form.periodEnd;
      this.sourceActivity = this.screen === 'home' ? null : this.topicSubmissionActivityId;
      this.screen = 'source';
      if (this.topic) this.loadTopicSubmissionActivities();
    },
    setRange(days) {
      const end = new Date();
      if (!days) end.setDate(end.getDate() - (end.getDay() || 7));
      const start = new Date(end);
      start.setDate(end.getDate() - (days || 7) + 1);
      this.sourceStart = formatDate(start);
      this.sourceEnd = formatDate(end);
    },
    applySource() {
      if (!this.topic && !validPeriod(this.sourceStart, this.sourceEnd)) return toast('开始日期不能晚于结束日期');
      if (this.topic) {
        this.topicSubmissionActivityId = this.sourceActivity || '';
        const activity = this.topicSubmissionActivityOptions[this.topicSubmissionActivityIndex];
        if (!this.form.title && activity._id) this.form.title = activity.title.slice(0, 48);
        if (this.sourceFrom === 'home' && activity.startTime && activity.endTime) {
          this.form.periodStart = formatDate(activity.startTime);
          this.form.periodEnd = formatDate(activity.endTime);
        }
      } else {
        if (this.fromFolder !== this.sourceFolder) this.periodKeyword = '';
        this.fromFolder = this.sourceFolder;
        this.form.periodStart = this.sourceStart;
        this.form.periodEnd = this.sourceEnd;
        if (this.fromFolder && this.sourceFrom === 'info') {
          this.screen = 'info';
          this.persist();
          return;
        }
      }
      this.ensureDraft();
      this.reviewMode = '';
      this.fromList = false;
      this.undoStep = null;
      this.currentId = '';
      this.listFilter = 'all';
      this.screen = this.sourceFrom === 'info' ? 'info' : 'read';
      this.persist();
      return this.beginReading();
    },
    openEdition(item) {
      if (this.busy) return;
      const saved = this.resumeItems.find(d => d.id === item._id);
      if (saved) return this.resume(saved);
      this.resetEditor();
      this.draftKey = this.newKey();
      this.activeId = item._id;
      if (this.topic) {
        this.openTopicForm(item, false);
        this.loadTopicSubmissionActivities();
      } else {
        this.issueForm = {
          ...createIssueForm(), title: item.title || '', coverImage: item.coverImage || '', status: item.status || 'draft',
          periodStart: formatDate(item.periodStart), periodEnd: formatDate(item.periodEnd),
          issueId: item._id, shelfTitle: item.shelfTitle || '', topicIds: item.topicIds || [],
          expectedUpdatedAt: item.updatedAt ? +new Date(item.updatedAt) : 0,
          heroItemsText: (item.heroItems || []).map(entry => entry.text || '').join('\n'),
          featuredPostIds: unique(item.featuredPostIds || [])
        };
      }
      const form = this.form;
      applyDefaultPeriod(form);
      this.startSession(form.status !== 'draft' && this.selectedIds.length ? 'order' : 'read');
    },
    resume(item) {
      this.resetEditor();
      this.draftKey = item.key;
      this.activeId = item.id;
      Object.assign(this.form, copy(item.form));
      this.held = [...item.held];
      this.skipped = [...item.skipped];
      this.currentId = item.currentId;
      this.fromFolder = !this.topic && !!item.fromFolder;
      this.topicSubmissionActivityId = item.activityId || '';
      this[this.topic ? 'topicSubmissionKeyword' : 'periodKeyword'] = item.search || '';
      if (this.topic) this.loadTopicSubmissionActivities();
      this.startSession('read', item.pending);
    },
    startSession(target, pending) {
      this.screen = target;
      const prefix = this.topic ? 'topic' : 'issue';
      if (pending) {
        this[prefix + 'CoverPendingPath'] = pending;
        this[prefix + 'CoverPreview'] = pending;
      } else this.loadCoverPreview(this.form.coverImage, prefix);
      this.persist();
      this.beginReading(this.currentId);
      this.checkSelection(true);
    },

    openTopicForm(item = {}, load = true) {
      this.activeTab = 'topics';
      this.topicForm = {
        ...createTopicForm(), topicId: item._id || '', title: item.title || '', coverImage: item.coverImage || '',
        summary: item.summary || '', periodStart: formatDate(item.periodStart), periodEnd: formatDate(item.periodEnd),
        status: item.status || 'draft', selectedPostIds: unique(item.selectedPostIds || []),
        expectedUpdatedAt: item.updatedAt ? +new Date(item.updatedAt) : 0
      };
      this.topicSubmissionActivityId = item.activityId || '';
      this.topicCoverPendingPath = '';
      this.topicSubmissionKeyword = '';
      this.remember(item.selectedSnapshots || []);
      applyDefaultPeriod(this.topicForm);
      if (!load) return;
      this.loadCoverPreview(this.topicForm.coverImage, 'topic');
      return this.refreshTopicSubmissions();
    },

    onTopicPeriodStartChange(e) {
      this.topicForm.periodStart = e.detail.value;
    },

    onTopicPeriodEndChange(e) {
      this.topicForm.periodEnd = e.detail.value;
    },

    refreshTopicSubmissions() {
      return Promise.all([this.loadTopicSubmissionActivities(), this.loadTopicSubmissions()]);
    },

    async loadTopicSubmissionActivities() {
      if (this.topicSubmissionActivitiesLoading) return;
      this.topicSubmissionActivitiesLoading = true;
      this.activityError = false;
      try {
        const activities = [];
        let hasMore = true;
        while (hasMore) {
          const result = await listAdminActivities({ context: this, skip: activities.length, limit: 50 });
          activities.push(...result.activities);
          hasMore = result.hasMore && result.activities.length > 0;
        }
        this.topicSubmissionActivities = activities;
      } catch (error) {
        this.activityError = true;
        uni.showToast({ title: '加载活动列表失败', icon: 'none' });
      } finally {
        this.topicSubmissionActivitiesLoading = false;
      }
    },

    search(text) {
      if (this.topic) this.searchTopicSubmissions(text);
      else {
        this.periodKeyword = text;
        this.scheduleSearch();
      }
    },
    searchTopicSubmissions(keyword) {
      this.topicSubmissionKeyword = keyword;
      this.scheduleSearch();
    },
    scheduleSearch() {
      clearTimeout(this.searchTimer);
      ++this.periodRequestId;
      ++this.topicSubmissionRequestId;
      this.currentId = '';
      this.undoStep = null;
      this.reviewMode = '';
      this.listPosition = 0;
      this.readError = '';
      this.periodPosts = this.topicSubmissions = [];
      this.periodMore = this.topicSubmissionsHasMore = false;
      if (this.topic) this.topicSubmissionsLoading = true;
      else this.periodPostsLoading = true;
      this.persist();
      this.searchTimer = setTimeout(() => this.beginReading(), 300);
    },
    async loadCandidates(topic, append) {
      const loadingKey = topic ? 'topicSubmissionsLoading' : 'periodPostsLoading';
      const listKey = topic ? 'topicSubmissions' : 'periodPosts';
      const moreKey = topic ? 'topicSubmissionsHasMore' : 'periodMore';
      const offsetKey = topic ? 'topicOffset' : 'periodOffset';
      const requestKey = topic ? 'topicSubmissionRequestId' : 'periodRequestId';
      if (append && (this[loadingKey] || !this[moreKey])) return;
      clearTimeout(this.searchTimer);
      const request = ++this[requestKey];
      const keyword = (topic ? this.topicSubmissionKeyword : this.periodKeyword).trim();
      const { periodStart, periodEnd } = this.issueForm;
      if (!append) {
        this[listKey] = [];
        this[offsetKey] = this.poolTotal = 0;
        this[moreKey] = false;
      }
      this.readError = '';
      this[loadingKey] = true;
      try {
        if (!topic && !validPeriod(periodStart, periodEnd)) throw new Error('请检查起止日期');
        const list = topic ? listAdminWeeklySubmissionPosts : listAdminWeeklyCandidatePosts;
        const scope = topic ? { activityId: this.topicSubmissionActivityId } : this.fromFolder ? { fromFolder: true } : { periodStart, periodEnd };
        // 搜索仍覆盖整个周刊周期。常规阅读按页加载，翻到页尾自动续读。
        do {
          const result = await list({ ...scope, context: this, skip: this[offsetKey], limit: topic ? 30 : 100, keyword });
          if (request !== this[requestKey]) return false;
          const page = result.posts || [];
          const known = new Set(this[listKey].map(post => post.postId));
          this[listKey].push(...page.filter(post => !known.has(post.postId)));
          this.remember(page);
          this[offsetKey] += page.length;
          this.poolTotal = result.total || this[listKey].length;
          this[moreKey] = Boolean(result.hasMore && page.length);
        } while (!topic && keyword && this[moreKey]);
        return true;
      } catch (error) {
        if (request === this[requestKey]) this.readError = error.message || '获取作品失败';
      } finally {
        if (request === this[requestKey]) this[loadingKey] = false;
      }
    },
    loadPeriodPosts(append = false) {
      applyDefaultPeriod(this.issueForm);
      return this.loadCandidates(false, append);
    },
    loadTopicSubmissions(append = false) { return this.loadCandidates(true, append); },
    loadPage(append = false) { return this.topic ? this.loadTopicSubmissions(append) : this.loadPeriodPosts(append); },
    rememberList(e) { this.lastListTop = e.detail.scrollTop; },
    rememberReader(e) { this.lastReaderTop = e.detail.scrollTop; },
    showList(filter) {
      if (this.advancing) return;
      if (this.screen !== 'list') this.listFrom = this.screen;
      this.screen = 'list';
      this.setFilter(filter);
    },
    setFilter(filter) {
      if (filter === 'held' && this.searchText && this.listFilter !== 'held') this.search('');
      this.listFilter = filter;
      this.listPosition = this.lastListTop || 0;
      this.$nextTick(() => { this.listPosition = 0; });
      if (filter === 'held') this.checkSelection(true);
      else this.fillList();
    },
    async fillList() {
      while (this.screen === 'list' && this.canAppend && !this.listLoading && !this.readError && !this.listRows.length) await this.loadPage(true);
    },
    moreList() {
      if (this.canAppend && !this.listLoading && !this.readError) this.loadPage(true);
    },
    async retryReading() {
      if (this.listFilter === 'held' && this.screen === 'list') return this.checkSelection(true);
      return this.beginReading(this.currentId);
    },
    toggleList() {
      if (this.screen === 'read') {
        if (this.reviewMode) this.exitReview();
        if (this.fromList) this.screen = 'list';
        else this.showList('all');
        return;
      }
      this.listPosition = this.lastListTop || 0;
      if (this.listFrom === 'order') return this.showOrder();
      this.fromList = false;
      this.returnToReading();
    },
    readPost(post) {
      if (post.missing || this.listLoading || this.checking || !this.book[post.postId]) return;
      this.listPosition = this.lastListTop || 0;
      if (this.listFilter === 'held') return this.openReview(post, 'held', this.listRows.filter(p => !p.missing).map(p => p.postId), 'list');
      this.reviewMode = '';
      this.fromList = true;
      this.undoStep = null;
      this.screen = 'read';
      this.focusPost(post.postId);
    },
    readSelected(post) {
      if (!post.missing && !this.busy && !this.checking && this.book[post.postId]) this.openReview(post, 'picked', this.selectedIds.slice(), this.screen);
    },
    openReview(post, mode, ids, from) {
      if (!this.reviewMode) this.resumeId = this.currentId;
      this.reviewedFrom = from;
      this.reviewMode = mode;
      this.reviewQueue = ids;
      this.undoStep = null;
      this.screen = 'read';
      this.focusPost(post.postId);
    },
    exitReview() {
      if (!this.reviewMode) return this.search('');
      this.reviewMode = '';
      this.undoStep = null;
      this.focusPost(this.resumeId);
      this.screen = this.reviewedFrom || 'order';
      if (this.screen === 'order') this.checkSelection();
    },
    focusPost(id) {
      this.currentId = id || '';
      this.readerTop = this.lastReaderTop || 0;
      this.$nextTick(() => { this.readerTop = 0; });
      this.persist();
    },
    async beginReading(id = '') {
      const session = this.session;
      if (!await this.loadPage()) return;
      if (session !== this.session || this.listLoading || this.readError) return;
      await this.findNext('', id);
      this.fillList();
    },
    async findNext(after = '', restoreId = '') {
      const session = this.session;
      this.advancing = true;
      try {
        let start = Math.max(0, this.readIds.indexOf(after) + 1);
        while (true) {
          const ids = this.readIds;
          let next;
          if (this.reviewMode) {
            next = ids.slice(start).find(id => !this.book[id]?.missing && this.marks[id] === this.reviewMode);
            if (!next) {
              const undo = this.undoStep;
              this.exitReview();
              this.undoStep = undo;
              if (this.screen === 'list' && !this.held.length) this.showOrder();
              return;
            }
          } else if (restoreId && ids.includes(restoreId)) next = restoreId;
          else if (!restoreId || !this.hasMore) next = ids.slice(start).find(id => !this.marks[id]);
          if (next) return this.focusPost(next);
          if (!this.hasMore) {
            this.focusPost(ids.find(id => !this.marks[id]));
            return;
          }
          start = restoreId ? 0 : ids.length;
          const loaded = await this.loadPage(true);
          if (!loaded || session !== this.session || this.listLoading || this.readError) {
            if (session === this.session && this.readError) this.focusPost('');
            return;
          }
        }
      } finally {
        if (session === this.session) this.advancing = false;
      }
    },
    returnToReading() {
      if (this.reviewMode) this.exitReview();
      this.screen = 'read';
      if (!this.currentId && !this.listLoading && !this.advancing) this.findNext();
    },
    showOrder() {
      if (this.busy) return;
      if (this.fromFolder) this.ensureDraft();
      if (this.reviewMode) this.exitReview();
      this.screen = 'order';
      this.checkSelection();
    },
    saveUndo() {
      this.undoStep = {
        ids: this.selectedIds.slice(), held: this.held.slice(), skipped: this.skipped.slice(),
        currentId: this.currentId, screen: this.screen, reviewMode: this.reviewMode
      };
    },
    undoOrPrevious() {
      if (this.advancing) return;
      if (!this.undoStep) {
        const index = this.readIds.indexOf(this.currentId);
        if (index > 0) this.focusPost(this.readIds[index - 1]);
        return;
      }
      const { ids, held, skipped, currentId, screen, reviewMode } = this.undoStep;
      this.selectedIds.splice(0, this.selectedIds.length, ...ids);
      Object.assign(this, { held, skipped, screen, reviewMode, undoStep: null });
      this.focusPost(currentId);
      if (screen === 'order') this.checkSelection();
    },
    decide(mark) {
      if (!this.canDecide) return;
      if (this.fromFolder) this.ensureDraft();
      const id = this.currentId;
      if (mark === 'picked' && this.currentMark !== 'picked' && this.selectedIds.length >= this.limit) {
        return toast('已达 ' + this.limit + ' 首上限，请先移出作品或标为待定');
      }
      this.saveUndo();
      if (this.reviewedFrom === 'preview' && this.reviewMode && mark !== this.currentMark) this.reviewedFrom = 'order';
      for (const [key, ids] of [['held', this.held], ['skipped', this.skipped], ['picked', this.selectedIds]]) {
        const index = ids.indexOf(id);
        if (key === mark && index < 0) ids.push(id);
        if (key !== mark && index >= 0) ids.splice(index, 1);
      }
      this.persist();
      return this.findNext(id);
    },
    movePoem(index, step) {
      this.saveUndo();
      this.selectedIds.splice(index + step, 0, this.selectedIds.splice(index, 1)[0]);
      this.persist();
    },
    removePoem(index) {
      this.saveUndo();
      this.selectedIds.splice(index, 1);
      this.persist();
      this.checkSelection();
    },
    removeHeld(id) {
      this.held = this.held.filter(value => value !== id);
      this.persist();
    },
    async removeCandidate(id) {
      if (!this.fromFolder || this.busy || this.listLoading || this.advancing) return;
      const session = this.session;
      this.busy = true;
      try {
        const result = await setWeeklyCandidate(id, false, this);
        if (!result || session !== this.session) return;
        const index = this.periodPosts.findIndex(post => post.postId === id);
        if (index >= 0) {
          this.periodPosts.splice(index, 1);
          this.periodOffset--;
          this.poolTotal--;
          this.undoStep = null;
          if (id === this.currentId) await this.findNext();
          this.fillList();
        }
        toast(this.selectedIds.includes(id) || this.held.includes(id) ? '已移出候选，本稿选择保留' : '已移出候选');
      } catch (error) {
        if (error.code !== 'FAVORITE_STALE') toast(error.message || '移出候选失败');
      } finally { this.busy = false; }
    },
    viewPostDetail(postId) {
      this.persist();
      uni.navigateTo({ url: '/pages/post-detail/post-detail?id=' + encodeURIComponent(postId) });
    },

    async checkSelection(includeHeld = false) {
      const request = ++this.inspectId;
      this.checking = true;
      this.checkError = '';
      try {
        const groups = [];
        for (let i = 0; i < this.selectedIds.length; i += 100) groups.push(this.selectedIds.slice(i, i + 100));
        if (includeHeld) for (let i = 0; i < this.held.length; i += 100) groups.push(this.held.slice(i, i + 100));
        for (const ids of groups) {
          const result = await inspectAdminWeeklyPosts(ids, { context: this });
          if (request !== this.inspectId) return false;
          const posts = result.posts || [];
          const available = new Set(posts.map(p => p.postId));
          this.remember(posts);
          for (const id of ids) {
            if (!available.has(id)) this.book[id] = { postId: id, title: this.book[id]?.title || '作品不可用', missing: true };
          }
        }
        return true;
      } catch (error) {
        if (request === this.inspectId) {
          this.checkError = error.message || '核对失败';
          toast(this.checkError);
        }
        return false;
      } finally {
        if (request === this.inspectId) this.checking = false;
      }
    },
    chooseCoverImage(target) {
      const event = target === 'topic' ? 'weekly-topic-cover-cropped' : 'weekly-cover-cropped';
      uni.chooseImage({
        count: 1,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success: (res) => {
          const path = (res && res.tempFilePaths && res.tempFilePaths[0]) || '';
          if (!path) return;
          uni.navigateTo({
            url: `/pages-admin/activity-notice-management/notice-cropper?src=${encodeURIComponent(path)}&ratio=3/4&event=${event}`
          });
        }
      });
    },

    onWeeklyCoverCropped({ path } = {}) {
      if (!path) return;
      this.coverError = false;
      this.issueCoverPendingPath = path;
      this.issueCoverPreview = path;
      this.persist();
    },

    onTopicCoverCropped({ path } = {}) {
      if (!path) return;
      this.coverError = false;
      this.topicCoverPendingPath = path;
      this.topicCoverPreview = path;
      this.persist();
    },

    async loadCoverPreview(fileID, target = 'issue') {
      const form = this[`${target}Form`];
      const previewKey = `${target}CoverPreview`;
      this[previewKey] = '';
      if (!fileID) return;
      if (String(fileID).startsWith('cloud://')) {
        try {
          const url = await fileUrlCache.getTempUrl(fileID);
          if (this[`${target}Form`] === form && form.coverImage === fileID &&
              !this[`${target}CoverPendingPath`] && url && !String(url).startsWith('cloud://')) {
            this[previewKey] = url;
          }
        } catch (_) {}
        return;
      }
      this[previewKey] = fileID;
    },

    clearCoverImage() {
      this.issueForm.coverImage = '';
      this.issueCoverPendingPath = '';
      this.issueCoverPreview = '';
    },

    clearTopicCoverImage() {
      this.topicForm.coverImage = '';
      this.topicCoverPendingPath = '';
      this.topicCoverPreview = '';
    },

    removeCover() {
      if (this.topic) this.clearTopicCoverImage();
      else this.clearCoverImage();
      this.coverError = false;
      this.persist();
    },
    async uploadCover(topic) {
      const prefix = topic ? 'topic' : 'issue';
      const form = this[prefix + 'Form'];
      const pending = prefix + 'CoverPendingPath';
      if (!this[pending]) return;
      uni.showLoading({ title: '上传封面中…' });
      try {
        const fileID = await uploadFile('weekly-covers/' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '.jpg', this[pending], { context: this });
        if (!fileID) throw new Error('封面图上传失败');
        if (this[prefix + 'Form'] !== form) throw new Error('当前稿件已切换');
        form.coverImage = fileID;
        this[pending] = '';
        await this.loadCoverPreview(fileID, prefix);
      } finally { uni.hideLoading(); }
    },
    buildIssuePayload() {
      const f = this.issueForm;
      return {
        issueId: f.issueId, title: f.title.trim(), coverImage: f.coverImage, shelfTitle: f.shelfTitle,
        periodStart: f.periodStart, periodEnd: f.periodEnd, expectedUpdatedAt: f.expectedUpdatedAt,
        heroItems: splitLines(f.heroItemsText).map((text, i) => ({ value: 'hero-' + (i + 1), text })),
        featuredPostIds: [...f.featuredPostIds], topicIds: f.topicIds
      };
    },
    buildTopicPayload() {
      const f = this.topicForm;
      return {
        topicId: f.topicId, title: f.title.trim(), coverImage: f.coverImage, summary: f.summary,
        periodStart: f.periodStart, periodEnd: f.periodEnd, expectedUpdatedAt: f.expectedUpdatedAt,
        selectedPostIds: [...f.selectedPostIds], activityId: this.topicSubmissionActivityId
      };
    },
    validate(publishing) {
      const f = this.form;
      let reason = '';
      if (!f.title.trim()) reason = '请填写' + this.kindName + '标题';
      else if (!validPeriod(f.periodStart, f.periodEnd)) reason = '请检查起止日期';
      else if (this.coverError) reason = '请重新选择封面或移除';
      else if (this.selectedIds.length > this.limit) reason = '最多收录 ' + this.limit + ' 首，请调整清单';
      else if (publishing && !this.selectedIds.length) reason = '请至少选入一首作品';
      else if (!this.topic) {
        const lines = splitLines(f.heroItemsText);
        if (lines.length > 6 || lines.some(line => line.length > 120)) reason = '轮播最多 6 条，每条不超过 120 字';
      }
      if (reason) toast(reason);
      return !reason;
    },
    async preview() {
      if (this.busy || this.checking || !this.validate(true)) return;
      const request = this.session;
      this.busy = true;
      try {
        if (!await this.checkSelection()) return;
        if (this.ordered.some(p => p.missing)) {
          this.screen = 'order';
          return toast('有作品已不可见，请移出后再发布');
        }
        this.fallbackCover = '';
        if (!this.topic && !this.cover) {
          const post = this.ordered.find(p => p.imageUrl || p.originalImageUrl);
          const src = post?.imageUrl || post?.originalImageUrl || '';
          this.fallbackCover = src.startsWith('cloud://') ? await fileUrlCache.getTempUrl(src).catch(() => '') : src;
        }
        if (request === this.session) this.screen = 'preview';
      } finally { this.busy = false; }
    },
    async saveDraft() {
      if (this.busy || !this.validate(false)) return;
      if (this.form.status !== 'draft') {
        this.persist();
        if (this.owner && !this.draftFailed) toast('已存到本机，线上内容未变动');
        else toast('本机暂存失败，请勿退出');
        return;
      }
      this.busy = true;
      try {
        if (this.topic) await this.saveTopic();
        else await this.saveEdition(false);
      }
      finally { this.busy = false; }
    },
    async saveEdition(topic, silent = false) {
      const form = topic ? this.topicForm : this.issueForm;
      const key = topic ? 'topicId' : 'issueId';
      if (form.status !== 'draft') return false;
      try {
        await this.uploadCover(topic);
        const payload = topic ? this.buildTopicPayload() : this.buildIssuePayload();
        const api = topic ? (form[key] ? updateAdminWeeklyTopic : createAdminWeeklyTopic) :
          (form[key] ? updateAdminWeeklyIssue : createAdminWeeklyIssue);
        const result = await api({ ...payload, draftOnly: true, status: 'draft' }, { context: this });
        if (!form[key]) form[key] = result[key];
        this.activeId = form[key];
        const updated = result?.updatedAt || result?.issue?.updatedAt || result?.topic?.updatedAt;
        if (updated) form.expectedUpdatedAt = +new Date(updated);
        this.persist();
        if (!silent) {
          toast('已保存到后台草稿');
          await this.reloadHistory(topic);
        }
        return true;
      } catch (error) {
        toast(error.message || '保存失败');
        return false;
      }
    },
    async saveTopic(options = {}) {
      if (this.topicSaving) return false;
      this.topicSaving = true;
      try { return await this.saveEdition(true, !!options.silent); }
      finally { this.topicSaving = false; }
    },
    async reloadHistory(topic) {
      try {
        if (topic) await this.loadTopics();
        else await this.loadIssues();
      } catch (_) { this.homeError = '列表更新失败'; }
    },
    confirmRelease() {
      if (this.busy || !this.validate(true)) return;
      return this.topic ? this.publishTopic() : this.publishIssue();
    },
    publishTopic() { return this.release(true); },
    publishIssue() { return this.release(false); },
    async release(topic) {
      if (this.busy || this.topicSaving) return;
      this.busy = true;
      this.topicPublishing = topic;
      const form = topic ? this.topicForm : this.issueForm;
      const key = topic ? 'topicId' : 'issueId';
      const updating = form.status === 'published';
      try {
        // 新建时先拿到草稿 ID，重试沿用同一份。已有稿件连同最新编辑一次提交。
        if (!form[key] && !await this.saveEdition(topic, true)) return;
        await this.uploadCover(topic);
        const edition = topic ? this.buildTopicPayload() : this.buildIssuePayload();
        const publish = topic ? publishAdminWeeklyTopic : publishAdminWeeklyIssue;
        await publish({ [key]: form[key], edition, context: this });
        invalidateWeeklyContent();
        this.discard(this.draftKey);
        this.draftKey = '';
        form.status = 'published';
        if (this.screen !== 'home') this.resetEditor();
        this.homeStatus = 'published';
        toast(updating ? '已更新' : '已发布');
        await this.reloadHistory(topic);
      } catch (error) {
        this.persist();
        toast(error.message || '发布失败，草稿已保留');
      } finally {
        this.busy = false;
        this.topicPublishing = false;
      }
    },
    goBack() {
      try {
        const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
        if (pages && pages.length > 1) {
          uni.navigateBack({ delta: 1 });
          return;
        }
      } catch (_) {}
      uni.navigateTo({ url: '/pages-admin/admin-menu/admin-menu' });
    }
  }
};
</script>

<style scoped>
@import "./weekly-management.css";
</style>
