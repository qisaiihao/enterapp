import cacheManager from './core/manager.js';

// 返回原帖表示保留，返回新对象表示替换，返回 null 表示移除。
// 仅在第一次变化时复制分页。未命中时 update 收到 undefined，保留在途刷新和版本。
function updatePostLists(updatePost, { includeMyPosts = true, includeMyLikes = false, includeMyFavorites = false } = {}) {
  const errors = [];
  for (const name of Object.keys(cacheManager.getStats())) {
    const isList = (name.startsWith('posts:') && name !== 'posts:detail') ||
      name.startsWith('userPosts:') ||
      (includeMyPosts && name.startsWith('me:posts')) ||
      (includeMyFavorites && name === 'me:favorites') ||
      (includeMyLikes && name === 'myLikes');
    if (!isList) continue;

    try {
      const ns = cacheManager.namespace(name);
      for (const key of ns.keys()) {
        ns.update(key, list => {
          if (!Array.isArray(list)) return;
          let next;
          for (let i = 0; i < list.length; i++) {
            const post = list[i];
            const updated = post ? updatePost(post) : post;
            if (updated === post) {
              if (next) next.push(post);
              continue;
            }
            if (!next) next = list.slice(0, i);
            if (updated !== null) next.push(updated);
          }
          return next;
        });
      }
    } catch (error) {
      errors.push(`update ${name} failed: ${error.message}`);
    }
  }
  return errors;
}

export { updatePostLists };
export default { updatePostLists };
