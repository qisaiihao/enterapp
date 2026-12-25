'use strict';
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const { buildReport, CUTOFF } = require('../functions/prepareAnnualReports/report');
const { wordCloud } = require('../functions/prepareAnnualReports/words');
const { saveSnapshot, runOnce, JOB, START } = require('../functions/prepareAnnualReports/batch');
const { toPostView } = require('../functions/_shared/posts');
const { expandFields } = require('../functions/_shared/posts/query');
const { sample } = require('./annual-sample.cjs');
const { functions } = require('../cloudbaserc.annual.json');
const author = { _id: 'uid-a', _openid: 'owner', createTime: '2025-12-31T15:59:59Z', nickName: '河',
  bio: '一日一诗', signatureUrl: 'cloud://signature', password: 'sensitive' };
const base = { _openid: author._openid, isPoem: true, isOriginal: true, title: '湖', content: '第一行\n\n第二行\n第三行\n第四行' };
const posts = [
  { ...base, _id: 'a', createTime: '2025-12-31T15:59:59Z', highlightSentence: '第二行', votes: 100 },
  { ...base, _id: 'b', createTime: '2025-12-31T16:00:00Z', backgroundColor: '#aabBAA', votes: 8 },
  { ...base, _id: 'c', createTime: '2026-01-01T15:59:59Z', isSeries: true,
    seriesBlocks: [{ content: '水面' }, { content: '天空', highlightLines: ['天空'] }] },
  { ...base, _id: 'd', schemaVersion: 2, publishMode: 'poem', createTime: CUTOFF - 1, highlightLines: ['高光'], backgroundColor: '#AABBAA' },
  { ...base, _id: 'e', createTime: CUTOFF, votes: 100 },
  ...[{ visibility: 'self' }, { isAnonymous: true }, { isHidden: true }, { isDeleted: true }, { mergedToSeriesId: 'x' },
    { auditStatus: 'pending' }, { auditStatus: 'rejected' }, { isOriginal: false }, { publishMode: 'normal' },
    { visibility: 'society' }, { _openid: 'other' }, { createTime: 'bad' }].map((data, i) =>
    ({ ...base, _id: 'x' + i, createTime: '2026-01-01', votes: 100, ...data }))
].map(toPostView);
const report = buildReport(author, posts);
assert.equal(report.total, 3);
assert.equal(report.days, 2);
assert.equal(report.month, 1);
assert.equal(report.peak, 2);
assert.equal(report.together, 360);
assert.equal(report.joined, '2025-12-31');
const wechatAuthor = { _id: 'z0', _openid: 'empty0', createdAt: new Date('2025-09-14T16:00:00Z') };
const wechatReport = buildReport(wechatAuthor, []);
assert.equal(wechatReport.joined, '2025-09-15');
assert.equal(wechatReport.together, 467);
assert.equal(buildReport({ ...author, createdAt: wechatAuthor.createdAt }, []).joined, report.joined);
assert.equal(buildReport({ ...wechatAuthor, createTime: 'invalid' }, []).joined, wechatReport.joined);
assert.equal(report.grid.length, 371);
assert.equal(report.grid[3], 2);
assert.equal(report.grid[360], 1);
assert.equal(report.grid[361], -1);
assert.equal(report.color, '#AABBAA');
assert.equal(report.first.date, '2025-12-31');
assert.deepEqual(report.first.lines, ['第二行']);
assert.deepEqual(report.cards[0].lines, ['高光']);
assert.deepEqual(report.cards[1].lines, ['天空']);
assert.deepEqual(report.cards[2].lines, ['第一行','第二行','第三行']);
assert.deepEqual(report.appreciation, { counts: { seed: 0, leaf: 0, flower: 1, peach: 0 }, top: [2] });
assert.equal(JSON.stringify(report).includes('"votes"'), false);
const liked = votes => buildReport(author, votes.map((value, i) => ({
  ...base, _id: String(i), votes: value, createTime: CUTOFF - (i + 1) * 1000
}))).appreciation;
assert.deepEqual(liked([0, -1, null, undefined, NaN]), { counts: { seed: 0, leaf: 0, flower: 0, peach: 0 }, top: [] });
assert.deepEqual(liked([0, 1, 3, 4, 7, 8, 15, 16, 15, 24]), {
  counts: { seed: 2, leaf: 2, flower: 3, peach: 2 }, top: [9, 7, 6]
});
assert.deepEqual(liked([2, 0, 3]).top, [2, 0]);
assert.equal(report.signature, author.signatureUrl);
assert.equal(report.bio, author.bio);
assert.equal(JSON.stringify(report).includes('sensitive'), false);
assert.equal(sample(0).first, null);
assert.equal(sample(1).total, 1);
assert.equal(sample(48).cloud[0].word, '水面');
assert.deepEqual(sample(14).cloud, sample(14).cloud);
assert.equal(sample(123).total, 123);

