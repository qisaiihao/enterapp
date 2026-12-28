const assert = require('node:assert/strict');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

const tap = dataset => ({ currentTarget: { dataset } });
const ids = list => Array.from(list, row => row._id);

function runtime() {
  let viewer = 'user';
  const writes = [], dialogs = [], notices = [], emitted = [], listeners = [];
  function request(name, data) {
    const task = deferred();
    writes.push({ ...task, name, data });
    return task.promise;
  }
  const globals = {
    getOpenid: () => viewer, getActiveAccountId: () => viewer, getMessageViewer: () => viewer,
    formatRelativeTime: () => '刚刚', applyThemeMode: () => '', getThemeMode: () => '',
    getMyDrafts: () => request('drafts'), deleteDraftApi: id => request('deleteDraft', id),
    getCachedMessages: () => undefined, getMessagesWithCache: data => request('messages', data),
    deleteMessageById: id => request('deleteMessage', id),
    updateFavoriteFolder: (id, name, coverUrl) => request('updateFavoriteFolder', { id, name, coverUrl }),
    cacheManager: { namespace: () => ({ delete() {} }) },
    callCloudAndUnwrap: request,
    ...load('utils/poemDisplay.js', {}, ['attachPoemDisplayFields']),
    uni: {
      showModal: dialog => dialogs.push(dialog),
      showToast: ({ title }) => notices.push(title),
      $emit(name, data) {
        if (name === 'portfolio-updated') listeners.forEach(listener => listener(data));
      }
    }
  };
  Object.assign(globals, load('api-cache/portfolio.js', globals));
  globals.folderRename = load('utils/folderRename.js', globals);
  function page(file) {
    const def = load(file, globals);
    const vm = {
      ...def.data(), ...def.methods,
      setData(patch, done) { Object.assign(this, patch); done?.(); },
      $emit(name) { emitted.push(name); }
    };
    for (const [key, get] of Object.entries(def.computed || {})) Object.defineProperty(vm, key, { get });
    return { vm, def };
  }
  return {
    globals, writes, dialogs, emitted, notices, listeners, page,
    confirm: (confirm = true) => dialogs.pop().success({ confirm }),
    changeUser: user => { viewer = user; }
  };
}

async function messages() {
  const { page, writes, notices, dialogs, confirm } = runtime();
  const { vm, def } = page('pages-tools/messages/messages.vue');
  vm.markAllMessagesAsRead = vm.checkFollowStatus = () => {};
  vm.PAGE_SIZE = 3;
  const rows = ['a', 'b', 'c'].map(_id => ({ _id, isRead: true }));
  const init = def.onShow.call(vm);
  writes.shift().resolve({ messages: rows, unreadCount: 0 });
  await init;
  const remove = messageid => vm.deleteMessage(tap({ messageid }));
  remove('b');
  await confirm(false);
  assert.equal(writes.length, 0);
  remove('a');
  const first = confirm();
  remove('a');
  assert.equal(dialogs.length, 0);
  remove('b');
  const second = confirm();
  assert.deepEqual(ids(vm.visibleMessages), ['c']);
  assert.equal(vm.visibleMessages[0].sourceIndex, 2);
  vm.messages[2].isFollowing = true;
  vm.handleScrollToLower();
  assert.equal(writes.length, 2);
  writes[1].resolve({ success: true });
  await second;
  writes[0].reject(new Error('删除失败'));
  await first;
  assert.deepEqual(ids(vm.visibleMessages), ['a', 'c']);
  assert.equal(vm.visibleMessages[1].isFollowing, true);
  assert.deepEqual(notices, ['删除失败']);
  assert.equal(writes[2].data.skip, 2, '删除后按真实条数继续分页');
  writes[2].resolve({ messages: [{ _id: 'd', isRead: true }] });
  await drain();
  assert.deepEqual(ids(vm.visibleMessages), ['a', 'c', 'd']);
  vm.applyMessages(rows, 0, 0);
  assert.deepEqual(ids(vm.visibleMessages), ['a', 'c'], '迟到的响应不能恢复删除成功的行');
  vm.handleScrollToLower();
  remove('c');
  const duringPage = confirm();
  writes[4].resolve({ success: true });
  await duringPage;
  writes[3].resolve({ messages: [{ _id: 'e', isRead: true }] });
  await drain();
  assert.deepEqual(ids(vm.visibleMessages), ['a'], '旧偏移返回的分页数据应当舍弃');
  assert.equal(writes[5].data.skip, 1);
  writes[5].resolve({ messages: [{ _id: 'd', isRead: true }, { _id: 'e', isRead: true }] });
  await drain();
  assert.deepEqual(ids(vm.visibleMessages), ['a', 'd', 'e']);
}

