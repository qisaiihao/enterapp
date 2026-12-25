const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { shallowReactive } = require('vue')

const cdn = 'https://636c-cloud1-5gb0pbyl400845f5-1378788263.tcb.qcloud.la/'
const avatar = cdn + 'user_avatars/one.jpg'
const photo = cdn + 'post_images/two.jpg'
const next = cdn + 'post_images/three.jpg'
const placeholder = '/static/images/post-placeholder.svg'
const alt = url => url.replace(cdn, 'https://backup.example/')

function harness(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000000 })
  const batches = [], probes = []
  const uni = {
    onNetworkStatusChange(fn) { this.change = fn },
    getImageInfo(options) { probes.push(options) }
  }
  const sandbox = {
    shallowReactive, setTimeout, clearTimeout, Date, uni,
    async callCloudAndUnwrap(name, { keys }) {
      assert.equal(name, 'imageFallback')
      batches.push([...keys])
      return { urls: Object.fromEntries(keys.map(k => [k, alt(cdn + k)])) }
    }
  }
  const read = file => readFileSync(file, 'utf8').replace(/^import .*;\r?$/gm, '').replace(/export /g, '')
  runInNewContext(read('utils/asyncTimeout.js') + '\n' + read('functions/imageFallback/paths.mjs') + '\n' + read('utils/mediaFallback.js') +
    '\nthis.api = { mediaSource, retryMedia, mediaLoaded, previewSources, shouldSkipMediaPreload }', sandbox)
  const tick = async ms => {
    t.mock.timers.tick(ms)
    await new Promise(resolve => setImmediate(resolve))
  }
  return { ...sandbox.api, batches, probes, uni, tick }
}

test('年度报告签名为空或尚未加载时使用昵称，不发起图片请求', async t => {
  const m = harness(t)
  for (const src of ['', undefined, null]) {
    assert.equal(m.mediaSource(src, 'optional'), '')
    assert.equal(m.mediaSource(src, 'avatar'), '/static/images/avatar.png')
    assert.equal(m.mediaSource(src), placeholder)
  }
  await m.tick(2000)
  assert.deepEqual(m.batches, [])
})

test('活动封面、公告、手写签名与中文诗人目录共用备用线路，保留原始对象名', async t => {
  const m = harness(t)
  const keys = ['activities/covers/1_123.jpg', 'activity-notices/2_456.jpg', 'user_signatures/3_789.png', 'poets/安妮·卡森/author_4.jpg']
  const sources = keys.map(k => cdn + encodeURI(k) + '?v=1')
  assert.equal(m.shouldSkipMediaPreload(), false)
  for (const url of sources) {
    assert.equal(m.mediaSource(url, 'optional'), url)
    m.retryMedia(url)
    assert.equal(m.mediaSource(url, 'optional'), '')
  }
  assert.equal(m.shouldSkipMediaPreload(), true)
  await m.tick(160)
  assert.deepEqual(m.batches, [keys])
  for (const [i, url] of sources.entries()) {
    assert.equal(m.mediaSource(url, 'optional'), alt(cdn + keys[i]))
    m.mediaLoaded(url)
  }
  const poet = cdn + 'poets/托马斯·哈代/author_5.jpg'
  assert.equal(m.mediaSource(poet, 'avatar'), '/static/images/avatar.png')
  await m.tick(160)
  assert.equal(m.mediaSource(poet, 'avatar'), alt(poet))
})

test('非公开目录和编码后的路径分隔符不提交签名', async t => {
  const m = harness(t)
  for (const key of ['poets/%2e%2e/a.jpg', 'poets/a%2Fb/b.jpg', 'poets/a/b/c.jpg', 'other/a.jpg', 'activities/private/a.jpg']) {
    const src = cdn + key
    m.mediaSource(src)
    m.retryMedia(src)
  }
  await m.tick(160)
  assert.deepEqual(m.batches, [])
})

test('相同文件不会重复计数，COS 签名返回不代表图片加载成功', async t => {
  const m = harness(t)
  assert.equal(m.mediaSource(avatar), avatar)
  m.retryMedia(avatar)
  m.retryMedia(avatar)
  await m.tick(160)
  assert.equal(m.mediaSource(avatar), alt(avatar))
  m.mediaLoaded(avatar)
  m.mediaLoaded(avatar)
  assert.equal(m.mediaSource(photo), photo)
  m.retryMedia(photo)
  await m.tick(160)
  assert.equal(m.mediaSource(next), next)
  assert.deepEqual(m.batches, [['user_avatars/one.jpg'], ['post_images/two.jpg']])
  m.mediaLoaded(photo)
  const fourth = cdn + 'post_images/four.jpg'
  assert.equal(m.mediaSource(fourth), placeholder)
  await m.tick(160)
  assert.equal(m.mediaSource(fourth), alt(fourth))
})

