<template>
    <!-- #ifdef MP-WEIXIN -->
    <page-meta :page-style="'background-color: ' + appThemeVars['--app-page-bg'] + ';'" />
    <!-- #endif -->
    <view
        class="profile-page-root"
        :class="{
            'profile-page-root--with-background': profileFullBackground,
            'profile-page-root--wide-rail': hasLeftNavRail,
            'profile-page-root--wide': isWideLayout,
            'profile-page-root--split': isSplitDetailLayout
        }"
        :data-app-theme="appThemeMode"
        :style="profilePageStyle"
    >
        <!-- 主页背景图层 - 全屏模式 -->
        <image
            v-if="profileFullBackground && appBackgroundImageSrc"
            class="profile-bg-image"
            :src="appBackgroundImageSrc"
            mode="aspectFill"
            @load="mediaReady(appBackgroundResolvedUrl)"
            @error="mediaError(appBackgroundResolvedUrl)"
        />
        <view v-if="profileFullBackground" class="profile-bg-overlay"></view>

        <!-- pages/profile/profile.wxml -->
        <view :class="['profile-container', { 'profile-container--with-background': profileFullBackground }]">
            <!-- 骨架屏：当 isLoading 为 true 时，显示骨架屏，其他所有内容都不渲染 -->
            <view v-if="!hasInitialSnapshot && isLoading">
                <skeleton pageType="profile" />
            </view>

            <!-- 真实内容：当 isLoading 为 false 时，显示真实页面 -->
            <view
                v-else
                :class="['profile-scroll-container', { 'profile-scroll-container--with-background': profileFullBackground }]"
            >
                <!-- Main Content -->
                <view
                    class="profile-main-content"
                    :class="{
                        'profile-main-content--with-background': profileFullBackground,
                        'profile-main-content--header-background': profileHeaderBackground,
                        'profile-main-content--search': isProfileSearchActive
                    }"
                >
                    <view class="profile-left-column">
                        <view
                            class="profile-hero-section"
                            :class="{ 'profile-hero-section--with-background': profileHeaderBackground }"
                            :style="profileHeroStyle"
                        >
                            <image v-if="backgroundPreview && backgroundPreview.url" class="profile-hero-bg-image profile-hero-bg-preview"
                                :src="backgroundPreview.url" mode="aspectFill" />
                            <image
                                v-else-if="profileHeaderBackground && appBackgroundImageSrc"
                                class="profile-hero-bg-image"
                                :src="appBackgroundImageSrc"
                                mode="aspectFill"
                                @load="mediaReady(appBackgroundResolvedUrl)"
                                @error="mediaError(appBackgroundResolvedUrl)"
                            />
                            <view v-if="profileHeaderBackground" class="profile-hero-bg-overlay"></view>
                            <view class="profile-tap-area" @tap="handleManageBackground">
                            <ProfileCard
                                :user-info="userInfo"
                                :follower-count="followerCount"
                                :growth-stats="growthStats"
                                :is-self="isViewingSelf"
                                :show-growth-stats="shouldShowGrowthStats"
                                :search-active="isProfileSearchActive"
                                :search-focused="profileSearchFocused"
                                :search-keyword="profileSearchKeyword"
                                @avatar-error="onAvatarError"
                                @edit-profile="navigateToEditProfile"
                                @toggle-sidebar="toggleSidebar"
                                @navigate-fans="navigateToFans"
                                @avatar-click="handleAvatarPreview"
                                @open-search="openProfileSearch"
                                @close-search="closeProfileSearch"
                                @search-input="updateProfileSearch"
                                @search-confirm="confirmProfileSearch"
                            />
                            </view>
                        </view>

                        <!-- 宽屏分栏模式下，名片卡下方左置展开双列按钮，右置竖排三 Tab -->
                        <view v-if="isSplitDetailLayout && !isProfileSearchActive" class="profile-left-lower">
                            <view class="profile-left-menu-slot">
                                <Sidebar ref="guideInline"
                                    inline
                                    :isVisible="isInlineMenuExpanded"
                                    :userInfo="userInfo"
                                    :isDarkTheme="isDarkTheme"
                                    @close="isInlineMenuExpanded = false"
                                    @avatar-error="onAvatarError"
                                    @logout-confirm="showLogoutConfirm"
                                    @toggle-theme="toggleTheme"
                                />
                            </view>
                            <view class="tab-navigation tab-navigation--vertical">
                                <view :class="'tab-item tab-item--vertical ' + (currentTab === 'posts' ? 'active' : '')" data-tab="posts" @tap="switchTab">
                                    <image class="tab-icon tab-icon--writing" src="/static/images/writing.png" mode="aspectFit" alt="帖子" title="帖子"></image>
                                </view>
                                <view :class="'tab-item tab-item--vertical ' + (currentTab === 'portfolio' ? 'active' : '')" data-tab="portfolio" @tap="switchTab">
                                    <image class="tab-icon" src="/static/images/newicons/library.png" mode="aspectFit" alt="作品集" title="作品集"></image>
                                </view>
                                <view :class="'tab-item tab-item--vertical ' + (currentTab === 'favorites' ? 'active' : '')" data-tab="favorites" @tap="switchTab">
                                    <image class="tab-icon" src="/static/images/newicons/collection.png" mode="aspectFit" alt="收藏" title="收藏"></image>
                                </view>
                                <view class="profile-tab-indicator profile-tab-indicator--vertical" :style="profileVerticalTabIndicatorStyle"></view>
                            </view>
                        </view>
                    </view>

                    <view v-if="profileHeaderBackground && !isProfileSearchActive" class="profile-body-shell-cap"></view>
                    <view
                        class="profile-body-shell"
                        :class="{ 'profile-body-shell--header-background': profileHeaderBackground, 'profile-body-shell--search': isProfileSearchActive }"
                    >
                    <view v-if="isProfileSearchActive" class="profile-search-results">
                        <view v-if="profileSearchKeyword.trim() && profileSearchResults.length" class="profile-search-result-list">
                            <view v-for="item in profileSearchResults" :key="item.key" class="profile-search-result" @tap="openProfileSearchResult(item)">
                                <text class="profile-search-result-type">{{ item.type }}</text>
                                <text class="profile-search-result-title">{{ item.title }}</text>
                                <text v-if="item.excerpt" class="profile-search-result-excerpt">{{ item.excerpt }}</text>
                            </view>
                        </view>
                        <view v-else-if="profileSearchKeyword.trim()" class="profile-search-empty">当前已加载的笔记和收藏中没有找到相关内容</view>
                    </view>
                    <template v-else>
                    <!-- Tab Navigation（窄屏竖排时保留在内容区顶部） -->
                    <view v-if="!isSplitDetailLayout" class="tab-navigation">
                        <view :class="'tab-item ' + (currentTab === 'posts' ? 'active' : '')" data-tab="posts" @tap="switchTab">
                            <image class="tab-icon tab-icon--writing" src="/static/images/writing.png" mode="aspectFit" alt="帖子" title="帖子"></image>
                        </view>
                        <view :class="'tab-item ' + (currentTab === 'portfolio' ? 'active' : '')" data-tab="portfolio" @tap="switchTab">
                            <image class="tab-icon" src="/static/images/newicons/library.png" mode="aspectFit" alt="作品集" title="作品集"></image>
                        </view>
                        <view :class="'tab-item ' + (currentTab === 'favorites' ? 'active' : '')" data-tab="favorites" @tap="switchTab">
                            <image class="tab-icon" src="/static/images/newicons/collection.png" mode="aspectFit" alt="收藏" title="收藏"></image>
                        </view>
                        <view class="profile-tab-indicator" :style="profileTabIndicatorStyle"></view>
                    </view>

                    <!-- My Posts Section -->
                    <view class="my-posts-section" v-if="currentTab === 'posts'">
                        <block v-if="myPosts.length > 0">
                            <PostItem
                                v-for="(item, index) in myPosts"
                                :key="item._id"
                                :item="item"
                                :index="index"
                                :swiper-height="swiperHeights[index]"
                                :show-menu="true"
                                :show-poem-author="false"
                                :expanded="isPostExpanded(item)"
                                :show-expand-toggle="true"
                                time-label="发布于"
                                time-field="formattedCreateTime"
                                @show-action-menu="handlePostActionMenu"
                                @toggle-expand="handleTogglePostExpand(item)"
                                @avatar-error="onAvatarError"
                                @avatar-load="onAvatarLoad"
                                @navigate-to-user="handleNavigateToUser"
                                @preview-image="handlePreviewImage"
                                @image-error="onImageError"
                                @image-load="onImageLoad"
                                @tag-click="handleTagClick"
                            />
                            <!-- 加载更多提示 -->
                            <view class="loading-footer">
                                <block v-if="isLoading">
                                    <text>加载中…</text>
                                </block>
                                <block v-else-if="!hasMore && myPosts.length > 0">
                                    <text>--- 我是有底线的 ---</text>
                                </block>
                            </view>
                            <view class="profile-bottom-spacer"></view>
                        </block>
                        <view v-else class="empty-tip">
                            <text>{{ isLoading || isAtomicRefreshing ? '加载中…' : postsLoadError ? '加载失败，请下拉重试' : '你还没有发布过帖子哦～' }}</text>
                        </view>
                    </view>

                    <!-- Favorites Section -->
                    <view class="favorites-section" v-if="currentTab === 'favorites'">
                        <block v-if="visibleFavoriteList.length > 0">
                            <PostItem
                                v-for="(item, index) in visibleFavoriteList"
                                :key="item.favoriteId || item._id"
                                :item="item"
                                :index="index"
                                :swiper-height="swiperHeights[index]"
                                :show-menu="true"
                                :show-poem-author="true"
                                time-label="收藏于"
                                time-field="formattedFavoriteTime"
                                @show-action-menu="handleFavoriteActionMenu"
                                @avatar-error="onAvatarError"
                                @avatar-load="onAvatarLoad"
                                @navigate-to-user="handleNavigateToUser"
                                @preview-image="handlePreviewImage"
                                @image-error="onImageError"
                                @image-load="onImageLoad"
                                @tag-click="handleTagClick"
                            />
                            <!-- 加载更多提示 -->
                            <view class="loading-footer">
                                <block v-if="!favoriteHasMore && visibleFavoriteList.length > 0">
                                    <text>--- 我是有底线的 ---</text>
                                </block>
                            </view>
                            <view class="profile-bottom-spacer"></view>
                        </block>
                        <view v-else class="empty-tip">
                            <text>你还没有收藏过内容哦～</text>
                        </view>
                    </view>

                    <!-- Portfolio Section -->
                    <view class="portfolio-section" v-if="currentTab === 'portfolio'">
                        <!-- 作品集书籍组件 -->
                        <PortfolioBook
                            :portfolio-list="portfolioList"
                            :is-loading="portfolioLoading"
                            @navigate-to-portfolio="navigateToPortfolio"
                            @open-portfolio="openPortfolio"
                        />

                        <!-- 时间轴视图组件 -->
                        <TimelineView
                            :timeline-posts="timelinePosts"
                            :timeline-groups="timelineGroups"
                            :collapsed-months="collapsedMonths"
                            :is-loading="timelineLoading"
                            :has-error="timelineError"
                            :show-export-button="true"
                            export-button-text="导出卡片"
                            @update:collapsed-months="updateCollapsedMonths"
                            @navigate-to-post="navigateToPostDetail"
                            @retry="loadTimelineData"
                            @export="onTimelineExport"
                        />
                    </view>
                    </template>
                    </view>
                </view>
            </view>
        </view>
        <!-- 这是一个<view class="container"> 添加的结束标签 -->

        <!-- 与底部导航同级，窄屏下以抽屉展示；宽屏分栏已由左卡下方内联面板取代 -->
        <Sidebar ref="guideMenu"
            v-if="!isSplitDetailLayout || isProfileSearchActive"
            :isVisible="isSidebarOpen"
            :userInfo="userInfo"
            :isDarkTheme="isDarkTheme"
            @close="isSidebarOpen = false"
            @avatar-error="onAvatarError"
            @logout-confirm="showLogoutConfirm"
            @toggle-theme="toggleTheme"
        />

        <AppActionSheet :visible="backgroundActionSheet.visible" title="背景设置"
            :items="backgroundActionSheet.items" @cancel="handleBackgroundActionSheetCancel"
            @select="handleBackgroundActionSheetSelect" />

        <AppActionSheet :visible="isLogoutConfirmVisible" title="退出登录" variant="plain"
            :items="[{ text: '退出登录', description: '确定要退出登录吗？', danger: true }]"
            @cancel="isLogoutConfirmVisible = false" @select="confirmLogout" />

        <FavoriteActionMenu :target="favoriteActionTarget" @close="favoriteActionTarget = null"
            @removed="handleFavoriteRemoved" />

        <!-- #ifndef MP-WEIXIN -->
        <app-tab-bar v-if="!isProfileSearchActive" ref="customTabBar" :style="tabBarStyle" />
        <!-- #endif -->

        <!-- 底部操作菜单 -->
        <ActionMenu
            :visible="isActionMenuVisible"
            :is-hidden="actionMenuData.isHidden"
            @close="hideActionMenu"
            @edit="handleEditPost"
            @toggle-visibility="handleToggleVisibility"
            @delete="handleDeleteFromMenu"
            @compose-series="handleComposeSeries"
        />

        <!-- 删除帖子弹窗 -->
        <DeleteModal
            :visible="showDeleteModal"
            :is-hidden="deletePostIsHidden"
            title="删除帖子"
            @close="hideDeleteModal"
            @save-draft="saveToDraft"
            @hide="hidePostFromDelete"
            @confirm="confirmDelete"
        />

        <share-modal
            :show="showTimelineShareModal"
            :image-urls="timelineShareImageUrls"
            :longpress-menu-enabled="timelineShareLongpressMenuEnabled"
            :share-config="timelineShareConfig"
            :preview-text="timelineSharePreviewText"
            :color-palettes="colorPalettes"
            :poem-lines="poemLines"
            @hide="hideTimelineShareModal"
            @save="saveTimelineShareImages"
            @longpress="saveTimelineShareImages"
            @font-size-preview="onTimelineFontSizePreview"
            @font-family-preview="onTimelineFontFamilyPreview"
            @font-settings-change="onTimelineFontSettingsChange"
            @color-change="onTimelineColorChange"
            @force-regenerate="forceRegenerateTimelineCanvas"
        />

        <!-- #ifdef APP-PLUS || APP-HARMONY -->
        <view
            v-if="showTimelineShareModal && (timelineShareConfig.fontFamily || '汇文明朝') === '汇文明朝'"
            style="position: fixed; top: -9999px; left: -9999px; opacity: 0; pointer-events: none;"
        >
            <text>汇文明朝Aa</text>
        </view>
        <!-- #endif -->

        <!-- #ifdef MP-WEIXIN -->
        <canvas
            id="timelineShareCanvas"
            type="2d"
            style="position: fixed; top: -9999px; left: -9999px; width: 750px; overflow: hidden;"
            :style="{ height: timelineShareCanvasHeight + 'px' }"
        ></canvas>
        <!-- #endif -->
        <!-- #ifndef MP-WEIXIN -->
        <canvas
            id="timelineShareCanvas"
            canvas-id="timelineShareCanvas"
            style="position: fixed; top: -9999px; left: -9999px; width: 750px; overflow: hidden;"
            :style="{ height: timelineShareCanvasHeight + 'px' }"
        ></canvas>
        <!-- #endif -->
    </view>

    <GuideSpot v-if="communityStep" :step="communityStep" @next="advanceCommunity" @skip="dismissCommunity()" />
    <app-overlay-host />
</template>

<script>
import GuideSpot from '@/components/GuideSpot.vue';
import communityGuide from '@/mixins/communityGuide.js';
// #ifndef MP-WEIXIN
import AppTabBar from '@/custom-tab-bar/index.vue';
// #endif
import Sidebar from './Sidebar.vue';
import TimelineView from '@/components/TimelineView.vue';
import PortfolioBook from '@/components/PortfolioBook.vue';
import PostItem from '@/components/PostItem.vue';
import ProfileCard from '@/components/ProfileCard.vue';
import ActionMenu from '@/components/ActionMenu.vue';
import FavoriteActionMenu from '@/components/FavoriteActionMenu.vue';
import { visibleFavoriteRows } from '@/utils/favoriteInteraction.js';
import AppActionSheet from '@/components/overlay/AppActionSheet.vue';
import DeleteModal from '@/components/DeleteModal.vue';
import ShareModal from '@/components/ShareModal.vue';
import { captureFavoriteRead } from '@/cache/favorites.js';
import { getMyPosts, getMyFavorites, invalidateMyFavorites, invalidateMyPosts, invalidateMyInfo, getMyInfo, getCachedMyProfile, getMyFollowerCount } from '@/api-cache/my.js';
import { togglePostVisibility, deletePost as deletePostApi, saveDraft, getPostDetail, updateUserInfo, logout } from '@/api-cache/profile-actions.js';
import { getPortfolioFolders, notifyPortfolioUpdated, invalidatePortfolioCache, portfolioChangesPending } from '@/api-cache/portfolio.js';
import { resetAllCachesOnAccountChange } from '@/utils/accountCacheReset.js';
import { clearCachedAdminFlag } from '@/utils/admin.js';
import { navigateToUserProfile } from '@/utils/navigation.js';
import { calculateAge } from '@/utils/ageCalculator.js';
import { fetchTimelineData } from '@/utils/profileTimeline.js';
import { checkLoginOrPrompt } from '@/utils/authHelper.js';
import {
  groupPostsByMonth as groupPostsByMonthUtil,
  processPostsForTimeline as processPostsForTimelineUtil,
  formatDateLabel as formatDateLabelUtil,
  formatMonthLabel as formatMonthLabelUtil,
  toggleMonthCollapse as toggleMonthCollapseUtil
} from '@/utils/timeline.js';
import { calcBookHeight as calcBookHeightUtil } from '@/utils/bookLayout.js';
import { extractGrowthStats } from '@/utils/growthStats.js';
import { formatRelativeTime } from '@/utils/time.js';
import { previewImage, saveImageUrlToAlbum } from '@/utils/imagePreview.js';
import postGalleryMixin from '@/mixins/postGallery.js';
import appBackgroundPageMixin from '@/mixins/appBackgroundPage.js';
import { updateTabBarStatus } from '@/utils/tabBarCompatibility.js';
import { invalidateMyProfile } from '@/api-cache/profile.js';
import { emitPostVisibilityChanged } from '@/utils/events.js';
import { getShareAppMessageConfig, getShareTimelineConfig } from '@/utils/shareHelper.js';
import { applyUserInfoWithAppBackground, normalizeAppBackgroundMode, updateCurrentUserAppBackground, getCachedAppBackgroundUrl } from '@/utils/appBackground.js';
import { clearUserSession, getAppState, getOpenid, patchAppState } from '@/utils/app-state.js';
import { getUserAvatarSeed, resolveUserAvatar } from '@/utils/defaultAvatar.js';
import { colorPalettes } from '@/utils/colorPalettes.js';
import { poemLines } from '@/utils/poemLines.js';
import fontManager from '@/utils/fontManager.js';
import { getWindowInfoCompat } from '@/utils/system-info.js';
import { uploadFile } from '../../utils/uploader.js';
import { cloudCall } from '../../utils/cloudCall.js';
import { getCurrentPlatform } from '../../utils/platformDetector.js';
import { saveImagesToAlbum } from '../../utils/shareImage.js';
import { generateTimelineShareImages } from '../../utils/timelineShareCanvas.js';
import { applyThemeMode, getThemeMode, toggleThemeMode } from '@/utils/theme.js';
import { resolveGrowthStatsVisibility } from '@/utils/profileGrowthStatsVisibility.js';

