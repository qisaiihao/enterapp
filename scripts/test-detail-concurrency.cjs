const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloud = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');

cloud.init({ env: 'detail-concurrency-test' });
const filename = path.resolve(__dirname, '../functions/getPostDetail/index.js');
const localRequire = createRequire(filename);
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
  const image = 'cloud://cover';
  const mem = memoryDb({
    posts: [
      { _id: 'old', _openid: 'owner', isPoem: true, content: '正文', imageUrl: image },
      { _id: 'hidden', _openid: 'owner', isHidden: true },
      { _id: 'removed', _openid: 'owner', isDeleted: true },
      { _id: 'anonymous', schemaVersion: 2, publishMode: 'poem', isAnonymous: true,
        _openid: '123456', realAuthorOpenid: 'owner', commentCount: 0 }
    ],
    users: [{ _openid: 'owner', nickName: 'name', avatarUrl: image }],
    votes_log: [{ _id: 'v', _openid: 'viewer', postId: 'old', type: 'post' }],
    comments: [{ _id: 'c', postId: 'old' }]
  }, cloud.database().command);

  const waits = new Map();
  const collection = mem.db.collection;
  // 暂停真实内存查询的结果交付，避免以机器时间判断两个查询是否重叠。
  mem.db.collection = name => {
    function intercept(query) {
      for (const method of ['doc', 'where', 'field', 'limit']) {
        const original = query[method];
        query[method] = (...args) => intercept(original(...args));
      }
      for (const method of ['get', 'count']) {
        const original = query[method];
        query[method] = async () => {
          const result = await original();
          if (waits.has(name)) await waits.get(name)();
          return result;
        };
      }
      return query;
    }
    return intercept(collection(name));
  };

  const batches = [];
  const sdk = {
    init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: 'viewer' }),
    async getTempFileURL({ fileList }) {
      batches.push([...fileList]);
      return { fileList: fileList.map(fileID => ({ fileID, status: 0, tempFileURL: 'https://example.org/cover' })) };
    }
  };
  const sandbox = {
    exports: {}, Buffer, console: { error() {}, warn() {}, log() {} },
    require: id => id === 'wx-server-sdk' ? sdk : localRequire(id)
  };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), sandbox, { filename });
  return {
    ...mem, batches,
    load: postId => sandbox.exports.main({ postId }),
    failImages() {
      sdk.getTempFileURL = async () => { throw new Error('file service unavailable'); };
    },
    failPostRead(message) {
      waits.set('posts', () => { throw new Error(message); });
    },
    pause(name) {
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      waits.set(name, () => pending);
      return release;
    }
  };
}

async function main() {
  const f = fixture();
  const releaseAuthor = f.pause('users');
  const releaseVote = f.pause('votes_log');
  const releaseCount = f.pause('comments');
  const detail = f.load('old');
  await tick();
  assert.deepEqual(f.calls.map(c => c.name).sort(), ['comments', 'posts', 'users', 'votes_log']);
  assert.equal(f.batches.length, 0);
  releaseAuthor();
  await tick();
  assert.deepEqual(f.batches, [['cloud://cover']], '换链不等点赞和计数，同一文件只处理一次');
  releaseCount();
  await tick();
  assert.equal(f.tables.posts[0].commentCount, 1, '旧帖计数独立补齐');
  releaseVote();
  const result = await detail;
  assert.equal(result.commentCount, 1);
  assert.equal(result.post.authorName, 'name');
  assert.equal(result.post.isVoted, true);
  assert.equal(result.post.isAuthor, false);
  for (const url of [result.post.authorAvatar, result.post.poemBgImage, result.post.imageUrl,
    ...result.post.imageUrls, ...result.post.originalImageUrls]) assert.equal(url, 'https://example.org/cover');

  f.calls.length = 0;
  const anonymous = await f.load('anonymous');
  assert.equal(anonymous.post.isAnonymous, true);
  assert.equal(anonymous.post.realAuthorOpenid, undefined);
  assert.deepEqual(f.calls.map(c => c.name), ['posts', 'votes_log']);
  f.calls.length = 0;
  assert.equal((await f.load('hidden')).code, 'POST_HIDDEN');
  assert.equal((await f.load('deleted')).code, 'POST_NOT_FOUND');
  assert.equal((await f.load('removed')).code, 'POST_NOT_FOUND');
  assert.deepEqual(f.calls.map(c => c.name), ['posts', 'posts', 'posts']);

  f.failPostRead('document with _id deleted does not exist');
  assert.equal((await f.load('deleted')).code, 'POST_NOT_FOUND');
  f.failPostRead('network error');
  const failed = await f.load('deleted');
  assert.equal(failed.success, false);
  assert.notEqual(failed.code, 'POST_NOT_FOUND');

  const race = fixture();
  const release = race.pause('comments');
  const concurrent = race.load('old');
  await tick();
  race.tables.posts[0].commentCount = 2;
  release();
  assert.equal((await concurrent).success, true);
  assert.equal(race.tables.posts[0].commentCount, 2, '不能用旧统计覆盖新的评论计数');
  race.failImages();
  const offlineImages = await race.load('old');
  assert.equal(offlineImages.post.content, '正文');
  assert.equal(offlineImages.post.imageUrl, 'cloud://cover');
  console.log('Post detail parallel reads, legacy images, comment counts, visibility and missing documents passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
