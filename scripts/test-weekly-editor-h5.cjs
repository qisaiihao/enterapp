// 只允许本地 H5 服务，编辑、保存和发布使用内存中的 adminManager。
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');
const weeklyAdmin = require('./helpers/weekly-admin.cjs');

async function test() {
  const api = weeklyAdmin();
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  const errors = [];
  const snap = async name => {
    if (process.env.WEEKLY_SHOTS) await page.screenshot({ path: 'unpackage/weekly-editor-' + name + '.png' });
  };
  try {
    page.setDefaultTimeout(10000);
    await page.setViewport({ width: Number(process.env.WEEKLY_WIDTH) || 390, height: 844, isMobile: true, hasTouch: true });
    page.on('pageerror', e => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    await page.exposeFunction('adminMock', data => api.run(data));
    await page.goto(new URL('#/pages/splash/splash', base).href, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
    await page.evaluate(async () => {
      getApp().loginAndCheckUser = () => getApp().finishLoginProcess();
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
    });
    await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && !!getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      // 开发服务热更新后 URL 自带版本参数，登录和面板必须共用同一份身份缓存。
      const selector = await (await fetch('/components/folder-selector/folder-selector.vue')).text();
      const state = await import(selector.match(/from "([^"\n]*utils\/app-state\.js[^"\n]*)"/)[1]);
      const admin = await import(selector.match(/from "([^"\n]*utils\/admin\.js[^"\n]*)"/)[1]);
      window.calls = [];
      window.favoritesChanged = 0;
      uni.$on('favorite-changed', () => window.favoritesChanged++);
      window.login = async id => {
        const user = { _openid: id, nickName: id, poemId: '12345' };
        uni.setStorageSync('userInfo', user);
        uni.setStorageSync('userOpenId', id);
        state.setUserSession(user, id);
        await admin.refreshAdminStatus();
        window.calls = [];
      };
      uni.$ensureTcbAuthenticated = async () => {};
      const tcb = { __skipAuth: true, async callFunction({ name, data }) {
        window.calls.push(data?.action || name);
        if (name === 'checkAdmin') return { result: { success: true, isAdmin: data.openid === 'editor', openid: data.openid } };
        if (name === 'getPostDetail') return { result: { success: true, post: {
          _id: 'p0', _openid: 'poet', authorName: '白榆', title: '晒被子', content: '一整天的太阳',
          isPoem: true, isOriginal: true, commentCount: 0, createTime: Date.now()
        } } };
        if (name === 'getComments') return { result: { success: true, comments: [], commentCount: 0 } };
        if (data?.action === 'getFavoriteFolders') return { result: { success: true,
          folders: [{ _id: 'real', name: '周刊候选', itemCount: 1 }] } };
        if (name === 'adminManager') return { result: await window.adminMock(data) };
        return { result: { success: true, posts: [], activities: [], notices: [], total: 0 } };
      } };
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
      uni.$tcb = getApp().$tcb = tcb;
      window.desk = () => getCurrentPages().at(-1).$vm;
      window.enter = () => uni.navigateTo({ url: '/pages-admin/weekly-management/weekly-management' });
      await window.login('reader');
      uni.navigateTo({ url: '/pages/post-detail/post-detail?id=p0' });
    });
    const visible = selector => page.waitForSelector(selector, { visible: true });
    const tap = async selector => { await visible(selector); await page.click(selector); };
    const wait = fn => page.waitForFunction(fn);
    const get = fn => page.evaluate(fn);
    const favorite = async () => {
      // 等待详情页入场动画结束，底栏的完整点击区域移进视口。
      await wait(() => {
        const el = document.querySelector('.bottom-action-bar .action-icon:last-child');
        const rect = el?.getBoundingClientRect();
        return desk().post?._id === 'p0' && rect?.height && rect.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
      });
      await tap('.bottom-action-bar .action-icon:last-child');
      await visible('.folder-item-wrapper .folder-item');
      await page.$eval('.folder-item', el => Promise.all(el.closest('.app-sheet-mask').getAnimations({ subtree: true })
        .filter(animation => animation.effect.getTiming().iterations !== Infinity).map(animation => animation.finished)));
    };
    await favorite();
    assert.equal(await page.$('.weekly-candidate'), null, '普通用户只看到自己的同名收藏夹');
    assert.equal(await get(() => calls.filter(a => a === 'checkAdmin').length), 0);
    assert.equal(await get(() => calls.filter(a => a === 'getFavoriteFolders').length), 1);
    await tap('.folder-item-wrapper .folder-item');
    await wait(() => window.favoritesChanged === 1);
    await page.waitForSelector('.folder-item', { hidden: true });
    await get(() => window.login('editor'));
    await favorite();
    await snap('favorite');
    assert.equal(await page.$$eval('.folder-name', els => els.filter(el => el.textContent === '周刊候选').length), 2);
    await page.$eval('.weekly-candidate', el => { el.click(); el.click(); });
    await wait(() => calls.includes('setWeeklyCandidate'));
    await page.waitForSelector('.folder-item', { hidden: true });
    assert.deepEqual(await get(() => calls.filter(a => ['setWeeklyCandidate', 'checkAdmin', 'getFavoriteFolders', 'addToFavorite'].includes(a))),
      ['getFavoriteFolders', 'setWeeklyCandidate']);
    assert.equal(await get(() => window.favoritesChanged), 1);
    await api.run({ action: 'setWeeklyCandidate', postId: 'p1', included: true });
    await get(() => uni.redirectTo({ url: '/pages-content/favorite-folders/favorite-folders' }));
    await visible('.favorite-folders-page .weekly-candidate');
    await snap('folders');
    await tap('.favorite-folders-page .weekly-candidate');
    await wait(() => desk().fromFolder && desk().poolTotal === 2 && !desk().advancing);
    await snap('candidates');
    assert.deepEqual(await get(() => calls.filter(a => a === 'checkAdmin' || a.includes('Weekly') && a !== 'setWeeklyCandidate')),
      ['listWeeklySavedCandidates'], '直接查看候选无需加载管理历史或另查权限');
    assert.equal(await get(() => desk().draftKey), '', '只看候选不会产生空草稿');
    await tap('.remove-candidate');
    await wait(() => desk().poolTotal === 1 && !desk().busy);
    assert.equal(await get(() => desk().currentId), 'p0');
    await tap('.back');
    await visible('.favorite-folders-page .weekly-candidate');
    await get(() => uni.navigateBack());
    await wait(() => getCurrentPages().at(-1)?.route === 'pages/login/login');
    await get(() => window.enter());
    await visible('.weekly-admin-page .create');
    await wait(() => !desk().refreshing);
    await snap('home');
    await tap('.create');
    await tap('.choose-candidates');
    await snap('folder-source');
    await tap('.start');
    await wait(() => desk().currentId === 'p0');
    assert.equal(await get(() => desk().poolTotal), 1);
    await tap('.back');
    await tap('.resume');
    await wait(() => desk().currentId === 'p0' && desk().fromFolder && !desk().advancing);
    await snap('read');
    await tap('.pick');
    await wait(() => !desk().currentId && desk().selectedIds.length === 1);
    await tap('.scope');
    await tap('.filters .plain:first-child');
    await tap('.start');
    await wait(() => desk().currentId === 'p1' && !desk().fromFolder);
    assert.deepEqual(await get(() => [...desk().selectedIds]), ['p0'], '从候选切换到当期原创后保留已选，不重复推荐');
    assert.equal(await get(() => desk().poolTotal), 165);
    await tap('.hold');
    await wait(() => desk().currentId === 'p2');
    await tap('.decisions .plain');
    await wait(() => desk().currentId === 'p1' && !desk().held.length);
    await tap('.hold');
    await wait(() => desk().currentId === 'p2');
    await tap('.back');
    await visible('.resume');
    await snap('draft');
    await page.evaluate(() => uni.navigateBack());
    await page.waitForSelector('.weekly-admin-page', { hidden: true });
    await page.evaluate(() => window.enter());
    await tap('.resume');
    await wait(() => desk().currentId === 'p2' && !desk().listLoading);
    assert.deepEqual(await get(() => [[...desk().selectedIds], [...desk().held]]), [['p0'], ['p1']]);
    await snap('long');
    const buttonTop = await page.$eval('.pick', el => el.getBoundingClientRect().top);
    await page.mouse.move(150, 360);
    await page.mouse.wheel({ deltaY: 500 });
    await wait(() => desk().lastReaderTop > 150);
    assert.equal(await page.$eval('.pick', el => el.getBoundingClientRect().top), buttonTop, '长诗滚动时按钮位置固定');
    await tap('.skip');
    await wait(() => desk().currentId === 'p3');
    await wait(() => document.querySelector('.paper').getBoundingClientRect().top > 0);
    await tap('.pick');
    await tap('.counts .link');
    await wait(() => !desk().checking);
    await tap('.row:nth-of-type(2) .moves .icon:first-child');
    assert.deepEqual(await get(() => [...desk().selectedIds]), ['p3', 'p0']);
    await snap('order');
    await tap('.dock .primary');
    await visible('.field input');
    await page.type('.field input', 'Winter');
    await snap('info');
    await tap('.preview-btn');
    await visible('.release');
    assert.equal(await page.$eval('.preview .copy', node => node.innerText), '第一行\n第二行\n第三行');
    await tap('.preview .nav uni-button:last-child');
    await wait(() => document.querySelector('.preview .copy')?.textContent === '一整天的太阳');
    await snap('preview');
    await tap('.release');
    await wait(() => desk().screen === 'home' && !desk().busy);
    assert.equal(api.tables.weekly_issues[0].title, 'Winter');
    assert.deepEqual(Array.from(api.tables.weekly_issues[0].featuredPostIds), ['p3', 'p0']);
    await tap('.open-candidates');
    await wait(() => desk().fromFolder && !desk().listLoading);
    assert.equal(await get(() => desk().poolTotal), 0, '发布后再次打开清单为空');
    await tap('.back');
    await tap('.entry');
    await wait(() => desk().screen === 'order' && !desk().checking);
    await tap('.moves .icon:last-child');
    await tap('.dock .primary');
    await tap('.dock .secondary');
    assert.equal(api.tables.weekly_issues[0].featuredPostIds.length, 2);
    await tap('.preview-btn');
    await tap('.release');
    await wait(() => desk().screen === 'home' && !desk().busy);
    assert.equal(api.tables.weekly_issues[0].featuredPostIds.length, 1);
    await tap('.tabs .tab:nth-child(2)');
    await tap('.create');
    await wait(() => desk().activityChoices.length === 3);
    await snap('source');
    await tap('.section .row:nth-of-type(2)');
    await tap('.start');
    await wait(() => !!desk().currentId && !desk().listLoading);
    assert.equal(await get(() => desk().topicSubmissionActivityId), 'winter');
    await tap('.hold');
    await tap('.pick');
    await tap('.counts .plain:first-child');
    await wait(() => desk().screen === 'list' && !desk().checking);
    await snap('held');
    await tap('.row');
    await tap('.pick');
    await wait(() => desk().screen === 'order' && !desk().checking);
    await tap('.dock .primary');
    await tap('.preview-btn');
    await tap('.release');
    await wait(() => desk().screen === 'home' && !desk().busy);
    assert.deepEqual(Array.from(api.tables.weekly_topics[0].selectedPostIds), ['p2', 'p0']);
    assert.equal(api.tables.weekly_topics[0].activityId, 'winter');
    await tap('.tabs .tab:first-child');
    await tap('.create');
    await tap('.start');
    await wait(() => desk().currentId === 'p0');
    // 连续操作覆盖本期第一页，超限时停在同一首，跳过后能读到第 101 首。
    await get(async () => {
      const editor = desk();
      for (let i = 0; i < 31; i++) await editor.decide('picked');
    });
    assert.deepEqual(await get(() => [desk().selectedIds.length, desk().currentId]), [30, 'p30']);
    await get(async () => {
      const editor = desk();
      for (let i = 30; i < 100; i++) await editor.decide('skipped');
    });
    await wait(() => desk().currentId === 'p100');
    assert.equal(await get(() => desk().pool.length), 165);
    await tap('.back');
    await tap('.resume');
    await wait(() => desk().currentId === 'p100' && !desk().advancing && desk().currentPost);
    assert.equal(await get(() => desk().skipped.length), 70);
    await tap('.source-bar .link');
    await visible('.search input');
    await page.type('.search input', '145');
    await wait(() => desk().currentId === 'p145' && desk().listRows.length === 1);
    await tap('.row');
    await wait(() => desk().screen === 'read');
    await tap('.back');
    await wait(() => desk().screen === 'list');
    assert.equal(await get(() => desk().selectedIds.length), 30);
    await tap('.counts .link');
    await wait(() => !desk().checking);
    assert.match(await page.$eval('.warning', el => el.textContent), /曾收录/);
    assert.deepEqual(errors, []);
    console.log('周刊管理 H5 收藏隔离、候选选稿与清空、阅读、待定、撤销、断点恢复、编排、预览、更新和主题发布通过');
  } catch (error) {
    console.error(errors, await page.evaluate(() => [location.hash, document.body.innerText.slice(-480)]));
    await snap('error');
    throw error;
  } finally { await browser.close(); }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
