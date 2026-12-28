const assert = require('node:assert/strict');
const { load, deferred, drain, fakeTime } = require('./test-splash-startup.cjs');

function fixture() {
  let actor = 'poet';
  const storage = new Map(), sent = [], uploads = [], released = [], created = [];
  const clock = fakeTime();
  const { withTimeout } = load('utils/asyncTimeout.js', clock.globals, ['withTimeout']);
  const uni = {
    getStorageSync(key) { return structuredClone(storage.get(key)); },
    setStorageSync(key, value) { storage.set(key, structuredClone(value)); },
    $emit() {}
  };
  function start(overrides = {}) {
    return load('utils/poemOutbox.js', {
      uni, withTimeout, getOpenid: () => actor,
      persistFile: async path => 'saved:' + path,
      removeFile: async key => released.push(key),
      resolveFile: async key => key,
      emitPostCreated: user => created.push(user),
      uploadFileCompat(options) {
        const request = deferred();
        uploads.push({ ...request, options });
        return request.promise;
      },
      contentAudit(payload) {
        const request = deferred();
        sent.push({ ...request, payload });
        return request.promise;
      },
      ...overrides
    }, ['queuePoem', 'poemOutboxRows', 'retryPoem', 'dismissPoem', 'savedPoemText']);
  }
  return { start, clock, storage, sent, uploads, released, created, uni, switchUser: user => { actor = user; } };
}
const poem = { title: '小雨', content: '落在手心', publishMode: 'poem', isOriginal: true, isPoem: true };
const images = [{ compressedPath: 'a.jpg', originalPath: 'b.jpg', needCompression: true }];

async function main() {
  const f = fixture();
  const queue = f.start();
  const payload = { ...poem, tags: ['雨'] };
  const id = await queue.queuePoem(payload, images, 'poem1:0');
  payload.tags[0] = '已改';
  assert.equal(queue.poemOutboxRows()[0].state, 'uploading');
  assert.equal(await queue.queuePoem(payload, images, 'poem1:0'), id);
  assert.equal(f.sent.length, 0);
  assert.equal(f.uploads.length, 1);
  const progress = () => queue.poemOutboxRows()[0].progress;
  assert.equal(progress(), 5);
  const saved = structuredClone(f.storage);
  f.uploads[0].options.onProgress(50);
  assert.equal(progress(), 25);
  f.uploads[0].options.onProgress(20);
  assert.equal(progress(), 25, '乱序进度不能倒退');
  assert.deepEqual(f.storage, saved, '进度变化不反复写入作品');
  f.uploads[0].resolve({ fileID: 'cloud://preview' });
  await drain();
  assert.equal(progress(), 45);
  f.uploads[1].options.onProgress(50);
  assert.equal(progress(), 65);
  f.uploads[1].resolve({ fileID: 'cloud://original' });
  await drain();
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].payload.tags[0], '雨');
  assert.equal(f.sent[0].payload.fileIDs[0], 'cloud://preview');
  assert.equal(f.sent[0].payload.originalFileIDs[0], 'cloud://original');
  assert.equal(queue.poemOutboxRows()[0].state, 'publishing');
  assert.equal(progress(), 85);
  assert.equal(f.created.length, 0, '审核前不广播或当作已发布');
  const reopened = f.start();
  assert.equal(reopened.savedPoemText(id), '小雨\n\n落在手心');
  assert.equal(reopened.poemOutboxRows()[0].state, 'failed', '进程中断后保留任务，不盲目重发');
  f.sent[0].reject(new Error('网络超时'));
  await drain();
  const retry = reopened.retryPoem(id);
  reopened.retryPoem(id);
  assert.equal(f.sent.length, 2);
  assert.equal(f.sent[1].payload.poemRequestId, f.sent[0].payload.poemRequestId);
  assert.equal(f.uploads.length, 2, '写库重试无需重复上传');
  f.sent[1].resolve({ success: true, postId: 'confirmed' });
  await retry;
  assert.deepEqual(f.created, ['poet']);
  assert.deepEqual(f.released, ['saved:a.jpg', 'saved:b.jpg']);
  assert.equal(reopened.poemOutboxRows()[0].postId, 'confirmed');
  assert.equal(reopened.poemOutboxRows()[0].progress, 100);
  assert.equal(f.start().poemOutboxRows().length, 0);

  await reopened.queuePoem(poem, [], 'poem2:1');
  assert.equal(reopened.poemOutboxRows()[0].progress, 50);
  f.sent[2].reject({ result: { reviewQueued: true } });
  await drain();
  assert.equal(reopened.poemOutboxRows()[0].state, 'review');
  assert.equal(reopened.poemOutboxRows()[0].progress, null, '转人工不显示已发布进度');
  assert.equal(f.created.length, 1);
  const third = await reopened.queuePoem(poem, images, 'poem3:1');
  await drain();
  f.switchUser('other');
  assert.equal(reopened.savedPoemText(third), '', '禁止复制其他账号的投稿');
  f.uploads[2].resolve({ fileID: 'cloud://preview' });
  await drain();
  assert.equal(f.sent.length, 3);
  assert.equal(reopened.poemOutboxRows().length, 0);
  await reopened.retryPoem(third);
  assert.equal(f.sent.length, 3);
  f.switchUser('poet');
  assert.equal(reopened.poemOutboxRows()[0].state, 'failed');
  await reopened.dismissPoem(third);
  assert.equal(reopened.poemOutboxRows().some(entry => entry.id === third), false);
  f.uni.setStorageSync = () => { throw new Error('quota'); };
  await assert.rejects(reopened.queuePoem(poem, [], 'poem4:1'), /quota/);
  f.uni.setStorageSync = () => {};
  await assert.rejects(reopened.queuePoem(poem, [], 'poem4:1'), /保存发布记录失败/);
  assert.equal(f.sent.length, 3, '落盘失败不得发布');
  await wechatFileFailure();
  await stalePreview();
  await timeouts();
  console.log('PASS 诗歌后台发布、原图、断网重启、并发防重、人工复核和账号隔离');
}

