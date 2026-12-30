const { createPostsDatabase, withPostResponse, publicVisibilityWhere } = require('./_lib/posts');
const { isPoemCard, signatureFields } = require('./_lib/posts/signatures');
const watchRead = require('./_lib/posts/slow-read');
// 云函数入口文件
const cloud = require('wx-server-sdk');
const { ensureUserDefaultAvatar } = require('./_lib/default-avatar');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database());
const { readCommentCounts, readPageVotes } = require('./_lib/posts/page-stats');
const TIMELINE_SIZE = 30;

function normalizeAppBackgroundUrl(url) {
  return typeof url === 'string' ? url.trim() : '';
}

function normalizeAppBackgroundMode(mode, backgroundUrl = '') {
  const normalizedUrl = normalizeAppBackgroundUrl(backgroundUrl);
  if (!normalizedUrl) {
    return '';
  }
  return typeof mode === 'string' && mode.trim().toLowerCase() === 'header'
    ? 'header'
    : 'full';
}

async function readTimeline(userId, isOwner, cursor) {
  const _ = db.command;
  const filters = [{
    _openid: userId, isPoem: true, isOriginal: true, isActivityPost: _.neq(true), isDeleted: _.neq(true)
  }];
  if (!isOwner) {
    filters.push(publicVisibilityWhere(), {
      isHidden: _.neq(true), isAnonymous: _.nin([true, 'true']),
      $or: [{ auditStatus: _.exists(false) }, { auditStatus: _.in([null, '', 'approved']) }]
    });
  }
  if (cursor) {
    const time = new Date(cursor.createTime);
    if (!Number.isFinite(time.getTime()) || typeof cursor.id !== 'string' || !cursor.id) {
      return { success: false, code: 'INVALID_CURSOR', message: '时间轴分页位置无效' };
    }
    filters.push({ $or: [
      { createTime: _.lt(time) },
      { createTime: time, _id: _.lt(cursor.id) }
    ] });
  }
  const [user, page] = await Promise.all([
    db.collection('users').where({ _openid: userId }).field({ _id: true }).limit(1).get(),
    db.collection('posts').where({ $and: filters })
      .orderBy('createTime', 'desc').orderBy('_id', 'desc')
      .field({ _id: true, createTime: true, title: true }).limit(TIMELINE_SIZE + 1).get()
  ]);
  if (!user.data.length) return { success: false, message: '用户不存在' };
  const posts = page.data.slice(0, TIMELINE_SIZE).map(({ _id, title, createTime }) => ({ _id, title, createTime }));
  const last = posts[posts.length - 1];
  const nextCursor = page.data.length > TIMELINE_SIZE ? { createTime: last.createTime, id: last._id } : null;
  return { success: true, posts, nextCursor };
}

async function resolveImages(userInfo, posts, onlyProfile) {
  const fileIds = new Set();
  const collect = url => {
    if (typeof url === 'string' && url.startsWith('cloud://')) fileIds.add(url);
  };
  const defaults = { avatarUrl: '/static/images/avatar.png', signatureUrl: '', appBackgroundUrl: '' };
  Object.keys(defaults).forEach(key => collect(userInfo[key]));
  posts.forEach(post => {
    collect(post.imageUrl);
    post.imageUrls.forEach(collect);
    post.originalImageUrls.forEach(collect);
  });
  if (!fileIds.size) return;
  try {
    const { fileList } = await cloud.getTempFileURL({ fileList: Array.from(fileIds) });
    const urls = new Map(fileList.filter(item => item.status === 0).map(item => [item.fileID, item.tempFileURL]));
    const resolve = url => urls.get(url) || url;
    posts.forEach(post => {
      if (post.imageUrl) post.imageUrl = resolve(post.imageUrl);
      post.imageUrls = post.imageUrls.map(resolve);
      post.originalImageUrls = post.originalImageUrls.map(resolve);
    });
    Object.keys(defaults).forEach(key => {
      const url = userInfo[key];
      if (fileIds.has(url)) userInfo[key] = urls.get(url) || (onlyProfile ? url : defaults[key]);
    });
  } catch (error) {
    console.error('文件URL转换失败:', error);
  }
}

