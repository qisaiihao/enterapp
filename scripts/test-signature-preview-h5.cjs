const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');

(async () => {
    const browser = await puppeteer.launch({
        executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        headless: true
    });
    try {
        const page = await browser.newPage();
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        const appUrl = new URL(process.env.H5_URL || 'http://127.0.0.1:8081/');
        await page.setRequestInterception(true);
        page.on('request', request => {
            const url = new URL(request.url());
            return url.origin === appUrl.origin || ['data:', 'blob:'].includes(url.protocol) ? request.continue() : request.abort();
        });
        await page.goto(`${appUrl.href}#/pages/login/login`, { waitUntil: 'networkidle2' });
        await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm);
        await page.evaluate(async () => {
            (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
            await new Promise((resolve, reject) => uni.reLaunch({ url: '/pages/login/login', success: resolve, fail: reject }));
        });
        await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/login/login' && getCurrentPages().at(-1)?.$vm);
        await page.evaluate(async () => {
            const source = await (await fetch('/components/overlay/AppDialog.vue')).text();
            const { h, render, nextTick } = await import(source.match(/from "([^"\n]*vue\.runtime\.esm\.js[^"\n]*)"/)[1]);
            const overlay = await import(source.match(/from "([^"\n]*utils\/appOverlay\.js[^"\n]*)"/)[1]);
            const original = (await import('/pages-user/profile-edit/profile-edit.vue')).default;
            const review = window.__signaturePreviewReview = { moderationCalls: 0, remoteCalls: 0 };
            const component = { ...original, onLoad: undefined, onShow: undefined, onReady: undefined,
                methods: { ...original.methods,
                    async moderateProfileContent() { review.moderationCalls += 1; return { passed: false, message: 'fixture' }; },
                    async callCloudFunction() { review.remoteCalls += 1; throw new Error('unexpected remote request'); }
                }
            };
            document.querySelector('uni-app').style.display = 'none';
            const container = document.createElement('div');
            container.id = 'signature-preview-review';
            document.body.appendChild(container);
            const node = h(component);
            node.appContext = getCurrentPages().at(-1).$vm.$.appContext;
            render(node, container);
            review.instance = node.component.proxy;
            const canvas = document.createElement('canvas');
            canvas.width = 480;
            canvas.height = 160;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#f3efe5';
            ctx.fillRect(0, 0, 480, 160);
            ctx.strokeStyle = '#1b2941';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(50, 115);
            ctx.bezierCurveTo(240, 30, 100, 20, 145, 95);
            ctx.bezierCurveTo(165, 150, 230, 10, 245, 65);
            ctx.bezierCurveTo(290, 140, 370, 15, 420, 75);
            ctx.stroke();
            review.source = canvas.toDataURL('image/png');
            review.instance.signaturePreview = review.source;
            review.instance.signatureUrl = 'cloud://saved-fixture';
            review.instance.originalData.signatureUrl = 'cloud://saved-fixture';
            review.instance.nickName = 'fixture edited';
            review.open = async () => { await review.instance.processSignatureImage(review.source); await nextTick(); };
            review.back = () => overlay.appOverlayPageMixin.onBackPress({ from: 'backbutton' });
            review.setTheme = async mode => {
                uni.setStorageSync('poementerThemeMode', mode);
                uni.$emit('theme:changed', { mode });
                await nextTick();
            };
            await review.setTheme('light');
            await review.open();
        });
        const dialog = '#signature-preview-review .app-dialog';
        await page.waitForSelector(dialog);
        const initial = await page.evaluate(async () => {
            const review = window.__signaturePreviewReview, instance = review.instance;
            await instance.onSaveChanges();
            const panel = document.querySelector('#signature-preview-review .app-dialog');
            const rect = panel.getBoundingClientRect();
            return { count: panel.querySelectorAll('uni-image').length, text: panel.textContent,
                checker: getComputedStyle(panel.querySelector('.signature-confirm-result')).backgroundImage,
                inViewport: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
                unchanged: instance.signaturePreview === review.source && instance.signatureTempPath === null && instance.signatureUrl === 'cloud://saved-fixture',
                candidateChanged: instance.signatureCandidate.changed, moderationCalls: review.moderationCalls };
        });
        assert.equal(initial.count, 2);
        assert.match(initial.text, /原图/);
        assert.match(initial.text, /去白底效果/);
        assert.match(initial.text, /使用签名/);
        assert.notEqual(initial.checker, 'none');
        assert.equal(initial.inViewport, true);
        assert.equal(initial.unchanged, true);
        assert.equal(initial.candidateChanged, true);
        assert.equal(initial.moderationCalls, 0);
        const output = path.join(__dirname, '../unpackage/signature-preview-review');
        fs.mkdirSync(output, { recursive: true });
        await page.screenshot({ path: path.join(output, 'light.png') });
        await page.click(dialog + ' .app-dialog-button:first-child');
        await page.waitForFunction(() => window.__signaturePreviewReview.instance.signatureCandidate === null);
        assert.equal(await page.evaluate(() => window.__signaturePreviewReview.instance.signatureTempPath), null);

        await page.evaluate(async () => { await window.__signaturePreviewReview.setTheme('dark'); await window.__signaturePreviewReview.open(); });
        await page.waitForSelector('#signature-preview-review .app-dialog-mask.overlay-dark');
        await page.screenshot({ path: path.join(output, 'dark.png') });
        assert.equal(await page.evaluate(() => window.__signaturePreviewReview.back()), true);
        await page.waitForFunction(() => window.__signaturePreviewReview.instance.signatureCandidate === null);
        assert.equal(await page.evaluate(() => window.__signaturePreviewReview.instance.signatureTempPath), null);

        await page.evaluate(() => window.__signaturePreviewReview.open());
        await page.waitForSelector(dialog);
        await page.click(dialog + ' .app-dialog-button:last-child');
        await page.waitForFunction(() => window.__signaturePreviewReview.instance.signatureCandidate === null);
        assert.equal(await page.evaluate(() => {
            const { instance, source } = window.__signaturePreviewReview;
            return instance.signatureTempPath.startsWith('data:image/png') && instance.signatureTempPath !== source &&
                instance.signatureOriginalPath === source && instance.signatureUrl === '';
        }), true);
        await page.evaluate(async () => {
            const review = window.__signaturePreviewReview;
            review.accepted = review.instance.signatureTempPath;
            await review.instance.onToggleSignatureBg({ detail: { value: false } });
        });
        await page.waitForSelector(dialog);
        await page.click(dialog + ' .app-dialog-button:first-child');
        assert.equal(await page.evaluate(() => {
            const { instance, accepted } = window.__signaturePreviewReview;
            return instance.signatureTempPath === accepted && instance.autoRemoveSignatureBg === true;
        }), true);
        await page.evaluate(async () => {
            const review = window.__signaturePreviewReview;
            await review.open();
            review.instance.signatureCandidate.reason = 'failed';
        });
        assert.match(await page.$eval(dialog, el => el.textContent), /处理未成功/);
        await page.click(dialog + ' .app-dialog-button:first-child');

        await page.waitForSelector(dialog, { hidden: true });
        await page.setViewport({ width: 320, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        await page.evaluate(() => {
            const { instance, source } = window.__signaturePreviewReview;
            Object.assign(instance, {
                nickName: instance.originalData.nickName,
                signaturePreview: source,
                signatureUrl: instance.originalData.signatureUrl,
                signatureTempPath: null,
                signatureOriginalPath: ''
            });
        });
        const remove = '#signature-preview-review .signature-remove-btn';
        const save = '#signature-preview-review .enter-key-btn';
        await page.waitForSelector(remove, { visible: true });
        await page.$eval(remove, el => el.scrollIntoView({ block: 'center' }));
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const controls = await page.$eval('#signature-preview-review .signature-section', section => {
            const title = section.querySelector('.signature-title').getBoundingClientRect();
            const buttons = ['.signature-options', '.signature-upload-btn', '.signature-adjust-btn', '.signature-remove-btn']
                .map(selector => section.querySelector(selector));
            const rects = buttons.map(el => el.getBoundingClientRect());
            return {
                label: buttons[2].textContent.trim(),
                onNextLine: rects.every(rect => rect.top > title.bottom),
                inOneRow: rects.every(rect => rect.top < rects[0].bottom && rect.bottom > rects[0].top),
                fits: rects.every((rect, i) => rect.left >= (rects[i - 1]?.right || 0) && rect.right <= innerWidth &&
                    buttons[i].scrollWidth <= buttons[i].clientWidth + 1)
            };
        });
        assert.deepEqual(controls, { label: '签名调整', onNextLine: true, inOneRow: true, fits: true });
        const icon = '#signature-preview-review .signature-upload-btn';
        const area = '#signature-preview-review .signature-container';
        assert.equal(await page.$eval(icon, el => el.textContent.trim()), '', '上传按钮只显示图标');
        await page.waitForSelector(icon + ' .upload-icon', { visible: true });
        await page.screenshot({ path: path.join(output, 'controls-narrow.png') });
        assert.equal(await page.$eval(remove, el => el.textContent.trim()), '删除签名');
        assert.equal(await page.$eval(save, el => el.classList.contains('disabled')), true);
        await page.waitForSelector('uni-toast .uni-mask', { hidden: true });
        const chooseAndCancel = async selector => {
            const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), page.tap(selector)]);
            assert.equal(chooser.isMultiple(), false);
            await chooser.cancel();
        };
        await chooseAndCancel(icon);
        await chooseAndCancel(area + ' .signature-preview');
        assert.equal(await page.$eval(save, el => el.classList.contains('disabled')), true, '取消换图时保留已有签名');
        await page.click(remove);
        await page.waitForSelector(remove, { hidden: true });
        assert.equal(await page.$('#signature-preview-review .signature-preview'), null);
        assert.ok(await page.$eval(area, el => el.getBoundingClientRect().height > 80), '删除后仍能点击整块区域');
        await chooseAndCancel(area);
        assert.equal(await page.$eval(save, el => el.classList.contains('disabled')), false);
        assert.equal(await page.evaluate(() => window.__signaturePreviewReview.remoteCalls), 0);
        // 已确认但未保存的新图走真实路由，调整完成后只回填草稿，不能提前提交资料。
        await page.evaluate(async () => {
            document.querySelector('#signature-preview-review').remove();
            document.querySelector('uni-app').style.display = '';
            await window.__signaturePreviewReview.setTheme('light');
            const user = { _openid: 'signature-review', nickName: '测试用户', poemId: '12345' };
            (await import('/utils/auth.js')).default.getOpenId = async () => user._openid;
            (await import('/utils/app-state.js')).setUserSession(user, user._openid);
            uni.$ensureTcbAuthenticated = async () => {};
            const tcb = { __skipAuth: true, callFunction: async ({ name }) => {
                if (name === 'updateUserProfile') window.__signaturePreviewReview.remoteCalls++;
                return { result: { success: true, userInfo: user } };
            }};
            getCurrentPages().at(-1).$vm.$.appContext.config.globalProperties.$tcb = tcb;
            uni.$tcb = getApp().$tcb = tcb;
            uni.switchTab({ url: '/pages/index/index' });
        });
        await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/index/index');
        await page.evaluate(() => uni.navigateTo({ url: '/pages-user/profile-edit/profile-edit' }));
        await page.waitForFunction(() => getCurrentPages().at(-1)?.$vm?.originalData?.nickName === '测试用户');
        await page.evaluate(() => {
            const { source, accepted } = window.__signaturePreviewReview;
            const editor = getCurrentPages().at(-1).$vm;
            editor.nickName = '未提交的昵称';
            editor.signatureCandidate = { filePath: accepted, originalPath: source, removeBackground: true };
            editor.confirmSignaturePreview();
        });
        await page.waitForSelector('.signature-remove-btn', { visible: true });
        await page.$eval('.signature-adjust-btn', el => el.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: path.join(output, 'adjust-entry.png') });
        await page.tap('.signature-adjust-btn');
        await page.waitForSelector('.signature-full .signature-image', { visible: true });
        assert.equal(await page.$eval('.signature-save', el => el.textContent.trim()), '完成');
        await page.screenshot({ path: path.join(output, 'adjust-new.png') });
        await page.tap('.signature-excerpt .signature-toggle');
        await page.tap('.signature-save');
        await page.waitForFunction(() => getCurrentPages().at(-1).$vm?.pendingSignatureLayout);
        assert.equal(await page.evaluate(() => {
            const editor = getCurrentPages().at(-1).$vm;
            const { accepted, remoteCalls } = window.__signaturePreviewReview;
            return !editor.pendingSignatureLayout.excerpt.visible && editor.pendingSignatureLayout.full.visible &&
                editor.signatureTempPath === accepted && editor.nickName === '未提交的昵称' && !remoteCalls;
        }), true);
        console.log('[test-signature-preview-h5] PASS (processing, comparison, confirm/cancel/back, themes, icon, filled and empty upload areas, narrow controls, upload gate, clearing, pending adjustment)');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
