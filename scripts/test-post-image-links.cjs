const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const cloudSdk = require('wx-server-sdk');
const { memoryDb } = require('./helpers/posts-memory-db.cjs');
const root = path.resolve(__dirname, '..');
cloudSdk.init({ env: 'image-link-test' });
const command = cloudSdk.database().command;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const quiet = { log() {}, warn() {}, error() {} };
const sourceId = 'cloud://test/shared.png';

function backend(name) {
  let conversions = 0;
  const common = { _openid: 'author', auditStatus: 'approved', createTime: new Date(),
    imageUrls: [sourceId], originalImageUrls: [sourceId], authorAvatar: sourceId,
    authorSignature: sourceId, poemBgImage: sourceId, isOriginal: true, votes: 10, tags: ['test'] };
  const mem = memoryDb({ posts: [{ ...common, _id: 'poem', isPoem: true }, { ...common, _id: 'discussion', isDiscussion: true }],
    users: [{ _id: 'author-user', _openid: 'author', avatarUrl: sourceId, signatureUrl: sourceId, nickName: 'Author' }],
    follows: [{ _id: 'follow', followerId: 'viewer', followedId: 'author' }],
    votes_log: [], api_rate_limits: [] }, command);
  // This suite verifies media handling, not ranking/lookup (covered by the posts suites).
  // Supply the post-aggregation rows for endpoints whose lookups exceed memoryDb's operators.
  if (name !== 'getPostList' && name !== 'getFollowingPosts') {
    const collection = mem.db.collection.bind(mem.db);
    mem.db.collection = table => {
      const query = collection(table);
      query.aggregate = () => {
        const rows = table === 'posts' ? [{ ...common, _id: 'poem', isPoem: true, authorName: 'Author', userVote: [] }] : [];
        const aggregate = new Proxy({}, { get(_, method) {
          if (method === 'end') return async () => ({ list: structuredClone(rows) });
          return () => aggregate;
        } });
        return aggregate;
      };
      return query;
    };
  }
  const cloud = { init() {}, database: () => mem.db, getWXContext: () => ({ OPENID: 'viewer' }),
    async getTempFileURL({ fileList }) { conversions++; return { fileList: fileList.map(fileID => ({ fileID, status: 0, tempFileURL: 'https://server.example/image.png' })) }; } };
  const exports = {};
  const sourceFile = `functions/${name}/index.js`;
  const localRequire = createRequire(path.join(root, sourceFile));
  vm.runInNewContext(read(sourceFile), { exports, console: quiet, require(id) {
    if (id === 'wx-server-sdk') return cloud;
    if (id.includes('get-blocked-user-ids')) return async () => [];
    if (id === './_lib/posts') return require('../functions/_shared/posts');
    return localRequire(id);
  } }, { filename: name });
  return { run: exports.main, count: () => conversions };
}

function esModule(file, globals, names) {
  const source = read(file).replace(/^import .*;\r?$/gm, '').replace(/export /g, '');
  const context = { ...globals, console: quiet };
  vm.runInNewContext(source + `\nthis.api = { ${names.join(',')} };`, context, { filename: file });
  return context.api;
}

