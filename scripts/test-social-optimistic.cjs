const assert = require('node:assert/strict');
const { computed, shallowReactive } = require('vue');
const { load, deferred, drain } = require('./test-splash-startup.cjs');

let viewer = 'a';
const listeners = new Set(), requests = [], notices = [];
const uni = {
  $on(name, fn) { assert.equal(name, 'follow-changed'); listeners.add(fn); },
  $off(name, fn) { listeners.delete(fn); },
  $emit(name, value) { listeners.forEach(fn => fn(value)); },
  showToast({ title }) { notices.push(title); }
};
const getOpenid = () => viewer;
const cacheManager = load('cache/core/manager.js', { uni });
const { createCachedBatchReader } = load('cache/core/batch-reader.js', {}, ['createCachedBatchReader']);
const followCache = load('cache/stores/follow.js', {
  uni, cacheManager, createCachedBatchReader, getOpenid,
  cloudCall(name, data, options) {
    const task = deferred();
    requests.push({ ...task, name, data, options });
    return task.promise;
  }
});
const interaction = load('mixins/followInteraction.js', { uni, getActiveAccountId: getOpenid, followCache, getCurrentPages: () => ['detail'] });
function mount(options) {
  const page = { ...interaction.methods,
    showFollowButton: true, isFollowing: false, isFollowedByAuthor: true, isMutualFollow: false,
    followStatusToken: 0, followCountsToken: 0, setData(data) { Object.assign(this, data); }, ...options
  };
  interaction.onLoad.call(page);
  return page;
}

async function follow() {
  const detail = mount({ post: { _openid: 'author' } });
  const author = mount({ targetUserId: 'author', followerCount: 5, fetchFollowCounts() {} });
  const list = load('mixins/follow-list.js', { followInteraction: interaction, followCache, getOpenid });
  const fans = mount({ ...list.data(), ...list.methods, currentTab: 'followers', followers: [{ _openid: 'author' }] });
  const inbox = load('pages-tools/messages/messages.vue', { followInteraction: interaction, followCache, getMessageViewer: getOpenid });
  const messages = mount({ ...inbox.methods, _messageViewer: 'a', messages: [
    { type: 'follow', fromUserId: 'author' }, { type: 'follow', fromUserId: 'other' }, { type: 'follow', fromUserId: 'author' }
  ] });
  const pendingRead = followCache.getFollowStatus('a', 'author');
  await drain();
  const following = fans.onToggleFollow({ openid: 'author' });
  assert.equal(requests[1].data.action, 'toggleFollow');
  assert.equal(requests[1].options.requireAuth, true);
  assert.equal(detail.isMutualFollow, true);
  assert.equal(author.followerCount, 6);
  assert.equal(fans.followers[0].isMutual, true);
  assert.deepEqual(messages.messages.map(item => !!item.isFollowing), [true, false, true]);
  detail.onFollowTap();
  fans.onToggleFollow({ openid: 'author' });
  assert.equal(requests.length, 2, 'one pending toggle across all pages');
  requests[1].resolve({ result: { success: true, isFollowing: true } });
  await following;
  requests[0].resolve({ result: { success: true, isFollowing: false, isFollower: true } });
  assert.equal((await pendingRead).isFollowing, true, 'slow reads cannot undo a newer confirmation');
  assert.equal(detail.followPending, false);
  assert.equal(author.isMutualFollow, true);
  assert.equal(author.followerCount, 6, 'no double count on confirmation');

  fans.currentTab = 'following';
  fans.followings = [{ _openid: 'author', isMutual: true }, { _openid: 'other' }];
  const unfollow = author.onFollowTap();
  assert.equal(author.followerCount, 5);
  assert.equal(detail.isFollowing, false);
  assert.deepEqual(messages.messages.map(item => !!item.isFollowing), [false, false, false]);
  assert.equal(list.computed.visibleFollowings.call(fans).length, 1);
  assert.equal((await followCache.getFollowStatus('a', 'author')).isFollowing, false, 'newly opened page sees pending toggle');
  requests.at(-1).reject(new Error('offline'));
  await unfollow;
  assert.equal(author.followerCount, 6);
  assert.equal(detail.isFollowing, true);
  assert.equal(list.computed.visibleFollowings.call(fans).length, 2);
  assert.equal(notices.length, 1);

  const oldFeed = deferred();
  let reads = 0;
  const poems = load('api-cache/poems.js', { getOpenid, cacheManager, setTimeout, clearTimeout, buildCacheKey: () => 'following-page',
    cloudCall: () => ++reads === 1 ? oldFeed.promise : { result: { success: true, posts: [] } }
  });
  const staleFeed = poems.getFollowingPoems({ forceRefresh: true });
  await drain();
  const retry = detail.onFollowTap();
  requests.at(-1).resolve({ result: { success: true, isFollowing: false } });
  await retry;
  oldFeed.resolve({ result: { success: true, posts: [{ _id: 'old', _openid: 'author' }] } });
  assert.equal((await staleFeed).posts.length, 0);
  assert.equal((await poems.getFollowingPoems()).posts.length, 0, 'stale forced refresh cannot restore an unfollowed author');
  assert.equal(reads, 2);
  assert.equal(fans.followings.length, 1);
  assert.equal(fans.followings[0]._openid, 'other');
  assert.equal(fans.followers[0].isMutual, false);
  assert.equal(detail.isFollowedByAuthor, true);
  const failed = messages.followBack({ currentTarget: { dataset: { userId: 'author' } } });
  assert.equal(detail.isMutualFollow, true);
  requests.at(-1).resolve({ result: { success: false } });
  await failed;
  assert.equal(detail.isFollowing, false);
  const old = detail.onFollowTap();
  viewer = 'b';
  const other = mount({ post: { _openid: 'author' } });
  assert.equal(followCache.pendingStatus('b', 'author'), null);
  requests.at(-1).resolve({ result: { success: true, isFollowing: true } });
  await old;
  assert.equal(other.isFollowing, false);
  assert.equal(notices.length, 2, 'old session must stay silent');
  for (const page of [other, detail, author, fans, messages]) interaction.onUnload.call(page);
  assert.equal(listeners.size, 0);
}

