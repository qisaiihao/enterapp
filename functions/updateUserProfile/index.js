const cloud = require('wx-server-sdk');
const { handlePasswordAction } = require('./password');
const { normalizePoemId, saveWithPoemIdCheck, poemIdFailure } = require('./_lib/poem-id');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = cloud.database();

// 用户只保存两种卡片的设置。旧帖按高度比例定位的 y 字段仅在读取旧帖时兼容。
function normalizeSignatureCard(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) return null;
  const { size, position } = card;
  if (position != null && (!Number.isFinite(position.x) || !Number.isFinite(position.bottom))) return null;
  return {
    visible: card.visible !== false,
    size: Number.isFinite(size) ? Math.max(25, Math.min(150, Math.round(size))) : 100,
    position: position == null ? null : {
      x: Math.max(0, Math.min(1, position.x)),
      bottom: Math.max(0, position.bottom)
    }
  };
}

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

// 平台检测和兼容性处理
function getDatabaseAndContext() {
  // 检查是否是TCB调用（H5/APP环境）
  if (global.tcb) {
    return {
      db: global.tcb.database(),
      isTCB: true
    };
  }

  // 微信小程序环境
  return {
    db: db,
    isTCB: false
  };
}

// 获取用户ID的兼容函数
function getUserId(wxContext, event, context) {
  // 优先级：event.openid > context.OPENID > wxContext.OPENID > wxContext.claims.openid
  let openid = event.openid || context.OPENID || wxContext.OPENID || (wxContext.claims && wxContext.claims.openid);

  return openid;
}

