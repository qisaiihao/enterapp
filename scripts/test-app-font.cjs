const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createRuntime(platform = 'app', target = 'APP-PLUS') {
  let source = fs.readFileSync(path.join(__dirname, '../utils/fontManager.js'), 'utf8');
  const active = [true];
  source = source.split('\n').filter(line => {
    const match = line.match(/\/\/ #ifdef (.+)/);
    if (match) {
      active.push(active[active.length - 1] && match[1].trim().split(/\s*\|\|\s*/).includes(target));
      return false;
    }
    if (line.includes('// #endif')) { active.pop(); return false; }
    return active[active.length - 1];
  }).join('\n').replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '')
    .replace('export default fontManager;', 'globalThis.manager = fontManager;');
  const state = { platform, page: {}, calls: [], fail: false, converted: '/data/user/0/app/www/static/fonts/font.woff2' };
  const sandbox = {
    console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval, clearInterval,
    getCurrentPlatform: () => state.platform,
    getCurrentPages: () => state.page ? [state.page] : [],
    BUILTIN_HUIWEN_FONT_FAMILY: '汇文明朝', markBuiltinHuiwenFontReady() {},
    fileUrlCache: { getTempUrl() { throw new Error('Huiwen must never request a temporary cloud URL'); } },
    uni: {
      getStorageSync() { return null; }, setStorageSync() {},
      loadFontFace(options) {
        state.calls.push(options);
        queueMicrotask(() => state.fail ? options.fail({ errMsg: 'test failure' }) : options.success());
      }
    },
    plus: { io: { convertLocalFileSystemURL: () => state.converted } }
  };
  if (target === 'H5') {
    sandbox.FontFace = class {
      constructor(family, source) { this.family = family; this.source = source; }
      async load() {
        if (state.fail) throw new Error('test failure');
        return this;
      }
    };
    sandbox.document = { fonts: { add: font => state.calls.push(font), ready: Promise.resolve() } };
  }
  const loaderSource = fs.readFileSync(path.join(__dirname, '../utils/appFontLoader.js'), 'utf8')
    .replace(/^export /gm, '');
  vm.runInNewContext(`${loaderSource}\n${source}`, sandbox);
  return { manager: sandbox.manager, state };
}

