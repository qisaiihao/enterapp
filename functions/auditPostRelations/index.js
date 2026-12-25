'use strict';

const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function runtimeEnv(value) {
  if (typeof value !== 'string') return value || {};
  try { return JSON.parse(value) || {}; }
  catch (_) {
    const env = {};
    for (const entry of value.split(';')) {
      const i = entry.indexOf('=');
      if (i > 0) env[entry.slice(0, i)] = entry.slice(i + 1);
    }
    return env;
  }
}

function isTimer(event, context) {
  if (!event || event.Type !== 'Timer' || event.TriggerName !== 'post-relations-audit') return false;
  const identity = ['OPENID', 'FROM_OPENID', 'UNIONID', 'WX_OPENID', 'WX_FROM_OPENID', 'WX_UNIONID',
    'TCB_UUID', 'TCB_CUSTOM_USER_ID', 'CUSTOM_USER_ID', 'openid', 'openId', 'uid', 'userId', 'userInfo'];
  const sources = [event, cloud.getWXContext() || {}, context, runtimeEnv(context.environment), runtimeEnv(context.environ), process.env];
  return !sources.some(source =>
    identity.some(field => source[field]) || (source !== process.env && source.UID) ||
    (source.claims && (source.claims.openid || source.claims.uid || source.claims.sub)) ||
    /client|wx_devtools|^web$|^app$|^h5$/i.test(String(source.SOURCE || source.TCB_SOURCE || '')));
}

async function audit() {
  // Count raw records, including hidden posts. The public feed's visibility
  // filtering and legacy field aliases would hide valid targets from this audit.
  const db = cloud.database();
  const $ = db.command.aggregate;
  const sumIf = (predicate, value = 1) => $.sum($.cond([predicate, value, 0]));
  const nonZero = field => $.neq([$.ifNull([field, 0]), 0]);
  const exists = field => $.gt([$.size(field), 0]);
  const join = (from, localField, as) => ({ from, localField, foreignField: '_id', as });

  // Reduce all groups to one row *inside* the database. Returning the groups
  // themselves would silently truncate popular targets at the SDK page limit.
  async function summary(query, fields) {
    const { list } = await query.group({ _id: null, ...fields }).limit(1).end();
    if (!Array.isArray(list) || list.length > 1) throw new Error('INVALID_RESULT');
    const totals = {};
    for (const name of Object.keys(fields)) {
      const value = list.length ? list[0][name] : 0;
      if (!Number.isSafeInteger(value)) throw new Error('INVALID_TOTAL');
      totals[name] = value;
    }
    return totals;
  }

  async function postGroups(table, field) {
    let query = db.collection(table).aggregate();
    if (table === 'votes_log') query = query.match({ type: 'post' });
    query = query.group({ _id: '$postId', n: $.sum(1) }).lookup(join('posts', '_id', 'post'));
    const totals = { total: $.sum('$n'), orphans: sumIf($.eq([$.size('$post'), 0]), '$n') };
    if (field) {
      const cached = $.ifNull([$.arrayElemAt(['$post.' + field, 0]), 0]);
      totals.nonZero = sumIf(nonZero(cached));
      totals.mismatches = sumIf($.and([exists('$post'), $.neq([cached, '$n'])]));
    }
    return summary(query, totals);
  }

  async function commentVotes() {
    const query = db.collection('votes_log').aggregate().match({ type: 'comment' })
      .group({ _id: { post: '$postId', comment: '$commentId' }, n: $.sum(1) })
      .lookup(join('posts', '_id.post', 'post'))
      .lookup(join('comments', '_id.comment', 'comment'));
    const samePost = $.eq([$.arrayElemAt(['$comment.postId', 0]), '$_id.post']);
    const valid = $.and([exists('$post'), exists('$comment'), samePost]);
    return summary(query, {
      total: $.sum('$n'),
      // Count each bad vote once, including a missing comment on a live post.
      orphans: $.sum($.cond([valid, 0, '$n'])),
      missingComment: sumIf($.eq([$.size('$comment'), 0]), '$n'),
      wrongParent: sumIf($.and([exists('$comment'), $.eq([samePost, false])]), '$n')
    });
  }

  const [posts, votes, replies, likes, favorites, portfolio, pending, unknown] = await Promise.all([
    summary(db.collection('posts').aggregate(), {
      total: $.sum(1), votes: $.sum('$votes'), comments: $.sum('$commentCount'),
      voted: sumIf(nonZero('$votes')), commented: sumIf(nonZero('$commentCount'))
    }),
    postGroups('votes_log', 'votes'), postGroups('comments', 'commentCount'), commentVotes(),
    postGroups('favorites'), postGroups('portfolio_items'),
    db.collection('post_cleanup_jobs').count(),
    db.collection('votes_log').where({ type: db.command.nin(['post', 'comment']) }).count()
  ]);
  // A nonzero cached count without any detail rows never reached postGroups().
  // Include these posts too. Concurrent changes may require a second audit.
  if (posts.voted < votes.nonZero || posts.commented < replies.nonZero ||
    !Number.isSafeInteger(pending.total) || !Number.isSafeInteger(unknown.total)) throw new Error('INCOMPLETE_SCAN');
  return {
    posts: posts.total, postVotes: votes.total, commentVotes: likes.total, comments: replies.total,
    favorites: favorites.total, portfolioItems: portfolio.total,
    orphanPostVotes: votes.orphans, orphanCommentVotes: likes.orphans,
    missingCommentVotes: likes.missingComment, wrongParentVotes: likes.wrongParent,
    orphanComments: replies.orphans, orphanFavorites: favorites.orphans, orphanPortfolioItems: portfolio.orphans,
    voteFixes: votes.mismatches + posts.voted - votes.nonZero,
    commentFixes: replies.mismatches + posts.commented - replies.nonZero,
    voteDelta: votes.total - votes.orphans - posts.votes,
    commentDelta: replies.total - replies.orphans - posts.comments,
    pendingCleanupJobs: pending.total, unknownVoteTypes: unknown.total
  };
}

exports.main = async (event, context = {}) => {
  try {
    if (!context || !isTimer(event, context)) return { success: false, code: 'FORBIDDEN' };
    const totals = await audit();
    console.log('[post-relations-audit]', totals);
    return { success: true, ...totals };
  } catch (_) {
    // SDK exceptions may contain document IDs or query values.
    console.error('[post-relations-audit] AUDIT_FAILED');
    return { success: false, code: 'AUDIT_FAILED' };
  }
};
