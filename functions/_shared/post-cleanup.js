'use strict';

// ADMINONLY. The post ID doubles as the retry key. No post text, files or
// client-supplied identity is stored in a job.
const JOBS = 'post_cleanup_jobs';
const PAGE = 20;
const bucketOf = votes => votes < 1 ? null : votes < 4 ? 'seed' : votes < 8 ? 'leaf' : votes < 16 ? 'flower' : 'peach';

async function readDoc(ref) {
  try { return (await ref.get()).data || null; }
  catch (error) {
    const code = error && (error.errCode != null ? error.errCode : error.code);
    if (Number(code) === -502006 || code === 'DATABASE_DOCUMENT_NOT_EXIST') return null;
    if (/document.*(?:does not exist|not exist)|record not found/i.test(String(error.errMsg || error.message || error))) return null;
    throw error;
  }
}

async function removeGrowth(db, tx, owner, votes) {
  const bucket = bucketOf(Number(votes) || 0);
  if (!bucket || !owner || owner === '123456') return;
  // Older wx-server-sdk versions only support doc() in transactions.
  const match = await db.collection('users').where({ _openid: owner }).field({ _id: true }).limit(1).get();
  if (!match.data.length) return;
  const ref = tx.collection('users').doc(match.data[0]._id);
  const author = await readDoc(ref);
  if (!author || author._openid !== owner) throw new Error('POST_OWNER_CHANGED');
  const counts = { ...(author.growthCounts || {}) };
  counts[bucket] = Math.max(0, (Number(counts[bucket]) || 0) - 1);
  await ref.update({ data: { growthCounts: counts, growthUpdatedAt: new Date() } });
}

// Reading and writing the folder in this transaction also serializes concurrent
// removals. Count only the affected folder, excluding this still-committed row.
async function removeFolderItem(db, collection, row) {
  const portfolio = collection === 'portfolio_items';
  await db.runTransaction(async tx => {
    const ref = tx.collection(collection).doc(row._id);
    const item = await readDoc(ref);
    if (!item || item.postId !== row.postId) return;
    if (item.folderId) {
      const folder = tx.collection(portfolio ? 'portfolio_folders' : 'favorite_folders').doc(item.folderId);
      if (await readDoc(folder)) {
        const { total } = await db.collection(collection)
          .where({ folderId: item.folderId, _id: db.command.neq(item._id) }).count();
        const patch = { itemCount: total, updateTime: new Date() };
        if (portfolio) patch.postCount = total;
        await folder.update({ data: patch });
      }
    }
    await ref.remove();
  });
}

// Always restart at the first page. The rows still present are the checkpoint.
async function drain(db, collection, filter, visitPage) {
  const table = db.collection(collection);
  for (;;) {
    const { data } = await table.where(filter).field({ _id: true, postId: true }).limit(PAGE).get();
    if (!data.length) return;
    if (visitPage) await visitPage(data);
    else await table.where({ ...filter, _id: db.command.in(data.map(row => row._id)) }).remove();
  }
}

async function cleanupRelations(db, postId, removeAccountComment) {
  const target = { postId };
  const comments = removeAccountComment
    ? removeAccountComment(postId)
    : drain(db, 'comments', target, async rows => {
      const ids = rows.map(row => row._id);
      // Some legacy comment likes only have commentId. Retain those lookup
      // keys until the vote cleanup has succeeded.
      await drain(db, 'votes_log', { commentId: db.command.in(ids) });
      await db.collection('comments').where({ postId, _id: db.command.in(ids) }).remove();
    });
  const folders = ['favorites', 'portfolio_items'].map(name =>
    drain(db, name, target, async rows => {
      for (const row of rows) await removeFolderItem(db, name, row);
    }));
  // Wait for all in-flight writes even if one branch failed. In particular,
  // cancellation must not start deleting folders while a branch is still active.
  let failure;
  const branches = [comments, ...folders, drain(db, 'votes_log', target)];
  await Promise.all(branches.map(task => task.catch(error => { failure = error; })));
  if (failure) throw failure;
}

async function deletePost(db, postId, options) {
  if (typeof postId !== 'string' || !postId.trim()) throw new Error('INVALID_POST_ID');
  const { ownerOpenid, admin, accountComments } = options;
  const result = await db.runTransaction(async tx => {
    const ref = tx.collection('posts').doc(postId);
    const post = await readDoc(ref);
    const job = tx.collection(JOBS).doc(postId);
    if (!post) {
      const pending = await readDoc(job);
      if (!pending) {
        if (!admin) return 'missing';
        // An authorized admin can also finish a legacy partial deletion.
        await job.set({ data: { ownerOpenid: '', kind: 'post', createdAt: new Date() } });
        return 'post';
      }
      if (!admin && pending.ownerOpenid !== ownerOpenid) return 'forbidden';
      // Only a verified account cancellation can perform its file cleanup.
      if (pending.kind === 'account' && !accountComments) throw new Error('ACCOUNT_CLEANUP_PENDING');
      return pending.kind;
    }
    const owner = post.realAuthorOpenid || post._openid || '';
    if (!admin && (!ownerOpenid || owner !== ownerOpenid || owner === '123456')) return 'forbidden';
    const kind = accountComments ? 'account' : 'post';
    await removeGrowth(db, tx, owner, post.votes);
    await job.set({ data: { ownerOpenid: owner, kind, createdAt: new Date() } });
    await ref.remove();
    return kind;
  });
  if (result === 'forbidden' || result === 'missing') return result;

  // Only start scanning once the post is closed. An interaction committed
  // before closure is now visible, even if it raced the delete request.
  await cleanupRelations(db, postId, result === 'account' ? accountComments : null);
  await db.collection(JOBS).doc(postId).remove();
  return 'deleted';
}

async function resumePostCleanup(db, ownerOpenid, accountComments) {
  for (;;) {
    const { data } = await db.collection(JOBS).where({ ownerOpenid }).limit(PAGE).get();
    if (!data.length) return;
    for (const job of data) {
      const result = await deletePost(db, job._id, { ownerOpenid, accountComments });
      if (result === 'forbidden') throw new Error('POST_OWNER_CHANGED');
    }
  }
}

module.exports = { deletePost, resumePostCleanup, removeFolderItem, readDoc, bucketOf };
