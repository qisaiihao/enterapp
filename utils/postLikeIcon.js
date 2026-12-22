import { getLikeIcon } from './likeIcon.js';

// #ifdef H5 || APP-PLUS || APP-HARMONY
import { computed, ref } from 'vue';
import { getActiveAccountId } from './app-state.js';

// 每行是一个独立的组，先等概率选组，再从该组的两侧各选一张。
// 毛虫和苹果共用苹果核，取消赞时仍回到各自原来的图标。
const groups = [
  { before: ['fertiliser', 'fertiliser2'], after: ['pumpkin', 'pumpkin2', 'pumpkin3'] },
  { before: ['watering_pot', 'watering_pot2'], after: ['fig', 'flower', 'egg_flower'] },
  { before: ['caterpillar', 'caterpillar2'], after: ['apple_core'] },
  { before: ['crowd', 'crowd2'], after: ['rocks', 'bottle_of_water'] },
  { before: ['pupa'], after: ['butterfly'] },
  { before: ['apple'], after: ['apple_core'] },
  { before: ['cheese', 'cheese2'], after: ['rat1', 'rat2', 'rat3'] }
];

export function likeIconStorageKey(accountId) {
  return accountId ? `postLikeIconMode:${accountId}` : 'postLikeIconMode';
}

// 同一账号的所有页面共享一次读取，切换账号时重新获取该账号的设置。
const preference = computed(() => {
  const accountId = getActiveAccountId();
  const key = likeIconStorageKey(accountId);
  let mode = 'classic';
  try {
    if (uni.getStorageSync(key) === 'random') mode = 'random';
  } catch (_) {}
  return { accountId, key, mode: ref(mode) };
});

export function getLikeIconMode() {
  return preference.value.mode.value;
}

export function setLikeIconMode(mode) {
  if (mode !== 'classic' && mode !== 'random') return false;
  const current = preference.value;
  if (mode === current.mode.value) return true;
  try {
    uni.setStorageSync(current.key, mode);
  } catch (_) {
    return false;
  }
  current.mode.value = mode;
  return true;
}

// 以阅读者和作品的身份生成稳定伪随机数。赞数、作者和列表位置都不参与。
function randomIcon(accountId, postId, isVoted) {
  const seed = `${accountId}:${postId}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  }
  // 混合低位，避免连续的作品 ID 总是选到同一种组合。
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  const draw = (hash ^ (hash >>> 16)) >>> 0;
  const group = groups[draw % groups.length];
  const pair = Math.floor(draw / groups.length);
  const name = isVoted
    ? group.after[Math.floor(pair / group.before.length) % group.after.length]
    : group.before[pair % group.before.length];
  return `/static/images/like-groups/${name}.png`;
}
// #endif

// 只在渲染作品时应用个人偏好，避免把读者选中的图标写进共享帖子缓存。
export function getPostLikeIcon(post, postId) {
  const item = post || {};
  // #ifdef H5 || APP-PLUS || APP-HARMONY
  const id = postId || item._id || item.postId || item.id;
  if (id && getLikeIconMode() === 'random') {
    return {
      src: randomIcon(preference.value.accountId, id, item.isVoted),
      variant: 'like-icon--grouped'
    };
  }
  // #endif
  const src = getLikeIcon(item.votes || 0, !!item.isVoted);
  const name = src.slice(src.lastIndexOf('/') + 1, -4);
  return { src, variant: `like-icon--${name}` };
}
