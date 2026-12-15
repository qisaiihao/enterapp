const assert = require('node:assert/strict');
const { reactive, effectScope, watch, nextTick } = require('vue');
const { load, fakeTime } = require('./test-splash-startup.cjs');

async function checkVisibility(page) {
  const clock = fakeTime();
  const observers = [], batches = [];
  const globals = {
    ...clock.globals,
    ORIGINAL_POEMS_PAGE_SIZE: 10,
    uni: {
      createIntersectionObserver(vm, options) {
        assert.equal(options.observeAll, true);
        const observer = {
          relativeToViewport() { return this; },
          observe(selector, callback) {
            assert.equal(selector, '.comment-preview-card');
            this.show = (index, ratio = 1) => callback({ dataset: { index: String(index) }, intersectionRatio: ratio });
          },
          disconnect() { this.closed = true; }
        };
        observers.push(observer);
        return observer;
      }
    },
    prefetchVisibleComments: async posts => batches.push(Array.from(posts, p => p._id))
  };
  const helper = load('utils/visibleCommentPreviews.js', globals, ['watchVisibleCommentPreviews']);
  const component = load(page, { ...globals, ...helper });
  const square = page.startsWith('pages/');
  const active = square ? 'feedVisible' : 'previewActive';
  const list = square ? 'postList' : 'posts';
  const vm = reactive({ $nextTick: nextTick, $watch: watch, [active]: false, [list]: [{ _id: 'empty', commentCount: 0 }] });
  const scope = effectScope();
  scope.run(() => component.mounted.call(vm));
  await clock.tick(1000);
  assert.equal(observers.length, 0);
  vm[active] = true;
  await clock.tick(1000);
  assert.equal(observers.length, 0, '无评论的列表不注册观察器');
  const a = { _id: 'one', commentCount: 2 }, b = { _id: 'two', commentCount: 1 };
  vm[list].push(a, b);
  await clock.tick(0);
  const first = observers[0];
  first.show(0);
  first.show(1);
  first.show(2, 0.01);
  await clock.tick(300);
  first.show(1, 0);
  await clock.tick(1000);
  assert.equal(batches.length, 0, '零评论、快速滑过及仅露边缘的帖子都不预取');
  first.show(1);
  first.show(2);
  await clock.tick(549);
  assert.equal(batches.length, 0);
  await clock.tick(1);
  assert.deepEqual(batches, [['one', 'two']], '稳定可见的卡片合并成一次预取');
  vm[list] = [b, a];
  await clock.tick(0);
  assert.equal(first.closed, true);
  first.show(2, 0);
  observers[1].show(1);
  await clock.tick(100);
  if (square) component.onHide.call(vm);
  else vm[active] = false;
  await clock.tick(1000);
  assert.equal(observers[1].closed, true);
  assert.equal(batches.length, 1, '切页前已排队的任务和旧观察器回调均失效');
  vm[active] = true;
  await clock.tick(0);
  observers[2].show(0);
  await clock.tick(550);
  assert.deepEqual(batches[1], ['two'], '回到页面按新顺序取卡片');
  observers[2].show(1);
  scope.stop();
  assert.equal(observers[2].closed, true);
  assert.equal(clock.pending(), 0, '卸载同时清理停留计时器');
}

function checkNavigation() {
  const calls = [];
  const globals = {
    ORIGINAL_POEMS_PAGE_SIZE: 10,
    stagePostPreview: post => calls.push(['stage', post._id]),
    navigateToPostDetail: id => calls.push(['route', id])
  };
  const post = load('components/PostItem.vue', globals);
  const card = { ...post.methods, previewEnabled: true, item: { _id: 'one' },
    $emit: (name, data) => calls.push([name, data.postId]) };
  card.stageDetailPreview();
  card.onCommentClick();
  card.previewEnabled = false;
  card.stageDetailPreview();
  assert.deepEqual(calls, [['stage', 'one'], ['stage', 'one'], ['comment-click', 'one']]);

  const square = load('pages/poem-square/poem-square.vue', globals);
  const context = { postList: [card.item] };
  square.methods.openPoemDetail.call(context, { index: 0, postId: 'one' });
  square.methods.openPoemDetail.call(context, { index: 0, postId: 'different' });
  assert.deepEqual(calls.slice(3), [['stage', 'one'], ['route', 'one'], ['route', 'different']],
    '评论和长按跳转前同步预填，迟到事件不能读取同位置的其他帖子');
}

(async () => {
  checkNavigation();
  await checkVisibility('components/FeedList.vue');
  await checkVisibility('pages/poem-square/poem-square.vue');
  console.log('PASS feed detail staging, visible dwell, batching, reordering and cleanup');
})().catch(error => { console.error(error); process.exitCode = 1; });
