const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;
const { readCommentCounts, readPageVotes } = require('./_lib/posts/page-stats');

async function resolvePostImages(enrichedPosts, rawImages) {
  // 处理图片URL转换
  const fileIDs = new Set();

  enrichedPosts.forEach(post => {
    // 保证 imageUrls、originalImageUrls 一定为数组
    if (!Array.isArray(post.imageUrls)) post.imageUrls = post.imageUrls ? [post.imageUrls] : [];
    if (!Array.isArray(post.originalImageUrls)) post.originalImageUrls = post.originalImageUrls ? [post.originalImageUrls] : [];

    // 支持文件链接缓存的客户端按需换取地址，旧版继续接收 HTTPS。
    if (rawImages) return;
    // 收集所有需要转换的fileID
    const urlsToCheck = [
      ...post.imageUrls,
      ...post.originalImageUrls,
      post.imageUrl,
      post.originalImageUrl,
      post.authorAvatar,
      post.poemBgImage
    ].filter(url => url && typeof url === 'string' && url.startsWith('cloud://'));

    urlsToCheck.forEach(url => fileIDs.add(url));
  });

  if (fileIDs.size > 0) {
    try {
      const fileListResult = await cloud.getTempFileURL({ fileList: Array.from(fileIDs) });
      const urlMap = new Map();

      fileListResult.fileList.forEach(item => {
        if (item.status === 0) {
          urlMap.set(item.fileID, item.tempFileURL);
        }
      });

      // 批量转换所有帖子的图片URL
      enrichedPosts.forEach(post => {
        const convertUrl = (url) => urlMap.get(url) || url;

        if (post.imageUrl) post.imageUrl = convertUrl(post.imageUrl);
        if (post.originalImageUrl) post.originalImageUrl = convertUrl(post.originalImageUrl);
        if (post.authorAvatar) post.authorAvatar = convertUrl(post.authorAvatar);
        if (post.poemBgImage) post.poemBgImage = convertUrl(post.poemBgImage);

        if (Array.isArray(post.imageUrls)) {
          post.imageUrls = post.imageUrls.map(convertUrl);
        }
        if (Array.isArray(post.originalImageUrls)) {
          post.originalImageUrls = post.originalImageUrls.map(convertUrl);
        }
      });
    } catch (fileError) {
      console.error('图片URL转换失败:', fileError);
    }
  }
}

