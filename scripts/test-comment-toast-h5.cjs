// 启动本地 dev:h5 后运行。只放行本地资源，手动控制评论请求的完成时间。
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
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      if (['about:', 'data:', 'blob:'].includes(url.protocol) ||
          (url.origin === base.origin && ['GET', 'HEAD'].includes(req.method()))) req.continue();
      else req.abort();
    });
    await page.goto(new URL('#/pages/login/login', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
    await page.evaluate(async () => {
      // 隔离启动登录，避免断网测试触发独立的登录失败提示。
      getApp().loginAndCheckUser = () => getApp().finishLoginProcess();
      (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
      await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
    });
    await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && getCurrentPages().at(-1)?.$vm);
    const waitForTitle = title => page.waitForFunction(value =>
      document.querySelector('.app-toast__title')?.textContent === value, {}, title);
    await page.evaluate(() => {
      window.toastTest = { calls: [], pending: [], native: [] };
      // 公共适配器现在使用同名入口，监控底层接口，避免覆盖待测实现。
      for (const method of ['showToast', 'showLoading', 'hideToast', 'hideLoading']) {
        uni.addInterceptor(method, {
          invoke(options) { toastTest.native.push({ method, title: options?.title }); }
        });
      }
      return getCurrentPages().at(-1).$vm.sendLoginSmsCode();
    });
    await waitForTitle('请输入正确的手机号');
    assert.equal(await page.$('.app-toast__icon'), null);
    assert.equal(await page.$eval('.app-toast', el => getComputedStyle(el).pointerEvents), 'none');
    await page.evaluate(() => uni.showLoading({ title: '上传中...', mask: true }));
    await waitForTitle('上传中');
    assert.equal(await page.$eval('.app-toast', el => getComputedStyle(el).pointerEvents), 'auto');
    assert.equal(await page.$$eval('.app-toast', els => els.length), 1);
    await page.waitForFunction(() => document.querySelector('.app-toast__orbit img')?.naturalWidth > 0);
    const sample = () => page.evaluate(() => ['.app-toast__seed', '.app-toast__orbit'].map(
      selector => getComputedStyle(document.querySelector(selector)).transform));
    const start = await sample();
    await page.waitForFunction(previous =>
      getComputedStyle(document.querySelector('.app-toast__orbit')).transform !== previous, {}, start[1]);
    assert.equal((await sample())[0], start[0], '种子应保持静止');
    await page.evaluate(() => {
      uni.showToast({ title: '保存成功' });
      uni.hideLoading();
    });
    await waitForTitle('保存成功');
    await page.waitForSelector('.app-toast__stroke');
    assert.equal(await page.$('.app-toast__orbit'), null);
    // 通用加载动画与旧计时器隔离仍需验证，评论操作不再依赖全屏遮罩。
    await page.evaluate(() => uni.showLoading({ title: '同步中', mask: true }));
    await waitForTitle('同步中');
    await new Promise(resolve => setTimeout(resolve, 1750));
    assert.equal(await page.$eval('.app-toast__title', el => el.textContent), '同步中');
    await page.evaluate(() => uni.showToast({ title: '同步成功' }));
    await waitForTitle('同步成功');
    await page.waitForFunction(() => document.querySelector('.app-toast__ink img')?.naturalWidth > 0);
    await page.waitForSelector('.app-toast', { hidden: true });
    await page.evaluate(() => uni.showLoading({ title: '加载中', mask: true }));
    await page.evaluate(async () => {
      (await import('/utils/app-state.js')).setUserSession({ _openid: 'reader', nickName: '读者' }, 'reader');
      uni.$ensureTcbAuthenticated = async () => {};
      const post = { _id: 'toast', _openid: 'author', authorName: '诗人', content: '春风吹过山野', commentCount: 1, createTime: Date.now() };
      const longPost = { ...post, _id: 'long', content: '春风吹过山野\n'.repeat(100) };
      const comment = { _id: 'mine', authorName: '读者', _openid: 'reader', content: '一粒种子', canDelete: true, createTime: Date.now() };
      const state = window.toastTest;
      uni.chooseImage = options => options.success({ tempFilePaths: ['/static/images/seed.png'] });
      const tcb = { __skipAuth: true, async callFunction({ name, data }) {
        if (name === 'getPostDetail') return { result: { success: true, post: data.postId === 'long' ? longPost : post } };
        if (name === 'getComments') return { result: { success: true, comments: [comment], commentCount: 1 } };
        if (name === 'addComment' || name === 'deleteComment') {
          state.calls.push({ name, data });
          return new Promise(resolve => { state.pending.push(result => resolve({ result })); });
        }
        return { result: { success: true } };
      } };
      // 控制首次图片上传，重试时允许复用已上传的文件。
      tcb.uploadFile = async () => {
        if (!state.finishUpload) await new Promise(resolve => { state.finishUpload = resolve; });
        return { fileID: 'cloud://test/comment.png' };
      };
      getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
      uni.$tcb = getApp().$tcb = tcb;
      uni.navigateTo({ url: '/pages/post-detail/post-detail?id=toast' });
    });
    await page.waitForSelector('.comment-item .delete-btn', { visible: true });
    await page.waitForSelector('.app-toast', { hidden: true });
    const openEditor = async (content, target = '.bottom-action-bar .comment-input') => {
      await page.waitForFunction(() => {
        const bar = document.querySelector('.bottom-action-bar');
        return bar && !bar.getAnimations().length && bar.getBoundingClientRect().bottom <= innerHeight + 1;
      });
      await page.tap(target);
      await page.waitForSelector('.expanded-textarea textarea');
      await page.focus('.expanded-textarea textarea');
      // 一次提交整段中文，避免逐字输入时与移动端软键盘聚焦动画争抢焦点。
      await page.keyboard.sendCharacter(content);
      assert.equal(await page.$eval('.expanded-textarea textarea', el => el.value), content);
      await page.waitForSelector('.submit-button:not(.disabled)');
    };
    const waitForCall = async (index, name, postId = 'toast') => {
      await page.waitForFunction(i => toastTest.calls.length > i, {}, index);
      const call = await page.evaluate(i => toastTest.calls[i], index);
      assert.equal(call.name, name);
      assert.equal(call.data.postId, postId);
      assert.equal(await page.$('.app-toast--masked, .app-toast__orbit, .expanded-textarea'), null);
      return call.data;
    };
    const finish = (index, result) => page.evaluate(async (i, value) => {
      toastTest.pending[i](value);
      await new Promise(requestAnimationFrame);
    }, index, result);
    const publish = (index, id, data) => finish(index, {
      success: true,
      commentId: id,
      comment: { ...data, _id: id, _openid: 'reader', authorName: '云端读者', canDelete: true, createTime: Date.now() }
    });
    const checkRows = async (texts, count = texts.length) => {
      assert.deepEqual(await page.$$eval('.comment-content', rows => rows.map(row => row.textContent.trim())), texts);
      assert.equal(await page.$eval('.comment-section .section-title', el => el.textContent.trim()), '共 ' + count + ' 条评论');
    };
    const confirmDelete = async (index, selector = '.comment-item .delete-btn') => {
      await page.tap(selector);
      await page.waitForSelector('.app-dialog-button--confirm', { visible: true });
      await page.tap('.app-dialog-button--confirm');
      return waitForCall(index, 'deleteComment');
    };

    // 请求挂起时已收起输入框并显示本地行。模拟重复提交事件，不能多发一次。
    await openEditor('新评论');
    await page.tap('.submit-button');
    await page.evaluate(() => { getCurrentPages().at(-1).$vm.onSubmitComment(); });
    const first = await waitForCall(0, 'addComment');
    assert.equal(first.content, '新评论');
    await checkRows(['一粒种子', '新评论']);
    assert.equal(await page.$eval('.comment-item:last-child .comment-time', el => el.textContent.trim()), '发送中');
    assert.equal(await page.$('.comment-item:last-child .comment-actions'), null);
    assert.equal(await page.$('.app-toast'), null);

    // 发送未完成就删除原有评论。先让发送成功，再让删除失败，回滚只能恢复原行。
    assert.equal((await confirmDelete(1)).commentId, 'mine');
    await checkRows(['新评论']);
    assert.equal(await page.$('.app-toast'), null);
    await publish(0, 'added', first);
    await checkRows(['新评论']);
    assert.equal(await page.$eval('.comment-author', el => el.textContent.trim()), '云端读者');
    assert.ok(await page.$('.comment-actions .delete-btn'));
    assert.equal(await page.$('.app-toast'), null);
    await finish(1, { success: false });
    await waitForTitle('删除失败');
    await checkRows(['一粒种子', '新评论']);
    assert.equal((await confirmDelete(2)).commentId, 'mine');
    await checkRows(['新评论']);
    await finish(2, { success: true, deletedCount: 1 });
    await checkRows(['新评论']);
    await page.waitForSelector('.app-toast', { hidden: true });

    // 回复成功后，删除只操作二级行，使用服务端返回的 ID。
    await openEditor('回复正文', '.comment-content');
    await page.tap('.submit-button');
    const reply = await waitForCall(3, 'addComment');
    assert.equal(reply.parentId, 'added');
    assert.equal(reply.replyToAuthorName, '云端读者');
    await checkRows(['新评论'], 2);
    assert.equal(await page.$eval('.reply-time', el => el.textContent.trim()), '发送中');
    await publish(3, 'answer', reply);
    assert.equal(await page.$$eval('.reply-content', rows => rows.length), 1);
    assert.match(await page.$eval('.reply-content', el => el.textContent), /回复正文/);
    const deletion = await confirmDelete(4, '.reply-item .delete-btn');
    assert.equal(deletion.commentId, 'answer');
    assert.equal(deletion.parentId, 'added');
    assert.equal(await page.$('.reply-item'), null);
    await checkRows(['新评论']);
    await finish(4, { success: true, deletedCount: 1 });
    assert.equal(await page.$('.app-toast'), null);

    await page.evaluate(async () => (await import('/utils/theme.js')).setThemeMode('dark'));
    await page.evaluate(() => uni.showLoading({ title: '同步中', mask: true }));
    await page.waitForSelector('.app-toast--dark .app-toast__orbit');
    await page.evaluate(() => uni.hideLoading());

    // 图片上传前本地预览已显示。普通失败恢复图文，重试进入审核后撤回临时行和计数。
    await openEditor('重试正文');
    await page.tap('.expanded-actions .action-icon');
    await page.waitForSelector('.selected-image-thumb');
    await page.tap('.submit-button');
    await page.waitForFunction(() => !!toastTest.finishUpload);
    assert.equal(await page.evaluate(() => toastTest.calls.length), 5);
    assert.equal(await page.$('.expanded-textarea, .app-toast'), null);
    assert.match(await page.$eval('.comment-image img', el => el.src), /\/static\/images\/seed\.png/);
    await checkRows(['新评论', '重试正文']);
    await page.evaluate(() => toastTest.finishUpload());
    const photoDraft = await waitForCall(5, 'addComment');
    assert.ok(photoDraft.requestId);
    assert.deepEqual(photoDraft.imageUrls, ['cloud://test/comment.png']);
    await finish(5, { success: false });
    await waitForTitle('评论失败');
    await checkRows(['新评论']);
    assert.equal(await page.$eval('.expanded-textarea textarea', el => el.value), '重试正文');
    assert.match(await page.$eval('.selected-image-thumb img', el => el.src), /\/static\/images\/seed\.png/);
    await page.waitForSelector('.app-toast', { hidden: true });
    await page.tap('.submit-button');
    const retry = await waitForCall(6, 'addComment');
    assert.equal(retry.requestId, photoDraft.requestId);
    assert.equal(retry.retry, true);
    assert.equal(retry.content, '重试正文');
    assert.deepEqual(retry.imageUrls, ['cloud://test/comment.png']);
    await checkRows(['新评论', '重试正文']);
    await finish(6, { success: false, reviewQueued: true });
    await page.waitForSelector('.app-dialog-title');
    assert.equal(await page.$eval('.app-dialog-title', el => el.textContent), '已提交审核');
    assert.equal(await page.$('.app-toast, .failed-comment, .expanded-textarea'), null);
    await checkRows(['新评论']);
    await page.tap('.app-dialog-button--confirm');
    await page.waitForSelector('.app-dialog-title', { hidden: true });

    // 旧请求失败时保留新草稿，独立入口可以重试旧评论。
    await openEditor('先发');
    await page.tap('.submit-button');
    await waitForCall(7, 'addComment');
    await openEditor('后写');
    await finish(7, { success: false });
    await page.waitForSelector('.failed-comment');
    assert.equal(await page.$eval('.expanded-textarea textarea', el => el.value), '后写');
    await checkRows(['新评论']);
    await page.tap('.submit-button');
    const later = await waitForCall(8, 'addComment');
    assert.equal(later.content, '后写');
    await publish(8, 'later', later);
    await page.tap('.failed-comment-retry');
    const retried = await waitForCall(9, 'addComment');
    assert.equal(retried.content, '先发');
    await publish(9, 'retried', retried);
    await checkRows(['新评论', '后写', '先发']);
    assert.equal(await page.$('.failed-comment'), null);

    // 长帖从顶部直接发评论，服务器尚未响应时新行就应出现在底栏上方。
    await page.evaluate(() => uni.redirectTo({ url: '/pages/post-detail/post-detail?id=long' }));
    await page.waitForFunction(() => window.scrollY === 0 &&
      document.querySelector('.comment-list')?.getBoundingClientRect().top > innerHeight * 2);
    await openEditor('长帖新评论');
    await page.tap('.submit-button');
    const last = await waitForCall(10, 'addComment', 'long');
    await checkRows(['一粒种子', '长帖新评论']);
    await page.waitForFunction(() => {
      const row = document.querySelector('.comment-item:last-child');
      const bar = document.querySelector('.bottom-action-bar');
      const rect = row?.querySelector('.comment-content')?.getBoundingClientRect();
      return rect && bar && row.querySelector('.comment-time')?.textContent.trim() === '发送中' &&
        rect.height > 0 && rect.top >= 0 && rect.bottom <= Math.min(innerHeight, bar.getBoundingClientRect().top);
    }, { timeout: 3000 });
    await publish(10, 'last', last);
    await checkRows(['一粒种子', '长帖新评论']);
    assert.equal(await page.evaluate(() => toastTest.calls.length), 11);
    assert.deepEqual(await page.evaluate(() => toastTest.native), []);
    assert.deepEqual(errors, []);
    console.log('PASS 登录提示、跨页清理、加载动画、定时关闭、暗色、评论及回复即时增删、并发回滚、连点保护、草稿重试、审核与长帖定位');
  } catch (error) {
    console.error(errors, await page.evaluate(() => ({
      text: document.body.innerText.slice(-200), calls: window.toastTest?.calls, native: window.toastTest?.native
    })));
    throw error;
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
