const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const root = path.join(__dirname, '..');
const quiet = { log() {}, warn() {}, error() {} };
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function platformSource(source, h5) {
  let enabled = true;
  return source.split('\n').filter(line => {
    if (line.includes('// #ifdef H5')) { enabled = h5; return false; }
    if (line.includes('// #ifndef H5')) { enabled = !h5; return false; }
    if (line.includes('// #endif')) { enabled = true; return false; }
    return enabled;
  }).join('\n');
}

function loadLink(h5, calls = []) {
  const navigate = method => options => { calls.push({ method, url: options.url }); options.success?.(); };
  const globals = {
    uni: { navigateTo: navigate('navigateTo'), switchTab: navigate('switchTab'), showToast() {} },
    window: { location: { assign: url => calls.push({ method: 'browser', url }) } }
  };
  vm.runInNewContext(platformSource(read('utils/activityNoticeLink.js'), h5).replace(/export /g, '') +
    '\nglobalThis.api = { normalizeActivityNoticeLink, openActivityNoticeLink, ACTIVITY_NOTICE_LINK_OPTIONS };', globals);
  return globals.api;
}

function loadModule(file, overrides = {}, isVue = true) {
  let source = read(file);
  if (isVue) source = source.match(/<script>([\s\S]*?)<\/script>/)[1];
  const globals = { module: { exports: {} }, console: quiet };
  const imports = parse(source, { sourceType: 'module' }).program.body.filter(node => node.type === 'ImportDeclaration');
  for (const node of imports.reverse()) {
    for (const specifier of node.specifiers) globals[specifier.local.name] = {};
    source = source.slice(0, node.start) + source.slice(node.end);
  }
  Object.assign(globals, overrides);
  vm.runInNewContext(source.replace('export default', 'module.exports =').replace(/export /g, ''), globals);
  return globals.module.exports;
}

function instance(component) {
  const result = component.data ? component.data() : {};
  for (const [key, method] of Object.entries(component.methods || {})) result[key] = method.bind(result);
  return result;
}