(async () => {
  const bundledPath = '/static/fonts/Huiwen-mincho-compressed.woff2';
  // Even if configuration was initialized before App detection, use only bundled data.
  const { manager, state } = createRuntime('mp-weixin');
  state.platform = 'app';
  manager.cacheInfo.fonts['汇文明朝'] = { cloudUrl: 'https://old.example/font.ttf', version: 'old' };
  await Promise.all([manager.ensureFontAvailable('汇文明朝'), manager.ensureFontAvailable('Huiwen-mincho')]);
  assert.equal(state.calls.length, 1, 'Concurrent requests on one page should coalesce');
  assert.equal(state.calls[0].family, 'Huiwen-mincho');
  assert.equal(state.calls[0].source, `url("file://${state.converted}")`);
  assert.equal(manager.isFontLoaded('汇文明朝'), true);
  assert.equal(manager.isFontCachedSync('Huiwen-mincho'), true);
  assert.equal(await manager.downloadFont('汇文明朝'), bundledPath);
  const firstPage = state.page;
  state.page = {};
  assert.equal(manager.isFontLoaded('汇文明朝'), false, 'New page must register its own font');
  await manager.ensureFontAvailable('汇文明朝');
  assert.equal(state.calls.length, 2);
  state.page = firstPage;
  await manager.ensureFontAvailable('汇文明朝');
  assert.equal(state.calls.length, 2, 'Existing page may reuse registration');
  for (const [converted, expected] of [
    ['apps/id/www/font.woff2', 'file:///android_asset/apps/id/www/font.woff2'],
    ['/android_asset/apps/id/www/font.woff2', 'file:///android_asset/apps/id/www/font.woff2'],
    ['/var/mobile/Containers/Data/Application/id/font.woff2', 'file:///var/mobile/Containers/Data/Application/id/font.woff2']
  ]) {
    state.converted = converted;
    assert.equal(manager._resolveAppFontSourcePath('/static/fonts/font.woff2'), expected);
  }
  assert.equal(manager._resolveAppFontSourcePath('file:///existing/font.woff2'), 'file:///existing/font.woff2');
  state.page = null;
  await assert.rejects(manager.ensureFontAvailable('汇文明朝'), /页面尚未就绪/);
  state.page = {};
  state.fail = true;
  await assert.rejects(manager.ensureFontAvailable('汇文明朝'), /本地字体注册失败/);
  assert.equal(manager.isFontLoaded('汇文明朝'), false);
  state.fail = false;
  await manager.ensureFontAvailable('汇文明朝');
  assert.equal(manager.isFontLoaded('汇文明朝'), true, 'Failed tasks must allow another attempt');
  // A completion from an old page must never mark a new page as ready.
  state.page = {};
  let finishRegistration;
  let started;
  const registrationStarted = new Promise(resolve => { started = resolve; });
  manager._loadFontFaceWithRetry = () => new Promise(resolve => {
    finishRegistration = resolve;
    started();
  });
  const pending = manager.ensureFontAvailable('汇文明朝');
  await registrationStarted;
  state.page = {};
  finishRegistration(true);
  await assert.rejects(pending, /页面已切换/);
  assert.equal(manager.isFontLoaded('汇文明朝'), false);

  // Harmony builds may still expose plus and report "app". Its _www resolves
  // to writable storage, outside the package containing the view and font.
  const harmony = createRuntime('app', 'APP-HARMONY');
  harmony.manager.getPlusInstance = () => { throw new Error('Harmony must not convert _www'); };
  harmony.manager.cacheInfo.fonts['汇文明朝'] = { cloudUrl: 'https://old.example/font.ttf' };
  const selectionPage = harmony.state.page;
  const paths = await Promise.all(['汇文明朝', 'Huiwen-mincho'].map(name => harmony.manager.ensureFontAvailable(name)));
  assert.deepEqual(paths, [bundledPath, bundledPath]);
  assert.equal(harmony.state.calls.length, 1);
  assert.equal(harmony.state.calls[0].family, 'Huiwen-mincho');
  assert.equal(harmony.state.calls[0].source, `url("${bundledPath}")`);
  harmony.state.platform = 'app-harmony';
  assert.equal(harmony.manager.isFontLoaded('汇文明朝'), true);
  harmony.state.page = {};
  assert.equal(harmony.manager.isFontLoaded('Huiwen-mincho'), false);
  harmony.state.fail = true;
  await assert.rejects(harmony.manager.ensureFontAvailable('汇文明朝'), /本地字体注册失败/);
  assert.equal(harmony.manager.isFontLoaded('汇文明朝'), false);
  harmony.state.fail = false;
  await harmony.manager.loadFontToMemory('Huiwen-mincho');
  assert.equal(harmony.manager.isFontLoaded('汇文明朝'), true);
  assert.equal(harmony.state.calls.length, 3);
  harmony.state.page = selectionPage;
  await harmony.manager.ensureFontAvailable('汇文明朝');
  assert.equal(harmony.state.calls.length, 3, 'Returning to weekly selection should reuse its registration');

  // The build target determines the source, even while runtime detection is inaccurate.
  const app = createRuntime('unknown');
  await app.manager.ensureFontAvailable('汇文明朝');
  assert.equal(app.state.calls[0].source, `url("file://${app.state.converted}")`);
  app.state.platform = 'app';
  assert.equal(app.manager.isFontLoaded('Huiwen-mincho'), true);

  const h5 = createRuntime('mp-weixin', 'H5');
  h5.state.platform = 'h5';
  h5.manager.cacheInfo.fonts['汇文明朝'] = { cloudUrl: 'https://old.example/font.ttf', version: 'old' };
  assert.equal(await h5.manager.ensureFontAvailable('Huiwen-mincho'), bundledPath);
  assert.equal(h5.state.calls.length, 1);
  assert.equal(h5.state.calls[0].family, 'Huiwen-mincho');
  assert.equal(h5.state.calls[0].source, `url("${bundledPath}")`);
  assert.equal(await h5.manager.downloadFont('Huiwen-mincho'), bundledPath);
  for (const runtime of [app, harmony, h5]) {
    const option = runtime.manager.getAvailableFonts().find(font => font.fontFamily === '汇文明朝');
    assert.ok(option.isDefault && option.isCached && option.isLoaded);
    assert.equal(runtime.manager.getFontConfig('汇文明朝').mpWeixinUrl, undefined);
    assert.equal(runtime.manager.getFontConfig('汇文明朝').cloudPath, undefined);
    assert.ok(runtime.manager.getFontConfig('文楷').cloudPath, 'Other fonts still have cloud sources');
  }

  const mp = createRuntime('unknown', 'MP-WEIXIN');
  await mp.manager.ensureFontAvailable('汇文明朝');
  mp.state.platform = 'mp-weixin';
  assert.equal(mp.manager.isFontCachedSync('汇文明朝'), false);
  assert.equal(mp.manager.isFontLoaded('Huiwen-mincho'), true);
  assert.equal(mp.state.calls.length, 1);
  assert.equal(mp.state.calls[0].family, 'Huiwen-mincho');
  assert.match(mp.state.calls[0].source, /^url\("https:\/\/[^"]+\/fonts\/Huiwen-mincho-compressed\.woff2"\)$/);

  // Protect the package resource contract as well as the JavaScript behavior.
  const font = fs.readFileSync(path.join(__dirname, '../static/fonts/Huiwen-mincho-compressed.woff2'));
  assert.equal(font.subarray(0, 4).toString(), 'wOF2', 'Bundled font must be a WOFF2 file');
  assert.equal(font.readUInt32BE(8), font.length, 'Bundled font must not be truncated');
  console.log('Font tests passed: App Plus, Harmony and H5 local sources, WeChat HTTPS, aliases, page scope, deduplication, retry');
})().catch(error => { console.error(error); process.exitCode = 1; });
