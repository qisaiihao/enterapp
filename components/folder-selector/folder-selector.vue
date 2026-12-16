<template>
    <view>
        <!-- folder-selector-container -->
        <view class="folder-selector-container">
            <!-- components/folder-selector/folder-selector.wxml -->
            <AppActionSheet :visible="showClone && !showCreateModal" title="添加收藏" @cancel="hideModal" @select="createFolder">
                <template #default="{ select }">
                <view class="collection-sheet">
                    <view class="modal-body">
                        <view v-if="showWeeklyCandidate" class="folder-item weekly-candidate" @tap="addWeeklyCandidate">
                            <view class="folder-icon">
                                <image class="folder-default-icon-img" src="/static/images/newicons/collection.png" mode="aspectFit" />
                            </view>
                            <view class="folder-info">
                                <view class="folder-name">周刊候选</view>
                                <view class="folder-count">仅自己可见 · 发布新周刊后清空</view>
                            </view>
                            <view class="recent-tag">管理员</view>
                        </view>
                        <!-- 加载状态 -->
                        <view v-if="isLoading" class="loading-container">
                            <view class="loading-text">加载中...</view>
                        </view>

                        <!-- 收藏夹列表 -->
                        <view v-else-if="folders.length > 0" class="folders-list">
                            <view class="folder-item-wrapper" v-for="(item, index) in folders" :key="index">
                                <!-- 左滑操作按钮 -->
                                <view class="swipe-actions" :class="{ 'swipe-actions-show': item.isSwipeOpen }">
                                    <view class="action-btn delete-btn" @tap.stop="deleteFolder" :data-folderid="item._id" :data-index="index">
                                        <text>删除</text>
                                    </view>
                                </view>

                                <!-- 收藏夹内容 -->
                                <view class="folder-item"
                                      :class="{ 'selected': selectedFolderId === item._id, 'swipe-open': item.isSwipeOpen }"
                                      :data-folder-id="item._id"
                                      @tap="selectFolder"
                                      @touchstart="onTouchStart"
                                      @touchmove="onTouchMove"
                                      @touchend="onTouchEnd"
                                      :data-index="index">
                                    <view class="folder-icon">
                                        <image v-if="item.coverUrl" class="folder-cover-image" :src="item.coverUrl" mode="aspectFill"></image>
                                        <image v-else class="folder-default-icon-img" src="/static/images/newicons/collection.png" mode="aspectFit"></image>
                                    </view>

                                    <view class="folder-info">
                                        <view class="folder-name">{{ item.name }}</view>
                                        <view class="folder-count">{{ ((item.itemCount !== undefined && item.itemCount !== null) ? item.itemCount : item.postCount) === 0 ? '空空如也~' : (((item.itemCount !== undefined && item.itemCount !== null) ? item.itemCount : item.postCount) || 0) + '个内容' }}</view>
                                    </view>

                                    <view class="folder-meta">
                                        <view v-if="item.isRecent" class="recent-tag">最近使用</view>
                                        <view class="create-time">创建于{{ formatDate(item.createTime) }}</view>
                                    </view>
                                </view>
                            </view>
                        </view>

                        <!-- 空状态 -->
                        <view v-else-if="!showWeeklyCandidate" class="empty-state">
                            <image class="empty-icon-img" src="/static/images/newicons/collection.png" mode="aspectFit"></image>
                            <view class="empty-text">还没有收藏夹</view>
                            <view class="empty-subtext">先创建一个收藏夹吧</view>
                        </view>
                    </view>

                    <button class="collection-create" @tap="select('create')">创建收藏夹</button>
                </view>
                </template>
            </AppActionSheet>

            <!-- 创建收藏夹弹窗 -->
            <AppMotion :visible="showCreateModal" ref="createMotion" @dismiss="hideCreateModal" mask-class="collection-create-dialog" :mask-dark="appThemeMode === 'dark'" close-on-mask>
                <view class="collection-create-panel app-motion-panel" @tap.stop="trueFun">
                    <view class="collection-create-header">
                        <view class="collection-create-title">新建收藏夹</view>
                    </view>

                    <view class="collection-create-body" @touchmove.stop>
                        <view class="create-folder-form">
                            <view class="form-item">
                                <view class="form-label">收藏夹名称</view>
                                <input class="folder-name-input" placeholder="请输入收藏夹名称" :value="newFolderName" @input="onFolderNameInput" :focus="true" @tap.stop.prevent="trueFun" />
                            </view>

                            <view class="form-item">
                                <view class="form-label">收藏夹封面</view>
                                <view class="cover-upload-section">
                                    <view v-if="!newFolderCover" class="cover-upload-btn" @tap="chooseCoverImage">
                                        <image class="upload-icon-img" src="/static/images/newicons/image.png" mode="aspectFit"></image>
                                        <view class="upload-text">选择封面</view>
                                    </view>
                                    <view v-else class="cover-preview" @tap="chooseCoverImage">
                                        <image class="cover-image" :src="newFolderCover" mode="aspectFill"></image>
                                        <view class="cover-overlay">
                                            <view class="change-text">更换封面</view>
                                        </view>
                                    </view>
                                </view>
                            </view>
                        </view>
                    </view>

                    <view class="collection-create-footer">
                        <button class="collection-create-button create-cancel" @tap="$refs.createMotion.dismiss()">取消</button>
                        <button class="collection-create-button create-confirm" @tap="createNewFolder" :disabled="!newFolderName.trim()">创建</button>
                    </view>
                </view>
            </AppMotion>
        </view>

        <!-- 删除确认弹窗 -->
        <AppDialog :visible="showDeleteConfirm" title="确认删除" confirm-text="删除"
            :message="`确定要删除收藏夹“${deleteFolderInfo ? deleteFolderInfo.folder.name : ''}”吗？\n该夹内的收藏记录也会删除，其他收藏夹不受影响。`"
            :danger="true" :close-on-mask="true" @cancel="cancelDelete" @confirm="confirmDelete" />
    </view>
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';
import AppDialog from '@/components/overlay/AppDialog.vue';
import AppActionSheet from '@/components/overlay/AppActionSheet.vue';
// components/folder-selector/folder-selector.js
import { captureFavoriteRead } from '@/cache/favorites.js';
import { getFavoriteFolders, createFavoriteFolder, updateFavoriteFolder, deleteFavoriteFolder, addFavorite } from '@/api-cache/favorite-actions.js';
import { beginFavoriteChange } from '@/utils/favoriteInteraction.js';
import { getOpenid } from '@/utils/app-state.js';
import { hasCachedAdminAccess } from '@/utils/admin.js';
import { setWeeklyCandidate } from '@/api-cache/weekly-candidates.js';
import { cloudCall } from '../../utils/cloudCall.js';
import { readFileAsBase64 } from '../../utils/fileReader.js';
export default {
    components: { AppMotion, AppDialog, AppActionSheet },
    data() {
        return {
            folders: [],
            isLoading: true,
            showCreateModal: false,
            newFolderName: '',
            newFolderCover: '',
            showClone: false,
            selectedFolderId: '',
            isDeletingFolder: false,
            // 触摸相关
            touchStartX: 0,
            touchCurrentX: 0,
            touchStartY: 0,
            touchCurrentY: 0,
            isSwipeMode: false,
            // 删除确认弹窗
            showDeleteConfirm: false,
            deleteFolderInfo: null
        };
    },
    emits: ['hide'],
    props: {
        show: {
            type: Boolean,
            default: false
        },
        postId: {
            type: String,
            default: ''
        }
    },

    computed: {
        showWeeklyCandidate() {
            return this.showClone && !!this.postId && hasCachedAdminAccess(getOpenid());
        }
    },
    mounted() {
        this._favoriteFolderListener = event => {
            if (event.userId === getOpenid() && this.show) this.loadFolders().catch(() => {});
        };
        uni.$on('favorite-changed', this._favoriteFolderListener);
    },
    beforeUnmount() {
        this._folderRequest = (this._folderRequest || 0) + 1;
        uni.$off('favorite-changed', this._favoriteFolderListener);
    },
    watch: {
        show: {
            handler: function (newVal, oldVal) {
                this.showClone = newVal;
                if (newVal) {
                    this.loadFolders().catch(() => {});
                }
            },
            immediate: true
        }
    },

    methods: {
        // 统一云函数调用方法
        callCloudFunction(name, data = {}, extraOptions = {}) {
            return cloudCall(name, data, Object.assign({ pageTag: 'folder-selector', context: this, requireAuth: true }, extraOptions));
        },

        // 触摸开始
        onTouchStart(e) {
            const touch = e.touches[0];
            this.touchStartX = touch.pageX || touch.clientX;
            this.touchStartY = touch.pageY || touch.clientY;
            this.touchCurrentX = this.touchStartX;
            this.touchCurrentY = this.touchStartY;
            this.isSwipeMode = false;
        },

        // 触摸移动
        onTouchMove(e) {
            const touch = e.touches[0];
            this.touchCurrentX = touch.pageX || touch.clientX;
            this.touchCurrentY = touch.pageY || touch.clientY;
            
            const deltaX = this.touchCurrentX - this.touchStartX;
            const deltaY = Math.abs(this.touchCurrentY - this.touchStartY);
            
            // 如果水平滑动距离大于垂直滑动距离，且向左滑动超过20px，则进入滑动模式
            if (Math.abs(deltaX) > deltaY && deltaX < -20) {
                this.isSwipeMode = true;
                e.preventDefault();
            }
        },

        // 触摸结束
        onTouchEnd(e) {
            const deltaX = this.touchCurrentX - this.touchStartX;
            const deltaY = Math.abs(this.touchCurrentY - this.touchStartY);
            
            // 如果水平滑动距离大于垂直滑动距离
            if (Math.abs(deltaX) > deltaY) {
                if (deltaX < -30) {
                    // 向左滑动超过30px，显示操作按钮
                    const index = parseInt(e.currentTarget.dataset.index);
                    this.openSwipeActions(index);
                } else {
                    // 滑动距离不够，关闭所有滑动操作
                    this.closeAllSwipeActions();
                }
            }
        },

        // 打开滑动操作
        openSwipeActions(index) {
            const updatedFolders = this.folders.map((folder, i) => {
                if (i === index) {
                    return { ...folder, isSwipeOpen: true };
                } else {
                    return { ...folder, isSwipeOpen: false };
                }
            });
            this.folders = updatedFolders;
        },

        // 关闭所有滑动操作
        closeAllSwipeActions() {
            const updatedFolders = this.folders.map(folder => ({
                ...folder,
                isSwipeOpen: false
            }));
            this.folders = updatedFolders;
        },

        // 删除收藏夹
        deleteFolder(e) {
            const folderId = e.currentTarget.dataset.folderid;
            const index = e.currentTarget.dataset.index;
            const folder = this.folders[index];
            // 显示自定义确认弹窗
            this.setData({
                showDeleteConfirm: true,
                deleteFolderInfo: {
                    folderId: folderId,
                    index: index,
                    folder: folder
                }
            });
        },

        // 确认删除
        confirmDelete() {
            if (this.isDeletingFolder || !this.deleteFolderInfo) return;
            this.isDeletingFolder = true;
            const { folderId, index, folder } = this.deleteFolderInfo;
            return deleteFavoriteFolder(folderId, this).then((res) => {
                console.log('删除收藏夹云函数返回:', res);
                if (res.success) {
                    // 从列表中移除
                    this.folders = this.folders.filter(item => item._id !== folderId);
                    // 关闭滑动操作
                    this.closeAllSwipeActions();
                    // 关闭确认弹窗
                    this.setData({
                        showDeleteConfirm: false,
                        deleteFolderInfo: null
                    });
                    uni.showToast({
                        title: '删除成功',
                        icon: 'success'
                    });
                } else {
                    console.error('删除失败，云函数返回:', res);
                    uni.showToast({
                        title: '删除失败',
                        icon: 'none'
                    });
                }
            }).catch((err) => {
                if (err.code === 'FAVORITE_STALE') return;
                console.error('删除收藏夹失败:', err);
                uni.showToast({
                    title: '删除失败',
                    icon: 'none'
                });
            }).finally(() => { this.isDeletingFolder = false; });
        },

        // 取消删除
        cancelDelete() {
            this.setData({
                showDeleteConfirm: false,
                deleteFolderInfo: null
            });
        },
        // 加载收藏夹列表
        loadFolders() {
            if (this._folderTask && this._folderTask.current()) return this._folderTask.promise;
            const current = captureFavoriteRead(undefined, 'folders');
            const request = (this._folderRequest || 0) + 1;
            this._folderRequest = request;
            this.isLoading = true;
            const promise = getFavoriteFolders(this).then(folders => {
                if (request !== this._folderRequest || !current()) return;
                this.folders = folders.map(folder => ({ ...folder, isSwipeOpen: false }));
                this.favoriteRefreshDirty = false;
            }).catch(error => {
                if (request !== this._folderRequest) return;
                if (error.code === 'FAVORITE_STALE') { this.favoriteRefreshDirty = true; return; }
                uni.showToast({ title: error.message || '加载收藏夹失败', icon: 'none' });
                throw error;
            }).finally(() => {
                if (request === this._folderRequest) {
                    this._folderTask = null;
                    this.isLoading = false;
                }
            });
            this._folderTask = { current, promise };
            return promise;
        },

        async addWeeklyCandidate() {
            if (!this.showWeeklyCandidate || !this.showClone) return;
            const postId = this.postId;
            this.hideModal();
            try {
                const result = await setWeeklyCandidate(postId, true, this);
                if (result) uni.showToast({ title: result.changed ? '已加入周刊候选' : '已在周刊候选中', icon: 'none' });
            } catch (error) {
                if (error.code !== 'FAVORITE_STALE') uni.showToast({ title: error.message || '加入候选失败，请重试', icon: 'none' });
            }
        },

        // 选择收藏夹并直接收藏
        selectFolder: function (e) {
            if (!this.showClone) return;
            const folderId = e.currentTarget.dataset.folderId;
            const postId = this.postId;
            
            console.log('直接收藏，postId:', postId, 'folderId:', folderId);
            
            if (!postId) {
                console.error('postId 为空，无法收藏');
                uni.showToast({
                    title: '参数错误：帖子ID为空',
                    icon: 'none'
                });
                return;
            }
            
            const openid = this.$requireOpenid && this.$requireOpenid();
            if (!openid) {
                return;
            }
            
            const change = beginFavoriteChange('add', { postId, folderId });
            if (!change) return;
            this.hideModal();
            return addFavorite(postId, folderId, this).then(() => {
                if (change.canNotify()) uni.showToast({ title: '收藏成功', icon: 'success' });
            }).catch(error => {
                if (!change.canNotify() || error.code === 'FAVORITE_STALE') return;
                uni.showToast({ title: error.message || '收藏失败，请重试', icon: 'none' });
            }).finally(change.finish);
        },

        // 显示创建收藏夹弹窗
        createFolder: function () {
            this.setData({
                showCreateModal: true,
                newFolderName: ''
            });
        },

        // 隐藏创建收藏夹弹窗
        hideCreateModal: function () {
            if (this.$refs?.createMotion?.rendered) {
                this.$refs.createMotion.dismiss(this.hideCreateModal);
                return;
            }
            this.setData({
                showCreateModal: false,
                newFolderName: ''
            });
        },

        // 输入收藏夹名称
        onFolderNameInput: function (e) {
            const value = e.detail.value;
            this.setData({
                newFolderName: value
            });
        },

        // 创建收藏夹
        createNewFolder: function () {
            const folderName = this.newFolderName.trim();
            if (!folderName) {
                uni.showToast({
                    title: '请输入收藏夹名称',
                    icon: 'none'
                });
                return;
            }

            // 实时更新按钮状态
            this.setData({
                newFolderName: folderName
            });
            const openid = this.$requireOpenid && this.$requireOpenid();
            if (!openid) {
                return;
            }
            // 先上传封面图片（如果有的话）
            this.uploadCoverImage().then((coverUrl) => {
                uni.showLoading({
                    title: '创建中...'
                });
                
                createFavoriteFolder(folderName, coverUrl, this).then((res) => {
                    uni.hideLoading();

                    // 更详细的返回结果检查
                    if (res) {
                        if (res.success) {
                            uni.showToast({
                                title: '创建成功',
                                duration: 2000
                            });
                            this.setData({
                                showCreateModal: false,
                                newFolderName: '',
                                newFolderCover: ''
                            });
                        } else {
                            console.error('组件创建收藏夹业务失败:', res);
                            uni.showToast({
                                title: res.message || '创建失败',
                                icon: 'none',
                                duration: 3000
                            });
                        }
                    } else {
                        console.error('组件创建收藏夹返回格式异常:', res);
                        uni.showToast({
                            title: '创建失败：返回格式错误',
                            icon: 'none',
                            duration: 3000
                        });
                    }
                }).catch((err) => {
                if (err.code === 'FAVORITE_STALE') return;
                    uni.hideLoading();
                    console.error('组件创建收藏夹云函数调用失败:', err);
                    uni.showToast({
                        title: '创建失败: ' + (err.errMsg || '网络错误'),
                        icon: 'none',
                        duration: 3000
                    });
                });
            }).catch((err) => {
                if (err.code === 'FAVORITE_STALE') return;
                console.error('上传封面图片失败:', err);
                uni.showToast({
                    title: '上传封面失败',
                    icon: 'none'
                });
            });
        },

        // 隐藏弹窗
        hideModal: function () {
            console.log('=== 点击关闭按钮，开始隐藏弹窗 ===');
            console.log('当前状态：', {
                show: this.show,
                showCreateModal: this.showCreateModal
            });
            this.showClone = false;
            this.showCreateModal = false;
            this.newFolderName = '';

            console.log('=== 弹窗已隐藏，状态已重置 ===');
            this.$emit('hide');
        },

        trueFun() {
            console.log('占位：函数 true 未声明');
        },

        // 格式化日期
        formatDate(dateString) {
            if (!dateString) return '';
            const date = new Date(dateString);
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        },

        // 选择封面图片
        chooseCoverImage() {
            uni.chooseImage({
                count: 1,
                sizeType: ['compressed'],
                sourceType: ['album', 'camera'],
                success: (res) => {
                    const tempFilePath = res.tempFilePaths[0];
                    console.log('选择的封面图片:', tempFilePath);
                    this.setData({
                        newFolderCover: tempFilePath
                    });
                },
                fail: (err) => {
                    console.error('选择图片失败:', err);
                    uni.showToast({
                        title: '选择图片失败',
                        icon: 'none'
                    });
                }
            });
        },

        // 上传封面图片
        uploadCoverImage() {
            return new Promise((resolve, reject) => {
                if (!this.newFolderCover) {
                    resolve(null);
                    return;
                }

                const timestamp = new Date().getTime();
                const cloudPath = `folder_covers/${timestamp}_cover.jpg`;
                
                uni.showLoading({
                    title: '上传封面中...'
                });

                readFileAsBase64(this.newFolderCover).then((base64) => {
                    this.callCloudFunction('upload', {
                        cloudPath: cloudPath,
                        fileContent: base64
                    }).then((uploadRes) => {
                        uni.hideLoading();
                        console.log('上传云函数返回结果:', uploadRes);

                        if (uploadRes && uploadRes.result && uploadRes.result.success) {
                            console.log('封面图片上传成功:', uploadRes.result.fileID);
                            resolve(uploadRes.result.fileID);
                        } else {
                            reject(new Error('上传失败'));
                        }
                    }).catch((err) => {
                if (err.code === 'FAVORITE_STALE') return;
                        uni.hideLoading();
                        console.error('上传封面图片失败:', err);
                        reject(err);
                    });
                }).catch((err) => {
                if (err.code === 'FAVORITE_STALE') return;
                    uni.hideLoading();
                    console.error('读取图片文件失败:', err);
                    reject(new Error('读取图片失败'));
                });
            });
        }
    }
};
</script>
<style>
/* components/folder-selector/folder-selector.wxss */