async function drafts() {
  const { page, writes, notices, changeUser, confirm } = runtime();
  const { vm, def } = page('pages-content/draft-box/draft-box.vue');
  const response = { result: { success: true, drafts: [{ _id: 'a' }, { _id: 'b' }] } };
  def.onLoad?.call(vm);
  const init = def.onShow.call(vm);
  assert.equal(writes.length, 1, '首次打开只请求一次');
  writes.shift().resolve(response);
  await init;
  const remove = draftId => { vm.deleteDraft(tap({ draftId })); return confirm(); };
  const first = remove('a');
  assert.deepEqual(ids(vm.visibleDrafts), ['b']);
  assert.equal(vm.visibleDrafts[0].sourceIndex, 1);
  writes.shift().resolve({ result: { success: false, message: '保存中的草稿' } });
  await first;
  assert.deepEqual(ids(vm.visibleDrafts), ['a', 'b']);
  assert.deepEqual(notices, ['保存中的草稿']);
  const second = remove('b');
  const refresh = def.onShow.call(vm);
  writes.shift().resolve({ result: { success: true } });
  await second;
  writes.shift().resolve(response);
  await refresh;
  assert.deepEqual(ids(vm.visibleDrafts), ['a']);
  const late = remove('a');
  changeUser('other');
  const next = def.onShow.call(vm);
  writes[1].resolve(response);
  await next;
  writes[0].resolve({ result: { success: true } });
  await late;
  assert.deepEqual(ids(vm.visibleDrafts), ['a', 'b']);
}

async function rename(path) {
  const { page, writes, globals } = runtime();
  const { vm } = page(path);
  vm.folders = [{ _id: 'a', name: '原名', coverUrl: 'cloud://cover' }, { _id: 'b', name: '其他' }];
  vm.editFolderName(vm.folders[0]);
  vm.editingFolderName = '新名';
  const first = vm.saveFolderName();
  assert.equal(vm.folders[0].name, '新名');
  assert.equal(vm.showEditModal, false);
  assert.equal(writes[0].data.coverUrl, 'cloud://cover');
  vm.editFolderName(vm.folders[0]);
  assert.equal(vm.showEditModal, false, '同一项正在保存时不能重复操作');
  vm.editFolderName(vm.folders[1]);
  vm.editingFolderName = '保留';
  const second = vm.saveFolderName();
  vm.folders.reverse();
  vm.folders[1].itemCount = 10;
  writes[1].resolve({ success: true });
  await second;
  writes[0].reject(new Error('重名'));
  await first;
  assert.equal(vm.folders[0].name, '保留');
  assert.equal(vm.folders[1].name, '原名');
  assert.equal(vm.folders[1].itemCount, 10);
  assert.equal(globals.folderRename.currentName(vm, { _id: 'b', name: '旧值' }, 0).name, '保留');
}

