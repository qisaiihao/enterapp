const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const { isPoemCard, signatureFields } = require('./_lib/posts/signatures');
// 修复后的 getMyProfileData 云函数
// 主要修复了：
// 1. 移除了重复的 formattedFavorites 变量声明
// 2. 修复了多余的大括号导致的语法错误
// 3. 清理了未使用的 formatFavoritesForFolder 函数引用

// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database());
const $ = db.command.aggregate;
const { resolveOpenId, buildNoOpenIdResponse } = require('./_lib/request-context');
const { createDraftHandlers } = require('./handlers/drafts');
const { createFavoriteHandlers } = require('./handlers/favorites');
const { ensureUserDefaultAvatar } = require('./_lib/default-avatar');

const draftHandlers = createDraftHandlers({ db });
const favoriteHandlers = createFavoriteHandlers({ db, cloud });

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

// 云函数入口函数
let firstCall = true;
exports.main = async (event, context) => {
  const start = Date.now();
  const first = firstCall;
  firstCall = false;
  const wxContext = cloud.getWXContext();
  const openid = resolveOpenId({ event, context, wxContext, preferEvent: true });

  if (!openid) {
    return buildNoOpenIdResponse('无法获取用户 openid，请重新登录');
  }

  const { skip = 0, limit = 20, action, originalOnly = false } = event;

  const actionHandlers = {
    getFavoriteFolders: () => favoriteHandlers.getFavoriteFolders(openid),
    createFavoriteFolder: () => favoriteHandlers.createFavoriteFolder(openid, event.folderName, event.coverUrl),
    updateFavoriteFolderOrder: () => favoriteHandlers.updateFavoriteFolderOrder(openid, event.folderIds),
    addToFavorite: () => favoriteHandlers.addToFavorite(openid, event.postId, event.folderId),
    getFavoritesByFolder: () => favoriteHandlers.getFavoritesByFolder(openid, event.folderId, event.skip || 0, event.limit || 10),
    removeFromFavorite: () => favoriteHandlers.removeFromFavorite(openid, event.favoriteId),
    getAllFavorites: () => favoriteHandlers.getAllFavorites(openid, event.skip || 0, event.limit || 10),
    saveDraft: () => draftHandlers.saveDraft(openid, event.draftData),
    getDrafts: () => draftHandlers.getDrafts(openid),
    deleteDraft: () => draftHandlers.deleteDraft(openid, event.draftId)
  };

  if (action && Object.prototype.hasOwnProperty.call(actionHandlers, action)) {
    try {
      return await actionHandlers[action]();
    } finally {
      console.log('[profile]', { mode: action, first, ms: Date.now() - start });
    }
  }

  const timing = { mode: event.onlyProfile === true ? 'info' : 'posts', first,
    page: skip ? 'more' : 'first', version: String(event.clientVersion || '').slice(0, 32), ok: false };
  try {
    let profileQuery = db.collection('users').aggregate()
      .match({ _openid: openid })
      .limit(1);
    if (event.onlyProfile !== true) {
      profileQuery = profileQuery.lookup({
        from: 'posts',
        let: {
          user_openid: '$_openid',
          show_non_original_poems: '$showNonOriginalPoems'
        },
        pipeline: [
          {
            $match: {
              ...(originalOnly === true ? { isOriginal: true } : {}),
              $expr: {
                $and: [
                  {
                    $or: [
                      { $eq: ['$_openid', '$$user_openid'] },
                      { $eq: ['$realAuthorOpenid', '$$user_openid'] }
                    ]
                  },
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
            }
          },
          { $sort: { createTime: -1 } },
          { $skip: skip },
          { $limit: limit }
        ],
        as: 'userPosts'
      });
    }
    const profileData = await profileQuery
      .project({
        _id: 1,
        nickName: 1,
        avatarUrl: 1,
        birthday: 1,
        bio: 1,
        occupation: 1,
        region: 1,
        school: 1,
        signatureUrl: 1,
        signatureLayout: 1,
        appBackgroundUrl: 1,
        appBackgroundMode: 1,
        poemId: 1,
        phoneNumber: 1,
        showGrowthStats: 1,
        showNonOriginalPoems: 1,
        growthCounts: 1,
        ...(event.onlyProfile === true ? {} : { posts: '$userPosts' })
      })
      .end();

    timing.queryMs = Date.now() - start;
    if (profileData.list.length === 0) {
      return { success: false, message: 'User not found.' };
    }

    const result = profileData.list[0];
    let userInfo = {
      _id: result._id,
      _openid: openid,
      nickName: result.nickName,
      avatarUrl: result.avatarUrl,
      birthday: result.birthday,
      bio: result.bio,
      occupation: result.occupation,
      region: result.region,
      school: result.school,
      signatureUrl: result.signatureUrl,
      signatureLayout: result.signatureLayout || null,
      appBackgroundUrl: result.appBackgroundUrl,
      appBackgroundMode: normalizeAppBackgroundMode(result.appBackgroundMode, result.appBackgroundUrl),
      poemId: result.poemId,
      phoneNumber: result.phoneNumber,
      showGrowthStats: result.showGrowthStats === true,
      showNonOriginalPoems: result.showNonOriginalPoems === true,
      growthCounts: result.growthCounts || { seed: 0, leaf: 0, flower: 0, peach: 0 }
    };
    userInfo.avatarUrl = await ensureUserDefaultAvatar({ db, openid, user: userInfo });

    let posts = result.posts || [];
    if (posts.length > 0) {
      posts = posts.map(post => ({
        ...post,
        authorName: post.authorName || post.authorNameSnapshot || '匿名用户',
        authorAvatar: post.authorAvatar || post.authorAvatarSnapshot || '',
        commentCount: post.commentCount === undefined || post.commentCount === null ? 0 : post.commentCount
      }));
    }

    const fileIDSet = new Set();

    posts.forEach((post) => {
      if (!Array.isArray(post.imageUrls)) {
        post.imageUrls = post.imageUrls ? [post.imageUrls] : [];
      }
      if (!Array.isArray(post.originalImageUrls)) {
        post.originalImageUrls = post.originalImageUrls ? [post.originalImageUrls] : [];
      }

      [...post.imageUrls, ...post.originalImageUrls].forEach(url => {
        if (typeof url === 'string' && url.startsWith('cloud://')) {
          fileIDSet.add(url);
        }
      });
    });

    if (userInfo.avatarUrl && userInfo.avatarUrl.startsWith('cloud://')) {
      fileIDSet.add(userInfo.avatarUrl);
    }
    if (userInfo.signatureUrl && userInfo.signatureUrl.startsWith('cloud://')) {
      fileIDSet.add(userInfo.signatureUrl);
    }
    if (userInfo.appBackgroundUrl && userInfo.appBackgroundUrl.startsWith('cloud://')) {
      fileIDSet.add(userInfo.appBackgroundUrl);
    }

    const fileIDs = Array.from(fileIDSet);

    const mediaStart = Date.now();
    if (fileIDs.length > 0) {
      try {
        const fileListResult = await cloud.getTempFileURL({ fileList: fileIDs });
        const urlMap = new Map();

        fileListResult.fileList.forEach(item => {
          if (item.status === 0) {
            urlMap.set(item.fileID, item.tempFileURL);
          }
        });

        posts.forEach((post) => {
          if (Array.isArray(post.imageUrls)) {
            post.imageUrls = post.imageUrls.map(url => (urlMap.has(url) ? urlMap.get(url) : url));
          }
          if (Array.isArray(post.originalImageUrls)) {
            post.originalImageUrls = post.originalImageUrls.map(url => (urlMap.has(url) ? urlMap.get(url) : url));
          }
        });

        if (userInfo.avatarUrl && urlMap.has(userInfo.avatarUrl)) {
          userInfo.avatarUrl = urlMap.get(userInfo.avatarUrl);
        }
        if (userInfo.signatureUrl && urlMap.has(userInfo.signatureUrl)) {
          userInfo.signatureUrl = urlMap.get(userInfo.signatureUrl);
        }
        if (userInfo.appBackgroundUrl && urlMap.has(userInfo.appBackgroundUrl)) {
          userInfo.appBackgroundUrl = urlMap.get(userInfo.appBackgroundUrl);
        }
      } catch (fileError) {
        timing.mediaFailed = true;
      }
    }

    posts = posts.map(post => ({
      ...post,
      ...(isPoemCard(post) ? signatureFields(post, userInfo) : {}),
      authorName: post.authorName || post.authorNameSnapshot || userInfo.nickName || '匿名用户',
      authorAvatar: post.authorAvatar || post.authorAvatarSnapshot || userInfo.avatarUrl || ''
    }));


    userInfo.appBackgroundMode = normalizeAppBackgroundMode(userInfo.appBackgroundMode, userInfo.appBackgroundUrl);

    timing.mediaMs = Date.now() - mediaStart;
    timing.posts = posts.length;
    timing.ok = true;
    return {
      success: true,
      userInfo,
      posts
    };
  } catch (e) {
    timing.error = e.code || e.name;
    return {
      success: false,
      error: e
    };
  } finally {
    console.log('[profile]', { ...timing, ms: Date.now() - start });
  }
};

exports.main = withPostResponse(exports.main);
