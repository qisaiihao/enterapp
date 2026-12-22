const assert = require('node:assert/strict')
const fs = require('node:fs')
const puppeteer = require('puppeteer-core')

async function main() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/')
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  })
  const page = await browser.newPage()
  const errors = [], loads = []
  const pixel = fs.readFileSync('static/images/avatar.png')
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => {
    if (msg.text().includes('Extraneous non-props attributes (userId)')) errors.push(msg.text())
  })
  try {
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(12000)
    await page.setRequestInterception(true)
    page.on('request', req => {
      const u = new URL(req.url())
      if (['data:', 'blob:', 'about:'].includes(u.protocol) ||
          (u.origin === base.origin && ['GET', 'HEAD'].includes(req.method()))) return req.continue()
      if (u.hostname.endsWith('.tcb.qcloud.la') || u.hostname === 'backup.example') {
        loads.push(u.hostname + u.pathname)
        if (u.hostname.endsWith('.tcb.qcloud.la') && u.pathname.includes('/slow-')) return
        if (u.searchParams.has('probe') || u.pathname.includes('/good-') ||
            (u.hostname === 'backup.example' && !u.pathname.includes('missing'))) {
          return req.respond({ status: 200, contentType: 'image/png', body: pixel })
        }
      }
      return req.abort()
    })
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm)
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent()
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }))
    })
    await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && getCurrentPages().at(-1)?.$vm)
    await page.evaluate(async () => {
      (await import('/utils/app-state.js')).setUserSession({ _openid: 'reader' }, 'reader')
      uni.showToast = () => {}
      uni.$ensureTcbAuthenticated = async () => {}
      uni.previewImage = options => { window.gallery = options }
      const base = 'https://636c-cloud1-5gb0pbyl400845f5-1378788263.tcb.qcloud.la/'
      window.batches = []
      window.profileReads = []
      const post = { _id: 'sample', _openid: 'author', authorName: '测试作者', title: '图片加载', content: '图文',
        authorAvatar: base + 'user_avatars/avatar.jpg', imageUrls: [base + 'post_images/thumbnail.jpg'],
        originalImageUrls: [base + 'post_images/original.jpg'], createTime: Date.now() }
      const tcb = { __skipAuth: true, async callFunction({ name, data = {} }) {
        if (name === 'getPostList') {
          const item = data.isPoem ? { ...post, isPoem: true, isOriginal: true, authorSignature: base + 'user_signatures/author.png' } : post
          return { result: { success: true, posts: data.skip ? [] : [item] } }
        }
        if (name === 'getRecentActivities') return { result: {
          success: true,
          activities: [{ _id: 'a', title: '活动', coverImage: base + 'activities/covers/poster.jpg' }],
          notices: [{ value: 'n', title: '公告', image: base + 'activity-notices/notice.jpg' }]
        } }
        if (name === 'getPoetList') return { result: {
          success: true, poets: [
            { _id: 'p', name: '安妮·卡森', avatar: base + encodeURI('poets/安妮·卡森/poet.jpg') },
            { _id: 'raw', name: '李白', avatar: 'cloud://cloud1-5gb0pbyl400845f5.636c-cloud1-5gb0pbyl400845f5-1378788263/poets/李白/raw.jpg' }
          ]
        } }
        if (name === 'getUserProfile') window.profileReads.push(data)
        if (name === 'getUserProfile') return { result: {
          success: true, posts: [], userInfo: {
            _openid: data.userId, nickName: '作者-' + data.userId, avatarUrl: '/static/images/avatar.png',
            appBackgroundMode: data.userId, appBackgroundUrl: base + 'user_backgrounds/' + data.userId + '.jpg'
          }
        } }
        if (name === 'follow') return { result: { success: true, followerCount: 8, followingCount: 6 } }
        if (name === 'imageFallback') {
          batches.push(data.keys)
          const urls = Object.fromEntries(data.keys.map(key => [key, 'https://backup.example/' + key]))
          return { result: { success: true, urls } }
        }
        return { result: { success: true, posts: [], comments: [], activities: [], notices: [], total: 0 } }
      } }
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb
      uni.$tcb = getApp().$tcb = tcb
      uni.switchTab({ url: '/pages/index/index' })
    })
    const image = '.post-item-wrapper .post-image'
    const avatar = '.post-item-wrapper .author-avatar'
    const loaded = (selector, fragment) => page.waitForFunction((s, part) => {
      const node = document.querySelector(s + ' img')
      return node?.src.includes(part) && node.naturalWidth > 0
    }, {}, selector, fragment)
    await loaded(avatar, 'backup.example/user_avatars/avatar.jpg')
    await loaded(image, 'backup.example/post_images/thumbnail.jpg')
    assert.equal(await page.evaluate(() => batches.flat().filter(k => k === 'user_avatars/avatar.jpg').length), 1)
    await page.click(image)
    await page.waitForFunction(() => window.gallery)
    assert.equal(await page.evaluate(() => gallery.current), 'https://backup.example/post_images/original.jpg')
    const change = name => page.evaluate(name => {
      const post = getCurrentPages().at(-1).$vm.postList[0]
      post.authorAvatar = post.authorAvatar.replace(/[^/]+$/, name + '.jpg')
      post.imageUrls = [post.imageUrls[0].replace(/[^/]+$/, name + '.jpg')]
    }, name)
    await change('direct')
    await loaded(avatar, 'backup.example/user_avatars/direct.jpg')
    await loaded(image, 'backup.example/post_images/direct.jpg')
    assert.ok(!loads.some(x => x.includes('tcb.qcloud.la') && x.includes('/direct.jpg')))
    const probe = page.waitForResponse(response => response.url().includes('winggrab_raven.png?probe='))
    await page.evaluate(() => navigator.connection.dispatchEvent(new Event('change')))
    await probe
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await loaded(image, 'backup.example/post_images/direct.jpg')
    await change('good-route')
    await loaded(avatar, 'tcb.qcloud.la/user_avatars/good-route.jpg')
    await loaded(image, 'tcb.qcloud.la/post_images/good-route.jpg')
    assert.ok(!loads.some(x => x.includes('backup.example') && x.includes('good-route')))
    await change('missing')
    await page.waitForFunction(() => batches.flat().includes('post_images/missing.jpg'))
    await new Promise(resolve => setTimeout(resolve, 1400))
    await loaded(avatar, '/static/images/avatar.png')
    await loaded(image, '/static/images/post-placeholder.svg')
    assert.equal(loads.filter(u => u.endsWith('/post_images/missing.jpg') && !u.startsWith('backup.')).length, 2)
    assert.equal(loads.filter(u => u === 'backup.example/post_images/missing.jpg').length, 1)
    const began = Date.now()
    await change('slow-route')
    await loaded(avatar, 'backup.example/user_avatars/slow-route.jpg')
    await loaded(image, 'backup.example/post_images/slow-route.jpg')
    assert.ok(Date.now() - began >= 1200, '慢请求需经过首屏等待窗口')
    assert.ok(loads.some(u => u.includes('tcb.qcloud.la/post_images/slow-route.jpg')))
    await change('after-slow')
    await loaded(avatar, 'backup.example/user_avatars/after-slow.jpg')
    await loaded(image, 'backup.example/post_images/after-slow.jpg')
    assert.ok(!loads.some(x => x.includes('tcb.qcloud.la') && x.includes('/after-slow.jpg')))
    const recover = page.waitForResponse(response => response.url().includes('winggrab_raven.png?probe='))
    await page.evaluate(() => navigator.connection.dispatchEvent(new Event('change')))
    await recover
    await page.evaluate(() => uni.switchTab({ url: '/pages/activity/activity' }))
    await loaded('.poster-cover', 'backup.example/activities/covers/poster.jpg')
    await loaded('.notice-image', 'backup.example/activity-notices/notice.jpg')
    assert.ok(loads.some(x => x.includes('tcb.qcloud.la/activity-notices/notice.jpg')))
    await page.evaluate(() => uni.switchTab({ url: '/pages/poem-square/poem-square' }))
    await loaded('.poem-card .signature-image-small', 'backup.example/user_signatures/author.png')
    assert.ok(await page.evaluate(() => getCurrentPages().at(-1).$vm.postList[0].authorSignature.includes('tcb.qcloud.la')))
    await page.evaluate(() => getCurrentPages().at(-1).$vm.setPoemMode('reading'))
    await loaded('.poet-avatar-bar-wrapper .avatar-image', 'backup.example/' + encodeURI('poets/安妮·卡森/poet.jpg'))
    await loaded('.avatar-bar-container .avatar-item:nth-child(3) .avatar-image', 'backup.example/poets/' + encodeURIComponent('李白') + '/raw.jpg')
    assert.ok(!loads.some(x => x.includes('tcb.qcloud.la/user_signatures/') || x.includes('tcb.qcloud.la/poets/')))
    const online = page.waitForResponse(response => response.url().includes('winggrab_raven.png?probe='))
    await page.evaluate(() => navigator.connection.dispatchEvent(new Event('change')))
    await online
    for (const mode of ['header', 'full']) {
      await page.evaluate(id => { uni.navigateTo({ url: '/pages-user/user-profile/user-profile?userId=' + id }) }, mode)
      await page.waitForFunction(id => {
        const vm = getCurrentPages().at(-1)?.$vm
        return vm?.targetUserId === id && vm.userInfo.nickName === '作者-' + id && vm.followerCount === 8
      }, {}, mode)
      const bg = mode === 'header' ? '.user-profile-page-root .profile-hero-bg-image' : '.user-profile-bg-image'
      await loaded(bg, 'backup.example/user_backgrounds/' + mode + '.jpg')
      const requests = await page.evaluate(id => window.profileReads.filter(data => data.userId === id), mode)
      assert.equal(requests.length, 1, '首次打开主页只调用一次 getUserProfile')
      assert.equal(requests[0].skip, 0)
      assert.ok(await page.$eval(bg, node => node.offsetHeight > 0))
      assert.ok(loads.some(url => url.includes('tcb.qcloud.la/user_backgrounds/' + mode + '.jpg')))
    }
    assert.deepEqual(errors, [])
    console.log('PASS H5 头像、帖子、原图预览、活动海报、公告图、手写签名、中文诗人头像、主页路由和背景图、线路切换与有限重试')
  } catch (e) {
    console.error(errors, loads.slice(-12), await page.evaluate(() => ({
      route: location.hash, batches: window.batches, images: [...document.querySelectorAll('.post-item-wrapper uni-image')].slice(0, 4).map(i => i.outerHTML.slice(0, 370))
    })))
    throw e
  } finally { await browser.close() }
}

main().catch(e => { console.error(e); process.exitCode = 1 })
