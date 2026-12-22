const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const { originalPoems, randomPoems } = require('./lib/poem-selection');
const { rankedHomePosts, mixedHomePosts, randomHomePosts } = require('./lib/home-posts');
// 云函数入口文件
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;
const $ = _.aggregate;

// 频率限制配置
const RATE_LIMITS = {
  perMinute: 20,    // 每分钟20次
  perHour: 200,     // 每小时200次
  perDay: 600       // 每天600次
};

// 频率限制检查函数
async function checkRateLimit(openid) {
  try {
    const now = Date.now();
    const minuteAgo = now - 60 * 1000;
    const hourAgo = now - 60 * 60 * 1000;
    const dayAgo = now - 24 * 60 * 60 * 1000;

    console.log('🔍 [RateLimit] 开始检查频率限制 - openid:', openid.substring(0, 8) + '...');

    // 检查分钟级限制
    const minuteCount = await db.collection('api_rate_limits')
      .where({
        openid: openid,
        api_name: 'getPostList',
        timestamp: _.gte(minuteAgo)
      })
      .count();

    if (minuteCount.total >= RATE_LIMITS.perMinute) {
      console.log('🚫 [RateLimit] 分钟级限制超限:', minuteCount.total, '/', RATE_LIMITS.perMinute);
      return {
        allowed: false,
        reason: 'RATE_LIMIT_MINUTE_EXCEEDED',
        resetTime: minuteAgo + 60000,
        limit: RATE_LIMITS.perMinute,
        current: minuteCount.total,
        waitSeconds: Math.ceil((minuteAgo + 60000 - now) / 1000)
      };
    }

    // 检查小时级限制
    const hourCount = await db.collection('api_rate_limits')
      .where({
        openid: openid,
        api_name: 'getPostList',
        timestamp: _.gte(hourAgo)
      })
      .count();

    if (hourCount.total >= RATE_LIMITS.perHour) {
      console.log('🚫 [RateLimit] 小时级限制超限:', hourCount.total, '/', RATE_LIMITS.perHour);
      return {
        allowed: false,
        reason: 'RATE_LIMIT_HOUR_EXCEEDED',
        resetTime: hourAgo + 3600000,
        limit: RATE_LIMITS.perHour,
        current: hourCount.total,
        waitSeconds: Math.ceil((hourAgo + 3600000 - now) / 1000)
      };
    }

    // 检查日级限制
    const dayCount = await db.collection('api_rate_limits')
      .where({
        openid: openid,
        api_name: 'getPostList',
        timestamp: _.gte(dayAgo)
      })
      .count();

    if (dayCount.total >= RATE_LIMITS.perDay) {
      console.log('🚫 [RateLimit] 日级限制超限:', dayCount.total, '/', RATE_LIMITS.perDay);
      return {
        allowed: false,
        reason: 'RATE_LIMIT_DAY_EXCEEDED',
        resetTime: dayAgo + 86400000,
        limit: RATE_LIMITS.perDay,
        current: dayCount.total,
        waitSeconds: Math.ceil((dayAgo + 86400000 - now) / 1000)
      };
    }

    // 记录本次请求
    await db.collection('api_rate_limits').add({
      data: {
        openid: openid,
        api_name: 'getPostList',
        timestamp: now
      }
    });

    // 定期清理过期记录（1%概率执行）
    if (Math.random() < 0.01) {
      try {
        await db.collection('api_rate_limits')
          .where({
            timestamp: _.lt(dayAgo)
          })
          .remove();
        console.log('🧹 [RateLimit] 清理过期记录完成');
      } catch (cleanupError) {
        console.warn('⚠️ [RateLimit] 清理过期记录失败:', cleanupError);
      }
    }

    console.log('✅ [RateLimit] 频率检查通过 - 当前分钟:', minuteCount.total + 1, '小时:', hourCount.total + 1, '日:', dayCount.total + 1);
    return {
      allowed: true,
      currentCounts: {
        perMinute: minuteCount.total + 1,
        perHour: hourCount.total + 1,
        perDay: dayCount.total + 1
      }
    };

  } catch (error) {
    console.error('❌ [RateLimit] 频率限制检查失败:', error);
    // 检查失败时允许通过，避免影响正常用户
    return { allowed: true };
  }
}

