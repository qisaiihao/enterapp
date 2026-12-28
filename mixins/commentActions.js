import { submitComment, deleteComment } from '@/api-cache/comment.js';
import { getOpenid } from '@/utils/app-state.js';
import { getCurrentUser, checkLoginOrPrompt } from '@/utils/authHelper.js';
import { getCurrentUserId } from '@/utils/auth.js';
import { emitCommentCountChanged } from '@/utils/events.js';
import { findComment, processComments, validateCommentInput } from '@/utils/commentUtils.js';

function current(vm, load) {
  return load && vm._detailLoad === load && vm.post?._id === load.id && (!load.user || load.user === getOpenid());
}

// 弱网时用户可能已跳到别的页面，审核结果留到原页面重新显示时提示。
function feedback(load, title, review = false) {
  if (load.hidden) {
    if (!load.feedback?.review) load.feedback = { title, review };
    return;
  }
  if (review) {
    uni.showModal({ title, content: '您发布的内容已进入人工审核，通过后将自动发布', showCancel: false, confirmText: '知道了' });
  } else {
    uni.showToast({ title, icon: 'none' });
  }
}

// 删除确认后立即隐藏，保留原位置直到服务器确认。失败只需撤掉对应标记。
function visibleRows(rows) {
  return rows.filter(row => !row.deleting).map(row => {
    if (!row.replies?.some(reply => reply.deleting)) return row;
    return { ...row, replies: row.replies.filter(reply => !reply.deleting) };
  });
}

function changeRow(vm, id, next) {
  const { parentIndex, replyIndex } = findComment(vm.comments, id);
  if (parentIndex < 0) return;
  const rows = vm.comments.slice();
  const parent = rows[parentIndex];
  const list = replyIndex < 0 ? rows : parent.replies.slice();
  list.splice(replyIndex < 0 ? parentIndex : replyIndex, 1, ...(next ? [next] : []));
  if (replyIndex >= 0) rows[parentIndex] = { ...parent, replies: list };
  vm.comments = rows;
}

// 用服务端已确认的计数做基准。删除整楼时，待发送或已隐藏的回复不能重复扣减。
function renderCount(vm, writes) {
  let count = writes.confirmed;
  for (const row of vm.comments) {
    if (row.pending) count++;
    if (row.deleting) count--;
    for (const reply of row.replies || []) {
      if (row.deleting || reply.deleting) {
        if (!reply.pending) count--;
      } else if (reply.pending) count++;
    }
  }
  vm.setData({ commentCount: Math.max(0, count), isCommentLoading: false });
}

function startWrite(vm, load) {
  load.countChanged = true;
  if (!load.writes) {
    // 使在途的旧列表失效。若只展示了首评，待写入结束再取完整列表。
    load.revision++;
    load.writes = { user: getOpenid(), confirmed: vm.commentCount, jobs: new Map(), refresh: !load.full,
      more: vm.loadingMoreComments };
    vm.loadingMoreComments = false;
  }
  return load.writes;
}

function finishWrite(vm, load, id, delta) {
  const writes = load.writes;
  writes.jobs.delete(id);
  if (delta) {
    writes.confirmed = Math.max(0, writes.confirmed + delta);
    if (!load.unavailable && writes.user === getOpenid()) {
      emitCommentCountChanged({ postId: load.id, commentCount: writes.confirmed });
    }
  }
  const active = current(vm, load);
  if (active) renderCount(vm, writes);
  if (writes.jobs.size) return;
  load.writes = null;
  if (active && writes.refresh) vm.getComments(load.id);
  else if (active && writes.more) vm.loadMoreComments();
}

function provisionalComment(vm, draft) {
  const anonymous = !!vm.post.isAnonymous;
  const user = anonymous ? {} : getCurrentUser() || {};
  return processComments({
    _id: draft.id, pending: true, postId: vm.post._id,
    content: draft.content.trim(), createTime: Date.now(), likes: 0, replies: [],
    parentId: draft.parentId, replyToAuthorName: draft.parentId && anonymous ? '匿名用户' : draft.replyToAuthor,
    isAnonymous: anonymous, _openid: anonymous ? '' : draft.user,
    authorName: anonymous ? '匿名用户' : user.nickName || '我',
    authorAvatar: anonymous ? '' : user.avatarUrl || '',
    imageUrls: draft.images.map(image => image.previewUrl || image.compressedPath || image.originalPath),
    originalImageUrls: draft.images.map(image => image.originalPath || image.previewUrl)
  });
}

