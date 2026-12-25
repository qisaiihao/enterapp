// 在本地 H5 开发服务器运行。拦住真实网络，手动控制详情和评论的返回次序。
const assert = require('node:assert/strict');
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
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(req.method()))) req.continue();
      else req.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
    });
    await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      (await import('/utils/app-state.js')).setUserSession({ _openid: 'reader' }, 'reader');
      uni.showToast = () => {};
      uni.$ensureTcbAuthenticated = async () => {};
      const post = { _id: 'sample', _openid: 'poet', title: '花园', content: '来自列表的第一行',
        authorName: '诗人', isPoem: true, isOriginal: true, votes: 2, commentCount: 2, createTime: Date.now() };
      const comment = { _id: 'first', _openid: 'visitor', content: '预取的评论', authorName: '读者', createTime: Date.now() };
      window.detailTest = { pending: {}, post, comment };
      const state = window.detailTest;
      const tcb = { __skipAuth: true, async callFunction({ name, data = {} }) {
        if (name === 'getPostList') return { result: { success: true, posts: data.skip ? [] : [post] } };
        if (name === 'getComments' && data.previewPostIds) {
          state.batch = data.previewPostIds;
          return { result: { success: true, previews: [{ postId: post._id, comments: [comment], commentCount: 2 }] } };
        }
        if (name === 'getPostDetail' || name === 'getComments') {
          if (name === 'getComments') state.cursor = data.cursor;
          const result = await new Promise(resolve => { state.pending[name] = resolve; });
          delete state.pending[name];
          return { result };
        }
        return { result: { success: true, posts: [], activities: [], notices: [], total: 0 } };
      } };
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
      uni.$tcb = getApp().$tcb = tcb;
      uni.switchTab({ url: '/pages/index/index' });
    });
    const card = '.post-content-navigator .post-item';
    await page.waitForSelector(card, { visible: true });
    await page.waitForFunction(() => window.detailTest.batch?.includes('sample'));
    await page.click(card);
    await page.waitForFunction(() => detailTest.pending.getPostDetail && detailTest.pending.getComments);
    await page.waitForSelector('.post-detail-page .comment-content', { visible: true });
    const text = () => page.$eval('.post-detail-page', node => node.innerText);
    assert.match(await text(), /来自列表的第一行/);
    assert.match(await text(), /预取的评论/);
    assert.equal(await page.$('.post-detail-page .skeleton-animate'), null);
    await page.evaluate(() => {
      const { pending, comment } = detailTest;
      pending.getComments({ success: true, comments: [{ ...comment, replies: [{ ...comment, _id: 'reply', content: '完整回复' }] }],
        commentCount: 4, hasMore: true, nextCursor: { postId: 'sample', id: 'reply', createTime: comment.createTime } });
    });
    await page.waitForSelector('.post-detail-page .reply-content', { visible: true });
    assert.match(await text(), /完整回复/);
    await page.evaluate(() => detailTest.pending.getPostDetail({ success: true, post: { ...detailTest.post, content: '服务端更新' } }));
    await page.waitForFunction(() => document.querySelector('.post-detail-page').innerText.includes('服务端更新'));
    const more = '.post-detail-page .detail-retry';
    await page.waitForSelector(more, { visible: true });
    await page.click(more);
    await page.waitForFunction(() => detailTest.pending.getComments && detailTest.cursor?.id === 'reply');
    await page.evaluate(() => {
      const { pending, comment } = detailTest;
      pending.getComments({ success: true, comments: [{ ...comment, _id: 'second', content: '下一页主评', replies: [] }],
        commentCount: 4, detachedReplies: [{ ...comment, _id: 'reply2', content: '跨页回复', parentId: 'first' }], hasMore: false });
    });
    await page.waitForSelector(more, { hidden: true });
    assert.match(await text(), /下一页主评/);
    assert.match(await text(), /跨页回复/);
    await page.evaluate(() => new Promise(resolve => uni.navigateBack({ success: resolve })));
    await page.waitForSelector('.post-detail-page', { hidden: true });
    await page.click('.post-item-wrapper .comment-count');
    await page.waitForFunction(() => detailTest.pending.getComments);
    await page.waitForSelector('.post-detail-page .reply-content', { visible: true });
    assert.match(await text(), /完整回复/);
    await page.evaluate(() => detailTest.pending.getComments({ success: false, code: 'POST_HIDDEN' }));
    await page.waitForSelector('.post-detail-page .error-text', { visible: true });
    assert.doesNotMatch(await text(), /服务端更新|完整回复|预取的评论/);
    assert.deepEqual(errors, []);
    console.log('PASS H5: real feed taps, preview before either response, full replies, warm reopen and visibility denial');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({
      hash: location.hash, calls: Object.keys(window.detailTest?.pending || {}), batch: window.detailTest?.batch,
      text: document.body.innerText.slice(-250)
    })));
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