async function getLikedPostIds(db, openid) {
  // 多取一条判断历史是否完整。仅在完整时用这份记录标记本页点赞。
  const limit = 1000;
  try {
    const result = await db.collection('votes_log').aggregate()
      .match({ _openid: openid, type: 'post' })
      .sort({ createTime: -1 })
      .limit(limit + 1)
      .group({ _id: null, ids: $.push($.ifNull(['$postId', null])) })
      .end();
    const ids = result.list.length ? result.list[0].ids : [];
    return { ids: ids.slice(0, limit), complete: ids.length <= limit };
  } catch (error) {
    return { ids: [], complete: false, failed: true };
  }
}

async function readMissingSignatures(posts) {
  const ids = [...new Set(posts
    .filter(post => post && !post.isAnonymous && !post.authorSignature && post._openid)
    .map(post => post._openid))];
  if (!ids.length) return new Map();
  try {
    const res = await db.collection('users')
      .where({ _openid: _.in(ids) })
      .field({ _openid: true, signatureUrl: true })
      .get();
    return new Map((res.data || []).map(user => [user._openid, user.signatureUrl || '']));
  } catch (error) {
    console.error('❌ [getPostList] 批量查询作者签名失败:', error);
    return new Map();
  }
}

async function readPageVotes(openid, posts) {
  if (!posts.length) return new Set();
  try {
    const res = await db.collection('votes_log')
      .where({ _openid: openid, type: 'post', postId: _.in(posts.map(post => post._id)) })
      .field({ postId: true })
      .get();
    return new Set(res.data.map(item => item.postId));
  } catch (error) {
    return null;
  }
}