// Frequency takes precedence over recency. A tie uses the latest swatch.
const frequent = buildReport(author, ['#2D293B', '#2d293b', '#15566D'].map((backgroundColor, index) => ({
  ...base, content: '树 风 雨', backgroundColor, createTime: '2026-01-0' + (index + 1)
})));
assert.equal(frequent.color, '#2D293B');
assert.equal(frequent.cloud[0].ink, frequent.color);
const themedReport = color => buildReport(author, [
  { ...base, createTime: '2026-01-01', content: '树 风 雨 水面 夜晚', backgroundColor: '#753130' },
  { ...base, createTime: '2026-02-01', content: '树 树 风 月光 远处 群山', backgroundColor: color }
]);
const purple = themedReport('#2d293b');
const blue = themedReport('#15566D');
assert.equal(purple.cloud[0].ink, '#2D293B');
assert.equal(blue.cloud[0].ink, '#15566D');
assert.deepEqual(purple.cloud.map(({ ink, ...word }) => word), blue.cloud.map(({ ink, ...word }) => word));
assert.ok(new Set(purple.cloud.map(w => w.ink)).size >= 3);
const uncolored = wordCloud(purple.cards);
assert.equal(uncolored[0].ink, '#4bb488');
assert.deepEqual(wordCloud(purple.cards, 'bad'), uncolored);
for (const color of ['#FFFFFF', '#000000', '#F9F2E0', '#D8CF00', '#ACCAB2', '#2D293B']) {
  const result = themedReport(color);
  assert.equal(result.color, color);
  for (const { ink } of result.cloud) {
    assert.match(ink, /^#[0-9A-F]{6}$/);
    const [r, g, b] = ink.slice(1).match(/../g).map(c => parseInt(c, 16) / 255)
      .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    const contrast = 1.05 / (.05 + .2126 * r + .7152 * g + .0722 * b);
    assert.ok(contrast >= 3, 'Pale ink on white: ' + ink);
  }
}
assert.deepEqual(functions[0].triggers, [{ name: 'annual2026', type: 'timer', config: '0 0 2 25 12 * 2026' }]);
assert.equal(new Date(START).toISOString(), '2026-12-24T18:00:00.000Z');

async function main() {
  const rows = new Map();
  const users = [author, wechatAuthor, { _id: 'late', _openid: 'joined-late', createdAt: new Date(CUTOFF) },
    ...Array.from({ length: 122 }, (_, i) => ({ _id: 'z' + (i + 1), _openid: 'empty' + (i + 1) }))];
  const fixtures = { users, blocks: [], posts: [...posts, ...Array.from({ length: 120 }, (_, i) =>
    ({ ...posts[1], _id: 'z' + i, _openid: 'empty0' }))] };
  const db = {
    command: { gt: value => ({ gt: value }) },
    runTransaction: async action => action(db),
    collection(name) {
      return {
        doc(id) {
          assert.equal(name, 'annual_reports');
          return { get: async () => ({ data: rows.get(id) || null }), set: async ({ data }) => rows.set(id, data) };
        },
        where(filter) { this.list = fixtures[name].filter(p =>
          (!filter._id || p._id > filter._id.gt) && (!filter._openid || p._openid === filter._openid)); return this; },
        field(fields) {
          const selected = name === 'posts' ? expandFields(fields) : fields;
          this.list = this.list.map(row => Object.fromEntries(Object.entries(row)
            .filter(([key]) => key === '_id' || selected[key])));
          return this;
        },
        orderBy() { this.list.sort((a,b) => a._id < b._id ? -1 : 1); return this; },
        limit(n) { this.list = this.list.slice(0, n); return this; },
        get: async function() { return { data: this.list }; }
      };
    }
  };
  const wx = { OPENID: author._openid };
  const mock = { init() {}, database: () => db, getWXContext: () => wx, getTempFileURL: async () => ({ fileList: [] }) };
  function handler(name) {
    const file = path.resolve('functions', name, 'index.js');
    const local = createRequire(file);
    const api = {};
    new Function('exports','require',fs.readFileSync(file,'utf8'))(api, pkg => pkg === 'wx-server-sdk' ? mock : local(pkg));
    return api.main;
  }
  const read = handler('getAnnualReport');
  const prepare = handler('prepareAnnualReports');
  const request = { openid: 'owner', year: 2026 };
  assert.equal((await prepare({ Type: 'Timer', TriggerName: 'annual2026' })).status, 'forbidden');
  assert.equal((await runOnce(db, START - 86400000)).status, 'scheduled');
  assert.equal((await read(request)).code, 'NOT_READY');
  assert.equal(rows.size, 0);
  const job = await runOnce(db, START);
  assert.equal(job.prepared, 124);
  assert.equal(job.skipped, 1);
  assert.equal(rows.has('2026-late-0'), false);
  assert.equal(JSON.parse(rows.get('2026-z0-0').data).joined, wechatReport.joined);
  assert.equal(JSON.parse(rows.get('2026-z0-0').data).together, wechatReport.together);
  assert.equal(job.poems, 123);
  assert.equal((await runOnce(db, START + 1000)).status, 'duplicate');
  assert.deepEqual(JSON.parse((await read(request)).data), report);
  assert.equal(rows.get(JOB).status, 'ready');
  assert.equal((await read({ ...request, openid: 'empty0' })).code, 'AUTH_REQUIRED');
  assert.equal((await read({ ...request, userId: 'z0' })).code, 'AUTH_REQUIRED');
  assert.equal((await read({ ...request, year: 2025 })).code, 'INVALID');
  delete wx.OPENID;
  wx.TCB_UUID = 'client';
  assert.equal((await read(request)).code, 'AUTH_REQUIRED');
  assert.equal((await read({ ...request, userId: author._id })).success, true);

  // Installed App builds replace the saved session with this lightweight response on startup.
  const profile = handler('getUserProfile');
  author.avatarUrl = '/static/sticker/rat_enter.png';
  const restore = { userId: author._openid, openid: author._openid, onlyProfile: true };
  const { userInfo } = await profile(restore);
  assert.equal(userInfo._id, author._id);
  assert.equal(userInfo._openid, author._openid);
  assert.equal('password' in userInfo, false);
  assert.equal('_id' in (await profile({ ...restore, openid: 'different' })).userInfo, false);
  const restored = { year: 2026, openid: userInfo._openid, userId: userInfo._id };
  assert.deepEqual(JSON.parse((await read(restored)).data), report);
  delete wx.TCB_UUID;
  for (const context of [{ environment: { TCB_UUID: 'app' } },
    { environment: '{"TCB_UUID":"app"}' }, { environ: 'TCB_ENV=test;TCB_UUID=app' }]) {
    assert.deepEqual(JSON.parse((await read(restored, context)).data), report);
    assert.equal((await read(request, context)).code, 'AUTH_REQUIRED');
    assert.equal((await read({ ...restored, userId: 'z0' }, context)).code, 'AUTH_REQUIRED');
    assert.equal((await read({ ...restored, openid: 'empty0' }, context)).code, 'AUTH_REQUIRED');
  }
  assert.equal((await read({ ...restored, TCB_UUID: 'fake', environment: { TCB_UUID: 'fake' } })).code, 'AUTH_REQUIRED');
  assert.equal((await read(restored, { environment: { WX_OPENID: 'different', TCB_UUID: 'app' } })).code, 'AUTH_REQUIRED');
  wx.OPENID = 'different';
  assert.equal((await read(restored, { environ: 'TCB_UUID=app' })).code, 'AUTH_REQUIRED');
  wx.OPENID = author._openid;
  const large = { ...report, bio: '月🌙'.repeat(120000) };
  await saveSnapshot(db, author, large);
  const first = await read(request);
  assert.ok(first.parts > 2);
  let data = first.data;
  for (let part = 1; part < first.parts; part++) data += (await read({ ...request, part })).data;
  assert.deepEqual(JSON.parse(data), large);
  console.log('Annual report tests passed: date boundaries, visibility, calendar, excerpts, vote stages, favorites, word cloud, paging, read isolation, timer and duplicate runs.');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
