const { createPostsDatabase } = require('./_lib/posts');
const cloud = require('wx-server-sdk');
const { randomBytes } = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = createPostsDatabase(cloud.database());
const BATCH = 16;
const RETRIES = [15, 60, 240].map(minutes => minutes * 60000);
const LEASE_MS = 90000;

function profilePatch(user, fields) {
  const patch = {};
  if (fields.includes('nickName') && String(user.nickName || '').trim()) {
    patch.authorName = patch.authorNameSnapshot = user.nickName.trim();
  }
  if (fields.includes('avatarUrl')) patch.authorAvatar = patch.authorAvatarSnapshot = user.avatarUrl || '';
  if (fields.includes('signatureUrl')) patch.authorSignature = user.signatureUrl || '';
  return patch;
}

async function getJob(tx, id) {
  return (await tx.collection('background_jobs').where({ _id: id }).limit(1).get()).data[0];
}

async function claim(id, token) {
  return db.runTransaction(async tx => {
    const job = await getJob(tx, id);
    if (!job || !(job.nextAt <= Date.now())) return null;
    await tx.collection('background_jobs').doc(id).update({ data: {
      status: 'running', token, nextAt: Date.now() + LEASE_MS
    } });
    return job.version;
  });
}

async function processBatch(id, version, token, pause) {
  return db.runTransaction(async tx => {
    const job = await getJob(tx, id);
    if (!job || job.version !== version || job.token !== token) return { status: 'superseded' };
    const ref = tx.collection('background_jobs').doc(id);
    const user = (await tx.collection('users').where({ _id: id }).limit(1).get()).data[0];
    if (!user || !user._openid) {
      await ref.remove();
      return { status: 'cancelled' };
    }
    const patch = profilePatch(user, job.fields);
    const where = { _openid: user._openid, isAnonymous: db.command.neq(true) };
    if (job.cursor) where._id = db.command.gt(job.cursor);
    const { data: posts } = await tx.collection('posts').where(where).orderBy('_id', 'asc')
      .field({ _id: true, _openid: true, schemaVersion: true, isAnonymous: true }).limit(BATCH).get();
    let updated = 0;
    for (const post of posts) {
      if (post.isAnonymous || post._openid !== user._openid || !Object.keys(patch).length) continue;
      await tx.collection('posts').doc(post._id).update({ data: patch });
      updated++;
    }
    if (posts.length < BATCH) {
      await ref.remove();
      return { status: 'done', updated };
    }
    // 进度和本批帖子一起提交。超时中断后只需从上次成功的游标恢复。
    await ref.update({ data: {
      cursor: posts[posts.length - 1]._id, attempts: 0,
      status: pause ? 'queued' : 'running', nextAt: Date.now() + (pause ? 0 : LEASE_MS)
    } });
    return { status: pause ? 'queued' : 'running', updated };
  });
}

async function runJob(id, deadline) {
  const token = randomBytes(12).toString('hex');
  const version = await claim(id, token);
  if (!version) return { status: 'skipped', updated: 0 };
  let updated = 0;
  try {
    while (true) {
      const batch = await processBatch(id, version, token, Date.now() >= deadline);
      updated += batch.updated || 0;
      if (batch.status !== 'running') return { status: batch.status, updated };
    }
  } catch (error) {
    const lastError = String(error.errCode || error.code || error.name).slice(0, 60);
    const status = await db.runTransaction(async tx => {
      const job = await getJob(tx, id);
      if (!job || job.version !== version || job.token !== token) return 'superseded';
      const delay = RETRIES[job.attempts];
      const status = delay ? 'queued' : 'failed';
      await tx.collection('background_jobs').doc(id).update({ data: {
        status, attempts: job.attempts + 1, lastError,
        nextAt: delay ? Date.now() + delay : db.command.remove()
      } });
      return status;
    });
    console.warn('[profile-sync] batch failed', { status, lastError });
    return { status, updated, failed: true };
  }
}

exports.main = async (event = {}, context = {}) => {
  const start = Date.now();
  const deadline = start + 40000;
  const wxContext = cloud.getWXContext();
  const caller = wxContext.OPENID || context.OPENID || (wxContext.claims && wxContext.claims.openid);
  const timer = !caller && event.Type === 'Timer' && event.TriggerName === 'profile-sync-recovery';
  let tasks;
  if (timer) {
    tasks = (await db.collection('background_jobs').where({ nextAt: db.command.lte(start) })
      .orderBy('nextAt', 'asc').limit(20).get()).data;
  } else {
    const openid = caller || event.openid;
    if (!openid || !event.userId || (caller && event.openid && caller !== event.openid)) {
      return { success: false, code: 'FORBIDDEN' };
    }
    const user = (await db.collection('users').where({ _id: event.userId, _openid: openid }).limit(1).get()).data[0];
    if (!user) return { success: false, code: 'USER_NOT_FOUND' };
    tasks = [{ _id: user._id }];
  }
  let updated = 0;
  let failed = 0;
  let processed = 0;
  for (const job of tasks) {
    if (Date.now() >= deadline) break;
    try {
      const result = await runJob(job._id, deadline);
      updated += result.updated;
      if (result.failed) failed++;
      processed++;
    } catch (error) {
      failed++;
      console.error('[profile-sync] claim or recovery', error.code || error.name);
    }
  }
  const metrics = { timer, processed, updated, failed, ms: Date.now() - start };
  if (timer) metrics.oldestMs = tasks.length ? start - Math.min(...tasks.map(job => job.createdAt)) : 0;
  console.log('[profile-sync]', metrics);
  return { success: failed === 0, updated, processed, failed };
};
