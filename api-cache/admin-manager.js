import { callActionAndUnwrap } from './_shared/cloud-wrapper.js';

async function callAdminManager(action, payload = {}, { pageTag, context, fallbackMessage } = {}) {
  return callActionAndUnwrap({
    functionName: 'adminManager',
    action,
    payload,
    pageTag: pageTag || `admin-manager:${action}`,
    context,
    requireAuth: true,
    fallbackMessage: fallbackMessage || '操作失败'
  });
}

function listAdminPosts({ page = 0, pageSize = 20, postType = 'all', onlyNotRecommended = false, context } = {}) {
  return callAdminManager(
    'getAllPosts',
    { page, pageSize, postType, onlyNotRecommended },
    { pageTag: 'admin-posts', context, fallbackMessage: '加载失败' }
  );
}

function setAdminPostRecommendation({ postId, recommendationDisabled, context } = {}) {
  return callAdminManager(
    'setPostRecommendation',
    { postId, recommendationDisabled },
    { pageTag: 'admin-posts:recommendation', context, fallbackMessage: '更新推荐状态失败' }
  );
}

function updateAdminPostType({ postId, postType, context } = {}) {
  return callAdminManager(
    'updatePostType',
    { postId, postType },
    { pageTag: 'admin-posts:update-type', context, fallbackMessage: '更新失败' }
  );
}

function deleteAdminPost({ postId, context } = {}) {
  return callAdminManager(
    'deletePost',
    { postId },
    { pageTag: 'admin-posts:delete', context, fallbackMessage: '删除失败' }
  );
}

function listAdminPoets({ offset = 0, limit = 20, context } = {}) {
  return callAdminManager(
    'getPoetList',
    { offset, limit },
    { pageTag: 'admin-poets', context, fallbackMessage: '加载失败' }
  );
}

function deleteAdminPoet({ poetId, context } = {}) {
  return callAdminManager(
    'deletePoet',
    { poetId },
    { pageTag: 'admin-poets:delete', context, fallbackMessage: '删除失败' }
  );
}

function getAdminUserPassword({ query, context } = {}) {
  return callAdminManager(
    'getUserPassword',
    { query },
    { pageTag: 'admin-password-recovery', context, fallbackMessage: '查询失败' }
  );
}

function getBatchReplaceConfig({ context } = {}) {
  return callAdminManager(
    'getBatchReplaceConfig',
    {},
    { pageTag: 'admin-batch-replace:config', context, fallbackMessage: '获取配置失败' }
  );
}

function previewAdminFieldReplace({ collectionName, fieldName, findValue, replaceValue, context } = {}) {
  return callAdminManager(
    'previewFieldReplace',
    { collectionName, fieldName, findValue, replaceValue },
    { pageTag: 'admin-batch-replace:preview', context, fallbackMessage: '预览失败' }
  );
}

function executeAdminFieldReplace({ collectionName, fieldName, findValue, replaceValue, context } = {}) {
  return callAdminManager(
    'executeFieldReplace',
    { collectionName, fieldName, findValue, replaceValue },
    { pageTag: 'admin-batch-replace:execute', context, fallbackMessage: '替换失败' }
  );
}

function getAdminConfig({ context } = {}) {
  return callAdminManager(
    'getAdminConfig',
    {},
    { pageTag: 'admin-list:config', context, fallbackMessage: '获取管理员配置失败' }
  );
}

function updateAdminConfig({ adminPoemIds, context } = {}) {
  return callAdminManager(
    'updateAdminConfig',
    { adminPoemIds },
    { pageTag: 'admin-list:update', context, fallbackMessage: '保存管理员配置失败' }
  );
}

function findPostingUser({ poemId, context } = {}) {
  return callAdminManager('findPostingUser', { poemId },
    { pageTag: 'admin-posting-ban:find', context, fallbackMessage: '查询用户失败' });
}

function setPostingBan({ poemId, banned, context } = {}) {
  return callAdminManager('setPostingBan', { poemId, banned },
    { pageTag: 'admin-posting-ban:update', context, fallbackMessage: '更新发帖权限失败' });
}

const adminManagerApi = {
  callAdminManager,
  listAdminPosts,
  setAdminPostRecommendation,
  updateAdminPostType,
  deleteAdminPost,
  listAdminPoets,
  deleteAdminPoet,
  getAdminUserPassword,
  getBatchReplaceConfig,
  previewAdminFieldReplace,
  executeAdminFieldReplace,
  getAdminConfig,
  updateAdminConfig,
  findPostingUser,
  setPostingBan
};

export {
  callAdminManager,
  listAdminPosts,
  setAdminPostRecommendation,
  updateAdminPostType,
  deleteAdminPost,
  listAdminPoets,
  deleteAdminPoet,
  getAdminUserPassword,
  getBatchReplaceConfig,
  previewAdminFieldReplace,
  executeAdminFieldReplace,
  getAdminConfig,
  updateAdminConfig,
  findPostingUser,
  setPostingBan
};

export default adminManagerApi;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = adminManagerApi;
  module.exports.default = adminManagerApi;
}
