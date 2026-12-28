const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
// 个性化推荐云函数
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;
const $ = _.aggregate;

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const wxCtxOpenid = wxContext.OPENID;
  const eventOpenid = event.openid;
  const openid = eventOpenid || wxCtxOpenid;
  const { userId, limit = 3, skip = 0 } = event;
  const openId = userId || openid;

  if (!openid || !openId) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  console.log('🔍 [getPersonalizedFeed] openid来源:', {
    eventOpenid: eventOpenid ? '提供' : '未提供',
    wxCtxOpenid: wxCtxOpenid ? '提供' : '未提供',
    chosenOpenidSource: eventOpenid ? 'event.openid' : 'wxContext.OPENID',
    chosenOpenidExists: !!openid
  });

  try {
    // 1. 获取用户最近的互动记录（点赞、评论、浏览）
    const BATCH_SIZE = 50; // 获取最近50条互动记录
    
    // 获取点赞记录
    const voteRes = await db.collection('votes_log')
      .where({ 
        _openid: openId,
        type: 'post' // 只获取帖子点赞记录
      })
      .orderBy('createTime', 'desc')
      .limit(BATCH_SIZE)
      .get();

    // 获取浏览记录
    const viewRes = await db.collection('view_log')
      .where({ 
        _openid: openId,
        type: 'view'
      })
      .orderBy('createTime', 'desc')
      .limit(BATCH_SIZE)
      .get();

    // 合并所有互动记录
    const allInteractions = [
      ...voteRes.data.map(item => ({ ...item, interactionType: 'vote' })),
      ...viewRes.data.map(item => ({ ...item, interactionType: 'view' }))
    ].sort((a, b) => new Date(b.createTime) - new Date(a.createTime));

    // 如果没有互动记录，返回空数组
    if (allInteractions.length === 0) {
      return { success: true, posts: [], message: '暂无互动记录' };
    }

    const interactedPostIds = allInteractions.map(item => item.postId);

    // 2. 获取用户互动过的帖子信息，提取作者和标签
    const postsRes = await db.collection('posts')
      .where({
        _id: _.in(interactedPostIds),
        isActivityPost: _.neq(true)
      })
      .field({
        _openid: true,
        tags: true
      })
      .get();

    // 提取用户感兴趣的作者和标签
    const interestedAuthorIds = new Set();
    const interestedTags = new Set();

    postsRes.data.forEach(post => {
      interestedAuthorIds.add(post._openid);
      if (post.tags && Array.isArray(post.tags)) {
        post.tags.forEach(tag => interestedTags.add(tag));
      }
    });

    // 3. 查找相似内容（相同作者或标签的帖子）
    let query = db.collection('posts').aggregate();

    // 获取被屏蔽的用户ID列表（使用缓存）
    let blockedUserIds = [];
    try {
      const getBlockedUserIds = require('./_lib/get-blocked-user-ids');
      blockedUserIds = await getBlockedUserIds(openid, db);
    } catch (blockError) {
      console.error('获取屏蔽列表失败:', blockError);
    }

    // 构建推荐条件
    const matchConditions = {
      recommendationDisabled: _.neq(true),
      _id: _.nin(interactedPostIds), // 排除已互动过的帖子
      isOriginal: true, // 只推荐原创内容
      isActivityPost: _.neq(true)
    };

    // 过滤被屏蔽用户的帖子（包括匿名帖子的realAuthorOpenid）
    if (blockedUserIds.length > 0) {
      matchConditions.$and = [
        { _openid: _.nin(blockedUserIds) },
        {
          $or: [
            { realAuthorOpenid: _.exists(false) }, // 不存在 realAuthorOpenid（非匿名帖子）
            { realAuthorOpenid: _.eq(null) }, // realAuthorOpenid 为 null
            { realAuthorOpenid: _.nin(blockedUserIds) } // realAuthorOpenid 不在屏蔽列表中
          ]
        }
      ];
    }

    // 如果有感兴趣的作者或标签，添加推荐条件
    if (interestedAuthorIds.size > 0 || interestedTags.size > 0) {
      const orConditions = [];
      
      if (interestedAuthorIds.size > 0) {
        orConditions.push({ _openid: _.in(Array.from(interestedAuthorIds)) });
      }
      
      if (interestedTags.size > 0) {
        orConditions.push({ tags: _.in(Array.from(interestedTags)) });
      }
      
      if (orConditions.length > 0) {
        matchConditions.$or = orConditions;
      }
    }

    query = query.match(matchConditions);

    // 4. 排序和分页
    const postsResult = await query
      .sort({ createTime: -1 })
      .skip(skip)
      .limit(limit)
      .lookup({
        from: 'votes_log',
        let: { post_id: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$postId', '$$post_id'] },
                  { $eq: ['$_openid', openId] },
                  { $eq: ['$type', 'post'] }
                ]
              }
            }
          }
        ],
        as: 'userVote',
      })
      .project({
        _id: '$_id',
        _openid: '$_openid',
        title: '$title',
        content: '$content',
        createTime: '$createTime',
        imageUrl: '$imageUrl',
        imageUrls: '$imageUrls',
        originalImageUrl: '$originalImageUrl',
        originalImageUrls: '$originalImageUrls',
        votes: '$votes',
        isPoem: '$isPoem',
        isOriginal: '$isOriginal',
        poemBgImage: '$poemBgImage',
        isSeries: '$isSeries',
        seriesBlocks: '$seriesBlocks',
        seriesBlockCount: '$seriesBlockCount',
        tags: '$tags',
        authorName: $.ifNull([
          '$authorName',
          $.ifNull(['$authorNameSnapshot', '匿名用户'])
        ]),
        authorAvatar: $.ifNull([
          '$authorAvatar',
          $.ifNull(['$authorAvatarSnapshot', ''])
        ]),
        commentCount: $.ifNull(['$commentCount', 0]),
        isVoted: $.gt([$.size('$userVote'), 0]),
      })
      .end();

    const posts = postsResult.list || [];

    // 5. 处理图片URL转换
    const fileIDs = new Set();
    
    posts.forEach(post => {
      if (!Array.isArray(post.imageUrls)) post.imageUrls = post.imageUrls ? [post.imageUrls] : [];
      if (!Array.isArray(post.originalImageUrls)) post.originalImageUrls = post.originalImageUrls ? [post.originalImageUrls] : [];
      
      const urlsToCheck = [
        ...post.imageUrls,
        ...post.originalImageUrls,
        post.imageUrl,
        post.originalImageUrl,
        post.authorAvatar,
        post.poemBgImage
      ].filter(url => url && url.startsWith('cloud://'));
      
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

        posts.forEach(post => {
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

    // 组诗字段兜底：返回全部段落，诗歌卡片需要完整翻页
    const normalizedPosts = posts.map((post, idx) => {
      const seriesBlocksRaw = Array.isArray(post.seriesBlocks) ? post.seriesBlocks : [];
      const seriesBlocks = seriesBlocksRaw.map((b, i) => ({
        id: b.id || `series-${i}`,
        subtitle: b.subtitle || b.subTitle || '',
        content: b.content || '',
        poemTextStyles: b.poemTextStyles || [],
        highlightSentence: b.highlightSentence || (b.content ? String(b.content).split(/\r?\n/).find(l => l && l.trim()) || '' : ''),
        highlightLines: Array.isArray(b.highlightLines) ? b.highlightLines : []
      }));
      const seriesBlockCount = post.seriesBlockCount || seriesBlocksRaw.length || seriesBlocks.length;
      const isSeries = post.isSeries || seriesBlocks.length > 0;
      return { ...post, isSeries, seriesBlocks, seriesBlockCount };
    });

    return {
      success: true,
      posts: normalizedPosts,
      total: normalizedPosts.length
    };

  } catch (error) {
    console.error('个性化推荐失败:', error);
    return {
      success: false,
      message: '推荐失败',
      error: error.message
    };
  }
};

exports.main = withPostResponse(exports.main);