async function timeouts() {
  const f = fixture(), queue = f.start();
  const id = await queue.queuePoem({ ...poem, isAnonymous: true, realAuthorOpenid: 'poet' }, images, 'timeout');
  await drain();
  f.uploads[0].resolve({ fileID: 'cloud://small' });
  await drain();
  await f.clock.tick(120001);
  const row = () => queue.poemOutboxRows()[0];
  assert.equal(row().state, 'failed');
  assert.match(row().message, /超时/);
  assert.equal(row().realAuthorOpenid, undefined);
  const retry = queue.retryPoem(id);
  await drain();
  assert.equal(row().progress, 45, '从已经完成的缩略图之后继续');
  f.uploads[1].options.onProgress(98);
  f.uploads[1].resolve({ fileID: 'cloud://stale' });
  await drain();
  assert.equal(row().progress, 45, '上一次上传超时后的回调不能覆盖重试');
  assert.equal(f.sent.length, 0);
  f.uploads[2].resolve({ fileID: 'cloud://large' });
  await drain();
  await f.clock.tick(90001);
  await retry;
  assert.equal(row().state, 'failed');
  const done = queue.retryPoem(id);
  assert.equal(f.sent[1].payload.poemRequestId, f.sent[0].payload.poemRequestId);
  f.sent[1].resolve({ success: true, postId: 'published' });
  await done;
  assert.equal(row().progress, 100);
}

async function wechatFileFailure() {
  const f = fixture(), removed = [];
  const wx = { env: { USER_DATA_PATH: 'wxfile://usr' }, getFileSystemManager: () => ({
    copyFile({ srcPath, success, fail }) {
      if (srcPath === 'b.jpg') fail(new Error('quota'));
      else success();
    },
    unlink({ filePath, complete }) { removed.push(filePath); complete(); }
  }) };
  const queue = f.start({ wx });
  await assert.rejects(queue.queuePoem(poem, images, 'wechat'), /quota/);
  assert.equal(removed.length, 1);
  assert.ok(removed[0].startsWith('wxfile://usr/poem-'), '只移除本次生成的副本');
  assert.equal(queue.poemOutboxRows().length, 0);
  assert.equal(f.sent.length, 0);
}

async function stalePreview() {
  for (const leavePage of [true, false]) {
    const response = deferred();
    let actor = 'poet', page = {}, submitted = false;
    const preview = load('pages-publish/preview/preview.vue', {
      getActiveAccountId: () => actor, getCurrentPages: () => [page],
      uni: { showLoading() {}, hideLoading() {} },
      checkDuplicatePoemApi: () => response.promise
    });
    const vm = { ...preview.methods, shouldConfirmNewPoet: () => false, submitToDatabase() { submitted = true; } };
    const checking = vm.executePublish({ ...poem, isOriginal: false, author: '作者' });
    await drain();
    if (leavePage) page = {};
    else actor = 'other';
    response.resolve({ isDuplicate: false });
    await checking;
    assert.equal(submitted, false, '查重期间切换页面或账号不得继续提交');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
