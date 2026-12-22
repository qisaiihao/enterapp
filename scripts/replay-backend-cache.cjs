// 输入为按毫秒记录的请求时间、匿名实例编号、耗时和响应类型。不同实例不共享结果。
const fs = require('node:fs');

function replay(rows, ttlMs) {
  const last = new Map();
  const ages = [];
  let concurrent = 0;
  for (const { time, ms, instance } of rows) {
    const previous = last.get(instance);
    if (previous && time < previous.end) {
      concurrent++;
    } else if (previous && time < previous.start + ttlMs) {
      ages.push(time - previous.start);
    } else {
      last.set(instance, { start: time, end: time + ms });
    }
  }
  ages.sort((a, b) => a - b);
  return {
    total: rows.length, computations: rows.length - concurrent - ages.length, concurrent,
    reused: ages.length, p95AgeMs: ages[Math.ceil(ages.length * 0.95) - 1] || 0
  };
}

if (require.main === module) {
  const arrivals = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).sort((a, b) => a.time - b.time);
  const results = [];
  for (const kind of ['currentIssue', 'rankingItems', 'activities', 'notices']) {
    const rows = arrivals.filter(row => row.kind === kind);
    const ttl = kind === 'activities' || kind === 'notices' ? 30 : 60;
    for (const seconds of [0, ttl]) results.push({ kind, seconds, ...replay(rows, seconds * 1000) });
  }
  console.table(results);
}
module.exports = { replay };