/* 组件容器 */
.folder-selector-container {
    position: relative;
}

.modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.1);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    z-index: 1000;
}

.modal-content {
    background: #ffffff;
    border-top-left-radius: 30rpx;
    border-top-right-radius: 30rpx;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    margin: 0;
    width: 100%;
    max-width: none;
    max-height: 60vh;
    min-height: 40vh;
    display: flex;
    flex-direction: column;
    animation: slideUp 0.3s ease;
}

.modal-header {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20rpx 40rpx;
    border-bottom: none;
    position: relative;
}

.modal-title {
    font-size: 32rpx;
    font-weight: 500;
    color: #000000;
    text-align: center;
}

.close-btn {
    font-size: 48rpx;
    color: #999;
    line-height: 1;
    cursor: pointer;
    position: absolute;
    right: 40rpx;
    top: 50%;
    transform: translateY(-50%);
}

.create-btn {
    font-size: 26rpx;
    font-weight: normal;
    color: #989090;
    cursor: pointer;
    position: absolute;
    right: 40rpx;
    top: 50%;
    transform: translateY(-50%);
    padding: 20rpx;
}

.modal-body {
    flex: 1;
    padding: 20rpx 0;
    max-height: 60vh;
    overflow-y: auto;
}

.loading-container {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 200rpx;
}

