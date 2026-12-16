const { createHash } = require('crypto')

// 私有工作清单。只用 adminManager 已校验的账号寻址，和收藏记录、精选配置分开。
function candidateFolder(database, collection, openid) {
  const key = createHash('sha256').update(openid).digest('hex').slice(0, 28)
  return database.collection(collection).doc('wcf_' + key)
}

async function readIds(ref) {
  try {
    const { data } = await ref.get()
    return data?.postIds || []
  } catch (error) {
    // 首次使用还没有文档。其他读取错误不能按空夹处理，否则会覆盖原清单。
    if (/document with _id .+ does not exist/i.test(String(error.errMsg || error.message))) return []
    throw error
  }
}

async function setCandidate(db, collection, openid, { postId, included }, eligible) {
  if (typeof postId !== 'string' || !postId.trim() || typeof included !== 'boolean') {
    return { success: false, error: '请指定作品和候选操作' }
  }
  if (included) {
    const { data } = await db.collection('posts').where({ ...eligible, _id: postId }).field({ _id: true }).limit(1).get()
    if (!data.length) return { success: false, error: '仅公开的原创诗歌可加入周刊候选' }
  }
  return db.runTransaction(async transaction => {
    const ref = candidateFolder(transaction, collection, openid)
    const ids = await readIds(ref)
    if (ids.includes(postId) === included) return { success: true, changed: false }
    const postIds = included ? [postId, ...ids] : ids.filter(id => id !== postId)
    await ref.set({ data: { postIds } })
    return { success: true, changed: true }
  })
}

async function listCandidates(db, collection, openid, where, skip, limit) {
  const ids = await readIds(candidateFolder(db, collection, openid))
  const posts = []
  let total = 0
  // 按加入顺序分页。不可见及不匹配搜索的作品不占页内名额。
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const query = db.collection('posts').where({ ...where, _id: db.command.in(chunk) })
    if (posts.length === limit || total + chunk.length <= skip) {
      total += (await query.count()).total
      continue
    }
    const { data } = await query.limit(chunk.length).get()
    const byId = new Map(data.map(post => [post._id, post]))
    for (const id of chunk) {
      if (!byId.has(id)) continue
      if (total >= skip && posts.length < limit) posts.push(byId.get(id))
      total++
    }
  }
  return { total, posts }
}

module.exports = { candidateFolder, setCandidate, listCandidates }
