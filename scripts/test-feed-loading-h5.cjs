// 本地 H5 真实路由。列表立即返回，临时链接固定等 3 秒，禁止访问外部服务。
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const { load } = require('./test-splash-startup.cjs');

async function main() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  const errors = [];
  try {
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    const consent = load('utils/privacyConsent.js', {}, ['PRIVACY_CONSENT_VERSION', 'PRIVACY_CONSENT_STORAGE_KEY']);
    await page.evaluateOnNewDocument(({ PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION }) => {
      // 独立的本地测试会话，模拟已完成首次引导的访客。
      localStorage.setItem(PRIVACY_CONSENT_STORAGE_KEY, PRIVACY_CONSENT_VERSION);
      if (location.search.includes('returning=1')) {
        const now = Date.now;
        Date.now = () => now() + 95000;
      }
      const user = { _openid: 'reader', nickName: '读者', avatarUrl: '/static/images/seed.png' };
      const state = window.feedTest = { calls: [], links: [], ready: {}, discussions: 0 };
      window.__tcbAppInstance = {
        __skipAuth: true,
        database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [user] }) }) }) }),
        async callFunction({ name, data = {} }) {
          if (name === 'login') return { result: { openid: user._openid } };
          if (name === 'getFollowingPosts') {
            state.calls.push('following');
            state.includeTotal = data.includeTotal;
            return { result: { success: true, hasMore: false, posts: Array.from({ length: 10 }, (_, i) => ({
              _id: 'f' + i, _openid: 'poet', authorName: '诗友', content: '关注正文' + i,
              authorAvatar: '/static/images/seed.png', votes: 0, createTime: Date.now()
            })) } };
          }
          if (name === 'getDiscussionPosts') {
            if (++state.discussions === 1) return { result: { success: false, message: 'offline' } };
            return { result: { success: true, posts: [{ _id: 'discussion', title: '重试后讨论', content: '已恢复', isDiscussion: true }] } };
          }
          if (name === 'getPostList' && !data.skip) {
            const kind = data.isPoem ? (data.isOriginal ? 'original' : 'reading') : 'home';
            state.calls.push(kind);
            state[kind] = performance.now();
            const posts = Array.from({ length: 10 }, (_, i) => ({
              _id: kind + i, _openid: user._openid, authorName: user.nickName, content: kind + '正文' + i,
              highlightLines: [kind + '正文' + i], isPoem: !!data.isPoem, isOriginal: data.isOriginal,
              authorAvatar: 'cloud://avatar-' + kind, authorSignature: 'cloud://signature-' + kind,
              imageUrls: ['cloud://photo-' + kind], votes: 0, createTime: Date.now()
            }));
            return { result: { success: true, posts } };
          }
          return { result: { success: true, userInfo: user, posts: [], poets: [], activities: [], notices: [],
            count: 0, total: 0, unreadCount: 0, isAdmin: false, config: { enabled: false } } };
        },
        async getTempFileURL({ fileList }) {
          state.links.push(...fileList);
          await new Promise(resolve => setTimeout(resolve, 3000));
          for (const id of fileList) state.ready[id] = performance.now();
          return { fileList: fileList.map(fileID => ({
            fileID, tempFileURL: location.origin + '/static/images/seed.png'
          })) };
        }
      };
    }, consent);
    await page.goto(new URL('#/pages/splash/splash', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('.poem-card')?.textContent.includes('original正文0'));
    const poem = await page.evaluate(() => ({
      ms: Math.round(performance.now() - feedTest.original),
      beforeLink: !feedTest.ready['cloud://signature-original'],
      loading: !!document.querySelector('.poem-square .skeleton-wrapper')
    }));
    await page.click('uni-page[data-page] .tab-bar-item[data-index="0"]');
    await page.waitForFunction(() => document.querySelector('.post-item')?.textContent.includes('home正文0'));
    const home = await page.evaluate(() => ({
      ms: Math.round(performance.now() - feedTest.home),
      beforeLink: !feedTest.ready['cloud://photo-home'],
      loading: !!document.querySelector('uni-swiper-item:first-child .skeleton-wrapper')
    }));
    console.log({ poem, home });
    await page.waitForSelector('.post-item .post-image', { visible: true });
    await page.waitForFunction(() => document.querySelector('.post-image img')?.naturalWidth > 0);
    assert.equal(await page.evaluate(() => feedTest.calls.includes('following')), false, '首次访问广场不预取关注');
    await page.click('.page-tabs-wrapper .tab-item:nth-child(2)');
    await page.waitForFunction(() => Array.from(document.querySelectorAll('uni-swiper-item')).some(item =>
      item.textContent.includes('关注正文9') && item.querySelector('.end-tip')));
    assert.equal(await page.evaluate(() => feedTest.includeTotal), false);
    assert.equal(await page.evaluate(() => feedTest.calls.filter(kind => kind === 'following').length), 1);
    await page.click('.page-tabs-wrapper .tab-item:nth-child(3)');
    await page.waitForSelector('.feed-retry', { visible: true });
    await page.waitForFunction(() => {
      const rect = document.querySelector('.feed-retry')?.getBoundingClientRect();
      return rect && rect.left >= 0 && rect.right <= innerWidth;
    });
    await page.click('.feed-retry');
    await page.waitForFunction(() => document.body.innerText.includes('重试后讨论'));
    assert.equal(await page.evaluate(() => feedTest.discussions), 2, '失败点击重试只补一次请求');
    await page.click('uni-page[data-page] .tab-bar-item[data-index="1"]');
    await page.waitForSelector('.poem-card .signature-image-small', { visible: true });
    await page.waitForFunction(() => document.querySelector('.signature-image-small img')?.naturalWidth > 0);
    const { calls, links } = await page.evaluate(() => window.feedTest);
    console.log({ calls, links });
    assert.deepEqual(errors, []);
    assert.equal(poem.beforeLink && !poem.loading, true, '签名链接不能阻塞开屏');
    assert.equal(home.beforeLink && !home.loading, true, '图片链接不能阻塞广场');
    assert.equal(calls.filter(kind => kind === 'original').length, 1);
    assert.equal(calls.filter(kind => kind === 'home').length, 1);
    assert.equal(links.filter(id => id === 'cloud://signature-original').length, 1);
    assert.equal(links.includes('cloud://avatar-original') || links.includes('cloud://photo-original'), false);
    console.log('PASS H5: text before slow media, late images, retry after failure, no duplicate requests');
    // 再次打开时，关注缓存和后台刷新窗口都已过期。
    await page.goto(new URL('?returning=1#/pages/index/index', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('.post-item')?.textContent.includes('home正文0'));
    await page.waitForFunction(() => feedTest.calls.includes('following'));
    await page.click('.page-tabs-wrapper .tab-item:nth-child(2)');
    await page.waitForFunction(() => document.body.innerText.includes('关注正文9'));
    assert.equal(await page.evaluate(() => feedTest.calls.filter(k => k === 'following').length), 1);
    assert.deepEqual(errors, []);
    console.log('PASS H5: returning reader reuses the prefetched following page');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({ hash: location.hash, state: window.feedTest, text: document.body.innerText.slice(0, 110) })));
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
