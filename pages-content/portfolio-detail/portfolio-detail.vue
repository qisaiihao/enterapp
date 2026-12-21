<template>
  <view class="portfolio-detail-page" :class="{ 'portfolio-detail-page--wide': isWideLayout }" :data-app-theme="appThemeMode" :style="[appThemeVars, readFontVars]" @touchstart="touchStart" @touchend="touchEnd">
    <dual-action-top-bar :title="folderName" @left-click="goBack" @right-click="openAddModal" />
    
    <view class="container">
      <!-- 加载中骨架 -->
      <view v-if="isLoading">
        <skeleton />
      </view>

      <!-- 内容列表 -->
      <scroll-view v-else class="content-scroll" scroll-y="true" @scrolltolower="loadMore">
      <view class="content-container" :class="{ 'content-container--wide': isWideLayout }">
        <view v-if="visiblePosts.length === 0" class="empty-state">
          <view class="empty-text">这里还没有内容</view>
          <view class="empty-subtext">添加你的诗歌吧～</view>
        </view>

        <view v-else id="post-list-container" :class="{ 'post-list-container--single-wide': isSingleWidePoem }">
          <view v-if="useTwoColumnPoems" class="app-masonry-columns portfolio-poem-masonry">
            <view class="app-masonry-column">
              <view
                v-for="entry in leftColumnPoems"
                :key="entry.item && (entry.item.portfolioId || entry.item._id) ? (entry.item.portfolioId || entry.item._id) : entry.index"
                class="post-item-wrapper"
                :style="{ backgroundColor: entry.item.backgroundColor }"
              >
                <view
                  class="post-content-navigator"
                  :class="{ 'has-vote-section': entry.item.isExpanded }"
                  @tap="togglePostExpansion"
                  @longpress="onLongPressCard"
                  :data-index="entry.index"
                  :data-postid="entry.item._id"
                >
                  <view class="post-item">
                    <view :class="'post-content ' + (entry.item.isExpanded ? 'expanded' : 'collapsed') + (!entry.item.isExpanded && (!entry.item.displayHighlightLines || entry.item.displayHighlightLines.length === 0) ? ' no-highlight' : '')" v-if="entry.item.displayContent" :style="{ color: entry.item.textColor, whiteSpace: 'pre-wrap' }">
                      <block v-if="entry.item.isExpanded">
                        {{ entry.item.displayContent }}
                      </block>
                      <block v-else>
                        <block v-if="entry.item.displayHighlightLines && entry.item.displayHighlightLines.length > 0">
                          <text v-for="(highlightLine, hIdx) in entry.item.displayHighlightLines" :key="hIdx" style="font-weight: 700; display: block;">{{ highlightLine }}</text>
                        </block>
                        <block v-else>
                          {{ entry.item.displayContent }}
                        </block>
                      </block>
                    </view>

                    <view v-if="entry.item.isExpanded && entry.item.authorSignature" class="user-signature">
                      <image v-if="mediaSrc(entry.item.authorSignature, 'optional')" class="signature-image" :src="mediaSrc(entry.item.authorSignature, 'optional')" @load="mediaReady(entry.item.authorSignature)" @error="mediaError(entry.item.authorSignature)" mode="aspectFit"></image>
                    </view>

                    <view v-if="!entry.item.isExpanded && entry.item.authorSignature" class="user-signature-small">
                      <image v-if="mediaSrc(entry.item.authorSignature, 'optional')" class="signature-image-small" :src="mediaSrc(entry.item.authorSignature, 'optional')" @load="mediaReady(entry.item.authorSignature)" @error="mediaError(entry.item.authorSignature)" mode="aspectFit"></image>
                    </view>
                  </view>
                </view>

                <view class="vote-section" v-if="entry.item.isExpanded" :style="{ backgroundColor: entry.item.backgroundColor }">
                  <view class="actions-left"></view>
                  <view class="button-group">
                    <text v-if="entry.item.adding">添加中</text>
                    <view v-else class="delete-icon-container" @tap.stop.prevent="onDeleteFromPortfolio" :data-portfolioid="entry.item.portfolioId" :data-index="entry.index">
                      <image class="delete-icon" src="/static/images/delete.png" mode="aspectFit" />
                    </view>
                  </view>
                </view>
              </view>
            </view>

            <view class="app-masonry-column">
              <view
                v-for="entry in rightColumnPoems"
                :key="entry.item && (entry.item.portfolioId || entry.item._id) ? (entry.item.portfolioId || entry.item._id) : entry.index"
                class="post-item-wrapper"
                :style="{ backgroundColor: entry.item.backgroundColor }"
              >
                <view
                  class="post-content-navigator"
                  :class="{ 'has-vote-section': entry.item.isExpanded }"
                  @tap="togglePostExpansion"
                  @longpress="onLongPressCard"
                  :data-index="entry.index"
                  :data-postid="entry.item._id"
                >
                  <view class="post-item">
                    <view :class="'post-content ' + (entry.item.isExpanded ? 'expanded' : 'collapsed') + (!entry.item.isExpanded && (!entry.item.displayHighlightLines || entry.item.displayHighlightLines.length === 0) ? ' no-highlight' : '')" v-if="entry.item.displayContent" :style="{ color: entry.item.textColor, whiteSpace: 'pre-wrap' }">
                      <block v-if="entry.item.isExpanded">
                        {{ entry.item.displayContent }}
                      </block>
                      <block v-else>
                        <block v-if="entry.item.displayHighlightLines && entry.item.displayHighlightLines.length > 0">
                          <text v-for="(highlightLine, hIdx) in entry.item.displayHighlightLines" :key="hIdx" style="font-weight: 700; display: block;">{{ highlightLine }}</text>
                        </block>
                        <block v-else>
                          {{ entry.item.displayContent }}
                        </block>
                      </block>
                    </view>

                    <view v-if="entry.item.isExpanded && entry.item.authorSignature" class="user-signature">
                      <image v-if="mediaSrc(entry.item.authorSignature, 'optional')" class="signature-image" :src="mediaSrc(entry.item.authorSignature, 'optional')" @load="mediaReady(entry.item.authorSignature)" @error="mediaError(entry.item.authorSignature)" mode="aspectFit"></image>
                    </view>

                    <view v-if="!entry.item.isExpanded && entry.item.authorSignature" class="user-signature-small">
                      <image v-if="mediaSrc(entry.item.authorSignature, 'optional')" class="signature-image-small" :src="mediaSrc(entry.item.authorSignature, 'optional')" @load="mediaReady(entry.item.authorSignature)" @error="mediaError(entry.item.authorSignature)" mode="aspectFit"></image>
                    </view>
                  </view>
                </view>

                <view class="vote-section" v-if="entry.item.isExpanded" :style="{ backgroundColor: entry.item.backgroundColor }">
                  <view class="actions-left"></view>
                  <view class="button-group">
                    <text v-if="entry.item.adding">添加中</text>
                    <view v-else class="delete-icon-container" @tap.stop.prevent="onDeleteFromPortfolio" :data-portfolioid="entry.item.portfolioId" :data-index="entry.index">
                      <image class="delete-icon" src="/static/images/delete.png" mode="aspectFit" />
                    </view>
                  </view>
                </view>
              </view>
            </view>
          </view>

          <block v-else>
            <view v-for="(item, index) in visiblePosts" :key="item && (item.portfolioId || item._id) ? (item.portfolioId || item._id) : index" class="post-item-wrapper" :style="{ backgroundColor: item.backgroundColor }">
              <view 
              class="post-content-navigator" 
              :class="{ 'has-vote-section': item.isExpanded }"
              @tap="togglePostExpansion" 
              @longpress="onLongPressCard" 
              :data-index="index" 
              :data-postid="item._id"
            >
                <view class="post-item">
                  <view :class="'post-content ' + (item.isExpanded ? 'expanded' : 'collapsed') + (!item.isExpanded && (!item.displayHighlightLines || item.displayHighlightLines.length === 0) ? ' no-highlight' : '')" v-if="item.displayContent" :style="{ color: item.textColor, whiteSpace: 'pre-wrap' }">
                    <block v-if="item.isExpanded">
                      {{ item.displayContent }}
                    </block>
                    <block v-else>
                      <!-- 折叠状态下只显示高光行 -->
                      <block v-if="item.displayHighlightLines && item.displayHighlightLines.length > 0">
                        <text v-for="(highlightLine, hIdx) in item.displayHighlightLines" :key="hIdx" style="font-weight: 700; display: block;">{{ highlightLine }}</text>
                      </block>
                      <block v-else>
                        {{ item.displayContent }}
                      </block>
                    </block>
                  </view>

                  <!-- 作者签名 - 展开时显示大签名 -->
                  <view v-if="item.isExpanded && item.authorSignature" class="user-signature">
                    <image v-if="mediaSrc(item.authorSignature, 'optional')" class="signature-image" :src="mediaSrc(item.authorSignature, 'optional')" @load="mediaReady(item.authorSignature)" @error="mediaError(item.authorSignature)" mode="aspectFit"></image>
                  </view>

                  <!-- 作者签名 - 折叠时显示小签名 -->
                  <view v-if="!item.isExpanded && item.authorSignature" class="user-signature-small">
                    <image v-if="mediaSrc(item.authorSignature, 'optional')" class="signature-image-small" :src="mediaSrc(item.authorSignature, 'optional')" @load="mediaReady(item.authorSignature)" @error="mediaError(item.authorSignature)" mode="aspectFit"></image>
                  </view>
                </view>
              </view>

              <!-- 交互区（展开时显示） -->
              <view class="vote-section" v-if="item.isExpanded" :style="{ backgroundColor: item.backgroundColor }">
                <view class="actions-left"><!-- 预留左侧空间 --></view>
                <view class="button-group">
                  <text v-if="item.adding">添加中</text>
                  <view v-else class="delete-icon-container" @tap.stop.prevent="onDeleteFromPortfolio" :data-portfolioid="item.portfolioId" :data-index="index">
                    <image class="delete-icon" src="/static/images/delete.png" mode="aspectFit" />
                  </view>
                </view>
              </view>
            </view>
          </block>
        </view>

        <!-- 底部加载/结束提示 -->
        <view class="loading-footer">
          <text v-if="isLoadingMore" class="loading-footer-text">加载中...</text>
          <text v-else-if="hasMore" class="loading-footer-action" @tap="loadMore">加载更多</text>
          <text v-else-if="visiblePosts.length > 0">—— 到底啦 ——</text>
        </view>
      </view>
    </scroll-view>
    </view>

    <!-- 顶部提示（用于调试滑动预加载阈值） -->
    <view v-if="showPageIndicator" class="page-indicator"></view>

    <!-- 批量添加弹窗 -->
    <AppMotion :visible="showAddModal" ref="addMotion" @dismiss="hideAddModal" mask-class="collection-create-dialog bulk-add-dialog" :mask-dark="appThemeMode === 'dark'" close-on-mask>
      <view class="collection-create-panel app-motion-panel" @tap.stop>
        <view class="collection-create-header">
          <text class="collection-create-title">批量添加作品</text>
        </view>
        <scroll-view class="collection-create-body" scroll-y @touchmove.stop>
          <text class="tip-text">从您的原创诗歌中选择要添加到作品集的内容</text>
          <view class="my-posts-section">
            <text class="section-title">我的原创诗歌</text>
            <view class="posts-list">
              <view v-if="myPostsLoading" class="loading-small">
                <text>加载中...</text>
              </view>
              <view v-else-if="myPosts.length === 0" class="empty-small">
                <text>暂无原创诗歌</text>
              </view>
              <view v-else class="posts-list-simple" :class="{ 'posts-list-simple--grid': myPosts.length > 1 }">
                <poem-selection-item
                  v-for="post in myPosts"
                  :key="post._id"
                  :post="post"
                  :selected="selectedPostIds.includes(post._id)"
                  :date-label="formatDate(post.createTime)"
                  @select="toggleSelectPost"
                />
              </view>
            </view>
          </view>
        </scroll-view>
        <view class="collection-create-footer">
          <button class="collection-create-button create-cancel" @tap="$refs.addMotion.dismiss()">取消</button>
          <button class="collection-create-button create-confirm" @tap="addToPortfolio" :disabled="selectedPostIds.length === 0">
            添加 ({{ selectedPostIds.length }})
          </button>
        </view>
      </view>
    </AppMotion>
  </view>

    <app-overlay-host />
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';
import PoemSelectionItem from '@/components/poem/PoemSelectionItem.vue';
import skeleton from '@/components/skeleton/skeleton';
import dualActionTopBar from '@/components/dual-action-top-bar/dual-action-top-bar.vue';
import { cloudCall } from '@/utils/cloudCall.js';
import likeIcon from '@/utils/likeIcon.js';
import { togglePostLike } from '../../utils/likeService.js';
import { changePortfolioItem } from '../../api-cache/portfolio.js';
import { getOpenid } from '@/utils/app-state.js';
import { attachPoemDisplayFields } from '../../utils/poemDisplay.js';
import { syncLikeStatusForPosts, getLatestLikeStatus } from '../../utils/likeStatusSync.js';
import { getWindowInfoCompat } from '@/utils/system-info.js';
// authorSignature???????????????????ignatureCache

