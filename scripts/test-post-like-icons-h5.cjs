// 先启动 dev:h5。只允许本地静态资源请求，模拟两名作者的帖子和点赞回包。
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
  const feed = '.feed-posts-container .post-item-wrapper .like-icon';
  const detail = '.post-detail-page .button-group .like-icon';
  async function expectIcons(selector, names, firstScale = 1) {
    await page.waitForFunction((selector, names, firstScale) => {
      const nodes = [...document.querySelectorAll(selector)].filter(node => node.offsetWidth);
      return nodes.length >= names.length && names.every((name, i) => {
        const img = nodes[i].querySelector('img');
        const transform = getComputedStyle(nodes[i]).transform;
        const scale = transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a;
        return img?.naturalWidth && img.src.endsWith('/static/images/' + name + '.png')
          && Math.abs(scale - (i === 0 ? firstScale : 1)) < 0.001;
      });
    }, {}, selector, names, firstScale);
  }
  async function changeMode(index) {
    await page.evaluate(() => uni.navigateTo({ url: '/pages/settings/settings' }));
    await page.waitForSelector('.like-style', { visible: true });
    const choices = await page.$$('.like-style');
    assert.equal(choices.length, 2);
    assert.ok(await choices[1 - index].evaluate(node => node.classList.contains('active')));
    await choices[index].click();
    await page.waitForFunction(i => document.querySelectorAll('.like-style')[i]?.classList.contains('active'), {}, index);
    await page.click('.settings-back-btn');
    await page.waitForSelector('.settings-page', { hidden: true });
  }
  try {
    page.setDefaultTimeout(15000);
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['about:', 'data:', 'blob:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
    });
    await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      const user = { _openid: 'reader', nickName: '读者' };
      (await import('/utils/app-state.js')).setUserSession(user, user._openid);
      uni.setStorageSync('userInfo', user);
      uni.$ensureTcbAuthenticated = async () => {};
      const posts = ['reader', 'other'].map((author, i) => ({
        _id: 'poem' + i, _openid: author, authorName: i ? '另一位作者' : '读者',
        title: i ? '夜雨' : '春日', content: i ? '雨敲着屋檐' : '窗外有一棵树',
        isOriginal: true, isPoem: true, votes: i ? 8 : 3, isVoted: false, createTime: Date.now() - i
      }));
      window.voteCalls = [];
      const tcb = { __skipAuth: true, async callFunction({ name, data = {} }) {
        if (name === 'getPostList') return { result: { success: true, posts: data.skip ? [] : posts } };
        if (name === 'getPostDetail') return { result: { success: true, post: { ...posts[0] } } };
        if (name === 'vote') {
          window.voteCalls.push(data.postId);
          const isLiked = window.voteCalls.length === 1;
          return { result: { success: true, votes: isLiked ? 4 : 3, isLiked } };
        }
        return { result: { success: true, posts: [], activities: [], notices: [], comments: [], total: 0 } };
      } };
      uni.$tcb = getApp().$tcb = getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
      uni.switchTab({ url: '/pages/index/index' });
    });
    await expectIcons(feed, ['seed', 'flower']);
    await changeMode(1);
    await expectIcons(feed, ['like-groups/watering_pot', 'like-groups/cheese']);
    await page.click('.post-content-navigator .post-item');
    await expectIcons(detail, ['like-groups/watering_pot']);
    await page.click(detail);
    await expectIcons(detail, ['like-groups/fig'], 0.88);
    await page.waitForFunction(() => window.voteCalls.length === 1 && !getCurrentPages().at(-1).$vm.votingInProgress);
    await page.evaluate(() => uni.navigateBack());
    await page.waitForSelector('.post-detail-page', { hidden: true });
    await expectIcons(feed, ['like-groups/fig', 'like-groups/cheese'], 0.88);
    await changeMode(0);
    await expectIcons(feed, ['leafplus', 'flower']);
    await changeMode(1);
    await expectIcons(feed, ['like-groups/fig', 'like-groups/cheese'], 0.88);
    await page.click(feed);
    await expectIcons(feed, ['like-groups/watering_pot', 'like-groups/cheese']);
    assert.deepEqual(await page.evaluate(() => window.voteCalls), ['poem0', 'poem0']);
    assert.deepEqual(errors, []);
    console.log('PASS H5 设置与已打开的首页联动，自己与他人的帖子、详情点赞、跨阶段切换和取消赞');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({
      hash: location.hash, text: document.body.innerText.slice(-160),
      icons: [...document.querySelectorAll('.like-icon')].map(el => el.querySelector('img')?.src),
      calls: window.voteCalls
    })));
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
