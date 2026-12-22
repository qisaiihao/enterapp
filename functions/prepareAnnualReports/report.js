'use strict';

const { wordCloud } = require('./words');
const YEAR = 2026;
const DAY = 86400000;
const CN = 8 * 3600000;
const CUTOFF = Date.UTC(YEAR, 11, 25) - CN; // 12 月 24 日全天，按北京时间计算
const text = value => typeof value === 'string' ? value.trim() : '';
const hex = value => /^#[\da-f]{6}$/i.test(text(value)) ? value.trim().toUpperCase() : '';
const dateKey = ms => new Date(ms + CN).toISOString().slice(0, 10);
const timeOf = date => {
  if (!date) return NaN;
  if (typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date)) return Date.parse(date + 'T00:00:00+08:00');
  return new Date(date).getTime();
};
// Password registration writes createTime, while WeChat registration writes createdAt.
function joinedAt(user) {
  const primary = timeOf(user.createTime);
  return primary > 0 ? primary : timeOf(user.createdAt);
}
const lines = str => text(str).split(/\r?\n/).map(line => line.trim()).filter(Boolean);

function isEligible(post) {
  return post._openid && post._openid !== '123456' && !post.realAuthorOpenid &&
    !post.isAnonymous && !post.isHidden && !post.isDeleted && !post.mergedToSeriesId &&
    (!post.visibility || post.visibility === 'public') && (!post.auditStatus || post.auditStatus === 'approved') &&
    post.isOriginal === true && (post.publishMode === 'poem' || (!post.publishMode && (post.isPoem || post.isSeries))) &&
    timeOf(post.createTime) < CUTOFF;
}

function cardOf(post) {
  const blocks = post.isSeries ? (post.seriesBlocks || []) : [];
  const blockText = blocks.map(b => [text(b.subtitle || b.subTitle), text(b.content)].filter(Boolean).join('\n')).join('\n\n');
  const body = text(blockText) || text(post.content);
  const high = part => part.highlightLines?.length ? part.highlightLines : [part.highlightSentence];
  let chosen = high(post).flatMap(lines);
  if (!chosen.length) chosen = blocks.flatMap(high).flatMap(lines);
  const bg = hex(post.backgroundColor) || hex(blocks[0]?.backgroundColor);
  const fg = hex(post.textColor) || hex(blocks[0]?.textColor);
  return {
    date: dateKey(timeOf(post.createTime)), title: text(post.title) || '无题', body,
    lines: (chosen.length ? chosen : lines(body)).slice(0, 3),
    bg, fg
  };
}

function makeCalendar(cards) {
  const counts = new Map();
  const months = Array(12).fill(0);
  const weights = new Map();
  for (const card of cards) {
    counts.set(card.date, (counts.get(card.date) || 0) + 1);
    months[Number(card.date.slice(5, 7)) - 1]++;
    if (card.bg) weights.set(card.bg, (weights.get(card.bg) || 0) + 1);
  }
  const peak = Math.max(...months);
  const month = peak ? months.indexOf(peak) + 1 : 0;
  const first = Date.UTC(YEAR, 0, 1);
  const offset = ms => (new Date(ms).getUTCDay() + 6) % 7;
  const grid = Array(offset(first)).fill(-1);
  const monthGrid = month ? Array(offset(Date.UTC(YEAR, month - 1, 1))).fill(null) : [];
  for (let ms = first; ms < Date.UTC(YEAR + 1, 0, 1); ms += DAY) {
    const key = dateKey(ms);
    const count = counts.get(key) || 0;
    const level = Math.min(4, count);
    grid.push(ms - CN >= CUTOFF ? -1 : level);
    if (Number(key.slice(5, 7)) === month) monthGrid.push({ day: Number(key.slice(-2)), level });
  }
  while (grid.length % 7) grid.push(-1);
  const samples = [];
  const seen = new Set();
  cards.forEach((card, i) => {
    if (Number(card.date.slice(5, 7)) === month && samples.length < 3 && !seen.has(card.date)) {
      samples.push(i);
      seen.add(card.date);
    }
  });
  return {
    days: counts.size, month, peak, samples, grid, monthGrid,
    color: [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
  };
}

// Match the stages in vote/index.js. Each poem belongs to just one stage.
function makeAppreciation(annual) {
  const counts = { seed: 0, leaf: 0, flower: 0, peach: 0 };
  const liked = [];
  annual.forEach(({ votes }, index) => {
    if (!Number.isInteger(votes) || votes < 1) return;
    const stage = votes >= 16 ? 'peach' : votes >= 8 ? 'flower' : votes >= 4 ? 'leaf' : 'seed';
    counts[stage]++;
    liked.push({ index, votes });
  });
  // Indices reference the same newest-first cards as the calendar samples.
  liked.sort((a, b) => b.votes - a.votes || a.index - b.index);
  return { counts, top: liked.slice(0, 3).map(item => item.index) };
}

// Input is the normalized, public, original work of exactly one author.
function buildReport(user, posts) {
  const joined = joinedAt(user);
  const hasJoined = joined > 0 && joined < CUTOFF;
  const all = posts.filter(post => post._openid === user._openid && isEligible(post))
    .sort((a, b) => timeOf(b.createTime) - timeOf(a.createTime) || String(a._id).localeCompare(String(b._id)));
  const first = all.length ? cardOf(all[all.length - 1]) : null;
  const annual = all.filter(p => timeOf(p.createTime) >= Date.UTC(YEAR, 0, 1) - CN);
  const cards = annual.map(cardOf);
  const calendar = makeCalendar(cards);
  return {
    version: 1, year: YEAR, asOf: dateKey(CUTOFF),
    nickname: text(user.nickName) || '朋友', bio: text(user.bio),
    avatar: text(user.avatarUrl), signature: text(user.signatureUrl),
    joined: hasJoined ? dateKey(joined) : '',
    together: hasJoined ? (CUTOFF + CN) / DAY - Math.floor((joined + CN) / DAY) + 1 : 0,
    first: first && { date: first.date, title: first.title, lines: first.lines },
    total: cards.length, cards, ...calendar, appreciation: makeAppreciation(annual),
    cloud: wordCloud(cards, calendar.color)
  };
}

module.exports = { YEAR, CUTOFF, buildReport, isEligible, joinedAt };