async function publish(vm, load, draft, row) {
  const retry = !!draft.uploaded;
  const files = draft.uploaded || await vm.uploadCommentImages(draft.images);
  if (files.some(file => !file.compressedUrl || !file.originalUrl)) throw new Error('图片上传失败');
  draft.uploaded = files;
  // 从列表预览进入也可以立刻发言，实际提交前需确认帖子的匿名状态。
  const detail = await load.readDetail();
  if (load.unavailable || detail?.post?._id !== load.id || !!detail.post.isAnonymous !== row.isAnonymous) {
    throw new Error('帖子信息已变化');
  }
  if (getOpenid() !== draft.user) throw new Error('登录账号已变化');
  return submitComment({
    requestId: draft.id, retry, postId: load.id, content: row.content, parentId: row.parentId,
    replyToAuthorName: row.replyToAuthorName, isAnonymous: row.isAnonymous,
    images: files.map((file, order) => ({ url: file.compressedUrl, originalUrl: file.originalUrl, order }))
  }, { silent: true });
}

function restoreDraft(vm, draft) {
  if (vm._detailLoad.hidden || vm.isInputExpanded || vm.newComment || vm.commentImages.length || vm.quickCommentText) {
    vm.failedComments = vm.failedComments.concat(draft);
    return;
  }
  vm._detailLoad.restoredDraft = draft;
  vm.setData({
    newComment: draft.content, commentImages: draft.images,
    replyToComment: draft.parentId, replyToAuthor: draft.replyToAuthor
  });
  vm.updateSubmitState();
  vm.expandInput();
}

async function send(vm, load, draft, row) {
  let delta = 0;
  try {
    const result = await publish(vm, load, draft, row);
    if (!result || result.success === false || result.reviewQueued) throw Object.assign(new Error('评论失败'), { result });
    delta = 1;
    if (!current(vm, load)) return;
    const id = result.comment?._id || result.commentId;
    if (result.replayed && id && findComment(vm.comments, id).parentIndex >= 0) {
      changeRow(vm, row._id, null);
      delta = 0;
      return;
    }
    if (!id) load.writes.refresh = true;
    // 直接用云函数返回的真实 ID 和媒体地址替换原位，不再等一次列表查询。
    const saved = id && processComments({
      ...row, canDelete: true, ...result.comment, _id: id, pending: false
    });
    if (saved && load.writes.refresh) {
      if (!load.sent) load.sent = new Set();
      load.sent.add(id);
    }
    changeRow(vm, row._id, saved);
  } catch (error) {
    if (!current(vm, load)) return;
    changeRow(vm, row._id, null);
    const result = error?.result;
    if (result?.reviewQueued) {
      feedback(load, '已提交审核', true);
    } else if (result?.code === 'REVIEW_ALREADY_APPROVED') {
      load.writes.refresh = true;
      feedback(load, result.message);
    } else {
      restoreDraft(vm, draft);
      feedback(load, result?.code === 'REVIEW_ALREADY_REJECTED' ? result.message : '评论失败');
    }
  } finally {
    finishWrite(vm, load, row._id, delta);
  }
}

async function remove(vm, load, row, parentId, children) {
  let delta = 0;
  try {
    // 先隐藏整楼，等该楼正在增删的回复落定再执行级联删除，避免遗留孤立回复。
    await Promise.all(children);
    if (load.writes.user !== getOpenid()) throw new Error('登录账号已变化');
    const result = await deleteComment(row._id, load.id, parentId, { silent: true });
    if (!result?.success) throw new Error('删除失败');
    delta = -Math.max(1, Number(result.deletedCount) || 1);
    if (current(vm, load)) {
      changeRow(vm, row._id, null);
      if (vm.replyToComment === row._id) {
        vm.cancelReply();
        feedback(load, '原评论已删除，已保留草稿');
      }
    }
  } catch (error) {
    if (!current(vm, load)) return;
    // 大楼层分批删除，中断时可能已有部分回复被删除，重新读服务端计数。
    if (!parentId && (vm.hasMoreComments || error?.result?.error || (!error?.result && row.replies?.length))) {
      load.writes.refresh = true;
    }
    const existing = findComment(vm.comments, row._id).comment;
    if (existing) changeRow(vm, row._id, { ...existing, deleting: false });
    feedback(load, '删除失败');
  } finally {
    finishWrite(vm, load, row._id, delta);
  }
}

