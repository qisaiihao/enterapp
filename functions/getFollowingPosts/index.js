const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const watchRead = require('./_lib/posts/slow-read');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;

async function readBlockedUsers(openid) {
  try {
    const getBlockedUserIds = require('./_lib/get-blocked-user-ids');
    return await getBlockedUserIds(openid, db);
  } catch (error) {
    console.error('获取屏蔽列表失败:', error);
    return [];
  }
}

async function readPageVotes(openid, posts) {
  if (!posts.length) return new Set();
  try {
    const result = await db.collection('votes_log')
      .where({ _openid: openid, postId: _.in(posts.map(post => post._id)), type: 'post' })
      .field({ postId: true })
      .get();
    return new Set(result.data.map(vote => vote.postId));
  } catch (error) {
    console.error('获取点赞状态失败:', error);
    return new Set();
  }
}

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  // 与 getPostList/vote 保持一致：优先使用前端注入的 event.openid，
  // 在某些运行环境（如 App/H5 通过 uniCloud）下，wxContext.OPENID 可能不可用或为空，
  // 这会导致后续点赞状态查询用错 openid，从而初始显示“未点赞”。
  const openid = event.openid || wxContext.OPENID;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  const { skip = 0, limit = 10, isPoem, isOriginal, filterByUserId } = event;

  try {
    const [blockedUserIds, followsRes] = await Promise.all([
      watchRead('blocks.list', readBlockedUsers(openid)),
      watchRead('follows.list', db.collection('follows')
        .where({ followerId: openid })
        .field({ followedId: true })
        .get())
    ]);

    if (followsRes.data.length === 0) {
      return {
        success: true,
        posts: [],
        hasMore: false,
        total: 0
      };
    }

    let followedIds = followsRes.data
      .map(item => item.followedId)
      .filter(id => !blockedUserIds.includes(id)); // 过滤被屏蔽的用户

    if (followedIds.length === 0) {
      return {
        success: true,
        posts: [],
        hasMore: false,
        total: 0
      };
    }

    // 如果指定了用户ID筛选，且该用户在关注列表中
    if (filterByUserId) {
      if (!followedIds.includes(filterByUserId)) {
        // 筛选的用户不在关注列表中
        return {
          success: true,
          posts: [],
          hasMore: false,
          total: 0
        };
      }
      // 只筛选该用户的帖子
      followedIds = [filterByUserId];
      console.log('🔍 [getFollowingPosts] 按用户ID筛选:', filterByUserId);
    }

    // 构建查询条件
    const queryConditions = {
      _openid: _.in(followedIds),
      isAnonymous: _.nin([true, 'true']),
      // 只获取已审核通过的帖子
      auditStatus: 'approved',
      // 不显示隐藏的帖子
      isHidden: _.neq(true),
      // 关注流默认排除活动帖子
      isActivityPost: _.neq(true)
    };

    // 如果指定了isPoem参数，添加诗歌筛选条件
    if (isPoem !== undefined) {
      queryConditions.isPoem = isPoem;
      console.log('🔍 [getFollowingPosts] 添加isPoem筛选条件:', isPoem);
    }

    // 如果指定了isOriginal参数，添加原创筛选条件
    if (isOriginal !== undefined) {
      if (isOriginal === true) {
        // 只获取原创：isOriginal 必须为 true
        queryConditions.isOriginal = true;
      } else {
        // 只获取非原创：isOriginal 为 false 或不存在
        queryConditions.isOriginal = _.neq(true);
      }
      console.log('🔍 [getFollowingPosts] 添加isOriginal筛选条件:', isOriginal);
    }

    const [postsRes, totalRes] = await Promise.all([
      watchRead('posts.page', db.collection('posts')
        .where(queryConditions)
        .orderBy('createTime', 'desc')
        .skip(skip)
        .limit(limit)
        .get()),
      watchRead('posts.count', db.collection('posts').where(queryConditions).count())
    ]);

    const filteredPosts = postsRes.data.filter(post =>
      !post.realAuthorOpenid || !blockedUserIds.includes(post.realAuthorOpenid)
    );
    const authorIds = [...new Set(filteredPosts.map(post => post._openid))];
    const [authorsRes, votedIds] = await Promise.all([
      authorIds.length ? watchRead('users.authors', db.collection('users')
        .where({ _openid: _.in(authorIds) })
        .field({ _openid: true, nickName: true, avatarUrl: true, signatureUrl: true })
        .get()) : { data: [] },
      watchRead('votes.page', readPageVotes(openid, filteredPosts))
    ]);
    const authorMap = new Map(authorsRes.data.map(author => [author._openid, author]));
    const posts = filteredPosts.map(post => {
      const author = authorMap.get(post._openid) || {};
      return {
        ...post,
        authorName: author.nickName || '微信用户',
        authorAvatar: author.avatarUrl || '',
        authorSignature: post.isAnonymous ? '' : (author.signatureUrl || ''),
        isAnonymous: post.isAnonymous || false,
        isVoted: votedIds.has(post._id)
      };
    });

    if (event.rawImages !== true) await watchRead('media.urls', enrichCloudUrls(posts));
    const hasMore = skip + posts.length < totalRes.total;

    return {
      success: true,
      posts,
      hasMore,
      total: totalRes.total
    };

  } catch (error) {
    console.error('获取关注的人帖子失败:', error);
    return {
      success: false,
      message: '获取帖子失败',
      error: error.message
    };
  }
};

// 处理头像URL和签名URL
async function enrichCloudUrls(list) {
  // 收集所有需要转换的 cloud:// URLs
  const fileIDs = new Set();
  
  list.forEach(post => {
    if (post.authorAvatar && post.authorAvatar.startsWith('cloud://')) {
      fileIDs.add(post.authorAvatar);
    }
    if (post.authorSignature && post.authorSignature.startsWith('cloud://')) {
      fileIDs.add(post.authorSignature);
    }
  });

  if (fileIDs.size === 0) {
    return;
  }

  try {
    const tempUrls = await cloud.getTempFileURL({ fileList: Array.from(fileIDs) });
    const urlMap = new Map();

    tempUrls.fileList.forEach(file => {
      if (file.status === 0) {
        urlMap.set(file.fileID, file.tempFileURL);
      }
    });

    list.forEach(post => {
      if (post.authorAvatar && urlMap.has(post.authorAvatar)) {
        post.authorAvatar = urlMap.get(post.authorAvatar);
      }
      if (post.authorSignature && urlMap.has(post.authorSignature)) {
        post.authorSignature = urlMap.get(post.authorSignature);
      }
    });
  } catch (error) {
    console.error('处理云文件URL失败:', error);
  }
}

exports.main = withPostResponse(exports.main);