const PAGE_SIZE = 10;

export default {
  components: { AppMotion, PoemSelectionItem,
    skeleton,
    dualActionTopBar
  },
  data() {
    return {
      postList: [],
      page: 0,
      hasMore: true,
      isLoading: true,
      isLoadingMore: false,
      lastUsedColorIndex: -1,
      backgroundColors: ['#a4c4bd', '#c9cfcf', '#906161', '#909388'],
      showPageIndicator: false,
      votingInProgress: {},
      viewportFillTimer: null,
      viewportAutoFillCount: 0,
      // portfolio-detail 特有属性
      folderId: '',
      folderName: '',
      // 批量添加相关
      showAddModal: false,
      myPosts: [],
      myPostsLoading: false,
      selectedPostIds: [],
      // 当前作品集内已有的帖子ID（用于过滤批量添加列表，避免重复）
      existingPostIds: []
    };
  },
  computed: {
    visiblePosts() {
      return this.postList.filter(post => !post.removing);
    },
    useTwoColumnPoems() {
      return !!(this.appLayout && this.appLayout.poemColumns >= 2 && this.visiblePosts.length > 1);
    },
    isSingleWidePoem() {
      return !!(this.appLayout && this.appLayout.poemColumns >= 2 && this.visiblePosts.length === 1);
    },
    viewportFillWatchKey() {
      const layout = this.appLayout || {};
      return `${layout.poemColumns || 1}:${layout.windowWidth || 0}:${layout.windowHeight || 0}`;
    },
    leftColumnPoems() {
      const list = this.visiblePosts;
      const out = [];
      for (let i = 0; i < list.length; i += 2) {
        out.push({ item: list[i], index: i });
      }
      return out;
    },
    rightColumnPoems() {
      const list = this.visiblePosts;
      const out = [];
      for (let i = 1; i < list.length; i += 2) {
        out.push({ item: list[i], index: i });
      }
      return out;
    }
  },
  watch: {
    viewportFillWatchKey() {
      if (!this.isLoading && !this.isLoadingMore && this.hasMore && Array.isArray(this.postList) && this.postList.length > 0) {
        this.scheduleViewportFillCheck({ resetCounter: true });
      }
    }
  },
  onLoad(options) {
    // 注册全局点赞事件
    try { uni.$on && uni.$on('like-changed', this.onGlobalLikeChanged); } catch (_) {}
    // 获取传入的文件夹ID和名称
    this.folderId = options.folderId || '';
    this.folderName = decodeURIComponent(options.folderName || '作品集');
    
    this.getIndexData();
  },
  onShow() {
    // 回到页面时，用缓存对齐当前可见帖子的点赞状态
    try { this.syncLikeStatusFromCache && this.syncLikeStatusFromCache(); } catch (_) {}
  },
  onUnload() {
    this._closed = true;
    this.clearPortfolioTimers();
    // 取消全局点赞事件监听
    try { uni.$off && this.onGlobalLikeChanged && uni.$off('like-changed', this.onGlobalLikeChanged); } catch (_) {}
  },
  beforeUnmount() {
    this.clearPortfolioTimers();
  },
  onPullDownRefresh() {
    console.log('【portfolio-detail】📱 下拉刷新，重新获取数据');
    this.getIndexData(() => {
      console.log('【portfolio-detail】✅ 下拉刷新完成，停止刷新动画');
      uni.stopPullDownRefresh();
    });
  },
  onPageScroll(e) {
    if (this._scrollTimer) clearTimeout(this._scrollTimer);
    this._scrollTimer = setTimeout(() => {
      if (!this.hasMore || this.isLoadingMore || this.isLoading) return;
      try {
        const info = getWindowInfoCompat();
        const winH = info.windowHeight;
        uni.createSelectorQuery().in(this).select('#post-list-container').boundingClientRect((rect) => {
          if (!rect || !rect.height) return;
          const distanceToBottom = rect.height - e.scrollTop - winH;
          const preloadThreshold = winH * 1.5;
          if (distanceToBottom < preloadThreshold) {
            this.showPageIndicator = true;
            this.getPostList(() => { this.showPageIndicator = false; });
          }
        }).exec();
      } catch (_) {}
    }, 100);
  },
  methods: {
    clearPortfolioTimers() {
      if (this._scrollTimer) {
        clearTimeout(this._scrollTimer);
        this._scrollTimer = null;
      }
      if (this.viewportFillTimer) {
        clearTimeout(this.viewportFillTimer);
        this.viewportFillTimer = null;
      }
    },
    scheduleViewportFillCheck({ resetCounter = false } = {}) {
      if (resetCounter) {
        this.viewportAutoFillCount = 0;
      }
      if (this.viewportFillTimer) {
        clearTimeout(this.viewportFillTimer);
        this.viewportFillTimer = null;
      }
      if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
      if (!Array.isArray(this.postList) || this.postList.length === 0) return;
      if (this.viewportAutoFillCount >= 3) return;

      this.$nextTick(() => {
        this.viewportFillTimer = setTimeout(() => {
          this.viewportFillTimer = null;
          this.checkViewportFill();
        }, 120);
      });
    },
    checkViewportFill() {
      if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
      if (!Array.isArray(this.postList) || this.postList.length === 0) return;
      if (this.viewportAutoFillCount >= 3) return;

      try {
        uni.createSelectorQuery()
          .in(this)
          .select('.content-scroll')
          .boundingClientRect()
          .select('#post-list-container')
          .boundingClientRect()
          .exec((res) => {
            const scrollRect = Array.isArray(res) ? res[0] : null;
            const listRect = Array.isArray(res) ? res[1] : null;
            if (!listRect || !listRect.height) return;
            if (!this.hasMore || this.isLoading || this.isLoadingMore) return;
            const winH = (this.appLayout && Number(this.appLayout.windowHeight)) || 0;
            const viewportBottom = scrollRect && Number.isFinite(scrollRect.bottom) && scrollRect.height > 0
              ? scrollRect.bottom
              : winH;
            const listBottom = Number.isFinite(listRect.bottom) ? listRect.bottom : ((listRect.top || 0) + listRect.height);
            if (viewportBottom > 0 && listBottom <= viewportBottom + 80) {
              this.viewportAutoFillCount += 1;
              this.getPostList();
            }
          });
      } catch (_) {}
    },
    callCloudFunction(name, data = {}, extraOptions = {}) {
      return cloudCall(name, data, Object.assign({ pageTag: 'portfolio-detail', context: this, requireAuth: true }, extraOptions));
    },
    getIndexData(callback) {
      if (this.isLoadingMore || this.hasPortfolioWrites()) {
        this._refreshAfterWrite = true;
        if (typeof callback === 'function') callback();
        return;
      }
      console.log('【portfolio-detail】开始获取数据，callback:', typeof callback);
      this.viewportAutoFillCount = 0;
      this.setData({
        isLoading: true, 
        postList: [], 
        page: 0, 
        hasMore: true 
      });
      this.getPostList(() => { 
        console.log('【portfolio-detail】getPostList 完成，设置 isLoading: false');
        this.setData({ isLoading: false });
        this.scheduleViewportFillCheck({ resetCounter: true });
        if (typeof callback === 'function') {
          console.log('【portfolio-detail】执行回调函数');
          callback();
        }
      });
    },
    generateRandomBackgroundColor() {
      const colors = this.backgroundColors;
      const last = this.lastUsedColorIndex;
      if (last === -1) {
        const idx = Math.floor(Math.random() * colors.length);
        this.lastUsedColorIndex = idx;
        return colors[idx];
      }
      const avail = colors.filter((_, i) => i !== last);
      const pick = avail[Math.floor(Math.random() * avail.length)];
      this.lastUsedColorIndex = colors.indexOf(pick);
      return pick;
    },
    async getPostList(cb) {
      if (this.hasPortfolioWrites()) {
        this._moreAfterWrite = true;
        if (typeof cb === 'function') cb();
        return;
      }
      console.log('【portfolio-detail】getPostList 开始，isLoadingMore:', this.isLoadingMore, 'callback:', typeof cb);
      if (this.isLoadingMore) {
        console.log('【portfolio-detail】正在加载更多，跳过请求');
        if (typeof cb === 'function') cb();
        return;
      }
      this.setData({ isLoadingMore: true });
      const revision = this._listRevision;
      const viewer = getOpenid();
      try {
        // 修改云函数调用，使用 getPortfolioItems 而不是 getPostList
        const res = await this.callCloudFunction('getPortfolioItems', {
          folderId: this.folderId,
          skip: this.postList.length,
          limit: PAGE_SIZE
        });
        if (viewer !== getOpenid() || this._closed) return;
        if (revision !== this._listRevision) {
          this._moreAfterWrite = true;
          return;
        }
        const list = (res && res.result && res.result.portfolioItems) ? res.result.portfolioItems : [];
        console.log('【portfolio-detail】获取到作品数量:', list.length);
        
        // 优先使用本地缓存中的点赞状态，如果没有缓存则使用云函数返回的状态
                
        list.forEach((p) => {
          // 优先使用数据库中保存的背景颜色，如果没有则随机生成
          p.backgroundColor = p.backgroundColor || this.generateRandomBackgroundColor();
          p.textColor = p.textColor || '#222';
          p.isExpanded = false;
          // authorSignature已从云函数返回，保留原始值（如果没有则为空字符串）
          p.authorSignature = p.authorSignature || '';
          const normalized = attachPoemDisplayFields(p);
          p.displayContent = normalized.displayContent;
          p.displayHighlightLines = normalized.displayHighlightLines;
          
          // 尝试从本地缓存获取点赞状态
          const cachedStatus = getLatestLikeStatus(p._id);
          if (cachedStatus) {
            p.votes = cachedStatus.votes;
            p.isVoted = cachedStatus.isVoted;
          }
          p.likeIcon = likeIcon && likeIcon.getLikeIcon ? likeIcon.getLikeIcon(p.votes || 0, !!p.isVoted) : '';
        });
        
        // 处理分页数据，避免重复
        const newPostList = !this.postList.length ? list : (() => {
          const existingIds = new Set(this.postList.map(p => p._id));
          const uniqueNewList = list.filter(p => p && p._id && !existingIds.has(p._id));
          return this.postList.concat(uniqueNewList);
        })();
        this.setData({
          postList: newPostList,
          page: this.page + 1,
          hasMore: list.length === PAGE_SIZE
        });
        
        // authorSignature已从云函数返回，无需额外获取
        console.log('【portfolio-detail】数据处理完成');
      } catch (e) {
        console.error('【portfolio-detail】获取作品列表失败:', e);
        uni.showToast({ title: '加载失败', icon: 'none' });
      } finally {
        console.log('【portfolio-detail】设置 isLoadingMore: false，执行回调');
        this.setData({ isLoadingMore: false });
        if (this.hasMore && !this.isLoading && Array.isArray(this.postList) && this.postList.length > 0) {
          this.scheduleViewportFillCheck();
        }
        if (typeof cb === 'function') {
          console.log('【portfolio-detail】执行回调函数');
          cb();
        }
        this.resumePortfolioReads();
      }
    },
    togglePostExpansion(e) {
      const index = this.postList.findIndex(post => post._id === e.currentTarget.dataset.postid);
      if (index < 0) return;
      const post = this.postList[index];
      const next = !post.isExpanded;

      this.setData({ [`postList[${index}].isExpanded`]: next });
      // authorSignature已从云函数返回，无需额外获取
    },
    onCommentClick(e) {
      const postId = e.currentTarget.dataset.postid;
      uni.navigateTo({ url: `/pages/post-detail/post-detail?id=${postId}` });
    },
    onLikeIconError() {},

    async onVote(e) {
      const postId = e.currentTarget.dataset.postid;
      const index = e.currentTarget.dataset.index;
      if (this.votingInProgress[postId]) return;
      this.setData({ [`votingInProgress.${postId}`]: true });
      const list = this.postList;
      const originalVotes = Number(list[index].votes) || 0;
      const wasVoted = !!list[index].isVoted;

      // 乐观更新
      const optimisticVotes = wasVoted ? Math.max(0, originalVotes - 1) : originalVotes + 1;
      list[index].votes = optimisticVotes;
      list[index].isVoted = !wasVoted;
      list[index].likeIcon = likeIcon.getLikeIcon(list[index].votes, list[index].isVoted);
      this.setData({ postList: list });

      try {
        const result = await togglePostLike(postId, {
          pageTag: 'portfolio-detail',
          context: this,
          currentVotes: originalVotes,
          currentIsLiked: wasVoted,
          requireAuth: true
        });
        if (result && result.success) {
          const updates = {};
          updates[`postList[${index}].votes`] = result.votes;
          updates[`postList[${index}].isVoted`] = result.isLiked;
          updates[`postList[${index}].likeIcon`] = result.likeIcon;
          this.setData(updates);
        } else {
          // 回滚
          const updates = {};
          updates[`postList[${index}].votes`] = originalVotes;
          updates[`postList[${index}].isVoted`] = wasVoted;
          updates[`postList[${index}].likeIcon`] = likeIcon.getLikeIcon(originalVotes, wasVoted);
          this.setData(updates);
        }
      } catch (err) {
        const updates = {};
        updates[`postList[${index}].votes`] = originalVotes;
        updates[`postList[${index}].isVoted`] = wasVoted;
        updates[`postList[${index}].likeIcon`] = likeIcon.getLikeIcon(originalVotes, wasVoted);
        this.setData(updates);
        uni.showToast({ title: '操作失败', icon: 'none' });
      } finally {
        this.setData({ [`votingInProgress.${postId}`]: false });
      }
    },

    // 跨页同步：监听全局点赞变更
    onGlobalLikeChanged(e = {}) {
      try {
        const postId = e.postId;
        if (!postId) return;
        const list = this.postList || [];
        const idx = list.findIndex(p => p && (p._id === postId || p.id === postId));
        if (idx > -1) {
          const votes = typeof e.votes === 'number' ? e.votes : (list[idx].votes || 0);
          const isLiked = typeof e.isLiked === 'boolean' ? e.isLiked : !!list[idx].isVoted;
          const updates = {};
          updates[`postList[${idx}].votes`] = votes;
          updates[`postList[${idx}].isVoted`] = isLiked;
          updates[`postList[${idx}].likeIcon`] = likeIcon.getLikeIcon(votes, isLiked);
          this.setData(updates);
        }
      } catch (_) {}
    },

    // 从缓存同步点赞状态
    syncLikeStatusFromCache() {
      try {
        const list = Array.isArray(this.postList) ? this.postList : [];
        const ids = list.map(p => p && p._id).filter(Boolean);
        if (!ids.length) return;
        try { 
          syncLikeStatusForPosts(ids); 
        } catch (_) {}
        let changed = false;
        const next = list.slice();
        for (let i = 0; i < next.length; i += 1) {
          const p = next[i]; 
          if (!p || !p._id) continue;
          const s = getLatestLikeStatus(p._id);
          if (s && ((p.votes || 0) !== s.votes || !!p.isVoted !== !!s.isVoted)) {
            p.votes = s.votes; 
            p.isVoted = s.isVoted; 
            p.likeIcon = likeIcon.getLikeIcon(s.votes, s.isVoted);
            changed = true;
          }
        }
        if (changed) {
          const updates = {};
          next.forEach((p, idx) => {
            if (p && p._id) {
              updates[`postList[${idx}].votes`] = p.votes;
              updates[`postList[${idx}].isVoted`] = p.isVoted;
              updates[`postList[${idx}].likeIcon`] = p.likeIcon;
            }
          });
          this.setData(updates);
        }
      } catch (err) { 
        console.warn('[portfolio-detail] syncLikeStatusFromCache failed', err); 
      }
    },
    onLongPressCard(e) {
      const postId = e.currentTarget.dataset.postid;
      if (postId) {
        uni.navigateTo({ url: `/pages/post-detail/post-detail?id=${postId}` });
      }
    },
    touchStart() {},
    touchEnd() {},

    // 返回上一页
    goBack() {
      uni.navigateBack();
    },

    // 两个查询互相独立，打开弹窗后并行读取。旧弹窗的结果不得覆盖新选择。
    async openAddModal() {
      const viewer = getOpenid();
      const folderId = this.folderId;
      const request = this._selectionRequest = (this._selectionRequest || 0) + 1;
      const current = () => !this._closed && this.showAddModal && this._selectionRequest === request &&
        this.folderId === folderId && getOpenid() === viewer;
      this.setData({ showAddModal: true, myPostsLoading: true, myPosts: [], selectedPostIds: [] });
      try {
        const [items, mine] = await Promise.all([
          this.callCloudFunction('getPortfolioItems', { folderId, skip: 0, limit: 500, idsOnly: true })
            .catch(() => null),
          this.callCloudFunction('getMyProfileData', { skip: 0, limit: 50 })
        ]);
        if (!current()) return;
        if (!mine?.result?.success || !Array.isArray(mine.result.posts)) throw new Error('加载失败');
        const ids = Array.isArray(items?.result?.postIds) ? items.result.postIds : [];
        const existing = new Set([...ids, ...this.postList.map(post => post._id)]);
        const myPosts = mine.result.posts.filter(post => post.isOriginal === true && post.isPoem === true &&
          !existing.has(post._id));
        this.setData({ myPosts, existingPostIds: ids });
      } catch (error) {
        if (current()) uni.showToast({ title: '加载失败', icon: 'none' });
      } finally {
        if (current()) this.myPostsLoading = false;
      }
    },

    hideAddModal() {
      if (this.$refs?.addMotion?.rendered) {
        this.$refs.addMotion.dismiss(this.hideAddModal);
        return;
      }
      this.setData({ showAddModal: false, selectedPostIds: [] });
    },

    // 切换选择帖子
    toggleSelectPost(post) {
      const index = this.selectedPostIds.indexOf(post._id);
      if (index > -1) {
        // 如果已选中，则取消选中
        this.selectedPostIds.splice(index, 1);
      } else {
        // 如果未选中，则添加到选中列表
        this.selectedPostIds.push(post._id);
      }
      this.setData({
        selectedPostIds: this.selectedPostIds
      });
    },

    // 写入期间保留本地行。分页或下拉刷新晚到时，等这批操作结束再继续读取。
    hasPortfolioWrites() {
      return this.postList.some(item => item.adding || item.removing);
    },

    resumePortfolioReads() {
      if (this._closed || this.isLoadingMore || this.hasPortfolioWrites()) return;
      const more = this._moreAfterWrite;
      this._moreAfterWrite = false;
      if (this._refreshAfterWrite) {
        this._refreshAfterWrite = false;
        this.getIndexData();
      } else if (this.hasMore && more) {
        this.getPostList();
      }
    },

    async addToPortfolio() {
      const viewer = getOpenid();
      const folderId = this.folderId;
      const existing = new Set([...this.existingPostIds, ...this.postList.map(post => post._id)]);
      const selected = this.myPosts.filter(post => this.selectedPostIds.includes(post._id) && !existing.has(post._id));
      if (!viewer || !folderId || !selected.length) return;
      const current = () => !this._closed && this.folderId === folderId && getOpenid() === viewer;
      this._listRevision = (this._listRevision || 0) + 1;
      this.isLoading = false;
      this.postList = selected.map(post => attachPoemDisplayFields({
        ...post,
        adding: true,
        isExpanded: false,
        backgroundColor: post.backgroundColor || this.generateRandomBackgroundColor(),
        textColor: post.textColor || '#222'
      })).concat(this.postList);
      this.selectedPostIds = [];
      this.hideAddModal();

      // 独立确认，单首失败只移除这一首，其他已成功的作品不做重放。
      let failed = 0;
      await Promise.all(selected.map(async post => {
        const postId = post._id;
        try {
          const result = await changePortfolioItem({ folderId, postId, context: this });
          if (!current()) return;
          if (!result.portfolioId) this._refreshAfterWrite = true;
          this.postList = this.postList.map(item => item._id === postId
            ? { ...item, adding: false, portfolioId: result.portfolioId } : item);
        } catch (error) {
          if (!current()) return;
          failed++;
          this.postList = this.postList.filter(item => item._id !== postId);
        }
      }));
      if (!current()) return;
      if (failed) uni.showToast({ title: failed + ' 首未能添加，请重试', icon: 'none' });
      this.resumePortfolioReads();
    },

    // 格式化日期
    formatDate(dateString) {
      if (!dateString) return '';
      const date = new Date(dateString);
      const now = new Date();
      const diff = now - date;
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      
      if (days === 0) {
        return '今天';
      } else if (days === 1) {
        return '昨天';
      } else if (days < 7) {
        return `${days}天前`;
      } else {
        return date.toLocaleDateString();
      }
    },

    // 加载更多
    loadMore() {
      if (!this.hasMore || this.isLoadingMore || this.isLoading) return;
      this.getPostList();
    },

    onDeleteFromPortfolio(e) {
      const { portfolioid: portfolioId } = e.currentTarget.dataset;
      const viewer = getOpenid();
      const folderId = this.folderId;
      const current = () => !this._closed && this.folderId === folderId && viewer === getOpenid();
      if (!portfolioId || !viewer) return;
      uni.showModal({
        title: '确认删除',
        content: '确定要从作品集中移除此诗歌吗？',
        success: async res => {
          if (!res.confirm || !current()) return;
          const post = this.postList.find(item => item.portfolioId === portfolioId);
          if (!post || post.removing || post.adding) return;
          this._listRevision = (this._listRevision || 0) + 1;
          post.removing = true;
          try {
            await changePortfolioItem({ folderId, postId: post._id, portfolioId, context: this });
            if (!current()) return;
            this.postList = this.postList.filter(item => item.portfolioId !== portfolioId);
            if (!this.postList.length) this._moreAfterWrite = true;
            this.existingPostIds = this.existingPostIds.filter(id => id !== post._id);
          } catch (error) {
            if (!current()) return;
            this.postList = this.postList.map(item => item.portfolioId === portfolioId
              ? { ...item, removing: false } : item);
            uni.showToast({ title: error.message || '移除失败', icon: 'none' });
          } finally {
            if (current()) this.resumePortfolioReads();
          }
        }
      });
    }
  }
};
</script>

