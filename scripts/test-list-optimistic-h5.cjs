const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

// 用真实 Vue 模板和云调用封装验证页面变化，只允许访问本地开发服务的静态资源。
async function main() {
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true
  });
  try {
    const page = await browser.newPage();
    const origin = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/').origin;
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['about:', 'data:', 'blob:'].includes(url.protocol) ||
          (url.origin === origin && ['GET', 'HEAD'].includes(request.method()))) request.continue();
      else request.abort();
    });
    page.setDefaultTimeout(12000);
    await page.goto(origin + '/#/pages/login/login', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    const result = await page.evaluate(async () => {
      (await import('/utils/app-state.js')).setUserSession({ _openid: 'viewer' }, 'viewer');
      const context = getCurrentPages().at(-1).$vm.$.appContext;
      const source = await (await fetch('/components/overlay/AppActionSheet.vue')).text();
      const { h, render, nextTick } = await import(source.match(/from "([^"\n]*vue\.runtime\.esm\.js[^"\n]*)"/)[1]);
      const container = document.body.appendChild(document.createElement('div'));
      const calls = [], checks = [], responses = [], alerts = [];
      const tcb = { __skipAuth: true, callFunction({ name, data }) {
        calls.push(data.action || name);
        return new Promise(resolve => responses.push(result => resolve({ result })));
      } };
      uni.$tcb = getApp().$tcb = context.config.globalProperties.$tcb = tcb;
      uni.showModal = ({ success }) => success({ confirm: true });
      uni.showToast = ({ title }) => alerts.push(title);
      uni.showLoading = () => { throw new Error('不应显示阻塞加载'); };
      const tap = dataset => ({ currentTarget: { dataset } });
      async function mount(file, state, props = {}) {
        render(null, container);
        const original = (await import(file)).default;
        const fixture = { ...original, mixins: [], watch: {}, data() { return { ...original.data.call(this), ...state }; } };
        for (const key of Object.keys(fixture)) if (/^on[A-Z]/.test(key)) delete fixture[key];
        const node = h(fixture, props);
        node.appContext = context;
        render(node, container);
        await nextTick();
        return node.component.proxy;
      }
      async function verify(selector, expected) {
        await nextTick();
        const items = [...container.querySelectorAll(selector)];
        const actual = typeof expected === 'number' ? items.length : items[0]?.textContent;
        if (actual !== expected) throw new Error([selector, actual, expected, calls, alerts].join(' / '));
        checks.push(actual);
      }
      async function finish(success) {
        await new Promise(resolve => setTimeout(resolve, 10));
        if (!responses.length) throw new Error('未发起写入 ' + JSON.stringify({ calls, alerts }));
        responses.shift()({ success, message: '模拟失败', portfolioId: 'new-id' });
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      const row = { _id: 'id', name: '原名', portfolioId: 'record', content: '春天', title: '草稿一' };
      for (const file of ['portfolio', 'favorite-folders']) {
        const vm = await mount('/pages-content/' + file + '/' + file + '.vue', { folders: [{ ...row }] });
        vm.editFolderName(vm.folders[0]);
        await nextTick();
        vm.editingFolderName = '新名';
        vm.saveFolderName();
        await verify('.folder-name', '新名');
        await finish(false);
        await verify('.folder-name', '原名');
      }
      const messages = await mount('/pages-tools/messages/messages.vue', { hasLoaded: true, messages: [{ ...row }] });
      messages._messageViewer = 'viewer';
      messages._deletedMessageIds = new Set();
      messages.deleteMessage(tap({ messageid: 'id' }));
      await verify('.message-item-wrapper', 0);
      await finish(false);
      await verify('.message-item-wrapper', 1);
      const drafts = await mount('/pages-content/draft-box/draft-box.vue', { isLoading: false, drafts: [{ ...row }] });
      drafts._draftViewer = 'viewer';
      drafts._removedDraftIds = new Set();
      drafts.deleteDraft(tap({ draftId: 'id' }));
      await verify('.draft-item-wrapper', 0);
      await finish(false);
      await verify('.draft-item-wrapper', 1);
      const detail = await mount('/pages-content/portfolio-detail/portfolio-detail.vue', {
        folderId: 'folder', isLoading: false, hasMore: false, postList: [{ ...row }],
        myPosts: [{ _id: 'new', content: '秋天' }], selectedPostIds: ['new']
      });
      detail.addToPortfolio();
      await verify('.post-item-wrapper', 2);
      await finish(true);
      detail.onDeleteFromPortfolio(tap({ portfolioid: 'new-id' }));
      await verify('.post-item-wrapper', 1);
      await finish(false);
      await verify('.post-item-wrapper', 2);
      const selector = await mount('/components/portfolio-selector/portfolio-selector.vue', {
        showClone: true, isLoading: false, portfolios: [{ ...row, itemCount: 1 }]
      }, { postId: 'post' });
      selector.selectPortfolio(tap({ portfolioId: 'id' }));
      await nextTick();
      checks.push(selector.showClone, selector.portfolios[0].itemCount);
      await finish(false);
      checks.push(selector.portfolios[0].itemCount);
      render(null, container);
      return { calls, checks };
    });
    assert.deepEqual(result.calls, ['updatePortfolioFolder', 'updateFavoriteFolder', 'deleteMessage', 'deleteDraft', 'addToPortfolio', 'removeFromPortfolio', 'addToPortfolio']);
    assert.deepEqual(result.checks, ['新名', '原名', '新名', '原名', 0, 1, 0, 1, 2, 1, 2, false, 2, 1]);
    console.log('[test-list-optimistic-h5] PASS: 7 deferred writes, immediate DOM updates and local rollback, no live writes');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