.loading-text {
    color: #999;
    font-size: 28rpx;
}

.folders-list {
    padding: 0 40rpx;
    display: flex;
    flex-direction: column;
    gap: 20rpx;
}

.folder-item {
    display: flex;
    align-items: center;
    padding: 20rpx 0;
    border-bottom: none;
    position: relative;
}

.folder-item:last-child {
    border-bottom: none;
}


.folder-icon {
    width: 88rpx;
    height: 88rpx;
    background: #FFFFFF;
    border-radius: 20rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 40rpx;
    margin-right: 20rpx;
    flex-shrink: 0;
    overflow: hidden;
}

.folder-cover-image {
    width: 100%;
    height: 100%;
    border-radius: 20rpx;
}

.folder-default-icon-img {
    width: 60rpx;
    height: 60rpx;
}

.folder-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8rpx;
}

.folder-name {
    font-size: 26rpx;
    color: #000000;
    font-weight: 500;
    margin-bottom: 0;
}

.folder-count {
    font-size: 22rpx;
    color: #989090;
    font-weight: 400;
}


.folder-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8rpx;
    position: absolute;
    right: 40rpx;
    top: 50%;
    transform: translateY(-50%);
}

.recent-tag {
    background: rgba(10, 10, 10, 0.2);
    border-radius: 10rpx;
    padding: 8rpx 16rpx;
    font-size: 20rpx;
    font-weight: 400;
    color: #FFFFFF;
    line-height: 1;
}

