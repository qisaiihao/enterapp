import fileUrlCache from '@/cache/core/file-url.js';
import cacheManager from '@/cache/core/manager.js';
import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js';

const TTL_MS = 5 * 60 * 1000;
// 管理页和拼贴工作室在不同分包，必须共享同一份内存缓存和在途请求。
const cache = cacheManager.namespace('collage:materials', { persistent: false });

async function resolveMaterialUrls(materials) {
  const fileIDs = materials.map(item => item.fileID).filter(Boolean);
  let urls = {};
  try {
    urls = await fileUrlCache.getTempUrls(fileIDs);
  } catch (error) {
    urls = {};
  }
  const resolved = materials.map(item => ({ ...item, url: urls[item.fileID] || item.url || '' }));
  if (resolved.some(item => !/^https?:\/\//i.test(item.url))) {
    // 失败列表不能写入缓存，也不能把 cloud:// 交给图片组件或 fetch。
    throw new Error('素材地址解析失败，请重新打开素材库重试');
  }
  return resolved;
}

async function fetchOfficialGroups({ type, context }) {
  const result = await callCloudAndUnwrap(
    'getCollageMaterials',
    { action: 'list', type },
    { pageTag: 'collage-materials', context, requireAuth: false, injectOpenId: false },
    '加载官方素材失败'
  );
  const rawGroups = Array.isArray(result.groups) && result.groups.length
    ? result.groups
    : (Array.isArray(result.materials) && result.materials.length
      ? [{ id: '', name: '未分组', materials: result.materials }]
      : []);
  const materials = rawGroups.flatMap(group => (Array.isArray(group.materials) ? group.materials : []));
  const resolved = await resolveMaterialUrls(materials);
  const byId = new Map(resolved.map(item => [item.id, item]));
  return rawGroups.map(group => ({
    id: group.id || '',
    name: group.name || '未分组',
    materials: (Array.isArray(group.materials) ? group.materials : []).map(item => byId.get(item.id) || item)
  }));
}

/**
 * 获取官方素材分组（公开只读）。分组内按上传时间倒序，未分组素材排在最后。
 * @param {Object} options
 * @param {'paper'|'background'} options.type 素材类型，省略则返回全部
 * @param {boolean} options.forceRefresh 是否跳过本地缓存
 */
export async function getOfficialMaterials({ type = '', forceRefresh = false, context } = {}) {
  const key = type || 'all';
  // delete 也会撤销在途请求，强制刷新只移除已有结果。
  if (forceRefresh && cache.get(key) !== undefined) cache.delete(key);
  return cache.getOrFetch(key, () => fetchOfficialGroups({ type, context }), { ttlMs: TTL_MS });
}

export function invalidateOfficialMaterials(type) {
  if (!type) {
    cache.clear();
    return;
  }
  cache.delete(type);
  cache.delete('all');
}

const collageMaterialsApi = { getOfficialMaterials, invalidateOfficialMaterials };

export default collageMaterialsApi;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = collageMaterialsApi;
  module.exports.default = collageMaterialsApi;
}