const PAGE_SIZE = 5;
const PROFILE_BACKGROUND_THEME_VARS = Object.freeze({
    '--app-post-wrapper-bg': 'linear-gradient(90deg, rgba(235, 200, 141, 0.05) 0%, rgba(255, 255, 255, 0) 100%)',
    '--app-post-wrapper-shadow': '0 8rpx 24rpx rgba(0, 0, 0, 0.10)',
    '--app-post-wrapper-radius': '20rpx',
    '--app-post-section-bg': 'transparent',
    '--app-subtle-surface-bg': 'rgba(255, 255, 255, 0.58)',
    '--app-surface-bg': 'transparent',
    '--app-surface-divider': 'rgba(17, 17, 17, 0.18)',
    '--app-surface-shadow': '0 8rpx 24rpx rgba(0, 0, 0, 0.08)',
    '--app-surface-border-line': '1rpx solid rgba(255, 255, 255, 0.30)',
    '--app-surface-title-color': 'rgba(17, 17, 17, 0.96)',
    '--app-surface-text-color': 'rgba(17, 17, 17, 0.84)',
    '--app-surface-meta-color': 'rgba(17, 17, 17, 0.70)',
    '--app-surface-accent-color': '#6f8065',
    '--app-post-discussion-quote-bg': 'transparent',
    '--app-post-author-color': 'rgba(17, 17, 17, 0.92)',
    '--app-post-title-color': 'rgba(17, 17, 17, 0.98)',
    '--app-post-content-color': 'rgba(17, 17, 17, 0.86)',
    '--app-post-time-color': 'rgba(17, 17, 17, 0.70)',
    '--app-post-discussion-color': 'rgba(17, 17, 17, 0.80)',
    '--app-post-meta-color': 'rgba(17, 17, 17, 0.70)',
    '--app-post-poem-author-color': 'rgba(17, 17, 17, 0.92)',
    '--app-post-menu-dot-color': 'rgba(17, 17, 17, 0.50)',
    '--app-post-original-accent-color': 'rgba(17, 17, 17, 0.90)',
    '--profile-poemid-color': 'rgba(17, 17, 17, 0.70)',
    '--profile-meta-color': 'rgba(17, 17, 17, 0.74)',
    '--profile-name-color': 'rgba(17, 17, 17, 0.98)',
    '--profile-bio-color': 'rgba(17, 17, 17, 0.92)',
    '--app-fixed-bar-bg': 'rgba(255, 255, 255, 0.78)',
    '--app-fixed-bar-shadow': '0 -6rpx 20rpx rgba(0, 0, 0, 0.08)',
    '--app-tab-icon-wrap-bg': 'rgba(255, 255, 255, 0.66)',
    '--app-tab-icon-inner-bg': 'rgba(255, 255, 255, 0.88)',
    '--app-tab-icon-border-color': 'transparent',
    '--app-tab-icon-active-border-color': 'transparent',
    '--app-tab-icon-wrap-shadow': '0 9px 17px rgba(0, 0, 0, 0.16), 0 2px 5px rgba(0, 0, 0, 0.08)',
    '--app-tab-icon-active-shadow': '0 6px 13px rgba(0, 0, 0, 0.14), 0 2px 4px rgba(0, 0, 0, 0.08)',
    '--profile-button-bg': 'transparent',
    '--profile-button-active-bg': 'rgba(255, 255, 255, 0.90)',
    '--profile-button-border': '1.5rpx solid rgba(17, 17, 17, 0.35)',
    '--profile-button-shadow': '0 6rpx 18rpx rgba(0, 0, 0, 0.08)',
    '--profile-button-text-color': '#111111',
    '--profile-icon-button-bg': 'transparent',
    '--profile-icon-button-active-bg': 'transparent',
    '--profile-icon-button-border': 'none',
    '--profile-icon-button-shadow': 'none',
    '--profile-upload-icon-opacity': '1',
    '--profile-upload-icon-filter': 'grayscale(1) brightness(0.12)',
    '--profile-menu-icon-opacity': '1',
    '--profile-menu-icon-color': '#202020',
    '--profile-menu-icon-active-color': '#000000',
    '--profile-tab-nav-bg': 'transparent',
    '--profile-tab-nav-border': 'transparent',
    '--profile-tab-nav-shadow': 'none',
    '--profile-tab-item-bg': 'transparent',
    '--profile-tab-item-active-bg': 'transparent',
    '--profile-tab-indicator-color': 'rgba(17, 17, 17, 0.88)',
    '--profile-tab-icon-filter': 'grayscale(0.35) brightness(0.60)',
    '--profile-tab-icon-opacity': '0.96',
    '--profile-tab-icon-active-filter': 'grayscale(0) brightness(0.98) contrast(1.02)',
    '--profile-tab-icon-active-opacity': '1',
    '--profile-empty-surface-bg': 'rgba(255, 255, 255, 0.72)',
    '--profile-empty-surface-border': '1rpx solid rgba(255, 255, 255, 0.30)',
    '--profile-empty-surface-shadow': '0 8rpx 24rpx rgba(0, 0, 0, 0.08)',
    '--profile-empty-text-color': 'rgba(17, 17, 17, 0.70)',
    '--profile-loading-footer-color': 'rgba(17, 17, 17, 0.70)'
});
const PROFILE_BACKGROUND_DARK_THEME_VARS = Object.freeze({
    '--app-post-wrapper-bg': 'rgba(15, 17, 21, 0.68)',
    '--app-post-wrapper-shadow': '0 10rpx 30rpx rgba(0, 0, 0, 0.34)',
    '--app-post-wrapper-radius': '20rpx',
    '--app-post-section-bg': 'transparent',
    '--app-subtle-surface-bg': 'rgba(255, 255, 255, 0.08)',
    '--app-surface-bg': 'rgba(15, 17, 21, 0.72)',
    '--app-surface-divider': 'rgba(255, 255, 255, 0.14)',
    '--app-surface-shadow': '0 10rpx 30rpx rgba(0, 0, 0, 0.30)',
    '--app-surface-border-line': '1rpx solid rgba(255, 255, 255, 0.14)',
    '--app-surface-title-color': '#f4f1ea',
    '--app-surface-text-color': '#d9dde6',
    '--app-surface-meta-color': '#9ea6b2',
    '--app-surface-accent-color': '#c9ad73',
    '--app-post-discussion-quote-bg': 'rgba(255, 255, 255, 0.08)',
    '--app-post-author-color': '#f4f1ea',
    '--app-post-title-color': '#f4f1ea',
    '--app-post-content-color': '#d9dde6',
    '--app-post-time-color': '#9ea6b2',
    '--app-post-discussion-color': '#e6d6ad',
    '--app-post-meta-color': '#9ea6b2',
    '--app-post-poem-author-color': '#f4f1ea',
    '--app-post-menu-dot-color': '#c9ced8',
    '--app-post-original-accent-color': '#c9ad73',
    '--profile-poemid-color': '#c9ced8',
    '--profile-meta-color': '#d9dde6',
    '--profile-name-color': '#ffffff',
    '--profile-bio-color': '#f4f1ea',
    '--app-fixed-bar-bg': 'rgba(15, 17, 21, 0.92)',
    '--app-fixed-bar-shadow': '0 -6rpx 20rpx rgba(0, 0, 0, 0.24)',
    '--app-tab-text-color': '#9ea6b2',
    '--app-tab-active-text-color': '#f4f1ea',
    '--app-tab-icon-wrap-bg': 'rgba(255, 255, 255, 0.07)',
    '--app-tab-icon-inner-bg': 'rgba(255, 255, 255, 0.06)',
    '--app-tab-icon-border-color': 'rgba(255, 255, 255, 0.10)',
    '--app-tab-icon-active-border-color': 'rgba(255, 255, 255, 0.34)',
    '--app-tab-icon-wrap-shadow': '0 7px 16px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(255, 255, 255, 0.06)',
    '--app-tab-icon-active-shadow': '0 6px 14px rgba(0, 0, 0, 0.40), 0 1px 4px rgba(255, 255, 255, 0.05)',
    '--profile-button-bg': 'rgba(255, 255, 255, 0.10)',
    '--profile-button-active-bg': 'rgba(255, 255, 255, 0.16)',
    '--profile-button-border': '1.5rpx solid rgba(255, 255, 255, 0.26)',
    '--profile-button-shadow': '0 8rpx 22rpx rgba(0, 0, 0, 0.26)',
    '--profile-button-text-color': '#ffffff',
    '--profile-icon-button-bg': 'rgba(255, 255, 255, 0.10)',
    '--profile-icon-button-active-bg': 'rgba(255, 255, 255, 0.16)',
    '--profile-icon-button-border': '1.5rpx solid rgba(255, 255, 255, 0.20)',
    '--profile-icon-button-shadow': '0 8rpx 22rpx rgba(0, 0, 0, 0.24)',
    '--profile-upload-icon-opacity': '1',
    '--profile-upload-icon-filter': 'brightness(0) invert(1)',
    '--profile-menu-icon-opacity': '0.94',
    '--profile-menu-icon-color': '#ffffff',
    '--profile-menu-icon-active-color': '#ffffff',
    '--profile-tab-nav-bg': '#0f1115',
    '--profile-tab-nav-border': 'transparent',
    '--profile-tab-nav-shadow': 'none',
    '--profile-tab-item-bg': 'transparent',
    '--profile-tab-item-active-bg': 'rgba(255, 255, 255, 0.08)',
    '--profile-tab-indicator-color': '#ffffff',
    '--profile-tab-icon-filter': 'grayscale(1) invert(1) brightness(0.82) contrast(1.12)',
    '--profile-tab-icon-opacity': '0.92',
    '--profile-tab-icon-active-filter': 'grayscale(1) invert(1) brightness(1.02) contrast(1.16)',
    '--profile-tab-icon-active-opacity': '1',
    '--profile-empty-surface-bg': 'rgba(15, 17, 21, 0.72)',
    '--profile-empty-surface-border': '1rpx solid rgba(255, 255, 255, 0.12)',
    '--profile-empty-surface-shadow': '0 8rpx 24rpx rgba(0, 0, 0, 0.28)',
    '--profile-empty-text-color': '#c9ced8',
    '--profile-loading-footer-color': '#c9ced8'
});
const PROFILE_HEADER_THEME_VARS = Object.freeze({
    '--profile-poemid-color': 'rgba(255, 255, 255, 0.76)',
    '--profile-meta-color': 'rgba(255, 255, 255, 0.82)',
    '--profile-name-color': '#ffffff',
    '--profile-bio-color': 'rgba(255, 255, 255, 0.92)',
    '--profile-button-bg': 'rgba(255, 255, 255, 0.16)',
    '--profile-button-active-bg': 'rgba(255, 255, 255, 0.24)',
    '--profile-button-border': '1.5rpx solid rgba(255, 255, 255, 0.34)',
    '--profile-button-shadow': '0 10rpx 24rpx rgba(0, 0, 0, 0.18)',
    '--profile-button-text-color': '#ffffff',
    '--profile-icon-button-bg': 'rgba(255, 255, 255, 0.12)',
    '--profile-icon-button-active-bg': 'rgba(255, 255, 255, 0.20)',
    '--profile-icon-button-border': '1.5rpx solid rgba(255, 255, 255, 0.28)',
    '--profile-icon-button-shadow': '0 10rpx 24rpx rgba(0, 0, 0, 0.12)',
    '--profile-upload-icon-opacity': '1',
    '--profile-upload-icon-filter': 'brightness(0) invert(1)',
    '--profile-menu-icon-opacity': '0.94',
    '--profile-menu-icon-color': '#ffffff',
    '--profile-menu-icon-active-color': '#ffffff'
});

const TIMELINE_SHARE_FONT_SCALE_MAP = Object.freeze({
    '汇文明朝': 1.0,
    '文艺体': 1.0,
    '龙藏体': 1.0,
    '小小的楷体': 1.0,
    '南西雅致黑': 1.0,
    '字体圈欣意吉祥宋': 1.0,
    system: 1.0
});

function updateCanvas2DFontSize(ctx, fontSize) {
    if (!ctx || !fontSize) return;

    const currentFont = String(ctx.font || '').trim();
    const familyMatch = currentFont.match(/\d+(?:\.\d+)?px\s+(.+)$/);
    const family = familyMatch && familyMatch[1] ? familyMatch[1] : 'sans-serif';
    ctx.font = `${fontSize}px ${family}`;
}

function createCanvas2DCompatContext(nativeCtx) {
    if (!nativeCtx) return null;

    return {
        get font() {
            return nativeCtx.font;
        },
        set font(value) {
            nativeCtx.font = value;
        },
        clearRect(...args) {
            return nativeCtx.clearRect(...args);
        },
        drawImage(...args) {
            return nativeCtx.drawImage(...args);
        },
        measureText(...args) {
            return nativeCtx.measureText(...args);
        },
        fillText(...args) {
            return nativeCtx.fillText(...args);
        },
        beginPath(...args) {
            return nativeCtx.beginPath(...args);
        },
        moveTo(...args) {
            return nativeCtx.moveTo(...args);
        },
        lineTo(...args) {
            return nativeCtx.lineTo(...args);
        },
        arcTo(...args) {
            return nativeCtx.arcTo(...args);
        },
        quadraticCurveTo(...args) {
            return nativeCtx.quadraticCurveTo(...args);
        },
        closePath(...args) {
            return nativeCtx.closePath(...args);
        },
        fill(...args) {
            return nativeCtx.fill(...args);
        },
        stroke(...args) {
            return nativeCtx.stroke(...args);
        },
        save(...args) {
            return nativeCtx.save(...args);
        },
        restore(...args) {
            return nativeCtx.restore(...args);
        },
        clip(...args) {
            return nativeCtx.clip(...args);
        },
        setFillStyle(value) {
            nativeCtx.fillStyle = value;
        },
        setStrokeStyle(value) {
            nativeCtx.strokeStyle = value;
        },
        setLineWidth(value) {
            nativeCtx.lineWidth = value;
        },
        setTextAlign(value) {
            nativeCtx.textAlign = value;
        },
        setFontSize(value) {
            updateCanvas2DFontSize(nativeCtx, value);
        },
        draw(reserve, callback) { // eslint-disable-line no-unused-vars
            if (typeof callback === 'function') {
                callback();
            }
        }
    };
}

