const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { computed, ref, shallowRef } = require('vue');
const { load } = require('./test-splash-startup.cjs');

const root = path.resolve(__dirname, '..');
const classic = load('utils/likeIcon.js');
const iconDir = 'static/images/like-groups';

function checkMiniProgram() {
  const output = path.join(root, 'dist/build/mp-weixin');
  assert.ok(!fs.existsSync(path.join(output, iconDir)), '小程序不应打包新图片');
  for (const file of ['utils/postLikeIcon.js', 'pages/settings/settings.js', 'pages/settings/settings.wxml', 'pages/settings/settings.wxss']) {
    const text = fs.readFileSync(path.join(output, file), 'utf8');
    assert.doesNotMatch(text, /like-groups|postLikeIconMode|fertiliser|随机分组|like-style-preview|like-icon--grouped/, file);
  }
  for (const count of [0, 4, 8, 16]) {
    for (const liked of [false, true]) {
      assert.ok(fs.existsSync(path.join(output, classic.getLikeIcon(count, liked))));
    }
  }
  console.log('PASS 微信小程序只打包经典点赞图标，未包含分组逻辑和设置入口');
}

function runtime(storage, reader) {
  const app = { globalData: {} };
  let reads = 0;
  const uni = {
    getStorageSync(key) { reads++; return storage.get(key); },
    setStorageSync(key, value) { storage.set(key, value); }
  };
  const session = load('utils/app-state.js', { getApp: () => app, shallowRef, uni },
    ['getActiveAccountId', 'setUserSession', 'clearUserSession']);
  // 此处的存储计数只衡量图标偏好，初始账号直接注入内存。
  session.setUserSession({ _openid: reader }, reader, { writeStorage: false });
  const icons = load('utils/postLikeIcon.js', { ...classic, ...session, computed, ref, uni },
    ['getPostLikeIcon', 'getLikeIconMode', 'setLikeIconMode', 'likeIconStorageKey']);
  return { ...icons, ...session, uni, reads: () => reads };
}

function checkPreferences() {
  const storage = new Map();
  const api = runtime(storage, 'reader');
  const icon = api.getPostLikeIcon;
  const post = Object.freeze({ _id: 'poem', _openid: 'reader', votes: 3, isVoted: false, likeIcon: 'stale' });
  const visible = computed(() => icon(post).src);
  assert.equal(visible.value, '/static/images/seed.png');
  for (const votes of [0, 3, 4, 7, 8, 15, 16, 150]) {
    for (const isVoted of [false, true]) {
      const result = icon({ ...post, votes, isVoted });
      assert.equal(result.src, classic.getLikeIcon(votes, isVoted));
      assert.equal(result.variant, 'like-icon--' + path.basename(result.src, '.png'));
    }
  }
  assert.equal(storage.size, 0);
  assert.equal(api.setLikeIconMode('random'), true);
  const before = visible.value;
  assert.ok(before.startsWith('/' + iconDir + '/'));
  assert.equal(icon({ ...post, _openid: 'other', votes: 16 }).src, before);
  assert.equal(icon({ votes: 8 }, post._id).src, before);
  assert.equal(icon({ postId: post._id }).src, before);
  assert.equal(icon({ id: post._id }).src, before);
  assert.equal(icon(null).src, '/static/images/seed.png');

  const pairs = [
    [['fertiliser', 'fertiliser2'], ['pumpkin', 'pumpkin2', 'pumpkin3']],
    [['watering_pot', 'watering_pot2'], ['fig', 'flower', 'egg_flower']],
    [['caterpillar', 'caterpillar2', 'apple'], ['apple_core']],
    [['crowd', 'crowd2'], ['rocks', 'bottle_of_water']],
    [['pupa'], ['butterfly']],
    [['cheese', 'cheese2'], ['rat1', 'rat2', 'rat3']]
  ];
  const seen = new Set();
  for (let n = 0; n < 1000; n++) {
    const item = { ...post, _id: 'work-' + n };
    const left = icon(item);
    const right = icon({ ...item, votes: 4, isVoted: true });
    for (const side of [left, right]) {
      assert.equal(side.variant, 'like-icon--grouped');
      assert.equal(path.posix.dirname(side.src), '/' + iconDir);
      seen.add(path.basename(side.src));
    }
    const group = pairs.find(([names]) => names.includes(path.basename(left.src, '.png')));
    assert.ok(group && group[1].includes(path.basename(right.src, '.png')), left.src + ' → ' + right.src);
    assert.equal(icon({ ...item, votes: 30, isVoted: true }).src, right.src);
    assert.equal(icon({ ...item, votes: 29, isVoted: false }).src, left.src);
  }
  assert.equal(seen.size, 25);
  assert.deepEqual([...seen].sort(), fs.readdirSync(path.join(root, iconDir)).filter(name => name.endsWith('.png')).sort());
  assert.equal(api.reads(), 1, '滚动列表时不重复读偏好');
  assert.equal(storage.size, 1, '只持久化选项，不按作品写缓存');
  assert.equal(runtime(storage, 'reader').getPostLikeIcon(post).src, before);

  api.clearUserSession();
  assert.equal(visible.value, '/static/images/seed.png');
  api.setUserSession({ _openid: 'other' });
  assert.equal(visible.value, '/static/images/seed.png');
  api.setUserSession({ _openid: 'reader' });
  assert.equal(visible.value, before);
  assert.equal(api.setLikeIconMode('classic'), true);
  assert.equal(visible.value, '/static/images/seed.png');
  assert.equal(api.setLikeIconMode('random'), true);
  assert.equal(visible.value, before);
  api.uni.setStorageSync = () => { throw new Error('storage full'); };
  assert.equal(api.setLikeIconMode('classic'), false);
  assert.equal(visible.value, before);
  console.log('PASS 作品点赞图标：经典分级、25 张图、组内配对、即时切换、账号隔离、重启与保存失败');
}

if (process.argv.includes('--mp')) checkMiniProgram();
else checkPreferences();
