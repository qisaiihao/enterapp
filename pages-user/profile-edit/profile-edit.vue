<template>
    <view class="profile-edit-page" :data-app-theme="appThemeMode" :style="appThemeVars">
        <!-- 滚动容器 -->
        <scroll-view class="container" scroll-y="true">
            <!-- 返回按钮在滚动容器内部 -->
            <view class="custom-back-btn" @tap="goBack">
                <image class="back-icon" src="/static/images/left_exit.png" mode="aspectFit"></image>
            </view>

            <!-- 头像区域 -->
            <view class="avatar-section">
                <view class="avatar-container" @tap="onChooseAvatar">
                    <image class="main-avatar" :src="mediaSrc(avatarPreviewSrc, 'avatar')" @load="mediaReady(avatarPreviewSrc)" @error="mediaError(avatarPreviewSrc)" mode="aspectFill"></image>
                </view>
            </view>

            <!-- 信息表单区域 -->
            <view class="form-section">
                <!-- 昵称 -->
                <view class="form-row">
                    <view class="form-label">
                        <text>昵称</text>
                    </view>
                    <view class="form-input">
                        <input class="input-field" type="text" placeholder="请输入昵称" :value="nickName" @input="onNicknameInput" />
                    </view>
                </view>

                <!-- POEM ID -->
                <view class="form-row">
                    <view class="form-label">
                        <text>POEM ID</text>
                    </view>
                    <view class="form-input poem-id-input">
                        <input class="input-field" type="text" placeholder="请输入POEM ID" :value="poemId" @input="onPoemIdInput" />
                    </view>
                    <text class="password-edit-link" role="button" @tap.stop="onEditPassword">修改密码</text>
                </view>

                <!-- 手机号（可修改） -->
                <!-- #ifndef MP-WEIXIN -->
                <view class="form-row phone-row" @tap="onEditPhoneNumber">
                    <view class="form-label">
                        <text>手机号</text>
                    </view>
                    <view class="form-input">
                        <input class="input-field" type="text" :value="formattedPhoneNumber" :disabled="true" />
                    </view>
                </view>
                <!-- #endif -->

                <!-- 地区 -->
                <view class="form-row">
                    <view class="form-label">
                        <text>地区</text>
                    </view>
                    <view class="form-input">
                        <input class="input-field" type="text" placeholder="如：广东" :value="region" @input="onRegionInput" />
                    </view>
                </view>

                <!-- 学校 -->
                <view class="form-row">
                    <view class="form-label">
                        <text>学校</text>
                    </view>
                    <view class="form-input">
                        <input class="input-field" type="text" placeholder="请输入学校" :value="school" @input="onSchoolInput" />
                    </view>
                </view>

                <!-- 生日 -->
                <view class="form-row">
                    <view class="form-label">
                        <text>生日</text>
                    </view>
                    <view class="form-input">
                        <picker mode="date" :value="birthday" start="1920-01-01" :end="endDate" @change="onBirthdayChange">
                            <view class="picker-display">
                                {{ birthday || '请选择生日' }}
                            </view>
                        </picker>
                    </view>
                </view>

                <view class="form-row">
                    <view class="form-label">
                        <text>成长统计</text>
                    </view>
                    <view class="form-input form-input--switch">
                        <text class="switch-label">显示在主页右上角</text>
                        <switch class="profile-option-switch" :checked="showGrowthStats" @change="onShowGrowthStatsChange" />
                    </view>
                </view>
            </view>

            <!-- 个性描述区域 -->
            <view class="personality-section">
                <text class="personality-title">假如用1~3句诗形容你，会是</text>
                <view class="poem-input-container">
                    <textarea class="poem-input" placeholder="请写下你的诗..." :value="bio" @input="onBioInput"></textarea>
                </view>
            </view>

            <!-- 签名区域 -->
            <view class="signature-section">
                <text class="signature-title">签个名吧~</text>
                <view class="signature-header">
                    <view class="signature-options">
                        <text class="signature-option-label">自动去白底</text>
                        <switch class="signature-option-switch" :checked="signaturePendingRemoveBg === null ? autoRemoveSignatureBg : signaturePendingRemoveBg" @change="onToggleSignatureBg" />
                    </view>
                    <button class="signature-upload-btn" aria-label="上传签名" :disabled="signatureBusy" @tap="onChooseSignature">
                        <image class="upload-icon" src="/pages-user/static/images/upload.png" mode="aspectFit"></image>
                    </button>
                    <button class="signature-adjust-btn" :disabled="signatureBusy || !signaturePreview" @tap="openSignatureAdjustment">签名调整</button>
                    <button v-if="signatureUrl || signatureTempPath" class="signature-remove-btn" :disabled="signatureBusy" @tap="onRemoveSignature">删除签名</button>
                </view>
                <button class="signature-container" :aria-label="signaturePreview ? '更换签名' : '选择签名图片'"
                    :disabled="signatureBusy" @tap="onChooseSignature">
                    <image v-if="mediaSrc(signaturePreview, 'optional')" class="signature-preview" :src="mediaSrc(signaturePreview, 'optional')" @load="mediaReady(signaturePreview)" @error="mediaError(signaturePreview)" mode="aspectFit" :show-menu-by-longpress="false"></image>
                </button>
                <canvas
                    id="signatureCanvas"
                    canvas-id="signatureCanvas"
                    :type="signatureCanvasType"
                    class="signature-canvas"
                    :style="{ width: signatureCanvasWidth + 'px', height: signatureCanvasHeight + 'px' }"
                ></canvas>
            </view>

            <!-- 为固定按钮留出空间 -->
            <view class="bottom-spacer"></view>
        </scroll-view>

        <!-- 保存按钮在滚动容器之外，固定在屏幕右下角 -->
        <view class="enter-key-btn" @tap="onSaveChanges" :class="{ disabled: isSaving || isProcessingSignature || signatureCandidate || !hasChanges }">
            <view class="ek-layer ek-border" :class="{ 'ek-border-inactive': !hasChanges }"></view>
            <view class="ek-layer ek-fill" :class="{ 'ek-fill-inactive': !hasChanges }">
                <text class="ek-text" :class="{ 'ek-text-inactive': !hasChanges }">enter ↵</text>
            </view>
        </view>

        <AppMotion mask-class="edit-password-modal" :visible="showEditPasswordModal" :busy="isUpdatingPassword"
            ref="passwordMotion" placement="sheet" @dismiss="closeEditPasswordModal">
            <view class="modal-mask" @tap="$refs.passwordMotion.dismiss()"></view>
            <view class="modal-content app-motion-panel" @tap.stop>
                <view class="modal-header">
                    <text class="modal-title">{{ hasPassword === false ? '设置密码' : '修改密码' }}</text>
                    <text class="modal-close" @tap="$refs.passwordMotion.dismiss()">×</text>
                </view>
                <view class="modal-body">
                    <text v-if="isCheckingPassword" class="modal-text">正在读取密码状态…</text>
                    <template v-else-if="hasPassword !== null">
                        <text class="modal-text">{{ hasPassword ? '验证原密码后设置新密码' : '设置后可使用 POEM ID、手机号或昵称和密码登录' }}</text>
                        <view v-if="hasPassword" class="input-wrapper">
                            <input class="input-field" type="text" :password="true" v-model="oldPassword"
                                :disabled="isUpdatingPassword" :maxlength="-1" placeholder="请输入原密码" />
                        </view>
                        <view class="input-wrapper">
                            <input class="input-field" type="text" :password="true" v-model="newPassword"
                                :disabled="isUpdatingPassword" :maxlength="32" placeholder="请输入新密码（6–32位）" />
                        </view>
                        <view class="input-wrapper">
                            <input class="input-field" type="text" :password="true" v-model="confirmPassword"
                                :disabled="isUpdatingPassword" :maxlength="32" placeholder="请再次输入新密码" />
                        </view>
                    </template>
                    <text v-if="passwordError" class="password-error">{{ passwordError }}</text>
                    <text v-if="!isCheckingPassword && hasPassword === null" class="password-edit-link" @tap="loadPasswordStatus">重新加载</text>
                </view>
                <view class="modal-footer">
                    <view class="modal-btn cancel-btn" @tap="$refs.passwordMotion.dismiss()">取消</view>
                    <view class="modal-btn confirm-btn" @tap="submitPasswordChange"
                        :class="{ disabled: isCheckingPassword || isUpdatingPassword || hasPassword === null }">
                        {{ isUpdatingPassword ? '保存中…' : (hasPassword === false ? '确认设置' : '确认修改') }}
                    </view>
                </view>
            </view>
        </AppMotion>

        <!-- 修改手机号弹窗 -->
        <AppMotion mask-class="edit-phone-modal" :visible="showEditPhoneModal" ref="phoneMotion" placement="sheet" @dismiss="closeEditPhoneModal">
            <view class="modal-mask" @tap="$refs.phoneMotion.dismiss()"></view>
            <view class="modal-content app-motion-panel">
                <view class="modal-header">
                    <text class="modal-title">修改手机号</text>
                    <text class="modal-close" @tap="$refs.phoneMotion.dismiss()">×</text>
                </view>
                <view class="modal-body">
                    <text class="modal-text">请输入新手机号并通过短信验证</text>

                    <!-- 新手机号输入 -->
                    <view class="input-wrapper phone-input-wrapper">
                        <input
                            class="input-field"
                            type="number"
                            placeholder="请输入新手机号"
                            v-model="newPhoneNumber"
                            maxlength="11"
                        />
                    </view>

                    <!-- 验证码输入 -->
                    <view class="code-wrapper">
                        <view class="input-wrapper code-input-wrapper">
                            <input
                                class="input-field"
                                type="number"
                                placeholder="请输入验证码"
                                v-model="smsCode"
                                maxlength="6"
                            />
                        </view>
                        <view
                            class="code-send-btn"
                            @tap="sendEditPhoneSmsCode"
                            :class="{ disabled: isSendingSms || smsCountdown > 0 || !newPhoneNumber }"
                        >
                            <text class="code-send-text">{{ smsCountdown > 0 ? `${smsCountdown}秒后重发` : (isSendingSms ? '发送中...' : '获取验证码') }}</text>
                        </view>
                    </view>
                </view>
                <view class="modal-footer">
                    <view class="modal-btn cancel-btn" @tap="$refs.phoneMotion.dismiss()" :style="cancelActionStyle('取消')">取消</view>
                    <view class="modal-btn confirm-btn" @tap="handleEditPhoneConfirm" :class="{ disabled: isVerifying || (!newPhoneNumber || !smsCode) }">
                        确认修改
                    </view>
                </view>
            </view>
        </AppMotion>

        <AppDialog :visible="!!signatureCandidate" title="签名预览" confirm-text="使用签名" cancel-text="取消"
            @confirm="confirmSignaturePreview" @cancel="cancelSignaturePreview">
            <view v-if="signatureCandidate" class="signature-confirm-content">
                <text class="signature-confirm-label">原图</text>
                <view class="signature-confirm-original">
                    <image class="signature-confirm-image" :src="signatureCandidate.originalPath" mode="aspectFit" />
                </view>
                <text class="signature-confirm-label">{{ signatureCandidate.removeBackground ? '去白底效果' : '保留背景' }}</text>
                <view class="signature-confirm-result">
                    <image :key="signatureCandidate.filePath" class="signature-confirm-image" :src="signatureCandidate.filePath"
                        mode="aspectFit" @error="onSignaturePreviewError" />
                </view>
                <text v-if="signatureCandidate.reason === 'failed'" class="signature-confirm-note">处理未成功，当前显示原图。你可以使用原图或取消后重新选择。</text>
                <text v-else-if="signatureCandidate.reason === 'unsupported-background'" class="signature-confirm-note">未能自动去除背景，当前保留原图效果。</text>
                <text class="signature-confirm-note">使用后，点击页面的 enter 保存上传。</text>
            </view>
        </AppDialog>

        <AppActionSheet :visible="showAvatarActionSheet" title="更换头像"
            :items="['上传自定义头像', '从默认头像中选择']" @cancel="closeAvatarActionSheet"
            @select="handleAvatarActionSheetSelect($event === 0 ? 'upload' : 'preset')" />

        <AppActionSheet :visible="showStickerPicker" title="选择默认头像" @cancel="closeStickerPicker" @select="selectDefaultAvatar">
            <template #default="{ select }">
            <view class="sticker-picker-panel">
                <view class="sticker-picker-grid">
                    <view
                        v-for="avatar in defaultAvatarOptions"
                        :key="avatar"
                        class="sticker-picker-item"
                        :class="{ 'sticker-picker-item--selected': isDefaultAvatarSelected(avatar) }"
                        @tap="select(avatar)"
                    >
                        <image class="sticker-picker-image" :src="mediaSrc(getDefaultAvatarOptionSrc(avatar), 'avatar')" @load="mediaReady(getDefaultAvatarOptionSrc(avatar))" @error="mediaError(getDefaultAvatarOptionSrc(avatar))" mode="aspectFill"></image>
                    </view>
                </view>
            </view>
            </template>
        </AppActionSheet>
    </view>
    <app-overlay-host />