<style>
/* 诗歌内容使用汇文明朝字体，其他地方使用系统默认字体 */

.portfolio-detail-page {
  background: var(--app-page-bg, #fff);
  color: var(--app-primary-text, #111111);
  height: 100vh;
  display: flex;
  flex-direction: column;
}

.portfolio-detail-page .container {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.portfolio-detail-page .content-scroll {
  flex: 1;
  height: 0;
}

.portfolio-detail-page .content-container {
  width: 100%;
  box-sizing: border-box;
  padding: 100rpx; /* 与 poem-square 保持一致的左右边距 */
  padding-top: calc(var(--app-safe-area-top, 0px) + 150rpx); /* 避让顶部双动作栏 */
  padding-bottom: calc(64rpx + var(--app-safe-area-bottom, 0px));
  display: flex;
  flex-direction: column;
  align-items: stretch; /* 让卡片撑满容器 */
}

.portfolio-detail-page .content-container--wide {
  max-width: 1080px;
  margin-left: auto;
  margin-right: auto;
  padding-top: calc(var(--app-safe-area-top, 0px) + 76px);
  padding-left: calc(24px + var(--app-safe-area-left, 0px));
  padding-right: calc(24px + var(--app-safe-area-right, 0px));
  padding-bottom: calc(36px + var(--app-safe-area-bottom, 0px));
}

.post-list-container--single-wide {
  max-width: 640px;
  width: 100%;
  margin-left: auto;
  margin-right: auto;
}

.portfolio-poem-masonry .post-item-wrapper {
  margin-bottom: 20px;
}
.empty-state { text-align: center; padding: 100rpx 0; color: var(--app-muted-text, #999); }
.empty-text { font-size: 32rpx; margin-bottom: 10rpx; color: var(--app-secondary-text, #666); }
.empty-subtext { font-size: 24rpx; color: var(--app-muted-text, #999); }

/* poem.css inspired card styles */
.post-item-wrapper {
  width: 100%; /* 占满容器，消除左右空白 */
  margin-left: 0;
  margin-right: 0;
  border-radius: 30rpx; /* 15px * 2 */
  margin-bottom: 40rpx; /* 与 poem-square 保持一致的卡片间距 */
  overflow: hidden;
  box-shadow: 0 8rpx 8rpx rgba(0, 0, 0, 0.25); /* 0px 4px 4px * 2 */
  transition: transform .3s ease;
  border: none;
  position: relative; /* 为卷边效果添加定位 */
}



/* 背景颜色现在通过内联样式动态设置，不再使用固定的CSS类 */

.post-item-wrapper:active { transform: scale(0.98); }
.post-content-navigator { 
  display: block; 
  width: 100%;
  border-radius: 30rpx; /* 默认完整圆角（折叠态） */
  overflow: hidden;
}

/* 展开态时，post-content-navigator 只保留上方圆角 */
.post-content-navigator.has-vote-section {
  border-radius: 30rpx 30rpx 0 0;
}

.post-item { padding: 26rpx 50rpx 26rpx 60rpx; position: relative; width: 100%; box-sizing: border-box; } /* 与 poem-square 保持一致的内边距 */

/* Typography inspired by poem.css */
.post-content {
  font-family: 'Huiwen-mincho', '汇文明朝', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-style: normal;
  font-weight: 500;
  font-size: 28rpx; /* 调小字体：14px * 2 */
  line-height: 38rpx; /* 调整行距：19px * 2 */
  margin: 30rpx 0;
  width: 100%;
  color: #FFFFFF;
}

/* 文字颜色现在通过内联样式动态设置 */
/* 折叠态：当没有高光行时显示前三行，有高光行时显示高光行 */
.post-content.collapsed {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 当没有高光行时，使用三行裁切 */
.post-content.collapsed.no-highlight {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.post-content.expanded { display: block; overflow: visible; }
.comment-emoji{ font-size: 40rpx; }
.comment-icon { width: 60rpx; height: 60rpx; }
.vote-section { 
  display: flex; 
  justify-content: space-between; 
  align-items: center; 
  padding: 35rpx 50rpx;
  border-radius: 0 0 30rpx 30rpx; /* 只保留下方圆角，与 poem-square 保持一致 */
}
.actions-left { flex: 1; display: flex; align-items: center; gap: 20rpx; }
.button-group { display: flex; align-items: center; gap: 30rpx; }
.comment-count { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; }
.vote-count { display: flex; align-items: center; gap: 8rpx; padding: 10rpx 15rpx; border-radius: 20rpx; background: rgba(255,255,255,.9); box-shadow: 0 2rpx 8rpx rgba(0,0,0,.1); }
.comment-icon { width: 60rpx; height: 60rpx; }
.delete-icon {
  width: 80rpx;
  height: 80rpx;
  filter: var(--app-post-action-icon-filter, none);
  opacity: var(--app-post-action-icon-opacity, 1);
}

/* 用户签名样式 */
.user-signature {
  position: absolute;
  bottom: -25rpx; /* 从15rpx往下移动40rpx */
  right: 60rpx;
  z-index: 10;
  pointer-events: none; /* 防止签名影响点击事件 */
}

.signature-image {
  width: 180rpx;
  height: 90rpx;
  opacity: 0.8; /* 稍微透明，不抢夺主要内容的注意力 */
  filter: drop-shadow(0 2rpx 4rpx rgba(0, 0, 0, 0.1)); /* 添加轻微阴影 */
  display: block; /* 确保图片正确显示 */
  background: transparent; /* 确保背景透明 */
}

/* 小签名样式 - 折叠状态下显示 */
.user-signature-small {
  position: absolute;
  bottom: 30rpx;
  right: 60rpx;
  z-index: 10;
  pointer-events: none; /* 防止签名影响点击事件 */
}

.signature-image-small {
  width: 100rpx;
  height: 50rpx;
  opacity: 0.6; /* 更透明，不抢夺主要内容的注意力 */
  filter: drop-shadow(0 1rpx 2rpx rgba(0, 0, 0, 0.1)); /* 添加轻微阴影 */
  display: block; /* 确保图片正确显示 */
  background: transparent; /* 确保背景透明 */
}

.loading-footer { 
  text-align: center; 
  color: var(--app-muted-text, #666);
  padding: 40rpx 0 60rpx; 
  font-size: 28rpx;
}
.loading-footer-text {
  font-size: 26rpx;
  color: var(--app-muted-text, #999);
}
.loading-footer-action {
  display: inline-block;
  padding: 12rpx 32rpx;
  border-radius: 999rpx;
  font-size: 26rpx;
  color: var(--app-secondary-text, #666);
  background: var(--app-subtle-surface-bg, #f2f2f2);
  cursor: pointer;
}
.page-indicator { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(0,0,0,.7); color: #fff; padding: 20rpx 40rpx; border-radius: 40rpx; z-index: 1000; font-size: 28rpx; }
.page-indicator-text { text-align: center; }


/* 批量选择内容；面板及按钮复用居中弹窗样式。 */
.tip-text {
  display: block;
  font-size: 28rpx;
  line-height: 1.6;
  color: var(--create-muted);
  margin-bottom: 24rpx;
}

.my-posts-section {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.section-title {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--create-text);
  margin-bottom: 20rpx;
}

.posts-list {
  width: 100%;
}

.loading-small, .empty-small {
  text-align: center;
  padding: 60rpx 0;
  color: var(--create-muted);
  font-size: 28rpx;
}

/* 简化的作品选择列表样式 */
.posts-list-simple {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

@media screen and (min-width: 600px) {
  .bulk-add-dialog .collection-create-panel {
    max-width: 640px;
  }

  .bulk-add-dialog .posts-list-simple--grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
}

@media screen and (min-width: 840px) {
  .bulk-add-dialog .collection-create-panel {
    max-width: 720px;
  }
}

/* 横屏或可视高度较小时，留出足够空间滚动和点选作品。 */
@media (max-height: 500px) {
  .portfolio-detail-page .content-container {
    padding-top: calc(var(--app-safe-area-top, 0px) + 64px);
  }
  .empty-state {
    padding: 48rpx 0;
  }
  .bulk-add-dialog { padding: 16px; }
  .bulk-add-dialog .collection-create-panel { padding: 20rpx; }
  .bulk-add-dialog .collection-create-header { margin-bottom: 12rpx; }
  .bulk-add-dialog .collection-create-footer { margin-top: 16rpx; }
}

</style>

<style src="@/styles/collection-create-dialog.css"></style>
