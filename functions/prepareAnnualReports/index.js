'use strict';

const cloud = require('wx-server-sdk');
const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const { runOnce, JOB, COLLECTION, START } = require('./batch');
const { YEAR, buildReport } = require('./report');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database({ throwOnNotFound: false }), { publicOnly: true });

exports.main = withPostResponse(async (event = {}) => {
  const ctx = cloud.getWXContext();
  if (ctx.OPENID || ctx.TCB_UUID || ctx.UID || ctx.CUSTOM_USER_ID || process.env.TCB_UUID) return { status: 'forbidden' };
  if (event.action === 'check') {
    const sample = buildReport({ _openid: 'sample' }, [{
      _openid: 'sample', isOriginal: true, isPoem: true, content: '水面上的晚风', createTime: '2026-01-01'
    }]);
    const { data } = await db.runTransaction(tx => tx.collection(COLLECTION).doc(JOB).get());
    return { year: YEAR, start: new Date(START).toISOString(), words: sample.cloud.length, status: data?.status || 'scheduled' };
  }
  if (event.Type !== 'Timer' || event.TriggerName !== 'annual2026') return { status: 'forbidden' };
  return runOnce(db);
});
