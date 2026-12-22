const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database(), { publicOnly: true });
const _ = db.command;
const $ = db.command.aggregate;

async function loadFollowing(openid) {
  const ids = [];
  for (let skip = 0; skip < 200; skip += 100) {
    const { data } = await db.collection('follows').where({ followerId: openid })
      .orderBy('createTime', 'desc').orderBy('_id', 'desc')
      .skip(skip).limit(100).field({ followedId: true }).get();
    ids.push(...data.map(row => row.followedId));
    if (data.length < 100) break;
  }
  return ids;
}

async function loadAuthors(openid, ids) {
  const [profiles, latest, blocked] = await Promise.all([
    db.collection('users').where({ _openid: _.in(ids) })
      .field({ _openid: true, nickName: true, avatarUrl: true }).limit(ids.length).get(),
    db.collection('posts').aggregate().match({
      _openid: _.in(ids), isAnonymous: _.nin([true, 'true']),
      auditStatus: 'approved', isHidden: _.neq(true), isDeleted: _.neq(true)
    }).group({ _id: '$_openid', lastPostTime: $.max('$createTime') })
      .limit(ids.length).end(),
    db.collection('blocks').where({ blockerId: openid, blockedId: _.in(ids) })
      .field({ blockedId: true }).limit(ids.length).get()
  ]);
  const users = new Map(profiles.data.map(row => [row._openid, row]));
  for (const row of blocked.data) users.delete(row.blockedId);
  const times = new Map(latest.list.map(row => [row._id, row.lastPostTime]));
  return ids.filter(id => users.has(id)).map(id => ({
    _openid: id,
    nickName: users.get(id).nickName || '微信用户',
    avatarUrl: users.get(id).avatarUrl || '',
    lastPostTime: times.get(id) || null
  }));
}

/**
 * 获取关注用户列表（按最近发帖时间排序）
 * 用于关注页顶部的头像栏展示
 */
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const openid = event.openid || wxContext.OPENID;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  const { limit = 50 } = event;

  try {
    const ids = [...new Set(await loadFollowing(openid))].filter(Boolean);
    const batches = [];
    for (let i = 0; i < ids.length; i += 100) {
      batches.push(loadAuthors(openid, ids.slice(i, i + 100)));
    }
    const authors = [].concat(...await Promise.all(batches));
    // 同一发帖时间沿用关注顺序。先合并所有批次，再截取头像栏。
    const users = authors.sort((a, b) => new Date(b.lastPostTime || 0) - new Date(a.lastPostTime || 0))
      .slice(0, limit);

    await enrichAvatarUrls(users);

    return {
      success: true,
      users,
      total: users.length
    };

  } catch (error) {
    console.error('获取关注用户列表失败:', error);
    return {
      success: false,
      message: '获取用户列表失败',
      error: error.message
    };
  }
};

// 处理头像URL
async function enrichAvatarUrls(list) {
  const fileIDs = Array.from(new Set(
    list
      .filter(user => user.avatarUrl && user.avatarUrl.startsWith('cloud://'))
      .map(user => user.avatarUrl)
  ));

  if (fileIDs.length === 0) {
    return;
  }

  try {
    const tempUrls = await cloud.getTempFileURL({ fileList: fileIDs });
    const urlMap = new Map();

    tempUrls.fileList.forEach(file => {
      if (file.status === 0) {
        urlMap.set(file.fileID, file.tempFileURL);
      }
    });

    list.forEach(user => {
      if (user.avatarUrl && urlMap.has(user.avatarUrl)) {
        user.avatarUrl = urlMap.get(user.avatarUrl);
      }
    });
  } catch (error) {
    console.error('处理头像URL失败:', error);
  }
}

exports.main = withPostResponse(exports.main);