// 更新用户资料
exports.main = async (event = {}, context = {}) => {
  const wxContext = cloud.getWXContext();

  // 获取兼容的数据库实例和上下文
  const { db: database, isTCB } = getDatabaseAndContext();

  // 获取用户标识
  const openid = getUserId(wxContext, event, context);

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户身份信息，请重新登录',
      code: 'NO_OPENID'
    };
  }

  if (event.action === 'getPasswordStatus' || event.action === 'updatePassword') {
    return handlePasswordAction(database, openid, event);
  }
  if (event.action === 'advanceGuide') {
    // 只有实际开始这一段的设备能领取，旧账号没有 newUserGuide 字段。
    const users = database.collection('users');
    const transitions = { start: { community: 'invite' }, later: { invite: 'write' }, practice: { invite: 'done', write: 'done' } };
    const steps = transitions[event.step];
    if (!steps) return { success: false };
    for (const [from, to] of Object.entries(steps)) {
      const result = await users.where({ _openid: openid, newUserGuide: from }).update({ data: { newUserGuide: to } });
      if (result.stats?.updated || result.updated) return { success: true, from, stage: to };
    }
    const current = await users.where({ _openid: openid }).field({ newUserGuide: true }).limit(1).get();
    return { success: true, stage: current.data[0]?.newUserGuide || 'done' };
  }
  // 密码只能经专用流程写入，普通资料保存不能跳过原密码检查。
  if (['password', 'passwordHash', 'passwordSalt', 'newPassword', 'oldPassword'].some(key =>
    Object.prototype.hasOwnProperty.call(event, key))) {
    return { success: false, code: 'PASSWORD_ACTION_REQUIRED', message: '请通过修改密码入口设置或修改密码' };
  }

  const {
    avatarUrl,
    nickName,
    birthday,
    bio,
    signatureUrl,
    signatureLayout,
    occupation,
    region,
    school,
    poemId: requestedPoemId,
    appBackgroundUrl,
    appBackgroundMode,
    clearAppBackground,
    showGrowthStats,
    showNonOriginalPoems
  } = event;

  try {
    const updateData = {};
    const poemId = normalizePoemId(requestedPoemId);

    // Only add fields to the update object if they are provided
    if (avatarUrl) {
      updateData.avatarUrl = avatarUrl; // This is the new fileID
    }
    if (nickName) {
      updateData.nickName = nickName;
    }
    if (birthday) {
      updateData.birthday = birthday;
    }
    if (bio) {
      updateData.bio = bio;
    }
    if (signatureUrl !== undefined) {
      updateData.signatureUrl = signatureUrl || '';
    }
    if (signatureLayout !== undefined) {
      const excerpt = normalizeSignatureCard(signatureLayout && signatureLayout.excerpt);
      const full = normalizeSignatureCard(signatureLayout && signatureLayout.full);
      if (!excerpt || !full) {
        return { success: false, code: 'INVALID_SIGNATURE_LAYOUT', message: '签名位置无效，请重新调整' };
      }
      // 整体替换，确保重置后的 null 位置可以再次改成对象。布局不回写到各个帖子。
      updateData.signatureLayout = database.command.set({ excerpt, full });
    }
    if (occupation !== undefined) {
      updateData.occupation = occupation;
    }
    if (region !== undefined) {
      updateData.region = region;
    }
    if (school !== undefined) {
      updateData.school = school;
    }

    if (poemId) {
      updateData.poemId = poemId;
    }
    if (showGrowthStats !== undefined) {
      updateData.showGrowthStats = showGrowthStats === true;
    }
    if (showNonOriginalPoems !== undefined) {
      updateData.showNonOriginalPoems = showNonOriginalPoems === true;
    }

    if (clearAppBackground) {
      updateData.appBackgroundUrl = '';
      updateData.appBackgroundMode = '';
    } else if (appBackgroundUrl !== undefined) {
      const normalizedBackgroundUrl = normalizeAppBackgroundUrl(appBackgroundUrl);
      updateData.appBackgroundUrl = normalizedBackgroundUrl;
      updateData.appBackgroundMode = normalizeAppBackgroundMode(appBackgroundMode, normalizedBackgroundUrl);
    }

    // Check if there is anything to update
    if (Object.keys(updateData).length === 0) {
      return { success: false, message: '没有需要更新的内容' };
    }

    const users = database.collection('users');
    const fields = ['nickName', 'avatarUrl', 'signatureUrl'].filter(key => key in updateData);
    let userId;
    if (poemId || fields.length || signatureLayout !== undefined) {
      const { data: matches } = await users.where({ _openid: openid }).limit(2).get();
      if (matches.length === 0) return { success: false, code: 'USER_NOT_FOUND', message: '账号不存在，请重新登录' };
      if (matches.length > 1) return { success: false, code: 'AMBIGUOUS_ACCOUNT', message: '账号信息重复，请联系管理员处理' };
      userId = matches[0]._id;
      if (matches[0].poemId === poemId) delete updateData.poemId;
    }
    const filter = userId ? { _id: userId, _openid: openid } : { _openid: openid };
    let queued = false;
    if (Object.keys(updateData).length) {
      queued = await saveWithPoemIdCheck(database, updateData.poemId, userId, () => {
        if (!fields.length) return users.where(filter).update({ data: updateData });
        return database.runTransaction(async tx => {
          const user = tx.collection('users').doc(userId);
          const current = (await user.get()).data;
          if (!current || current._openid !== openid) throw new Error('账号信息已变化');
          const changed = fields.filter(key => current[key] !== updateData[key]);
          const jobs = tx.collection('background_jobs');
          const previous = changed.length && (await jobs.where({ _id: userId }).limit(1).get()).data[0];
          await user.update({ data: updateData });
          if (!changed.length) return false;
          // 新版本从头扫描。保留上一版未同步完的字段，具体值由执行时的用户记录提供。
          await jobs.doc(userId).set({ data: {
            version: (previous ? previous.version : 0) + 1,
            fields: [...new Set([...(previous ? previous.fields : []), ...changed])],
            status: 'queued', attempts: 0, cursor: '', nextAt: Date.now(),
            createdAt: previous ? previous.createdAt : Date.now()
          } });
          return true;
        });
      });
    }
    if (queued === true) {
      cloud.callFunction({ name: 'syncUserPostsMetadata', data: { userId, openid } })
        .catch(error => console.warn('[updateUserProfile] sync wakeup', error.code || error.name));
    }

    return {
      success: true,
      message: '用户资料更新成功',
      platform: isTCB ? 'TCB' : 'WeApp'
    };

  } catch (e) {
    const failure = poemIdFailure(e);
    if (failure) return { ...failure, platform: isTCB ? 'TCB' : 'WeApp' };
    console.error('[updateUserProfile] save failed', e.code || e.name);
    return {
      success: false,
      message: '数据库更新失败: ' + (e.message || '未知错误'),
      error: e.message || e.toString(),
      platform: isTCB ? 'TCB' : 'WeApp'
    };
  }
};
