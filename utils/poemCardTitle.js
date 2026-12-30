import { shallowRef } from 'vue';

const STORAGE_KEY = 'poementerPoemCardTitle';
let settings;

export const TITLE_ALIGN_OPTIONS = [
  { value: 'left', label: '居左' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '居右' }
];

// 标题字号（rpx）独立于作者的正文排版和读者的正文字号。
export const TITLE_SIZE_OPTIONS = [
  { value: 32, label: '标准' },
  { value: 38, label: '大' },
  { value: 44, label: '特大' }
];

function normalize(value) {
  return {
    enabled: value?.enabled === true,
    align: TITLE_ALIGN_OPTIONS.some(item => item.value === value?.align) ? value.align : 'center',
    size: TITLE_SIZE_OPTIONS.some(item => item.value === value?.size) ? value.size : TITLE_SIZE_OPTIONS[0].value
  };
}

// 所有诗歌卡片与设置页共享本机偏好，不写入作品或列表缓存。
export function getPoemCardTitleSettings() {
  if (!settings) {
    let saved;
    try { saved = uni.getStorageSync(STORAGE_KEY); } catch (_) {}
    settings = shallowRef(normalize(saved));
  }
  return settings.value;
}

export function setPoemCardTitleSetting(key, value) {
  const current = getPoemCardTitleSettings();
  if (current[key] === value) return true;
  const next = normalize({ ...current, [key]: value });
  try {
    uni.setStorageSync(STORAGE_KEY, next);
  } catch (_) {
    return false;
  }
  settings.value = next;
  return true;
}
