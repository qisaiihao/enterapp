const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('pages-admin/weekly-management/weekly-management.vue');
const script = source.match(/<script>([\s\S]*?)<\/script>/)[1]
  .replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '')
  .replace('export default', 'module.exports =');
let query;
const sandbox = {
  WeeklyPreview: {},
  module: { exports: {} }, console, setTimeout, clearTimeout,
  uni: { showToast() {} },
  listAdminWeeklyCandidatePosts: args => query(args)
};
vm.runInNewContext(script, sandbox);
const component = sandbox.module.exports;
function page() {
  const state = component.data();
  Object.assign(state, component.methods);
  state.issueForm.periodStart = '2026-09-01';
  state.issueForm.periodEnd = '2026-09-09';
  return state;
}

(async () => {
  const state = page();
  const calls = [];
  query = async args => {
    calls.push(args);
    return { posts: Array.from({ length: 100 }, (_, i) => ({ postId: String(i), title: '诗歌' })), hasMore: true };
  };
  await state.loadPeriodPosts();
  assert.equal(calls.length, 1, '默认列表仍只加载一页');

  calls.length = 0;
  state.periodKeyword = '诗歌 (春天)+';
  state.issueForm.featuredPostIds = ['selected'];
  query = async args => {
    calls.push(args);
    assert.equal(args.periodStart, '2026-09-01');
    assert.equal(args.periodEnd, '2026-09-09');
    assert.equal(args.keyword, '诗歌 (春天)+', '前端传递原始关键词，由云函数统一转义');
    return {
      posts: Array.from({ length: args.skip < 200 ? 100 : 5 }, (_, i) => ({ postId: String(args.skip + i), title: state.periodKeyword })),
      hasMore: args.skip < 200
    };
  };
  await state.loadPeriodPosts();
  assert.deepEqual(calls.map(item => item.skip), [0, 100, 200]);
  assert.equal(state.periodPosts.length, 205, '搜索结果不受 100 首上限影响');
  assert.equal(state.issueForm.featuredPostIds[0], 'selected');

  let resolveOld;
  query = () => new Promise(resolve => { resolveOld = resolve; });
  const oldRequest = state.loadPeriodPosts();
  state.periodKeyword = '新标题';
  query = async () => ({ posts: [{ postId: 'new', title: '新标题' }], hasMore: false });
  await state.loadPeriodPosts();
  resolveOld({ posts: [{ postId: 'old' }], hasMore: true });
  await oldRequest;
  assert.equal(state.periodPosts[0].postId, 'new', '旧请求不能覆盖新搜索');
  assert.equal(state.periodPostsLoading, false);

  state.periodKeyword = '';
  await state.loadPeriodPosts();
  assert.equal(state.periodPosts.length, 1, '清空关键词可恢复默认查询');
  state.issueForm.periodStart = '2026-09-31';
  query = () => { throw new Error('无效日期不应查询'); };
  await state.loadPeriodPosts();
  assert.equal(state.periodPosts.length, 0);

  // 端到端验证 adminManager.listWeeklyCandidatePosts 支持标题、正文、作者、标签与组诗小标题搜索（含无标题诗与正则符号）
  cloud.init({ env: 'weekly-candidate-search-test' });
  const inPeriod = new Date('2026-09-05T12:00:00+08:00');
  const outOfPeriod = new Date('2026-08-01T12:00:00+08:00');
  const { db } = memoryDb({
    posts: [
      { _id: 'untitled-poem', schemaVersion: 2, publishMode: 'poem', isOriginal: true, title: '', content: '风穿过无题的雨巷 (A)+', authorName: '阿青', createTime: inPeriod },
      { _id: 'title-poem', schemaVersion: 2, publishMode: 'poem', isOriginal: true, title: '秋日来信', content: '落叶落在窗台', authorName: '林深', tags: ['节气', '书信'], createTime: inPeriod },
      { _id: 'author-poem', schemaVersion: 2, publishMode: 'poem', isOriginal: true, title: '', content: '夜色微凉', author: '北岛客', seriesBlocks: [{ subtitle: '序章：旧码头', content: '夜色微凉' }], createTime: inPeriod },
      { _id: 'old-poem', schemaVersion: 2, publishMode: 'poem', isOriginal: true, title: '', content: '风穿过无题的雨巷 (A)+', authorName: '阿青', createTime: outOfPeriod },
      { _id: 'non-original', schemaVersion: 2, publishMode: 'poem', isOriginal: false, title: '摘抄', content: '风穿过无题的雨巷 (A)+', createTime: inPeriod }
    ]
  }, cloud.database().command);
  const adminFile = 'functions/adminManager/index.js';
  const admin = {
    exports: {}, console, Date,
    require(name) {
      if (name === 'wx-server-sdk') return { init() {}, database: () => db, getWXContext: () => ({ OPENID: 'admin' }) };
      if (name === './_lib/admin-auth') return { isAdminByPoemId: async () => true };
      return require(path.resolve(root, path.dirname(adminFile), name));
    }
  };
  vm.runInNewContext(read(adminFile), admin);
  const search = keyword => admin.exports.main({
    action: 'listWeeklyCandidatePosts',
    keyword,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-09',
    limit: 50
  });

  const byContent = await search('无题的雨巷 (a)+');
  assert.deepEqual(byContent.posts.map(item => item.postId), ['untitled-poem'], '无标题诗歌可通过正文与正则符号搜到');

  const byTitle = await search('秋日来信');
  assert.deepEqual(byTitle.posts.map(item => item.postId), ['title-poem'], '支持按标题搜索');

  const byAuthorName = await search('阿青');
  assert.deepEqual(byAuthorName.posts.map(item => item.postId), ['untitled-poem'], '支持按 authorName 搜索');

  const byAuthor = await search('北岛客');
  assert.deepEqual(byAuthor.posts.map(item => item.postId), ['author-poem'], '支持按 author 搜索');

  const byTag = await search('节气');
  assert.deepEqual(byTag.posts.map(item => item.postId), ['title-poem'], '支持按标签搜索');

  const bySeriesSubtitle = await search('旧码头');
  assert.deepEqual(bySeriesSubtitle.posts.map(item => item.postId), ['author-poem'], '支持按组诗小标题搜索');

  console.log('周刊多字段搜索回归检查通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
