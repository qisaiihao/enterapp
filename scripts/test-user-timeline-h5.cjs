const assert = require('node:assert/strict')
const puppeteer = require('puppeteer-core')

async function main() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/')
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await page.setViewport({width: 390, height: 844, isMobile: true, hasTouch: true})
    page.setDefaultTimeout(15000)
    await page.setRequestInterception(true)
    page.on('request', request => {
      const url = new URL(request.url())
      if (['blob:', 'data:'].includes(url.protocol) || (url.origin === base.origin && request.method() === 'GET')) request.continue()
      else request.abort()
    })
    await page.goto(new URL('#/pages/login/login', base).href, {waitUntil: 'domcontentloaded'})
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm)
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      (await import('/utils/app-state.js')).setUserSession({ _openid: 'reader' }, 'reader')
      window.profileReads = []
      uni.$ensureTcbAuthenticated = async () => {}
      const tcb = { __skipAuth: true, async callFunction({ name, data = {} }) {
        if (name === 'getUserProfile') window.profileReads.push(data)
        if (name === 'getUserProfile' && data.timeline) {
          const posts = Array.from({ length: data.cursor ? 2 : 30 }, (_, i) => ({
            _id: 't' + (i + (data.cursor ? 30 : 0)), title: '作品' + i,
            createTime: data.cursor && i ? '2026-11-30T08:00:00Z' : '2026-12-01T08:00:00Z'
          }))
          const last = posts[posts.length - 1]
          return { result: { success: true, posts, nextCursor: data.cursor ? null : { createTime: last.createTime, id: last._id } } }
        }
        return { result: { success: true, userInfo: { _openid: 'writer', nickName: '访客测试' }, posts: [], portfolios: [], followerCount: 0 } }
      } }
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb
      window.__tcbAppInstance = uni.$tcb = getApp().$tcb = tcb
      uni.navigateTo({ url: '/pages-user/user-profile/user-profile?userId=writer' })
    })
    await page.waitForFunction(() => getCurrentPages().at(-1)?.$vm?.userInfo?.nickName === '访客测试')
    assert.equal(await page.evaluate(() => profileReads.length), 1)
    await page.evaluate(() => document.querySelector('[data-tab="portfolio"]').click())
    await page.waitForFunction(() => document.querySelectorAll('.timeline-post-item').length === 30)
    await page.click('.timeline-month-header')
    await page.waitForFunction(() => document.querySelectorAll('.timeline-post-item').length === 0)
    await page.evaluate(() => {
      const more = [...document.querySelectorAll('.portfolio-section .loading-tip')].find(node => node.innerText.includes('查看更早'))
      if (more) more.click()
    })
    await page.waitForFunction(() => document.querySelectorAll('.timeline-month-group').length === 2)
    assert.equal(await page.$$eval('.timeline-post-item', items => items.length), 1)
    await page.click('.timeline-month-header')
    await page.waitForFunction(() => document.querySelectorAll('.timeline-post-item').length === 32)
    assert.equal(await page.$$eval('.timeline-post-date', nodes => nodes.length), 2)
    assert.deepEqual(await page.evaluate(() => profileReads.filter(r => r.timeline).map(r => r.cursor?.id || null)), [null,'t29'])
    assert.deepEqual(errors, [])
    console.log('PASS H5 时间轴首屏、分页、跨月合并与折叠状态')
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
