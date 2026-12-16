import { getOpenid } from '@/utils/app-state.js';
import { getPostDetail, invalidatePostDetail } from '@/api-cache/post.js';
import { getComments } from '@/api-cache/comment.js';
import { takePostPreview, peekCommentPreview, pendingCommentPreview, beginCommentRefresh } from '@/api-cache/detail-preview.js';
import { hydrateTempUrls } from '@/cache/core/hydrate.js';
import { processComments, mergeCommentUiState, findComment } from '@/utils/commentUtils.js';
import likeIcon from '@/utils/likeIcon.js';

const SKELETON_DELAY = 180;

function current(vm, load) {
  return vm._detailLoad === load && (!load.user || load.user === getOpenid());
}

function unavailable(error) {
  return ['POST_HIDDEN', 'POST_NOT_FOUND', 'NO_OPENID'].includes(error?.result?.code || error?.code);
}

function clearPage(vm, load, error) {
  load.unavailable = true;
  vm.cancelDetailLoad();
  if (unavailable(error)) invalidatePostDetail(load.id);
  vm.setData({
    post: null, comments: [], failedComments: [], commentCount: 0, isLoading: false, isCommentLoading: false,
    isOwnPost: false, showFollowButton: false, isInputExpanded: false,
    showPostActionSheet: false, showCommentActionSheet: false, showShareModal: false
  });
  uni.showToast({ title: unavailable(error) ? '该作品目前不可见' : '帖子加载失败', icon: 'none' });
}

function renderComments(vm, load, result) {
  const comments = mergeCommentUiState(processComments(result.comments), vm.comments);
  // 预览已可交互，保留请求发出后用户改动过的点赞和回复展开状态。
  for (const id of load.changedLikes) {
    const old = findComment(vm.comments, id).comment;
    const next = findComment(comments, id).comment;
    if (old && next) Object.assign(next, { liked: old.liked, likes: old.likes, likeIcon: old.likeIcon });
  }
  vm.setData({
    comments,
    commentCount: result.commentCount ?? comments.length,
    isCommentLoading: false,
    commentLoadFailed: false
  });
}

function showCachedComments(vm, load, post) {
  if (load.full || load.previewShown || load.countChanged) return;
  const snapshot = peekCommentPreview(post);
  if (!snapshot) return;
  renderComments(vm, load, snapshot);
  load.previewShown = true;
}

function renderPost(vm, load, rawPost, count) {
  const post = { ...rawPost, formattedCreateTime: vm.formatTime(rawPost.createTime) };
  if (vm.post && (load.voteChanged || vm.votingInProgress)) {
    post.votes = vm.post.votes;
    post.isVoted = vm.post.isVoted;
  }
  post.likeIcon = likeIcon.getLikeIcon(post.votes || 0, post.isVoted || false);
  const patch = { post, isLoading: false };
  showCachedComments(vm, load, post);
  if (!load.full && !load.countChanged && !load.previewShown) {
    patch.commentCount = count ?? 0;
    patch.isCommentLoading = !vm.commentLoadFailed && count !== 0;
  }
  vm.setData(patch);
  // 列表可能在图片链接返回前就打开了详情。复用在途请求，正式详情到达后淘汰预览补图。
  const rendered = vm.post;
  const media = { ...post };
  hydrateTempUrls([media]).then(() => {
    if (!current(vm, load) || vm.post !== rendered || !media._cloudFileSources) return;
    const images = {};
    for (const field of Object.keys(media._cloudFileSources)) images['post.' + field] = media[field];
    vm.setData(images);
  }).catch(() => {});
  if (load.full) {
    if (!load.full.rendered) renderComments(vm, load, load.full.result);
    load.full.save(post, load.full.result);
  }
}

export default {
  methods: {
    cancelDetailLoad() {
      clearTimeout(this._detailLoad?.timer);
      this._detailLoad = null;
    },

    async loadPostDetail(id) {
      this.cancelDetailLoad();
      const load = { id, user: getOpenid(), changedLikes: new Set(), revision: 0 };
      this._detailLoad = load;
      this.setData({ showLoadSkeleton: false, commentLoadFailed: false, isCommentLoading: true });
      const preview = takePostPreview(id);
      if (preview) renderPost(this, load, preview, preview.commentCount);
      // 点击时预取可能还在途中。只读已提交的缓存，不能用迟到的首评覆盖完整列表。
      pendingCommentPreview(id)?.then(() => {
        if (current(this, load) && this.post) showCachedComments(this, load, this.post);
      }).catch(() => {});
      load.timer = setTimeout(() => {
        if (current(this, load) && (this.isLoading || this.isCommentLoading)) this.showLoadSkeleton = true;
      }, SKELETON_DELAY);

      // 两个接口各自校验可见性。无列表预览的入口，先收到的评论只暂存在本次请求中。
      // 预览时发评论与首屏共用详情校验。暂时断网后，下一次提交可以重新校验。
      let request;
      load.readDetail = () => {
        if (!request) {
          request = getPostDetail(id, { preview }).catch(error => {
            request = null;
            throw error;
          });
        }
        return request;
      };
      const detailRequest = load.readDetail();
      this.getComments(id);
      let detail;
      try {
        detail = await detailRequest;
        if (!current(this, load)) return;
        if (detail?.post?._id !== id) throw new Error('Invalid post');
        if (preview?.isAnonymous && !detail.post.isAnonymous) {
          // 编辑只允许从实名改为匿名，旧请求不得恢复真实署名。
          invalidatePostDetail(id);
          return;
        }
      } catch (error) {
        if (!current(this, load)) return;
        if (!preview || unavailable(error)) clearPage(this, load, error);
        return;
      }
      load.confirmed = true;
      const post = detail.post;
      if (preview && !!preview.isAnonymous !== !!post.isAnonymous) {
        load.previewShown = false;
        this.setData({ comments: [], failedComments: [], commentCount: 0 });
        this.getComments(id);
      }
      renderPost(this, load, post, detail.commentCount ?? post.commentCount);
      this.prepareFollowState(post._openid);
    },

    async getComments(id) {
      const load = this._detailLoad;
      if (!load || load.id !== id || !current(this, load)) return;
      // 写入期间列表包含临时行和待删除行，合并所有重试，结束后只补读一次。
      if (load.writes) {
        load.writes.refresh = true;
        return;
      }
      const revision = ++load.revision;
      const save = beginCommentRefresh(id);
      load.full = null;
      this.commentLoadFailed = false;
      try {
        const result = await getComments(id, { silent: true });
        if (!Array.isArray(result?.comments)) throw new Error('Invalid comments');
        if (!current(this, load) || revision !== load.revision) return;
        load.full = { result, save, rendered: !!this.post };
        if (this.post) renderComments(this, load, result);
        if (load.confirmed) save(this.post, result);
      } catch (error) {
        if (!current(this, load)) return;
        if (unavailable(error)) return clearPage(this, load, error);
        if (revision !== load.revision) return;
        this.setData({ isCommentLoading: false, commentLoadFailed: true });
      }
    }
  }
};
