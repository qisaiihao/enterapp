// 云函数入口文件
const cloud = require('wx-server-sdk');
const { getUserDefaultAvatar, needsDefaultAvatar } = require('./_lib/default-avatar');
const { ensureDefaultPortfolio } = require('./_lib/ensure-default-portfolio');
const { recordSuccessfulLogin } = require('./_lib/login-audit');
const { normalizePoemId, saveWithPoemIdCheck, poemIdFailure } = require('./_lib/poem-id');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = cloud.database();

async function ensureUserPortfolio(openid) {
  try {
    await ensureDefaultPortfolio(db, openid);
  } catch (error) {
    // 账号已保存；作品集暂时不可用时由首次打开列表再次补建。
    console.error('❌ [registerUser] 初始化默认作品集失败:', error);
  }
}

// 云函数入口函数
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const { poemId: requestedPoemId, password, nickName, avatarFileID, phoneNumber, openid: providedOpenid, githubUsername, githubAvatar, githubEmail } = event;

  console.log('🔍 [registerUser] 收到注册请求:', { poemId: requestedPoemId, nickName, password: password ? '***' : 'undefined', phoneNumber: phoneNumber ? '***' : 'undefined', providedOpenid: providedOpenid ? '***' : 'undefined' });

  if (!requestedPoemId || !password || !nickName) {
    return {
      success: false,
      message: 'Poem ID、密码和昵称不能为空',
      code: 'MISSING_FIELDS'
    };
  }

  try {
    const poemId = normalizePoemId(requestedPoemId);
    const users = db.collection('users');
    const trimmedPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';

    // 获取当前用户的openid（优先使用传入的 openid，用于 GitHub 登录）
    const openid = providedOpenid || wxContext.OPENID || event.openid;
    if (!openid) {
      return {
        success: false,
        message: '无法获取用户标识，请重新登录',
        code: 'NO_OPENID'
      };
    }

    // 并行检查手机号占用与 openid 是否已注册，压缩 3 秒超时预算下的数据库串行耗时。
    const [phoneCheckRes, existingOpenidRes] = await Promise.all([
      trimmedPhone
        ? users.where({ phoneNumber: trimmedPhone }).limit(1).get()
        : Promise.resolve({ data: [] }),
      users.where({ _openid: openid }).limit(2).get()
    ]);

    if (trimmedPhone) {
      if (phoneCheckRes.data.length > 0) {
        console.log('❌ [registerUser] 手机号已存在');
        return {
          success: false,
          message: '该手机号已注册，请直接登录',
          code: 'PHONE_ALREADY_EXISTS'
        };
      }
      console.log('✅ [registerUser] 手机号可用');
    }

    if (existingOpenidRes.data.length > 0) {
      // Completing an existing account is allowed only for the identity proved by WeChat.
      // A client-provided openid (including a GitHub or anonymous ID) is not proof of ownership.
      if (!wxContext.OPENID || wxContext.OPENID !== openid) {
        return { success: false, message: '账号已存在，请直接登录', code: 'ACCOUNT_EXISTS' };
      }
      if (existingOpenidRes.data.length > 1) {
        return { success: false, code: 'AMBIGUOUS_ACCOUNT', message: '账号信息重复，请联系管理员处理' };
      }
      // 用户已存在，更新信息
      console.log('🔍 [registerUser] 用户已存在，更新信息');
      const existingUser = existingOpenidRes.data[0];
      const resolvedAvatarUrl = avatarFileID || (needsDefaultAvatar(existingUser.avatarUrl) ? getUserDefaultAvatar(openid) : existingUser.avatarUrl);
      const updateData = {
        poemId: poemId,
        password: password,
        nickName: nickName,
        avatarUrl: resolvedAvatarUrl,
        updateTime: new Date()
      };

      // 如果提供了手机号，添加到更新数据中
      if (trimmedPhone) {
        updateData.phoneNumber = trimmedPhone;
        updateData.isPhoneVerified = true;
      }

      // 如果提供了 GitHub 信息，添加到更新数据中
      if (githubUsername) updateData.githubUsername = githubUsername;
      if (githubAvatar) updateData.githubAvatar = githubAvatar;
      if (githubEmail) updateData.githubEmail = githubEmail;

      await saveWithPoemIdCheck(db, poemId, existingUser._id,
        () => users.where({ _id: existingUser._id, _openid: openid }).update({ data: updateData }));

      const userInfo = Object.assign({}, existingUser, updateData);
      const { password: _, ...safeUserInfo } = userInfo;

      await Promise.all([
        ensureUserPortfolio(openid),
        recordSuccessfulLogin({ db, user: userInfo, event, context, wxContext, loginMethod: 'register' })
      ]);

      return {
        success: true,
        message: '账号信息更新成功',
        userInfo: safeUserInfo,
        openid: openid
      };
    } else {
      // 创建新用户
      console.log('🔍 [registerUser] 创建新用户');
      const now = new Date();
      const createData = {
        newUserGuide: 'community',
        _openid: openid,
        poemId: poemId,
        password: password,
        nickName: nickName,
        avatarUrl: avatarFileID || getUserDefaultAvatar(openid),
        growthCounts: { seed: 0, leaf: 0, flower: 0, peach: 0 },
        showGrowthStats: false,
        growthUpdatedAt: db.serverDate(),
        createTime: now
      };

      // 如果提供了手机号，添加到创建数据中
      if (trimmedPhone) {
        createData.phoneNumber = trimmedPhone;
        createData.isPhoneVerified = true;
      }

      // 如果提供了 GitHub 信息，添加到创建数据中
      if (githubUsername) createData.githubUsername = githubUsername;
      if (githubAvatar) createData.githubAvatar = githubAvatar;
      if (githubEmail) createData.githubEmail = githubEmail;

      const addResult = await saveWithPoemIdCheck(db, poemId, undefined, () => users.add({ data: createData }));
      const createdId = addResult && (addResult._id || addResult.id);
      let userInfo;
      if (createdId) {
        userInfo = Object.assign({ _id: createdId }, createData, { growthUpdatedAt: now });
      } else {
        const newUserRes = await users.where({ _openid: openid }).limit(1).get();
        userInfo = newUserRes.data[0];
      }

      const { password: _, ...safeUserInfo } = userInfo;

      await Promise.all([
        ensureUserPortfolio(openid),
        recordSuccessfulLogin({ db, user: userInfo, event, context, wxContext, loginMethod: 'register' })
      ]);

      return {
        success: true,
        message: '注册成功',
        userInfo: safeUserInfo,
        openid: openid
      };
    }

  } catch (error) {
    const failure = poemIdFailure(error);
    if (failure) return failure;
    if (error.code === 'LOGIN_AUDIT_UNAVAILABLE') return { success: false, code: error.code, message: '账号已保存，登录记录暂时无法保存，请稍后使用账号密码登录' };
    console.error('❌ [registerUser] 注册失败:', error);
    return {
      success: false,
      message: '注册失败，请重试',
      code: 'REGISTER_ERROR',
      error: error.message
    };
  }
};
