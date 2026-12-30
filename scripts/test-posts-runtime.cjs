const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
cloud.init({ env: 'posts-runtime-test' });
const command = cloud.database().command;
const root = path.resolve(__dirname, '..');

// xml2js 允许 sax >=0.6.0。旧 npm 忽略 overrides 和 v3 锁文件，需要同时固定直接依赖。
const saxVersions = {
  getPostList: '1.4.1',
  getFollowingPosts: '1.4.1',
  getPostDetail: '1.4.1',
  getPortfolioItems: '1.4.1',
  getOtherPortfolioItems: '1.4.1',
  getMyProfileData: '1.4.1',
  getUserProfile: '1.6.1',
  updateUserProfile: '1.6.0',
  getPoemContentFeed: '1.4.4',
  societyManager: '1.6.1',
  getWeeklyContent: '1.6.1'
};
const lockedFunctions = new Set(['getPostList', 'getMyProfileData', 'getUserProfile', 'updateUserProfile', 'getPoemContentFeed']);
for (const [name, version] of Object.entries(saxVersions)) {
  const dir = path.join(root, 'functions', name);
  const pkg = require(path.join(dir, 'package.json'));
  assert.equal(pkg.dependencies.sax, version, name + ' dependencies.sax');
  assert.equal(pkg.overrides.sax, version, name + ' overrides.sax');
  const lockPath = path.join(dir, 'package-lock.json');
  if (!lockedFunctions.has(name) && !fs.existsSync(lockPath)) continue;
  const { packages } = require(lockPath);
  assert.deepEqual(packages[''].dependencies, pkg.dependencies, name + ' lock root');
  assert.equal(packages['node_modules/sax'].version, version, name + ' lock sax');
  for (const key of Object.keys(packages).filter(key => key.endsWith('/node_modules/sax'))) {
    assert.equal(packages[key].version, version, name + ' ' + key);
  }
}

// 全量兜底：所有依赖 wx-server-sdk / xml2js 的云函数必须同时在 dependencies 与 overrides 固定 sax 1.x，防止云端装出要求 Node>=22 的 sax@2.x。
const xmlTriggerDeps = ['wx-server-sdk', 'tcb-admin-node', '@cloudbase/node-sdk', 'cos-nodejs-sdk-v5', 'xml2js'];
const cloudbaseConfig = JSON.parse(fs.readFileSync(path.join(root, 'cloudbaserc.json'), 'utf8').replace(/^\uFEFF/, ''));
const configuredRuntimes = new Map();
for (const fn of [...(cloudbaseConfig.functions || []), ...((cloudbaseConfig.framework?.plugins?.functions?.inputs?.functions) || [])]) {
  if (fn && fn.name && fn.runtime && !configuredRuntimes.has(fn.name)) configuredRuntimes.set(fn.name, fn.runtime);
}
for (const baseDir of [path.join(root, 'functions'), path.join(root, '回车键新网站', 'cloudfunctions')]) {
  if (!fs.existsSync(baseDir)) continue;
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue;
    const dir = path.join(baseDir, entry.name);
    const pkgPath = path.join(dir, 'package.json');
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = pkg.dependencies || {};
    if (!xmlTriggerDeps.some(dep => Object.prototype.hasOwnProperty.call(deps, dep))) continue;
    const label = path.relative(root, dir);
    const version = deps.sax;
    assert.match(String(version || ''), /^1\.\d+\.\d+$/, label + ' must pin dependencies.sax to exact 1.x');
    if (configuredRuntimes.get(entry.name) === 'Nodejs10.15') {
      assert.equal(version, '1.4.1', label + ' Nodejs10.15 must pin sax 1.4.1');
    }
    assert.equal(pkg.overrides && pkg.overrides.sax, version, label + ' overrides.sax must match dependencies.sax');
    const lockPath = path.join(dir, 'package-lock.json');
    if (fs.existsSync(lockPath)) {
      const { packages } = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      assert.deepEqual(packages[''].dependencies, deps, label + ' lock root dependencies');
      assert.equal(packages['node_modules/sax'].version, version, label + ' lock sax');
      for (const key of Object.keys(packages).filter(key => key.endsWith('/node_modules/sax'))) {
        assert.equal(packages[key].version, version, label + ' ' + key);
      }
    }
  }
}

