// 点赞服务：封装 vote 云函数调用，统一缓存同步与错误提示。
import { cloudCall } from './cloudCall.js';
import likeIcon from './likeIcon.js';
import likeStatusCache from '../cache/stores/like-status.js';
import { emitLikeChanged } from './events.js';
import { getActiveAccountId } from './app-state.js';
import { checkLoginOrPrompt } from './authHelper.js';

const DEFAULT_ERROR_MESSAGE = '操作失败，请稍后重试';

function toNumber(value, fallback = 0) {
    const num = Number(value);
    if (Number.isFinite(num)) {
        return num;
    }
    return fallback;
}

function resolveLikeIcon(resolver, votes, isLiked) {
    if (typeof resolver === 'function') {
        try {
            return resolver(votes, isLiked);
        } catch (error) {
            console.warn('[likeService] likeIcon resolver 执行失败', error);
        }
    }
    return likeIcon.getLikeIcon(votes, isLiked);
}

function createRollbackPayload({ votes, isLiked, icon }) {
    return {
        votes,
        isLiked,
        likeIcon: icon
    };
}

function showToast(message) {
    if (typeof uni === 'undefined' || typeof uni.showToast !== 'function') {
        return;
    }
    try {
        uni.showToast({
            title: message || DEFAULT_ERROR_MESSAGE,
            icon: 'none'
        });
    } catch (error) {
        console.warn('[likeService] showToast 调用失败', error);
    }
}

function normalizeOptions(options = {}) {
    const {
        pageTag = 'like-service',
        context = null,
        currentVotes = 0,
        currentIsLiked = false,
        likeIconResolver = likeIcon.getLikeIcon,
        requireAuth = true,
        retry = 0,
        updateCache = true,
        showErrorToast = true,
        cloudOptions = {}
    } = options;

    return {
        pageTag,
        context,
        currentVotes: toNumber(currentVotes, 0),
        currentIsLiked: Boolean(currentIsLiked),
        likeIconResolver,
        requireAuth,
        retry,
        updateCache,
        showErrorToast,
        cloudOptions
    };
}

async function togglePostLike(postId, options = {}) {
    if (!postId) {
        return Promise.reject(new Error('[likeService] postId 不能为空'));
    }

    const {
        pageTag,
        context,
        currentVotes,
        currentIsLiked,
        likeIconResolver,
        requireAuth,
        retry,
        updateCache,
        showErrorToast,
        cloudOptions
    } = normalizeOptions(options);

    const optimisticVotes = toNumber(currentVotes, 0);
    const optimisticIsLiked = Boolean(currentIsLiked);
    const optimisticIcon = resolveLikeIcon(likeIconResolver, optimisticVotes, optimisticIsLiked);

    const rollback = createRollbackPayload({
        votes: optimisticVotes,
        isLiked: optimisticIsLiked,
        icon: optimisticIcon
    });

    if (requireAuth && !getActiveAccountId() && !await checkLoginOrPrompt({ content: '点赞需要登录，请先登录' })) {
        return { success: false, rollback };
    }
    const viewer = getActiveAccountId();
    let response;
    try {
        response = await cloudCall(
            'vote',
            { postId },
            Object.assign(
                {
                    pageTag: `likeService:${pageTag}`,
                    context,
                    requireAuth,
                    retry
                },
                cloudOptions
            )
        );
    } catch (error) {
        console.error('[likeService] 调用云函数失败', error);
        console.error('[likeService] 错误详情:', {
            message: error?.message,
            code: error?.code,
            errCode: error?.errCode,
            stack: error?.stack
        });
        if (showErrorToast) {
            showToast(error && error.message);
        }
        return {
            success: false,
            error,
            rollback
        };
    }

    if (viewer !== getActiveAccountId()) return { success: false, rollback };
    const result = response && response.result ? response.result : response;
    const isSuccess = result && result.success === true;

    if (!isSuccess) {
        const errorMessage = result && result.message ? result.message : DEFAULT_ERROR_MESSAGE;
        console.warn('[likeService] 云函数返回失败结果', result);
        if (showErrorToast) {
            showToast(errorMessage);
        }
        return {
            success: false,
            error: result,
            rollback
        };
    }

    const finalVotes = toNumber(result.votes, optimisticVotes);
    const finalIsLiked = Boolean(result.isLiked);
    const finalIcon = resolveLikeIcon(likeIconResolver, finalVotes, finalIsLiked);

    if (updateCache) {
        // 先同步本地状态，再通知读取缓存的页面。没有事件监听器时也能独立工作。
        likeStatusCache.updateLikeStatus(postId, finalVotes, finalIsLiked, { syncLists: true, icon: finalIcon });
    }

    // 触发点赞变更事件，同步各页面的点赞状态
    try { emitLikeChanged({ postId, votes: finalVotes, isLiked: finalIsLiked, pageTag, cacheSynced: updateCache }); } catch (_) {}

    return {
        success: true,
        votes: finalVotes,
        isLiked: finalIsLiked,
        likeIcon: finalIcon,
        response: result
    };
}

export { togglePostLike };

export default {
    togglePostLike
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        togglePostLike
    };
}