</template>

<script>
import AppMotion from '@/components/overlay/AppMotion.vue';
import AppActionSheet from '@/components/overlay/AppActionSheet.vue';
import AppDialog from '@/components/overlay/AppDialog.vue';
import { cloudCall } from '../../utils/cloudCall.js';
import { uploadFile } from '../../utils/uploader.js';
import { checkContentSafe } from '../../utils/contentModeration.js';
import {
    STICKER_AVATAR_PATHS,
    isStickerAvatar,
    normalizeStickerAvatarPath,
    resolveStickerAvatarSource,
    resolveUserAvatar
} from '../../utils/defaultAvatar.js';
import { getCurrentPlatform } from '../../utils/platformDetector.js';
import { processSignatureFile } from '../../utils/signatureImage.js';
import { emitAvatarUpdated } from '@/utils/events.js';
import { getActiveAccountId, getAppState, setUserSession, waitForLoginReady } from '@/utils/app-state.js';
import { dismissCurrentOverlay } from '@/utils/appOverlay.js';
import { syncSavedProfileAvatar } from '@/utils/profileAvatarUpdate.js';
import { setProfileSignatureLayout } from '@/utils/signatureLayout.js';
import { invalidateMyInfo } from '@/api-cache/my.js';
import { invalidateMyProfile } from '@/api-cache/profile.js';
import { invalidateUserInfo } from '@/api-cache/user-profile.js';
import { invalidateWeeklyContent } from '@/api-cache/weekly.js';
import signatureCache from '@/cache/stores/signature.js';
import { resolveGrowthStatsVisibility, writeLocalGrowthStatsVisibility } from '@/utils/profileGrowthStatsVisibility.js';
// pages/profile-edit/profile-edit.js

