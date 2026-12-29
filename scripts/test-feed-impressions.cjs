const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { effectScope, nextTick, reactive, shallowRef, watch } = require('vue')
const { fakeTime, load } = require('./test-splash-startup.cjs')
const { summarize } = require('./feed-impressions.cjs')

async function main() {
  const { impressionSource } = load('pages/poem-square/poem-square.vue').computed
  assert.equal(impressionSource.call({}), 'original')
  assert.equal(impressionSource.call({ isOwnPoemFilter: true }), 'original_own')
  assert.equal(impressionSource.call({ isReadingMode: true, selectedPoetName: '李白' }), 'reading_author')
  assert.equal(impressionSource.call({ showFollowingOnly: true, followingSelectedUserId: 'b' }), 'original_following_author')
  const clock = fakeTime(), calls = [], observers = [], hooks = {}
  const app = { globalData: {} }
  const session = load('utils/app-state.js', { shallowRef, getApp: () => app },
    ['getActiveAccountId', 'setUserSession', 'clearUserSession'])
  session.setUserSession({ _openid: 'a' })
  let accepted = false
  const uni = {
    onAppHide(fn) { hooks.hide = fn },
    onAppShow(fn) { hooks.show = fn },
    createIntersectionObserver() {
      const observer = {
        relativeToViewport() { return this },
        observe(selector, fn) {
          this.show = (index, intersectionRatio = 1) => fn({ dataset: { index }, intersectionRatio })
        },
        disconnect() { this.closed = true }
      }
      observers.push(observer)
      return observer
    }
  }
  const globals = {
    ...clock.globals, uni, shallowRef, getActiveAccountId: session.getActiveAccountId,
    hasAcceptedPrivacyConsent: () => accepted,
    async cloudCall(name, data, options) {
      assert.equal(name, 'recordEventBatch')
      assert.equal(options.silent, true)
      assert.equal(options.injectOpenId, false)
      calls.push(data)
    }
  }
  const queue = load('utils/feedImpressions.js', globals, ['impressionViewer', 'recordImpression'])
  const { watchVisibleCommentPreviews } = load('utils/visibleCommentPreviews.js', { ...globals, ...queue }, ['watchVisibleCommentPreviews'])
  const state = reactive({ active: true, source: 'original', posts: [{ _id: 'p' }, { _id: 'q' }] })
  const scope = effectScope()
  scope.run(() => watchVisibleCommentPreviews({ $watch: watch, $nextTick: nextTick },
    () => state.active && state.posts, () => 1, () => state.source))
  await clock.tick(0)
  assert.equal(observers.length, 0, '未同意隐私政策不启用曝光统计')
  accepted = true
  session.clearUserSession()
  state.active = false
  await clock.tick(0)
  state.active = true
  await clock.tick(0)
  assert.equal(observers.length, 0, '访客不计曝光')
  session.setUserSession({ _openid: 'a' })
  await clock.tick(0)
  assert.equal(observers.length, 1, '首屏加载后登录也能开始计时')
  const first = observers[0]
  first.show(0, 0.14)
  first.show(1)
  await clock.tick(999)
  first.show(1, 0)
  await clock.tick(10)
  hooks.hide()
  await clock.tick(0)
  assert.equal(calls.length, 0, '露边、快速划过均不上报')
  hooks.show()
  await clock.tick(0)
  const resumed = observers.at(-1)
  resumed.show(0, 0.15)
  await clock.tick(500)
  resumed.show(1)
  await clock.tick(500)
  state.source = 'home'
  await clock.tick(0)
  assert.equal(resumed.closed, true)
  observers.at(-1).show(0)
  await clock.tick(999)
  state.active = false
  await clock.tick(100)
  state.active = true
  await clock.tick(0)
  const returnedAt = clock.now()
  observers.at(-1).show(0)
  await clock.tick(1000)
  state.posts.reverse()
  await clock.tick(0)
  observers.at(-1).show(1)
  await clock.tick(1000)
  assert.equal(calls.length, 0)
  hooks.hide()
  await clock.tick(0)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].impressions.find(e => e.source === 'home').ts, returnedAt + 1000)
  assert.deepEqual(Array.from(calls[0].impressions, e => [e.postId, e.source, e.position]),
    [['p', 'original', 1], ['p', 'home', 1]], '逐卡计时，切换栏目分开统计，重排不重复')
  scope.stop()
  hooks.show()
  const add = id => queue.recordImpression(session.getActiveAccountId(), 'original', id, 1)
  add('p')
  for (let i = 0; i < 50; i++) add('post' + i)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].impressions.length, 50)
  assert.equal(calls[1].impressions[0].postId, 'post0')
  add('q')
  await clock.tick(119999)
  assert.equal(calls.length, 2)
  await clock.tick(1)
  assert.equal(calls.length, 3)
  add('old')
  session.setUserSession({ _openid: 'b' })
  add('p')
  hooks.hide()
  assert.equal(calls[3].openid, 'b')
  assert.deepEqual(Array.from(calls[3].impressions, e => e.postId), ['p'])
  hooks.show()
  await clock.tick(1800000)
  add('p')
  hooks.hide()
  assert.equal(calls.length, 5)
  assert.equal(clock.pending(), 0)

  const docs = new Map()
  let writes = 0
  const db = { collection(name) {
    assert.equal(name, 'view_events')
    return { doc: id => ({ async set({ data }) { writes++; docs.set(id, data) } }) }
  } }
  const context = { exports: {}, require: () => ({ init() {}, database: () => db, getWXContext: () => ({}) }) }
  vm.runInNewContext(fs.readFileSync('functions/recordEventBatch/index.js', 'utf8'), context)
  const upload = context.exports.main
  assert.equal((await upload(calls[1])).accepted, 50)
  assert.equal(writes, 1, '满批只写一份，不读取帖子或用户文档')
  await upload(calls[1])
  assert.equal(docs.size, 1, '重试不重复计数')
  await upload(calls[0])
  await upload(calls[3])
  assert.ok([...docs.values()].every(row => !('postId' in row)), '曝光不进入周刊浏览量')
  const stats = summarize([...docs.values()])
  assert.equal(stats.views, 53)
  assert.equal(stats.viewers, 2)
  assert.deepEqual(stats.posts[0], { postId: 'p', views: 3, viewers: 2 })
  console.log('PASS feed impressions: foreground dwell, deduplication, batching, one write, retry and reporting')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
