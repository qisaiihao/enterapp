const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const { createPostsDatabase } = require('../functions/_shared/posts');
const { loadFeed } = require('../functions/getPoemWidgetFeed/feed');

cloud.init({ env: 'post-recommendation-test' });
const command = cloud.database().command;
const owner = { _id: 'writer', _openid: 'author', nickName: '作者', avatarUrl: 'avatar.png' };
const poem = {
  _openid: owner._openid, isOriginal: true, title: '月光与潮声', content: '小船划过芦苇',
  authorName: '河岸诗人', tags: ['湖畔晚风'], votes: 99, commentCount: 3,
  auditStatus: 'approved', createTime: new Date(3000)
};
const modern = { ...poem, _id: 'modern', schemaVersion: 2, publishMode: 'poem' };
const legacy = { ...poem, _id: 'legacy', isPoem: true, createTime: new Date(2000) };
const ordinary = { ...legacy, _id: 'ordinary', title: '月光', content: '夜', tags: ['湖畔'],
  authorName: '作者', votes: 1, createTime: new Date(1000) };
const { db, tables } = memoryDb({
  adminConfig: [{ _id: 'admin', adminPoemIds: ['manager'] }],
  users: [owner, { _id: 'user-admin', _openid: 'admin', poemId: 'manager' }],
  posts: [modern, legacy, ordinary],
  favorites: [{ _id: 'saved', _openid: 'visitor', postId: 'modern' }],
  follows: [{ _id: 'follow', followerId: 'visitor', followedId: owner._openid }]
}, command);

// 同一批数据走真实云函数，包括管理员鉴权、查询适配和响应处理。
function handler(name, openid = 'visitor', database = db) {
  const file = path.resolve(__dirname, '../functions', name, 'index.js');
  const local = createRequire(file);
  const env = {
    exports: {}, Buffer, Date, process, setTimeout, clearTimeout,
    console: { log() {}, warn() {}, error() {} },
    require(id) {
      if (id === 'wx-server-sdk') return {
        init() {}, database: () => database, getWXContext: () => ({ OPENID: openid }),
        callFunction: async () => ({ result: { success: true, passed: true, code: 'MODERATION_OFF' } })
      };
      if (id.includes('get-blocked-user-ids')) return async () => [];
      return local(id);
    }
  };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), env, { filename: file });
  return event => env.exports.main(event, {});
}
const admin = handler('adminManager', 'admin');
const list = handler('getPostList');
const search = handler('searchPosts');
const suggest = handler('getSearchSuggestions');
const detail = handler('getPostDetail');
const target = (postId, recommendationDisabled) => ({ action: 'setPostRecommendation', postId, recommendationDisabled });
const ids = result => {
  assert.equal(result.success, true, JSON.stringify(result));
  return Array.from(result.posts, post => post._id);
};
async function setRecommendation(postId, disabled) {
  const result = await admin(target(postId, disabled));
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.recommendationDisabled, disabled);
  assert.equal(result.postId, postId);
}

