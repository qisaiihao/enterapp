'use strict'

// 按北京时间和批次入库时间统计，默认今天。只读，按需执行。
const { createManager } = require('./init-societies-db.cjs')
const { envId } = require('../cloudbaserc.json')
const { region } = require('./app-versions/config.json')

function summarize(batches) {
  const sources = new Map(), posts = new Map(), positions = new Map()
  const people = new Set()
  let views = 0
  function count(map, key, viewer) {
    if (!map.has(key)) map.set(key, { views: 0, viewers: new Set() })
    const row = map.get(key)
    row.views++
    row.viewers.add(viewer)
  }
  for (const { _openid, impressions } of batches) {
    for (const { source, postId, position } of impressions) {
      views++
      people.add(_openid)
      count(sources, source, _openid)
      count(posts, postId, _openid)
      count(positions, position, _openid)
    }
  }
  const list = (map, field) => [...map].map(([key, row]) =>
    ({ [field]: key, views: row.views, viewers: row.viewers.size }))
  return {
    views, viewers: people.size, uniquePosts: posts.size, batches: batches.length,
    sources: list(sources, 'source'),
    positions: list(positions, 'position').sort((a, b) => a.position - b.position),
    posts: list(posts, 'postId').sort((a, b) => b.views - a.views)
  }
}

async function report(day) {
  const start = new Date(day + 'T00:00:00+08:00')
  if (!Number.isFinite(+start)) throw new Error('日期格式为 YYYY-MM-DD')
  const manager = await createManager({ envId, region })
  const { secretId, secretKey, token, proxy } = manager.getManagerConfig()
  const db = require('@cloudbase/node-sdk').init({ env: envId, region, secretId, secretKey, sessionToken: token, proxy }).database()
  const filter = { kind: 'feed_impressions', ts: db.command.gte(start).and(db.command.lt(new Date(+start + 86400000))) }
  const rows = []
  for (;;) {
    const { data } = await db.collection('view_events').where(filter).orderBy('_id', 'asc')
      .field({ _openid: true, impressions: true }).skip(rows.length).limit(100).get()
    rows.push(...data)
    if (data.length < 100) break
  }
  return { day, ...summarize(rows) }
}

if (require.main === module) {
  const day = process.argv[2] || new Date(Date.now() + 28800000).toISOString().slice(0, 10)
  report(day).then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => { console.error(error.message); process.exitCode = 1 })
}
module.exports = { summarize }
