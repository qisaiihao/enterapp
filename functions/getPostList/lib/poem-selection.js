'use strict';

function unseenPoemQuery(db, baseFilter, { limit, excludePostIds = [] }) {
  const size = Math.min(50, Math.max(1, Math.floor(Number(limit) || 10)));
  if (!Array.isArray(excludePostIds) || excludePostIds.some(id => typeof id !== 'string' || !id || id.length > 128)) {
    throw new Error('已读诗歌标识无效');
  }
  const used = new Set(excludePostIds);
  const query = () => {
    const conditions = [baseFilter];
    // Keep each exclusion predicate bounded for the database query.
    const ids = [...used];
    for (let index = 0; index < ids.length; index += 100) {
      conditions.push({ _id: db.command.nin(ids.slice(index, index + 100)) });
    }
    return db.collection('posts').aggregate().match({ $and: conditions });
  };
  return { query, size, used };
}

async function randomPoems(db, baseFilter, options) {
  const { query, size } = unseenPoemQuery(db, baseFilter, options);
  return (await query().sample({ size }).end()).list || [];
}

async function originalPoems(db, baseFilter, options) {
  const { query, size, used } = unseenPoemQuery(db, baseFilter, options);
  const skip = used.size ? 0 : Math.max(0, Math.floor(Number(options.skip) || 0));
  let pipeline = query().sort({ createTime: -1, _id: -1 });
  if (skip > 0) pipeline = pipeline.skip(skip);
  return (await pipeline.limit(size).end()).list || [];
}

module.exports = { originalPoems, randomPoems };