// 云函数入口函数
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const currentOpenid = wxContext.OPENID || event.openid;

  if (!currentOpenid) {

    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  const { userId, skip = 0, limit = 20, onlyProfile = false } = event;

  if (!userId) {
    return { success: false, message: '用户ID不能为空' };
  }
  const isOwner = String(currentOpenid) === String(userId);

  try {
    // 检查是否屏蔽了目标用户
    let isBlocked = false;
    try {
      const blockRes = await watchRead('blocks.target', db.collection('blocks').where({
        blockerId: currentOpenid,
        blockedId: userId
      }).limit(1).get());
      isBlocked = blockRes.data.length > 0;
      
      // 如果当前用户屏蔽了目标用户，返回错误
      if (isBlocked) {
        return {
          success: false,
          message: '无法查看该用户的信息',
          code: 'USER_BLOCKED'
        };
      }
    } catch (blockError) {
      if (event.timeline === true) throw blockError;
      console.error('检查屏蔽状态失败:', blockError);
    }

    // 时间轴只显示标题与日期。目标作者已经过屏蔽检查，跳过完整资料、互动与图片查询。
    if (event.timeline === true) {
      return await watchRead('posts.timeline', readTimeline(userId, isOwner, event.cursor));
    }

    // 获取被屏蔽的用户ID列表（用于过滤帖子，使用缓存）
    let blockedUserIds = [];
    if (!onlyProfile && !isOwner) {
      try {
        const getBlockedUserIds = require('./_lib/get-blocked-user-ids');
        blockedUserIds = await watchRead('blocks.list', getBlockedUserIds(currentOpenid, db));
      } catch (blockError) {
        console.error('获取屏蔽列表失败:', blockError);
      }
    }

    // 获取目标用户的公开信息（如果只需要用户信息，跳过帖子查询）
    let profileData;
    if (onlyProfile) {
      // 轻量级模式：只获取用户信息，不查询帖子
      profileData = await watchRead('users.info', db.collection('users')
        .where({ _openid: userId })
        .field({
          _id: 1,
          _openid: 1,
          nickName: 1,
          avatarUrl: 1,
          bio: 1,
          occupation: 1,
          region: 1,
          school: 1,
          signatureUrl: 1,
          signatureLayout: 1,
          appBackgroundUrl: 1,
          appBackgroundMode: 1,
          poemId: 1,
          showGrowthStats: 1,
          showNonOriginalPoems: 1,
          growthCounts: 1
        })
        .limit(1)
        .get());
      
      // 转换为与 aggregate 相同的格式
      profileData = { list: profileData.data };
    } else {
      // 完整模式：获取用户信息和帖子
      // 用户的非原创诗歌设置和可见性过滤必须在分页之前，保证每页展示完整。
      const postMatch = {
        isActivityPost: { $ne: true },
        $expr: {
          $and: [
            { $eq: ['$_openid', '$$user_openid'] },
            {
              $or: [
                { $eq: ['$$show_non_original_poems', true] },
                { $ne: ['$isOriginal', false] },
                {
                  $and: [
                    { $ne: ['$isPoem', true] },
                    { $ne: ['$publishMode', 'poem'] },
                    { $ne: ['$isSeries', true] }
                  ]
                }
              ]
            }
          ]
        }
      };
      if (!isOwner) {
        postMatch.isHidden = { $ne: true };
        Object.assign(postMatch, publicVisibilityWhere());
        postMatch.isAnonymous = { $nin: [true, 'true'] };
        if (blockedUserIds.length > 0) postMatch._openid = { $nin: blockedUserIds };
      }
      profileData = await watchRead('users.posts', db.collection('users').aggregate()
        .match({ _openid: userId })
        .limit(1)
        .lookup({
          from: 'posts',
          let: {
            user_openid: '$_openid',
            show_non_original_poems: '$showNonOriginalPoems'
          },
          pipeline: [
            { $match: postMatch },
            { $sort: { createTime: -1 } },
            { $skip: skip },
            { $limit: limit }
          ],
          as: 'posts'
        })
        .project({
          _id: 1,
          _openid: 1,
          nickName: 1,
          avatarUrl: 1,
          bio: 1,
          occupation: 1,
          region: 1,
          school: 1,
          signatureUrl: 1,
          signatureLayout: 1,
          appBackgroundUrl: 1,
          appBackgroundMode: 1,
          poemId: 1,
          showGrowthStats: 1,
          showNonOriginalPoems: 1,
          growthCounts: 1,
          // 不返回隐私信息（生日、年龄等）
          posts: 1
        })
        .end());
    }

    if (!profileData.list || profileData.list.length === 0) {
      return { success: false, message: '用户不存在' };
    }

    const userInfo = profileData.list[0];
    userInfo.showGrowthStats = userInfo.showGrowthStats === true;
    userInfo.showNonOriginalPoems = userInfo.showNonOriginalPoems === true;
    userInfo.avatarUrl = await watchRead('users.avatar', ensureUserDefaultAvatar({ db, openid: userId, user: userInfo }));
    let posts = onlyProfile ? [] : (userInfo.posts || []);
    
    // 只有在非轻量级模式下才处理帖子
    if (!onlyProfile) {
      // 非本人访问时，过滤掉隐藏帖和被屏蔽用户的帖子
      try {
        if (!isOwner && Array.isArray(posts)) {
          posts = posts.filter((p) => {
            if (!p || p.isHidden === true || p.isAnonymous === true || p.isAnonymous === 'true') return false;
            if (p.isActivityPost === true) return false;
            // 虽然已经检查过是否屏蔽了目标用户，但这里再过滤一次确保安全
            if (blockedUserIds.length > 0 && blockedUserIds.includes(p._openid)) return false;
            return true;
          });
        }
      } catch (filterError) {
        console.error('过滤帖子失败:', filterError);
      }

      // 处理图片URL
      posts.forEach(post => {
        if (!Array.isArray(post.imageUrls)) {
          post.imageUrls = post.imageUrls ? [post.imageUrls] : [];
        }
        if (!Array.isArray(post.originalImageUrls)) {
          post.originalImageUrls = post.originalImageUrls ? [post.originalImageUrls] : [];
        }
      });
    }

    const postIds = posts.map(post => post._id);
    const [commentCounts, votedIds] = await Promise.all([
      watchRead('comments.count', readCommentCounts(db, postIds)),
      watchRead('votes.page', readPageVotes(db, currentOpenid, postIds)),
      watchRead('media.urls', resolveImages(userInfo, posts, onlyProfile))
    ]);
    posts.forEach(post => {
      if (isPoemCard(post)) Object.assign(post, signatureFields(post, userInfo));
      post.commentCount = commentCounts.get(post._id) || 0;
      post.isVoted = votedIds.has(post._id);
    });

    userInfo.appBackgroundMode = normalizeAppBackgroundMode(userInfo.appBackgroundMode, userInfo.appBackgroundUrl);

    return {
      success: true,
      userInfo: {
        // App/H5 恢复会话时会用本人资料（含旧版不传 onlyProfile 的请求）替换登录资料，年度报告仍需校验账号文档 ID。
        ...(isOwner ? { _id: userInfo._id } : {}),
        _openid: userInfo._openid,
        nickName: userInfo.nickName || '微信用户',
        avatarUrl: userInfo.avatarUrl || '',
        occupation: userInfo.occupation || '',
        region: userInfo.region || '',
        school: userInfo.school || '',
        bio: userInfo.bio || '这个人很懒，什么都没有写...',
        signatureUrl: userInfo.signatureUrl || '',
        signatureLayout: userInfo.signatureLayout || null,
        appBackgroundUrl: userInfo.appBackgroundUrl || '',
        appBackgroundMode: userInfo.appBackgroundMode || '',
        poemId: userInfo.poemId || '',
        showGrowthStats: userInfo.showGrowthStats === true,
        showNonOriginalPoems: userInfo.showNonOriginalPoems === true,
        growthCounts: userInfo.growthCounts || { seed: 0, leaf: 0, flower: 0, peach: 0 }
      },
      posts: posts
    };

  } catch (e) {
    console.error('【getUserProfile云函数】错误:', e);
    return {
      success: false,
      error: e.message || '获取用户信息失败'
    };
  }
};



exports.main = withPostResponse(exports.main);
