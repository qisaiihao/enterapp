const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

// 使用开发服务的真实模板和本地图片，禁用页面加载钩子以及所有外部请求。
async function main() {
  const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (['data:', 'blob:', 'about:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(request.method()))) return request.continue();
      return request.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    const rows = await page.evaluate(async () => {
      const context = getCurrentPages().at(-1).$vm.$.appContext;
      const source = await (await fetch('/components/poem/PoemCard.vue')).text();
      const { h, render, reactive, nextTick } = await import(source.match(/from "([^"\n]*vue\.runtime\.esm\.js[^"\n]*)"/)[1]);
      const host = document.body.appendChild(document.createElement('div'));
      host.style.cssText = 'position:fixed;inset:0;overflow:auto;';
      const targets = {
        mine: '/pages-content/portfolio-detail/portfolio-detail.vue',
        other: '/pages-content/other-portfolio/other-portfolio.vue',
        weekly: '/pages-content/weekly-ranking/weekly-ranking.vue',
        activity: '/components/activity/ActivityPoemCard.vue',
        society: '/pages-community/components/society/SocietyStackFront.vue'
      };
      const results = [];
      for (const [name, file] of Object.entries(targets)) {
        const component = { ...(await import(file)).default };
        for (const key of Object.keys(component)) if (/^on[A-Z]/.test(key)) delete component[key];
        const text = '落日\n江水\n月光';
        const post = reactive({
          _id: 'fixture', _openid: 'author', authorSignature: '/static/images/avatar.png',
          isPoem: true, isOriginal: true, content: text, displayContent: text,
          signatureLayout: { excerpt: { position: { x: 0.2, bottom: 30 } }, full: { position: { x: 0.7, bottom: 60 } } }
        });
        const vnode = h(component, name === 'society' ? { card: post, avatar: post.authorSignature } :
          name === 'activity' ? { item: post } : {});
        vnode.appContext = context;
        render(vnode, host);
        const instance = vnode.component.proxy;
        if (name === 'weekly') Object.assign(instance, { rankingItems: [post], rankingLoading: false });
        else if (name === 'mine' || name === 'other') Object.assign(instance, { postList: [post], isLoading: false });
        for (const state of name === 'society' ? ['excerpt'] : ['excerpt', 'full', 'long']) {
          if (name === 'activity') instance.expanded = state !== 'excerpt';
          else post.isExpanded = state !== 'excerpt';
          if (state === 'long') post.content = post.displayContent = text.repeat(15);
          await nextTick();
          const handle = host.querySelector('.signature-handle');
          if (!handle) throw new Error('Missing signature in ' + name + '/' + state);
          const plane = handle.closest('.signature-plane').getBoundingClientRect();
          const box = handle.closest('.post-item, .stack-work').getBoundingClientRect();
          const sig = handle.getBoundingClientRect();
          results.push({ name, state, x: (sig.left - plane.left) / (plane.width - sig.width),
            bottom: box.bottom - sig.bottom, height: box.height, unit: uni.upx2px(500) / 500 });
        }
        for (const flags of [{ isAnonymous: true }, { isAnonymous: false, isOriginal: false }]) {
          Object.assign(post, flags);
          await nextTick();
          if (host.querySelector('.signature-handle, .stack-signature')) throw new Error('Private signature in ' + name);
        }
        render(null, host);
      }
      return results;
    });
    for (const row of rows) {
      const excerpt = row.state === 'excerpt';
      assert.ok(Math.abs(row.x - (excerpt ? 0.2 : 0.7)) < 0.01, JSON.stringify(row));
      assert.ok(Math.abs(row.bottom - (excerpt ? 30 : 60) * row.unit) < 2, JSON.stringify(row));
      if (row.state === 'long') {
        const full = rows.find(other => other.name === row.name && other.state === 'full');
        assert.ok(row.height > full.height * 2 && Math.abs(row.bottom - full.bottom) < 1, JSON.stringify(row));
      }
    }
    console.log('作品集、他人作品集、周榜、活动和诗社卡片签名定位验证通过');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