test('超时后批量补图，五分钟探测失败保留 COS，下次成功只切回新图', async t => {
  const m = harness(t)
  m.mediaSource(avatar)
  m.mediaSource(photo)
  await m.tick(1199)
  assert.equal(m.batches.length, 0)
  await m.tick(1)
  await m.tick(160)
  assert.deepEqual(m.batches, [['user_avatars/one.jpg', 'post_images/two.jpg']])
  m.mediaLoaded(avatar)
  m.mediaLoaded(photo)
  await m.tick(299999)
  assert.equal(m.probes.length, 0)
  await m.tick(1)
  assert.equal(m.probes.length, 1)
  m.probes[0].fail(new Error('unreachable'))
  await m.tick(0)
  assert.equal(m.mediaSource(next), placeholder)
  await m.tick(160)
  assert.equal(m.mediaSource(next), alt(next))
  m.mediaLoaded(next)
  await m.tick(300000)
  assert.equal(m.probes.length, 2)
  m.probes[1].success({ width: 1 })
  await m.tick(0)
  assert.equal(m.mediaSource(avatar), alt(avatar))
  assert.equal(m.mediaSource(next), alt(next))
  const fresh = cdn + 'post_images/fresh.jpg'
  assert.equal(m.mediaSource(fresh), fresh)
  m.mediaLoaded(fresh)
  await m.tick(300000)
  assert.equal(m.probes.length, 2)
})

test('离屏懒加载不计时，签名期间 CDN 先成功时不换图', async t => {
  const m = harness(t)
  let visible
  const vm = { $nextTick: fn => fn() }
  m.uni.createIntersectionObserver = () => ({
    relativeToViewport() { return this },
    observe(selector, fn) { visible = fn },
    disconnect() {}
  })
  m.mediaSource(photo, undefined, vm)
  visible({ dataset: { media: photo }, intersectionRatio: 0 })
  await m.tick(9000)
  assert.deepEqual(m.batches, [])
  visible({ dataset: { media: photo }, intersectionRatio: 1 })
  await m.tick(1200)
  m.mediaLoaded(photo)
  await m.tick(160)
  assert.equal(m.batches.length, 1)
  assert.equal(m.mediaSource(photo), photo)
})

test('离线不切线路，重新联网后不能用上次网络的探测结果覆盖新线路', async t => {
  const m = harness(t)
  m.mediaSource(avatar)
  m.mediaSource(photo)
  m.retryMedia(avatar)
  m.retryMedia(photo)
  await m.tick(160)
  m.mediaLoaded(avatar)
  m.mediaLoaded(photo)
  m.uni.change({ isConnected: false })
  await m.tick(300000)
  assert.equal(m.probes.length, 0)
  m.uni.change({ isConnected: true, networkType: 'wifi' })
  m.uni.change({ isConnected: true, networkType: '4g' })
  m.probes[0].success({})
  await m.tick(0)
  assert.equal(m.mediaSource(next), placeholder)
  m.probes[1].success({})
  await m.tick(160)
  const fresh = cdn + 'post_images/fresh.jpg'
  assert.equal(m.mediaSource(fresh), fresh)
})

test('域名不匹配时仅重试原地址，双线路均无响应时结束重试', async t => {
  const m = harness(t)
  const external = 'https://example.org/user_avatars/a.jpg'
  assert.equal(m.mediaSource(external), external)
  m.retryMedia(external)
  assert.equal(m.mediaSource(external), placeholder)
  await m.tick(600)
  assert.equal(m.mediaSource(external), external)
  m.mediaLoaded(external)
  assert.equal(m.batches.length, 0)
  m.mediaSource(photo)
  await m.tick(1200)
  await m.tick(160)
  assert.equal(m.mediaSource(photo), alt(photo))
  await m.tick(8000)
  await m.tick(600)
  assert.equal(m.mediaSource(photo), photo)
  await m.tick(8000)
  assert.equal(m.mediaSource(photo), placeholder)
  assert.equal(m.batches.length, 1)
})
