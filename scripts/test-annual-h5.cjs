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
            if (message.text().includes('Unhandled error during execution of render function')) errors.push(message.text());
            if (/^(\[Vue warn\]|.*canvas.*(?:fail|error))/i.test(message.text())) console.log(message.text().slice(0, 230));
        });
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.setRequestInterception(true);
        page.on('request', request => {
            const url = new URL(request.url());
            if (url.origin === base.origin || ['data:', 'about:', 'blob:'].includes(url.protocol)) request.continue();
            else request.abort();
        });
        const demo = sample();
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
        }, demo);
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
        await page.tap('.activity-entry-icon');
        await sleep(400);
        assert.equal(await page.evaluate(() => getCurrentPages().at(-1).route), 'pages/poem-square/poem-square');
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
        await screen(1, '02', 2730);
        const timing = await page.$eval('.hello .t6', el => {
            const css = getComputedStyle(el);
            return parseFloat(css.animationDelay) + parseFloat(css.animationDuration);
        });
        assert.ok(timing >= 2.4 && timing < 3);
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
        const signedCards = await page.$$eval('.colored .tile .sign.name', nodes => nodes.map(n => n.textContent));
        assert.equal(signedCards.length, demo.total);
        assert.ok(signedCards.every(name => name === demo.nickname), '没有手写签名时整面诗墙显示昵称');
        await page.tap('.colored .tile');
        await page.waitForSelector('.paper');
        await sleep(420);
        await shot('open');
        await page.tap('.paper');
        await page.waitForSelector('.paper', { hidden: true });
        await page.touchscreen.tap(354, 630);
        await screen(4, '05', 1550);
        const month = demo.cards.filter(card => Number(card.date.slice(5, 7)) === demo.month);
        assert.equal(month.length, demo.peak);
        assert.deepEqual(await page.$$eval('.pairs .poem-name', els => els.map(el => el.textContent)),
            month.map(card => card.title));
        const list = await page.$eval('.pairs', el => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return { x: x + width / 2, top: y, bottom: y + height };
        });
        for (let swipe = 0; swipe < 4; swipe++) {
            await page.touchscreen.touchStart(list.x, list.bottom - 25);
            for (let y = list.bottom - 55; y > list.top + 20; y -= 30) await page.touchscreen.touchMove(list.x, y);
            await page.touchscreen.touchEnd();
            await sleep(400);
            if (await page.$eval('.pair:last-child', el => el.getBoundingClientRect().bottom) <= list.bottom + 1) break;
        }
        assert.ok(await page.$eval('.pairs .pair', el => el.getBoundingClientRect().top) < list.top - 30);
        await page.waitForFunction(bottom => document.querySelector('.pair:last-child').getBoundingClientRect().bottom <= bottom + 1,
            { timeout: 2500 }, list.bottom);
        assert.equal(await page.$eval('.leaf.active .pairs', el => el.getBoundingClientRect().top), list.top);
        await shot('month-end');
        await page.touchscreen.tap(171, 361);
        await screen(5, '06', 1700);
        assert.deepEqual(await page.$$eval('.stage', els => els.map(el => Number(el.innerText))),
            Object.values(demo.appreciation.counts));
        assert.equal(await page.$$eval('.favorite', els => els.length), 3);
        await page.tap('.favorite');
        await page.waitForSelector('.paper');
        assert.equal(await page.$eval('.paper .poem-title', el => el.innerText), demo.cards[demo.appreciation.top[0]].title);
        await page.tap('.paper');
        await page.waitForSelector('.paper', { hidden: true });
        await page.touchscreen.tap(45, 361);
        await screen(6, '07', 1950);
        assert.ok(await page.$eval('.swatch-name', el => el.textContent.includes('Darlington')));
        assert.deepEqual(await page.$eval('.swatch-line', el => [
            el.textContent, getComputedStyle(el).backgroundColor, getComputedStyle(el).color
        ]), ['为什么到处都是冰凌', 'rgb(172, 202, 178)', 'rgb(212, 71, 32)']);
        const details = await page.evaluate(async () => {
            const { preparePlayback } = await import('/pages-content/special-event/annual/layout.js');
            const swatch = (color, ...inks) => preparePlayback({
                month: 5, color, cards: inks.map(fg => ({ bg: color, fg, date: '2026-05-31' }))
            });
            return [
                swatch('#2D293B', '#E48F50').swatch.line, swatch('#D4B574', '#546F36').swatch.line,
                swatch('#E2E1E6', '#AF989B', '#423A4F').swatch.line,
                swatch('#E2E1E6', '#AF989B', '#423A4F', '#423A4F').swatch.line,
                swatch('#010203', '#FEFEFE').swatch, swatch('#010203', '', '', '', '').monthWorks
            ];
        });
        assert.deepEqual(details, ['所有的城市都是船', '像季节燃起花朵又把它吹熄', '一切的爱都知道自己的贫乏', '火焰的溪流',
            { name: '#010203', line: '' }, [0, 1, 2, 3]]);
        await page.touchscreen.tap(171, 361);
        await screen(7, '08');
        const poster = await page.$eval('.print img', el => el.src);
        assert.ok(poster.startsWith('data:image/png'));
        fs.writeFileSync(path.join(output, 'poster.png'), Buffer.from(poster.split(',')[1], 'base64'));
        await page.tap('.actions .action:last-child');
        await screen(0, 'again');
        assert.equal(await page.evaluate(() => reportTest.calls.length), 1);
        const loadAs = async (size, count, fixture = sample(count)) => {
            await page.setViewport({ ...size, isMobile: true, hasTouch: true });
            await page.evaluate(async report => {
                const { setUserSession } = await import('/utils/app-state.js');
                const owner = { _id: 'account' + report.total, _openid: 'author' + report.total };
                reportTest.report = report;
                setUserSession(owner);
                const page = getCurrentPages().at(-1).$vm;
                page.resize();
                page.$refs.story.checkOwner();
            }, fixture);
            await page.waitForFunction(n => getCurrentPages().at(-1).$vm.$refs.story.report?.total === n &&
                !!getCurrentPages().at(-1).$vm.$refs.story.poster, {}, count);
            await sleep(500);
        };
        // The first sample poem has its own background color. Measure the printed
        // area to catch a return to identical small tiles on sparse posters.
        const firstCardArea = async () => page.$eval('.print img', async (img, bg) => {
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = 310;
            canvas.height = 415;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const pixels = ctx.getImageData(0, 0, 205, canvas.height).data;
            const fill = parseInt(bg.slice(1), 16);
            let area = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]) === fill) area++;
            }
            return area / (canvas.width * canvas.height);
        }, demo.cards[0].bg);
        await loadAs({ width: 320, height: 568 }, 1);
        let previousArea = await firstCardArea();
        assert.ok(previousArea > .3);
        await page.touchscreen.tap(135, 250);
        await screen(1, 'small-hello', 2700);
        await page.touchscreen.tap(135, 250);
        await screen(2, 'small-timeline');
        await page.touchscreen.tap(285, 280);
        await screen(3, 'small-grid');
        assert.ok(await page.$eval('.colored .tile', el => el.getBoundingClientRect().width > 223));
        await page.touchscreen.tap(305, 280);
        await screen(4, 'small-calendar');
        await page.touchscreen.tap(40, 245);
        await screen(5, 'small-favorite');
        assert.equal(await page.$$eval('.favorite', els => els.length), 1);
        assert.equal(await page.$eval('.caption', el => el.textContent), '其中，最受大家喜爱的是这首诗');
        assert.equal(await page.$eval('.summary', el => el.textContent), '有1颗种子正待萌芽');
        await page.keyboard.press('ArrowLeft');
        await screen(4, 'back-calendar');
        await page.keyboard.press('ArrowLeft');
        await screen(3, 'back');
        await loadAs({ width: 375, height: 667 }, 0);
        await page.touchscreen.tap(135, 200);
        await screen(1, 'no-poems', 2050);
        await page.touchscreen.tap(280, 320);
        await screen(7, 'greeting');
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
        await page.tap('.event-page .close');
        await page.waitForSelector(bubble, { visible: true });
        await sleep(450);
        await page.tap('.activity-entry-icon');
        await page.waitForSelector('.cover.active');
        await page.waitForFunction(() => document.querySelector('.begin')?.innerText.includes('轻触开启'));
        assert.equal(await page.evaluate(() => reportTest.calls.length), 6, '年度气泡显示时，点击乌鸦也可开启报告');
        // Existing snapshots and poems with no likes both skip the page, in either direction.
        for (const n of [2, 3, 4]) {
            const fixture = sample(n);
            if (n === 3) delete fixture.appreciation;
            if (n === 4) fixture.appreciation = sample(0).appreciation;
            await loadAs({ width: 630, height: 900 }, n, fixture);
            const area = await firstCardArea();
            assert.ok(area > .08 && area < previousArea);
            previousArea = area;
            for (const delay of [550, 550, 930]) {
                await page.keyboard.press('ArrowRight');
                await sleep(delay);
            }
            const tiles = await page.$$eval('.colored .tile', els => els.map(el => el.getBoundingClientRect().toJSON()));
            assert.equal(tiles.length, n);
            assert.equal(new Set(tiles.map(tile => tile.left)).size, n <= 3 ? 1 : 2);
            assert.ok(tiles.every(tile => tile.bottom <= 900 && tile.width > 210));
            await shot('grid-' + n);
            await page.keyboard.press('ArrowRight');
            await sleep(550);
            await page.keyboard.press('ArrowRight');
            await sleep(1600);
            if (n === 2) {
                assert.equal(await page.$$eval('.leaf.active .favorite', els => els.length), 2);
                assert.equal(await page.$eval('.caption', el => el.textContent), '其中，最受大家喜爱的是这两首诗');
                await shot('two-favorites');
            } else {
                assert.ok(await page.$('.words.active'));
                assert.equal(await page.$('.appreciation'), null);
            }
            await page.keyboard.press('ArrowLeft');
            await page.waitForSelector('.leaf.active .days', { timeout: 1800 });
        }
        // Check the exported image itself. With 36 poems the first two columns
        // and the first timeline should reach the bottom, with room for the bio.
        await loadAs({ width: 390, height: 844 }, 36);
        const ends = await page.$eval('.print img', async img => {
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const scale = canvas.width / 1242;
            const ctx = canvas.getContext('2d');
            // Look for solid fill in the original PNG, excluding antialiased edges.
            ctx.drawImage(img, 0, 0);
            return [55, 155, 260, 353, 614].map(x => {
                const pixels = ctx.getImageData(Math.round(x * scale), 0, 1, canvas.height).data;
                for (let y = canvas.height - 1; y > 0; y--) {
                    const blue = pixels[4 * y + 2];
                    if (blue < 245 && blue === pixels[4 * (y - 1) + 2]) return y / scale;
                }
                return 0;
            });
        });
        assert.ok(ends[0] > 1600 && ends[1] === ends[0] && ends[2] > 1100 && ends[2] < ends[1]);
        assert.ok(Math.abs(ends[3] - ends[0]) < 12 && ends[4] > 1300 && ends[4] < 1500);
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