async function favorite() {
  const state = load('cache/favorites.js', { cacheManager, getOpenid, getActiveAccountId: getOpenid }, [
    'captureFavoriteSession', 'knownFavoriteIds', 'rememberFavoriteRows', 'invalidateFavoriteCaches'
  ]);
  const { beginFavoriteChange, visibleFavoriteRows, favoriteActive } = load('utils/favoriteInteraction.js',
    { ...state, shallowReactive }, ['beginFavoriteChange', 'visibleFavoriteRows', 'favoriteActive']);
  const first = { postId: 'poem', folderId: 'one', favoriteId: 'first' };
  const second = { postId: 'poem', folderId: 'two', favoriteId: 'second' };
  const rows = [first, second];
  const visible = computed(() => visibleFavoriteRows(rows));
  const marked = computed(() => favoriteActive('poem'));
  assert.equal(marked.value, false);
  const writes = [];
  const folder = load('components/folder-selector/folder-selector.vue', {
    uni, beginFavoriteChange, addFavorite() {
      const request = deferred();
      writes.push(request);
      return request.promise;
    }
  });
  const vm = { ...folder.methods, postId: 'poem', showClone: true, $requireOpenid: getOpenid, $emit(name) { assert.equal(name, 'hide'); } };
  const tap = () => vm.selectFolder({ currentTarget: { dataset: { folderId: 'one' } } });
  const add = tap();
  assert.equal(vm.showClone, false);
  assert.equal(marked.value, true);
  tap();
  assert.equal(writes.length, 1);
  assert.equal(beginFavoriteChange('add', first), null);
  writes[0].reject(new Error('离线'));
  await add;
  assert.equal(marked.value, false);
  assert.equal(notices.at(-1), '离线');

  vm.showClone = true;
  const retry = tap();
  state.invalidateFavoriteCaches({ ...first, kind: 'added', userId: viewer });
  writes[1].resolve({ success: true });
  await retry;
  assert.equal(marked.value, true);
  state.rememberFavoriteRows([second]);
  const remove1 = beginFavoriteChange('remove', first);
  assert.equal(beginFavoriteChange('remove', first), null);
  assert.deepEqual(visible.value, [second]);
  assert.equal(marked.value, true, 'same post in another folder remains marked');
  const remove2 = beginFavoriteChange('remove', second);
  assert.equal(marked.value, false);
  assert.equal(visible.value.length, 0);
  state.invalidateFavoriteCaches({ ...second, kind: 'removed', userId: viewer });
  rows.splice(1, 1);
  remove2.finish();
  remove1.finish();
  assert.deepEqual(visible.value, [first], 'rollback cannot resurrect a different confirmed removal');
  assert.equal(marked.value, true);
  const old = beginFavoriteChange('remove', first);
  cacheManager.namespace('favorites:state').clear();
  const current = beginFavoriteChange('remove', first);
  old.finish();
  assert.equal(visible.value.length, 0, 'old session cannot clear a new operation');
  current.finish();
  viewer = 'c';
  assert.equal(favoriteActive('poem'), false);
}

(async () => {
  await follow();
  await favorite();
  console.log('[social] PASS: pending state, cross-page synchronization, duplicate taps, stale reads, account switches, multiple folders, rollback and retry');
})().catch(error => { console.error(error); process.exitCode = 1; });