// 云函数入口函数
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const wxCtxOpenid = wxContext.OPENID;
  const eventOpenid = event.openid;
  const openid = eventOpenid || wxCtxOpenid;
  const { keyword = '', limit = 20, filter = 'all', sort = 'relevance', page = 1 } = event;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  const start = Date.now();
  try {
    // 获取被屏蔽的用户ID列表（使用缓存）
    let blockedUserIds = [];
    try {
      const getBlockedUserIds = require('./_lib/get-blocked-user-ids');
      blockedUserIds = await getBlockedUserIds(openid, db);
    } catch (blockError) {
      console.error('❌ [searchPosts] 获取屏蔽列表失败:', blockError);
    }

    if (!keyword.trim()) {
      return {
        success: false,
        error: {
          message: '搜索关键词不能为空'
        }
      };
    }

    // 优化的搜索算法，支持模糊搜索和分词搜索

    let posts = [];

    // 分词处理 - 将关键词按空格分割
    const keywords = keyword.trim().split(/\s+/).filter(k => k.length > 0);

    if (keywords.length === 0 && filter === 'all') {
      return {
        success: true,
        posts: [],
        total: 0,
        message: '搜索关键词不能为空'
      };
    }

    // 构建搜索条件
    const searchConditions = [];

    // 为每个关键词构建搜索条件
    keywords.forEach(keyword => {
      const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedKeyword, 'i');

      // 标题匹配（权重最高）
      searchConditions.push({
        title: searchRegex
      });

      // 内容匹配
      searchConditions.push({
        content: searchRegex
      });

      // 标签匹配
      searchConditions.push({
        tags: searchRegex
      });

      // 作者名称匹配
      searchConditions.push({
        authorName: searchRegex
      });

      // 标签数组包含匹配
      searchConditions.push({
        tags: _.in([keyword])
      });
    });

    // 添加过滤条件
    const discoverable = { recommendationDisabled: _.neq(true) };
    const filterConditions = {
      ...discoverable,
      isHidden: _.neq(true), isDeleted: _.neq(true), isActivityPost: _.neq(true)
    };

    if (filter === 'recent') {
      // 最近7天
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      filterConditions.createTime = _.gte(sevenDaysAgo);
    } else if (filter === 'popular') {
      // 热门帖子（点赞数大于5）
      filterConditions.votes = _.gt(5);
    } else if (filter === 'poetry') {
      // 诗歌类型
      filterConditions.tags = _.in(['诗歌', '诗', 'poetry']);
    }

    if (blockedUserIds.length > 0) filterConditions._openid = _.nin(blockedUserIds);
    const finalConditions = _.and([_.or(searchConditions), filterConditions]);

    try {
      // 使用合并后的条件进行搜索
      const searchResult = await db.collection('posts')
        .where(finalConditions)
        .orderBy('createTime', 'desc')
        .skip((page - 1) * limit)
        .limit(limit)
        .get();

      posts = searchResult.data;

      // 过滤隐藏的帖子和被屏蔽用户的帖子（包括匿名帖子的realAuthorOpenid）
      posts = posts.filter(p => {
        if (!p || p.isDeleted || p.isHidden === true || p.isActivityPost === true) return false;
        if (blockedUserIds.length > 0) {
          // 检查普通帖子的 _openid
          if (blockedUserIds.includes(p._openid)) return false;
          // 检查匿名帖子的 realAuthorOpenid
          if (p.realAuthorOpenid && blockedUserIds.includes(p.realAuthorOpenid)) return false;
        }
        return true;
      });

      // 计算相关性分数并排序
      posts = posts.map(post => {
        let score = 0;
        const title = (post.title || '').toLowerCase();
        const content = (post.content || '').toLowerCase();
        const tags = (post.tags || []).join(' ').toLowerCase();
        const authorName = (post.authorName || '').toLowerCase();

        keywords.forEach(keyword => {
          const lowerKeyword = keyword.toLowerCase();

          // 标题完全匹配（最高分）
          if (title === lowerKeyword) {
            score += 100;
          }
          // 标题包含关键词
          else if (title.includes(lowerKeyword)) {
            score += 50;
          }

          // 内容包含关键词
          if (content.includes(lowerKeyword)) {
            score += 20;
          }

          // 标签匹配
          if (tags.includes(lowerKeyword)) {
            score += 30;
          }

          // 作者名称匹配
          if (authorName.includes(lowerKeyword)) {
            score += 10;
          }
        });

        return {
          ...post,
          relevanceScore: score
        };
      });

      // 按相关性分数和时间排序
      posts.sort((a, b) => {
        if (b.relevanceScore !== a.relevanceScore) {
          return b.relevanceScore - a.relevanceScore;
        }
        return new Date(b.createTime) - new Date(a.createTime);
      });

      // 限制结果数量
      posts = posts.slice(0, limit);

    } catch (searchError) {
      console.error('搜索查询失败:', searchError);

      // 降级到简单搜索

      if (searchConditions.length > 0) {
        const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const searchRegex = new RegExp(escapedKeyword, 'i');

        const queries = ['title', 'content', 'tags'].map(field =>
          db.collection('posts').where({ ...discoverable, [field]: searchRegex }).get()
        );

        const results = await Promise.all(queries);

        // 合并结果并去重
        const allPosts = [...results[0].data, ...results[1].data, ...results[2].data];
        const uniquePosts = allPosts.filter((post, index, self) => 
          index === self.findIndex(p => p._id === post._id)
        );

        posts = uniquePosts.filter(p => {
          if (!p || p.isDeleted || p.isHidden === true || p.isActivityPost === true) return false;
          // 过滤被屏蔽用户的帖子（包括匿名帖子的realAuthorOpenid）
          if (blockedUserIds.length > 0) {
            if (blockedUserIds.includes(p._openid)) return false;
            // 检查匿名帖子的realAuthorOpenid
            if (p.realAuthorOpenid && blockedUserIds.includes(p.realAuthorOpenid)) return false;
          }
          return true;
        });

        // 应用过滤条件
        if (Object.keys(filterConditions).length > 0) {
          posts = posts.filter(post => {
            if (filter === 'recent') {
              const sevenDaysAgo = new Date();
              sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
              return new Date(post.createTime) >= sevenDaysAgo;
            } else if (filter === 'popular') {
              return (post.votes || 0) > 5;
            } else if (filter === 'poetry') {
              return post.tags && post.tags.some(tag => 
                ['诗歌', '诗', 'poetry'].includes(tag)
              );
            }
            return true;
          });
        }

        // 按时间排序
        posts.sort((a, b) => new Date(b.createTime) - new Date(a.createTime));
        posts = posts.slice(0, limit);
      } else if (Object.keys(filterConditions).length > 0) {
        // 只有过滤条件，没有搜索关键词
        const filterResult = await db.collection('posts')
          .where(filterConditions)
          .orderBy('createTime', 'desc')
          .skip((page - 1) * limit)
          .limit(limit)
          .get();

        posts = filterResult.data.filter(p => {
          if (!p || p.isDeleted || p.isHidden === true || p.isActivityPost === true) return false;
          // 过滤被屏蔽用户的帖子（包括匿名帖子的realAuthorOpenid）
          if (blockedUserIds.length > 0) {
            if (blockedUserIds.includes(p._openid)) return false;
            // 检查匿名帖子的realAuthorOpenid
            if (p.realAuthorOpenid && blockedUserIds.includes(p.realAuthorOpenid)) return false;
          }
          return true;
        });
      } else {
        posts = [];
      }
    }

    const found = Date.now();
    // 批量计算点赞与评论信息，使用帖子中缓存的作者快照
    const postIds = posts.map(post => post._id);
    const missingCommentIds = posts
      .filter(post => post.commentCount === undefined || post.commentCount === null)
      .map(post => post._id);
    const enrichedPosts = posts.map((post) => {
      const authorName = post.authorName || post.authorNameSnapshot || '匿名用户';
      const authorAvatar = post.authorAvatar || post.authorAvatarSnapshot || '';
      return {
        ...post,
        authorName,
        authorAvatar,
        tags: Array.isArray(post.tags) ? post.tags : []
      };
    });

    const [voterMap, commentCountMap] = await Promise.all([
      readPageVotes(db, openid, postIds),
      readCommentCounts(db, missingCommentIds),
      resolvePostImages(enrichedPosts, event.rawImages === true)
    ]);
    for (const post of enrichedPosts) {
      post.isVoted = voterMap.has(post._id);
      if (post.commentCount == null) post.commentCount = commentCountMap.get(post._id) || 0;
    }
    if (Date.now() - start >= 500) {
      console.log('[searchPosts] slow', { queryMs: found - start, enrichMs: Date.now() - found, count: posts.length });
    }

    return {
      success: true,
      posts: enrichedPosts,
      total: enrichedPosts.length
    };

  } catch (e) {
    console.error('搜索失败:', e);
    return {
      success: false,
      error: {
        message: e.message,
        stack: e.stack
      }
    };
  }
};

exports.main = withPostResponse(exports.main);
