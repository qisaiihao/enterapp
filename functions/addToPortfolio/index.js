const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = createPostsDatabase(cloud.database({ throwOnNotFound: false }));

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;
  const { postId, folderId } = event;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请重新登录',
      code: 'NO_OPENID'
    };
  }

  try {
    if (!postId || !folderId) {
      return {
        success: false,
        message: '参数不完整'
      };
    }

    return await db.runTransaction(async tx => {
      const { data: post } = await tx.collection('posts').doc(postId).get();
      if (!post || post.isDeleted) {
        return { success: false, code: 'POST_NOT_FOUND', message: '帖子不存在' };
      }
      const folderRef = tx.collection('portfolio_folders').doc(folderId);
      const { data: folder } = await folderRef.get();
      if (!folder || folder._openid !== openid) {
        return { success: false, code: 'FOLDER_NOT_FOUND', message: '作品集不存在' };
      }

      // 旧 SDK 的事务不支持 where。先读文件夹，冲突重试时重新查重、核算条目数。
      const items = db.collection('portfolio_items');
      const existing = await items.where({ _openid: openid, postId, folderId }).limit(1).get();
      if (existing.data.length) return { success: false, message: '已经添加过了' };
      const count = await items.where({ folderId }).count();
      const exactCount = Number(count.total) + 1;

      const now = new Date();
      const result = await tx.collection('portfolio_items').add({
        data: { _openid: openid, postId, folderId, createTime: now }
      });
      await folderRef.update({ data: { itemCount: exactCount, postCount: exactCount, updateTime: now } });
      return { success: true, portfolioId: result._id, message: '添加到作品集成功' };
    });
  } catch (error) {
    console.error('添加到作品集失败:', error);
    return {
      success: false,
      message: '添加到作品集失败',
      error: error.message
    };
  }
};

exports.main = withPostResponse(exports.main);
