// 仅使用本机 H5 开发服务，不向云端发送作品。
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

async function test() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  const errors = [];
  try {
    page.setDefaultTimeout(14000);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(req.method()))) req.continue();
      else req.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'domcontentloaded' });
    const route = name => page.waitForFunction(path => typeof getCurrentPages === 'function' &&
      getCurrentPages().at(-1)?.route === path && !!getCurrentPages().at(-1)?.$vm, {}, name);
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && !!getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      getApp().loginAndCheckUser = () => getApp().finishLoginProcess();
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
    });
    await route('pages/login/login');
    await page.evaluate(async () => {
      const user = { _openid: 'reader', nickName: '读者', poemId: '12345' };
      uni.setStorageSync('userInfo', user);
      (await import('/utils/app-state.js')).setUserSession(user, user._openid);
      const state = window.outboxTest = { calls: [], uploads: 0 };
      uni.$ensureTcbAuthenticated = async () => {};
      const tcb = { __skipAuth: true,
        async uploadFile({ onUploadProgress }) {
          state.uploads++;
          state.progress = loaded => onUploadProgress({ loaded, total: 100 });
          await new Promise(resolve => { state.finishUpload = resolve; });
          return { fileID: 'cloud://test/saved.jpg' };
        },
        async callFunction({ name, data }) {
          if (name === 'getPostDetail' && data.postId === state.detail?._id) {
            return { result: { success: true, post: state.detail, commentCount: 0 } };
          }
          if (name === 'getPostList' && state.post) return { result: { success: true, posts: [state.post] } };
          if (name === 'contentCheck') {
            state.calls.push(data);
            return new Promise(resolve => { state.finish = result => resolve({ result }); });
          }
          return { result: { success: true, posts: [], tags: [], activities: [], notices: [], messages: [], total: 0 } };
        }
      };
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
      uni.$tcb = getApp().$tcb = tcb;
      uni.switchTab({ url: '/pages/index/index' });
    });
    await route('pages/index/index');
    const submit = async (title, image) => {
      await page.evaluate(() => uni.navigateTo({ url: '/pages-publish/add/add' }));
      await route('pages-publish/add/add');
      await page.waitForSelector('.floating-action-btn');
      await page.evaluate(({ title, image }) => {
        const editor = getCurrentPages().at(-1).$vm;
        Object.assign(editor, {
          title, content: '山林写满了雨', publishMode: 'poem', isOriginal: true,
          author: '读者', highlightLines: ['山林写满了雨'], selectedTags: ['雨'],
          selectedBackgroundColor: '#28374D', selectedTextColor: '#DDE6ED',
          imageList: image ? [{ compressedPath: '/static/images/seed.png', originalPath: '/static/images/seed.png', previewUrl: '/static/images/seed.png' }] : []
        });
        editor.goToPreview();
      }, { title, image });
      await route('pages-publish/preview/preview');
      await page.waitForSelector('.bottom-buttons .button-item:last-child', { visible: true });
      await page.tap('.bottom-buttons .button-item:last-child');
      await route('pages/index/index');
      await page.waitForSelector('.outbox-entry', { visible: true });
      assert.equal(await page.$eval('.outbox-title', el => el.textContent), title);
      assert.equal(await page.$('.app-toast--masked'), null);
    };
    const waitForStatus = status => page.waitForFunction(value =>
      document.querySelector('.outbox-state')?.textContent === value, {}, status);
    const waitForProgress = value => page.waitForFunction(expected => {
      const label = document.querySelector('.outbox-percent')?.textContent;
      const bar = document.querySelector('.outbox-fill');
      const width = bar?.parentNode.getBoundingClientRect().width;
      return label === expected + '%' && width && Math.abs(bar.getBoundingClientRect().width / width * 100 - expected) < 1;
    }, {}, value);
    await submit('春雨', true);
    await waitForStatus('正在上传图片');
    await page.waitForFunction(() => !!outboxTest.finishUpload);
    await waitForProgress(5);
    await page.evaluate(() => outboxTest.progress(50));
    await waitForProgress(45);
    assert.equal(await page.$eval('.empty-state', el => el.getBoundingClientRect().height), 0, '已有待发布作品时隐藏发首帖引导');
    await page.waitForFunction(() => document.querySelector('.outbox-thumbnail img')?.naturalWidth > 0);
    assert.match(await page.$eval('.outbox-excerpt', el => el.textContent), /山林写满了雨/);
    if (process.env.OUTBOX_SCREENSHOT) await page.screenshot({ path: process.env.OUTBOX_SCREENSHOT });
    await page.evaluate(() => getCurrentPages().at(-1).$vm.onTabChange('following'));
    await page.waitForSelector('.outbox-entry', { hidden: true });
    await page.evaluate(() => {
      outboxTest.progress(75);
      getCurrentPages().at(-1).$vm.onTabChange('square');
    });
    await waitForProgress(65);
    assert.equal(await page.evaluate(() => outboxTest.calls.length), 0);
    await page.evaluate(() => outboxTest.finishUpload());
    await waitForStatus('发布中');
    await waitForProgress(85);
    await page.waitForFunction(() => outboxTest.calls.length === 1);
    const first = await page.evaluate(() => outboxTest.calls[0]);
    assert.equal(first.content, '山林写满了雨');
    assert.equal(first.backgroundColor, '#28374D');
    assert.deepEqual(first.fileIDs, ['cloud://test/saved.jpg']);
    assert.equal(await page.evaluate(() => !!uni.getStorageSync('publish_working_draft_v1')), false);
    await page.evaluate(() => outboxTest.finish({ success: false, message: '请重试' }));
    await waitForStatus('请重试');
    assert.equal(await page.$('.outbox-track'), null);
    await page.tap('.poem-outbox .retry');
    await page.waitForFunction(() => outboxTest.calls.length === 2);
    assert.equal(await page.evaluate(() => outboxTest.uploads), 1);
    assert.equal(await page.evaluate(() => outboxTest.calls[1].poemRequestId), first.poemRequestId);
    await waitForProgress(85);
    await page.evaluate(() => outboxTest.finish({ success: true, postId: 'saved' }));
    await waitForStatus('已发布');
    await waitForProgress(100);
    await page.waitForFunction(() => {
      const target = document.querySelector('.poem-outbox .dismiss');
      const rect = target.getBoundingClientRect();
      return target.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    await page.tap('.poem-outbox .dismiss');
    await page.waitForSelector('.outbox-entry', { hidden: true });
    await submit('第二首', false);
    await waitForStatus('发布中');
    await waitForProgress(50);
    await page.evaluate(() => outboxTest.finish({ success: false, reviewQueued: true }));
    await waitForStatus('已提交审核，通过后自动发布');
    assert.equal(await page.$('.outbox-percent'), null, '等待审核不可呈现已完成进度');
    assert.equal(await page.$('.poem-outbox .retry'), null);
    await page.tap('.poem-outbox .dismiss');
    await page.waitForSelector('.outbox-entry', { hidden: true });
    await submit('雨后', false);
    await page.waitForFunction(() => outboxTest.calls.length === 4);
    await page.evaluate(() => {
      outboxTest.post = { ...outboxTest.calls[3], _id: 'saved3', _openid: 'reader', authorName: '读者',
        createTime: Date.now(), votes: 0, commentCount: 0 };
      outboxTest.finish({ success: true, postId: 'saved3' });
    });
    await page.waitForFunction(() => document.querySelector('.post-title')?.textContent.includes('雨后'));
    assert.equal(await page.$('.outbox-entry'), null, '首屏已显示正式作品时去掉成功摘要');
    await submit('第四首', false);
    await page.waitForFunction(() => outboxTest.calls.length === 5);
    await page.evaluate(() => {
      outboxTest.detail = { ...outboxTest.calls[4], _id: 'saved4', _openid: 'reader', authorName: '读者',
        createTime: Date.now(), votes: 0, commentCount: 0 };
      outboxTest.finish({ success: true, postId: 'saved4' });
    });
    await page.waitForFunction(() => document.querySelector('.post-title')?.textContent.includes('第四首'));
    assert.equal(await page.$('.outbox-entry'), null, '混排未返回新诗时也用真实详情接替临时卡');
    assert.equal(await page.$$eval('.post-title', nodes => nodes.filter(node => node.textContent.includes('第四首')).length), 1);
    assert.deepEqual(errors, []);
    console.log('PASS H5 编辑页 → 预览 → 发布回首页、图片存储、上传百分比、失败重试、人工复核与正式作品接替');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({
      route: location.hash, text: document.body.innerText.slice(-280), uploads: window.outboxTest?.uploads, calls: window.outboxTest?.calls?.length,
      dismiss: document.querySelector('.poem-outbox .dismiss')?.getBoundingClientRect().toJSON(),
      targets: document.elementsFromPoint(350, 150).slice(0, 6).map(el => el.className)
    })));
    throw error;
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