.create-time {
    font-size: 20rpx;
    font-weight: 400;
    color: #989090;
    line-height: 1;
}

.empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 200rpx;
    padding: 40rpx;
}

.empty-icon-img {
    width: 80rpx;
    height: 80rpx;
    margin-bottom: 16rpx;
    opacity: 0.5;
}

.empty-text {
    font-size: 28rpx;
    color: #666;
    margin-bottom: 8rpx;
}

.empty-subtext {
    font-size: 24rpx;
    color: #999;
}

.modal-footer {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    padding: 20rpx 40rpx calc(20rpx + env(safe-area-inset-bottom));
    border-top: none;
}

.modal-footer.create-footer {
    justify-content: center;
    gap: 30rpx;
}

.modal-btn {
    width: 132rpx;
    height: 52rpx;
    border-radius: 40rpx;
    font-size: 26rpx;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    z-index: 1001;
    margin-left: 0 !important;
    margin-right: 0 !important;
}

.secondary-btn {
    background: #e8e8e8;
    color: #989090;
    font-weight: normal;
    margin-left: auto !important;
    margin-right: 0 !important;
}

.outline-btn {
    background: #FFFFFF;
    color: #000000;
    border: 2rpx solid #000000 !important;
    font-weight: 400;
}

.outline-btn:disabled {
    background: #FFFFFF;
    color: #ccc;
    border: 2rpx solid #ccc !important;
}

