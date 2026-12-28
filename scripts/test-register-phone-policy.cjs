const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parse } = require('@babel/parser');
const { baseParse } = require('@vue/compiler-dom');
const { load, deferred } = require('./test-splash-startup.cjs');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const quiet = { log() {}, warn() {}, error() {} };
const phone = '13800138000';
const destination = '/pages/poem-square/poem-square';
const existingUser = { _id: 'old-user', _openid: 'old-openid', poemId: 'old-poet', phoneNumber: '' };

// 执行各端实际编译保留的代码，避免把 App 的 isApp getter 带入网页/小程序测试。
function preprocess(source, platform) {
  const stack = [true];
  const compiled = source.split(/\r?\n/).filter(line => {
    const directive = line.replace(/\s*-->\s*$/, '').match(/^\s*(?:\/\/|<!--)\s*#(ifdef|ifndef|endif)\s*(.*?)\s*$/);
    if (!directive) return stack.at(-1);
    const [, kind, target] = directive;
    if (kind === 'endif') {
      assert.ok(stack.length > 1, 'conditional compilation must be balanced');
      stack.pop();
    } else {
      const enabled = target.split(/\s*\|\|\s*/).includes(platform);
      stack.push(stack.at(-1) && (kind === 'ifdef' ? enabled : !enabled));
    }
    return false;
  }).join('\n');
  assert.equal(stack.length, 1, 'conditional compilation must be balanced');
  return compiled;
}

function loadPage(file, platform, globals) {
  let source = preprocess(read(file).match(/<script>([\s\S]*?)<\/script>/)[1], platform);
  const imports = {};
  for (const node of parse(source, { sourceType: 'module' }).program.body.reverse()) {
    if (node.type === 'ImportDeclaration') {
      for (const specifier of node.specifiers) imports[specifier.local.name] = {};
      source = source.slice(0, node.start) + source.slice(node.end);
    } else if (node.type === 'ExportDefaultDeclaration') {
      source = source.slice(0, node.start) + 'module.exports = ' + source.slice(node.declaration.start);
    }
  }
  const context = { module: { exports: {} }, console: quiet, ...imports, ...globals };
  vm.runInNewContext(read('utils/loginClientInfo.js').replace(/^export /gm, ''), context);
  vm.runInNewContext(source, context, { filename: `${file} (${platform})` });
  const page = context.module.exports;
  const state = { ...page.data() };
  for (const [name, method] of Object.entries(page.methods)) state[name] = method.bind(state);
  for (const [name, method] of Object.entries(page.computed)) {
    Object.defineProperty(state, name, { get: method.bind(state) });
  }
  return state;
}

function runtime(platform = 'APP-PLUS', options = {}, file = 'pages/register/register.vue') {
  const calls = [], toasts = [], navigation = [], sessions = [], storage = new Map();
  const timeouts = new Map(), intervals = new Map();
  const appState = { isLoggedIn: false, userInfo: null, openid: null };
  let timerId = 0, authCalls = 0, oneClickCalls = 0;
  const auth = { currentUser: null, async signInAnonymously() { authCalls++; return { uid: 'anonymous' }; } };
  const uni = {
    showToast: data => toasts.push(data), showLoading() {}, hideLoading() {}, showModal() {},
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    switchTab: data => navigation.push(data.url), reLaunch: data => navigation.push(data.url),
    preLogin: data => data.success({}), closeAuthView() {},
    login(data) {
      oneClickCalls++;
      if (options.oneClickError) data.fail(options.oneClickError);
      else data.success(options.oneClickResult || { authResult: { access_token: 'token', openid: 'univerify-openid' } });
    }
  };
  async function cloud(name, data) {
    calls.push({ name, data });
    switch (name) {
      case 'registerUser':
        if (options.registerError) throw options.registerError;
        return options.registerResult || { result: { success: true, openid: 'new-openid', userInfo: { _id: 'new-user', ...data } } };
      case 'verifySmsCode':
        if (options.verifyError) throw options.verifyError;
        if (options.verifyPromise) return options.verifyPromise;
        return options.verifyResult || { result: { success: true } };
      case 'sendSmsCode': return options.sendResult || { result: { success: true } };
      case 'loginWithCredentials':
        if (options.loginError) throw options.loginError;
        return options.loginResult || { result: { success: true, openid: existingUser._openid, userInfo: existingUser } };
      case 'updateUser': return { result: { success: true } };
      default: throw new Error(`Unexpected cloud call: ${name}`);
    }
  }
  const globals = {
    uni, wx: { cloud: { auth: () => auth } }, getApp: () => ({ globalData: appState }),
    getCurrentPlatform: () => ({ 'APP-PLUS': 'app', 'APP-HARMONY': 'app-harmony', H5: 'h5', 'MP-WEIXIN': 'mp-weixin' })[platform],
    cloudCall: cloud,
    ensureRuntimeOpenid: async (opts = {}) => {
      if (typeof options.ensureRuntimeOpenid === 'function') return options.ensureRuntimeOpenid(opts);
      return options.runtimeOpenid || 'anonymous_runtime_openid';
    },
    uniCloud: { callFunction() { throw new Error('uniCloud must not be called'); } },
    applyAuthenticatedUserSession: async (userInfo, data) => sessions.push({ userInfo, ...data }),
    needsProfileSetup: () => false,
    isCurrentUserAdmin: () => false,
    setTimeout: callback => { timeouts.set(++timerId, callback); return timerId; },
    clearTimeout: id => timeouts.delete(id),
    setInterval: callback => { intervals.set(++timerId, callback); return timerId; },
    clearInterval: id => intervals.delete(id)
  };
  Object.assign(globals, load('utils/app-state.js', { ...globals, shallowRef: value => ({ value }) },
    ['getAppState', 'getOpenid', 'setUserSession', 'patchAppState', 'getActiveAccountId', 'clearUserSession',
     'markLoginProcessStarted', 'markLoginProcessCompleted', 'waitForLoginReady']));
  Object.assign(globals, load('utils/accountCacheReset.js', globals, ['commitLoginSession', 'resetAllCachesOnAccountChange']));
  const state = loadPage(file, platform, globals);
  Object.assign(state, {
    poemId: 'new-poet', nickName: '新用户', password: 'secret-password', confirmPassword: 'secret-password',
    $tcb: { auth: () => auth, callFunction: data => cloud(data.name, data.data) }
  });
  // AppMotion 退出完毕后触发页面的实际关闭 handler 和可选完成回调。
  const busyExpression = binding(phoneModal(file, platform), 'busy')?.exp.content;
  const motion = {
    rendered: false,
    dismiss(callback) {
      if (busyExpression && vm.runInNewContext(busyExpression, { isApp: state.isApp, isBindingPhone: state.isBindingPhone })) return;
      motion.rendered = false;
      state.closeBindPhoneModal();
      if (callback) return callback();
    }
  };
  state.$refs = { phoneMotion: motion };
  return {
    state, calls, toasts, navigation, sessions, storage, intervals, appState, globals,
    get registrations() { return calls.filter(item => item.name === 'registerUser'); },
    get authCalls() { return authCalls; }, get oneClickCalls() { return oneClickCalls; },
    flushNavigation() { for (const [id, callback] of timeouts) { timeouts.delete(id); callback(); } }
  };
}

function elements(node) {
  return [node, ...(node.children || []).flatMap(elements)].filter(item => item.type === 1);
}
function directive(node, name) { return node.props.find(prop => prop.type === 7 && prop.name === name); }
function binding(node, name) {
  return node?.props.find(prop => prop.type === 7 && prop.name === 'bind' && prop.arg?.content === name);
}
function phoneModal(file, platform) {
  const source = read(file);
  const template = preprocess(source.slice(source.indexOf('<template>') + '<template>'.length,
    source.lastIndexOf('</template>', source.indexOf('<script>'))), platform);
  return elements(baseParse(template)).find(node => node.props.some(prop => prop.type === 6 && prop.name === 'ref' && prop.value.content === 'phoneMotion'));
}
function buttonWithText(modal, text) {
  return elements(modal).find(node => node.children.some(child => child.type === 2 && child.content.trim() === text));
}
async function tap(state, button) {
  const expression = directive(button, 'on').exp.content;
  await vm.runInNewContext(expression, { $refs: state.$refs, skipBindPhoneAndRegister: state.skipBindPhoneAndRegister });
}
const settle = () => new Promise(resolve => setImmediate(resolve));

async function appRegistrationTests() {
  const modal = phoneModal('pages/register/register.vue', 'APP-PLUS');
  const skip = buttonWithText(modal, '跳过'), cancel = buttonWithText(modal, '取消');
  assert.equal(directive(skip, 'if').exp.content, '!isApp', 'only non-App registration may display Skip');
  assert.ok(directive(cancel, 'else'), 'App registration displays Cancel instead');
  assert.equal(directive(cancel, 'on').exp.content, '$refs.phoneMotion.dismiss()', 'cancel has no registration callback');

  for (const platform of ['APP-PLUS', 'APP-HARMONY']) {
    for (const fromGithub of [false, true]) {
      const r = runtime(platform);
      r.state.fromGithub = fromGithub;
      r.state.githubData = { openid: 'github-new-user' };
      await r.state.submitRegister();
      assert.equal(r.state.isApp, true);
      assert.equal(r.registrations.length, 0, 'App direct submit without a bound phone cannot register');
      assert.equal(r.authCalls, 0, 'phone requirement runs before anonymous authentication');
      assert.equal(r.state.showBindPhoneModal, true);
      await r.state.skipBindPhoneAndRegister();
      assert.equal(r.registrations.length, 0, 'App cannot bypass binding by calling the old skip method');
      assert.equal(r.state.showBindPhoneModal, true);
    }
  }

  for (const platform of ['APP-PLUS', 'APP-HARMONY']) {
    const appReg = runtime(platform);
    await appReg.state.onRegister();
    assert.equal(appReg.state.isApp, true);
    assert.equal(appReg.state.showBindPhoneModal, true, `${platform} registration opens SMS binding directly without one-click login`);
    assert.equal(appReg.oneClickCalls, 0);
    assert.equal(appReg.registrations.length, 0);
    appReg.state.smsPhoneNumber = phone;
    await appReg.state.sendBindSmsCodeForRegister();
    appReg.state.smsCode = '123456';
    await appReg.state.handleBindPhoneForRegister();
    await settle();
    assert.equal(appReg.authCalls, 1, `${platform} registration authenticates with CloudBase after SMS verification`);
    assert.equal(appReg.registrations.length, 1);
    assert.equal(appReg.registrations[0].data.phoneNumber, phone);
    assert.equal(appReg.sessions.length, 1);
    assert.equal(appReg.state.isRegistering, false);
    appReg.flushNavigation();
    assert.deepEqual(appReg.navigation, [destination]);
    assert.equal(appReg.calls.find(call => call.name === 'verifySmsCode').data.scene, 'binding');
  }

  const dismissed = runtime();
  Object.assign(dismissed.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
  dismissed.state.startSmsCountdown();
  dismissed.state.$refs.phoneMotion.rendered = true;
  await tap(dismissed.state, cancel);
  assert.equal(dismissed.state.showBindPhoneModal, false);
  assert.equal(dismissed.state.phoneNumber, '', 'entering a number without verification does not bind it');
  assert.equal(dismissed.intervals.size, 0);
  assert.equal(dismissed.registrations.length, 0, 'App cancel does not create an account');
  dismissed.state.showBindPhoneModal = true;
  dismissed.state.closeBindPhoneModal();
  assert.equal(dismissed.registrations.length, 0, 'mask/close handler does not create an account');
  dismissed.flushNavigation();
  assert.deepEqual(dismissed.navigation, []);

  for (const options of [
    { verifyResult: { result: { success: false, message: '验证码错误' } } },
    { verifyError: new Error('network failure') }
  ]) {
    const failed = runtime('APP-PLUS', options);
    Object.assign(failed.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
    await failed.state.handleBindPhoneForRegister();
    assert.equal(failed.registrations.length, 0, 'unsuccessful SMS verification never registers');
    assert.equal(failed.state.phoneNumber, '');
    assert.equal(failed.state.showBindPhoneModal, true);
    assert.equal(failed.state.isBindingPhone, false);
  }
  const missingCode = runtime();
  missingCode.state.smsPhoneNumber = phone;
  await missingCode.state.handleBindPhoneForRegister();
  assert.equal(missingCode.calls.length, 0, 'an incomplete code does not verify or register');
}

async function unchangedPlatformTests() {
  const web = runtime('H5');
  assert.equal(web.state.isApp, false);
  await web.state.onRegister();
  assert.equal(web.state.showBindPhoneModal, true);
  assert.equal(web.registrations.length, 0);
  assert.equal(web.oneClickCalls, 0);
  const skip = buttonWithText(phoneModal('pages/register/register.vue', 'H5'), '跳过');
  web.state.$refs.phoneMotion.rendered = true;
  await tap(web.state, skip);
  assert.equal(web.registrations.length, 1, 'web registration still supports Skip');
  assert.equal(web.registrations[0].data.phoneNumber, '');
  const mp = runtime('MP-WEIXIN');
  assert.equal(mp.state.isApp, false);
  assert.equal(phoneModal('pages/register/register.vue', 'MP-WEIXIN'), undefined, 'mini-program has no new phone requirement UI');
  await mp.state.onRegister();
  assert.equal(mp.registrations.length, 1, 'mini-program still registers without a phone');
  assert.equal(mp.registrations[0].data.phoneNumber, '');
  assert.equal(mp.state.showBindPhoneModal, false);
  assert.equal(mp.oneClickCalls, 0);
}

async function smsVerificationSnapshotTests() {
  for (const platform of ['APP-PLUS', 'APP-HARMONY', 'H5']) {
    const r = runtime(platform);
    const modal = phoneModal('pages/register/register.vue', platform);
    const busy = binding(modal, 'busy');
    assert.ok(busy, 'registration modal exposes verification busy state');
    const inputs = elements(modal).filter(node => node.tag === 'input');
    assert.equal(inputs.length, 2, 'phone and SMS code inputs are both covered');
    const expressions = [busy, ...inputs.map(node => binding(node, 'disabled'))];
    for (const expression of expressions) {
      assert.ok(expression, 'each verification input exposes disabled state');
      for (const isBindingPhone of [false, true]) {
        const locked = vm.runInNewContext(expression.exp.content, { isApp: r.state.isApp, isBindingPhone });
        assert.equal(locked, platform !== 'H5' && isBindingPhone, 'verification locks only the App modal and inputs');
      }
    }
  }

  for (const platform of ['APP-PLUS', 'H5']) {
    let resolveVerification;
    const verifyPromise = new Promise(resolve => { resolveVerification = resolve; });
    const pending = runtime(platform, { verifyPromise });
    Object.assign(pending.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
    pending.state.$refs.phoneMotion.rendered = true;
    const verifying = pending.state.handleBindPhoneForRegister();
    assert.equal(pending.state.isBindingPhone, true);
    const request = pending.calls.find(call => call.name === 'verifySmsCode');
    assert.equal(request.data.phone, phone);
    assert.equal(request.data.code, '123456');
    pending.state.smsPhoneNumber = '13900139000';
    pending.state.smsCode = '654321';
    if (platform === 'APP-PLUS') {
      const cancel = buttonWithText(phoneModal('pages/register/register.vue', platform), '取消');
      await tap(pending.state, cancel);
      assert.equal(pending.state.showBindPhoneModal, true, 'App cannot dismiss the modal during verification');
      assert.equal(pending.state.$refs.phoneMotion.rendered, true);
    }
    assert.equal(pending.registrations.length, 0, 'a pending verification cannot create an account');
    resolveVerification({ result: { success: true } });
    await verifying;
    await settle();
    assert.equal(pending.registrations.length, 1);
    assert.equal(pending.registrations[0].data.phoneNumber, phone, 'registration uses the verified request snapshot, even if current inputs changed');
    assert.equal(pending.state.phoneNumber, phone);
    assert.equal(pending.state.isBindingPhone, false);
    assert.equal(pending.state.showBindPhoneModal, false, 'successful verification releases busy state before dismissing');
    assert.equal(pending.state.$refs.phoneMotion.rendered, false);
    assert.equal(pending.state.smsPhoneNumber, '');
    assert.equal(pending.state.smsCode, '');
  }
}

async function existingAccountTests() {
  const old = runtime('APP-PLUS', {}, 'pages/login/login.vue');
  await old.state.handleLoginResult({ result: { success: true, userInfo: existingUser, openid: existingUser._openid, isPhoneVerified: false } });
  assert.equal(old.appState.isLoggedIn, true, 'old App account gets a session without a phone');
  assert.equal(old.storage.get('userOpenId'), existingUser._openid);
  assert.equal(old.appState._loginProcessCompleted, true);
  assert.equal(old.storage.get('userInfo')._openid, old.appState.openid);
  assert.equal(old.state.showBindPhoneModal, true);
  const later = buttonWithText(phoneModal('pages/login/login.vue', 'APP-PLUS'), '稍后再说');
  assert.ok(later, 'old App accounts retain the optional phone binding action');
  old.state.$refs.phoneMotion.rendered = true;
  await tap(old.state, later);
  assert.equal(old.state.showBindPhoneModal, false);
  assert.equal(old.appState.isLoggedIn, true, 'skipping optional binding preserves the existing account session');
  assert.equal(old.appState.userInfo.phoneNumber, '');
  assert.deepEqual(old.navigation, [destination]);
  assert.equal(old.registrations.length, 0);

  const github = runtime();
  Object.assign(github.state, {
    fromGithub: true, bindPoemId: 'old-poet', bindPassword: 'old-password',
    githubData: { openid: 'github-existing', githubEmail: 'old@example.test', accessToken: 'github-token' }
  });
  await github.state.handleBindGithubToAccount();
  assert.equal(github.sessions.length, 1, 'binding GitHub to an existing App account does not require a phone');
  assert.equal(github.sessions[0].openid, existingUser._openid);
  assert.equal(github.registrations.length, 0);
  github.flushNavigation();
  assert.deepEqual(github.navigation, [destination]);
}

async function loginSyncTests() {
  const loginPage = () => runtime('APP-PLUS', {}, 'pages/login/login.vue');
  for (const mode of ['authenticated', 'guest', 'unloaded']) {
    const r = loginPage();
    r.storage.set('userInfo', existingUser);
    r.storage.set('userOpenId', 'runtime');
    r.globals.markLoginProcessStarted();
    const redirect = r.state.tryAutoRedirect();
    await settle();
    assert.deepEqual(r.navigation, [], '登录页必须等待共享恢复，不能用保存的资料和匿名 ID 自行认证');
    if (mode === 'unloaded') r.state.loginPageUnloaded = true;
    if (mode === 'guest') r.globals.patchAppState({ openid: 'runtime' });
    else r.globals.setUserSession({ _openid: 'verified' });
    r.globals.markLoginProcessCompleted();
    await redirect;
    assert.deepEqual(r.navigation, mode === 'authenticated' ? [destination] : []);
    assert.equal(r.appState.openid, mode === 'guest' ? 'runtime' : 'verified');
    assert.equal(r.appState.isLoggedIn, mode !== 'guest');
  }

  for (const mode of ['logout', 'switch', 'relogin']) {
    const r = loginPage(), image = deferred(), events = [];
    const { applyAuthenticatedUserSession } = load('utils/appBackground.js', {
      ...r.globals, fileUrlCache: { getTempUrl: () => image.promise },
      emitAppBackgroundUpdated: event => events.push(event)
    }, ['applyAuthenticatedUserSession']);
    const pending = applyAuthenticatedUserSession({ ...existingUser, appBackgroundUrl: 'cloud://old' });
    assert.equal(r.storage.get('userOpenId'), existingUser._openid, '不等背景换链就同步登录状态');
    assert.equal(r.appState._loginProcessCompleted, true);
    const next = mode === 'relogin' ? existingUser._openid : mode === 'switch' ? 'next' : undefined;
    if (mode !== 'switch') r.globals.clearUserSession();
    if (next) r.globals.commitLoginSession({ _openid: next, appBackgroundUrl: 'cloud://old' });
    image.resolve('https://old');
    await pending;
    assert.equal(r.globals.getActiveAccountId(), next || '');
    assert.equal(r.storage.get('userOpenId'), next);
    assert.equal(r.storage.get('userInfo')?._openid, next);
    assert.deepEqual(events, [], '旧背景回调不能写入下一会话');
  }

  const r = loginPage(), response = deferred();
  let clears = 0, reads = 0;
  const { resetAllCachesOnAccountChange } = load('utils/accountCacheReset.js', {
    ...r.globals, fileUrlCache: { invalidate() { clears++; } }, getMyInfo() { reads++; }
  }, ['resetAllCachesOnAccountChange']);
  const { logout } = load('api-cache/profile-actions.js', {
    cloudCall: () => response.promise, getResult: data => data.result, resetAllCachesOnAccountChange
  }, ['logout']);
  await resetAllCachesOnAccountChange();
  assert.equal(clears, 1);
  assert.equal(reads, 0, '退出清理后不能再发起个人资料预热');
  const pending = logout();
  r.globals.commitLoginSession({ _openid: 'next' });
  response.resolve({ result: { openid: 'anonymous' } });
  await pending;
  assert.equal(clears, 1, '退出后的匿名身份响应不能清除新会话的缓存');
}

async function registrationResilienceTests() {
  // 1. App/Harmony 注册前确保匿名 openid 可用（支持 force 重试），避免传空 openid 导致 NO_OPENID。
  let openidAttempts = 0;
  const bootstrapped = runtime('APP-PLUS', {
    ensureRuntimeOpenid: async (opts) => {
      openidAttempts++;
      return opts && opts.force ? 'anonymous_forced_openid' : null;
    }
  });
  Object.assign(bootstrapped.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
  await bootstrapped.state.handleBindPhoneForRegister();
  assert.equal(openidAttempts, 2, 'registration retries ensureRuntimeOpenid with force when initial attempt returns null');
  assert.equal(bootstrapped.registrations.length, 1);
  assert.equal(bootstrapped.registrations[0].data.openid, 'anonymous_forced_openid');

  // 2. registerUser 超时抛错但账号已入库时，通过 loginWithCredentials 静默兜底完成注册登录。
  const recovered = runtime('APP-PLUS', {
    registerError: new Error('timeout'),
    loginResult: { result: { success: true, openid: 'created-openid', userInfo: { _id: 'created-user', _openid: 'created-openid', poemId: 'new-poet' } } }
  });
  Object.assign(recovered.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
  await recovered.state.handleBindPhoneForRegister();
  assert.equal(recovered.sessions.length, 1, 'timeout after DB write recovers via silent credential check');
  assert.equal(recovered.sessions[0].openid, 'created-openid');
  recovered.flushNavigation();
  assert.deepEqual(recovered.navigation, [destination]);

  // 3. 手机号已注册时清空已暂存的 phoneNumber，允许用户取消去登录后重新绑定其他号码。
  const phoneExists = runtime('APP-PLUS', {
    registerResult: { result: { success: false, code: 'PHONE_ALREADY_EXISTS', message: '该手机号已注册，请直接登录' } }
  });
  Object.assign(phoneExists.state, { showBindPhoneModal: true, smsPhoneNumber: phone, smsCode: '123456' });
  await phoneExists.state.handleBindPhoneForRegister();
  assert.equal(phoneExists.state.phoneNumber, '', 'PHONE_ALREADY_EXISTS clears bound phone so user can choose another number');
  assert.equal(phoneExists.sessions.length, 0);
}

Promise.resolve().then(appRegistrationTests).then(smsVerificationSnapshotTests).then(unchangedPlatformTests).then(existingAccountTests).then(loginSyncTests).then(registrationResilienceTests).then(() => {
  console.log('[test-register-phone-policy] PASS: App/Harmony SMS phone requirement, cancel/skip guards, verification snapshots and busy UI, H5/MP compatibility, existing account login/GitHub binding, and registration resilience');
}).catch(error => { console.error(error); process.exitCode = 1; });