export default {
    components: { AppMotion, AppActionSheet, AppDialog },
    data() {
        return {
            avatarUrl: '',
            nickName: '',
            birthday: '',
            bio: '',
            occupation: '',
            region: '',
            school: '',
            poemId: '',        // 新增：poemId字段
            phoneNumber: '',   // 手机号（只读显示）
            endDate: '',
            isSaving: false,
            isNavigating: false,
            isExitPromptVisible: false,
            tempAvatarPath: null,
            showAvatarActionSheet: false,
            showStickerPicker: false,
            defaultAvatarOptions: STICKER_AVATAR_PATHS,
            currentUserSeed: '',
            signatureUrl: '',
            signatureLayout: null,
            pendingSignatureLayout: null,
            signaturePreview: '',
            signatureTempPath: null,
            signatureOriginalPath: '',
            signatureCandidate: null,
            signaturePendingRemoveBg: null,
            isProcessingSignature: false,
            autoRemoveSignatureBg: true,
            showGrowthStats: false,
            signatureCanvasWidth: 1,
            signatureCanvasHeight: 1,
            signatureCanvasType: getCurrentPlatform() === 'mp-weixin' ? '2d' : undefined,
            signatureTaskId: 0,
            // 修改手机号相关
            showEditPhoneModal: false,
            newPhoneNumber: '',
            smsCode: '',
            isSendingSms: false,
            isVerifying: false,
            smsCountdown: 0,
            smsTimer: null,
            showEditPasswordModal: false,
            hasPassword: null,
            oldPassword: '',
            newPassword: '',
            confirmPassword: '',
            isCheckingPassword: false,
            isUpdatingPassword: false,
            passwordError: '',
            passwordRequestId: 0,
            passwordOwnerOpenid: '',
            // 原始数据用于对比
            originalData: {
                avatarUrl: '',
                nickName: '',
                birthday: '',
                bio: '',
                occupation: '',
                region: '',
                school: '',
                poemId: '',
                showGrowthStats: false,
                signatureUrl: ''
            }
        };
    },
    computed: {
        signatureBusy() {
            return this.isSaving || this.isProcessingSignature || !!this.signatureCandidate;
        },
        hasChanges() {
            // 检查是否有任何修改
            return (
                this.avatarUrl !== this.originalData.avatarUrl ||
                this.nickName !== this.originalData.nickName ||
                this.birthday !== this.originalData.birthday ||
                this.bio !== this.originalData.bio ||
                this.occupation !== this.originalData.occupation ||
                this.region !== this.originalData.region ||
                this.school !== this.originalData.school ||
                this.poemId !== this.originalData.poemId ||
                this.showGrowthStats !== this.originalData.showGrowthStats ||
                this.signatureUrl !== this.originalData.signatureUrl ||
                this.tempAvatarPath !== null ||
                this.signatureTempPath !== null
            );
        },
        // 格式化手机号显示（隐藏中间4位）
        formattedPhoneNumber() {
            if (!this.phoneNumber) {
                return '未绑定';
            }
            // 如果手机号长度是11位，显示为：138****5678
            if (this.phoneNumber.length === 11) {
                return this.phoneNumber.substring(0, 3) + '****' + this.phoneNumber.substring(7);
            }
            // 其他情况直接显示
            return this.phoneNumber;
        },
        avatarPreviewSrc() {
            return resolveUserAvatar(
                this.avatarUrl || this.tempAvatarPath || '',
                this.currentUserSeed || this.poemId || this.nickName || getActiveAccountId() || 'profile-edit-avatar'
            );
        }
    },
    async onLoad(options = {}) {
        this._profileDisposed = false;
        if (!getActiveAccountId()) await waitForLoginReady();
        if (this._profileDisposed) return;
        if (!getActiveAccountId()) {
            uni.showToast({ title: '请先登录', icon: 'none' });
            this.navigateBackSafely();
            return;
        }
        this.fetchUserProfile();
        const today = new Date();
        const formattedDate = today.getFullYear() + '-' + (today.getMonth() + 1).toString().padStart(2, '0') + '-' + today.getDate().toString().padStart(2, '0');
        this.setData({
            endDate: formattedDate
        });
        if (options && options.action === 'changeAvatar') {
            setTimeout(() => {
                if (!this._profileDisposed && !this.showAvatarActionSheet && !this.showStickerPicker) {
                    this.onChooseAvatar();
                }
            }, 180);
        }

        // H5端调试触摸事件
        // #ifdef H5
        console.log('【profile-edit】H5环境，触摸事件调试已禁用');
        // #endif
    },
    onUnload() {
        this._profileDisposed = true;
        this._passwordDisposed = true;
        this.passwordRequestId += 1;
        this.resetPasswordFields();
        this._signatureDisposed = true;
        this.signatureTaskId += 1;
        if (this.isProcessingSignature) uni.hideLoading();
        this.isProcessingSignature = false;
        this.signatureCandidate = null;
        this.signaturePendingRemoveBg = null;
        this._signatureVariants = null;
        this._signatureAcceptedVariants = null;
        this.isExitPromptVisible = false;
    },
    onBackPress(event = {}) {
        if (event.from === 'navigateBack' && this.isNavigating) return false;
        if (event.appOverlayHandled || dismissCurrentOverlay()) return true;
        if (this.isNavigating) return false;
        if (this.isSaving || this.isProcessingSignature) return true;
        if (this.hasChanges) {
            this.promptUnsavedExit();
            return true;
        }
        return false;
    },
    methods: {
        // 统一云函数调用方法
        callCloudFunction(name, data = {}, extraOptions = {}) {
            return cloudCall(name, data, Object.assign({ pageTag: 'profile-edit', context: this, requireAuth: true }, extraOptions));
        },

        fetchUserProfile: function () {
            const userId = getActiveAccountId();
            this._profileOwnerId = userId;
            return this.callCloudFunction('getMyProfileData', { onlyProfile: true }).then((res) => {
                    if (this._profileDisposed || userId !== getActiveAccountId()) return;
                    if (res.result && res.result.success && res.result.userInfo) {
                        const user = res.result.userInfo;
                        const profileOpenid = userId;
                        const showGrowthStats = resolveGrowthStatsVisibility(user, profileOpenid, { allowLocalFallback: true });
                        const original = {
                            avatarUrl: user.avatarUrl || '',
                            nickName: user.nickName || '',
                            birthday: user.birthday || '',
                            bio: user.bio || '',
                            occupation: user.occupation || '',
                            region: user.region || '',
                            school: user.school || '',
                            poemId: user.poemId || '',
                            showGrowthStats,
                            signatureUrl: user.signatureUrl || ''
                        };
                        // 换头像快捷入口可能比资料读取更快。只补齐未编辑字段，保留已选的本地图片。
                        const patch = {};
                        for (const [key, value] of Object.entries(original)) {
                            if (this[key] !== this.originalData[key]) continue;
                            if (key === 'avatarUrl' && this.tempAvatarPath) continue;
                            if (key === 'signatureUrl' && this.signatureTempPath) continue;
                            patch[key] = value;
                        }
                        if ('signatureUrl' in patch) patch.signaturePreview = patch.signatureUrl;
                        this.setData({
                            signatureLayout: user.signatureLayout || null,
                            ...patch, originalData: original, phoneNumber: user.phoneNumber || '',
                            currentUserSeed: profileOpenid || user.poemId || user.nickName || ''
                        });
                    } else {
                        console.error('【profile-edit】❌ 获取用户资料失败:', res.result?.code);
                        uni.showToast({
                            title: '加载失败',
                            icon: 'none'
                        });
                    }
                }).catch((err) => {
                    if (this._profileDisposed || userId !== getActiveAccountId()) return;
                    console.error('【profile-edit】❌ 获取用户资料异常:', err);
                    uni.showToast({
                        title: '加载失败',
                        icon: 'none'
                    });
                });
        },

        onChooseAvatar() {
            this.setData({
                showAvatarActionSheet: true
            });
        },

        closeAvatarActionSheet(callback) {
            this.setData({
                showAvatarActionSheet: false
            });
            if (typeof callback === 'function') {
                setTimeout(callback, 80);
            }
        },

        handleAvatarActionSheetSelect(action) {
            this.closeAvatarActionSheet(() => {
                if (action === 'upload') {
                    this.chooseCustomAvatar();
                    return;
                }
                this.openStickerPicker();
            });
        },

        chooseCustomAvatar() {
            console.log('🔍 [ProfileEdit] 开始选择自定义头像...');
            uni.chooseImage({
                count: 1,
                // 头像同时用于主页大图和全屏预览，选图阶段保留原图细节。
                sizeType: ['original'],
                sourceType: ['album', 'camera'],
                success: (res) => {
                    const originalPath = res.tempFilePaths[0];
                    console.log('🔍 [ProfileEdit] 选择头像成功，原始路径:', originalPath);
                    this.processAvatar(originalPath);
                },
                fail: (err) => {
                    if (err && err.errMsg && err.errMsg.includes('cancel')) {
                        return;
                    }
                    console.error('🔍 [ProfileEdit] 选择头像失败:', err);
                    uni.showToast({
                        title: '选择头像失败',
                        icon: 'none'
                    });
                }
            });
        },

        openStickerPicker() {
            this.setData({
                showAvatarActionSheet: false,
                showStickerPicker: true
            });
        },

        closeStickerPicker() {
            this.setData({
                showStickerPicker: false
            });
        },

        getDefaultAvatarOptionSrc(avatarPath) {
            return resolveStickerAvatarSource(avatarPath);
        },

        isDefaultAvatarSelected(avatarPath) {
            return normalizeStickerAvatarPath(this.avatarUrl) === normalizeStickerAvatarPath(avatarPath);
        },

        selectDefaultAvatar(avatarPath) {
            this.setData({
                avatarUrl: normalizeStickerAvatarPath(avatarPath),
                tempAvatarPath: null,
                showStickerPicker: false
            });

            uni.showToast({
                title: '默认头像已选择',
                icon: 'success',
                duration: 1500
            });
        },
        
        processAvatar(originalPath) {
            console.log('🔍 [ProfileEdit] 开始处理头像:', originalPath);

            // 简化处理：直接使用原图，参考注册页面的逻辑
            this.setData({
                avatarUrl: originalPath,
                tempAvatarPath: originalPath,
                showStickerPicker: false
            });

            uni.showToast({
                title: '头像已选择',
                icon: 'success',
                duration: 1500
            });
        },

        onChooseSignature() {
            if (this.isProcessingSignature || this.isSaving || this.signatureCandidate) {
                return;
            }
            const handleResult = (filePath) => {
                if (!filePath) {
                    uni.showToast({
                        title: '未选择图片',
                        icon: 'none'
                    });
                    return;
                }
                this.processSignatureImage(filePath);
            };
            const chooseMediaOptions = {
                count: 1,
                mediaType: ['image'],
                sizeType: ['original'],
                sourceType: ['album', 'camera'],
                success: (res) => {
                    const file = res.tempFiles && res.tempFiles[0];
                    handleResult(file && (file.tempFilePath || file.filePath));
                },
                fail: (err) => {
                    if (err && err.errMsg && err.errMsg.includes('cancel')) {
                        return;
                    }
                    uni.showToast({
                        title: '选择图片失败',
                        icon: 'none'
                    });
                }
            };
            if (uni.chooseMedia) {
                uni.chooseMedia(chooseMediaOptions);
            } else {
                uni.chooseImage({
                    count: 1,
                    sizeType: ['original'],
                    sourceType: ['album', 'camera'],
                    success: (res) => handleResult(res.tempFilePaths && res.tempFilePaths[0]),
                    fail: (err) => {
                        if (err && err.errMsg && err.errMsg.includes('cancel')) {
                            return;
                        }
                        uni.showToast({
                            title: '选择图片失败',
                            icon: 'none'
                        });
                    }
                });
            }
        },

        openSignatureAdjustment() {
            if (this.signatureBusy || this._checkingProfile || !this.signaturePreview) return;
            if (!this._profileOwnerId || this._profileOwnerId !== getActiveAccountId()) {
                uni.showToast({ title: '账号已切换，请重新打开资料页', icon: 'none' });
                return;
            }
            uni.navigateTo({ url: '/pages-user/signature-adjust/signature-adjust' });
        },

        async saveSignatureAdjustment(layout) {
            const owner = this._profileOwnerId;
            const current = () => !this._profileDisposed && owner && owner === getActiveAccountId();
            if (!current()) throw new Error('账号已切换，请重新打开资料页');
            if (this.signatureTempPath) {
                // 新图尚未审核上传，位置随图片一起提交。放弃编辑资料时两者一起丢弃。
                this.pendingSignatureLayout = layout;
                return;
            }
            const res = await this.callCloudFunction('updateUserProfile', { signatureLayout: layout });
            if (!current()) throw new Error('账号已切换，请重新打开资料页');
            if (!res.result?.success) throw new Error(res.result?.message || '签名位置保存失败');
            this.signatureLayout = layout;
            this.syncSavedSignature(owner, { signatureLayout: layout });
        },

        syncSavedSignature(owner, changes) {
            try {
                if (changes.signatureLayout) setProfileSignatureLayout(owner, changes.signatureLayout);
                const user = getAppState().userInfo;
                if (user) setUserSession({ ...user, ...changes }, owner);
                invalidateMyInfo();
                invalidateMyProfile();
                invalidateUserInfo(owner);
                invalidateWeeklyContent();
                signatureCache.clearUserSignature(owner);
                uni.setStorageSync('shouldRefreshProfile', true);
                if ('signatureUrl' in changes) uni.setStorageSync('shouldRefreshPoem', true);
            } catch (error) {
                console.warn('[profile-edit] 保存成功后的签名同步失败', error);
            }
        },

        onRemoveSignature() {
            if (this.isSaving || this.isProcessingSignature || this.signatureCandidate || this._signatureDisposed) return;
            if (!this.signatureUrl && !this.signatureTempPath) return;

            this.signatureTaskId += 1;
            this._signatureWorkSource = '';
            this._signatureVariants = null;
            this._signatureAcceptedVariants = null;
            this.setData({
                signatureUrl: '',
                signaturePreview: '',
                pendingSignatureLayout: null,
                signatureTempPath: null,
                signatureOriginalPath: ''
            });
        },

        processSignatureImage(filePath, removeBackground = this.autoRemoveSignatureBg) {
            if (!filePath || this.isSaving || this._signatureDisposed) return Promise.resolve();
            if (this._signatureWorkSource !== filePath) {
                this._signatureVariants = {};
                this._signatureWorkSource = filePath;
            }
            const taskId = ++this.signatureTaskId;
            const variant = removeBackground ? 'clean' : 'plain';
            const isCurrent = () => taskId === this.signatureTaskId;
            this.setData({ isProcessingSignature: true, signatureCandidate: null, signaturePendingRemoveBg: removeBackground });
            uni.showLoading({ title: '处理中...', mask: true });

            // 串行使用页面画布；过期结果不得覆盖新的图片/开关状态或关闭新任务的提示。
            this._signatureTask = Promise.resolve(this._signatureTask).catch(() => {}).then(async () => {
                if (!isCurrent()) return;
                try {
                    const cached = this._signatureVariants && this._signatureVariants[variant];
                    const result = cached || await processSignatureFile(filePath, { context: this, removeBackground, isCurrent });
                    if (!isCurrent()) return;
                    if (!this._signatureVariants) this._signatureVariants = {};
                    this._signatureVariants[variant] = result;
                    this.setData({
                        signatureCandidate: { ...result, originalPath: filePath, removeBackground }
                    });
                } catch (error) {
                    if (!isCurrent()) return;
                    console.warn('[signature] processing failed:', error);
                    this.setData({
                        signatureCandidate: { filePath, originalPath: filePath, removeBackground, changed: false, reason: 'failed' }
                    });
                } finally {
                    if (isCurrent()) {
                        this.setData({ isProcessingSignature: false });
                        uni.hideLoading();
                    }
                }
            });
            return this._signatureTask;
        },

        onToggleSignatureBg(e) {
            if (this.isSaving) return;
            const enabled = !!(e && e.detail && e.detail.value);
            // 始终从首次选择的原图生成两个版本，关闭/开启不会累计压缩和抠图。
            const source = this.signaturePendingRemoveBg !== null ? this._signatureWorkSource : this.signatureOriginalPath;
            if (source) return this.processSignatureImage(source, enabled);
            this.setData({ autoRemoveSignatureBg: enabled });
        },

        confirmSignaturePreview() {
            const candidate = this.signatureCandidate;
            if (!candidate || this.isProcessingSignature || this.isSaving || this._signatureDisposed) return;
            // 只有用户确认后，候选图才进入资料保存/审核/上传流程。
            this._signatureAcceptedVariants = this._signatureVariants;
            this.setData({
                signaturePreview: candidate.filePath,
                signatureTempPath: candidate.filePath,
                signatureUrl: '',
                signatureOriginalPath: candidate.originalPath,
                autoRemoveSignatureBg: candidate.removeBackground,
                signatureCandidate: null,
                signaturePendingRemoveBg: null
            });
        },

        cancelSignaturePreview() {
            this.signatureTaskId += 1;
            if (this.isProcessingSignature) uni.hideLoading();
            this._signatureWorkSource = this.signatureOriginalPath;
            this._signatureVariants = this._signatureAcceptedVariants;
            this.setData({ signatureCandidate: null, signaturePendingRemoveBg: null, isProcessingSignature: false });
        },

        onSignaturePreviewError() {
            if (!this.signatureCandidate) return;
            this.cancelSignaturePreview();
            uni.showToast({ title: '预览加载失败，请重新选择', icon: 'none' });
        },

        onNicknameInput(e) {
            this.setData({
                nickName: e.detail.value
            });
        },

        onBirthdayChange(e) {
            this.setData({
                birthday: e.detail.value
            });
        },

        onBioInput(e) {
            this.setData({
                bio: e.detail.value
            });
        },

        onOccupationInput(e) {
            this.setData({
                occupation: e.detail.value
            });
        },

        onRegionInput(e) {
            this.setData({
                region: e.detail.value
            });
        },

        onSchoolInput(e) {
            this.setData({
                school: e.detail.value
            });
        },

        onPoemIdInput(e) {
            this.setData({
                poemId: e.detail.value
            });
        },

        onShowGrowthStatsChange(e) {
            this.setData({
                showGrowthStats: e && e.detail ? e.detail.value === true : false
            });
        },


        navigateBackSafely() {
            this.isNavigating = true;
            try {
                uni.navigateBack();
            } catch (e) {
                this.isNavigating = false;
            }
        },

        promptUnsavedExit() {
            if (this.isExitPromptVisible || this.isSaving || this.isProcessingSignature || this.isNavigating) {
                return;
            }
            if (!this.hasChanges) {
                this.navigateBackSafely();
                return;
            }
            this.isExitPromptVisible = true;
            uni.showModal({
                title: '保存修改',
                content: '检测到你修改了个人资料，是否保存后再退出？',
                confirmText: '保存',
                cancelText: '不保存',
                success: (res) => {
                    this.isExitPromptVisible = false;
                    if (res && res.confirm) {
                        this.onSaveChanges();
                    } else if (res && res.cancel) {
                        this.navigateBackSafely();
                    }
                },
                fail: () => {
                    this.isExitPromptVisible = false;
                }
            });
        },

        goBack: function () {
            if (this.isSaving || this.isProcessingSignature || this.isNavigating) {
                return;
            }
            if (this.hasChanges) {
                this.promptUnsavedExit();
                return;
            }
            this.navigateBackSafely();
        },

        resetPasswordFields() {
            this.oldPassword = '';
            this.newPassword = '';
            this.confirmPassword = '';
            this.passwordError = '';
        },

        onEditPassword() {
            if (this.showEditPasswordModal || this._passwordDisposed) return;
            if (!getActiveAccountId() || (this._profileOwnerId && getActiveAccountId() !== this._profileOwnerId)) return;
            this.resetPasswordFields();
            this.hasPassword = null;
            this.passwordOwnerOpenid = getActiveAccountId();
            this.showEditPasswordModal = true;
            return this.loadPasswordStatus();
        },

        isPasswordRequestCurrent(requestId, openid) {
            return !this._passwordDisposed && this.showEditPasswordModal &&
                this.passwordRequestId === requestId && this.passwordOwnerOpenid === openid && getActiveAccountId() === openid;
        },

        async loadPasswordStatus() {
            if (!this.showEditPasswordModal || this.isCheckingPassword || this.isUpdatingPassword || this._passwordDisposed) return;
            if (getActiveAccountId() !== this.passwordOwnerOpenid) {
                this.closeEditPasswordModal();
                return;
            }
            const requestId = ++this.passwordRequestId;
            const openid = this.passwordOwnerOpenid;
            this.isCheckingPassword = true;
            this.passwordError = '';
            try {
                const response = await this.callCloudFunction('updateUserProfile', { action: 'getPasswordStatus' }, { silent: true });
                if (!this.isPasswordRequestCurrent(requestId, openid)) return;
                const result = response && response.result;
                if (!result || !result.success || typeof result.hasPassword !== 'boolean') {
                    this.passwordError = (result && result.message) || '读取密码状态失败，请重试';
                    return;
                }
                this.hasPassword = result.hasPassword;
            } catch (_) {
                if (this.isPasswordRequestCurrent(requestId, openid)) this.passwordError = '读取密码状态失败，请重试';
            } finally {
                if (this.passwordRequestId === requestId && !this._passwordDisposed) {
                    this.isCheckingPassword = false;
                    if (getActiveAccountId() !== openid) this.closeEditPasswordModal();
                }
            }
        },

        closeEditPasswordModal() {
            if (this.isUpdatingPassword) return;
            this.showEditPasswordModal = false;
            this.passwordRequestId += 1;
            this.isCheckingPassword = false;
            this.hasPassword = null;
            this.passwordOwnerOpenid = '';
            this.resetPasswordFields();
        },

        async submitPasswordChange() {
            if (!this.showEditPasswordModal || this.isCheckingPassword || this.isUpdatingPassword || this.hasPassword === null || this._passwordDisposed) return;
            if (getActiveAccountId() !== this.passwordOwnerOpenid) {
                this.closeEditPasswordModal();
                return;
            }
            if (this.hasPassword && !this.oldPassword.trim()) {
                this.passwordError = '请输入原密码';
                return;
            }
            if (this.newPassword.length < 6 || this.newPassword.length > 32 || this.newPassword !== this.newPassword.trim()) {
                this.passwordError = '新密码需为6–32位，首尾不能有空格';
                return;
            }
            if (this.newPassword !== this.confirmPassword) {
                this.passwordError = '两次输入的密码不一致';
                return;
            }
            const mode = this.hasPassword ? 'change' : 'set';
            const requestId = ++this.passwordRequestId;
            const openid = getActiveAccountId();
            this.isUpdatingPassword = true;
            this.passwordError = '';
            try {
                const payload = { action: 'updatePassword', mode, newPassword: this.newPassword };
                if (this.hasPassword) payload.oldPassword = this.oldPassword;
                const response = await this.callCloudFunction('updateUserProfile', payload, { silent: true });
                if (!this.isPasswordRequestCurrent(requestId, openid)) return;
                const result = response && response.result;
                if (result && result.success) {
                    this.isUpdatingPassword = false;
                    this.closeEditPasswordModal();
                    uni.showToast({ title: mode === 'set' ? '密码设置成功' : '密码修改成功', icon: 'success' });
                } else {
                    if (result && ['PASSWORD_ALREADY_SET', 'PASSWORD_NOT_SET'].includes(result.code) && typeof result.hasPassword === 'boolean') {
                        this.hasPassword = result.hasPassword;
                        this.resetPasswordFields();
                    }
                    this.passwordError = (result && result.message) || '密码保存失败，请重试';
                }
            } catch (_) {
                if (this.isPasswordRequestCurrent(requestId, openid)) this.passwordError = '密码保存失败，请稍后重试';
            } finally {
                if (this.passwordRequestId === requestId) {
                    this.isUpdatingPassword = false;
                    if (!this._passwordDisposed && getActiveAccountId() !== openid) this.closeEditPasswordModal();
                }
            }
        },

        // 修改手机号相关方法
        onEditPhoneNumber(e) {
            console.log('📱 [profile-edit] 点击修改手机号', e);
            console.log('📱 [profile-edit] 当前 showEditPhoneModal 值:', this.showEditPhoneModal);
            this.showEditPhoneModal = true;
            console.log('📱 [profile-edit] 设置后 showEditPhoneModal 值:', this.showEditPhoneModal);
            // 重置表单数据
            this.newPhoneNumber = '';
            this.smsCode = '';
            this.smsCountdown = 0;
            if (this.smsTimer) {
                clearInterval(this.smsTimer);
                this.smsTimer = null;
            }
            // 强制更新视图
            this.$nextTick(() => {
                console.log('📱 [profile-edit] nextTick 后 showEditPhoneModal 值:', this.showEditPhoneModal);
            });
        },

        closeEditPhoneModal() {
            if (this.$refs?.phoneMotion?.rendered) {
                this.$refs.phoneMotion.dismiss(this.closeEditPhoneModal);
                return;
            }
            console.log('📱 [profile-edit] 关闭修改手机号弹窗');
            this.showEditPhoneModal = false;
            this.newPhoneNumber = '';
            this.smsCode = '';
            this.smsCountdown = 0;
            if (this.smsTimer) {
                clearInterval(this.smsTimer);
                this.smsTimer = null;
            }
        },

        // 发送短信验证码（修改手机号）
        async sendEditPhoneSmsCode() {
            if (this.isSendingSms || this.smsCountdown > 0 || !this.newPhoneNumber) {
                return;
            }

            // 验证手机号格式
            const phoneRegex = /^1[3-9]\d{9}$/;
            if (!phoneRegex.test(this.newPhoneNumber)) {
                uni.showToast({
                    title: '请输入正确的手机号格式',
                    icon: 'none'
                });
                return;
            }

            // 检查是否和原手机号相同
            if (this.newPhoneNumber === this.phoneNumber) {
                uni.showToast({
                    title: '新手机号不能与当前手机号相同',
                    icon: 'none'
                });
                return;
            }

            this.isSendingSms = true;
            uni.showLoading({
                title: '发送中...',
                mask: true
            });

            try {
                // 调用腾讯云开发发送短信验证码
                const result = await this.$tcb.callFunction({
                    name: 'sendSmsCode',
                    data: {
                        phone: this.newPhoneNumber,
                        scene: 'updatePhone' // 修改手机号场景
                    }
                });


                if (result.result && result.result.success === true) {
                    uni.showToast({
                        title: '验证码已发送',
                        icon: 'success'
                    });
                    this.startSmsCountdown();
                } else {
                    const message = result.result?.message || '发送失败';
                    uni.showToast({
                        title: message,
                        icon: 'none',
                        duration: 3000
                    });
                }
            } catch (error) {
                console.error('📱 [profile-edit] 发送短信失败:', error);
                uni.showToast({
                    title: '发送失败，请重试',
                    icon: 'none'
                });
            } finally {
                uni.hideLoading();
                this.isSendingSms = false;
            }
        },

        // 短信验证码倒计时
        startSmsCountdown() {
            this.smsCountdown = 60;
            this.smsTimer = setInterval(() => {
                if (this.smsCountdown > 0) {
                    this.smsCountdown--;
                } else {
                    clearInterval(this.smsTimer);
                    this.smsTimer = null;
                }
            }, 1000);
        },

        // 确认修改手机号
        async handleEditPhoneConfirm() {
            if (this.isVerifying || !this.newPhoneNumber || !this.smsCode) {
                return;
            }
            const owner = getActiveAccountId();
            const current = () => !this._profileDisposed && owner && owner === this._profileOwnerId && owner === getActiveAccountId();
            if (!current()) return;
            const phoneNumber = this.newPhoneNumber;

            // 验证手机号格式
            const phoneRegex = /^1[3-9]\d{9}$/;
            if (!phoneRegex.test(this.newPhoneNumber)) {
                uni.showToast({
                    title: '请输入正确的手机号格式',
                    icon: 'none'
                });
                return;
            }

            if (!this.smsCode || this.smsCode.length !== 6) {
                uni.showToast({
                    title: '请输入6位验证码',
                    icon: 'none'
                });
                return;
            }

            this.isVerifying = true;
            uni.showLoading({
                title: '验证中...',
                mask: true
            });

            try {
                // 1. 验证短信验证码 - 调用腾讯云函数
                const verifyRes = await this.$tcb.callFunction({
                    name: 'verifySmsCode',
                    data: {
                        phone: phoneNumber,
                        code: this.smsCode,
                        scene: 'updatePhone'
                    }
                });


                if (!current()) return;
                if (verifyRes.result && verifyRes.result.success === true) {
                    // 2. 验证成功，更新用户手机号
                    const updateRes = await this.callCloudFunction('updateUser', {
                        phoneNumber,
                        isPhoneVerified: true
                    });
                    if (!current()) return;
                    if (updateRes.result && updateRes.result.success) {
                        uni.showToast({
                            title: '手机号修改成功',
                            icon: 'success'
                        });

                        // 更新本地数据
                        this.phoneNumber = phoneNumber;
                        this.closeEditPhoneModal();

                        // 更新全局用户信息
                        const user = getAppState().userInfo;
                        if (user) setUserSession({ ...user, phoneNumber, isPhoneVerified: true }, owner);
                    } else {
                        throw new Error(updateRes.result?.message || '更新手机号失败');
                    }
                } else {
                    // 验证失败
                    const message = verifyRes.result?.message || '验证码错误';
                    uni.showToast({
                        title: message,
                        icon: 'none',
                        duration: 3000
                    });
                }
            } catch (error) {
                console.error('📱 [profile-edit] 修改手机号失败:', error);
                uni.showToast({
                    title: error.message || '修改失败，请重试',
                    icon: 'none',
                    duration: 3000
                });
            } finally {
                uni.hideLoading();
                this.isVerifying = false;
            }
        },

        onSaveChanges: async function () {
            if (this.isSaving || this._checkingProfile || this.isNavigating || this.isProcessingSignature || this.signatureCandidate || !this.hasChanges) {
                return;
            }

            // 【内容审核】审核个人资料内容（仅小程序端）
            const savingUserId = getActiveAccountId();
            if (this._profileOwnerId && this._profileOwnerId !== savingUserId) {
                uni.showToast({ title: '账号已切换，请重新打开资料页', icon: 'none' });
                return;
            }
            const current = () => !this._profileDisposed && savingUserId && savingUserId === getActiveAccountId();
            if (!current()) return;
            const signatureTaskId = this.signatureTaskId;
            const profile = {
                nickName: this.nickName, birthday: this.birthday, bio: this.bio,
                occupation: this.occupation, region: this.region, school: this.school, poemId: this.poemId,
                showGrowthStats: this.showGrowthStats === true
            };
            const avatarPath = this.tempAvatarPath;
            const avatarUrl = this.avatarUrl;
            this._checkingProfile = true;
            let moderationResult;
            try {
                moderationResult = await this.moderateProfileContent();
            } finally {
                this._checkingProfile = false;
            }
            if (!current() || this.isSaving || this.isProcessingSignature || this.signatureCandidate || signatureTaskId !== this.signatureTaskId || this._signatureDisposed) return;
            if (avatarPath !== this.tempAvatarPath || avatarUrl !== this.avatarUrl || Object.keys(profile).some(key => profile[key] !== this[key])) return;
            if (!moderationResult.passed) {
                uni.showModal({
                    title: '内容审核未通过',
                    content: moderationResult.message || '您的个人资料包含不适当的信息，请修改后重试',
                    showCancel: false,
                    confirmText: '知道了'
                });
                return;
            }

            this.setData({
                isSaving: true
            });
            uni.showLoading({
                title: '保存中...',
                mask: true
            });

            const normalizedAvatarUrl = normalizeStickerAvatarPath(avatarUrl);
            const normalizedOriginalAvatarUrl = normalizeStickerAvatarPath(this.originalData.avatarUrl);
            const shouldUpdateSignature = this.signatureTempPath !== null || this.signatureUrl !== this.originalData.signatureUrl;
            const avatarUpload = avatarPath && !isStickerAvatar(avatarPath)
                ? uploadFile(`user_avatars/${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`, avatarPath)
                : Promise.resolve(null);
            const signatureUpload = shouldUpdateSignature && this.signatureTempPath
                ? uploadFile(`user_signatures/${Date.now()}_${Math.floor(Math.random() * 1000)}.png`, this.signatureTempPath)
                : Promise.resolve(null);
            let savedAvatarUrl = '';
            let signatureChanges;
            return Promise.all([avatarUpload, signatureUpload])
                .then(([avatarFileID, signatureFileID]) => {
                    if (!current()) return;
                    if (avatarPath && !avatarFileID && !isStickerAvatar(avatarPath)) throw new Error('头像上传失败');
                    if (shouldUpdateSignature && this.signatureTempPath && !signatureFileID) {
                        throw new Error('签名上传失败');
                    }
                    const resolvedAvatarUrl = avatarFileID || (isStickerAvatar(normalizedAvatarUrl) ? normalizedAvatarUrl : '');
                    const shouldUpdateAvatar = avatarPath !== null || normalizedAvatarUrl !== normalizedOriginalAvatarUrl;
                    const updateData = { ...profile };
                    if (shouldUpdateAvatar && resolvedAvatarUrl) {
                        updateData.avatarUrl = resolvedAvatarUrl;
                        savedAvatarUrl = resolvedAvatarUrl;
                    }
                    if (shouldUpdateSignature) {
                        signatureChanges = { signatureUrl: this.signatureTempPath ? signatureFileID : (this.signatureUrl || '') };
                        if (this.signatureTempPath && this.pendingSignatureLayout) {
                            signatureChanges.signatureLayout = this.pendingSignatureLayout;
                        }
                        Object.assign(updateData, signatureChanges);
                    }
                    return this.callCloudFunction('updateUserProfile', updateData);
                })
                .then((res) => {
                    if (!current()) return;
                    if (res.result.success) {
                        uni.hideLoading();
                        if (signatureChanges) this.syncSavedSignature(savingUserId, signatureChanges);
                        uni.showToast({
                            title: '保存成功'
                        });
                        try {
                            uni.setStorageSync('shouldRefreshProfile', true);
                            const userId = savingUserId;
                            // 和云端相同，空昵称、生日、简介或 POEM ID 不覆盖已有值。
                            for (const key of ['nickName', 'birthday', 'bio', 'poemId']) {
                                if (!profile[key]) delete profile[key];
                            }
                            if (profile.poemId) profile.poemId = profile.poemId.trim();
                            writeLocalGrowthStatsVisibility(userId, profile.showGrowthStats);
                            const user = getAppState().userInfo;
                            if (user) setUserSession({ ...user, ...profile }, userId);
                            if (savedAvatarUrl && syncSavedProfileAvatar(userId, savedAvatarUrl)) {
                                // 本次选图可立即显示，云文件 ID 留给持久缓存和后续资料请求。
                                emitAvatarUpdated(userId, {
                                    profile, avatarUrl: avatarPath || savedAvatarUrl,
                                    avatarFileID: savedAvatarUrl.startsWith('cloud://') ? savedAvatarUrl : ''
                                });
                            } else {
                                emitAvatarUpdated(userId, { profile });
                            }
                        } catch (e) {
                            console.error('[profile-edit] 保存成功后的资料同步失败:', e);
                        }
                        const pages = getCurrentPages();
                        if (pages.length > 1) {
                            const prePage = pages[pages.length - 2];
                            if (prePage && typeof prePage.fetchUserProfile === 'function') {
                                prePage.fetchUserProfile();
                            }
                        }
                        this.navigateBackSafely();
                    } else {
                        throw new Error(res.result.message || '云函数保存失败');
                    }
                })
                .catch((err) => {
                    if (!current()) return;
                    console.error('保存资料失败:', err);
                    uni.hideLoading();
                    uni.showToast({
                        title: err.message || '操作失败',
                        icon: 'none'
                    });
                })
                .finally(() => {
                    if (this._profileDisposed) return;
                    if (!current()) uni.hideLoading();
                    this.setData({
                        isSaving: false
                    });
                });
        },

        // 【内容审核】审核个人资料内容（仅小程序端）
        async moderateProfileContent() {
            console.log('🔍 [ProfileEdit] 开始审核个人资料');
            
            try {
                uni.showLoading({
                    title: '审核中...',
                    mask: true
                });

                // 准备审核内容
                const textContent = [
                    this.nickName || '',
                    this.poemId || '',
                    this.bio || ''
                ].filter(Boolean).join('\n');

                const imageUrls = [];
                
                // 添加头像
                if (this.tempAvatarPath) {
                    imageUrls.push(this.tempAvatarPath);
                }
                
                // 添加签名
                if (this.signatureTempPath) {
                    imageUrls.push(this.signatureTempPath);
                }

                console.log('🔍 [ProfileEdit] 审核内容:', {
                    textLength: textContent.length,
                    imageCount: imageUrls.length
                });

                // 调用批量审核
                const result = await checkContentSafe({
                    text: textContent,
                    images: imageUrls
                }, {
                    scene: 1 // 场景1-资料
                });

                uni.hideLoading();
                return result;

            } catch (error) {
                uni.hideLoading();
                console.error('❌ [ProfileEdit] 个人资料审核失败:', error);
                
                return {
                    passed: false,
                    message: '审核服务暂时不可用，请重试'
                };
            }
        },

        }
};
</script>
<style scoped>
/* pages/profile-edit/profile-edit.wxss */

