import cacheManager from '@/cache/core/manager.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import { getOpenid } from '@/utils/app-state.js';
import { withTimeout } from '@/utils/asyncTimeout.js';

const TTL_MS = 60 * 1000;
const SWR_MS = 30 * 1000;
const HOME_SWR_MS = 5 * 60 * 1000;
const PREVIEW_TIMEOUT_MS = 10 * 1000;
const weeklyNs = cacheManager.namespace('weekly:content', { persistent: true, maxItems: 128 });

function previewIssue(item) {
  const first = value => Array.isArray(value) ? value.find(Boolean) : value;
  return {
    id: item.id || item._id || '',
    title: item.title || '',
    coverImage: item.coverImage || item.imageUrl || first(item.imageUrls) ||
      item.poemBgImage || item.originalImageUrl || first(item.originalImageUrls) || ''
  };
}

// 兼容仍返回完整首页的旧云函数。只缓存展示字段，封面由视图按需批量换取链接。
function projectHomePreview(result, mode) {
  const rankingItems = Array.isArray(result.rankingItems)
    ? result.rankingItems.slice(0, 10).map((item, index) => ({
      postId: item.postId || item._id || item.id || '',
      rank: Number(item.rank) || index + 1,
      title: item.title || '未命名作品'
    }))
    : null;
  if (mode === 'ranking') return { rankingItems: rankingItems || [] };
  return {
    currentIssue: result.currentIssue ? previewIssue(result.currentIssue) : null,
    heroItems: Array.isArray(result.heroItems) ? result.heroItems : [],
    issues: (Array.isArray(result.issues) ? result.issues : []).map(previewIssue).filter(item => item.id).slice(0, 3),
    topics: (Array.isArray(result.topics) ? result.topics : []).slice(0, 5).map((item, index) => ({
      id: item.id || item._id || '',
      title: item.title || item.summary || `主题 ${index + 1}`,
      coverImage: item.coverImage || '',
      dateRange: item.dateRange || ''
    })),
    rankingItems
  };
}

async function hydrateWeeklyPosts(items = []) {
  const list = Array.isArray(items) ? items : [];
  await hydrateTempUrls(list);
  return list;
}

async function hydrateWeeklyPayload(payload = {}) {
  if (Array.isArray(payload.rankingItems)) {
    await hydrateWeeklyPosts(payload.rankingItems);
  }
  if (Array.isArray(payload.issues)) {
    await hydrateWeeklyPosts(payload.issues);
  }
  if (Array.isArray(payload.topics)) {
    await hydrateWeeklyPosts(payload.topics);
  }
  if (payload.currentIssue) {
    await hydrateWeeklyPosts([payload.currentIssue]);
  }
  if (payload.currentIssue && Array.isArray(payload.currentIssue.featuredSnapshots)) {
    await hydrateWeeklyPosts(payload.currentIssue.featuredSnapshots);
  }
  if (payload.detail && Array.isArray(payload.detail.posts)) {
    await hydrateWeeklyPosts(payload.detail.posts);
  }
  return payload;
}

async function fetchWeeklyContent(payload = {}, { context } = {}) {
  const result = await callCloudAndUnwrap(
    'getWeeklyContent',
    payload,
    {
      pageTag: `weekly:${payload.mode || 'home'}`,
      context,
      injectOpenId: false,
      requireAuth: false,
      silent: true
    },
    '获取周刊内容失败'
  );
  return payload.homePreview ? projectHomePreview(result, payload.mode) : hydrateWeeklyPayload(result);
}

function getWeeklyHomePreview({ context, onBackgroundUpdate, mode = 'home' } = {}) {
  return weeklyNs.getOrFetch(
    `home-preview:${mode}`,
    // 超时要释放缓存中的进行中请求，确保点击重试能真正发起新请求。
    () => withTimeout(fetchWeeklyContent({ mode, homePreview: true }, { context }), PREVIEW_TIMEOUT_MS),
    { ttlMs: TTL_MS, swrMs: mode === 'home' ? HOME_SWR_MS : SWR_MS, onBackgroundUpdate }
  );
}

async function getWeeklyContent({
  mode = 'home',
  id = '',
  skip = 0,
  limit = 20,
  context,
  forceRefresh = false,
  onBackgroundUpdate,
  recordView = false
} = {}) {
  const safeMode = String(mode || 'home');
  // 详情和完整热榜含个人点赞。公共封面和列表仍共用缓存。
  const personal = ['home', 'ranking', 'issueDetail', 'topicDetail'].includes(safeMode);
  const viewer = personal ? getOpenid() : null;
  const current = () => !personal || viewer === getOpenid();
  const key = `${safeMode}:user:${viewer || ''}:id:${id || ''}:skip:${skip}:limit:${limit}:view:${recordView ? 1 : 0}`;
  if (forceRefresh) {
    weeklyNs.delete(key);
  }

  try {
    const data = await weeklyNs.getOrFetch(
      key,
      () => fetchWeeklyContent({ mode: safeMode, id, skip, limit, recordView, ...(viewer ? { openid: viewer } : {}) }, { context }),
      {
        ttlMs: TTL_MS, swrMs: SWR_MS,
        onBackgroundUpdate: value => {
          if (current() && onBackgroundUpdate) onBackgroundUpdate(value);
        }
      }
    );
    return current() ? data || {} : {};
  } catch (error) {
    return {};
  }
}

function invalidateWeeklyContent() {
  weeklyNs.clear();
}

function getWeeklyHome(options = {}) {
  return getWeeklyContent({ ...options, mode: 'home' });
}

function getWeeklyIssues(options = {}) {
  return getWeeklyContent({ ...options, mode: 'issues' });
}

function getWeeklyIssueDetail(options = {}) {
  return getWeeklyContent({ ...options, mode: 'issueDetail' });
}

function getWeeklyTopics(options = {}) {
  return getWeeklyContent({ ...options, mode: 'topics' });
}

function getWeeklyTopicDetail(options = {}) {
  return getWeeklyContent({ ...options, mode: 'topicDetail' });
}

function getWeeklyRanking(options = {}) {
  return getWeeklyContent({ ...options, mode: 'ranking' });
}

const weeklyApi = {
  getWeeklyContent,
  getWeeklyHome,
  getWeeklyHomePreview,
  getWeeklyIssues,
  getWeeklyIssueDetail,
  getWeeklyTopics,
  getWeeklyTopicDetail,
  getWeeklyRanking,
  invalidateWeeklyContent
};

export {
  getWeeklyContent,
  getWeeklyHome,
  getWeeklyHomePreview,
  getWeeklyIssues,
  getWeeklyIssueDetail,
  getWeeklyTopics,
  getWeeklyTopicDetail,
  getWeeklyRanking,
  invalidateWeeklyContent
};

export default weeklyApi;
