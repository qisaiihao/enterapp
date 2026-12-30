const assert = require('node:assert/strict');
const os = require('node:os');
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
    page.setDefaultTimeout(9000);
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    page.on('console', message => {
      if (message.text().includes('Extraneous non-props attributes (practice)')) errors.push(message.text());
    });
    const wide = process.argv.includes('--wide');
    await page.setViewport({ width: wide ? 1180 : 390, height: wide ? 820 : 844, isMobile: !wide, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
        (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    await page.evaluateOnNewDocument(() => {
      const user = window.reader = { _openid: 'reader', nickName: '小林', newUserGuide: 'community', profileCompleted: true };
      window.calls = [];
      window.__tcbAppInstance = {
        __skipAuth: true,
        database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [user] }) }) }) }),
        async callFunction({ name, data = {} }) {
          window.calls.push(name);
          if (name === 'login') return { result: { openid: user._openid } };
          if (data.action === 'advanceGuide') {
            const from = user.newUserGuide;
            const stage = { start: 'invite', later: 'write', practice: 'done' }[data.step];
            user.newUserGuide = stage;
            return { result: { success: true, from, stage } };
          }
          const posts = name === 'getPostList' ? [{ _id: 'p1', _openid: 'reader', authorName: '小林', content: '窗前一朵云',
            isPoem: true, isOriginal: true, createTime: Date.now(), votes: 0 }] : [];
          return { result: { success: true, userInfo: { ...user }, posts, activities: [], notices: [], count: 0, total: 0,
            unreadCount: 0, isAdmin: false, config: { enabled: false }, poets: [{ _id: 'poet', name: '海子' }] } };
        }
      };
    });
    await page.goto(new URL('#/pages/splash/splash', base).href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      (await import('/utils/app-state.js')).setUserSession({ ...reader });
      uni.setStorageSync('userInfo', { ...reader });
      uni.switchTab({ url: '/pages/poem-square/poem-square' });
    });
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    const click = async selector => {
      await page.waitForSelector(selector, { visible: true });
      await page.click(selector);
    };
    const replayHint = '可在「我 → 设置 → 新手引导」重看';
    async function expectReplayHint() {
      await page.waitForFunction(title => [...document.querySelectorAll('.app-toast__title')]
        .some(node => node.offsetWidth && node.textContent === title), {}, replayHint);
      assert.equal(await page.$('.app-toast--masked'), null);
      await page.waitForSelector('.app-toast', { hidden: true });
    }
    async function step(title, selector = '.guide-body') {
      await page.waitForFunction(t => [...document.querySelectorAll('.guide-title')].some(node =>
        node.offsetWidth && node.innerText === t), {}, title);
      await pause(470);
      const state = await page.evaluate(() => {
        const q = s => [...document.querySelectorAll(s)].find(el => el.offsetWidth);
        const rect = q('.guide-focus')?.getBoundingClientRect();
        const note = q('.guide-note').getBoundingClientRect();
        return { box: rect && [rect.left, rect.top, rect.width, rect.height].map(Math.round), noteBottom: note.bottom,
          text: q('.guide-copy').innerText };
      });
      console.log(title, state.box);
      assert.ok(state.box, title + ' 缺少聚焦区域');
      if (wide && ['活动', '我', '回到诗歌'].includes(title)) assert.ok(state.box[0] < 180, '宽屏引导应跟随侧栏');
      if (process.env.GUIDE_SHOTS) await page.screenshot({ path: path.join(os.tmpdir(), 'guide-' + title + '.png') });
      assert.ok(state.noteBottom < page.viewport().height, title + ' 气泡超出屏幕');
      if (selector) await click(selector);
    }
    await step('原创');
    await step('筛选诗歌');
    await step('读诗', '.guide-focus');
    await step('按诗人读');
    await step('分享诗歌');
    await step('广场', '.guide-focus');
    await step('关注和讨论');
    await step('搜索和消息');
    await step('活动', '.guide-focus');
    await step('周刊和诗社');
    await step('我', '.guide-focus');
    await step('作品集与收藏');
    await step('个人菜单');
    await step('回到诗歌', '.guide-focus');
    await step('轮到你了', wide ? '.guide-secondary' : '.guide-primary');
    if (wide) {
      await page.waitForFunction(() => reader.newUserGuide === 'write');
      assert.equal(await page.evaluate(title => document.body.innerText.includes(title), replayHint), false, '先看原创不提示重看');
      await click('.poem-square .tab-bar-action-btn--compose');
    }
    async function openHighlights() {
      await step('借你一首小诗');
      await step('发布模式');
      await step('文字排版');
      await step('行距和字距');
      await step('卡片排版', '.guide-focus');
      await click(wide ? '.guide-secondary' : '.guide-primary');
      await step('组诗');
      await step('标签和图片');
      await step('选高光', '.guide-focus');
    }
    async function openColors() {
      await openHighlights();
      await click('.highlight-content-line:nth-child(3)');
      await click('.highlight-content-line:nth-child(4)');
      await click('.highlight-action-btn');
      await step('诗卡配色', '.guide-focus');
    }
    await openColors();
    await click('.palette-card');
    await click('.color-option');
    await step('看看效果', '.guide-focus');
    await step('高光', null);
    const preview = () => page.$eval('.sample-paper', el => el.textContent);
    assert.equal(await preview(), '一排晾着的白衬衫齐齐换了行');
    assert.equal(!!await page.$('.sample-paper .poem-rich-text--vertical'), !wide);
    await click('.guide-body');
    await step('展开全诗', null);
    assert.ok((await preview()).includes('我把回车键背上屋顶'));
    await click('.guide-body');
    for (const title of ['标题和作者', '创作落款', '谁能读到', '存草稿', '发布']) await step(title);
    await step('练习完成', '.guide-primary');
    await page.waitForSelector('.writing-practice', { hidden: true });
    assert.equal(await page.evaluate(title => document.body.innerText.includes(title), replayHint), false, '完成练习不提示重看');
    assert.deepEqual(await page.evaluate(() => [
      getCurrentPages().at(-1).$vm.content, reader.newUserGuide, !!uni.getStorageSync('publish_working_draft_v1'),
      !!uni.getStorageSync('preview_post'), calls.filter(n => /saveDraft|publishPost|createPost/.test(n))
    ]), ['', 'done', false, false, []]);
    await page.evaluate(() => uni.switchTab({ url: '/pages/poem-square/poem-square' }));
    await page.waitForSelector('.poem-square .top-left, .poem-square .tab-bar-action-btn--compose', { visible: true });
    await pause(350);
    assert.equal(await page.$('.guide-layer'), null);
    await page.evaluate(() => {
      uni.setStorageSync('publish_working_draft_v1', {
        content: '留给明天的诗', publishMode: 'poem', isOriginal: true, updatedAt: Date.now(),
        poemVertical: true, highlightLines: ['留给明天的诗'], imageList: []
      });
      uni.navigateTo({ url: '/pages/settings/settings' });
    });
    await click('.guide-practice');
    await step('借你一首小诗', '.guide-skip');
    await page.waitForSelector('.writing-practice', { hidden: true });
    await expectReplayHint();
    assert.deepEqual(await page.evaluate(() => {
      const vm = getCurrentPages().at(-1).$vm;
      return [vm.content, vm.poemVertical, uni.getStorageSync('publish_working_draft_v1').content];
    }), ['留给明天的诗', true, '留给明天的诗']);
    await click('.compose-actions--editor .back-btn');
    await click('.app-dialog-button:not(.app-dialog-button--confirm)');
    await click('.guide-replay');
    await step('原创', '.guide-skip');
    await page.waitForSelector('.guide-layer', { hidden: true });
    await expectReplayHint();
    await page.evaluate(() => {
      uni.removeStorageSync('publish_working_draft_v1');
      reader.newUserGuide = 'invite';
      getApp().globalData.userInfo.newUserGuide = 'invite';
      uni.navigateTo({ url: '/pages-publish/add/add' });
    });
    await click('.practice-invite uni-text');
    await openHighlights();
    await click('.practice-lines .practice-skip');
    await expectReplayHint();
    await page.evaluate(() => uni.navigateBack());
    await page.waitForSelector('.poem-square', { visible: true });
    await page.evaluate(() => {
      reader.newUserGuide = 'write';
      getApp().globalData.userInfo.newUserGuide = 'write';
      uni.navigateTo({ url: '/pages-publish/add/add' });
    });
    await openColors();
    await click('.color-picker .practice-skip');
    await expectReplayHint();
    assert.deepEqual(errors, []);
    console.log('导览、跳过后的重看提示、排版、高光、配色与草稿隔离通过');
  } catch (err) {
    console.log(await page.evaluate(() => [location.hash, document.body.innerText.slice(-340), window.calls?.slice(-6)]));
    await page.screenshot({ path: path.join(os.tmpdir(), 'guide-fail.png') });
    throw err;
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
