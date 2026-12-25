const { createPostsDatabase, withPostResponse } = require('./_lib/posts');
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = createPostsDatabase(cloud.database());
const { deletePost } = require('./_lib/post-cleanup');

exports.main = async (event) => {
  const { postId } = event;
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID || event.openid;

  if (!openid) {
    return {
      success: false,
      message: '无法获取用户 openid，请尝试重新登录',
      code: 'NO_OPENID'
    };
  }

  try {
    const result = await deletePost(db, postId, { ownerOpenid: openid });
    if (result === 'missing') {
      return { success: false, message: 'POST_NOT_FOUND' };
    }

    if (result === 'forbidden') {
      return {
        success: false,
        message: '权限不足，无法删除该内容'
      };
    }

    return { success: true, message: '删除成功' };
  } catch (error) {
    console.error('【deletePost】删除帖子失败', error);
    return { success: false, error: error.message };
  }
};

exports.main = withPostResponse(exports.main);