// 隔离旧运行时能力，不能删除宿主 Object.fromEntries 来影响测试数据库或 SDK。
function runtimeLoader(db) {
  const context = vm.createContext({ Date, setTimeout, clearTimeout, process: { env: {} }, console: { log() {}, warn() {}, error() {} } });
  vm.runInContext('Object.fromEntries = undefined', context);
  const cache = new Map();
  function load(filename) {
    filename = require.resolve(filename);
    if (cache.has(filename)) return cache.get(filename).exports;
    const module = { exports: {} };
    cache.set(filename, module);
    const localRequire = id => {
      if (id === 'wx-server-sdk') return { init() {}, database: () => db, getWXContext: () => ({ OPENID: 'viewer' }) };
      if (id === 'crypto') return require(id);
      if (id.includes('get-blocked-user-ids')) return async () => [];
      if (id.startsWith('.')) return load(path.resolve(path.dirname(filename), id));
      throw Error('Unexpected dependency: ' + id);
    };
    vm.runInContext('(function(require,module,exports){\n' + fs.readFileSync(filename, 'utf8') + '\n})', context, { filename })(localRequire, module, module.exports);
    return module.exports;
  }
  return load;
}

(async () => {
  const rows = [
    { _id: 'old-poem', isPoem: true, isOriginal: true, createTime: new Date(1000) },
    { _id: 'new-poem', schemaVersion: 2, publishMode: 'poem', isOriginal: true, createTime: new Date(2000) },
    { _id: 'normal', createTime: new Date(500) }
  ];
  const mem = memoryDb({ posts: rows, users: [], votes_log: [] }, command);
  const load = runtimeLoader(mem.db);
  const query = load(path.join(root, 'functions/_shared/posts/query.js'));
  const filter = query.compatibleWhere({ isPoem: true, isHidden: command.neq(true), _id: command.nin(['hidden']) });
  assert.ok(JSON.stringify(filter).includes('publishMode'));
  const special = { isPoem: true, metadata: JSON.parse('{"__proto__":{"marker":"own-property"}}') };
  const encoded = JSON.stringify(query.compatibleWhere(special));
  assert.ok(encoded.includes('"__proto__"'), '转换保留自有字段，不能触发原型赋值');
  const main = load(path.join(root, 'functions/getPostList/index.js')).main;
  for (const [params, expected] of [
    [{ isPoem: true, isOriginal: true }, ['new-poem', 'old-poem']],
    [{ homeRanking: true }, ['normal', 'new-poem', 'old-poem']],
    [{ isPoem: false, isDiscussion: false }, ['normal']]
  ]) {
    const result = await main({ limit: 10, ...params });
    assert.equal(result.success, true, JSON.stringify(result));
    assert.deepEqual(Array.from(result.posts, post => post._id), expected);
  }
  const seriesMem = memoryDb({
    posts: [{
      _id: 'series-seven',
      schemaVersion: 2,
      publishMode: 'poem',
      isOriginal: true,
      isSeries: true,
      seriesBlocks: Array.from({ length: 7 }, (_, index) => ({ subtitle: `其${index + 1}`, content: `第${index + 1}首` })),
      createTime: new Date(3000)
    }],
    users: [],
    votes_log: []
  }, command);
  const seriesResult = await runtimeLoader(seriesMem.db)(path.join(root, 'functions/getPostList/index.js')).main({ limit: 10, isPoem: true, isOriginal: true });
  assert.equal(seriesResult.success, true, JSON.stringify(seriesResult));
  assert.equal(seriesResult.posts[0].seriesBlocks.length, 7, 'feed must return every series block');
  assert.equal(seriesResult.posts[0].seriesBlockCount, 7);
  console.log('PASS posts runtime: no Object.fromEntries, SDK predicates, V1/V2 lists, full series blocks and home ranking');
})().catch(error => { console.error(error); process.exitCode = 1; });