async function main() {
  const user = handler('adminManager', 'author');
  assert.equal((await user({ ...target('modern', true), openid: 'admin' })).success, false);
  for (const bad of ['true', 1, null, undefined, {}]) assert.equal((await admin(target('modern', bad))).success, false);
  for (const bad of ['', ' ', 'missing', { $ne: '' }]) assert.equal((await admin(target(bad, true))).success, false);
  assert.deepEqual(tables.posts, [modern, legacy, ordinary]);
  assert.deepEqual(ids(await search({ keyword: '潮声' })), ['modern', 'legacy']);
  for (const row of [modern, legacy]) {
    await setRecommendation(row._id, true);
    await setRecommendation(row._id, true);
    assert.deepEqual(tables.posts.find(p => p._id === row._id), { ...row, recommendationDisabled: true });
  }
  const original = { isPoem: true, isOriginal: true };
  const ranked = { homeRanking: true, homeMix: true };
  for (const params of [
    {}, { homeRanking: true }, ranked, { ...ranked, homeRandom: true, previousPostIds: ['modern', 'ordinary'] },
    original, { ...original, randomPoems: true }, { tag: '湖畔' }, { isPoem: true, limit: 1 }
  ]) {
    assert.deepEqual(ids(await list(params)), ['ordinary'], JSON.stringify(params));
  }
  assert.deepEqual(ids(await list({ ...original, skip: 1, limit: 1 })), []);
  assert.deepEqual(ids(await list({ tag: '湖畔晚风' })), []);
  const following = await handler('getFollowingPosts')({ limit: 1 });
  assert.deepEqual(ids(following), ['ordinary']);
  assert.equal(following.total, 1);
  assert.equal(following.hasMore, false);
  const widget = await loadFeed(createPostsDatabase(db, { publicOnly: true }), 'popular');
  assert.deepEqual(widget.poems.map(row => row.id), ['ordinary']);
  assert.deepEqual(ids(await handler('getPoemContentFeed')({ timeRangeDays: 0 })), ['ordinary']);

  for (const keyword of ['潮声', '芦苇', '晚风', '河岸']) {
    assert.deepEqual(ids(await search({ keyword })), [], keyword);
    assert.deepEqual(Array.from((await suggest({ keyword })).suggestions), [], keyword);
  }
  assert.deepEqual(ids(await search({ keyword: '月光', limit: 1 })), ['ordinary'], '先过滤再分页');
  // 模拟组合查询失败，确认三个备用查询也会排除不推荐的帖子。
  let queries = 0;
  const fallback = handler('searchPosts', 'visitor', { ...db, collection(name) {
    if (name === 'posts' && ++queries === 1) throw Error('injected search failure');
    return db.collection(name);
  } });
  assert.deepEqual(ids(await fallback({ keyword: '月光' })), ['ordinary']);
  assert.equal(queries, 4);

  const visitor = handler('getUserProfile');
  for (const result of [
    await visitor({ userId: owner._openid }), await visitor({ userId: owner._openid, timeline: true }),
    await handler('getMyProfileData', 'author')({ originalOnly: true })
  ]) assert.deepEqual(ids(result), ['modern', 'legacy', 'ordinary']);
  assert.equal((await detail({ postId: 'modern' })).post.content, modern.content);
  const saved = await handler('getMyProfileData')({ action: 'getAllFavorites' });
  assert.equal(saved.favorites[0].recommendationDisabled, true);
  assert.equal(saved.favorites[0].favoriteId, 'saved');

  const visibility = handler('updatePostVisibility', 'author');
  assert.equal((await visibility({ postId: 'modern', hidden: true })).success, true);
  await setRecommendation('modern', false);
  assert.equal((await detail({ postId: 'modern' })).code, 'POST_HIDDEN');
  assert.deepEqual(ids(await visitor({ userId: owner._openid })), ['legacy', 'ordinary']);
  assert.deepEqual(ids(await search({ keyword: '潮声' })), []);
  await setRecommendation('modern', true);
  assert.equal((await visibility({ postId: 'modern', hidden: false })).success, true);
  const edit = await handler('updatePostContent', 'author')({
    postId: 'modern', data: { title: modern.title, recommendationDisabled: false }
  });
  assert.equal(edit.success, true, JSON.stringify(edit));
  assert.deepEqual(ids(await list(original)), ['ordinary'], '作者编辑或切换可见性不能恢复推荐');
  for (const id of ['modern', 'legacy']) await setRecommendation(id, false);
  assert.deepEqual(tables.posts[1], legacy);
  assert.deepEqual(ids(await list(original)), ['modern', 'legacy', 'ordinary']);
  assert.deepEqual(ids(await search({ keyword: '潮声' })), ['modern', 'legacy']);
  assert.ok((await suggest({ keyword: '潮声' })).suggestions.includes(modern.title));
  tables.posts[1].isDeleted = true;
  assert.equal((await admin(target('legacy', true))).success, false);
  console.log('PASS 不推荐、恢复推荐、跨版本权限、广场和原创、关注、搜索及降级、主页与详情');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
