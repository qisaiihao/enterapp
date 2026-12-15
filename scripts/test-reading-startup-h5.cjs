// 本地 H5 开屏、真实路由和读诗按钮。独立浏览器会话只访问开发服务器。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const puppeteer = require('puppeteer-core');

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
    await page.evaluateOnNewDocument(() => {
      const user = { _openid: 'reading-startup', nickName: '开屏测试', avatarUrl: '/static/images/avatar.png' };
      const state = window.readingTest = { requests: [], frames: [] };
      window.__tcbAppInstance = {
        __skipAuth: true,
        database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [user] }) }) }) }),
        async callFunction({ name, data = {} }) {
          if (name === 'login') return { result: { openid: user._openid } };
          if (name === 'getPostList' && data.isPoem === true && data.skip === 0) {
            const reading = data.isOriginal === false;
            state.requests.push({ route: getCurrentPages().at(-1)?.route, original: data.isOriginal,
              limit: data.limit, excludeAnonymous: data.excludeAnonymous, author: data.author });
            const posts = Array.from({ length: 10 }, (_, i) => {
              const line = (reading ? '读诗首屏' : '原创首屏') + i;
              return { _id: (reading ? 'reading-' : 'original-') + i, _openid: user._openid, authorName: user.nickName,
                author: '开屏测试', isPoem: true, isOriginal: !reading, content: line + '\n第二行', highlightLines: [line],
                backgroundColor: '#e5ebe7', textColor: '#222', votes: 0, createTime: Date.now() };
            });
            return { result: { success: true, posts } };
          }
          return { result: { success: true, userInfo: user, posts: [], poets: [], activities: [], notices: [],
            count: 0, total: 0, unreadCount: 0, isAdmin: false, config: { enabled: false, text: '', target: 'weekly' } } };
        },
        async getTempFileURL() { return { fileList: [] }; }
      };
    });

    await page.goto(new URL('#/pages/splash/splash', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
    assert.deepEqual(await page.evaluate(() => window.readingTest.requests), [], '隐私确认前不请求诗歌');
    await page.evaluate(() => getCurrentPages().at(-1).$vm.handlePrivacyConsentAgree());
    const tab = '.poem-mode-tab[aria-label="切换到读诗"]';
    await page.waitForSelector(tab, { visible: true });
    const calls = () => page.evaluate(() => window.readingTest.requests);
    const atEntry = await calls();
    assert.equal(atEntry.filter(row => row.original === true).length, 1, '原创首批只取一次');
    assert.deepEqual(atEntry.filter(row => row.original === false), [
      { route: 'pages/splash/splash', original: false, limit: 10, excludeAnonymous: true }
    ], '读诗首批应在开屏期间按非原创、排除匿名、不限诗人请求一次');

    await page.evaluate(selector => {
      const vm = getCurrentPages().at(-1).$vm;
      const state = window.readingTest;
      const square = document.querySelector('.poem-square');
      // 在同一次点击事件中读取页面状态，避免只检查异步加载完成后的结果。
      document.querySelector(selector).addEventListener('click', () => {
        state.sync = { mode: vm.poemMode, loading: vm.isLoading, firstId: vm.postList[0]?._id, count: vm.postList.length };
      }, { once: true });
      const monitor = new MutationObserver(() => {
        if (vm.poemMode !== 'reading') return;
        const cards = square.querySelectorAll('.poem-card');
        const ready = cards.length === 10 && cards[0].textContent.includes('读诗首屏0') &&
          !square.querySelector('.skeleton-wrapper, .skeleton-poem-card, .empty-state');
        state.frames.push(ready);
      });
      monitor.observe(square, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }, tab);
    await page.click(tab);
    assert.deepEqual(await page.evaluate(() => window.readingTest.sync),
      { mode: 'reading', loading: false, firstId: 'reading-0', count: 10 }, '点击返回时已经同步切换到读诗首批');
    await page.waitForFunction(() => window.readingTest.frames.length > 0);
    await delay(1200); // 覆盖原有 800ms 后的后台标签页预加载。
    assert.ok(await page.evaluate(() => window.readingTest.frames.every(Boolean)), '读诗首次和后续渲染都显示正文，无骨架或空态');
    assert.deepEqual(await calls(), atEntry, '切换及后台预热不重复请求任一首批');
    assert.deepEqual(errors, []);
    const output = path.join(__dirname, '../unpackage/splash-reading-startup');
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, 'reading.png') });
    console.log('PASS H5 reading startup: splash prefetch, synchronous first tap, no placeholder or duplicate fetch');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({ route: location.hash, state: window.readingTest,
      text: document.body.innerText.slice(0, 150) })));
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