export default {
    components: {
        GuideSpot,
        AppActionSheet,
        Sidebar,
        TimelineView,
        PortfolioBook,
        PostItem,
        ProfileCard,
        ActionMenu,
        FavoriteActionMenu,
        DeleteModal,
        ShareModal,
        // #ifndef MP-WEIXIN
        AppTabBar
        // #endif
    },
    mixins: [postGalleryMixin, appBackgroundPageMixin, communityGuide],
    data() {
        return {
            isLoading: true,
            hasInitialSnapshot: false,
            isAtomicRefreshing: false,
            pendingRefreshToken: 0,
            themeMode: getThemeMode(),

            // 默认显示骨架屏
            userInfo: {
                avatarUrl: '',
                nickName: '',
                bio: '',
                birthday: false,
                age: false
            },

            isSidebarOpen: false,
            isInlineMenuExpanded: true,
            isProfileSearchActive: false,
            profileSearchFocused: false,
            profileSearchKeyword: '',
            myPosts: [],
            postsRequestToken: 0,
            postsLoadError: false,
            page: 0,
            hasMore: true,
            PAGE_SIZE: PAGE_SIZE,
            swiperHeights: {},

            // 多图swiper高度
            imageClampHeights: {},

            // 单图限制高度
            hasFirstShow_var: false,

            currentTab: 'posts',
            expandedPosts: {},
            timelinePosts: [],
            timelineGroups: {},
            timelineLoading: false,
            timelineError: false,
            collapsedMonths: {},
            showTimelineShareModal: false,
            timelineShareGenerating: false,
            timelineShareCanvasHeight: 1200,
            timelineShareImagePages: [],
            timelineShareRenderToken: 0,
            timelineShareRenderFontFamily: '汇文明朝',
            timelineShareRenderFontScale: 1.0,
            timelineShareConfig: {
                fontSize: 38,
                titleFontSize: 46,
                fontFamily: '汇文明朝',
                backgroundColor: '#FFFFFF',
                textColor: '#000000',
                fontScale: 1.0
            },
            timelineShareRegenerateTimeout: null,
            timelineShareLongpressMenuEnabled: false,
            colorPalettes,
            poemLines,
            timelineFontManager: fontManager,

            // 'posts' | 'favorites'
            favoriteList: [],
            favoriteActionTarget: null,
            favoritePage: 0,
            favoriteHasMore: true,
            favoriteLoading: false,

            currentUserOpenid: '',

            swiperFixedHeight: '',
            selected: 0,
            isLoadingMore: false,
            isViewingSelf: false,
            imgindex: 0,
            img: '',

            followerCount: 0,
            portfolioList: [],
            portfolioLoading: false,  // 作品集加载状态
            img: '',
            // 关注统计
            followerCount: 0,
            // 作品集数据
            portfolioList: [],

            // 退出登录确认面板
            isLogoutConfirmVisible: false,
            // 删除弹窗相关状态
            showDeleteModal: false,
            deletePostId: '',
            deletePostIndex: -1,
            // 底部操作菜单相关状态
            isActionMenuVisible: false,
            actionMenuData: {
                postId: '',
                index: -1,
                isHidden: false
            },
            // 花草成长统计
            backgroundPreview: null,
            backgroundActionSheet: {
                visible: false,
                items: []
            },
            growthStats: {
                seed: 0,
                leaf: 0,
                flower: 0,
                peach: 0
            },

            // 时间轴相关数据
        };
    },
    computed: {
        visibleFavoriteList() {
            return visibleFavoriteRows(this.favoriteList);
        },
        profileSearchResults() {
            const keyword = this.profileSearchKeyword.trim().toLocaleLowerCase();
            if (!keyword) return [];
            const results = [];
            const seen = new Set();
            const add = (post, type) => {
                if (!post) return;
                const id = post.postId || post._id;
                const title = String(post.title || post.poemTitle || '无标题');
                const excerpt = String(post.content || post.text || '').replace(/\s+/g, ' ').slice(0, 100);
                const tags = Array.isArray(post.tags) ? post.tags.join(' ') : String(post.tags || '');
                if (!`${title} ${excerpt} ${tags}`.toLocaleLowerCase().includes(keyword)) return;
                const key = `${type}-${id || results.length}`;
                if (seen.has(key)) return;
                seen.add(key);
                results.push({ key, id, type, title, excerpt });
            };
            (this.myPosts || []).forEach(post => add(post, '笔记'));
            (this.visibleFavoriteList || []).forEach(post => add(post, '收藏'));
            return results;
        },
        profileTabIndicatorStyle() {
            const index = this.currentTab === 'portfolio' ? 1 : (this.currentTab === 'favorites' ? 2 : 0);
            return { left: `${(index + 0.5) * 100 / 3}%` };
        },
        profileVerticalTabIndicatorStyle() {
            const index = this.currentTab === 'portfolio' ? 1 : (this.currentTab === 'favorites' ? 2 : 0);
            return { top: `${(index + 0.5) * 100 / 3}%` };
        },
        deletePostIsHidden() {
            const post = this.myPosts.find(item => item._id === this.deletePostId);
            return !!(post && post.isHidden);
        },
        isDarkTheme() {
            return this.themeMode === 'dark' || this.appThemeMode === 'dark';
        },
        profilePageStyle() {
            return {
                ...this.appThemeVars,
                ...this.profileForegroundStyle,
                ...this.readFontVars
            };
        },
        profileFullBackground() {
            return !this.backgroundPreview && this.isFullBackground;
        },
        profileHeaderBackground() {
            return this.backgroundPreview ? !!this.backgroundPreview.url : this.isHeaderBackground;
        },
        profileForegroundStyle() {
            if (!this.profileFullBackground) {
                return {};
            }
            return this.isDarkTheme ? PROFILE_BACKGROUND_DARK_THEME_VARS : PROFILE_BACKGROUND_THEME_VARS;
        },
        profileHeroStyle() {
            return this.profileHeaderBackground ? PROFILE_HEADER_THEME_VARS : {};
        },
        timelineShareImageUrls() {
            return (this.timelineShareImagePages || [])
                .map((item) => item && item.imageUrl)
                .filter(Boolean);
        },
        timelineSharePreviewText() {
            const firstPost = (this.timelinePosts || [])[0] || {};
            const firstSeriesBlock = Array.isArray(firstPost.seriesBlocks) ? firstPost.seriesBlocks[0] : null;
            const excerpt = (firstPost.content || (firstSeriesBlock && firstSeriesBlock.content) || firstPost.title || '').trim();
            return excerpt || '我的创作时间轴';
        },
        shouldShowGrowthStats() {
            return resolveGrowthStatsVisibility(this.userInfo, this.getCurrentProfileOpenid(), {
                allowLocalFallback: true
            });
        },
        tabBarStyle() {
            if (this.isDarkTheme) {
                return {
                    '--app-fixed-bar-bg': 'rgba(15, 17, 21, 0.96)',
                    '--app-page-bg': '#0f1115',
                    '--app-fixed-bar-shadow': '0 -6rpx 20rpx rgba(0, 0, 0, 0.24)',
                    '--app-tab-icon-wrap-bg': 'rgba(255, 255, 255, 0.07)',
                    '--app-tab-icon-inner-bg': 'rgba(255, 255, 255, 0.06)',
                    '--app-tab-icon-border-color': 'rgba(255, 255, 255, 0.10)',
                    '--app-tab-icon-active-border-color': 'rgba(255, 255, 255, 0.34)',
                    '--app-tab-icon-wrap-shadow': '0 7px 16px rgba(0, 0, 0, 0.45), 0 1px 4px rgba(255, 255, 255, 0.06)',
                    '--app-tab-icon-active-shadow': '0 6px 14px rgba(0, 0, 0, 0.40), 0 1px 4px rgba(255, 255, 255, 0.05)',
                    '--app-tab-text-color': '#9ea6b2',
                    '--app-tab-active-text-color': '#f4f1ea'
                };
            }
            if (!this.profileFullBackground) {
                return {};
            }
            return {
                '--app-fixed-bar-bg': '#ffffff',
                '--app-page-bg': '#ffffff',
                '--app-fixed-bar-shadow': 'none',
                '--app-tab-icon-wrap-bg': '#f8f8f8',
                '--app-tab-icon-inner-bg': '#ffffff',
                '--app-tab-icon-border-color': 'transparent',
                '--app-tab-icon-active-border-color': 'transparent',
                '--app-tab-icon-wrap-shadow': '0 9px 17px rgba(0, 0, 0, 0.16), 0 2px 5px rgba(0, 0, 0, 0.08)',
                '--app-tab-icon-active-shadow': '0 6px 13px rgba(0, 0, 0, 0.14), 0 2px 4px rgba(0, 0, 0, 0.08)',
                '--app-tab-text-color': 'rgba(17, 17, 17, 0.65)'
            };
        }
    },
    async onLoad(options) {
        this._profileUnloaded = false;
        // 使用新的登录检查工具
        const isLoggedIn = await checkLoginOrPrompt({
            content: '查看个人主页需要登录，请先登录',
            onCancel: () => {
                // 返回到首页
                uni.switchTab({
                    url: '/pages/index/index'
                });
            }
        });

        if (!isLoggedIn || this._profileUnloaded) {
            return;
        }

        // 计算3:4比例高度（宽屏下按卡片阅读宽度收敛，避免横屏撑爆轮播高度）
        const windowWidth = (this.appLayout && this.appLayout.windowWidth) || getWindowInfoCompat().windowWidth || 375;
        const effectiveCardWidth = Math.min(windowWidth, 420);
        const fixedHeight = Math.round((effectiveCardWidth * 4) / 3);
        this.setData({
            swiperFixedHeight: fixedHeight
        });
        try {
            // #ifdef MP-WEIXIN
            this.timelineShareLongpressMenuEnabled = true;
            // #endif
        } catch (_) {}

        this.ensureGlobalEventBindings();

        // onLoad 只负责触发异步请求，然后立即结束
        this.getProfileData();
    },
    onShow: function () {
        this._profilePageVisible = true;
        if (this._backgroundError && this._backgroundError.userId === getOpenid()) {
            uni.showToast({ title: this._backgroundError.message, icon: 'none' });
        }
        this._backgroundError = null;
        this._profileFavoritesVisible = true;
        applyThemeMode(this.appThemeMode || getThemeMode());
        // #ifndef MP-WEIXIN
        try { uni.hideTabBar({ animation: false }); } catch (e) {}
        // #endif
        // TabBar 状态更新，使用兼容性处理
        updateTabBarStatus(this, 3);

        // 每次进入页面时主动刷新数据（但避免首次加载时重复调用）
        if (this._profileLoadedUserId && this._profileLoadedUserId !== getOpenid()) {
            this.checkLoginAndFetchData();
        } else if (this.hasInitialSnapshot) {
            const shouldForce = !!(
                uni.getStorageSync('shouldRefreshIndex') ||
                uni.getStorageSync('shouldRefreshProfile') ||
                uni.getStorageSync('shouldRefreshPoem') ||
                uni.getStorageSync('shouldRefreshMountain')
            );
            if (shouldForce) {
                uni.removeStorageSync('shouldRefreshIndex');
                uni.removeStorageSync('shouldRefreshProfile');
                uni.removeStorageSync('shouldRefreshPoem');
                uni.removeStorageSync('shouldRefreshMountain');
            }
            this.refreshProfileAtomically({ reason: 'onShow', forceRefresh: shouldForce }).catch(() => {});
        }
    },
    onPullDownRefresh: function () {
        // 超时保护：最多10秒后自动停止刷新动画
        const refreshTimeout = setTimeout(() => {
            console.warn('【profile】下拉刷新超时，强制停止');
            uni.stopPullDownRefresh();
        }, 10000);

        const stopRefresh = () => {
            clearTimeout(refreshTimeout);
            uni.stopPullDownRefresh();
        };
        this.refreshProfileAtomically({
            reason: 'pull-down',
            forceRefresh: true
        }).finally(stopRefresh);
    },
    onReachBottom: function () {
        if (this.isProfileSearchActive) return;
        if (this.isAtomicRefreshing) {
            return;
        }
        if (this.currentTab === 'posts') {
            if (!this.hasMore || this.isLoading) {
                return;
            }
            this.loadMyPosts();
        } else if (this.currentTab === 'favorites') {
            if (!this.favoriteHasMore || this.favoriteLoading) {
                return;
            }
            this.loadFavorites();
        }
    },
    onHide() { this._profilePageVisible = false; this.isSidebarOpen = false; this._profileFavoritesVisible = false; this.closeProfileSearch(); },
    onBackPress() {
        if (this.isProfileSearchActive) {
            this.closeProfileSearch();
            return true;
        }
        return false;
    },
    onUnload: function () {
        this._profileUnloaded = true;
        this._followerRequestToken = (this._followerRequestToken || 0) + 1;
        this.postsRequestToken += 1;
        this.pendingRefreshToken += 1;
        this.releaseGlobalEventBindings();
        this.clearLoginWaitTimers();
        if (this.timelineShareRegenerateTimeout) {
            clearTimeout(this.timelineShareRegenerateTimeout);
            this.timelineShareRegenerateTimeout = null;
        }
        this.timelineShareRenderToken += 1;
        this._timelineShareCanvasRuntime = null;
        this.finishBackgroundActionSheet({ cancelled: true, silent: true });
    },
    methods: {
        openProfileSearch() {
            if (this.isProfileSearchActive) return;
            this.isProfileSearchActive = true;
            this.profileSearchFocused = false;
            // #ifdef MP-WEIXIN
            uni.hideTabBar({ animation: true });
            // #endif
            uni.pageScrollTo({ scrollTop: 0, duration: 300 });
            if (!this.favoriteList.length && !this.favoriteLoading) this.loadFavorites();
            if (this._profileSearchFocusTimer) clearTimeout(this._profileSearchFocusTimer);
            this._profileSearchFocusTimer = setTimeout(() => {
                if (this.isProfileSearchActive) this.profileSearchFocused = true;
                this._profileSearchFocusTimer = null;
            }, 320);
        },
        closeProfileSearch() {
            if (!this.isProfileSearchActive) return;
            if (this._profileSearchFocusTimer) clearTimeout(this._profileSearchFocusTimer);
            this._profileSearchFocusTimer = null;
            this.profileSearchFocused = false;
            this.isProfileSearchActive = false;
            this.profileSearchKeyword = '';
            uni.hideKeyboard && uni.hideKeyboard();
            // #ifdef MP-WEIXIN
            uni.showTabBar({ animation: true });
            // #endif
        },
        updateProfileSearch(value) {
            this.profileSearchKeyword = String(value || '');
        },
        confirmProfileSearch() {
            this.profileSearchFocused = false;
            uni.hideKeyboard && uni.hideKeyboard();
        },
        openProfileSearchResult(item) {
            if (!item || !item.id) return;
            uni.navigateTo({ url: `/pages/post-detail/post-detail?id=${encodeURIComponent(item.id)}` });
        },
        toggleTheme() {
            this.themeMode = toggleThemeMode();
        },
        ensureGlobalEventBindings: function () {
            if (this._globalEventsBound) {
                return;
            }
            if (!this._commentCountChangedHandler) {
                this._commentCountChangedHandler = (e = {}) => {
                    try {
                        if (e.postId) {
                            this.updatePostCommentCount(e.postId, e.commentCount);
                        }
                    } catch (_) {}
                };
            }
            if (!this._portfolioUpdatedHandler) {
                this._portfolioUpdatedHandler = (event = {}) => {
                    if (event.userId && event.userId !== getOpenid()) return;
                    this._portfolioRevision = (this._portfolioRevision || 0) + 1;
                    if (event.folderId && (event.delta || event.name)) {
                        const portfolioList = this.portfolioList.map(folder => {
                            if (folder._id !== event.folderId) return folder;
                            if (event.name) return { ...folder, name: event.name };
                            const count = Math.max(0, Number(folder.itemCount ?? folder.postCount ?? 0) + event.delta);
                            return { ...folder, itemCount: count, postCount: count };
                        });
                        this.setData({ portfolioList });
                    }
                    if (event.source === 'portfolio:items' && event.pending) return;
                    try {
                        if (!event || event.source !== 'portfolio:reorder') {
                            invalidatePortfolioCache();
                        }
                    } catch (_) {}
                    if (event && Array.isArray(event.folders)) {
                        this.setData({ portfolioList: event.folders });
                        if (event.source === 'portfolio:reorder') {
                            return;
                        }
                    }
                    if (this.currentTab === 'portfolio' && this.hasInitialSnapshot) {
                        this.refreshProfileAtomically({ reason: 'portfolio-updated', forceRefresh: true }).catch(() => {});
                    } else {
                        this._portfolioDirty = true;
                    }
                };
            }
            if (!this._avatarUpdatedHandler) {
                this._avatarUpdatedHandler = (e = {}) => {
                    const openid = getOpenid();
                    if (e && e.userId === openid) {
                        this._profileHeaderVersion = (this._profileHeaderVersion || 0) + 1;
                        // 丢弃保存前已经发起的页面快照，防止旧头像迟到后覆盖新头像。
                        this.pendingRefreshToken = (this.pendingRefreshToken || 0) + 1;
                        this.isAtomicRefreshing = false;
                        if (e.avatarUrl || e.profile) {
                            this.setData({ userInfo: {
                                ...this.userInfo,
                                ...e.profile,
                                ...(e.avatarUrl ? { avatarUrl: e.avatarUrl, avatarFileID: e.avatarFileID || '' } : {})
                            } });
                        }
                        invalidateMyInfo();
                        this.fetchUserProfileFast();
                    }
                };
            }
            if (!this._postCreatedHandler) {
                this._postCreatedHandler = (e = {}) => {
                    const openid = getOpenid();
                    if (e && e.userId === openid) {
                        invalidateMyPosts();
                        this.refreshProfileAtomically({ reason: 'post-created', forceRefresh: true }).catch(() => {});
                    }
                };
            }
            if (!this._favoriteChangedHandler) {
                this._favoriteChangedHandler = (e = {}) => {
                    const openid = getOpenid();
                    if (e && e.userId === openid) {
                        if (e.kind === 'folder-created' || e.kind === 'folder-updated' || e.kind === 'folder-reordered') return;
                        this.favoriteRequestToken = (this.favoriteRequestToken || 0) + 1;
                        this.favoriteLoading = false;
                        this.favoritePage = 0;
                        this.favoriteHasMore = true;
                        if (this.currentTab === 'favorites' && this._profileFavoritesVisible !== false) {
                            if (e.kind === 'removed') this.handleFavoriteRemoved(e);
                            if (e.kind === 'folder-deleted') this.favoriteList = [];
                            this.loadFavorites();
                        } else this.favoriteList = [];
                    }
                };
            }
            try { uni.$on && uni.$on('comment-count-changed', this._commentCountChangedHandler); } catch (_) {}
            try { uni.$on && uni.$on('portfolio-updated', this._portfolioUpdatedHandler); } catch (_) {}
            try { uni.$on && uni.$on('avatar-updated', this._avatarUpdatedHandler); } catch (_) {}
            try { uni.$on && uni.$on('post-created', this._postCreatedHandler); } catch (_) {}
            try { uni.$on && uni.$on('favorite-changed', this._favoriteChangedHandler); } catch (_) {}
            this._globalEventsBound = true;
        },
        releaseGlobalEventBindings: function () {
            if (!this._globalEventsBound) {
                return;
            }
            try { uni.$off && this._commentCountChangedHandler && uni.$off('comment-count-changed', this._commentCountChangedHandler); } catch (_) {}
            try { uni.$off && this._portfolioUpdatedHandler && uni.$off('portfolio-updated', this._portfolioUpdatedHandler); } catch (_) {}
            try { uni.$off && this._avatarUpdatedHandler && uni.$off('avatar-updated', this._avatarUpdatedHandler); } catch (_) {}
            try { uni.$off && this._postCreatedHandler && uni.$off('post-created', this._postCreatedHandler); } catch (_) {}
            try { uni.$off && this._favoriteChangedHandler && uni.$off('favorite-changed', this._favoriteChangedHandler); } catch (_) {}
            this._globalEventsBound = false;
        },
        clearLoginWaitTimers: function () {
            if (this._loginWaitInterval) {
                clearInterval(this._loginWaitInterval);
                this._loginWaitInterval = null;
            }
            if (this._loginWaitTimeout) {
                clearTimeout(this._loginWaitTimeout);
                this._loginWaitTimeout = null;
            }
        },
        createTimelineShareMeasureContext(logicalWidth = 750) {
            // #ifdef MP-WEIXIN
            if (typeof wx !== 'undefined' && typeof wx.createOffscreenCanvas === 'function') {
                try {
                    const measureCanvas = wx.createOffscreenCanvas({
                        type: '2d',
                        width: Math.max(1, Math.round(logicalWidth)),
                        height: 64
                    });
                    const measureCtx = measureCanvas && measureCanvas.getContext && measureCanvas.getContext('2d');
                    if (measureCtx) {
                        return measureCtx;
                    }
                } catch (error) {
                    console.warn('[timeline-share] offscreen measure canvas unavailable', error);
                }
            }
            // #endif

            return uni.createCanvasContext('timelineShareCanvas', this);
        },
        getTimelineShareCanvasRuntime(logicalWidth, logicalHeight) {
            return new Promise((resolve, reject) => {
                // #ifdef MP-WEIXIN
                try {
                    const query = (typeof wx !== 'undefined' && wx.createSelectorQuery
                        ? wx.createSelectorQuery()
                        : uni.createSelectorQuery()
                    ).in(this);

                    query.select('#timelineShareCanvas').fields({ node: true, size: true }, (res) => {
                        const canvas = res && res.node;
                        if (!canvas) {
                            reject(new Error('timeline share canvas node unavailable'));
                            return;
                        }

                        const nativeCtx = canvas.getContext && canvas.getContext('2d');
                        if (!nativeCtx) {
                            reject(new Error('timeline share canvas 2d context unavailable'));
                            return;
                        }

                        const systemInfo = getWindowInfoCompat();
                        const pixelRatio = Math.max(1, Number(systemInfo.pixelRatio || 1));
                        canvas.width = Math.max(1, Math.round(logicalWidth * pixelRatio));
                        canvas.height = Math.max(1, Math.round(logicalHeight * pixelRatio));
                        if (typeof nativeCtx.setTransform === 'function') {
                            nativeCtx.setTransform(1, 0, 0, 1, 0, 0);
                        }
                        if (typeof nativeCtx.scale === 'function') {
                            nativeCtx.scale(pixelRatio, pixelRatio);
                        }

                        const runtime = {
                            canvas,
                            nativeCtx,
                            ctx: createCanvas2DCompatContext(nativeCtx),
                            logicalWidth,
                            logicalHeight,
                            pixelRatio
                        };
                        this._timelineShareCanvasRuntime = runtime;
                        resolve(runtime);
                    }).exec();
                    return;
                } catch (error) {
                    reject(error);
                    return;
                }
                // #endif

                resolve(null);
            });
        },
        updateTimelineShareCanvasHeight: async function (height) {
            const nextHeight = Math.max(800, Math.round(height || 1200));
            try {
                this.setData && this.setData({ timelineShareCanvasHeight: nextHeight });
            } catch (_) {
                this.timelineShareCanvasHeight = nextHeight;
            }
            this.timelineShareCanvasHeight = nextHeight;
            if (this.$nextTick) {
                await new Promise((resolve) => this.$nextTick(resolve));
            }
            await new Promise((resolve) => setTimeout(resolve, 80));
        },
        onTimelineExport: function () {
            if (!Array.isArray(this.timelinePosts) || this.timelinePosts.length === 0) {
                uni.showToast({
                    title: '暂无可导出的时间轴',
                    icon: 'none'
                });
                return;
            }

            if (this.timelineShareGenerating) {
                uni.showToast({
                    title: '正在生成中',
                    icon: 'none'
                });
                return;
            }

            this.showTimelineShareModal = true;
            this.timelineShareImagePages = [];
            this.timelineShareGenerating = true;
            this.timelineShareCanvasHeight = 1200;
            this.timelineShareRenderToken += 1;

            const renderToken = this.timelineShareRenderToken;
            this.$nextTick(() => {
                setTimeout(() => {
                    if (!this.showTimelineShareModal || renderToken !== this.timelineShareRenderToken) return;
                    this.generateTimelineShareCard(renderToken);
                }, getCurrentPlatform() === 'app' ? 180 : 0);
            });
        },
        hideTimelineShareModal: function () {
            this.timelineShareRenderToken += 1;
            this.timelineShareGenerating = false;
            this.timelineShareImagePages = [];
            this._timelineShareCanvasRuntime = null;
            if (this.timelineShareRegenerateTimeout) {
                clearTimeout(this.timelineShareRegenerateTimeout);
                this.timelineShareRegenerateTimeout = null;
            }
            this.showTimelineShareModal = false;
        },
        ensureTimelineShareFont: async function (renderToken) {
            const requestedFontFamily = this.timelineShareConfig.fontFamily || '汇文明朝';
            const platform = getCurrentPlatform();

            if (requestedFontFamily === 'system') {
                this.timelineShareRenderFontFamily = 'system';
                this.timelineShareRenderFontScale = 1.0;
                return true;
            }

            try {
                await this.timelineFontManager.ensureFontAvailable(requestedFontFamily);
                if (renderToken !== this.timelineShareRenderToken) return false;

                const fontReadyDelay = platform === 'app'
                    ? 220
                    : (platform === 'mp-weixin' ? 180 : 100);
                await new Promise((resolve) => setTimeout(resolve, fontReadyDelay));
                if (renderToken !== this.timelineShareRenderToken) return false;

                this.timelineShareRenderFontFamily = requestedFontFamily;
                this.timelineShareRenderFontScale = TIMELINE_SHARE_FONT_SCALE_MAP[requestedFontFamily] || 1.0;
                return true;
            } catch (error) {
                console.warn('[timeline-share] font fallback to system', { requestedFontFamily, error });
                this.timelineShareRenderFontFamily = 'system';
                this.timelineShareRenderFontScale = 1.0;
                uni.showToast({
                    title: '字体加载失败，已回退默认字体',
                    icon: 'none'
                });
                return renderToken === this.timelineShareRenderToken;
            }
        },
        generateTimelineShareCard: async function (renderToken) {
            const activeToken = typeof renderToken === 'number'
                ? renderToken
                : (++this.timelineShareRenderToken);

            this.timelineShareGenerating = true;
            this.timelineShareImagePages = [];

            try {
                const fontReady = await this.ensureTimelineShareFont(activeToken);
                if (!fontReady || activeToken !== this.timelineShareRenderToken) {
                    return;
                }

                const effectiveShareConfig = {
                    ...this.timelineShareConfig,
                    fontFamily: this.timelineShareRenderFontFamily || this.timelineShareConfig.fontFamily || '汇文明朝',
                    fontScale: this.timelineShareRenderFontScale || this.timelineShareConfig.fontScale || 1.0
                };

                const pages = await generateTimelineShareImages({
                    posts: this.timelinePosts,
                    userInfo: this.userInfo,
                    shareConfig: effectiveShareConfig,
                    canvasRuntime: {
                        context: this,
                        canvasId: 'timelineShareCanvas',
                        createMeasureContext: (logicalWidth) => this.createTimelineShareMeasureContext(logicalWidth),
                        ensureCanvasRuntime: (logicalWidth, logicalHeight) => this.getTimelineShareCanvasRuntime(logicalWidth, logicalHeight),
                        setCanvasHeight: (height) => this.updateTimelineShareCanvasHeight(height)
                    }
                });

                if (activeToken !== this.timelineShareRenderToken) {
                    return;
                }

                this.timelineShareImagePages = Array.isArray(pages) ? pages : [];
            } catch (error) {
                console.error('[timeline-share] generate failed', error);
                if (activeToken === this.timelineShareRenderToken) {
                    uni.showToast({
                        title: '时间轴卡片生成失败',
                        icon: 'none'
                    });
                }
            } finally {
                if (activeToken === this.timelineShareRenderToken) {
                    this.timelineShareGenerating = false;
                }
            }
        },
        saveTimelineShareImages: async function () {
            const imagePaths = (this.timelineShareImagePages || [])
                .map((item) => item && (item.filePath || item.imageUrl))
                .filter(Boolean);

            if (!imagePaths.length) {
                uni.showToast({
                    title: this.timelineShareGenerating ? '正在生成图片' : '暂无可保存图片',
                    icon: 'none'
                });
                return;
            }

            try {
                await saveImagesToAlbum(imagePaths, {
                    fileNamePrefix: 'timeline_share'
                });
            } catch (error) {
                console.error('[timeline-share] save failed', error);
                uni.showToast({
                    title: error && error.message ? error.message : '保存失败',
                    icon: 'none'
                });
            }
        },
        onTimelineFontSizePreview: function (fontSize) {
            const fontFamily = this.timelineShareConfig.fontFamily || '汇文明朝';
            this.debouncedRegenerateTimelineShareImages({
                ...this.timelineShareConfig,
                fontSize,
                titleFontSize: Math.round(fontSize * 1.21),
                fontScale: TIMELINE_SHARE_FONT_SCALE_MAP[fontFamily] || 1.0
            });
        },
        onTimelineFontFamilyPreview: function (fontFamily) {
            this.debouncedRegenerateTimelineShareImages({
                ...this.timelineShareConfig,
                fontFamily,
                fontScale: TIMELINE_SHARE_FONT_SCALE_MAP[fontFamily] || 1.0
            });
        },
        onTimelineFontSettingsChange: function (settings) {
            this.timelineShareConfig = {
                ...this.timelineShareConfig,
                fontSize: settings.fontSize,
                titleFontSize: Math.round(settings.fontSize * 1.21),
                fontFamily: settings.fontFamily,
                fontScale: TIMELINE_SHARE_FONT_SCALE_MAP[settings.fontFamily] || 1.0
            };
            this.regenerateTimelineShareImages();
        },
        onTimelineColorChange: function (colorConfig) {
            this.timelineShareConfig = {
                ...this.timelineShareConfig,
                backgroundColor: colorConfig.backgroundColor,
                textColor: colorConfig.textColor
            };
            this.regenerateTimelineShareImages();
        },
        debouncedRegenerateTimelineShareImages: function (nextConfig) {
            if (this.timelineShareRegenerateTimeout) {
                clearTimeout(this.timelineShareRegenerateTimeout);
            }
            this.timelineShareRegenerateTimeout = setTimeout(() => {
                this.timelineShareConfig = nextConfig;
                this.regenerateTimelineShareImages();
            }, 300);
        },
        regenerateTimelineShareImages: function () {
            if (!this.showTimelineShareModal) return;
            this.timelineShareImagePages = [];
            this.timelineShareCanvasHeight = 1200;
            this.timelineShareRenderToken += 1;
            const renderToken = this.timelineShareRenderToken;
            this.$nextTick(() => {
                setTimeout(() => {
                    if (!this.showTimelineShareModal || renderToken !== this.timelineShareRenderToken) return;
                    this.generateTimelineShareCard(renderToken);
                }, 60);
            });
        },
        forceRegenerateTimelineCanvas: function () {
            if (!this.showTimelineShareModal) return;
            this.timelineShareImagePages = [];
            this.timelineShareCanvasHeight = 1200;
            this.timelineShareRenderToken += 1;
            const renderToken = this.timelineShareRenderToken;
            this.$nextTick(() => {
                setTimeout(() => {
                    if (!this.showTimelineShareModal || renderToken !== this.timelineShareRenderToken) return;
                    this.generateTimelineShareCard(renderToken);
                }, 200);
            });
        },
        calcBookHeight(name) {
          return calcBookHeightUtil(name);
        },
        showBackgroundActionSheet: function (items = []) {
            this.finishBackgroundActionSheet({ cancelled: true, silent: true });
            this.backgroundActionSheet = {
                visible: true,
                items: Array.isArray(items) ? items.slice() : []
            };
            return new Promise((resolve, reject) => {
                this._backgroundActionSheetResolve = resolve;
                this._backgroundActionSheetReject = reject;
            });
        },
        finishBackgroundActionSheet: function ({ tapIndex = -1, cancelled = false, silent = false } = {}) {
            const resolve = this._backgroundActionSheetResolve;
            const reject = this._backgroundActionSheetReject;
            this._backgroundActionSheetResolve = null;
            this._backgroundActionSheetReject = null;
            this.backgroundActionSheet = {
                visible: false,
                items: []
            };
            if (cancelled) {
                if (!silent && typeof reject === 'function') {
                    reject({ errMsg: 'showActionSheet:fail cancel' });
                }
                return;
            }
            if (typeof resolve === 'function') {
                resolve({ tapIndex });
            }
        },
        handleBackgroundActionSheetSelect: function (index) {
            this.finishBackgroundActionSheet({ tapIndex: index });
        },
        handleBackgroundActionSheetCancel: function () {
            this.finishBackgroundActionSheet({ cancelled: true });
        },
        // 处理匿名头像点击事件的函数
        handleAnonymousAvatarClick(e) {
            if (e && e.preventDefault) {
                e.preventDefault();
            }
            if (e && e.stopPropagation) {
                e.stopPropagation();
            }
            // 显示提示信息
            uni.showToast({
                title: '匿名用户无法查看主页',
                icon: 'none'
            });
        },

        // 显示底部操作菜单
        showActionMenu: function (e) {
            const postId = e.currentTarget.dataset.postid;
            const index = parseInt(e.currentTarget.dataset.index);
            const isHidden = !!e.currentTarget.dataset.hidden;

            if (!postId || typeof index === 'undefined') {
                console.error('【profile】showActionMenu: 参数缺失', { postId, index });
                return;
            }

            this.setData({
                isActionMenuVisible: true,
                actionMenuData: {
                    postId: postId,
                    index: index,
                    isHidden: isHidden
                }
            });
        },

        // 隐藏底部操作菜单
        hideActionMenu: function () {
            this.setData({
                isActionMenuVisible: false,
                actionMenuData: {
                    postId: '',
                    index: -1,
                    isHidden: false
                }
            });
        },

        // 从菜单中处理隐藏/取消隐藏
        handleToggleVisibility: function (postData = this.actionMenuData) {
            const { postId, index, isHidden } = postData;
            if (!postId || typeof index === 'undefined') {
                console.error('【profile】handleToggleVisibility: 参数缺失');
                this.hideActionMenu();
                return;
            }

            const targetHidden = !isHidden;

            uni.showLoading({ title: targetHidden ? '隐藏中...' : '取消隐藏中...' });

            return togglePostVisibility(postId, this, targetHidden)
                .then((result) => {
                    const path = `myPosts[${index}].isHidden`;
                    const updates = {};
                    updates[path] = result.isHidden;
                    this.setData(updates);

                    try {
                        emitPostVisibilityChanged({ postId, isHidden: result.isHidden });
                    } catch (_) {}

                    uni.showToast({
                        title: result.isHidden ? '已隐藏' : '已取消隐藏',
                        icon: 'success'
                    });
                })
                .catch((err) => {
                    console.error('【profile】切换帖子可见性失败:', err);
                    uni.showToast({
                        title: err.message || '操作失败',
                        icon: 'none'
                    });
                })
                .finally(() => {
                    uni.hideLoading();
                    this.hideActionMenu();
                });
        },

        // 从菜单中处理编辑
        handleEditPost: function () {
            const { postId, index } = this.actionMenuData;
            if (!postId || typeof index === 'undefined') {
                console.error('【profile】handleEditPost: 参数缺失');
                this.hideActionMenu();
                return;
            }

            // 获取当前帖子数据
            const post = this.myPosts[index];
            if (!post) {
                console.error('【profile】handleEditPost: 帖子不存在');
                this.hideActionMenu();
                return;
            }

            this.hideActionMenu();

            // 跳转到编辑页面，传递帖子ID
            uni.navigateTo({
                url: `/pages-publish/add/add?mode=edit&postId=${postId}`,
                success: () => {
                    console.log('【profile】跳转到编辑页面成功');
                },
                fail: (err) => {
                    console.error('【profile】跳转到编辑页面失败:', err);
                    uni.showToast({
                        title: '跳转失败',
                        icon: 'none'
                    });
                }
            });
        },

        // 从菜单中处理删除
        handleDeleteFromMenu: function () {
            const { postId, index } = this.actionMenuData;
            if (!postId || typeof index === 'undefined') {
                console.error('【profile】handleDeleteFromMenu: 参数缺失');
                this.hideActionMenu();
                return;
            }

            this.hideActionMenu();
            this.setData({
                showDeleteModal: true,
                deletePostId: postId,
                deletePostIndex: index
            });
        },

        // 隐藏/取消隐藏帖子（使用API封装）
        onToggleVisibility: function (e) {
            const postId = e.currentTarget.dataset.postid;
            const index = e.currentTarget.dataset.index;
            const currentlyHidden = !!e.currentTarget.dataset.hidden;
            if (!postId || typeof index === 'undefined') return;
            const targetHidden = !currentlyHidden;

            togglePostVisibility(postId, this, targetHidden).then(() => {
                const path = `myPosts[${index}].isHidden`;
                const updates = {};
                updates[path] = targetHidden;
                this.setData(updates);
                try { emitPostVisibilityChanged({ postId, isHidden: targetHidden }); } catch (_) {}
                uni.showToast({ title: targetHidden ? '已隐藏' : '已取消隐藏', icon: 'success' });
            }).catch((err) => {
                console.error('updatePostVisibility failed', err);
                uni.showToast({ title: '操作失败', icon: 'none' });
            });
        },
        getProfileData: function () {
            // 获取用户信息和帖子数据
            this.checkLoginAndFetchData();
        },

        // 新增：清除个人主页缓存并重新加载
        invalidateProfileCacheAndReload: function () {
            console.log('【profile】🧹 开始清除个人主页缓存');
            console.log('【profile】📊 当前标签页:', this.currentTab);
            console.log('【profile】📋 当前myPosts长度:', this.myPosts.length);

            try {
                // 清除个人主页相关缓存
                console.log('【profile】🗑️ 调用invalidateMyPosts()');
                invalidateMyPosts();
                console.log('【profile】🗑️ 调用invalidateMyInfo()');
                invalidateMyInfo();

                // 如果当前在收藏标签页，也清除收藏缓存
                if (this.currentTab === 'favorites') {
                    console.log('【profile】🗑️ 调用invalidateMyFavorites()');
                    invalidateMyFavorites();
                }

                console.log('【profile】✅ 个人主页缓存清除完成');

                // 验证缓存是否真的被清除了
                console.log('【profile】🔍 缓存清除后myPosts长度:', this.myPosts.length);
            } catch (e) {
                console.warn('【profile】❌ 清除缓存失败:', e);
            }
        },

        // 新增：刷新个人资料数据的方法（使用与下拉刷新相同的逻辑）
        getCurrentProfileOpenid: function () {
            return (
                getOpenid() ||
                (this.userInfo && (this.userInfo._openid || this.userInfo.openid)) ||
                ''
            );
        },

        resetProfileView: function () {
            this._backgroundWriteToken = (this._backgroundWriteToken || 0) + 1;
            this.pendingRefreshToken += 1;
            this.postsRequestToken += 1;
            this._followerRequestToken = (this._followerRequestToken || 0) + 1;
            this._profileRefreshedAt = 0;
            this.setData({
                userInfo: {}, followerCount: 0, myPosts: [], favoriteList: [], portfolioList: [],
                timelinePosts: [], timelineGroups: {}, page: 0, favoritePage: 0,
                growthStats: { seed: 0, leaf: 0, flower: 0, peach: 0 }, collapsedMonths: {}, isSidebarOpen: false,
                hasMore: true, favoriteHasMore: true, hasInitialSnapshot: false,
                isLoading: true, isAtomicRefreshing: false, currentTab: 'posts',
                swiperHeights: {}, imageClampHeights: {}, appBackgroundResolvedUrl: '', appBackgroundMode: '', backgroundPreview: null
            });
        },

        showCachedProfile: function () {
            const openid = getOpenid();
            if (this._profileUnloaded) return false;
            if (this._profileLoadedUserId && this._profileLoadedUserId !== openid) this.resetProfileView();
            this._profileLoadedUserId = openid || '';
            if (!openid) return false;
            const state = getAppState();
            const session = state.userInfo;
            const sessionId = session && (session._openid || session.openid);
            // Session 与显式账号配对；不接受带有其他账号 ID 的遗留资料。
            const currentSession = session && (sessionId ? sessionId === openid : state.openid === openid) ? session : null;
            const cached = getCachedMyProfile({ pageSize: PAGE_SIZE, originalOnly: false });
            const user = cached.userInfo || currentSession;
            if (!user) return false;
            const nextUser = this.normalizeProfileUserInfo({ ...user, _openid: openid });
            const updates = {
                userInfo: nextUser, isViewingSelf: true, hasInitialSnapshot: true,
                appBackgroundResolvedUrl: nextUser.appBackgroundUrl || '',
                appBackgroundMode: nextUser.appBackgroundMode || '',
                growthStats: extractGrowthStats(nextUser)
            };
            if (typeof cached.followerCount === 'number') updates.followerCount = cached.followerCount;
            if (this.currentTab === 'posts' && Array.isArray(cached.posts)) {
                updates.myPosts = this.formatPostsForDisplay(cached.posts, nextUser, openid);
                updates.page = 1;
                updates.hasMore = cached.posts.length === PAGE_SIZE;
                updates.isLoading = false;
                this._profileRefreshedAt = cached.refreshedAt || 0;
            }
            this.setData(updates);
            return true;
        },

        normalizeProfileUserInfo: function (user) {
            const state = getAppState();
            const openid = getOpenid();
            const session = state.userInfo || {};
            const sessionId = session._openid || session.openid;
            const sessionUser = (!sessionId || sessionId === openid) && state.openid === openid ? session : {};
            const nextUser = user ? { ...sessionUser, ...user } : { ...sessionUser };
            nextUser.avatarUrl = resolveUserAvatar(nextUser.avatarUrl, getUserAvatarSeed(nextUser));
            nextUser.appBackgroundMode = normalizeAppBackgroundMode(nextUser.appBackgroundMode, nextUser.appBackgroundUrl);
            if (nextUser && nextUser.birthday) {
                nextUser.age = this.calculateAge(nextUser.birthday);
            } else if (nextUser) {
                nextUser.age = '';
            }
            return nextUser;
        },

        formatPostsForDisplay: function (posts = [], currentUserInfo = {}, openid = '') {
            return (posts || []).map((post = {}, index) => {
                const nextPost = { ...post };
                if (nextPost.createTime) {
                    nextPost.formattedCreateTime = this.formatTime(nextPost.createTime);
                }
                if (nextPost.imageUrls && nextPost.imageUrls.length > 0) {
                    nextPost.imageStyle = 'height: 0; padding-bottom: 75%;';
                }
                if (!nextPost._openid && openid) {
                    nextPost._openid = openid;
                }
                if (currentUserInfo.nickName) {
                    nextPost.authorName = currentUserInfo.nickName;
                } else if (!nextPost.authorName || !String(nextPost.authorName).trim()) {
                    nextPost.authorName = nextPost.authorNameSnapshot || '我';
                }
                if (currentUserInfo.avatarUrl) {
                    nextPost.authorAvatar = currentUserInfo.avatarUrl;
                } else if (!nextPost.authorAvatar || !String(nextPost.authorAvatar).trim()) {
                    nextPost.authorAvatar = resolveUserAvatar(nextPost.authorAvatar || nextPost.authorAvatarSnapshot || '', openid || nextPost._openid);
                }
                console.log(`【profile】📦 原子刷新帖子${index + 1}:`, {
                    id: nextPost._id,
                    _openid: nextPost._openid,
                    authorName: nextPost.authorName
                });
                return nextPost;
            });
        },

        formatFavoritesForDisplay: function (favorites = []) {
            return (favorites || []).map((favorite = {}) => {
                const nextFavorite = { ...favorite };
                if (nextFavorite.favoriteTime) {
                    nextFavorite.formattedFavoriteTime = this.formatTime(nextFavorite.favoriteTime);
                }
                if (nextFavorite.imageUrls && nextFavorite.imageUrls.length > 0) {
                    nextFavorite.imageStyle = 'height: 0; padding-bottom: 75%;';
                }
                return nextFavorite;
            });
        },

        buildTimelineCollapsedMonths: function (groups = {}) {
            const nextCollapsed = {};
            const currentCollapsed = this.collapsedMonths || {};
            Object.keys(groups || {}).forEach((key) => {
                if (currentCollapsed[key]) {
                    nextCollapsed[key] = true;
                }
            });
            return nextCollapsed;
        },

        async fetchProfileHeaderSnapshot({ forceRefresh = false, firstPage } = {}) {
            if (forceRefresh) {
                try {
                    invalidateMyProfile();
                } catch (_) {}
            }

            const user = await getMyInfo(this, { forceRefresh, firstPage });

            const nextUser = this.normalizeProfileUserInfo(user);
            return {
                userInfo: nextUser,
                growthStats: extractGrowthStats(nextUser),
                appBackgroundResolvedUrl: (nextUser && nextUser.appBackgroundUrl) || '',
                appBackgroundMode: (nextUser && nextUser.appBackgroundMode) || ''
            };
        },

        async fetchPostsTabRaw({ forceRefresh = false, firstPage } = {}) {
            return await getMyPosts({
                page: 0,
                pageSize: PAGE_SIZE,
                originalOnly: false,
                context: this,
                firstPage,
                forceRefresh
            });
        },

        async fetchFavoritesTabRaw({ forceRefresh = false } = {}) {
            if (forceRefresh) {
                try { invalidateMyFavorites(); } catch (_) {}
            }
            return await getMyFavorites({
                page: 0,
                pageSize: PAGE_SIZE,
                context: this
            });
        },

        async fetchPortfolioTabRaw({ forceRefresh = false, openid = '' } = {}) {
            const [portfolioList, timeline] = await Promise.all([
                getPortfolioFolders({ context: this, forceRefresh }),
                fetchTimelineData(this.$tcb, {
                    openid,
                    formatTimeFn: this.formatTime
                })
            ]);

            return {
                portfolioList: portfolioList || [],
                timeline: timeline || { posts: [], groups: {} }
            };
        },

        async buildAtomicSnapshot({ tab = this.currentTab, forceRefresh = false } = {}) {
            const openid = this.getCurrentProfileOpenid();
            if (!openid) {
                throw new Error('无法获取用户openid');
            }

            // 仅本次刷新共享第一页响应，资料和帖子仍各自处理缓存失效与账号切换。
            const firstPage = {};
            let tabPromise;

            if (tab === 'favorites') {
                tabPromise = this.fetchFavoritesTabRaw({ forceRefresh });
            } else if (tab === 'portfolio') {
                if (forceRefresh) {
                    try { invalidatePortfolioCache(); } catch (_) {}
                }
                tabPromise = this.fetchPortfolioTabRaw({ forceRefresh, openid });
            } else {
                tabPromise = this.fetchPostsTabRaw({ forceRefresh, firstPage });
            }

            const headerPromise = this.fetchProfileHeaderSnapshot({ forceRefresh, firstPage });
            const [header, tabRaw] = await Promise.all([headerPromise, tabPromise]);
            const updates = {
                userInfo: header.userInfo || {},
                growthStats: header.growthStats,
                appBackgroundResolvedUrl: header.appBackgroundResolvedUrl,
                appBackgroundMode: header.appBackgroundMode,
                hasInitialSnapshot: true,
                isLoading: false
            };

            if (tab === 'favorites') {
                const favoriteList = this.formatFavoritesForDisplay(tabRaw);
                Object.assign(updates, {
                    favoriteList,
                    favoritePage: 1,
                    favoriteHasMore: favoriteList.length === PAGE_SIZE,
                    favoriteLoading: false,
                    swiperHeights: {},
                    imageClampHeights: {}
                });
            } else if (tab === 'portfolio') {
                const timelinePosts = (tabRaw && tabRaw.timeline && tabRaw.timeline.posts) || [];
                const timelineGroups = (tabRaw && tabRaw.timeline && tabRaw.timeline.groups) || {};
                Object.assign(updates, {
                    portfolioList: (tabRaw && tabRaw.portfolioList) || [],
                    portfolioLoading: false,
                    timelinePosts,
                    timelineGroups,
                    timelineLoading: false,
                    timelineError: false,
                    collapsedMonths: this.buildTimelineCollapsedMonths(timelineGroups)
                });
            } else {
                const myPosts = this.formatPostsForDisplay(tabRaw, header.userInfo, openid);
                Object.assign(updates, {
                    myPosts,
                    page: 1,
                    hasMore: myPosts.length === PAGE_SIZE,
                    postsLoadError: false,
                    swiperHeights: {},
                    imageClampHeights: {},
                    growthStats: extractGrowthStats(header.userInfo, myPosts)
                });
            }

            return {
                updates,
                userInfo: header.userInfo
            };
        },

        syncAtomicUserSession: async function (userInfo) {
            if (!userInfo) {
                return;
            }
            try {
                await applyUserInfoWithAppBackground(userInfo, {
                    emit: false,
                    writeStorage: true,
                    writeGlobal: true
                });
            } catch (error) {
                console.warn('[profile] sync atomic user session failed', error);
            }
        },

        refreshProfileAtomically: async function ({ reason = 'manual', forceRefresh = false } = {}) {
            const userId = getOpenid();
            if (!userId || this._profileUnloaded) return false;
            const isPageEntry = reason === 'initial' || reason === 'onShow';
            const preservePagedPosts = reason === 'onShow' && !forceRefresh && this.currentTab === 'posts' && this.page > 1;
            // 回到已显示的页面不重置分页、图片测量或滚动内容。
            if (isPageEntry && !forceRefresh) {
                if (this.isAtomicRefreshing && this._profileRefreshUserId === userId) return false;
                if (this._profileRefreshedAt && Date.now() - this._profileRefreshedAt < 60000) {
                    this.fetchFollowCounts();
                    return true;
                }
                forceRefresh = true;
            }
            this._profileRefreshUserId = userId;
            this._profileLoadedUserId = userId;
            const token = (this.pendingRefreshToken || 0) + 1;
            this.pendingRefreshToken = token;
            this.isAtomicRefreshing = true;
            // 粉丝数可以晚到，不能阻塞头部及列表的展示。
            this.fetchFollowCounts({ forceRefresh });
            const tab = this.currentTab;
            const favoriteReadCurrent = tab === 'favorites' ? captureFavoriteRead() : () => true;
            const portfolioRevision = this._portfolioRevision;
            const isCurrent = () => !this._profileUnloaded && userId === getOpenid() && token === this.pendingRefreshToken;
            if (tab === 'posts' && !preservePagedPosts) {
                // 刷新后，旧的分页结果不能再写入当前列表。
                this.postsRequestToken += 1;
                this.isLoading = false;
                this.postsLoadError = false;
            }

            const isInitialLoad = !this.hasInitialSnapshot;
            if (isInitialLoad) {
                this.setData({ isLoading: true });
            }

            try {
                console.log('【profile】⚡ 开始原子刷新:', { reason, forceRefresh, tab: this.currentTab, token });
                let snapshot;
                if (preservePagedPosts) {
                    // 已翻页的普通返回只更新资料，避免改变 offset 分页边界及滚动内容。
                    const header = await this.fetchProfileHeaderSnapshot({ forceRefresh });
                    snapshot = { userInfo: header.userInfo, updates: {
                        userInfo: header.userInfo, growthStats: header.growthStats,
                        appBackgroundResolvedUrl: header.appBackgroundResolvedUrl,
                        appBackgroundMode: header.appBackgroundMode
                    } };
                } else {
                    snapshot = await this.buildAtomicSnapshot({ tab, forceRefresh });
                }

                if (!isCurrent() || !favoriteReadCurrent()) {
                    return false;
                }

                await this.syncAtomicUserSession(snapshot.userInfo);

                if (!isCurrent() || !favoriteReadCurrent()) {
                    return false;
                }

                // 个人资料和时间轴可照常刷新，书架保留读请求之后发生的修改。
                if (tab === 'portfolio' && (portfolioRevision !== this._portfolioRevision || portfolioChangesPending())) {
                    delete snapshot.updates.portfolioList;
                }
                this.setData(snapshot.updates);
                this._profileRefreshedAt = Date.now();
                this._hasFirstShow = true;
                return true;
            } catch (error) {
                if (error.code === 'FAVORITE_STALE' || !favoriteReadCurrent()) return false;
                if (!isCurrent()) {
                    return false;
                }

                console.error('【profile】❌ 原子刷新失败:', reason, error);
                if (tab === 'posts' && !preservePagedPosts) this.postsLoadError = true;

                if (isInitialLoad) {
                    const storedUserInfo = uni.getStorageSync('userInfo');
                    const storedUserId = storedUserInfo && (storedUserInfo._openid || storedUserInfo.openid);
                    if (storedUserInfo && storedUserId === userId) {
                        const nextUser = this.normalizeProfileUserInfo(storedUserInfo);
                        await this.syncAtomicUserSession(nextUser);
                        if (isCurrent()) {
                            this.setData({
                                userInfo: nextUser,
                                followerCount: this.followerCount || 0,
                                growthStats: extractGrowthStats(nextUser),
                                appBackgroundResolvedUrl: nextUser.appBackgroundUrl || '',
                                appBackgroundMode: nextUser.appBackgroundMode || '',
                                hasInitialSnapshot: true,
                                isLoading: false
                            });
                        }
                    } else {
                        this.setData({
                            hasInitialSnapshot: true,
                            isLoading: false
                        });
                        uni.showToast({ title: '获取数据失败', icon: 'none' });
                    }
                } else {
                    uni.showToast({ title: '刷新失败', icon: 'none' });
                }

                return false;
            } finally {
                if (isCurrent()) {
                    this.isAtomicRefreshing = false;
                    if (!preservePagedPosts) this.isLoading = false;
                    if (!this.hasInitialSnapshot && !this.isLoading) {
                        this.hasInitialSnapshot = true;
                    }
                }
            }
        },

        refreshProfileData: function () {
            this.refreshProfileAtomically({ reason: 'refresh', forceRefresh: true }).catch(() => {});
        },

        // 强制刷新数据
        forceRefresh: function () {
            return this.refreshProfileAtomically({ reason: 'force', forceRefresh: true });
        },

        checkLoginAndFetchData: function () {
            this.ensureGlobalEventBindings();
            const state = getAppState();
            const userInfo = state.userInfo;
            const currentOpenid = getOpenid() || (userInfo && (userInfo._openid || userInfo.openid));
            const loginProcessCompleted = !!state._loginProcessCompleted;

            if (this._profileLoadedUserId && this._profileLoadedUserId !== currentOpenid) {
                this.showCachedProfile();
            }

            if (currentOpenid && state.openid !== currentOpenid) {
                patchAppState({ openid: currentOpenid });
            }

            console.log('🔍 [profile] 检查登录状态:', {
                hasUserInfo: !!userInfo,
                hasOpenid: !!currentOpenid,
                loginProcessCompleted: loginProcessCompleted
            });

            if (userInfo && currentOpenid) {
                this.showCachedProfile();
                this.setData({ isViewingSelf: true });
                return this.refreshProfileAtomically({ reason: 'initial', forceRefresh: false }).catch(() => {});
            } else if (loginProcessCompleted) {
                if (this._profileLoadedUserId) {
                    this.resetProfileView();
                    this._profileLoadedUserId = '';
                }
                // 登录流程已完成但没有用户信息，说明用户未登录
                this.setData({
                    isLoading: false
                });
                console.log('⚠️ [profile] 登录流程已完成但无用户信息，用户未登录');
                // 移除登录提示，让用户自然进入登录流程
            } else {
                // 登录流程未完成，等待登录流程完成
                console.log('⏳ [profile] 登录流程未完成，等待中...');
                this.waitForLoginProcess();
            }
        },

        // 等待登录流程完成
        waitForLoginProcess: function () {
            this.clearLoginWaitTimers();
            this._loginWaitInterval = setInterval(() => {
                const loginProcessCompleted = !!getAppState()._loginProcessCompleted;

                if (loginProcessCompleted) {
                    this.clearLoginWaitTimers();
                    console.log('✅ [profile] 登录流程已完成，重新检查登录状态');
                    this.checkLoginAndFetchData();
                }
            }, 100); // 每100ms检查一次

            // 设置超时，避免无限等待
            this._loginWaitTimeout = setTimeout(() => {
                this.clearLoginWaitTimers();
                console.log('⚠️ [profile] 等待登录流程超时，继续执行');
                this.checkLoginAndFetchData();
            }, 5000); // 5秒超时
        },

        // 新增：使用缓存封装的资料拉取，显著降低头像/签名首屏等待
        fetchUserProfileFast: function () {
            const headerVersion = this._profileHeaderVersion || 0;
            const userId = getOpenid();
            return getMyInfo(this)
                .then((user) => {
                    if (this._profileUnloaded || headerVersion !== (this._profileHeaderVersion || 0) || userId !== getOpenid()) return;
                    console.log('【profile】获取到的用户数据:', user);
                    console.log('【profile】growthCounts数据:', user?.growthCounts);
                    const nextUser = this.normalizeProfileUserInfo(user);
                    this.appBackgroundResolvedUrl = (nextUser && nextUser.appBackgroundUrl) || '';
                    this.appBackgroundMode = (nextUser && nextUser.appBackgroundMode) || '';
                    this.setData({ userInfo: nextUser || {}, isLoading: false });
                    // 立即更新成长统计
                    this.updateGrowthStats();
                })
                .catch((err) => {
                    if (this._profileUnloaded || headerVersion !== (this._profileHeaderVersion || 0) || userId !== getOpenid()) return;
                    // 新头像已直接显示时，刷新失败也不能退回旧资料或 cloud:// 图片地址。
                    if (headerVersion > 0) { this.setData({ isLoading: false }); return; }
                    console.error('获取用户资料失败（缓存封装）:', err);
                    this.setData({ isLoading: false });
                    const storedUserInfo = uni.getStorageSync('userInfo');
                    if (storedUserInfo && (storedUserInfo._openid || storedUserInfo.openid) === userId) {
                        storedUserInfo.appBackgroundMode = normalizeAppBackgroundMode(storedUserInfo.appBackgroundMode, storedUserInfo.appBackgroundUrl);
                        if (storedUserInfo.birthday) storedUserInfo.age = this.calculateAge(storedUserInfo.birthday);
                        this.appBackgroundResolvedUrl = storedUserInfo.appBackgroundUrl || '';
                        this.appBackgroundMode = storedUserInfo.appBackgroundMode || '';
                        this.setData({ userInfo: storedUserInfo });
                    } else {
                        uni.showToast({ title: '获取数据失败', icon: 'none' });
                    }
                });
        },


        loadMyPosts: async function (cb, forceRefresh = false) {
            if (this.isLoading || this.isAtomicRefreshing || this._profileUnloaded) return;
            const userId = getOpenid();
            const { page, PAGE_SIZE } = this;
            const token = ++this.postsRequestToken;
            this.setData({ isLoading: true, postsLoadError: false });

            try {
                const posts = await getMyPosts({
                    page,
                    pageSize: PAGE_SIZE,
                    originalOnly: false,
                    context: this,
                    forceRefresh
                });
                if (this._profileUnloaded || userId !== getOpenid() || token !== this.postsRequestToken) return;

                const formattedPosts = this.formatPostsForDisplay(posts, this.userInfo || {}, this.getCurrentProfileOpenid());
                const existingIds = new Set(this.myPosts.map(post => post._id));
                const myPosts = page === 0
                    ? formattedPosts
                    : this.myPosts.concat(formattedPosts.filter(post => post._id && !existingIds.has(post._id)));
                this.setData({
                    myPosts,
                    page: page + 1,
                    hasMore: posts.length === PAGE_SIZE
                });
                this.updateGrowthStats(myPosts);
                return posts;
            } catch (error) {
                if (this._profileUnloaded || userId !== getOpenid() || token !== this.postsRequestToken) return;
                this.postsLoadError = true;
                console.error('[profile] load posts failed:', error);
                uni.showToast({ title: '加载失败，请重试', icon: 'none' });
            } finally {
                if (!this._profileUnloaded && userId === getOpenid() && token === this.postsRequestToken) this.setData({ isLoading: false });
                if (typeof cb === 'function') cb();
            }
        },

        updateGrowthStats(postList = this.myPosts) {
            try {
                // 使用工具函数提取成长统计（优先使用后端数据，否则前端计算）
                const growthStats = extractGrowthStats(this.userInfo, postList);
                console.log('【profile】使用工具函数计算成长统计:', growthStats);
                this.setData({ growthStats });
            } catch (e) {
                console.error('【profile】计算成长统计失败:', e);
                this.setData({ growthStats: { seed: 0, leaf: 0, flower: 0, peach: 0 } });
            }
        },

        // 根据生日计算年龄（使用工具函数）
        calculateAge: function (birthday) {
            return calculateAge(birthday);
        },

        // 格式化时间
        formatTime: function (dateString) {
            return formatRelativeTime(dateString);
        },

        // 点击帖子跳转详情
        navigateToPostDetail: function (postId) {
            // 支持直接传入postId或从事件中获取
            const id = typeof postId === 'string' ? postId : postId.currentTarget.dataset.id;
            uni.navigateTo({
                url: `/pages/post-detail/post-detail?id=${id}`
            });
        },


        // 格式化帖子时间
        formatPostTime: function (createTime) {
            if (!createTime) return '';
            const date = new Date(createTime);
            return `${date.getMonth() + 1}月${date.getDate()}日`;
        },

        // 更新时间轴数据
        updateTimelineData: function () {
            // 只显示诗歌类型的帖子
            const poemPosts = this.myPosts.filter(post => post.isPoem === true);
            this.setData({
                timelinePosts: poemPosts,
                timelineGroups: groupPostsByMonthUtil(poemPosts)
            });
        },

        // 切换月份折叠状态
        // 更新折叠状态（由TimelineView组件调用）
        updateCollapsedMonths: function (newCollapsed) {
            this.setData({
                collapsedMonths: newCollapsed
            });
        },

        // 独立加载时间轴数据
        loadTimelineData: function () {
            console.log('【profile】开始加载时间轴数据');
            this.setData({
                timelineLoading: true,
                timelineError: false
            });

            const currentOpenid = getOpenid();

            if (!currentOpenid) {
                console.error('【profile】时间轴加载失败：无法获取用户openid');
                this.setData({
                    timelineLoading: false,
                    timelineError: true
                });
                return;
            }

            fetchTimelineData(this.$tcb, { openid: currentOpenid, formatTimeFn: this.formatTime })
                .then(({ posts, groups }) => {
                    this.setData({
                        timelinePosts: posts,
                        timelineGroups: groups,
                        timelineLoading: false,
                        timelineError: false
                    });
                })
                .catch((err) => {
                    console.error('【profile】时间轴数据加载失败:', err);
                    this.setData({
                        timelineLoading: false,
                        timelineError: true
                    });
                });
        },

        // 删除帖子
        onDelete: function (event) {
            const postId = event.currentTarget.dataset.postid;
            const index = event.currentTarget.dataset.index;

            console.log('【profile】onDelete调用:', { postId, index, event: event.currentTarget.dataset });

            if (!postId) {
                console.error('【profile】onDelete: postId未定义');
                uni.showToast({
                    title: '删除失败：帖子ID未找到',
                    icon: 'none'
                });
                return;
            }

            this.setData({
                showDeleteModal: true,
                deletePostId: postId,
                deletePostIndex: index
            });
        },

        // 隐藏删除弹窗
        hideDeleteModal: function () {
            this.setData({
                showDeleteModal: false,
                deletePostId: '',
                deletePostIndex: -1
            });
        },

        // 删除面板的“仅自己可见”只执行隐藏，已隐藏的帖子不反向公开。
        hidePostFromDelete: function () {
            const postId = this.deletePostId;
            const index = this.myPosts.findIndex(post => post._id === postId);
            const post = this.myPosts[index];
            this.hideDeleteModal();
            if (!post || post.isHidden) return;
            return this.handleToggleVisibility({ postId, index, isHidden: false });
        },

        // 确认删除帖子
        confirmDelete: function () {
            console.log('【profile】confirmDelete调用开始');
            console.log('【profile】this对象:', this);
            console.log('【profile】this.data:', this.data);
            console.log('【profile】this.$data:', this.$data);

            // 使用最安全的方式获取数据
            const postId = (this && this.data && this.data.deletePostId) ||
                          (this && this.$data && this.$data.deletePostId) ||
                          (this && this.deletePostId);
            const index = (this && this.data && this.data.deletePostIndex) ||
                         (this && this.$data && this.$data.deletePostIndex) ||
                         (this && this.deletePostIndex);

            console.log('【profile】最终获取的数据:', { postId, index });

            if (!postId) {
                console.error('【profile】deletePostId未定义');
                uni.showToast({
                    title: '删除失败：帖子ID未找到',
                    icon: 'none'
                });
                this.hideDeleteModal();
                return;
            }

            this.hideDeleteModal();
            this.deletePost(postId, index);
        },

        // 保存到草稿箱
        saveToDraft: function () {
            console.log('【profile】saveToDraft调用开始');

            // 使用最安全的方式获取数据
            const postId = (this && this.data && this.data.deletePostId) ||
                          (this && this.$data && this.$data.deletePostId) ||
                          (this && this.deletePostId);
            const index = (this && this.data && this.data.deletePostIndex) ||
                         (this && this.$data && this.$data.deletePostIndex) ||
                         (this && this.deletePostIndex);

            console.log('【profile】saveToDraft最终获取的数据:', { postId, index });

            if (!postId) {
                console.error('【profile】saveToDraft: deletePostId未定义');
                uni.showToast({
                    title: '保存失败：帖子ID未找到',
                    icon: 'none'
                });
                this.hideDeleteModal();
                return;
            }

            this.hideDeleteModal();
            this.saveToDraftBox(postId, index);
        },

        // 直接删除帖子
        deletePost: function (postId, index) {
            const that = this;
            uni.showLoading({
                title: '删除中...'
            });

            deletePostApi(postId, this)
                .then(() => {
                    uni.showToast({
                        title: '删除成功'
                    });
                    const newList = that.myPosts.filter((post) => post._id !== postId);
                    that.setData({
                        myPosts: newList
                    });
                    notifyPortfolioUpdated({
                        source: 'profile:delete-post',
                        postId: postId
                    });
                    // 新增：删除成功后设置首页需要刷新标记
                    try {
                        uni.setStorageSync('shouldRefreshIndex', true);
                        uni.setStorageSync('shouldRefreshProfile', true);
                    } catch (e) {
                        console.log('CatchClause', e);
                        console.log('CatchClause', e);
                    }
                })
                .catch((err) => {
                    console.error('【profile】删除帖子失败:', err);
                    uni.showToast({
                        title: err.message || '删除失败',
                        icon: 'none'
                    });
                })
                .finally(() => {
                    uni.hideLoading();
                });
        },

        // 保存到草稿箱（使用API封装）
        saveToDraftBox: function (postId, index) {
            const that = this;
            uni.showLoading({
                title: '保存中...'
            });

            getPostDetail(postId, this).then((result) => {
                const post = result.post;
                if (post) {
                    const draftData = {
                        title: post.title || '',
                        content: post.content || '',
                        imageList: post.imageUrls
                            ? post.imageUrls.map((url) => ({
                                  previewUrl: url,
                                  compressedPath: url,
                                  originalPath: url,
                                  needCompression: false
                              }))
                            : [],
                        publishMode: post.isPoem ? 'poem' : 'normal',
                        isOriginal: post.isOriginal || false,
                        selectedTags: post.tags || [],
                        customTag: '',
                        author: post.author || '',
                        saveTime: new Date()
                    };

                    // 保存到草稿箱（使用API封装）
                    return saveDraft(draftData, this);
                } else {
                    uni.hideLoading();
                    uni.showToast({
                        title: '获取帖子信息失败',
                        icon: 'none'
                    });
                    return Promise.reject('获取帖子信息失败');
                }
            }).then(() => {
                uni.hideLoading();
                uni.showToast({
                    title: '已保存到草稿箱',
                    icon: 'success'
                });
                // 删除原帖子
                that.deletePost(postId, index);
            }).catch((err) => {
                uni.hideLoading();
                console.error('保存草稿失败:', err);
                uni.showToast({
                    title: '保存草稿失败',
                    icon: 'none'
                });
            });
        },

        updatePostCommentCount: function (postId, newCommentCount) {
            const postIndex = this.myPosts.findIndex((p) => p._id === postId);
            if (postIndex > -1) {
                this.setData({
                    [`myPosts[${postIndex}].commentCount`]: newCommentCount
                });
            }
        },

        // 图片预览
        handlePreview: function (event) {
            return previewImage(event);
        },

        // 阻止事件冒泡
        stopPropagation: function () {
            // 空函数，用于阻止事件冒泡
        },

        // 头像加载错误处理
        onAvatarError: function (e) {
            console.error('头像加载失败:', e);
            // 可以在这里设置默认头像
        },

        // 图片加载错误处理
        onImageError: function (e) {
            console.error('图片加载失败:', e.detail);
            const { src } = e.detail;
            console.error('失败的图片URL:', src);
            const { postindex, imgindex } = e.currentTarget.dataset;
            if (postindex !== undefined && imgindex !== undefined) {
                const post = this.myPosts[postindex];
                console.error('图片加载失败的上下文:', {
                    postId: post ? post._id : 'unknown',
                    postTitle: post ? post.title : 'unknown',
                    imageIndex: imgindex,
                    imageUrl: src
                });
            }
            // 不显示toast，避免频繁弹窗，但记录错误
            console.error('图片加载失败详情:', {
                error: e.detail,
                src: src,
                dataset: e.currentTarget.dataset
            });
        },

        // 测试图片URL有效性
        testImageUrls: function () {
            console.log('=== 开始测试图片URL有效性 ===');
            this.myPosts.forEach((post, index) => {
                console.log(`帖子${index + 1} (${post._id}):`);
                console.log('  - 标题:', post.title);
                console.log('  - 作者头像:', post.authorAvatar);
                console.log('  - 图片URLs:', post.imageUrls);
                console.log('  - 原图URLs:', post.originalImageUrls);
                if (post.imageUrls && post.imageUrls.length > 0) {
                    post.imageUrls.forEach((url, imgIndex) => {
                        console.log(`  - 图片${imgIndex + 1}:`, url);
                        // 检查URL格式
                        if (url && url.startsWith('http')) {
                            console.log(`    ✅ 格式正确 (HTTP URL)`);
                        } else if (url && url.startsWith('cloud://')) {
                            console.log(`    ⚠️ 格式为cloud:// (需要转换)`);
                        } else if (!url) {
                            console.log(`    ❌ URL为空`);
                        } else {
                            console.log(`    ? 未知格式: ${url}`);
                        }
                    });
                } else {
                    console.log('  - 无图片');
                }
                console.log('---');
            });
            console.log('=== 图片URL测试完成 ===');
        },

        // 切换侧边栏显示/隐藏（宽屏分栏模式下切换名片卡下方内联按钮区展开/收起）
        toggleSidebar: function () {
            if (this.isSplitDetailLayout && !this.isProfileSearchActive) {
                this.setData({
                    isInlineMenuExpanded: !this.isInlineMenuExpanded
                });
                return;
            }
            this.setData({
                isSidebarOpen: !this.isSidebarOpen
            });
        },


        navigateToFollowing: function () {
            uni.navigateTo({
                url: '/pages-user/following/following'
            });
        },

        navigateToFans: function () {
            uni.navigateTo({
                url: '/pages-user/fans/fans'
            });
        },

        // 跳转到编辑资料页面
        navigateToEditProfile: function () {
            uni.navigateTo({
                url: '/pages-user/profile-edit/profile-edit'
            });
        },

        // 主页背景管理菜单
        handleManageBackground: async function () {
            // 搜索态下易误触，禁用背景管理入口
            if (this.isProfileSearchActive) return;
            if (this.backgroundPreview) {
                uni.showToast({ title: '背景同步中', icon: 'none' });
                return;
            }
            const hasBackground = !!(this.appBackgroundResolvedUrl || (this.userInfo && this.userInfo.appBackgroundUrl));
            // 无背景图：直接进入图片选择（不弹窗）
            if (!hasBackground) {
                setTimeout(() => this.handleReplaceBackground(), 120);
                return;
            }
            // 有背景图：弹窗显示"更换背景"和"移除背景"
            const itemList = ['\u66f4\u6362\u80cc\u666f', '\u79fb\u9664\u80cc\u666f'];
            try {
                const { tapIndex } = await this.showBackgroundActionSheet(itemList);
                if (tapIndex === 0) {
                    setTimeout(() => this.handleReplaceBackground(), 120);
                    return;
                }
                if (tapIndex === 1) {
                    this.handleClearBackground();
                }
            } catch (err) {
                if (!err || err.errMsg !== 'showActionSheet:fail cancel') {
                    console.warn('[profile] background action sheet failed', err);
                }
            }
        },
        selectBackgroundMode: async function () {
            try {
                const { tapIndex } = await this.showBackgroundActionSheet([
                    '\u5168\u5c4f\u80cc\u666f',
                    '\u56fe\u7247\u80cc\u666f'
                ]);
                return tapIndex === 1 ? 'header' : 'full';
            } catch (err) {
                if (err && err.errMsg === 'showActionSheet:fail cancel') {
                    return '';
                }
                throw err;
            }
        },
        handleReplaceBackground: function () {
            const userId = getOpenid();
            if (!userId || this._profileUnloaded || this.backgroundPreview) return;
            uni.chooseImage({
                count: 1,
                sizeType: ['compressed'],
                sourceType: ['album', 'camera'],
                success: res => {
                    const path = res.tempFilePaths?.[0];
                    if (path) return this.saveProfileBackground(path, userId);
                }
            });
        },

        // 空路径代表已确认移除。预览只作用于本页，不把本地选图路径写入用户资料或全局缓存。
        saveProfileBackground: async function (path, userId) {
            if (!userId || userId !== getOpenid() || this._profileUnloaded || this.backgroundPreview) return;
            const token = (this._backgroundWriteToken || 0) + 1;
            this._backgroundWriteToken = token;
            const current = () => !this._profileUnloaded && this._backgroundWriteToken === token && getOpenid() === userId;
            this.backgroundPreview = { url: path };
            let fileID = '';
            const mode = path ? 'header' : '';
            try {
                if (path) {
                    // 压缩失败沿用原图，预览和其他页面操作不等待压缩或上传。
                    const filePath = await new Promise(resolve => {
                        try {
                            uni.compressImage({
                                src: path, quality: 60, width: 1080,
                                success: result => resolve(result.tempFilePath || path),
                                fail: () => resolve(path)
                            });
                        } catch (_) { resolve(path); }
                    });
                    if (!current()) return;
                    fileID = await uploadFile(
                        `user_backgrounds/${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`, filePath
                    );
                    if (!fileID) throw new Error('背景上传失败');
                }
                if (!current()) return;
                const data = fileID ? { appBackgroundUrl: fileID, appBackgroundMode: mode } : { clearAppBackground: true };
                const response = await cloudCall('updateUserProfile', data, { requireAuth: true, silent: true, pageTag: 'profile-background' });
                const result = response?.result || response;
                if (!result?.success) throw new Error(result?.message || '背景保存失败');
                if (!current()) return;

                // 资料已写入。旧的资料读取失效，仅同步背景，不重读整页或重置列表分页。
                invalidateMyInfo();
                this._profileHeaderVersion = (this._profileHeaderVersion || 0) + 1;
                this._appBackgroundRequestId = (this._appBackgroundRequestId || 0) + 1;
                this.pendingRefreshToken = (this.pendingRefreshToken || 0) + 1;
                this.isAtomicRefreshing = false;
                await updateCurrentUserAppBackground(fileID, { mode });
                if (!current()) return;
                const url = fileID ? getCachedAppBackgroundUrl() : '';
                this.appBackgroundResolvedUrl = url;
                this.appBackgroundMode = mode;
                this.userInfo = { ...this.userInfo, appBackgroundUrl: url || fileID, appBackgroundMode: mode };
                if (this._profilePageVisible !== false) {
                    uni.showToast({ title: fileID ? '背景已更新' : '背景已移除', icon: 'success' });
                }
            } catch (error) {
                if (current()) {
                    const message = path ? '背景更新失败，请重试' : '移除背景失败，请重试';
                    if (this._profilePageVisible === false) this._backgroundError = { userId, message };
                    else uni.showToast({ title: message, icon: 'none' });
                }
            } finally {
                if (this._backgroundWriteToken === token) this.backgroundPreview = null;
            }
        },
        handleClearBackground: async function () {
            const userId = getOpenid();
            if (!userId || this._profileUnloaded || this.backgroundPreview) return;
            const hasBackground = !!(this.appBackgroundResolvedUrl || (this.userInfo && this.userInfo.appBackgroundUrl));
            if (!hasBackground) {
                uni.showToast({ title: '当前没有背景图', icon: 'none' });
                return;
            }

            try {
                const { tapIndex } = await this.showBackgroundActionSheet([
                    { text: '移除背景', description: '确定要移除当前背景图吗？', danger: true }
                ]);
                if (tapIndex !== 0) return;
            } catch (err) {
                if (!err || err.errMsg !== 'showActionSheet:fail cancel') {
                    console.warn('[profile] background confirmation failed', err);
                }
                return;
            }

            return this.saveProfileBackground('', userId);
        },
        goToSeriesCompose: function () {
            uni.navigateTo({ url: '/pages-publish/series-compose/series-compose' });
        },

        // 从菜单中处理组诗合成
        handleComposeSeries: function () {
            this.hideActionMenu();
            this.goToSeriesCompose();
        },

        // 跳转到收藏夹页面
        navigateToFavoriteFolders: function () {
            uni.navigateTo({
                url: '/pages-content/favorite-folders/favorite-folders'
            });
        },


        // 跳转到消息通知页面
        navigateToMessages: function () {
            uni.navigateTo({
                url: '/pages-tools/messages/messages'
            });
        },

        // 检查未读消息数量

        // fetch follow/fan counters for current user (使用API封装)
        fetchFollowCounts: async function ({ forceRefresh = false } = {}) {
            const userId = getOpenid();
            if (!userId || this._profileUnloaded) return;
            const token = (this._followerRequestToken || 0) + 1;
            this._followerRequestToken = token;
            try {
                const followerTotal = await getMyFollowerCount(this, { forceRefresh });
                if (this._profileUnloaded || userId !== getOpenid() || token !== this._followerRequestToken) return;
                if (typeof followerTotal === 'number' && followerTotal !== this.followerCount) {
                    this.setData({ followerCount: followerTotal });
                }
            } catch (_) {
                // 计数刷新失败保留已显示的缓存，不影响列表加载。
            }
        },

        // 新增：标签切换方法
        switchTab: function (e) {
            const tab = e.currentTarget.dataset.tab;
            console.log('【profile】切换到标签:', tab);

            // 如果点击的是收藏页且当前已经在收藏页，则跳转到收藏夹页面
            if (tab === 'favorites' && this.currentTab === 'favorites') {
                console.log('【profile】已在收藏页，跳转到收藏夹页面');
                this.navigateToFavoriteFolders();
                return;
            }

            // 如果点击的是作品集页且当前已经在作品集页，则跳转到作品集管理页面
            if (tab === 'portfolio' && this.currentTab === 'portfolio') {
                console.log('【profile】已在作品集页，跳转到作品集管理页面');
                this.navigateToPortfolio();
                return;
            }

            if (tab === this.currentTab) {
                return;
            } // 如果是当前标签，不做任何操作

            this.setData({
                currentTab: tab
            });
            if (tab === 'favorites' && this.favoriteList.length === 0) {
                // 首次加载收藏数据
                this.loadFavorites();
            } else if (tab === 'portfolio') {
                // 切换到作品集标签页时加载作品集数据
                const forcePortfolio = !!this._portfolioDirty;
                this._portfolioDirty = false;
                this.loadPortfolios(null, forcePortfolio);
                // 同时加载时间轴数据
                if (this.timelinePosts.length === 0 && !this.timelineLoading) {
                    this.loadTimelineData();
                }
            }
        },

        // 新增：加载收藏列表
        loadFavorites: function (cb) {
            if (this.favoriteLoading) return;
            const current = captureFavoriteRead();
            const token = (this.favoriteRequestToken || 0) + 1;
            this.favoriteRequestToken = token;
            const active = () => current() && token === this.favoriteRequestToken;

            const { favoritePage, PAGE_SIZE } = this;
            console.log('【profile】请求收藏分页参数:', {
                favoritePage,
                PAGE_SIZE,
                skip: favoritePage * PAGE_SIZE,
                limit: PAGE_SIZE
            });
            this.setData({
                favoriteLoading: true
            });
            // 使用统一缓存封装我的收藏，仅在收藏变更事件时失效
            try {
                return getMyFavorites({ page: favoritePage, pageSize: PAGE_SIZE, context: this })
                    .then((favorites) => {
                        if (!active()) return;
                        (favorites || []).forEach((favorite) => {
                            if (favorite.favoriteTime) favorite.formattedFavoriteTime = this.formatTime(favorite.favoriteTime);
                            if (favorite.imageUrls && favorite.imageUrls.length > 0) favorite.imageStyle = `height: 0; padding-bottom: 75%;`;
                        });
                        // 处理分页数据，避免重复
                        const newFavoriteList = favoritePage === 0 ? favorites : (() => {
                            const existingIds = new Set(this.favoriteList.map(p => p.favoriteId || p._id));
                            const uniqueNewList = (favorites || []).filter(p => p && !existingIds.has(p.favoriteId || p._id));
                            return this.favoriteList.concat(uniqueNewList);
                        })();
                        this.setData({
                            favoriteList: newFavoriteList,
                            favoritePage: favoritePage + 1,
                            favoriteHasMore: (favorites || []).length === PAGE_SIZE
                        });
                    })
                    .catch((err) => {
                        if (!active() || err.code === 'FAVORITE_STALE') return;
                        console.error('profile 获取收藏失败:', err);
                        uni.showToast({ title: '网络异常', icon: 'none' });
                    })
                    .finally(() => {
                        if (token !== this.favoriteRequestToken) return;
                        this.setData({ favoriteLoading: false });
                        if (typeof cb === 'function') cb();
                    });
            } catch (e) {}
        },

        // 新增：收藏项跳转到帖子详情
        navigateToFavoriteDetail: function (e) {
            const postId = e.currentTarget.dataset.id;
            uni.navigateTo({
                url: `/pages/post-detail/post-detail?id=${postId}`
            });
        },

        // 新增：返回上一页
        navigateBack: function () {
            uni.navigateBack();
        },

        // 新增：跳转到图片管理页面
        navigateToImageManager: function () {
            uni.navigateTo({
                url: '/pages-tools/image-manager/image-manager'
            });
        },


        // 跳转到反馈管理页面（管理员）
        navigateToFeedbackAdmin: function () {
            uni.navigateTo({
                url: '/pages-admin/feedback-list/feedback-list'
            });
        },

        // 显示退出登录底部确认面板
        showLogoutConfirm: function () {
            // 延迟显示面板，确保侧边栏关闭动画完成
            setTimeout(() => {
                this.isLogoutConfirmVisible = true;
            }, 100);
        },

        confirmLogout: function () {
            this.isLogoutConfirmVisible = false;
            this.performLogout();
        },

        // 执行退出登录
        performLogout: function () {
            console.log('🔍 [退出登录] 开始执行退出登录流程');
            this.postsRequestToken += 1;
            this.pendingRefreshToken += 1;

            // 先清空所有缓存（包含 me:favorites 等命名空间与 fileUrlCache）
            resetAllCachesOnAccountChange({}).then(() => {
                // 清除本地存储的用户信息
                uni.removeStorageSync('userInfo');
                uni.removeStorageSync('userOpenId');
                uni.removeStorageSync('openid');
                clearUserSession();
                clearCachedAdminFlag();

                // 清除当前页面的用户数据
                this.setData({
                    userInfo: null,
                    myPosts: [],
                    postsLoadError: false,
                    favoriteList: [],
                    isLoading: false,
                    isSidebarOpen: false
                });

                console.log('✅ [退出登录] 本地数据清除完成');

                // 重新初始化匿名openid，确保用户可以重新登录
                this.reinitializeAnonymousOpenid();

                // 显示退出成功提示
                uni.showToast({
                    title: '已退出登录',
                    icon: 'success',
                    duration: 1500
                });

                // 延迟跳转到登录页面
                setTimeout(() => {
                    uni.redirectTo({
                        url: '/pages/login/login'
                    });
                }, 1500);
            }).catch((error) => {
                console.error('❌ [退出登录] 退出登录失败:', error);
                uni.showToast({
                    title: '退出失败，请重试',
                    icon: 'none'
                });
            });
        },

        // 重新初始化匿名openid
        reinitializeAnonymousOpenid: function () {
            console.log('🔄 [退出登录] 重新初始化匿名openid');

            logout(this).then((loginRes) => {
                console.log('✅ [退出登录] 匿名openid初始化成功:', loginRes);

                // 获取openid
                let openid = null;
                if (loginRes.anonymousOpenid) {
                    openid = loginRes.anonymousOpenid;
                } else if (loginRes.result && loginRes.result.openid) {
                    openid = loginRes.result.openid;
                } else if (loginRes.openid) {
                    openid = loginRes.openid;
                } else if (loginRes.result && loginRes.result.uid) {
                    openid = loginRes.result.uid;
                }

                if (openid) {
                    patchAppState({ openid: openid });
                    console.log('✅ [退出登录] 匿名openid已设置:', openid);

                    // 缓存openid
                    uni.setStorageSync('userOpenId', openid);
                } else {
                    console.error('❌ [退出登录] 无法获取匿名openid');
                }
            }).catch((error) => {
                console.error('❌ [退出登录] 匿名openid初始化失败:', error);
                // 即使失败也不影响退出登录流程
            });
        },

        onAvatarLoad() {
            console.log('占位：函数 onAvatarLoad 未声明');
        },

        navigateToUserProfile(e) {
            navigateToUserProfile(e);
        },

        onTagClick() {
            console.log('占位：函数 onTagClick 未声明');
        },

        // === PostItem 组件事件处理方法 ===

        // 处理帖子操作菜单
        handlePostActionMenu(data) {
            this.setData({
                isActionMenuVisible: true,
                actionMenuData: {
                    postId: data.postId,
                    index: data.index,
                    isHidden: data.isHidden
                }
            });
        },

        // 判断单个帖子是否展开
        isPostExpanded(item) {
            const postId = item && item._id;
            return !!(postId && this.expandedPosts[postId]);
        },

        // 展开/收起当前帖子的完整内容
        handleTogglePostExpand(item) {
            const postId = item && item._id;
            if (!postId) {
                return;
            }
            this.expandedPosts[postId] = !this.expandedPosts[postId];
        },

        // 处理跳转用户主页
        handleNavigateToUser(data) {
            // 获取当前用户ID
            const currentUserId = getOpenid();
            // 直接调用 navigateToUserProfile，传入正确的参数格式
            navigateToUserProfile({
                userId: data.userId,
                authorName: data.authorName || '未知用户',
                isAnonymous: data.isAnonymous || false,
                currentUserId: currentUserId
            });
        },

        // 处理预览图片
        handlePreviewImage(data) {
            previewImage({
                current: data.src,
                urls: data.urls
            });
        },

        // 处理头像预览大图
        handleAvatarPreview(avatarUrl) {
            if (!avatarUrl) {
                uni.showToast({
                    title: '头像加载中',
                    icon: 'none'
                });
                return;
            }
            previewImage({
                current: avatarUrl,
                urls: [avatarUrl]
            }, {
                longPressActions: {
                    itemList: ['保存图像', '更改头像'],
                    success: (data = {}) => {
                        if (data.tapIndex === 0) {
                            this.savePreviewAvatarToAlbum(avatarUrl);
                            return;
                        }
                        if (data.tapIndex === 1) {
                            this.openChangeAvatarFromPreview();
                        }
                    }
                }
            });
        },

        async savePreviewAvatarToAlbum(avatarUrl) {
            try {
                uni.showLoading({ title: '保存中...', mask: true });
                await saveImageUrlToAlbum(avatarUrl);
                uni.hideLoading();
                uni.showToast({
                    title: '已保存到相册',
                    icon: 'success'
                });
            } catch (err) {
                uni.hideLoading();
                const errMsg = (err && (err.message || err.errMsg)) || '';
                if (errMsg.includes('cancel')) {
                    return;
                }
                uni.showToast({
                    title: errMsg.includes('未授权') ? '请先授权相册权限' : '保存失败，请重试',
                    icon: 'none'
                });
            }
        },

        openChangeAvatarFromPreview() {
            const navigate = () => {
                uni.navigateTo({
                    url: '/pages-user/profile-edit/profile-edit?action=changeAvatar'
                });
            };
            if (typeof uni.closePreviewImage === 'function') {
                uni.closePreviewImage({
                    complete: () => setTimeout(navigate, 120)
                });
                return;
            }
            navigate();
        },

        // 处理标签点击
        handleTagClick(data) {
            console.log('标签点击:', data.tag);
            // 可以跳转到标签搜索页面
            // uni.navigateTo({
            //     url: `/pages-tools/search/search?tag=${encodeURIComponent(data.tag)}`
            // });
        },

        handleFavoriteActionMenu(data) {
            const item = this.visibleFavoriteList[data.index];
            if (!item) return;
            this.favoriteActionTarget = { favoriteId: item.favoriteId, postId: item.postId || item._id, folderId: item.folderId };
        },
        handleFavoriteRemoved({ favoriteId }) {
            this.favoriteList = this.favoriteList.filter(item => item.favoriteId !== favoriteId);
        },

        // 打开作品集
        openPortfolio(portfolio = {}) {
            const folderId = portfolio.folderId || portfolio._id || '';
            const folderName = portfolio.folderName || portfolio.name || '';
            console.log('打开作品集:', { folderId, folderName, portfolio });
            if (!folderId) {
                uni.showToast({
                    title: '作品集信息缺失',
                    icon: 'none'
                });
                return;
            }
            uni.navigateTo({
                url: `/pages-content/portfolio-detail/portfolio-detail?folderId=${folderId}&folderName=${encodeURIComponent(folderName)}`,
                fail: (error) => {
                    console.error('打开作品集详情失败:', error);
                    uni.showToast({
                        title: '打开作品集失败',
                        icon: 'none'
                    });
                }
            });
        },

        // 跳转到作品集管理页面
        navigateToPortfolio() {
            uni.navigateTo({
                url: '/pages-content/portfolio/portfolio',
                fail: (error) => {
                    console.error('跳转作品集管理页面失败:', error);
                    uni.showToast({
                        title: '打开作品集失败',
                        icon: 'none'
                    });
                }
            });
        },

        // 加载作品集列表
        loadPortfolios(cb, forceRefresh = false) {
            const revision = this._portfolioRevision;
            const viewer = getOpenid();
            this.setData({ portfolioLoading: true });
            getPortfolioFolders({ context: this, forceRefresh })
                .then((folders) => {
                    if (viewer !== getOpenid()) return;
                    if (revision !== this._portfolioRevision || portfolioChangesPending()) {
                        this.portfolioLoading = false;
                        return;
                    }
                    this.setData({
                        portfolioList: folders,
                        portfolioLoading: false
                    });
                })
                .catch((error) => {
                    if (viewer !== getOpenid()) return;
                    console.error('加载作品集失败:', error);
                    uni.showToast({ title: '作品集加载失败', icon: 'none' });
                    this.setData({ portfolioLoading: false });
                })
                .finally(() => {
                    if (typeof cb === 'function') {
                        cb();
                    }
                });
        },

        // 分享到好友/群聊
        onShareAppMessage(res) {
            return getShareAppMessageConfig({
                title: 'poementer',
                path: '/pages/profile/profile'
            });
        },

        // 分享到朋友圈
        onShareTimeline() {
            return getShareTimelineConfig({
                title: 'poementer'
            });
        }

    }
};
</script>
<style>
/* pages/profile/profile.wxss */
.profile-page-root {
    position: relative;
    min-height: 100vh;
    background-color: var(--app-page-bg, #ffffff);
}

.profile-page-root--with-background {
    background-color: transparent;
}

.profile-bg-image {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 0;
    pointer-events: none;
}

.profile-bg-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(255, 255, 255, 0.1);
    z-index: 1;
    pointer-events: none;
}