let firstCall = true;
exports.main = async (event, context) => {
  const start = Date.now();
  const { excludePostIds, previousPostIds } = event;
  const timings = {
    first: firstCall, version: String(event.clientVersion || '').slice(0, 32),
    page: event.skip ? 'more' : previousPostIds && previousPostIds.length ? 'refresh' : 'first',
    rawImages: event.rawImages === true, ok: false
  };
  firstCall = false;
  const wxContext = cloud.getWXContext();
  const wxCtxOpenid = wxContext.OPENID;
  const eventOpenid = event.openid;
  const openid = eventOpenid || wxCtxOpenid;
  // 添加 author 参数用于诗人筛选
  const { skip = 0, limit = 10, isPoem, isOriginal, isDiscussion, tag = '', author = '', excludeAnonymous = false, includeActivity = false, activityId = '', homeRanking = false } = event;
  const safeActivityId = typeof activityId === 'string' ? activityId.trim() : '';
  const isActivityQuery = includeActivity === true && !!safeActivityId;

  if (!openid) {
    console.error('❌ [getPostList] 无法获取用户 openid');
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  if (includeActivity === true && !safeActivityId) {
    return {
      success: false,
      message: 'activityId 不能为空',
      code: 'INVALID_ACTIVITY_ID'
    };
  }

  // 检查请求频率限制（临时禁用以排查超时问题）
  // TODO: 优化频率限制检查逻辑后重新启用
  /*
  const rateLimitResult = await checkRateLimit(openid);
  if (!rateLimitResult.allowed) {
    console.log('🚫 [getPostList] 频率限制拦截:', rateLimitResult.reason);
    return {
      success: false,
      code: rateLimitResult.reason,
      message: `请求过于频繁，请在${rateLimitResult.waitSeconds}秒后重试`,
      data: {
        limit: rateLimitResult.limit,
        current: rateLimitResult.current,
        resetTime: rateLimitResult.resetTime,
        waitSeconds: rateLimitResult.waitSeconds
      }
    };
  }
  */

  try {

    const hasFilter = isPoem !== undefined || isOriginal !== undefined || isDiscussion !== undefined || tag || author || includeActivity === true || !!safeActivityId;
    const enableHomeRanking = homeRanking === true && !hasFilter;
    const enableHomeMix = event.homeMix === true && enableHomeRanking && !excludeAnonymous
      && (skip === 0 || Array.isArray(excludePostIds));
    const enableRandomMix = !hasFilter && !enableHomeRanking;
    const isUnfilteredOriginalFeed = isPoem === true && isOriginal === true
      && isDiscussion === undefined && !tag && !author && !includeActivity && !safeActivityId;
    let blockedUserIds = [];
    async function loadBlockedUsers() {
      const before = Date.now();
      const getBlockedUserIds = require('./_lib/get-blocked-user-ids');
      blockedUserIds = await getBlockedUserIds(openid, db);
      timings.blocksMs = Date.now() - before;
      return blockedUserIds;
    }
    if (!enableHomeMix || event.homeRandom === true) await loadBlockedUsers();
    let query = db.collection('posts').aggregate();

    // 构建筛选条件
    const matchConditions = { isHidden: _.neq(true) };

    if (isActivityQuery) {
      matchConditions.$or = [
        {
          isActivityPost: true,
          activityId: safeActivityId
        },
        {
          joinedActivityId: safeActivityId
        }
      ];
    } else {
      // 常规列表默认排除活动帖子
      matchConditions.isActivityPost = _.neq(true);
    }
    
    // 如果指定了 isPoem 参数，添加诗歌筛选条件
    if (isPoem !== undefined) {
      if (isPoem === true) {
        // 只获取诗歌：isPoem 必须为 true
        matchConditions.isPoem = true;
      } else {
        // 只获取非诗歌：isPoem 为 false 或不存在（$ne: true 会匹配 false、null 和不存在的字段）
        matchConditions.isPoem = _.neq(true);
      }
    }

    // 如果指定了 isOriginal 参数，添加原创筛选条件
    if (isOriginal !== undefined) {
      if (isOriginal === true) {
        // 只获取原创：isOriginal 必须为 true
        matchConditions.isOriginal = true;
      } else {
        // 只获取非原创：isOriginal 为 false 或不存在（$ne: true 会匹配 false、null 和不存在的字段）
        matchConditions.isOriginal = _.neq(true);
      }
    }

    // 如果指定了 tag 参数，添加标签筛选条件
    if (tag) {
      matchConditions.tags = tag;  // 匹配包含该标签的文档
      matchConditions['tags.0'] = { $exists: true };  // 确保 tags 数组至少有一个元素
    }

    // 如果指定了 isDiscussion 参数，添加讨论筛选条件
    if (isDiscussion !== undefined) {
      if (isDiscussion === true) {
        // 只获取讨论：isDiscussion 必须为 true
        matchConditions.isDiscussion = true;
      } else {
        // 只获取非讨论：isDiscussion 为 false 或不存在（$ne: true 会匹配 false、null 和不存在的字段）
        matchConditions.isDiscussion = _.neq(true);
      }
    }

    if (excludeAnonymous === true) {
      matchConditions.isAnonymous = _.neq(true);
    }
    
    // 按诗人（作者）筛选
    if (author && author.trim()) {
      matchConditions.author = author.trim();
    }
    
    // 过滤被屏蔽用户的帖子（查询阶段先过滤 _openid，结果处理阶段再过滤 realAuthorOpenid）
    if (blockedUserIds.length > 0) {
      // 在查询阶段过滤普通帖子的 _openid
      matchConditions._openid = _.nin(blockedUserIds);
    }


    // 如果有筛选条件，应用 match
    if (Object.keys(matchConditions).length > 0) {
      query = query.match(matchConditions);
    }

    if (isActivityQuery) {
      query = query.addFields({
        activityOrder: {
          $cond: [
            { $eq: ['$isActivityPost', true] },
            0,
            1
          ]
        },
        activitySortTime: {
          $cond: [
            { $eq: ['$isActivityPost', true] },
            { $ifNull: ['$activityPublishTime', '$createTime'] },
            { $ifNull: ['$joinedActivityAt', '$createTime'] }
          ]
        }
      });
    }

    let posts = [];
    const queryStart = Date.now();
    timings.mode = enableHomeMix ? (event.homeRandom === true ? 'random' : 'mix')
      : isUnfilteredOriginalFeed ? (event.randomPoems === true ? 'randomPoems' : 'original')
      : enableHomeRanking ? 'rank' : enableRandomMix ? 'legacy' : isActivityQuery ? 'activity' : 'filter';
    let knownVotes = null;
    const checkedIds = new Set();
    const confirmedVotes = new Set();
    let timeOrderedPosts = []; // 在外层声明，便于在日志输出时使用
    let randomPosts = []; // 在外层声明，便于在日志输出时使用
    
    if (enableHomeMix || isUnfilteredOriginalFeed) {
      const feedConditions = {
        ...matchConditions,
        isDeleted: _.neq(true),
        $and: [
          { $or: [{ auditStatus: _.exists(false) }, { auditStatus: null }, { auditStatus: '' }, { auditStatus: 'approved' }] },
          ...(blockedUserIds.length ? [{ realAuthorOpenid: _.nin(blockedUserIds) }] : [])
        ]
      };
      const selectHomePosts = event.homeRandom === true ? randomHomePosts : mixedHomePosts;
      const selectPoems = event.randomPoems === true ? randomPoems : originalPoems;
      const selectPosts = enableHomeMix ? selectHomePosts : selectPoems;
      posts = await selectPosts(db, feedConditions, {
        skip, limit, excludePostIds: excludePostIds || [], previousPostIds,
        timings, loadBlockedUsers,
        async loadLikedPostIds() {
          const historyStart = Date.now();
          const history = await getLikedPostIds(db, openid);
          timings.historyMs = Date.now() - historyStart;
          timings.history = history.failed ? 'failed' : history.complete ? 'complete' : 'partial';
          if (history.complete) knownVotes = new Set(history.ids);
          return history;
        },
        async verifyVotes(candidates) {
          const ids = [...new Set(candidates.map(post => post._id))].filter(id => !checkedIds.has(id));
          if (ids.length) {
            const votes = await readPageVotes(openid, ids.map(_id => ({ _id })));
            timings.checks = (timings.checks || 0) + 1;
            if (!votes) {
              timings.votesFailed = true;
              return null;
            }
            ids.forEach(id => checkedIds.add(id));
            votes.forEach(id => confirmedVotes.add(id));
          }
          return confirmedVotes;
        }
      });
    } else if (enableHomeRanking) {
      posts = await rankedHomePosts(query, { skip, limit });
    } else if (enableRandomMix) {
      // 广场页面：使用随机混合逻辑（6个时间顺序 + 4个随机）
      const TIME_ORDERED_COUNT = 6;  // 按时间顺序的帖子数量
      const RANDOM_COUNT = 4;        // 随机帖子的数量
      
      // 1. 先获取按时间顺序的帖子（6个）
      const timeOrderedQuery = query.sort(
        isActivityQuery
          ? { activityOrder: 1, activitySortTime: -1, createTime: -1 }
          : { createTime: -1 }
      )
        .skip(skip)
        .limit(TIME_ORDERED_COUNT);
      
      const timeOrderedRes = await timeOrderedQuery.end();
      timeOrderedPosts = timeOrderedRes.list || []; // 使用外层声明的变量
      
      // 2. 获取随机帖子（4个）
      randomPosts = []; // 重置随机帖子数组
      const timeOrderedPostIds = timeOrderedPosts.map(p => p._id).filter(Boolean);
    
      // 即使没有时间顺序的帖子，也尝试获取随机帖子
      try {
        // 构建随机帖子查询条件（排除已获取的时间顺序帖子）
        const randomPostsMatchConditions = {
          isHidden: _.neq(true),
          isActivityPost: _.neq(true)
        };
        
        // 复制所有筛选条件（虽然这里理论上没有筛选条件，但为了保险仍保留）
        // 如果有时间顺序的帖子，排除它们
        if (timeOrderedPostIds.length > 0) {
          randomPostsMatchConditions._id = _.nin(timeOrderedPostIds);
        }
        
        // 排除被屏蔽的用户
        if (blockedUserIds.length > 0) {
          randomPostsMatchConditions._openid = _.nin(blockedUserIds);
        }
        
        // 先统计符合条件的帖子总数
        const countRes = await db.collection('posts').aggregate()
          .match(randomPostsMatchConditions)
          .count('total')
          .end();
        const totalPosts = (countRes.list && countRes.list[0] && countRes.list[0].total) || 0;
        
        if (totalPosts > 0) {
          // 改进的随机策略：多次随机查询以增加随机性
          let candidatePosts = [];
          const targetCandidates = Math.min(totalPosts, RANDOM_COUNT * 5); // 获取更多候选以增加随机性
          
          // 如果总数较少，直接获取全部
          if (totalPosts <= targetCandidates) {
            const allQuery = db.collection('posts').aggregate()
              .match(randomPostsMatchConditions)
              .limit(totalPosts);
            const allRes = await allQuery.end();
            candidatePosts = allRes.list || [];
          } else {
            // 多次随机查询，每次从不同位置获取
            const queriesPerBatch = 3; // 分批查询
            const perBatchCount = Math.ceil(targetCandidates / queriesPerBatch);
            
            for (let i = 0; i < queriesPerBatch && candidatePosts.length < targetCandidates; i++) {
              // 每次随机选择一个 skip 位置
              const maxSkip = Math.max(0, totalPosts - perBatchCount);
              const randomSkip = Math.floor(Math.random() * (maxSkip + 1));
              
              const randomQuery = db.collection('posts').aggregate()
                .match(randomPostsMatchConditions)
                .sort({ createTime: -1 })  // 虽然按时间排序，但 skip 是随机的
                .skip(randomSkip)
                .limit(perBatchCount);
              
              const randomRes = await randomQuery.end();
              const batchPosts = randomRes.list || [];
              
              // 添加到候选列表，并去重
              const existingIds = new Set(candidatePosts.map(p => p._id));
              const newPosts = batchPosts.filter(p => !existingIds.has(p._id));
              candidatePosts = candidatePosts.concat(newPosts);
            }
          }
          
          // 如果候选帖子还不够，从所有帖子中随机选择 skip 位置再获取
          if (candidatePosts.length < RANDOM_COUNT && totalPosts > candidatePosts.length) {
            const remainingNeeded = RANDOM_COUNT - candidatePosts.length;
            const existingIds = new Set(candidatePosts.map(p => p._id));
            
            // 再尝试几次随机查询
            for (let attempt = 0; attempt < 5 && candidatePosts.length < targetCandidates; attempt++) {
              const maxSkip = Math.max(0, totalPosts - remainingNeeded * 2);
              const randomSkip = Math.floor(Math.random() * (maxSkip + 1));
              
              const randomQuery = db.collection('posts').aggregate()
                .match(randomPostsMatchConditions)
                .sort({ createTime: -1 })
                .skip(randomSkip)
                .limit(remainingNeeded * 2);
              
              const randomRes = await randomQuery.end();
              const batchPosts = randomRes.list || [];
              const newPosts = batchPosts.filter(p => !existingIds.has(p._id));
              candidatePosts = candidatePosts.concat(newPosts);
              newPosts.forEach(p => existingIds.add(p._id));
            }
          }
          
          // 从候选帖子中彻底随机打乱并选择（使用 Fisher-Yates shuffle 算法）
          const shuffled = candidatePosts.slice();
          for (let i = shuffled.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = shuffled[i];
            shuffled[i] = shuffled[j];
            shuffled[j] = temp;
          }
          randomPosts = shuffled.slice(0, Math.min(RANDOM_COUNT, shuffled.length));
        }
      } catch (randomError) {
        console.error('❌ [getPostList] 获取随机帖子失败:', randomError);
      }
      
      // 3. 混合帖子：真正随机混合时间顺序和随机帖子
      if (randomPosts.length > 0) {
        // 创建所有帖子的合并列表
        const allPosts = timeOrderedPosts.concat(randomPosts);
        
        // 使用 Fisher-Yates shuffle 算法真正随机打乱
        for (let i = allPosts.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const temp = allPosts[i];
          allPosts[i] = allPosts[j];
          allPosts[j] = temp;
        }
        
        posts = allPosts;
      } else {
        posts = timeOrderedPosts.slice();
      }
    } else {
      // 有筛选条件时：只返回时间顺序的帖子
      const timeOrderedQuery = query.sort(
        isActivityQuery
          ? { activityOrder: 1, activitySortTime: -1, createTime: -1 }
          : { createTime: -1 }
      )
        .skip(skip)
        .limit(limit);
      
      const timeOrderedRes = await timeOrderedQuery.end();
      posts = timeOrderedRes.list || [];
    }
    
    // 确保返回的帖子数量不超过 limit
    posts = posts.slice(0, limit);

    timings.selectMs = Date.now() - queryStart;
    const enrichStart = Date.now();
    const missingVotes = knownVotes ? [] : posts.filter(post => !checkedIds.has(post._id));
    const [authorSignatureMap, pageVotes] = await Promise.all([
      readMissingSignatures(posts),
      readPageVotes(openid, missingVotes)
    ]);
    const voterMap = knownVotes || confirmedVotes;
    if (pageVotes) pageVotes.forEach(id => voterMap.add(id));
    else timings.votesFailed = true;
    timings.enrichMs = Date.now() - enrichStart;

    // 处理帖子数据，并再次过滤被屏蔽用户（双重保险）
    let processedPosts = posts.map(post => {
      const authorName = post.authorName || post.authorNameSnapshot || '匿名用户';
      const authorAvatar = post.authorAvatar || post.authorAvatarSnapshot || '';
      const authorSignature = post.isAnonymous ? '' : (post.authorSignature || authorSignatureMap.get(post._openid) || '');
      const commentCount = post.commentCount || 0;
      const isVoted = voterMap.has(post._id);

      // 组诗字段兜底：返回全部段落，诗歌卡片需要完整翻页
      const seriesBlocksRaw = Array.isArray(post.seriesBlocks) ? post.seriesBlocks : [];
      const seriesBlocks = seriesBlocksRaw.map((b, idx) => ({
        id: b.id || `series-${idx}`,
        subtitle: b.subtitle || b.subTitle || '',
        content: b.content || '',
        poemTextStyles: b.poemTextStyles || [],
        highlightSentence: b.highlightSentence || (b.content ? String(b.content).split(/\r?\n/).find(l => l && l.trim()) || '' : ''),
        highlightLines: Array.isArray(b.highlightLines) ? b.highlightLines : []
      }));
      const seriesBlockCount = post.seriesBlockCount || seriesBlocksRaw.length || seriesBlocks.length;
      const isSeries = post.isSeries || seriesBlocks.length > 0;
      
      return {
        ...post,
        isSeries,
        seriesBlocks,
        seriesBlockCount,
        authorName,
        authorAvatar,
        authorSignature,
        commentCount,
        isVoted,
        tags: Array.isArray(post.tags) ? post.tags : []
      };
    });
    
    // 双重保险：前端再次过滤被屏蔽用户的帖子（包括匿名帖子的 realAuthorOpenid）
    if (blockedUserIds.length > 0) {
      processedPosts = processedPosts.filter(post => {
        // 检查普通帖子的 _openid
        if (blockedUserIds.includes(post._openid)) {
          return false;
        }
        // 检查匿名帖子的 realAuthorOpenid
        if (post.realAuthorOpenid && blockedUserIds.includes(post.realAuthorOpenid)) {
          return false;
        }
        return true;
      });
    }
    
    // --- 优化图片URL转换逻辑 ---
    const fileIDs = new Set(); // 使用 Set 避免重复 fileID
    
    processedPosts.forEach(post => {
      // 保证 imageUrls、originalImageUrls 一定为数组
      if (!Array.isArray(post.imageUrls)) post.imageUrls = post.imageUrls ? [post.imageUrls] : [];
      if (!Array.isArray(post.originalImageUrls)) post.originalImageUrls = post.originalImageUrls ? [post.originalImageUrls] : [];
      if (event.rawImages === true) return;
      
      // 收集所有需要转换的 fileID
      const urlsToCheck = [
        ...post.imageUrls,
        ...post.originalImageUrls,
        post.imageUrl,
        post.originalImageUrl,
        post.authorAvatar,
        post.authorSignature, // 添加签名URL
        post.poemBgImage
      ].filter(url => typeof url === 'string' && url.startsWith('cloud://'));
      
      urlsToCheck.forEach(url => fileIDs.add(url));
    });

    const mediaStart = Date.now();
    if (event.rawImages !== true && fileIDs.size > 0) {
      try {
        const fileListResult = await cloud.getTempFileURL({ fileList: Array.from(fileIDs) });
        const urlMap = new Map();
        
        fileListResult.fileList.forEach(item => {
          if (item.status === 0) {
            urlMap.set(item.fileID, item.tempFileURL);
          }
        });

        // 批量转换所有帖子的图片URL
        processedPosts.forEach(post => {
          const convertUrl = (url) => urlMap.get(url) || url;
          
          if (post.imageUrl) post.imageUrl = convertUrl(post.imageUrl);
          if (post.originalImageUrl) post.originalImageUrl = convertUrl(post.originalImageUrl);
          if (post.authorAvatar) post.authorAvatar = convertUrl(post.authorAvatar);
          if (post.authorSignature) post.authorSignature = convertUrl(post.authorSignature); // 转换签名URL
          if (post.poemBgImage) post.poemBgImage = convertUrl(post.poemBgImage);
          
          if (Array.isArray(post.imageUrls)) {
            post.imageUrls = post.imageUrls.map(convertUrl);
          }
          if (Array.isArray(post.originalImageUrls)) {
            post.originalImageUrls = post.originalImageUrls.map(convertUrl);
          }
        });
      } catch (fileError) {
        timings.mediaFailed = true;
      }
    }

    timings.mediaMs = Date.now() - mediaStart;
    timings.posts = processedPosts.length;
    timings.ok = true;
    return {
      success: true,
      posts: processedPosts
    };

  } catch (e) {
    timings.error = e.code || e.name;
    return {
      success: false,
      error: {
        message: e.message,
        stack: e.stack
      }
    };
  } finally {
    console.log('[getPostList]', JSON.stringify({ ...timings, ms: Date.now() - start }));
  }
};

exports.main = withPostResponse(exports.main);
