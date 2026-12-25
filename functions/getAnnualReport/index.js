'use strict';

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database({ throwOnNotFound: false });
const YEAR = 2026;
const denied = { success: false, code: 'AUTH_REQUIRED' };
const pending = { success: false, code: 'NOT_READY' };

// CloudBase can supply the App session only in the invocation context.
// Never read these fields from the client event.
function runtimeEnv(value) {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; }
  catch (_) {
    const env = {};
    for (const entry of value.split(';')) {
      const i = entry.indexOf('=');
      if (i > 0) env[entry.slice(0, i)] = entry.slice(i + 1);
    }
    return env;
  }
}

// Match the session selected by the app. A bound WeChat identity always takes
// precedence. TCB anonymous client IDs are not WeChat openids.
async function currentUser(event, wx) {
  const { openid, userId } = event;
  if (typeof openid !== 'string' || !openid || openid === '123456' || openid.length > 128) return null;
  const { data } = await db.collection('users').where({ _openid: openid })
    .field({ _id: true, wechatOpenId: true, wechatLoginDisabled: true }).limit(2).get();
  if (data.length !== 1) return null;
  const user = data[0];
  if (userId && userId !== user._id) return null;
  if (wx.OPENID) {
    const bound = user.wechatOpenId || (!user.wechatLoginDisabled && openid);
    return wx.OPENID === bound ? user : null;
  }
  if (!wx.TCB_UUID && !wx.CUSTOM_USER_ID && !process.env.TCB_UUID) return null;
  return userId === user._id ? user : null;
}

exports.main = async (event = {}, context = {}) => {
  const { year, part = 0 } = event;
  if (year !== YEAR || !Number.isSafeInteger(part) || part < 0 || part > 999) return { success: false, code: 'INVALID' };
  const wx = cloud.getWXContext() || {};
  const env = runtimeEnv(context.environment);
  const legacy = runtimeEnv(context.environ);
  const user = await currentUser(event, {
    OPENID: wx.OPENID || env.WX_OPENID || legacy.WX_OPENID,
    TCB_UUID: wx.TCB_UUID || env.TCB_UUID || legacy.TCB_UUID,
    CUSTOM_USER_ID: wx.CUSTOM_USER_ID
  });
  if (!user) return denied;
  const reports = db.collection('annual_reports');
  const key = [YEAR, user._id, part].join('-');
  const [job, result] = await Promise.all([reports.doc('prepare-' + YEAR).get(), reports.doc(key).get()]);
  if (job.data?.status !== 'ready') return pending;
  const row = result.data;
  if (!row) return { success: false, code: 'NO_REPORT' };
  if (row.userId !== user._id || row.year !== YEAR || row.part !== part) return denied;
  return { success: true, data: row.data, part, parts: row.parts };
};
