const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const puppeteer = require('puppeteer-core');

async function main() {
  const appUrl = new URL(process.env.H5_URL || 'http://127.0.0.1:8081/');
  const executablePath = [process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(file => file && fs.existsSync(file));
  assert.ok(executablePath, 'Chrome or Edge required');

  let signatureBytes;
  const requests = [];
  const imageServer = http.createServer((req, res) => {
    requests.push({ path: req.url, origin: req.headers.origin });
    res.setHeader('Content-Type', 'image/png');
    if (req.url === '/allowed.png') res.setHeader('Access-Control-Allow-Origin', appUrl.origin);
    res.end(signatureBytes);
  });
  await new Promise(resolve => imageServer.listen(0, '127.0.0.1', resolve));
  const imageOrigin = `http://127.0.0.1:${imageServer.address().port}`;
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath, headless: true });
    const page = await browser.newPage();
    page.on('pageerror', error => console.error(error.message));
    page.setDefaultTimeout(20000);
    await page.setViewport({ width: 430, height: 932, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      const isLocal = [appUrl.origin, imageOrigin].includes(url.origin) || ['data:', 'blob:'].includes(url.protocol);
      return isLocal ? request.continue() : request.abort();
    });
    await page.goto(`${appUrl.href}#/pages/login/login`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => typeof uni !== 'undefined' && getCurrentPages().at(-1)?.$vm);
    const signature = await page.evaluate(async origin => {
      const globals = getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties;
      const consent = await import('/utils/privacyConsent.js');
      consent.acceptPrivacyConsent();
      const auth = (await import('/utils/auth.js')).default;
      auth.getOpenId = async () => 'viewer';
      const { patchAppState } = await import('/utils/app-state.js');
      patchAppState({ openid: 'viewer' });
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#de078d';
      ctx.fillRect(20, 20, 200, 40);
      const signatureDataUrl = canvas.toDataURL('image/png');
      window.signatureCalls = [];
      const user = { _openid: 'viewer', nickName: '林夕', poemId: '12345', signatureUrl: origin + '/allowed.png' };
      uni.setStorageSync('userInfo', user);
      (await import('/utils/app-state.js')).setUserSession(user, user._openid);
      uni.$ensureTcbAuthenticated = async () => {};
      const tcb = { __skipAuth: true };
      globals.$tcb = tcb;
      uni.$tcb = getApp().$tcb = tcb;
      tcb.callFunction = async ({ name, data }) => {
        if (name === 'updateUserProfile') {
          window.savedProfile = JSON.parse(JSON.stringify(data));
          user.signatureLayout = window.savedProfile.signatureLayout;
          return { result: { success: true } };
        }
        if (name === 'contentCheck') {
          window.published = { ...data, _id: 'allowed', _openid: 'viewer', authorSignature: user.signatureUrl };
          return { result: { success: true, code: 0, postId: 'allowed' } };
        }
        if (name === 'getPostList' && window.published) return { result: { success: true, posts: [window.published] } };
        if (name === 'getPostDetail' && data.action === 'getCardSignature') {
          window.signatureCalls.push(data.postId);
          return { result: { success: true, signatureDataUrl } };
        }
        if (name === 'getPostDetail') return { result: { success: true, post: {
          ...window.published, _id: data.postId, authorName: '林夕',
          _openid: 'another-author',
          signatureLayout: data.postId === 'allowed' ? user.signatureLayout :
            data.postId === 'hidden' ? { full: { size: 100, visible: false, position: null } } : null,
          authorSignature: origin + '/' + data.postId + '.png'
        } } };
        return { result: { success: true, openid: 'viewer', userInfo: user, config: { enabled: false }, comments: [], tags: [], activities: [], notices: [], posts: [] } };
      };
      return signatureDataUrl;
    }, imageOrigin);
    signatureBytes = Buffer.from(signature.split(',')[1], 'base64');

    const route = name => page.waitForFunction(path => getCurrentPages().at(-1)?.route === path && !!getCurrentPages().at(-1)?.$vm, {}, name);
    await page.evaluate(() => uni.switchTab({ url: '/pages/index/index' }));
    await route('pages/index/index');
    await page.evaluate(() => uni.navigateTo({ url: '/pages-user/profile-edit/profile-edit' }));
    await route('pages-user/profile-edit/profile-edit');
    await page.waitForSelector('.signature-remove-btn', { visible: true });
    const adjust = async () => {
      await page.tap('.signature-adjust-btn');
      await route('pages-user/signature-adjust/signature-adjust');
      await page.waitForSelector('.signature-full .signature-resize', { visible: true });
      await page.waitForSelector('.signature-excerpt .signature-image-small', { visible: true });
    };
    const cardSettings = () => page.evaluate(() => JSON.parse(JSON.stringify(getCurrentPages().at(-1).$vm.layout)));
    let cardSelector = '.signature-full';
    const handle = () => page.$eval(cardSelector + ' .signature-handle', el => {
      const card = el.closest('.signature-plane').getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width, height: rect.height,
        relativeX: (rect.left - card.left) / (card.width - rect.width),
        bottom: card.bottom - rect.bottom };
    });
    const drag = async (dx, dy) => {
      const start = await handle();
      await page.touchscreen.touchStart(start.x, start.y);
      await page.touchscreen.touchMove(start.x + dx / 2, start.y + dy / 2);
      await page.touchscreen.touchMove(start.x + dx, start.y + dy);
      await page.touchscreen.touchEnd();
      const end = await handle();
      assert.ok(Math.abs(end.x - start.x - dx) < 2 && Math.abs(end.y - start.y - dy) < 2,
        'The signature follows the finger in both directions');
      return end;
    };
    const resizeCorner = async (factor, mouse = false) => {
      const start = await handle();
      const knob = await page.$eval(cardSelector + ' .signature-resize', el => {
        const rect = el.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
      const x = knob.x + start.width * (factor - 1);
      const y = knob.y + start.height * (factor - 1);
      if (mouse) {
        await page.mouse.move(knob.x, knob.y);
        await page.mouse.down();
        await page.mouse.move(x, y, { steps: 4 });
        await page.mouse.up();
      } else {
        await page.touchscreen.touchStart(knob.x, knob.y);
        await page.touchscreen.touchMove(x, y);
        await page.touchscreen.touchEnd();
      }
      const end = await handle();
      for (const dim of ['width', 'height']) assert.ok(Math.abs(end[dim] - start[dim] * factor) < 2, dim + ' scales in proportion');
      assert.ok(Math.abs(end.x - end.width / 2 - (start.x - start.width / 2)) < 2, 'Corner resize keeps the left edge fixed');
      assert.ok(Math.abs(end.y - end.height / 2 - (start.y - start.height / 2)) < 2, 'Corner resize keeps the top edge fixed');
    };
    const pinch = async () => {
      const { x, y, width } = await handle();
      const client = await page.createCDPSession();
      const points = radius => [-1, 1].map((sign, id) => ({ id, x: Math.round(x) + sign * radius, y: Math.round(y) }));
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(40) });
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(20) });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await client.detach();
      const end = await handle();
      assert.ok(Math.abs(end.width * 2 - width) < 2, 'Pinching scales the selected signature');
      assert.ok(Math.abs(end.x - x) < 2 && Math.abs(end.y - y) < 2, 'Pinching in place keeps the center fixed');
    };
    await adjust();
    const initial = await handle();
    await page.tap('.signature-full .signature-handle');
    assert.deepEqual(await handle(), initial, 'Tapping the handle does not move the card');
    assert.match(await page.$eval('.signature-full .post-content', el => getComputedStyle(el).fontFamily), /Huiwen-mincho/);
    assert.equal(await page.$('.signature-slider, .signature-value'), null);
    assert.doesNotMatch(await page.$eval('.signature-adjust', el => el.textContent), /%/);
    await resizeCorner(0.65);
    await resizeCorner(1.3, true);
    await page.tap('.signature-full .signature-reset');
    await pinch();
    assert.ok(Math.abs((await handle()).width * 2 - initial.width) < 2);
    await page.tap('.signature-full .signature-toggle');
    await page.waitForSelector('.signature-full .signature-handle', { hidden: true });
    assert.equal((await cardSettings()).full.visible, false);
    await page.tap('.signature-full .signature-toggle');
    assert.equal((await cardSettings()).full.size, 50);
    await page.waitForSelector('.signature-full .signature-handle', { visible: true });
    const beforeTap = await handle();
    await page.tap('.signature-full .signature-plane');
    assert.deepEqual(await handle(), beforeTap, 'Tapping outside keeps the placement');
    await drag(-8, -6);
    await page.tap('.signature-full .signature-reset');
    assert.deepEqual((await cardSettings()).full, { size: 100, visible: true, position: null });
    await pinch();
    const full = await drag(-135, -36);
    cardSelector = '.signature-excerpt';
    assert.equal((await cardSettings()).excerpt.size, 100);
    await resizeCorner(0.23);
    assert.equal((await cardSettings()).excerpt.size, 25);
    await drag(-16, 0);
    assert.equal((await cardSettings()).excerpt.size, 25, 'The smallest signature can still be moved independently');
    await resizeCorner(2);
    await page.tap('.signature-excerpt .signature-reset');
    const excerpt = await drag(-185, -30);
    const layout = await cardSettings();
    assert.ok(layout.excerpt.position.bottom > 0 && layout.full.position.bottom > 0);
    assert.notDeepEqual(layout.excerpt.position, layout.full.position);
    cardSelector = '.signature-full';
    assert.deepEqual(await handle(), full);
    await page.tap('.signature-save');
    await route('pages-user/profile-edit/profile-edit');
    assert.deepEqual(await page.evaluate(() => window.savedProfile.signatureLayout), layout);
    assert.deepEqual(await page.evaluate(() => uni.getStorageSync('userInfo').signatureLayout), layout);
    await adjust();
    assert.deepEqual(await cardSettings(), layout, 'Reopening the settings restores both layouts');
    await page.tap('.signature-full .signature-reset');
    await page.evaluate(() => uni.navigateBack());
    await route('pages-user/profile-edit/profile-edit');
    assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify(getCurrentPages().at(-1).$vm.signatureLayout))), layout, 'Back discards unsaved changes');
    await page.evaluate(() => uni.navigateBack());
    await route('pages/index/index');
    await page.evaluate(() => uni.navigateTo({ url: '/pages-publish/add/add' }));
    await route('pages-publish/add/add');
    await page.waitForSelector('.floating-action-btn');
    await page.evaluate(() => {
      Object.assign(getCurrentPages().at(-1).$vm, {
        title: '晚风', content: '月光落在院子里\n雨打在窗前\n一盏灯，留住了傍晚\n\n树梢微微摇晃\n晚风捎来一封信',
        publishMode: 'poem', isOriginal: true, author: '林夕', highlightLines: ['月光落在院子里', '雨打在窗前']
      });
    });
    const checkPosition = async expected => {
      const actual = await handle();
      assert.ok(Math.abs(actual.relativeX - expected.relativeX) < 0.005, 'Horizontal placement matches settings');
      assert.ok(Math.abs(actual.bottom - expected.bottom) < 1, 'Bottom offset matches settings');
      assert.equal(actual.width, expected.width);
    };
    cardSelector = '.preview-poem';
    const preview = async () => {
      await page.evaluate(() => getCurrentPages().at(-1).$vm.goToPreview());
      await route('pages-publish/preview/preview');
      await page.waitForSelector('.preview-poem .signature-image-small img');
      assert.equal(await page.$('.signature-tools, .signature-edit, .signature-views, .preview-poem .can-drag'), null);
      assert.ok(await page.$eval('.preview-poem', el => el.getBoundingClientRect().top < 60), 'The removed toolbar leaves no gap');
      assert.doesNotMatch(await page.$eval('.preview-poem', el => el.textContent), /晚风捎来/);
      await checkPosition(excerpt);
      await page.tap('.preview-poem .post-content');
      await page.waitForSelector('.preview-poem .signature-image img');
      await checkPosition(full);
    };
    await preview();
    assert.equal(await page.evaluate(() => uni.getStorageSync('publish_working_draft_v1').signatureLayout ?? null), null);
    await page.evaluate(() => uni.navigateBack());
    await route('pages-publish/add/add');
    await preview();
    assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify(getCurrentPages().at(-1).$vm.previewPoemCard.signatureLayout))), layout);
    await page.tap('.bottom-buttons .button-item:last-child');
    await page.waitForFunction(() => !!window.published);
    assert.equal(await page.evaluate(() => window.published.signatureLayout ?? null), null, 'Publication does not freeze the profile settings');
    await route('pages/index/index');
    await page.evaluate(() => uni.switchTab({ url: '/pages/poem-square/poem-square' }));
    await route('pages/poem-square/poem-square');
    await page.waitForSelector('.poem-card .signature-image-small', { visible: true });
    assert.equal(await page.$('.poem-card .signature-resize'), null, 'Published signatures have no editing controls');
    cardSelector = '.poem-card';
    for (const expected of [excerpt, full]) {
      if (expected === full) {
        await page.tap('.poem-card .post-content');
        await page.waitForSelector('.poem-card .signature-image', { visible: true });
        await page.$eval('.poem-card', el => Promise.all(el.getAnimations().map(animation => animation.finished.then(() => true))));
      }
      await checkPosition(expected);
    }
    await page.$eval('.poem-card .post-content', el => { el.style.minHeight = '1500px'; });
    await checkPosition(full);
    await page.$eval('.poem-card .post-content', el => { el.style.minHeight = ''; });
    // 模拟同一页仍展示上一次读取的旧帖。作者再次保存时，已有卡片也应立即更新。
    const setLayout = layout => page.evaluate(async next => {
      const { setProfileSignatureLayout } = await import('/utils/signatureLayout.js');
      setProfileSignatureLayout('viewer', next);
      await getCurrentPages().at(-1).$vm.$nextTick();
    }, layout);
    await setLayout({ ...layout, full: { ...layout.full, position: { x: 1, bottom: 900 } } });
    const clamped = await page.$eval('.poem-card .signature-handle', el => {
      const plane = el.closest('.signature-plane').getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return Math.abs(plane.top - rect.top) < 1 && Math.abs(plane.right - rect.right) < 1;
    });
    assert.ok(clamped, 'An oversized bottom offset stops at the top edge on short cards');
    await setLayout(layout);
    await checkPosition(full);
    let original;
    let published;
    for (const postId of ['denied', 'allowed', 'hidden', 'allowed']) {
      await page.evaluate(id => new Promise((resolve, reject) => uni.navigateTo({
        url: `/pages/post-detail/post-detail?id=${id}`, success: resolve, fail: reject
      })), postId);
      await page.waitForFunction(id => getCurrentPages().at(-1)?.$vm?.post?._id === id, {}, postId);
      await page.tap('uni-page-body .share-icon-container');
      await page.waitForFunction(() => getCurrentPages().at(-1)?.$vm?.shareImageFilePath?.startsWith('data:image/jpeg'));
      const readExport = () => page.evaluate(async () => {
        const detail = getCurrentPages().at(-1).$vm;
        const saved = new Image();
        saved.src = detail.shareImageFilePath;
        await saved.decode();
        const canvas = document.createElement('canvas');
        canvas.width = saved.width;
        canvas.height = saved.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(saved, 0, 0);
        const rgba = ctx.getImageData(0, 0, saved.width, saved.height).data;
        let signaturePixels = 0;
        let left = saved.width, right = -1, top = saved.height, bottom = -1;
        for (let i = 0; i < rgba.length; i += 4) {
          if (rgba[i] > 170 && rgba[i + 1] < 60 && rgba[i + 2] > 95) {
            signaturePixels += 1;
            const x = (i / 4) % saved.width;
            const y = Math.floor(i / 4 / saved.width);
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        }
        window.lastExport = detail.shareImageFilePath;
        return { signaturePixels, width: saved.width, height: saved.height, sharedPreview: detail.shareImageUrl === detail.shareImageFilePath,
          signatureWidth: right - left + 1, signatureHeight: bottom - top + 1,
          centerX: (left + right + 1) / (2 * saved.width), centerY: (top + bottom + 1) / (2 * saved.height) };
      });
      const pixels = await readExport();
      assert.ok(pixels.sharedPreview, 'Preview and save must use the same generated image');
      assert.equal(await page.$('.signature-btn'), null, 'Signature placement belongs to the profile');
      if (postId === 'hidden') {
        assert.equal(pixels.signaturePixels, 0);
      } else if (postId === 'denied') {
        assert.ok(pixels.signaturePixels > 1000 && pixels.centerX > 0.7, 'Another poem uses the default layout');
        original = pixels;
      } else {
        assert.ok(pixels.signaturePixels > original.signaturePixels * 0.22 && pixels.signaturePixels < original.signaturePixels * 0.28);
        assert.equal(pixels.signatureWidth, original.signatureWidth / 2);
        assert.equal(pixels.signatureHeight, original.signatureHeight / 2);
        assert.ok(pixels.height < original.height);
        const { x, bottom } = layout.full.position;
        assert.ok(Math.abs(pixels.centerX - (x * 630 + 60) / 750) < 0.005);
        assert.ok(Math.abs((1 - pixels.centerY) * pixels.height * 750 / pixels.width - (bottom + 20)) < 1, JSON.stringify({ pixels, bottom }));
        if (published) assert.deepEqual(pixels, published, 'Reopening restores the same signature size and placement');
        published = pixels;
      }
      await page.evaluate(() => new Promise((resolve, reject) => uni.navigateBack({ success: resolve, fail: reject })));
    }
    assert.deepEqual(await page.evaluate(() => window.signatureCalls), ['denied']);
    for (const id of ['denied', 'allowed']) {
      assert.ok(requests.some(req => req.path === `/${id}.png` && req.origin === appUrl.origin), `${id} must try a browser CORS request`);
    }
    console.log('[test-share-card-signature-h5] PASS: profile save, resize, pinch, drag, bottom offsets, both cards, drafts, read-only preview, publication, JPEG, typeface, visibility, reset and CORS');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => imageServer.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
