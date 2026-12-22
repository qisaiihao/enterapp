// 在本地 H5 开发服务器中点击活动入口，分别控制首页、封面、热榜的返回时机。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
    await page.setViewport({ width: 451, height: 869, isMobile: true, hasTouch: true });
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    await page.evaluateOnNewDocument(() => {
      const user = { _openid: 'reader', nickName: '周刊测试', avatarUrl: '/static/images/avatar.png' };
      const state = window.weekly = { calls: [], pending: {}, batches: [], comments: [] };
      window.__tcbAppInstance = {
        __skipAuth: true,
        database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [user] }) }) }) }),
        async callFunction({ name, data }) {
          if (name === 'login') return { result: { openid: user._openid } };
          if (name === 'getComments') {
            state.comments.push(data);
            if (state.failOnce) {
              state.failOnce = false;
              return { result: { success: false, message: 'offline' } };
            }
            const previews = data.previewPostIds.map(postId => ({
              postId, commentCount: 1, comments: [{ _id: 'c' + postId, content: '短评 ' + postId }]
            }));
            return { result: { success: true, previewMode: 'weekly', previews } };
          }
          if (name !== 'getWeeklyContent') return { result: { success: true, userInfo: user, activities: [], notices: [], posts: [] } };
          state.calls.push(data);
          const result = await new Promise(resolve => { state.pending[data.mode] = resolve; });
          delete state.pending[data.mode];
          return { result };
        },
        async getTempFileURL({ fileList }) {
          state.batches.push(fileList);
          await new Promise(resolve => { state.pending.covers = resolve; });
          return { fileList: fileList.map(fileID => ({ fileID, tempFileURL: '/static/images/activity/weekly.png' })) };
        }
      };
    });
    await page.goto(new URL('#/pages/splash/splash', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      uni.switchTab({ url: '/pages/activity/activity' });
    });

    const visible = selector => page.waitForSelector(selector, { visible: true });
    const calls = () => page.evaluate(() => weekly.calls.map(item => item.mode));
    const respond = async (mode, result) => {
      await page.waitForFunction(key => !!weekly.pending[key], {}, mode);
      await page.evaluate((key, result) => weekly.pending[key](result), mode, result);
    };
    const enter = async () => {
      const link = '.activity-category-bar .category-item';
      await visible(link);
      await page.click(link);
      await visible('.weekly-page');
    };
    await visible('.activity-category-bar');
    assert.deepEqual(await calls(), []);
    await enter();
    await visible('.weekly-hero .cover-skeleton');
    assert.equal((await page.$$('.past-grid .cover-skeleton')).length, 3);
    assert.deepEqual(await calls(), ['home'], '点击预取与周刊首页合并请求');
    assert.equal(await page.evaluate(() => weekly.calls[0].homePreview), true);
    const height = () => page.$eval('.weekly-hero', node => node.offsetHeight);
    const initialHeight = await height();
    assert.ok(initialHeight > 500);
    const output = path.join(__dirname, '../unpackage');
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, 'weekly-skeleton.png') });
    await respond('home', {
      success: true, currentIssue: { id: 'spring', title: '春', coverImage: 'cloud://cover' },
      issues: [{ id: 'spring', coverImage: 'cloud://cover' }, { id: 'summer', imageUrl: 'cloud://summer' }],
      topics: [{ id: 'night', title: '夜', coverImage: 'cloud://night' }]
    });
    await visible('.topic-title');
    await visible('.rank-skeleton');
    await visible('.hero-slide .cover-skeleton');
    await respond('covers');
    await page.waitForSelector('.weekly-page .cover-skeleton', { hidden: true });
    assert.equal((await page.$$('.weekly-page .cover-image')).length, 4, '封面完成加载后替换各自的骨架');
    assert.deepEqual(await page.evaluate(() => weekly.batches.map(list => list.sort())),
      [['cloud://cover', 'cloud://night', 'cloud://summer']], '同屏封面批量解析并去重');
    assert.equal(await height(), initialHeight, '实际封面与占位等高');
    await respond('ranking', { success: false });
    await visible('.rank-retry');
    await page.click('.rank-retry');
    await respond('ranking', { success: true, rankingItems: [{ postId: 'first', title: '第一首' }] });
    await visible('.rank-title');
    await page.evaluate(() => uni.navigateBack());
    await page.waitForSelector('.weekly-page', { hidden: true });
    await enter();
    await visible('.rank-title');
    assert.deepEqual(await calls(), ['home', 'ranking', 'ranking'], '返回复用首页和热榜');
    await page.evaluate(() => {
      weekly.now = Date.now;
      Date.now = () => weekly.now() + 61000;
      return getCurrentPages().at(-1).$vm.loadWeeklyHome();
    });
    await page.waitForFunction(() => weekly.pending.home && weekly.pending.ranking);
    assert.equal(await page.$eval('.rank-title', node => node.innerText), '第一首', '刷新期间保留已有内容');
    assert.equal(await page.$('.weekly-page .cover-skeleton'), null);
    await respond('home', { success: true, topics: [{ id: 'updated', title: '新主题' }] });
    await page.waitForFunction(() => document.querySelector('.topic-title')?.innerText === '新主题');
    await respond('ranking', { success: true, rankingItems: [{ postId: 'new', title: '新上榜' }] });
    await page.waitForFunction(() => document.querySelector('.rank-title')?.innerText === '新上榜');
    assert.deepEqual(await calls(), ['home', 'ranking', 'ranking', 'home', 'ranking'], '后台刷新分别只取一次');
    await page.evaluate(async () => {
      Date.now = weekly.now;
      weekly.calls = [];
      (await import('/api-cache/weekly.js')).invalidateWeeklyContent();
      uni.navigateBack();
    });
    await page.waitForSelector('.weekly-page', { hidden: true });
    await enter();
    await respond('home', { success: false });
    await visible('.weekly-retry');
    await page.click('.weekly-retry');
    await visible('.weekly-hero .cover-skeleton');
    // 故意挂起第二次请求直到超时，再送达迟到的成功响应。
    await visible('.weekly-retry');
    await respond('home', { success: true, topics: [{ id: 'late', title: '过期响应' }], rankingItems: [] });
    await page.click('.weekly-retry');
    await visible('.weekly-hero .cover-skeleton');
    await respond('home', { success: true, issues: [], rankingItems: [] });
    await page.waitForFunction(() => document.querySelector('.weekly-state')?.innerText.includes('暂无周刊内容'));
    assert.deepEqual(await calls(), ['home', 'home', 'home'], '超时释放请求，旧版接口的空榜不重复请求');
    const detail = { posts: Array.from({ length: 10 }, (_, i) => ({ postId: 'p' + i, title: '作品 ' + i, comments: 0 })) };
    await page.evaluate(async () => {
      (await import('/utils/app-state.js')).patchAppState({ openid: 'reader', isLoggedIn: true });
      uni.navigateTo({ url: '/pages-content/weekly-selection-detail/weekly-selection-detail?id=issue' });
    });
    await respond('issueDetail', { success: true, detail });
    const waitComment = n => page.waitForFunction(i =>
      document.querySelector('.comment-text')?.innerText === '短评 p' + i, {}, n);
    await waitComment(0);
    assert.equal(await page.evaluate(() => weekly.comments.length), 1);
    for (let i = 1; i <= 10; i++) {
      await page.$eval('.poem-stack', node => {
        for (const [type, clientX] of [['touchstart', 230], ['touchend', 80]]) {
          const point = new Touch({ identifier: 1, target: node, clientX, clientY: 200 });
          node.dispatchEvent(new TouchEvent(type, { changedTouches: [point], bubbles: true }));
        }
      });
      await waitComment(i % 10);
    }
    assert.deepEqual(await page.evaluate(() => weekly.comments.map(c => [c.previewMode, ...c.previewPostIds])),
      [['weekly','p0','p1','p2'], ['weekly','p3','p4','p5'], ['weekly','p6','p7','p8'], ['weekly','p9']]);
    await page.evaluate(() => {
      weekly.failOnce = true;
      uni.redirectTo({ url: '/pages-content/weekly-topic-detail/weekly-topic-detail?id=topic' });
    });
    await respond('topicDetail', { success: true, detail });
    await visible('.comment-failure-action');
    await page.click('.comment-failure-action');
    await waitComment(0);
    assert.equal(await page.evaluate(() => weekly.comments.length), 6);
    assert.deepEqual(errors, []);
    console.log('周刊 H5 检查通过，覆盖首屏占位、封面批处理、热榜独立重试、短时返回、后台刷新、超时、空态、翻卡分批和评论重试');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({
      hash: location.hash, calls: window.weekly?.calls, batches: window.weekly?.batches,
      text: document.body.innerText.slice(-250)
    })).catch(() => '页面已重新加载'));
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
