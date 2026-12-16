'use strict';
const puppeteer = require('puppeteer-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { sample } = require('./annual-sample.cjs');
const base = new URL(process.env.H5_URL || 'http://127.0.0.1:5174/');
const output = path.resolve(__dirname, '../unpackage/annual');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const route = '/pages-content/special-event/special-event?type=annual-report&year=2026';

async function run() {
    fs.mkdirSync(output, { recursive: true });
    const browser = await puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH ||
        'C:/Program Files/Google/Chrome/Application/chrome.exe' });
    const page = await browser.newPage();
    const errors = [];
    try {
        page.on('pageerror', err => { console.error(err.message); errors.push(err.message); });
        page.on('console', message => {
            if (/^(\[Vue warn\]|.*canvas.*(?:fail|error))/i.test(message.text())) console.log(message.text().slice(0, 230));
        });
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.setRequestInterception(true);
        page.on('request', request => {
            const url = new URL(request.url());
            if (url.origin === base.origin || ['data:', 'about:', 'blob:'].includes(url.protocol)) request.continue();
            else request.abort();
        });
        await page.evaluateOnNewDocument(report => {
            const user = { _openid: 'test-author', _id: 'account', nickName: '走河' };
            window.reportTest = { user, report, calls: [], bubbleCalls: [], ready: false,
                config: { enabled: true, target: 'weekly', text: '来看看本期周刊' } };
            window.__tcbAppInstance = {
                __skipAuth: true,
                database: () => ({ collection: () => ({ where: () => ({ get: async () => ({ data: [user] }) }) }) }),
                async callFunction({ name, data }) {
                    if (name === 'login') return { result: { openid: user._openid } };
                    if (name === 'checkAdmin') return { result: { success: true, openid: user._openid, isAdmin: true } };
                    if (name === 'squareBubbleConfig') {
                        reportTest.bubbleCalls.push(data);
                        if (data.action === 'save') {
                            reportTest.config = { enabled: data.enabled, target: data.target, text: data.text };
                        }
                        const config = { ...reportTest.config };
                        if (config.target === 'annual-report-2026') {
                            config.annualReportReady = reportTest.ready && data.annualReportYear === 2026;
                        }
                        return { result: { success: true, config } };
                    }
                    if (name === 'getPostList') {
                        const posts = data.skip ? [] : report.cards.slice(0, 4).map((card, i) => ({
                            _id: 'example-' + i, isPoem: true, isOriginal: true, author: user.nickName,
                            title: card.title, content: card.lines.join('\n'), imageUrls: [], tags: [], votes: 0
                        }));
                        return { result: { success: true, posts } };
                    }
                    if (name === 'getAnnualReport') {
                        reportTest.calls.push(data);
                        return { result: { success: true, data: JSON.stringify(reportTest.report), part: 0, parts: 1 } };
                    }
                    return { result: { success: true, userInfo: user, posts: [], notices: [], activities: [] } };
                }
            };
        }, sample());
        await page.goto(base.href + '#/pages/splash/splash', { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForFunction(() => typeof getCurrentPages === 'function' && getCurrentPages().at(-1)?.$vm?.showPrivacyConsent);
        await page.evaluate(async () => {
            (await import('/utils/privacyConsent.js')).acceptPrivacyConsent();
            const { setUserSession } = await import('/utils/app-state.js');
            uni.setStorageSync('userInfo', reportTest.user);
            uni.setStorageSync('userOpenId', reportTest.user._openid);
            setUserSession(reportTest.user);
            uni.switchTab({ url: '/pages/poem-square/poem-square' });
        });
        const shot = name => page.screenshot({ path: path.join(output, name + '.png') });
        const bubble = '.activity-entry-container .square-speech-bubble';
        await page.waitForSelector(bubble, { visible: true });
        await page.evaluate(() => uni.navigateTo({ url: '/pages-admin/square-bubble-management/square-bubble-management' }));
        await page.waitForSelector('.bubble-admin .target-picker', { visible: true });
        await page.evaluate(() => {
            const admin = getCurrentPages().at(-1).$vm;
            admin.form.target = admin.targets.find(t => t.label === '2026 年度报告').value;
        });
        await page.waitForSelector('.bubble-admin .suggestion');
        await sleep(400);
        await page.tap('.bubble-admin .suggestion');
        await page.waitForFunction(() => getCurrentPages().at(-1).$vm.form.text === '我们做了年度报告，来看看');
        await page.waitForFunction(() => document.querySelector('.bubble-admin .text-input input')?.value === '我们做了年度报告，来看看',
            { timeout: 4000 });
        assert.equal(await page.evaluate(() => getCurrentPages().at(-2).$vm.squareBubble.target), 'weekly',
            '编辑预览不改变原创页正在使用的配置');
        await shot('annual-entry-admin');
        await page.tap('.bubble-admin .save-button');
        await page.waitForFunction(() => reportTest.config.target === 'annual-report-2026' && !getCurrentPages().at(-1).$vm.saving);
        await page.evaluate(() => uni.navigateBack());
        await page.waitForFunction(() => getCurrentPages().at(-1)?.$vm?.squareBubble?.annualReportReady === false);
        assert.equal(await page.$(bubble), null, '报告正在生成时隐藏气泡');
        await page.evaluate(async () => {
            reportTest.ready = true;
            (await import('/cache/core/manager.js')).default.namespace('square:bubble').delete('config');
            await getCurrentPages().at(-1).$vm.loadSquareBubble();
        });
        await page.waitForSelector(bubble, { visible: true });
        const configCalls = await page.evaluate(() => reportTest.bubbleCalls.map(call => call.action));
        assert.deepEqual(configCalls, ['get', 'save', 'get']);
        await sleep(2100);
        assert.equal(await page.evaluate(() => reportTest.calls.length), 0, '入口不预取私人报告');
        await shot('annual-entry');
        await page.tap(bubble);
        await page.waitForSelector('.cover.active');
        assert.equal(await page.evaluate(() => location.hash), '#' + route);
        await page.waitForFunction(() => document.querySelector('.begin')?.innerText.includes('轻触开启'), { timeout: 22000 });
        const screen = async (step, name, delay = 1260) => {
            await page.waitForFunction(n => getCurrentPages().at(-1).$vm.step === n, { timeout: 3600 }, step);
            await sleep(delay);
            await shot(name);
            console.log(name, await page.$eval('.leaf.active', el => el.innerText.slice(0, 36)));
        };
        await screen(0, '01');
        await page.touchscreen.tap(197, 481);
        await screen(1, '02', 1920);
        await page.touchscreen.tap(180, 420);
        await screen(2, '03');
        for (const selector of ['.event-page', '.works .title', '.samples .poem-name', '.close']) {
            assert.equal(await page.$eval(selector, el => getComputedStyle(el).webkitTapHighlightColor), 'rgba(0, 0, 0, 0)');
        }
        for (const [year, month] of [['.branch .month', '.samples .label'], ['.piece .day', '.book .date'], ['.piece .title', '.book .poem-name']]) {
            const typography = el => {
                const { fontFamily, fontWeight, color } = getComputedStyle(el);
                return { fontFamily, fontWeight, color };
            };
            const style = await page.$eval(year, typography);
            assert.match(style.fontFamily, /system-ui/);
            assert.deepEqual(await page.$eval(month, typography), style);
        }
        await page.touchscreen.tap(365, 620);
        await screen(3, '04');
        await page.tap('.colored .tile');
        await page.waitForSelector('.paper');
        await sleep(420);
        await shot('open');
        await page.tap('.paper');
        await page.waitForSelector('.paper', { hidden: true });
        await page.touchscreen.tap(354, 630);
        await screen(4, '05');
        await page.touchscreen.tap(171, 361);
        await screen(5, '06', 1950);
        await page.touchscreen.tap(171, 361);
        await screen(6, '07');
        const poster = await page.$eval('.print img', el => el.src);
        assert.ok(poster.startsWith('data:image/png'));
        fs.writeFileSync(path.join(output, 'poster.png'), Buffer.from(poster.split(',')[1], 'base64'));
        await page.tap('.actions .action:last-child');
        await screen(0, 'again');
        assert.equal(await page.evaluate(() => reportTest.calls.length), 1);
        const loadAs = async (size, count) => {
            await page.setViewport({ ...size, isMobile: true, hasTouch: true });
            await page.evaluate(async report => {
                const { setUserSession } = await import('/utils/app-state.js');
                const owner = { _id: 'account' + report.total, _openid: 'author' + report.total };
                reportTest.report = report;
                setUserSession(owner);
                const page = getCurrentPages().at(-1).$vm;
                page.resize();
                page.$refs.story.checkOwner();
            }, sample(count));
            await page.waitForFunction(n => getCurrentPages().at(-1).$vm.$refs.story.report?.total === n &&
                !!getCurrentPages().at(-1).$vm.$refs.story.poster, {}, count);
            await sleep(500);
        };
        await loadAs({ width: 320, height: 568 }, 1);
        await page.touchscreen.tap(135, 250);
        await screen(1, 'small-hello', 1800);
        await page.touchscreen.tap(135, 250);
        await screen(2, 'small-timeline');
        await page.touchscreen.tap(285, 280);
        await screen(3, 'small-grid');
        await page.touchscreen.tap(305, 280);
        await screen(4, 'small-calendar');
        await page.keyboard.press('ArrowLeft');
        await screen(3, 'back');
        await loadAs({ width: 375, height: 667 }, 0);
        await page.touchscreen.tap(135, 200);
        await screen(1, 'no-poems', 1700);
        await page.touchscreen.tap(280, 320);
        await screen(6, 'greeting');
        await loadAs({ width: 430, height: 932 }, 181);
        await page.touchscreen.tap(190, 350);
        await sleep(530);
        await page.touchscreen.tap(190, 350);
        await sleep(530);
        await page.touchscreen.tap(399, 482);
        await screen(3, 'large-grid');
        assert.equal((await page.$$('.colored .tile')).length, 181);
        assert.equal(await page.evaluate(() => reportTest.calls.length), 4);
        await page.tap('.event-page .close');
        await page.waitForFunction(() => getCurrentPages().at(-1)?.route === 'pages/poem-square/poem-square');
        await page.waitForSelector(bubble, { visible: true });
        await sleep(450);
        await page.tap(bubble);
        await page.waitForFunction(() => getCurrentPages().at(-1)?.$vm?.$refs.story?.report?.total === 181);
        assert.equal(await page.evaluate(() => reportTest.calls.length), 5, '返回原创页后可再次看当前账号的报告');
        assert.equal(await page.evaluate(() => reportTest.bubbleCalls.length), configCalls.length, '重复进入复用气泡配置');
        assert.deepEqual(errors, []);
    } catch (e) {
        console.error(page.url(), await page.evaluate(() => document.body.innerText.slice(-180)));
        await page.screenshot({ path: path.join(output, 'error.png') });
        throw e;
    } finally {
        await browser.close();
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