export default {
  onHide() {
    if (this._detailLoad) this._detailLoad.hidden = true;
  },
  onShow() {
    const load = this._detailLoad;
    if (!load?.hidden) return;
    load.hidden = false;
    if (load.user !== getOpenid()) {
      this.setData({ newComment: '', quickCommentText: '', commentImages: [], failedComments: [], isSubmitDisabled: true });
      this.collapseInput();
      this.retryLoad();
      return;
    }
    if (load.feedback) {
      feedback(load, load.feedback.title, load.feedback.review);
      load.feedback = null;
    }
  },
  computed: {
    visibleComments() {
      return visibleRows(this.comments);
    }
  },
  methods: {
    async onSubmitComment() {
      if (this.isSubmitDisabled) return;
      if (!getCurrentUserId() && !await checkLoginOrPrompt({ content: '评论需要登录，请先登录' })) return;
      const user = getCurrentUserId();
      const validation = validateCommentInput(this.newComment.trim(), this.commentImages);
      if (!validation.isValid) return uni.showToast({ title: validation.message, icon: 'none' });
      const previous = this._detailLoad?.restoredDraft;
      if (previous) {
        this._detailLoad.restoredDraft = null;
        if (previous.user === user && previous.parentId === this.replyToComment &&
            previous.content === this.newComment && previous.images.length === this.commentImages.length &&
            previous.images.every((image, i) => image.originalPath === this.commentImages[i].originalPath)) {
          return this.sendCommentDraft(previous);
        }
      }
      return this.sendCommentDraft({
        id: 'local-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), user,
        content: this.newComment, images: this.commentImages.slice(),
        parentId: this.replyToComment, replyToAuthor: this.replyToAuthor
      });
    },

    dismissFailedComment(id) {
      this.failedComments = this.failedComments.filter(draft => draft.id !== id);
    },

    retryFailedComment(draft) {
      if (this.failedComments.some(item => item.id === draft.id)) return this.sendCommentDraft(draft, true);
    },

    sendCommentDraft(draft, retry = false) {
      const load = this._detailLoad;
      if (!current(this, load) || !draft.user || draft.user !== getCurrentUserId()) return;
      const parent = draft.parentId && this.comments.find(item => item._id === draft.parentId);
      if (draft.parentId && (!parent || parent.pending || parent.deleting)) {
        if (retry && !parent && !this.isInputExpanded && !this.newComment && !this.commentImages.length) {
          this.dismissFailedComment(draft.id);
          restoreDraft(this, { ...draft, parentId: null, replyToAuthor: '' });
          return feedback(load, '原评论已删除，请确认后重新发送');
        }
        return uni.showToast({ title: '回复的评论不存在', icon: 'none' });
      }
      const row = provisionalComment(this, draft);
      const writes = startWrite(this, load);
      if (parent) {
        changeRow(this, parent._id, { ...parent, showAllReplies: true, replies: [...(parent.replies || []), row] });
      } else {
        this.comments = this.comments.concat(row);
      }
      if (retry) {
        this.dismissFailedComment(draft.id);
      } else {
        this.setData({ newComment: '', commentImages: [], isSubmitDisabled: true });
        this.collapseInput();
      }
      renderCount(this, writes);
      const task = send(this, load, draft, row);
      writes.jobs.set(row._id, { parentId: draft.parentId, task });
      return task;
    },

    onDeleteComment(event) {
      const { commentId, parentId } = event.currentTarget.dataset;
      const load = this._detailLoad;
      if (!current(this, load) || !commentId) return;
      uni.showModal({
        title: '删除评论', content: '确定要删除这条评论吗？', confirmColor: '#ff4d4f',
        success: res => {
          if (!res.confirm || !current(this, load)) return;
          const { comment, parentIndex } = findComment(this.comments, commentId);
          if (!comment?.canDelete || comment.pending || comment.deleting || this.comments[parentIndex].deleting) return;
          const writes = startWrite(this, load);
          const children = [];
          for (const job of writes.jobs.values()) {
            if (job.parentId === commentId) children.push(job.task);
          }
          changeRow(this, commentId, { ...comment, deleting: true });
          renderCount(this, writes);
          const task = remove(this, load, comment, parentId, children);
          writes.jobs.set(commentId, { parentId, task });
          return task;
        }
      });
    }
  }
};