(async () => {
  const names = ['getPostList', 'getHotFeed', 'getFollowingPosts', 'getDiscussionPosts', 'getRecommendationFeed', 'searchPosts'];
  for (const name of names) {
    const b = backend(name);
    for (const rawImages of [undefined, true, false]) {
      const before = b.count();
      const result = await b.run({ limit: 10, ...(name === 'searchPosts' ? { keyword: 'test' } : {}), ...(rawImages === undefined ? {} : { rawImages }) }, {});
      assert.equal(result.success, true, `${name}: ${JSON.stringify(result)}`);
      assert.ok(result.posts.length, `${name} fixture reaches the image branch`);
      assert.equal(result.posts[0].authorAvatar, rawImages === true ? sourceId : 'https://server.example/image.png', name);
      assert.equal(b.count() > before, rawImages !== true, `${name}: raw mode skips server conversion; 1.7.0 remains compatible`);
    }
  }

  // Real file cache: concurrent endpoint responses share a batch, subsequent reads reuse links.
  const managerSource = read('cache/core/manager.js').replace(/export \{[^}]*\};?/g, '').replace('export default singleton;', 'this.manager = singleton;');
  const box = { console: quiet, setTimeout, clearTimeout }; vm.runInNewContext(managerSource, box);
  const fileSource = read('cache/core/file-url.js').replace(/^import .*;\r?$/gm, '').replace(/export \{[^}]*\};?/g, '').replace(/export default ([^;]+);/, 'this.urls = $1;');
  const { withTimeout } = esModule('utils/asyncTimeout.js', { setTimeout, clearTimeout }, ['withTimeout']);
  const fileBox = { cacheManager: box.manager, console: quiet, setTimeout, clearTimeout, withTimeout };
  vm.runInNewContext(fileSource, fileBox);
  const urls = fileBox.urls; urls.setBatchDelay(0);
  let batches = 0, generation = 1;
  urls.setResolver(async ids => { batches++; return Object.fromEntries(ids.map(id => [id, { url: `https://client.example/${generation}/${id.split('/').pop()}` }])); });
  const hydrate = esModule('cache/core/hydrate.js', { fileUrlCache: urls }, ['hydrateTempUrls', 'warmTempUrlsFromPosts']);
  const protocol = esModule('utils/cloudPostImages.js', hydrate, ['prepareCloudPostImages', 'resolveCloudPostImages']);
  const image = () => ({ imageUrls: [sourceId, 'https://public.example/a.png'], authorAvatar: sourceId, authorSignature: sourceId });
  const first = { result: { success: true, posts: [image()] } };
  const second = { result: { success: true, posts: [image()] } };
  await Promise.all([protocol.resolveCloudPostImages('getPostList', first), protocol.resolveCloudPostImages('getHotFeed', second)]);
  assert.equal(batches, 1);
  await hydrate.hydrateTempUrls(first.result.posts); assert.equal(batches, 1);
  const searchResponse = { result: { success: true, posts: [image()] } };
  await protocol.resolveCloudPostImages('searchPosts', searchResponse);
  assert.equal(searchResponse.result.posts[0].authorAvatar, 'https://client.example/1/shared.png');
  assert.equal(batches, 1, '搜索命中首页缓存后无需重新换链');
  assert.equal(first.result.posts[0].imageUrls[1], 'https://public.example/a.png');
  generation = 2; urls.invalidate(sourceId);
  const persisted = JSON.parse(JSON.stringify(first.result.posts));
  await hydrate.hydrateTempUrls(persisted);
  assert.equal(batches, 2);
  assert.equal(persisted[0].authorAvatar, 'https://client.example/2/shared.png', 'persisted/cloned posts retain source IDs for renewal');
  persisted[0].authorAvatar = 'https://new.example/avatar.png';
  await hydrate.hydrateTempUrls(persisted);
  assert.equal(persisted[0].authorAvatar, 'https://new.example/avatar.png', 'changed images never revert to saved sources');
  await hydrate.hydrateTempUrls([null, {}, undefined]);
  const request = {}; protocol.prepareCloudPostImages('getPostList', request); assert.equal(request.rawImages, true);
  const search = {}; protocol.prepareCloudPostImages('searchPosts', search); assert.equal(search.rawImages, true);
  const rollback = { rawImages: false }; protocol.prepareCloudPostImages('getPostList', rollback); assert.equal(rollback.rawImages, false);
  const unrelated = {}; protocol.prepareCloudPostImages('getFontFile', unrelated); assert.equal(unrelated.rawImages, undefined);
  const loginClientInfo = esModule('utils/loginClientInfo.js', {}, ['isLoginAuditRequest', 'collectLoginClientInfo']);
  const clientBox = { ...protocol, ...loginClientInfo, console: quiet, auth: { getOpenId: async () => 'viewer' },
    getCloudFunctionMethod: () => 'tcb', formatErrorForLog: error => error.message };
  const clientSource = read('utils/cloudCall.js').replace(/^import .*;\r?$/gm, '')
    .replace('export async function cloudCall', 'async function cloudCall').replace('export default', 'const helpers =');
  vm.runInNewContext(clientSource + '\nthis.call = cloudCall;', clientBox);
  let sent;
  const input = { limit: 10 };
  const response = await clientBox.call('getPostList', input, { context: { $tcb: { __skipAuth: true,
    async callFunction(options) { sent = options; return { result: { success: true, posts: [image()] } }; }
  } } });
  assert.equal(sent.data.rawImages, true);
  assert.equal(input.rawImages, undefined, 'caller input remains unchanged');
  assert.equal(response.result.posts[0].authorAvatar, 'https://client.example/2/shared.png', 'cloudCall resolves before passing data to pages');

  // Old profile snapshots may still contain cloud:// originals while thumbnails are HTTPS.
  const previews = [], toasts = [];
  const avatarSource = read('utils/defaultAvatar.js').replace(/^import .*;\r?$/gm, '').split('export {')[0];
  const resolvePreviewableStickerAvatarUrl = vm.runInNewContext(avatarSource + '\nresolvePreviewableStickerAvatarUrl;');
  const alternateCalls = [];
  let changeNetwork;
  const media = esModule('utils/mediaFallback.js', {
    ...esModule('functions/imageFallback/paths.mjs', {}, ['isPublicImageKey']),
    shallowReactive: require('vue').shallowReactive, setTimeout, clearTimeout, withTimeout,
    uni: { onNetworkStatusChange(fn) { changeNetwork = fn; } },
    async callCloudAndUnwrap(name, { keys }) {
      assert.equal(name, 'imageFallback');
      alternateCalls.push(Array.from(keys));
      return { urls: Object.fromEntries(keys.map(key => [key, 'https://backup.example/' + key])) };
    }
  }, ['mediaSource', 'retryMedia', 'mediaLoaded', 'previewSources']);
  const previewBox = { fileUrlCache: urls, resolvePreviewableStickerAvatarUrl, previewSources: media.previewSources, uni: {
    previewImage(options) { previews.push(options); return 'opened'; },
    showToast(options) { toasts.push(options.title); }
  } };
  const previewSource = read('utils/imagePreview.js').replace(/^import .*;\r?$/gm, '')
    .replace(/export \{[^}]*\};?/g, '').replace('export default {', 'const defaultExport = {');
  vm.runInNewContext(previewSource + '\nthis.preview = previewImage;', previewBox);
  const preview = previewBox.preview;
  assert.equal(preview(null), false);
  assert.equal(toasts.length, 1);
  assert.equal(preview(null, { fallbackToast: false }), false);
  assert.equal(toasts.length, 1);
  const publicUrls = ['https://public.example/photo.png', '/local/photo.png'];
  assert.equal(preview({ current: publicUrls[1], urls: publicUrls }), 'opened', 'HTTPS/local previews remain synchronous');
  assert.deepEqual(Array.from(previews.pop().urls), publicUrls);

  const original = 'cloud://test/original.png';
  const oldSnapshot = JSON.parse(JSON.stringify({ current: original, urls: [original, publicUrls[0]] }));
  const beforePreview = batches;
  const opening = preview(oldSnapshot);
  assert.equal(previews.length, 0, 'wait for original URL resolution before opening the gallery');
  assert.equal(await opening, 'opened');
  const resolvedPreview = previews.pop();
  assert.equal(resolvedPreview.current, 'https://client.example/2/original.png');
  assert.deepEqual(Array.from(resolvedPreview.urls), ['https://client.example/2/original.png', publicUrls[0]]);
  assert.equal(oldSnapshot.urls[0], original, 'preview does not mutate saved snapshots');
  assert.equal(batches, beforePreview + 1);
  await preview(oldSnapshot); previews.pop();
  assert.equal(batches, beforePreview + 1, 'repeated previews reuse the unified URL cache');

  const missing = 'cloud://test/missing.png';
  urls.setResolver(async () => ({}));
  assert.equal(await preview({ current: missing, urls: [missing] }), false);
  assert.equal(previews.length, 0, 'unresolved cloud IDs must not reach the gallery');
  urls.setResolver(async ids => Object.fromEntries(ids.map(id => [id, { url: 'https://retry.example/original.png' }])));
  await preview({ current: missing, urls: [missing] });
  assert.equal(previews.pop().current, 'https://retry.example/original.png', 'failed URL lookup can retry');

  const componentBox = { console: quiet, PoemCreationMeta: {}, PoemRichText: {} };
  const componentSource = read('components/PostItem.vue').match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/^import .*;\r?$/gm, '').replace('export default', 'this.component =');
  vm.runInNewContext(componentSource, componentBox);
  const emitted = [];
  const item = { imageUrls: ['https://thumb.example/1.png', 'https://thumb.example/2.png'],
    originalImageUrls: ['cloud://test/first-original.png', original] };
  const ctx = { item, multiSwipeMoved: false, lastMultiSwipeAt: 0, shouldSuppressMultiTap: componentBox.component.methods.shouldSuppressMultiTap,
    $emit: (name, payload) => emitted.push({ name, payload }) };
  componentBox.component.methods.onPreviewImageMulti.call(ctx, { currentTarget: { dataset: { src: item.imageUrls[1], imgindex: 1 } } });
  assert.equal(emitted[0].name, 'preview-image');
  assert.equal(emitted[0].payload.src, original, 'tapping the second thumbnail selects its original');
  await preview({ current: emitted[0].payload.src, urls: emitted[0].payload.urls });
  assert.equal(previews.pop().current, 'https://client.example/2/original.png');
  ctx.item = { imageUrls: [publicUrls[0]], originalImageUrls: [] };
  componentBox.component.methods.onPreviewImage.call(ctx, {});
  assert.deepEqual(Array.from(emitted[1].payload.urls), [publicUrls[0]], 'empty originals fall back to display images');
  const bucket = '636c-cloud1-5gb0pbyl400845f5-1378788263';
  const cdn = 'https://' + bucket + '.tcb.qcloud.la/';
  const avatar = cdn + 'user_avatars/example.jpg';
  const cloudAvatar = 'cloud://cloud1-5gb0pbyl400845f5.' + bucket + '/user_avatars/example.jpg';
  const thumb = cdn + 'post_images/photo_compressed.jpg';
  assert.equal(media.mediaSource(cloudAvatar, 'avatar'), avatar);
  assert.equal(media.mediaSource(thumb), thumb);
  assert.equal(alternateCalls.length, 0);
  const retry = Promise.all([media.retryMedia(avatar), media.retryMedia(cloudAvatar), media.retryMedia(thumb)]);
  assert.equal(media.mediaSource(avatar, 'avatar'), '/static/images/avatar.png');
  assert.equal(media.mediaSource(thumb), '/static/images/post-placeholder.svg');
  await retry;
  media.mediaLoaded(avatar);
  media.mediaLoaded(thumb);
  assert.deepEqual(alternateCalls, [['user_avatars/example.jpg', 'post_images/photo_compressed.jpg']]);
  assert.equal(media.mediaSource(avatar, 'avatar'), 'https://backup.example/user_avatars/example.jpg');
  const originalUrl = cdn + 'post_images/photo_original.jpg';
  await preview({ current: originalUrl, urls: [publicUrls[0], originalUrl] });
  assert.equal(previews.pop().current, 'https://backup.example/post_images/photo_original.jpg');
  assert.equal(media.mediaSource('https://other.example/user_avatars/example.jpg'), 'https://other.example/user_avatars/example.jpg');
  changeNetwork({ isConnected: false });
  console.log('[test-post-image-links] PASS: six real endpoints, 1.7.0 HTTPS compatibility, raw opt-in, shared batches, reuse, renewal, cached profile original previews, lookup retry and clicked-image selection');
})().catch(error => { console.error(error); process.exitCode = 1; });