function testCarouselMotion(card) {
  const source = read('components/activity/ActivityNoticeCarousel.vue')
    .match(/<script module="noticeCarouselView" lang="renderjs">([\s\S]*?)<\/script>/)[1];
  let now = 0;
  let autoplay;
  const frames = new Set();
  const globals = {
    performance: { now: () => now },
    requestAnimationFrame(fn) { frames.add(fn); return fn; },
    cancelAnimationFrame(fn) { frames.delete(fn); },
    setTimeout(fn) { autoplay = fn; return fn; },
    clearTimeout(fn) { if (autoplay === fn) autoplay = null; }
  };
  const frame = ms => {
    now += ms;
    const pending = [...frames];
    frames.clear();
    for (const fn of pending) fn(now);
  };
  const advance = ms => {
    while (ms > 16) {
      frame(16);
      ms -= 16;
    }
    frame(ms);
  };
  vm.runInNewContext(source.replace('export default', 'globalThis.view ='), globals);
  const ctrl = globals.view.methods.createController(card.viewportId, {
    callMethod: (name, payload) => card[name](payload)
  });
  const track = { style: {}, getBoundingClientRect: () => ({ width: 1000 }) };
  const offset = () => Number(track.style.transform.match(/translate3d\(([-.\d]+)%/)[1]);
  ctrl.ensureElements = () => true;
  ctrl.trackEl = track;
  card.active = true;
  ctrl.update(card.carouselConfig);
  assert.equal(offset(), -100);
  autoplay();
  advance(120);
  const interrupted = offset();
  assert.ok(interrupted < -100 && interrupted > -150);
  ctrl.handlePointerStart(500, 50, 'touch');
  advance(100);
  assert.equal(offset(), interrupted, 'touch catches the moving track without jumping to the target');
  assert.equal(autoplay, null);
  ctrl.handlePointerMove(550, 50);
  ctrl.handlePointerMove(600, 50);
  assert.equal(frames.size, 1, 'multiple moves share a paint frame');
  advance(16);
  assert.ok(Math.abs(offset() - interrupted - 10) < 0.001, 'track follows the finger from the interrupted position');
  ctrl.handlePointerEnd(false);
  advance(500);
  assert.equal(card.activeIndex, 0);

  for (const hold of [250, 0]) {
    ctrl.handlePointerStart(500, 50, 'mouse');
    advance(16);
    ctrl.handlePointerMove(458, 50);
    advance(hold);
    ctrl.handlePointerEnd(false);
    advance(500);
    assert.equal(card.activeIndex, hold ? 0 : 1, 'only a fresh flick advances on a short drag');
  }

  card.handleDotTap(2);
  ctrl.update(card.carouselConfig);
  advance(500);
  card.handleDotTap(0);
  ctrl.update(card.carouselConfig);
  advance(100);
  assert.ok(offset() < -200 && offset() > -250, 'last to first moves forward by one card');
  advance(500);
  assert.equal(offset(), -100);

  // 同样拖到半张，检验松手瞬间、滑行中途和最终吸附的位置，不能只检查终点索引。
  const releaseHalfway = stepMs => {
    ctrl.handlePointerStart(600, 50, 'touch');
    for (let i = 1; i <= 10; i++) {
      advance(stepMs);
      ctrl.handlePointerMove(600 - i * 25, 50);
    }
    ctrl.handlePointerEnd(false);
    assert.equal(offset(), -125, 'release preserves the fractional drag position');
  };
  releaseHalfway(25);
  advance(16);
  const firstStep = -125 - offset();
  assert.ok(firstStep > 1.4 && firstStep < 1.7, '1 px/ms release carries about 16 px into the next frame');
  advance(64);
  const moving = offset();
  advance(16);
  assert.ok(moving - offset() > 0 && moving - offset() < firstStep, 'coasting decelerates');
  advance(240);
  assert.ok(offset() < moving && offset() > -150, 'still approaching the snap point after 336 ms');
  advance(900);
  assert.equal(offset(), -150);
  assert.equal(frames.size, 0);

  card.handleDotTap(0);
  ctrl.update(card.carouselConfig);
  advance(500);
  releaseHalfway(8);
  frame(550);
  assert.ok(offset() < -125 && offset() > -150, 'a delayed first frame cannot teleport to the snap point');
  advance(1250);
  assert.equal(offset(), -200, 'higher release speed carries the same drag to a farther card');
  card.handleDotTap(0);
  ctrl.update(card.carouselConfig);
  advance(500);
  releaseHalfway(8);
  advance(60);
  const caught = offset();
  ctrl.handlePointerStart(500, 50, 'touch');
  advance(150);
  assert.equal(offset(), caught, 'a new touch arrests inertia at the visible position');
  ctrl.handlePointerEnd(false);
  advance(500);
  assert.equal(offset(), -150, 'a stopped fling rests at the nearest card');
  card.handleDotTap(0);
  ctrl.update(card.carouselConfig);
  advance(500);

  ctrl.handlePointerStart(500, 50, 'touch');
  ctrl.handlePointerMove(498, 90, { preventDefault: assert.fail, stopPropagation: assert.fail, cancelable: true });
  assert.equal(offset(), -100, 'vertical scroll leaves the carousel in place');
  autoplay();
  ctrl.update({ ...card.carouselConfig, active: false });
  assert.equal(frames.size, 0);
  assert.equal(autoplay, null);
  ctrl.destroy();
}

async function main() {
  const link = loadLink(false);
  const valid = [
    'https://example.com/article?id=1&title=%E8%AF%97#read',
    'http://example.com/', '/pages-content/weekly-home/weekly-home',
    '/pages-content/activity-detail/activity-detail?activityId=abc%26xyz', '/pages/profile/profile'
  ];
  const invalid = ['javascript:alert(1)', 'data:text/html,hello', 'file:///tmp/a', '//example.com',
    'https://', 'https://user:pass@example.com/', 'https://example.com/\nscript',
    'https://example.com\\@evil.com', '/pages/../admin', '/unknown/page', 'https://example.com/' + 'a'.repeat(2048)];
  for (const url of valid) assert.equal(link.normalizeActivityNoticeLink(` ${url} `), url);
  for (const url of invalid) assert.equal(link.normalizeActivityNoticeLink(url), '', url);

  const rows = new Map();
  let admin = true;
  const db = {
    command: { aggregate: {}, neq: value => ({ neq: value }) },
    async createCollection() {},
    collection(name) {
      assert.equal(name, 'activity_notices');
      let id, where = {}, limit = 20, skip = 0;
      const query = {
        doc(value) { id = value; return query; },
        where(value) { where = value; return query; },
        orderBy() { return query; }, limit(value) { limit = value; return query; }, skip(value) { skip = value; return query; },
        async get() {
          if (id) return { data: rows.get(id) };
          const data = [...rows.values()].filter(row => Object.entries(where).every(([key, value]) =>
            value && typeof value === 'object' && 'neq' in value ? row[key] !== value.neq : row[key] === value));
          return { data: data.slice(skip, skip + limit) };
        },
        async count() { return { total: rows.size }; },
        async add({ data }) { const key = `notice-${rows.size}`; rows.set(key, { _id: key, ...data }); return { _id: key }; },
        async update({ data }) { Object.assign(rows.get(id), data); }
      };
      return query;
    }
  };
  const backendGlobals = () => ({ exports: {}, console: quiet, require(name) {
    if (name === './_lib/posts') return require('../functions/_shared/posts');
    if (name === 'wx-server-sdk') return { init() {}, database: () => db };
    if (name.includes('admin-auth')) return { isAdminByPoemId: async () => admin };
    if (name === './_lib/activity') return require(path.join(root, 'functions/_lib/activity.js'));
    return {};
  } });
  const management = backendGlobals();
  vm.runInNewContext(read('functions/adminManager/index.js'), management);
  const publicApi = backendGlobals();
  vm.runInNewContext(read('functions/getRecentActivities/index.js'), publicApi);
  for (const url of invalid) assert.ok(management.buildActivityNoticePayload({ linkUrl: url }).error, url);
  for (const url of valid) assert.equal(management.buildActivityNoticePayload({ linkUrl: ` ${url} ` }).payload.linkUrl, url);

  const create = await management.exports.main({ action: 'createActivityNotice', openid: 'admin', title: '海报', linkUrl: valid[0], status: 'published' });
  assert.equal(create.success, true);
  assert.equal(create.notice.linkUrl, valid[0]);
  assert.equal((await publicApi.exports.main({ noticeOnly: true })).notices[0].linkUrl, valid[0]);
  const update = linkUrl => management.exports.main({ action: 'updateActivityNotice', openid: 'admin', noticeId: create.noticeId, linkUrl });
  await update(valid[2]);
  assert.equal((await management.exports.main({ action: 'listActivityNotices', openid: 'admin' })).notices[0].linkUrl, valid[2]);
  assert.equal((await publicApi.exports.main({ noticeOnly: true })).notices[0].linkUrl, valid[2]);
  await management.exports.main({ action: 'updateActivityNotice', openid: 'admin', noticeId: create.noticeId, title: '旧客户端编辑标题' });
  assert.equal(rows.get(create.noticeId).linkUrl, valid[2], 'updates from older clients preserve the configured link');
  admin = false;
  assert.equal((await update(valid[0])).success, false);
  assert.equal(rows.get(create.noticeId).linkUrl, valid[2]);
  admin = true;
  await update('');
  assert.equal((await publicApi.exports.main({ noticeOnly: true })).notices[0].linkUrl, '', 'removing a link is persisted');
  assert.equal(management.buildActivityNoticeView({ title: '旧海报' }).linkUrl, '');

  const cache = { getOrFetch: async (key, fetch) => fetch(), delete() {}, clear() {} };
  const client = loadModule('api-cache/activity-notices.js', {
    cacheManager: { namespace: () => cache }, ...link,
    cloudCall: async () => ({ result: await publicApi.exports.main({ noticeOnly: true }) })
  }, false);
  await update(valid[0]);
  assert.equal((await client.getActivityNotices()).notices[0].linkUrl, valid[0], 'client normalization must preserve the URL');

  const editorComponent = loadModule('pages-admin/activity-notice-management/activity-notice-management.vue', link);
  const editor = instance(editorComponent);
  editor.loadImagePreview = () => {};
  editor.openEdit(create.notice);
  assert.equal(editor.form.linkUrl, valid[0]);
  assert.equal(editor.buildPayload().linkUrl, valid[0]);
  editor.form.linkUrl = invalid[0];
  assert.ok(editor.validateForm());
  editor.onQuickLinkChange({ detail: { value: 1 } });
  assert.equal(editor.form.linkUrl, valid[2]);
  editor.onQuickLinkChange({ detail: { value: 0 } });
  assert.equal(editor.buildPayload().linkUrl, '');

  const carousel = loadModule('components/activity/ActivityNoticeCarousel.vue', link);
  const card = instance(carousel);
  card.notices = [{ value: 'old', title: '旧海报' }, { value: 'linked', title: '新海报', image: 'broken', linkUrl: valid[0] }];
  const selected = [];
  card.$emit = (event, notice) => selected.push(notice.value);
  let display = carousel.computed.safeNotices.call(card);
  card.handleSelect(display[0]);
  card.handleSelect(display[1]);
  assert.deepEqual(selected, ['linked']);
  card.onImageError(display[1]);
  display = carousel.computed.safeNotices.call(card);
  assert.equal(display[1].image, '');
  assert.equal(display[1].linkUrl, valid[0], 'image fallback keeps its destination');

  // 轮播轨道与横屏双卡循环逻辑校验：
  // 1) 拖动刚结束时忽略误触点击
  card.onViewDragEnd();
  card.handleSelect(display[1]);
  assert.deepEqual(selected, ['linked'], 'tap immediately after drag must be suppressed');
  card.lastDragEndAt = 0;

  // 2) 竖屏 3 卡：cloneCount=1，trackSlides=[C, A, B, C, A]
  const carouselCtx = (notices, isWideLayout) => {
    const ctx = instance(carousel);
    ctx.notices = notices;
    ctx.isWideLayout = isWideLayout;
    for (const [key, getter] of Object.entries(carousel.computed)) {
      Object.defineProperty(ctx, key, { get: () => getter.call(ctx), configurable: true });
    }
    return ctx;
  };
  const threeNotices = [
    { value: 'a', title: 'A' },
    { value: 'b', title: 'B' },
    { value: 'c', title: 'C' }
  ];
  const portraitThree = carouselCtx(threeNotices, false);
  assert.equal(portraitThree.displayCount, 1);
  assert.equal(portraitThree.canLoop, true);
  assert.equal(portraitThree.cloneCount, 1);
  assert.deepEqual(Array.from(portraitThree.trackSlides, s => s.notice.value), ['c', 'a', 'b', 'c', 'a']);

  // 3) 横屏 two-up 3 卡：cloneCount=2，trackSlides=[B, C, A, B, C, A, B]；小程序 swiper 自动翻倍为 6 项防抢位
  const landscapeThree = carouselCtx(threeNotices, true);
  assert.equal(landscapeThree.isTwoUp, true);
  assert.equal(landscapeThree.displayCount, 2);
  assert.equal(landscapeThree.canLoop, true);
  assert.equal(landscapeThree.cloneCount, 2);
  assert.deepEqual(Array.from(landscapeThree.trackSlides, s => s.notice.value), ['b', 'c', 'a', 'b', 'c', 'a', 'b']);
  assert.deepEqual(Array.from(landscapeThree.mpSwiperSlides, s => s.notice.value), ['a', 'b', 'c', 'a', 'b', 'c']);
  // @change 对真实长度取模且绝不回写 swiperCurrent（防止受控 current 回写打断手势）
  landscapeThree.handleChange({ detail: { current: 4 } });
  assert.equal(landscapeThree.activeIndex, 1);
  assert.equal(landscapeThree.swiperCurrent, 0);
  // 点击指示点支持主动跳转
  landscapeThree.handleDotTap(2);
  assert.equal(landscapeThree.activeIndex, 2);
  assert.equal(landscapeThree.swiperCurrent, 2);
  assert.equal(landscapeThree.jumpIndex, 2);
  assert.equal(landscapeThree.jumpSeq, 1);
  testCarouselMotion(carouselCtx(threeNotices, true));

  // 4) 横屏 two-up 恰好 2 卡：静态并排展示，不克隆不循环
  const landscapeTwo = carouselCtx(threeNotices.slice(0, 2), true);
  assert.equal(landscapeTwo.isTwoUp, true);
  assert.equal(landscapeTwo.canLoop, false);
  assert.equal(landscapeTwo.cloneCount, 0);
  assert.deepEqual(Array.from(landscapeTwo.trackSlides, s => s.notice.value), ['a', 'b']);

  for (const h5 of [false, true]) {
    const calls = [];
    const api = loadLink(h5, calls);
    await api.openActivityNoticeLink('/pages/profile/profile');
    await api.openActivityNoticeLink(valid[3]);
    await api.openActivityNoticeLink(valid[0]);
    assert.equal(calls[0].method, 'switchTab');
    assert.equal(calls[1].url, valid[3]);
    assert.equal(calls[2].method, h5 ? 'browser' : 'navigateTo');
    assert.equal(h5 ? calls[2].url : decodeURIComponent(calls[2].url.split('?url=')[1]), valid[0]);
    await api.openActivityNoticeLink(invalid[0]);
    assert.equal(calls.length, 3);
  }
  const web = loadModule('pages-tools/web-link/web-link.vue', link);
  const webPage = instance(web);
  web.onLoad.call(webPage, { url: encodeURIComponent(valid[0]) });
  assert.equal(webPage.url, valid[0]);
  web.onLoad.call(webPage, { url: encodeURIComponent(invalid[0]) });
  assert.equal(webPage.url, '');
  console.log('[test-activity-notice-links] PASS: admin create/edit/clear/auth, public API and cache, editor, carousel fallback, App/MP web page and H5 routing');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