[data-app-theme="dark"] .profile-bg-overlay {
    background: rgba(0, 0, 0, 0.36);
}

.profile-container {
    width: 100%;
    height: 100vh;
    position: relative;
    z-index: 2;
    background-color: var(--app-page-bg, #ffffff);
}

.profile-container--with-background {
    min-height: 100vh;
    height: auto;
    background-color: transparent;
}

.profile-scroll-container {
    width: 100%;
    height: 100%;
    background-color: var(--app-page-bg, #ffffff);
}

.profile-scroll-container--with-background {
    min-height: 100vh;
    height: auto;
    background-color: transparent;
}


.profile-main-content {
    width: 100%;
    /* height: 100vh; */
    background-color: var(--app-page-bg, #ffffff);
    /* overflow-y: auto; */
    padding-bottom: 220rpx; /* 为底部 fixed TabBar 留出足够空间 */
}

.profile-main-content--with-background {
    background-color: transparent;
    --app-post-discussion-quote-bg: transparent;
    --app-post-wrapper-margin: 0 24rpx 20rpx 24rpx;
    --app-post-wrapper-border: none;
    --app-post-wrapper-divider: none;
}

.profile-main-content--header-background {
    background-color: var(--app-page-bg, #ffffff);
}

.profile-main-content--search {
    min-height: 100vh;
}

[data-app-theme="dark"] .profile-main-content--with-background {
    --app-post-wrapper-divider: 1rpx solid rgba(255,255,255,0.10);
}

.profile-main-content--with-background .discussion-content .discussion-sentence-card {
    background: transparent !important;
}

.profile-main-content--with-background .profile-name-center,
.profile-main-content--with-background .profile-poemid,
.profile-main-content--with-background .profile-bio-center,
.profile-main-content--with-background .profile-followers,
.profile-main-content--with-background .growth-count,
.profile-main-content--with-background .edit-profile-btn text {
    text-shadow: 0 2rpx 12rpx rgba(255, 255, 255, 0.45);
}

.profile-hero-section {
    position: relative;
    overflow: hidden;
    background-color: var(--app-page-bg, #ffffff);
}

.profile-hero-section--with-background {
    min-height: 0;
    background-color: #0f0f0f;
}

.profile-main-content--search .profile-hero-section {
    transition: min-height 300ms ease;
}

.profile-main-content--search .profile-hero-section .profile-card-center {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    /* 搜索态把卡片整体下移到状态栏/灵动岛与小程序胶囊下方，避免头像和“取消”被遮挡 */
    padding: calc(var(--app-safe-area-top, 0px) + 12rpx) 0 0;
}

.profile-main-content--search .profile-tap-area {
    width: 100%;
    cursor: default;
}

.profile-hero-bg-image,
.profile-hero-bg-overlay {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    left: 0;
    pointer-events: none;
}

.profile-hero-bg-image {
    width: 100%;
    height: 100%;
    z-index: 0;
}

/* #ifdef H5 */
.profile-bg-image > div,
.profile-page-root .profile-hero-bg-image > div {
    background-position: center top !important;
}
/* #endif */

.profile-hero-bg-overlay {
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.16) 0%, rgba(0, 0, 0, 0.42) 100%);
    z-index: 1;
}

.profile-hero-section .profile-card-center {
    position: relative;
    z-index: 2;
}

.theme-toggle-btn {
    position: absolute;
    top: 28rpx;
    right: 28rpx;
    z-index: 6;
    width: 64rpx;
    height: 64rpx;
    border-radius: 50%;
    background: var(--app-elevated-bg, rgba(255, 255, 255, 0.92));
    border: 1rpx solid var(--app-border-color, rgba(0, 0, 0, 0.08));
    box-shadow: 0 8rpx 20rpx rgba(0, 0, 0, 0.12);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.2s ease, background-color 0.2s ease;
}

.theme-toggle-btn:active {
    transform: scale(0.94);
}

.theme-toggle-moon {
    position: relative;
    width: 34rpx;
    height: 34rpx;
    border-radius: 50%;
    background: #222733;
}

.theme-toggle-moon::after {
    content: '';
    position: absolute;
    top: -3rpx;
    left: 10rpx;
    width: 34rpx;
    height: 34rpx;
    border-radius: 50%;
    background: var(--app-elevated-bg, #ffffff);
}

.theme-toggle-btn--dark {
    background: #242934;
    border-color: rgba(255, 255, 255, 0.14);
    box-shadow: 0 8rpx 24rpx rgba(0, 0, 0, 0.28);
}

.theme-toggle-btn--dark .theme-toggle-moon {
    background: #f1d17a;
}

.theme-toggle-btn--dark .theme-toggle-moon::after {
    background: #242934;
}

.profile-body-shell {
    width: 100%;
}

.profile-body-shell-cap {
    position: relative;
    height: 0;
    z-index: 2;
    pointer-events: none;
}

.profile-body-shell-cap::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 16rpx;
    transform: translateY(-14rpx);
    background-color: var(--app-page-bg, #ffffff);
    border-radius: 68rpx 68rpx 0 0;
}

.profile-body-shell--header-background {
    position: relative;
    background-color: var(--app-page-bg, #ffffff);
    margin-top: 0;
    border-radius: 0;
    padding-top: 0;
    overflow: visible;
    z-index: 2;
}

.profile-body-shell--search {
    min-height: calc(100vh - 220rpx);
    background: var(--app-page-bg, #ffffff);
}

.profile-search-results {
    padding: 12rpx 36rpx 220rpx;
}

.profile-search-result {
    display: flex;
    flex-direction: column;
    gap: 10rpx;
    padding: 26rpx 4rpx;
    border-bottom: 1rpx solid var(--app-border-color, rgba(0, 0, 0, 0.08));
}

.profile-search-result-type {
    color: var(--profile-meta-color, #888);
    font-size: 22rpx;
}

.profile-search-result-title {
    color: var(--profile-name-color, #222);
    font-size: 30rpx;
    font-weight: 600;
}

.profile-search-result-excerpt,
.profile-search-empty {
    color: var(--profile-meta-color, #888);
    font-size: 25rpx;
    line-height: 1.5;
}

.profile-search-empty {
    padding: 60rpx 0;
    text-align: center;
}

.profile-body-shell--header-background .tab-item {
    padding: 8rpx 10rpx 12rpx;
}

/* 点击头像附近空白区域触发背景上传/管理 */
.profile-tap-area {
    cursor: pointer;
}

.header {
    display: flex;
    align-items: center;
    padding: 20rpx 30rpx;
    background-color: var(--app-surface-bg, #fff);
    border-bottom: 1rpx solid var(--app-border-color, #eee);
    padding-top: calc(20rpx + var(--status-bar-height, 0px));
}

.menu-btn {
    width: 48rpx;
    height: 48rpx;
    padding: 10rpx;
    transition: opacity 0.2s ease;
}

.menu-btn:active {
    opacity: 0.7;
}

.header-title {
    flex: 1;
    text-align: center;
    font-size: 34rpx;
    font-weight: 500;
    margin-right: 68rpx; /* to balance the menu button */
}

/* Loading State */
.loading-container {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 400rpx;
    background-color: var(--app-surface-bg, #fff);
    border-radius: 16rpx;
    margin: 30rpx;
    box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.05);
}

.loading-text {
    font-size: 28rpx;
    color: var(--app-muted-text, #999);
}

/* User Profile Card */
.profile-card {
    margin: 30rpx;
    padding: 40rpx;
    background-color: var(--profile-empty-surface-bg, var(--app-surface-bg, #fff));
    border-radius: 16rpx;
    box-shadow: var(--profile-empty-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--profile-empty-surface-border, none);
    display: flex;
    align-items: flex-start;
    transition: box-shadow 0.2s ease;
}

.profile-card:active {
    box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.1);
}

.profile-avatar {
    margin-right: 30rpx;
}

.profile-avatar image {
    width: 120rpx;
    height: 120rpx;
    border-radius: 50%;
}

.profile-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0; /* 防止flex子元素溢出 */
}

.profile-name {
    font-size: 36rpx;
    font-weight: bold;
    color: #333;
    margin-bottom: 10rpx;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.profile-bio {
    font-size: 28rpx;
    color: #999;
    margin-bottom: 20rpx;
    line-height: 1.4;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
}

.profile-details {
    display: flex;
    flex-direction: column;
    gap: 8rpx;
}

.detail-item {
    font-size: 26rpx;
    color: #666;
    word-break: break-word;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* Tab Navigation */
.tab-navigation {
    position: relative;
    margin: 0 30rpx 20rpx 30rpx;
    display: flex;
    background: var(--profile-tab-nav-bg, #fff);
    border: 1rpx solid var(--profile-tab-nav-border, #fff);
    border-radius: 16rpx;
    overflow: hidden;
    box-shadow: var(--profile-tab-nav-shadow, none);
}

.tab-item {
    flex: 1;
    padding: 20rpx 10rpx;
    text-align: center;
    background: var(--profile-tab-item-bg, #fff);
    transition: all 0.3s ease;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
}

.profile-tab-indicator {
    position: absolute;
    bottom: 8rpx;
    transform: translateX(-50%);
    width: 200rpx;
    height: 6rpx;
    background: var(--profile-tab-indicator-color, #333);
    border-radius: 3rpx;
    pointer-events: none;
    transition: left 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}

.tab-item:active {
    background: var(--profile-tab-item-active-bg, #f5f5f5);
}

.tab-icon {
    width: 110rpx;
    height: 110rpx;
    filter: var(--profile-tab-icon-filter, grayscale(1) brightness(0.5));
    opacity: var(--profile-tab-icon-opacity, 0.7);
}

.tab-icon--writing {
    width: 76rpx;
    height: 76rpx;
    transform: translateY(0);
}

.tab-item.active .tab-icon {
    filter: var(--profile-tab-icon-active-filter, grayscale(0) brightness(1));
    opacity: var(--profile-tab-icon-active-opacity, 1);
}

/* My Posts Section */
.my-posts-section {
    margin: 0 0 30rpx 0;
}

/* Portfolio Section */
.portfolio-section {
    margin: 0 0 30rpx 0;
    padding-bottom: 220rpx;
}

/* Favorites Section */
.favorites-section {
    margin: 0 0 30rpx 0;
}

.profile-bottom-spacer {
    height: 200rpx;
    background-color: var(--app-page-bg, #ffffff);
}

.section-title {
    font-size: 32rpx;
    font-weight: bold;
    color: #333;
    margin-bottom: 20rpx;
    padding: 0 10rpx;
}

/* PostItem 组件样式已封装，此处已清理冗余样式 */


.visibility-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
    cursor: pointer;
    padding: 10rpx;
    margin-right: 20rpx;
}

.visibility-btn:active {
    transform: scale(0.9);
}

.visibility-icon {
    width: 100rpx;
    height: 100rpx;
}

.empty-tip {
    text-align: center;
    color: var(--profile-empty-text-color, #bbb);
    font-size: 28rpx;
    margin: 40rpx 0;
    padding: 60rpx 0;
    background-color: var(--profile-empty-surface-bg, #fff);
    border-radius: 16rpx;
    box-shadow: var(--profile-empty-surface-shadow, 0 4rpx 12rpx rgba(0, 0, 0, 0.05));
    border: var(--profile-empty-surface-border, none);
}

.series-entry {
    margin: 12rpx 24rpx 0 24rpx;
    display: flex;
    justify-content: flex-end;
}
.series-btn {
    background: #3b7cff;
    color: #fff;
    padding: 12rpx 28rpx;
    border-radius: 12rpx;
    font-size: 26rpx;
}

.author-info {
    display: flex;
    align-items: flex-start;
    /* margin-bottom: 15rpx;  // 移除多余的间距 */
}

.author-avatar {
    width: 60rpx;
    height: 60rpx;
    border-radius: 50%;
    margin-right: 15rpx;
    background-color: #f5f5f5;
}

.author-name {
    font-size: 28rpx;
    color: #333;
    font-weight: 500;
}

.profile-card-center {
    position: relative;
    margin: 0;
    padding: 40rpx 40rpx 20rpx 40rpx;
    background-color: transparent;
    border-radius: 0;
    box-shadow: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    overflow: visible;
}
.back-btn {
    position: absolute;
    top: 24rpx;
    left: 24rpx;
    width: 56rpx;
    height: 56rpx;
    z-index: 100;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.1);
    border-radius: 50%;
    font-size: 36rpx;
    color: #333;
    transition: background-color 0.2s ease;
}

.back-btn:active {
    background: rgba(0, 0, 0, 0.2);
}

/* 底部加载状态样式 */
.loading-footer {
    text-align: center;
    padding: 20rpx 0;
    color: var(--profile-loading-footer-color, #999);
    font-size: 14px;
}



/* Follow stats under bio */

.stat-divider {
    width: 1rpx;
    height: 36rpx;
    background-color: #eee;
}




.visibility-btn {
    margin-right: 20rpx;
    padding: 10rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
    cursor: pointer;
}

.visibility-btn:active {
    transform: scale(0.9);
}

.visibility-icon {
    width: 60rpx;
    height: 60rpx;
}

.hidden-tag {
    font-size: 22rpx;
    color: #ff6b6b;
    margin-left: 8rpx;
    padding: 2rpx 8rpx;
    border: 1rpx solid #ffadb0;
    border-radius: 6rpx;
}


/* 成长统计样式 */
.profile-growth-stats {
    position: absolute;
    top: 120rpx;
    right: 40rpx;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 18rpx;
}

.growth-item {
    display: flex;
    align-items: center;
    gap: 12rpx;
}

.growth-icon {
    width: 48rpx;
    height: 48rpx;
}

.growth-count {
    font-size: 30rpx;
    font-weight: 600;
    color: #333;
}

/* ========== 宽屏 / 平板 / 折叠屏个人主页适配 ========== */
.profile-page-root--wide-rail .profile-container {
    padding-left: var(--app-nav-rail-width, 0px);
    padding-right: var(--app-safe-area-right, 0px);
    box-sizing: border-box;
    height: auto;
    min-height: 100vh;
}

.profile-page-root--wide-rail .profile-main-content {
    padding-bottom: calc(40px + var(--app-safe-area-bottom, 0px));
}

.profile-page-root--wide-rail .profile-bottom-spacer {
    height: 24px;
}

.profile-page-root--wide .profile-main-content {
    max-width: 1180px;
    margin: 0 auto;
    padding-left: 20px;
    padding-right: 20px;
    box-sizing: border-box;
}

.profile-left-column {
    width: 100%;
}

.profile-page-root--split .profile-main-content:not(.profile-main-content--search) {
    display: flex;
    align-items: flex-start;
    gap: 20px;
    padding-top: calc(16px + var(--app-safe-area-top, 0px));
}

.profile-page-root--split .profile-main-content:not(.profile-main-content--search) .profile-left-column {
    flex: 0 0 408px;
    width: 408px;
    max-width: 46%;
    position: sticky;
    top: calc(16px + var(--app-safe-area-top, 0px));
    max-height: calc(100vh - 32px - var(--app-safe-area-top, 0px));
    overflow-y: auto;
    box-sizing: border-box;
    padding-bottom: 12px;
}

.profile-page-root--split .profile-main-content:not(.profile-main-content--search) .profile-hero-section {
    position: relative;
    border-radius: 18px;
    border: 1px solid var(--app-border-color, rgba(0, 0, 0, 0.08));
    box-shadow: var(--app-surface-shadow, 0 8px 24px rgba(0, 0, 0, 0.06));
}

.profile-left-lower {
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    gap: 12px;
    margin-top: 14px;
    width: 100%;
    box-sizing: border-box;
}

.profile-left-menu-slot {
    flex: 1 1 0;
    min-width: 0;
}

.tab-navigation--vertical {
    flex: 0 0 64px;
    width: 64px;
    margin: 0;
    position: relative;
    flex-direction: column;
    align-items: stretch;
    padding: 8px 0;
    border-radius: 16px;
    background: var(--app-elevated-bg, var(--app-surface-bg, #ffffff));
    border: 1px solid var(--app-border-color, rgba(0, 0, 0, 0.08));
    box-shadow: var(--app-surface-shadow, 0 4px 16px rgba(0, 0, 0, 0.05));
    box-sizing: border-box;
}

.tab-item--vertical {
    flex: 0 0 auto;
    height: 64px;
    padding: 0 4px;
    cursor: pointer;
    background: transparent;
}

.tab-item--vertical.active {
    background: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.04));
}

.profile-tab-indicator--vertical {
    left: auto;
    right: 3px;
    bottom: auto;
    width: 3px;
    height: 24px;
    transform: translateY(-50%);
    transition: top 0.28s cubic-bezier(0.4, 0, 0.2, 1);
}

.profile-page-root--split .profile-main-content:not(.profile-main-content--search) .profile-body-shell-cap {
    display: none;
}

.profile-page-root--split .profile-main-content:not(.profile-main-content--search) .profile-body-shell {
    flex: 1 1 0;
    min-width: 0;
    margin-top: 0;
    border-radius: 16px;
}

</style>
