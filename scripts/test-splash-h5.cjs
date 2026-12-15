// 本地 H5 集成验证：真实页面/路由/渲染，内存云接口夹具；不访问现网业务数据。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const output = path.join(__dirname, '../unpackage/splash-reading-startup');
  fs.mkdirSync(output, { recursive: true });
  const results = [];
  try {
    for (const { delay, readingDelay = delay, manual = false } of [
      { delay: 0 }, { delay: 0, readingDelay: 15000 }, { delay: 3000 }, { delay: 15000 }, { delay: 15000, manual: true }
    ]) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await page.setRequestInterception(true);
      page.on('request', request => {
        if (/^https?:/.test(request.url()) && !request.url().startsWith(process.env.H5_URL || 'http://127.0.0.1:8081/')) request.abort();
        else request.continue();
      });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.evaluateOnNewDocument((delayMs, readingDelayMs) => {
        window.__startupLists = [];
        window.__startupStarted = 0;
        window.__startupButtonSeen = false;
        window.__startupTypingDone = null;
        // 10ms 轮询看不到已被替换的短暂骨架，路由创建前就监听节点插入并检查绘制前的状态。
        const skeletonSelector = '.skeleton-container, .skeleton, .skeleton-wrapper, .skeleton-poem-card';
        const original = window.__originalRender = {
          insertedSkeleton: false, firstFrame: null, frames: 0, placeholderFrames: 0
        };
        const observer = new MutationObserver(records => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.matches(skeletonSelector) || node.querySelector(skeletonSelector)) {
                original.insertedSkeleton = true;
              }
            }
          }
        });
        observer.observe(document, { childList: true, subtree: true });
        function watchFrame() {
          const square = document.querySelector('.poem-square');
          if (square) {
            const cards = square.querySelectorAll('.poem-card');
            const placeholder = !!square.querySelector(skeletonSelector + ', .empty-state');
            if (!original.firstFrame) {
              original.firstFrame = { cards: cards.length, text: cards[0]?.textContent.includes('首屏诗歌 1') || false };
            }
            original.frames++;
            if (placeholder) original.placeholderFrames++;
          }
          if (original.frames < 30) requestAnimationFrame(watchFrame);
          else observer.disconnect();
        }
        requestAnimationFrame(watchFrame);
        const originalInfo = console.info;
        console.info = (...args) => {
          if (args[0] === '[splash] leaving') window.__startupLeaving = args[1];
          originalInfo(...args);
        };
        const userInfo = { _openid: 'startup-fixture', nickName: '启动测试', avatarUrl: '/static/images/avatar.png' };
        window.__tcbAppInstance = {
          __skipAuth: true,
          database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [userInfo] }) }) }) }),
          async callFunction({ name, data = {} }) {
            if (name === 'login') return { result: { openid: userInfo._openid } };
            if (name === 'getPostList') {
              window.__startupLists.push(data.isOriginal);
              await new Promise(resolve => setTimeout(resolve, data.isOriginal === false ? readingDelayMs : delayMs));
              return { result: { success: true, posts: Array.from({ length: 10 }, (_, i) => ({
                _id: `fixture-${data.isOriginal}-${i}`, _openid: userInfo._openid, authorName: '启动测试',
                content: `首屏诗歌 ${i + 1}\n页面进入时已经准备好`, highlightLines: [`首屏诗歌 ${i + 1}`],
                authorSignature: '', backgroundColor: '#e5ebe7', textColor: '#222', votes: 0, isVoted: false,
                isPoem: true, isOriginal: data.isOriginal, createTime: new Date().toISOString()
              })) } };
            }
            return { result: { success: true, userInfo, config: { enabled: false, text: '', target: 'weekly' },
              activities: [], posts: [], unreadCount: 0, count: 0, isAdmin: false } };
          },
          async getTempFileURL() { return { fileList: [] }; }
        };
        const monitor = setInterval(() => {
          if (!window.__startupStarted && document.querySelector('.typing-phase-container')) {
            // 打字从 onLoad 开始，用同一时刻计时，避免首个 DOM 出现之前的耗时被扣除。
            const startedAt = getCurrentPages().at(-1)?.$vm?._startupStartedAt;
            if (startedAt) window.__startupStarted = performance.now() - (Date.now() - startedAt);
          }
          if (document.querySelector('.enter-key-container')) window.__startupButtonSeen = true;
          if (document.querySelector('.typewriter-effect')?.textContent.trim() === 'poementer' && window.__startupTypingDone === null) {
            window.__startupTypingDone = Math.round(performance.now() - window.__startupStarted);
          }
          const square = document.querySelector('.poem-square');
          if (!square || window.__startupFirstSquare) return;
          window.__startupFirstSquare = {
            elapsedMs: Math.round(performance.now() - window.__startupStarted),
            cards: square.querySelectorAll('.poem-card').length,
            skeleton: !!square.querySelector(skeletonSelector)
          };
          clearInterval(monitor);
        }, 10);
      }, delay, readingDelay);
      await page.goto((process.env.H5_URL || 'http://127.0.0.1:8081/') + '#/pages/splash/splash', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
      assert.deepEqual(await page.evaluate(() => window.__startupLists), []);
      await page.evaluate(() => getCurrentPages().at(-1).$vm.handlePrivacyConsentAgree());
      if (manual) {
        await page.waitForSelector('.enter-key-container', { visible: true, timeout: 10000 });
        // 按钮有滑入动画；等到实际可点击后走真实触屏事件。
        await page.waitForFunction(() => {
          const rect = document.querySelector('.enter-key-container')?.getBoundingClientRect();
          return rect && rect.bottom <= innerHeight;
        });
        await page.tap('.enter-key-container');
      }
      await page.waitForFunction(() => window.__startupFirstSquare, { timeout: 25000 });
      const result = await page.evaluate(() => ({
        firstSquare: window.__startupFirstSquare, leaving: window.__startupLeaving,
        buttonSeen: window.__startupButtonSeen, typingDoneMs: window.__startupTypingDone,
        listCalls: window.__startupLists.length,
        originalCalls: window.__startupLists.filter(original => original === true).length,
        readingCalls: window.__startupLists.filter(original => original === false).length,
        loading: getCurrentPages().at(-1).$vm.isLoading
      }));
      await page.waitForFunction(() => window.__originalRender.frames >= 30);
      result.render = await page.evaluate(() => window.__originalRender);
      console.log({ delay, readingDelay, manual, ...result });
      assert.equal(errors.length, 0, errors.join('\n'));
      assert.ok(result.typingDoneMs >= 1350 && result.typingDoneMs <= 2000, '打字完整播放约 1.5 秒');
      assert.equal(result.buttonSeen, delay !== 0, '快速加载无按钮，慢速加载显示按钮');
      if (manual) {
        assert.equal(result.leaving.reason, 'manual');
        assert.ok(result.leaving.elapsedMs < 3500, '按钮可在网络未完成时跳过');
      } else if (delay === 15000) {
        assert.equal(result.leaving.reason, 'timeout', '预加载失败也等待 6 秒截止');
        assert.ok(result.leaving.elapsedMs >= 5800);
      }
      assert.equal(result.readingCalls, 1, '开屏只请求一次读诗首批');
      assert.equal(result.originalCalls, delay >= 5000 && !manual ? 2 : 1, '仅原创超时且进入页面后重试一次');
      assert.equal(result.listCalls, result.originalCalls + result.readingCalls, '没有额外的列表请求');
      if (delay < 5000) {
        assert.deepEqual(result.render.firstFrame, { cards: 10, text: true }, '原创第一帧已有 10 张诗卡及正文');
        assert.equal(result.render.insertedSkeleton, false, '数据已就绪时不能短暂插入骨架');
        assert.equal(result.render.placeholderFrames, 0, '原创最初 30 帧没有骨架或空态');
        assert.equal(result.firstSquare.cards, 10, '进入广场首次 DOM 检查已有内容');
        assert.equal(result.firstSquare.skeleton, false);
        assert.equal(result.loading, false);
        if (readingDelay !== delay) assert.ok(result.leaving.elapsedMs <= 2000, '单独延迟读诗不能延长开屏');
      } else {
        assert.equal(result.render.insertedSkeleton, true, '无缓存且数据未就绪时能捕获加载骨架');
        assert.ok(result.render.placeholderFrames > 0, '手动跳过或超时后有可见的加载反馈');
      }
      assert.ok(result.leaving.elapsedMs <= 6300, '开屏时限不受网络影响');
      const suffix = manual ? '-manual' : (readingDelay !== delay ? '-reading-slow' : '');
      await page.screenshot({ path: path.join(output, `first-screen-${delay}${suffix}.png`) });
      results.push({ cloudDelayMs: delay, readingDelayMs: readingDelay, manual, ...result });
      await context.close();
    }
    fs.writeFileSync(path.join(output, 'h5-results.json'), JSON.stringify(results, null, 2) + '\n');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