/* 外层容器 */
.profile-edit-page {
    min-height: 100vh;
    background-color: var(--app-page-bg, #ffffff);
    color: var(--app-primary-text, #111111);
    --profile-edit-label-bg: #808080;
    --profile-edit-label-border: #808080;
    --profile-edit-label-text: #ffffff;
    --profile-edit-enter-border-bg: #333333;
    --profile-edit-enter-fill-bg: #ffffff;
    --profile-edit-enter-text-color: #333333;
    --profile-edit-enter-inactive-border-bg: #cccccc;
    --profile-edit-enter-inactive-fill-bg: #f5f5f5;
    --profile-edit-enter-inactive-text-color: #999999;
    --profile-edit-signature-grid-color: #e6e6e6;
    --profile-edit-sheet-bg: rgba(255, 255, 255, 0.96);
}

.profile-edit-page[data-app-theme="dark"] {
    --profile-edit-enter-border-bg: #f4f1ea;
    --profile-edit-enter-fill-bg: #0f1115;
    --profile-edit-enter-text-color: #f4f1ea;
    --profile-edit-enter-inactive-border-bg: rgba(255, 255, 255, 0.20);
    --profile-edit-enter-inactive-fill-bg: rgba(255, 255, 255, 0.08);
    --profile-edit-enter-inactive-text-color: #8e96a3;
    --profile-edit-signature-grid-color: rgba(255, 255, 255, 0.14);
    --profile-edit-sheet-bg: rgba(24, 28, 36, 0.96);
}

.container {
    height: 100vh;
    background-color: var(--app-page-bg, #ffffff);
    width: 100%;
    box-sizing: border-box;
}

/* 底部留白区域 */
.bottom-spacer {
    height: 240rpx;
    width: 100%;
}

/* --- 以下是您其余的样式，基本保持不变 --- */

.custom-back-btn {
    position: absolute;
    top: calc(42rpx + env(safe-area-inset-top, var(--safe-area-inset-top, 0px))); /* 添加安全区域偏移 */
    left: 40rpx;
    width: 100rpx;
    height: 100rpx;
    background: transparent;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 100;
    transition: all 0.2s ease;
}

.custom-back-btn:active {
    transform: scale(0.95);
}

.custom-back-btn .back-icon {
    width: 22rpx;
    height: 38rpx;
    display: block;
    object-fit: contain;
    filter: var(--app-icon-filter, none);
}

/* 头像区域 */
.avatar-section {
    display: flex;
    justify-content: center;
    align-items: center;
    padding: calc(128rpx + env(safe-area-inset-top, var(--safe-area-inset-top, 0px))) 30rpx 56rpx 30rpx;
}

.avatar-container {
    position: relative;
    width: 146rpx;
    height: 146rpx;
    cursor: pointer;
}

.main-avatar {
    width: 100%;
    height: 100%;
    border-radius: 50%;
    border: 4rpx solid var(--app-border-color, #f0f0f0);
}


/* 表单区域 */
.form-section {
    margin: 0 30rpx;
    overflow: hidden;
}

.form-row {
    display: flex;
    align-items: center;
    padding: 20rpx 10rpx;
    position: relative;
}

.form-row::after {
    content: '';
    position: absolute;
    bottom: 15rpx; /* 从底部向上偏移10rpx，更贴近文字 */
    left: 200rpx; /* 从标签宽度(160rpx) + 右边距(20rpx) + 左边距(20rpx)开始 */
    right: 20rpx; /* 右边留出20rpx间距 */
    height: 1rpx;
    background-color: var(--app-border-color, #f0f0f0);
}

/* 手机号表单行特殊样式 - 增强H5端点击体验 */
.phone-row {
    cursor: pointer;
    transition: background-color 0.2s ease;
}

.phone-row:hover {
    background-color: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.02));
}

.phone-row:active {
    background-color: var(--app-subtle-surface-bg, rgba(0, 0, 0, 0.05));
}

.form-label {
    flex-shrink: 0;
    background-color: var(--profile-edit-label-bg, #808080);
    border: 1rpx solid var(--profile-edit-label-border, #808080);
    padding: 12rpx 20rpx;
    border-radius: 20rpx;
    text-align: center;
    box-sizing: border-box;
    margin-right: 20rpx;
    width: 160rpx;
    height: 50rpx;
    display: flex;
    align-items: center;
    justify-content: center;
}

.form-label text {
    font-size: 28rpx;
    color: var(--profile-edit-label-text, #ffffff);
    font-weight: 500;
}

.form-input {
    flex: 1;
    margin: 0 20rpx;
}

.poem-id-input {
    min-width: 0;
}

.password-edit-link {
    flex-shrink: 0;
    margin-right: 10rpx;
    font-size: 26rpx;
    color: var(--app-secondary-text, #666);
    text-decoration: underline;
    white-space: nowrap;
    cursor: pointer;
}

.password-error {
    display: block;
    margin-bottom: 24rpx;
    font-size: 26rpx;
    line-height: 1.6;
    color: var(--app-danger-text, #c45a5a);
}

.form-input--switch {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16rpx;
}

.switch-label {
    font-size: 28rpx;
    color: var(--app-muted-text, #999999);
}

.profile-option-switch {
    transform: scale(0.8);
    flex-shrink: 0;
}

.input-field {
    width: 100%;
    font-size: 30rpx;
    color: var(--app-primary-text, #000000);
    background: transparent;
    border: none;
}

 .input-field[disabled] {
     color: var(--app-muted-text, #999999);
     background-color: var(--app-subtle-surface-bg, #f5f5f5);
     opacity: 1;
     outline: none;
     pointer-events: none;
     /* 让点击穿透禁用的输入框，父级整行可点 */
 }

.picker-display {
    font-size: 30rpx;
    color: var(--app-primary-text, #000000);
}


/* 个性描述区域 */
.personality-section {
    padding: 30rpx;
    margin: 10rpx 30rpx 0rpx 30rpx;
}

.personality-title {
    font-size: 30rpx;
    color: var(--app-muted-text, #999999);
    margin-bottom: 40rpx;
    display: block;
}

.poem-input-container {
    background-color: var(--app-subtle-surface-bg, #f5f5f5);
    border-radius: 12rpx;
    padding: 20rpx;
    width: 500rpx;
    margin-left: auto;
}

.poem-input {
    width: 100%;
    height:120rpx;
    min-height: 60rpx;
    font-size: 28rpx;
    color: var(--app-primary-text, #333333);
    background: transparent;
    border: none;
    outline: none;
    pointer-events: auto;
    resize: none;
}

/* 签名区域 */
.signature-section {
    padding: 30rpx;
    margin: 0rpx 30rpx;
}

.signature-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20rpx;
    gap: 8rpx;
    white-space: nowrap;
}

.signature-title {
    display: block;
    margin-bottom: 12rpx;
    font-size: 30rpx;
    color: var(--app-muted-text, #999999);
}

.signature-options {
    display: flex;
    align-items: center;
    gap: 6rpx;
}

.signature-option-label {
    font-size: 24rpx;
    color: var(--app-muted-text, #999999);
}

.signature-option-switch {
    transform: scale(0.8);
}

.signature-container {
    box-sizing: border-box;
    display: flex;
    width: 100%;
    min-height: 220rpx;
    align-items: center;
    padding: 10rpx;
    border-radius: 12rpx;
    background-color: var(--app-surface-bg, #ffffff);
    background-image:
        linear-gradient(45deg, var(--profile-edit-signature-grid-color, #e6e6e6) 25%, transparent 25%),
        linear-gradient(-45deg, var(--profile-edit-signature-grid-color, #e6e6e6) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, var(--profile-edit-signature-grid-color, #e6e6e6) 75%),
        linear-gradient(-45deg, transparent 75%, var(--profile-edit-signature-grid-color, #e6e6e6) 75%);
    background-size: 24rpx 24rpx;
    background-position: 0 0, 0 12rpx, 12rpx -12rpx, -12rpx 0px;
}

.signature-upload-btn,
.signature-adjust-btn,
.signature-remove-btn {
    margin: 0;
    padding: 0 6rpx;
    min-height: 72rpx;
    line-height: 72rpx;
    white-space: nowrap;
    background: transparent;
    font-size: 26rpx;
}

.signature-upload-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 72rpx;
    color: var(--app-primary-text, #222);
}

.signature-adjust-btn {
    color: #28705c;
}

.profile-edit-page[data-app-theme="dark"] .signature-adjust-btn {
    color: #8cc9b9;
}

.signature-remove-btn {
    color: var(--app-danger-text, #c45a5a);
}

.signature-header button::after,
.signature-container::after {
    border: none;
}

.signature-header button[disabled] {
    opacity: 0.5;
}

.upload-icon {
    width: 44rpx;
    height: 44rpx;
    filter: var(--app-icon-filter, none);
}

.signature-preview {
    width: 100%;
    height: 200rpx;
    pointer-events: none;
    border-radius: 12rpx;
    object-fit: contain;
}

.signature-canvas {
    position: fixed;
    left: -9999px;
    top: -9999px;
    opacity: 0;
    pointer-events: none;
}

.signature-confirm-label {
    display: block;
    margin: 16rpx 0 12rpx;
    font-size: 25rpx;
    color: var(--app-primary-text, #333);
}

.signature-confirm-label:first-child { margin-top: 0; }

.signature-confirm-original,
.signature-confirm-result {
    padding: 12rpx;
    border: 1px solid #d4d4d4;
    border-radius: 8rpx;
    background-color: #fff;
    overflow: hidden;
}

.signature-confirm-result {
    background-image:
        linear-gradient(45deg, #d4d4d4 25%, transparent 25%),
        linear-gradient(-45deg, #d4d4d4 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #d4d4d4 75%),
        linear-gradient(-45deg, transparent 75%, #d4d4d4 75%);
    background-size: 24rpx 24rpx;
    background-position: 0 0, 0 12rpx, 12rpx -12rpx, -12rpx 0;
}

.signature-confirm-image { display: block; width: 100%; height: 150rpx; }
.signature-confirm-result .signature-confirm-image { height: 190rpx; }
.signature-confirm-note { display: block; margin-top: 16rpx; font-size: 23rpx; line-height: 1.6; color: var(--app-secondary-text, #666); }

/* 回车键形状按钮 */
.enter-key-btn {
    position: fixed;
    right: 40rpx;
    bottom: 40rpx;
    width: 220rpx;
    height: 180rpx;
    cursor: pointer;
    transition: all 0.2s ease;
    z-index: 99;
}

.enter-key-btn:active { 
    transform: scale(0.95); 
}

.enter-key-btn.disabled { 
    opacity: .5; 
    pointer-events: none; 
}

.enter-key-btn .ek-layer { 
    position: absolute; 
    inset: 0; 
}

/* L 形剪裁：右侧竖条 + 底部横条 */
.enter-key-btn .ek-border { 
    background: var(--profile-edit-enter-border-bg, #333);
    filter: drop-shadow(0 6rpx 12rpx rgba(0,0,0,.18)); 
    clip-path: polygon(55% 0,100% 0,100% 100%,0 100%,0 60%,55% 60%,55% 0); 
    border-radius: 24rpx; 
}

.enter-key-btn .ek-fill { 
    background: var(--profile-edit-enter-fill-bg, #fff);
    clip-path: polygon(57% 2%,100% 2%,100% 100%,2% 100%,2% 62%,57% 62%,57% 2%); 
    border-radius: 22rpx; 
}

.enter-key-btn .ek-text { 
    position: absolute; 
    bottom: 24rpx; 
    left: 24rpx; 
    font-size: 28rpx; 
    color: var(--profile-edit-enter-text-color, #333);
    font-weight: 500; 
}

/* 灰色状态样式 */
.enter-key-btn .ek-border-inactive {
    background: var(--profile-edit-enter-inactive-border-bg, #cccccc) !important;
    filter: none !important;
}

.enter-key-btn .ek-fill-inactive {
    background: var(--profile-edit-enter-inactive-fill-bg, #f5f5f5) !important;
}

.enter-key-btn .ek-text-inactive {
    color: var(--profile-edit-enter-inactive-text-color, #999999) !important;
}

/* 响应式设计 */
@media (max-width: 375px) {
    .form-row {
        padding: 24rpx;
    }

    .form-label text, .input-field, .picker-display {
        font-size: 28rpx;
    }
}

/* 修改手机号弹窗 - 仅弹窗样式，不影响原有表单 */
.edit-phone-modal,
.edit-password-modal {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 9999;
    display: flex;
    align-items: flex-end;
    justify-content: center;
}

.modal-mask {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.5);
}

.modal-content {
    max-height: 90vh;
    overflow-y: auto;
    position: relative;
    width: 100%;
    background: var(--app-surface-bg, #fff);
    border-radius: 32rpx 32rpx 0 0;
    padding: 40rpx;

    border: 1rpx solid var(--app-border-color, transparent);
    box-sizing: border-box;
}



.modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 32rpx;
}

.modal-title {
    font-size: 36rpx;
    font-weight: 600;
    color: var(--app-primary-text, #333);
}

.modal-close {
    font-size: 48rpx;
    color: var(--app-muted-text, #999);
    line-height: 1;
    width: 48rpx;
    height: 48rpx;
    display: flex;
    align-items: center;
    justify-content: center;
}

.modal-body {
    margin-bottom: 40rpx;
}

.modal-text {
    font-size: 28rpx;
    color: var(--app-secondary-text, #666);
    line-height: 1.6;
    margin-bottom: 32rpx;
    display: block;
}

.modal-footer {
    display: flex;
    gap: 24rpx;
}

.modal-btn {
    flex: 1;
    height: 88rpx;
    line-height: 88rpx;
    text-align: center;
    border-radius: 44rpx;
    font-size: 32rpx;
    font-weight: 500;
}

.cancel-btn {
    background: var(--app-subtle-surface-bg, #f5f6f7);
    color: var(--app-secondary-text, #666);
}

.confirm-btn {
    background: var(--app-primary-text, #333);
    color: var(--app-page-bg, #fff);
}

.confirm-btn.disabled {
    opacity: 0.5;
    pointer-events: none;
}

/* 验证码输入区域样式 - 仅弹窗内部使用 */
.code-wrapper {
    display: flex;
    gap: 16rpx;
    align-items: center;
    margin-bottom: 24rpx;
    justify-content: space-between;
}

.code-input-wrapper {
    flex: 0 0 auto;
    width: 380rpx;
    min-width: 0;
    margin-bottom: 0 !important;
    height: 88rpx;
    display: flex;
    align-items: center;
}

.code-send-btn {
    height: 88rpx;
    width: 220rpx;
    padding: 0 20rpx;
    background: var(--app-muted-text, #999999);
    border-radius: 44rpx;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;
    flex-shrink: 0;
}

.code-send-btn:active {
    opacity: 0.8;
}

.code-send-btn.disabled {
    background: var(--app-border-color, #ccc);
    pointer-events: none;
}

.code-send-text {
    font-size: 26rpx;
    color: #fff;
    white-space: nowrap;
}

.input-wrapper {
    margin-bottom: 24rpx;
}

/* 手机号输入框样式 */
.phone-input-wrapper {
    margin-right: 0;
}

/* 弹窗中的输入框样式 - 不影响原有表单输入框 */
.modal-content .input-field {
    width: 100%;
    height: 88rpx;
    border: 1rpx solid var(--app-border-color, #e0e0e0);
    border-radius: 12rpx;
    padding: 0 24rpx;
    font-size: 30rpx;
    color: var(--app-primary-text, #333);
    background: var(--app-subtle-surface-bg, #f8f8f8);
}
/* 无边框输入：仅作用于"修改手机号"弹窗的两个输入框 */
.edit-phone-modal .input-field {
    border: none !important;
}

.edit-password-modal .input-field {
    border: none;
    border-radius: 12rpx;
    box-sizing: border-box;
}

/* 验证码输入框对齐样式 */
.code-input-wrapper .input-field {
    height: 100%;
    line-height: 88rpx;
    box-sizing: border-box;
    margin: 0;
    padding: 0 24rpx;
}

.sticker-picker-panel {
    width: 100%;
    padding: 32rpx;
    box-sizing: border-box;
}

.sticker-picker-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24rpx;
}

.sticker-picker-item {
    width: 100%;
    aspect-ratio: 1 / 1;
    border-radius: 24rpx;
    padding: 10rpx;
    background: var(--app-subtle-surface-bg, #f7f7f7);
    border: 2rpx solid transparent;
    box-sizing: border-box;
}

.sticker-picker-item--selected {
    border-color: var(--app-primary-text, #333);
}

.sticker-picker-image {
    width: 100%;
    height: 100%;
    border-radius: 18rpx;
    display: block;
}







@keyframes avatarActionSheetSlideUp {
    from {
        opacity: 0;
        transform: translateY(18rpx);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}
</style>