.primary-btn {
    background: var(--app-control-accent-bg, #333333);
    color: var(--app-control-accent-text, #ffffff);
    border-radius: 44rpx;
    font-weight: 500;
    box-shadow: none;
    min-height: 88rpx;
    box-sizing: border-box;
}

.primary-btn:disabled {
    background: #ccc;
    color: #999;
}

/* 创建收藏夹弹窗样式 */
.create-modal {
    max-height: 90vh;
}

.create-modal .modal-body {
    min-height: 0;
    padding: 40rpx;
}

.create-folder-form {
    display: flex;
    flex-direction: column;
    gap: 30rpx;
}

.form-item {
    display: flex;
    flex-direction: column;
    gap: 16rpx;
}

.form-label {
    font-size: 28rpx;
    color: #333;
    font-weight: 500;
}

.cover-upload-section {
    display: flex;
    justify-content: center;
}

.cover-upload-btn {
    width: 200rpx;
    height: 200rpx;
    border: 2rpx dashed #ccc;
    border-radius: 20rpx;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: #f9f9f9;
    cursor: pointer;
}

.upload-icon-img {
    width: 60rpx;
    height: 60rpx;
    margin-bottom: 16rpx;
    opacity: 0.6;
}

.upload-text {
    font-size: 24rpx;
    color: #666;
}

.cover-preview {
    width: 200rpx;
    height: 200rpx;
    border-radius: 20rpx;
    overflow: hidden;
    position: relative;
    cursor: pointer;
}

.cover-image {
    width: 100%;
    height: 100%;
}

.cover-overlay {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity 0.3s ease;
}

.cover-preview:hover .cover-overlay {
    opacity: 1;
}

.change-text {
    color: white;
    font-size: 24rpx;
    font-weight: 500;
}

.folder-name-input {
    width: 100%;
    height: 80rpx;
    padding: 0 20rpx;
    border: 2rpx solid #e0e0e0;
    border-radius: 8rpx;
    font-size: 30rpx;
    box-sizing: border-box;
}

.folder-name-input:focus {
    border-color: var(--app-link-color, #333333);
    box-shadow: var(--app-control-focus-ring, 0 0 0 4rpx rgba(0, 0, 0, 0.08));
}

/* 滑入动画 */
@keyframes slideUp {
    from {
        transform: translateY(100%);
    }
    to {
        transform: translateY(0);
    }
}

/* 左滑删除样式 */
.folder-item-wrapper {
    position: relative;
    overflow: hidden;
}

/* 左滑操作按钮 */
.swipe-actions {
    position: absolute;
    top: 0;
    right: 0;
    height: 100%;
    display: flex;
    z-index: 1;
    transform: translateX(100%);
    transition: transform 0.3s ease;
    width: 150rpx;
}

.swipe-actions.swipe-actions-show {
    transform: translateX(0);
}

.action-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0 20rpx;
    color: #ffffff;
    font-size: 24rpx;
    min-width: 80rpx;
    flex: 1;
}

.delete-btn {
    background-color: #cc9090;
}

/* 收藏夹项 */
.folder-item {
    position: relative;
    background-color: #ffffff;
    padding: 20rpx 0;
    border-bottom: none;
    display: flex;
    align-items: center;
    gap: 20rpx;
    z-index: 2;
    transition: transform 0.3s ease;
    position: relative;
}

.folder-item.swipe-open {
    transform: translateX(-150rpx);
}

/* 选择列表共用底部面板，创建表单共用居中弹窗样式。 */
.collection-sheet .modal-body { padding: 0; max-height: none; overflow: visible; }
.collection-sheet .folders-list { padding: 0; gap: 0; }
.collection-sheet .folder-item { min-height: 116rpx; padding: 26rpx 32rpx; box-sizing: border-box; border-bottom: 1px solid var(--overlay-divider); background: var(--overlay-bg); }
.collection-sheet .folder-name { font-size: 30rpx; color: var(--overlay-text); }
.collection-sheet .folder-count, .collection-sheet .create-time, .collection-sheet .loading-text, .collection-sheet .empty-subtext { color: var(--overlay-muted); }
.collection-sheet .empty-text { color: var(--overlay-text); }
.collection-sheet .folder-icon { background: transparent; }
.collection-sheet .folder-default-icon-img, .collection-sheet .empty-icon-img { filter: var(--app-icon-filter, none); }
.collection-sheet .recent-tag { background: var(--overlay-control-bg); color: var(--overlay-text); }
.collection-create { width: 100%; min-height: 116rpx; margin: 0; padding: 26rpx 32rpx; box-sizing: border-box; border-radius: 0; background: transparent; color: var(--overlay-text); font-size: 30rpx; line-height: 1.4; display: flex; align-items: center; justify-content: center; }
.collection-create::after { border: none; }
.collection-create:active, .collection-sheet .folder-item:active { opacity: 0.65; }
.primary-btn:active { opacity: 0.65; }

@media screen and (max-height: 500px) {
    .collection-sheet .folder-item,
    .collection-create {
        min-height: 88rpx;
        padding: 16rpx 28rpx;
    }
}
</style>

<style src="@/styles/collection-create-dialog.css"></style>