async function portfolio() {
  const { page, writes, listeners, notices, confirm, globals } = runtime();
  const { vm: folders } = page('pages-content/portfolio/portfolio.vue');
  folders.folders = [{ _id: 'folder', itemCount: 1 }];
  let refreshes = 0;
  folders.loadFolders = () => refreshes++;
  listeners.push(event => folders.handlePortfolioUpdated(event));
  const { vm } = page('pages-content/portfolio-detail/portfolio-detail.vue');
  vm.folderId = 'folder';
  vm.isLoading = vm.hasMore = false;
  vm.postList = [{ _id: 'a', portfolioId: 'record' }];
  const reads = [];
  vm.callCloudFunction = name => {
    const task = deferred();
    reads.push({ ...task, name });
    return task.promise;
  };
  const open = vm.openAddModal();
  assert.deepEqual(reads.map(task => task.name), ['getPortfolioItems', 'getMyProfileData']);
  assert.equal(vm.myPostsLoading, true);
  const posts = ['a', 'b', 'c', 'd'].map(_id => ({ _id, content: '诗', isOriginal: true, isPoem: true }));
  reads[1].resolve({ result: { success: true, posts } });
  reads[0].resolve({ result: { postIds: ['d'] } });
  await open;
  assert.deepEqual(ids(vm.myPosts), ['b', 'c'], '已展示和未翻页的现有作品都不重复显示');
  vm.selectedPostIds = ['a', 'b', 'c'];
  const adding = vm.addToPortfolio();
  assert.equal(vm.showAddModal, false);
  assert.deepEqual(ids(vm.visiblePosts), ['b', 'c', 'a']);
  assert.equal(vm.visiblePosts[0].adding, true);
  assert.equal(folders.folders[0].itemCount, 3);
  const same = globals.changePortfolioItem({ folderId: 'folder', postId: 'b' });
  assert.equal(writes.length, 2, '重复添加共用一个请求');
  writes[0].resolve({ success: true, portfolioId: 'newRecord' });
  await same;
  assert.equal(refreshes, 0);
  writes[1].reject(new Error('添加失败'));
  await adding;
  assert.equal(refreshes, 1);
  assert.equal(folders.folders[0].postCount, 2);
  assert.deepEqual(ids(vm.visiblePosts), ['b', 'a']);
  assert.equal(vm.visiblePosts[0].portfolioId, 'newRecord');
  assert.equal(vm.visiblePosts[0].adding, false);
  assert.match(notices[0], /1 首/);
  const remove = portfolioid => { vm.onDeleteFromPortfolio(tap({ portfolioid })); return confirm(); };
  const first = remove('record');
  assert.deepEqual(ids(vm.visiblePosts), ['b']);
  assert.equal(folders.folders[0].itemCount, 1);
  assert.equal(writes[2].data.portfolioId, 'record');
  vm.visiblePosts[0].isExpanded = true;
  writes[2].reject(new Error('移除失败'));
  await first;
  assert.deepEqual(ids(vm.visiblePosts), ['b', 'a']);
  assert.equal(vm.visiblePosts[0].isExpanded, true);
  assert.equal(folders.folders[0].itemCount, 2);
  const second = remove('newRecord');
  writes[3].resolve({ success: true });
  await second;
  assert.deepEqual(ids(vm.visiblePosts), ['a']);
  assert.equal(folders.folders[0].itemCount, 1);
}

async function selector() {
  const { page, writes, emitted, listeners } = runtime();
  const { vm, def } = page('components/portfolio-selector/portfolio-selector.vue');
  listeners.push(event => vm.handlePortfolioUpdated(event));
  vm.showClone = true;
  vm.postId = 'post';
  vm.portfolios = [{ _id: 'folder', itemCount: 3 }];
  const select = () => vm.selectPortfolio(tap({ portfolioId: 'folder' }));
  const first = select();
  assert.equal(vm.showClone, false);
  assert.deepEqual(emitted, ['hide']);
  assert.equal(vm.portfolios[0].itemCount, 4);
  await select();
  assert.equal(writes.length, 1);
  def.watch.show.handler.call(vm, true, false);
  await select();
  assert.equal(writes.length, 1, '重新打开后重复添加不能再发起写入');
  assert.equal(vm.portfolios[0].itemCount, 4);
  writes[0].reject(new Error('已存在'));
  await first;
  assert.equal(vm.portfolios[0].itemCount, 3);
  vm.showClone = true;
  const second = select();
  writes[1].resolve({ success: true });
  await second;
  assert.deepEqual(emitted, ['hide', 'hide', 'hide', 'portfolioSuccess']);
}

(async () => {
  await messages();
  await drafts();
  await rename('pages-content/favorite-folders/favorite-folders.vue');
  await rename('pages-content/portfolio/portfolio.vue');
  await portfolio();
  await selector();
  console.log('消息、草稿、作品集及收藏夹乐观更新测试通过');
})().catch(error => { console.error(error); process.exitCode = 1; });
