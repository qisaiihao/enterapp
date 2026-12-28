const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const buildRoot = process.argv[2] || path.join(__dirname, '../dist/build/mp-weixin');
function loadModule(relativePath, mocks = {}) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(buildRoot, relativePath), 'utf8'), {
    module, exports: module.exports,
    require: () => ({ resolvePostAuthorAvatar: () => '/avatar.png', formatRelativeTime: () => '刚刚' }), console,
    ...mocks
  }, { filename: relativePath });
  return module.exports;
}

const gallery = loadModule('mixins/postGallery.js').postGalleryMixin;
assert.ok(gallery && gallery.methods, '编译后的图片 mixin 必须能被页面读取');
for (const pkg of ['pages-content', 'pages-tools']) {
  const pagination = loadModule(`${pkg}/mixins/pagination.js`).paginationMixin;
  assert.ok(pagination && pagination.methods, `${pkg} 必须能读取编译后的分页 mixin`);
  // 与小程序 parseComponent 的 mixins 访问方式相同，不能含 undefined。
  [pagination, gallery].forEach(item => { void item.options; });
  assert.equal(typeof pagination.methods.initPagination, 'function');
}
const normalizer = loadModule('utils/postNormalizer.js');
assert.equal(typeof normalizer.normalizePostList, 'function');
const posts = normalizer.normalizePostList([{ imageUrl: '/poem.jpg', createTime: '2026-09-09' }]);
assert.equal(posts[0].imageUrls[0], '/poem.jpg');
assert.equal(posts[0].formattedCreateTime, '刚刚');

function checkFollowingAvatarBar() {
  const barPath = 'components/following-avatar-bar/following-avatar-bar';
  const home = fs.readFileSync(path.join(buildRoot, 'pages/index/index.wxml'), 'utf8');
  const bar = fs.readFileSync(path.join(buildRoot, barPath + '.wxml'), 'utf8');
  const tags = home.match(/<following-avatar-bar\b[^>]*>/g) || [];
  assert.equal(tags.length, 1, '微信首页只挂载一个关注头像栏');
  assert.ok(home.indexOf(tags[0]) < home.search(/<swiper\s/), '头像横滑区应在切页 swiper 外');
  assert.match(tags[0], /\bwx:if=/);
  assert.match(tags[0], /\bbindselectUser=/);
  assert.match(bar, /<scroll-view\b[^>]*\bscroll-x\b/);
  assert.doesNotMatch(bar, /catch:?touch(start|move|end)=/, '原生横滑和点击不能被空触摸事件拦截');
  const items = bar.match(/<view\b[^>]*\bavatar-item\b[^>]*>/g) || [];
  assert.equal(items.length, 4, '头像栏模板应包含首页全部、我、诗歌页返回和关注用户列表');
  assert.match(items[0], /\bback-item\b/);
  assert.match(items[0], /\bwx:if=/);
  const start = bar.indexOf('<scroll-view');
  const end = bar.indexOf('</scroll-view>');
  assert.ok(bar.indexOf(items[0]) < start, '首页全部固定在横滑区左侧');
  assert.match(bar.slice(0, start), />全部<\/text>/);
  assert.match(items[1], /\bself-item\b/);
  assert.match(items[1], /\bwx:if=/);
  assert.match(items[2], /\bpoem-back-item\b/);
  assert.match(items[2], /\bwx:if=/);
  assert.match(items[3], /\bwx:for=/);
  for (const item of items.slice(1)) assert.ok(bar.slice(start, end).includes(item), '我、诗歌页返回和其他头像应在横滑区内');
  for (const item of items) assert.match(item, /\bbindtap=/);

  let page, component;
  const mocks = {
    wx: { createPage(value) { page = value; }, createComponent(value) { component = value; } },
    require: () => ({ _export_sfc: options => options }),
    console: { log() {} }
  };
  loadModule('pages/index/index.js', mocks);
  loadModule(barPath + '.js', mocks);
  const filters = [];
  const instance = {
    ...page.methods, followingSelectedUserId: null,
    setData(patch, done) { Object.assign(this, patch); done(); },
    loadFollowingPosts() { filters.push(this.followingSelectedUserId); }
  };
  const avatars = {
    ...component.methods, mode: 'index',
    get selectedUserId() { return instance.followingSelectedUserId; },
    $emit(name, value) {
      assert.equal(name, 'select-user');
      instance.onFollowingUserSelect(value);
    }
  };
  avatars.selectUser('me');
  avatars.selectUser('me');
  avatars.selectUser('me');
  avatars.onBackClick();
  avatars.selectUser('a');
  avatars.selectUser('b');
  avatars.selectUser('b');
  avatars.selectUser('c');
  avatars.onBackClick();
  assert.deepEqual(filters, ['me', null, 'me', null, 'a', 'b', null, 'c', null], '点击自己、切换作者、再点取消和返回全部都应刷新帖子');
}
checkFollowingAvatarBar();

// 用户分包最后一个页码分页使用者已改成游标分页。直接运行编译后的页面和触底事件，
// 验证实际 mixin 引用、跨页去重、游标传递及末页停止，避免编译后出现 undefined。
async function checkLikesPagination() {
  let page;
  const calls = [];
  const cursor = { id: 'v5', createTime: 100 };
  loadModule('pages-user/my-likes/my-likes.js', {
    wx: { createPage(value) { page = value; } },
    require: name => {
      if (name.endsWith('/postGallery.js')) return { postGalleryMixin: gallery };
      if (name.endsWith('/app-state.js')) return { getOpenid: () => 'reader', getActiveAccountId: () => 'reader' };
      if (name.endsWith('/postNormalizer.js')) return normalizer;
      if (name.endsWith('/cloudCall.js')) return { async cloudCall(fn, data) {
        assert.equal(fn, 'getMyLikedPosts');
        calls.push(data);
        const rows = calls.length === 1 ? ['a', 'b', 'c', 'd', 'e'] : ['e', 'f'];
        return { result: { success: true, posts: rows.map(_id => ({ _id })),
          nextCursor: calls.length === 1 ? cursor : null, hasMore: calls.length === 1 } };
      } };
      return { _export_sfc: options => options, index: {} };
    }
  });
  assert.deepEqual(Array.from(page.mixins), [gallery]);
  const instance = { ...page.data(), ...page.methods, setData(patch) { Object.assign(this, patch); } };
  await page.onLoad.call(instance);
  assert.equal(instance.hasMore, true);
  await page.onReachBottom.call(instance);
  await page.onReachBottom.call(instance);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].cursor, cursor);
  assert.equal(calls[1].skip, 5);
  assert.deepEqual(Array.from(instance.likedPosts, item => item._id), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(instance.hasMore, false);
  page.onUnload.call(instance);
}

// 调试分包使用 CommonJS 实际返回的对象，不能依赖被 module.exports 覆盖的默认导出。
const admin = loadModule('pages-debug/api-cache/admin-manager.js', {
  require: () => ({ callActionAndUnwrap: options => options.action })
});
let menu;
loadModule('pages-debug/test-menu/test-menu.js', {
  wx: { createPage(page) { menu = page; } },
  require: name => name.endsWith('/admin-manager.js') ? admin : { _export_sfc: page => page }
});
Promise.all([menu.methods.callBatchReplaceAction('getBatchReplaceConfig'), checkLikesPagination()]).then(([action]) => {
  assert.equal(action, 'getBatchReplaceConfig');
  console.log('小程序编译产物通过关注头像栏、页码分页、我的点赞游标翻页、图片 mixin、帖子整理和调试页管理模块检查');
}).catch(error => { console.error(error); process.exitCode = 1; });
