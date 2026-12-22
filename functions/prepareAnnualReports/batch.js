'use strict';

const { buildReport, isEligible, joinedAt, YEAR, CUTOFF } = require('./report');
const COLLECTION = 'annual_reports';
const JOB = 'prepare-' + YEAR;
const START = CUTOFF + 2 * 3600000;
const PAGE = 100;
const FIELDS = {
  _openid: true, title: true, content: true, createTime: true, isOriginal: true, isPoem: true,
  isHidden: true, isDeleted: true, auditStatus: true, mergedToSeriesId: true, votes: true,
  highlightLines: true, highlightSentence: true, backgroundColor: true, textColor: true, seriesBlocks: true
};
const USER_FIELDS = {
  _openid: true, nickName: true, avatarUrl: true, signatureUrl: true, bio: true, createTime: true, createdAt: true
};

// Cursor paging is independent of the UI's profile limit and does not skip pages on deletion.
async function* pages(db, name, fields, condition = {}) {
  let cursor;
  for (;;) {
    const filter = cursor ? { ...condition, _id: db.command.gt(cursor) } : condition;
    const { data } = await db.collection(name).where(filter).field(fields).orderBy('_id', 'asc').limit(PAGE).get();
    if (!data.length) return;
    yield data;
    if (data.length < PAGE) return;
    cursor = data[data.length - 1]._id;
  }
}

// Keep each response small even for an author with hundreds of long poems.
// All parts are loaded at the cover. Publish part 0 last so a failed write is never playable.
async function saveSnapshot(db, user, report) {
  const data = Array.from(JSON.stringify(report));
  const size = 100000;
  const parts = Math.ceil(data.length / size);
  for (let part = parts - 1; part >= 0; part--) {
    const id = [YEAR, user._id, part].join('-');
    await db.collection(COLLECTION).doc(id).set({ data: {
      userId: user._id, year: YEAR, parts, part, data: data.slice(part * size, (part + 1) * size).join('')
    } });
  }
}

async function generate(db, write = saveSnapshot) {
  const groups = new Map();
  for await (const rows of pages(db, 'posts', FIELDS, { isOriginal: true })) {
    for (const post of rows) {
      if (!isEligible(post)) continue;
      if (!groups.has(post._openid)) groups.set(post._openid, []);
      groups.get(post._openid).push(post);
    }
  }
  const counts = { prepared: 0, poems: 0, skipped: 0, failed: 0 };
  for await (const users of pages(db, 'users', USER_FIELDS)) {
    for (let i = 0; i < users.length; i += 8) {
      await Promise.all(users.slice(i, i + 8).map(async user => {
        if (!user._openid || user._openid === '123456' || joinedAt(user) >= CUTOFF) {
          counts.skipped++;
          return;
        }
        const report = buildReport(user, groups.get(user._openid) || []);
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await write(db, user, report);
            counts.prepared++;
            counts.poems += report.total;
            return;
          } catch (err) {
            if (attempt === 2) {
              counts.failed++;
              console.warn('snapshot write failed', err.errCode || err.code || 'unknown');
            } else await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
          }
        }
      }));
    }
  }
  return counts;
}

async function runOnce(db, now = Date.now()) {
  if (now < START - 60000) return { status: 'scheduled' };
  const ref = db.collection(COLLECTION).doc(JOB);
  const claimed = await db.runTransaction(async tx => {
    const job = tx.collection(COLLECTION).doc(JOB);
    const { data } = await job.get();
    if (data && (data.status === 'ready' || (data.status === 'running' && now - data.startedAt < 660000))) return false;
    await job.set({ data: { status: 'running', startedAt: now } });
    return true;
  });
  if (!claimed) return { status: 'duplicate' };
  try {
    const counts = await generate(db);
    if (counts.failed) throw new Error('INCOMPLETE_SNAPSHOTS');
    const data = { status: 'ready', startedAt: now, finishedAt: Date.now(), ...counts };
    await ref.set({ data });
    return data;
  } catch (err) {
    await ref.set({ data: { status: 'failed', startedAt: now, failedAt: Date.now() } });
    throw err;
  }
}
module.exports = { generate, runOnce, saveSnapshot, JOB, COLLECTION, START };
