import { getOpenid } from '@/utils/app-state.js';

// 收藏夹和作品集同用。只覆盖名称，保留同时发生的排序、计数及其他文件夹的变化。
function patchName(vm, id, name) {
  vm.folders = vm.folders.map(row => row._id === id ? { ...row, name } : row);
}

function currentName(vm, row, startedAt) {
  const entry = vm._folderNames?.get(row._id);
  return entry && entry.viewer === getOpenid() && (entry.pending || entry.version > startedAt)
    ? { ...row, name: entry.name }
    : row;
}

function pending(vm, id) {
  const entry = vm._folderNames?.get(id);
  return entry?.pending && entry.viewer === getOpenid();
}

async function save(vm, name, write) {
  const folder = vm.editingFolder;
  const id = folder?._id;
  const viewer = getOpenid();
  if (!id || !viewer || pending(vm, id)) return false;
  if (!vm._folderNames) vm._folderNames = new Map();
  const entry = { pending: true, viewer, name };
  vm._folderNames.set(id, entry);
  patchName(vm, id, name);
  vm.hideEditModal();
  try {
    const result = await write(id, name, folder.coverUrl || '');
    if (!result?.success) throw new Error(result?.message || '修改失败');
    return getOpenid() === viewer;
  } catch (error) {
    entry.name = folder.name;
    if (getOpenid() === viewer && error.code !== 'FAVORITE_STALE') {
      patchName(vm, id, folder.name);
      uni.showToast({ title: error.message || '修改失败', icon: 'none' });
    }
    return false;
  } finally {
    entry.pending = false;
    entry.version = vm._nameVersion = (vm._nameVersion || 0) + 1;
  }
}

export default { save, currentName, pending };
