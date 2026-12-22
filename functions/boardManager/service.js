'use strict'
const { randomUUID } = require('crypto')
const { moderateBeforeWrite } = require('./_lib/moderation-gate')
const layout = import('./layout.mjs')

function fail(message, code = 'INVALID_REQUEST') {
  throw Object.assign(new Error(message), { boardCode: code })
}

async function read(db, table, id) {
  try {
    return (await db.collection(table).doc(id).get()).data || null
  } catch (error) {
    if (/document with _id .+ does not exist/.test(error.errMsg || error.message)) return null
    throw error
  }
}

async function account(db, filter) {
  const rows = (await db.collection('users').where(filter)
    .field({ _openid: true, nickName: true, poemId: true, wechatOpenId: true,
      wechatLoginDisabled: true, postingBanned: true }).limit(2).get()).data
  return rows.length === 1 ? rows[0] : null
}

async function currentUser(db, event, context) {
  const wxid = context.OPENID
  let user
  if (wxid) {
    user = await account(db, { wechatOpenId: wxid })
    if (!user) {
      const native = await account(db, { _openid: wxid })
      if (native && !native.wechatOpenId && !native.wechatLoginDisabled) user = native
    }
    if (user && event.openid && user._openid !== event.openid) fail('请切换到当前微信绑定的账号', 'AUTH_REQUIRED')
  }
  if (!user && typeof event.openid === 'string' && event.openid) {
    user = await account(db, { _openid: event.openid })
  }
  if (!user || !user._openid) fail('请先登录后再看留言板', 'AUTH_REQUIRED')
  return user
}

async function blocked(db, a, b) {
  if (!b || a === b) return false
  const pairs = [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }]
  return (await db.collection('blocks').where(db.command.or(pairs)).limit(1).get()).data.length > 0
}

async function requireAdmin(db, user) {
  const config = await read(db, 'adminConfig', 'admin')
  if (!config?.adminPoemIds?.includes(user.poemId)) fail('仅管理员可操作', 'FORBIDDEN')
}

const boardId = ownerId => ownerId ? 'user_' + ownerId : 'public'
const isLive = (note, now) => !note.expiresAt || note.expiresAt > now
const ref = (db, table, id) => db.collection(table).doc(id)

async function saveBoard(tx, ownerId, notes) {
  const authorIds = [...new Set(notes.map(n => n.authorId))]
  await ref(tx, 'note_boards', boardId(ownerId)).set({ data: { ownerId, authorIds, notes } })
}

async function removeCopies(tx, ownerId, note) {
  if (ownerId && !note.pinned) {
    await ref(tx, 'note_book', note.id).remove()
    await ref(tx, 'messages', 'board_' + note.id).remove()
  }
  await ref(tx, 'note_reports', note.id).remove()
}

async function loadBoard(db, ownerId, user, focusId) {
  const viewer = user._openid
  const owner = ownerId && ownerId !== viewer ? await account(db, { _openid: ownerId }) : user
  if (!owner) fail('这位诗友的留言板不存在了', 'NOT_FOUND')
  const [board, ban, restricted] = await Promise.all([
    read(db, 'note_boards', boardId(ownerId)), read(db, 'note_bans', viewer), blocked(db, viewer, ownerId)
  ])
  const now = Date.now()
  let notes = board?.notes || []
  if (!ownerId && notes.some(n => !isLive(n, now))) {
    notes = await db.runTransaction(async tx => {
      const current = (await read(tx, 'note_boards', 'public'))?.notes || []
      const live = current.filter(n => isLive(n, now))
      if (live.length < current.length) {
        await saveBoard(tx, '', live)
        for (const n of current) if (!isLive(n, now)) await removeCopies(tx, '', n)
      }
      return live
    })
  }
  let archived = null
  if (ownerId === viewer && focusId && !notes.some(n => n.id === focusId)) {
    const found = await read(db, 'note_book', focusId)
    if (found?.ownerId === viewer) archived = found
  }
  return {
    notes, archived, now, ownerId, ownerName: ownerId ? owner.nickName || '诗友' : '',
    viewer, viewerName: user.nickName || '诗友',
    restriction: restricted ? '屏蔽关系下不能互贴纸条' : ban || user.postingBanned ? '当前账号已暂停贴纸条' : ''
  }
}

async function writeNote(db, cloud, user, ownerId, event) {
  const { LIFETIME, PAPER_SWATCHES, place } = await layout
  const authorId = user._openid
  const moving = event.action === 'move'
  const pinned = ownerId === authorId
  const { x, y, angle, noteId } = event
  let color = event.color
  if (![x, y, angle].every(Number.isFinite)) fail('请先选择纸条位置')
  if (ownerId && !pinned && !await account(db, { _openid: ownerId })) fail('找不到这位诗友')
  if (await blocked(db, authorId, ownerId)) fail('屏蔽关系下不能互贴纸条', 'FORBIDDEN')
  let text
  if (!moving) {
    if (user.postingBanned || await read(db, 'note_bans', authorId)) fail('当前账号已暂停贴纸条', 'FORBIDDEN')
    text = typeof event.text === 'string' ? event.text.trim() : ''
    if (!text || Array.from(text).length > 100) fail('纸条需要填写 1 至 100 字')
    if (Number.isInteger(color)) {
      if (!PAPER_SWATCHES[color]) fail('请选择纸张颜色')
    } else {
      const { backgroundColor, textColor } = color || {}
      if (![backgroundColor, textColor].every(v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) fail('请选择色卡')
      color = { backgroundColor, textColor }
    }
    const audit = await moderateBeforeWrite(cloud, { content: text })
    if (audit) fail(audit.message, audit.code)
  }
  const id = randomUUID()
  return db.runTransaction(async tx => {
    const board = await read(tx, 'note_boards', boardId(ownerId))
    const now = Date.now()
    const notes = (board?.notes || []).filter(n => isLive(n, now))
    const existing = moving ? notes.find(n => n.id === noteId) : pinned && notes.find(n => n.pinned)
    if (moving && (!existing || (existing.authorId !== authorId && !pinned))) fail('只能整理自己的纸条或自己的板', 'FORBIDDEN')
    if (!moving && pinned && (existing?.id || '') !== (noteId || '')) fail('欢迎语已变化，请刷新后再编辑', 'STALE')
    const { position, removedId } = place(notes, { x, y, angle }, authorId, existing?.id)
    if (!position) fail('这个角度放不下，请调整后再试')
    const note = moving ? { ...existing, ...position } : {
      id, authorId, authorName: user.nickName || '诗友', text, color, ...position,
      createdAt: now, pinned, expiresAt: ownerId ? 0 : now + LIFETIME
    }
    const next = notes.filter(n => n.id !== removedId)
    if (existing) next[next.indexOf(existing)] = note
    else next.push(note)
    await saveBoard(tx, ownerId, next)
    if (!ownerId) {
      for (const old of board?.notes || []) {
        if (!isLive(old, now) || old.id === removedId) await removeCopies(tx, ownerId, old)
      }
    } else if (!moving && !pinned) {
      await ref(tx, 'note_book', id).set({ data: { ...note, ownerId } })
      await ref(tx, 'messages', 'board_' + id).set({ data: {
        type: 'board_note', noteId: id, fromUserId: authorId, fromUserName: note.authorName,
        toUserId: ownerId, isRead: false, createTime: new Date(now)
      } })
    } else if (!moving && existing) {
      await ref(tx, 'note_reports', existing.id).remove()
    }
    return { noteId: note.id, removedId, notes: next, now }
  })
}

async function manageNote(db, user, ownerId, event) {
  const { noteId, action } = event
  const viewer = user._openid
  const admin = action === 'moderate'
  if (admin) await requireAdmin(db, user)
  if (!noteId || typeof noteId !== 'string') fail('找不到纸条')
  return db.runTransaction(async tx => {
    const board = await read(tx, 'note_boards', boardId(ownerId))
    const now = Date.now()
    const notes = (board?.notes || []).filter(n => isLive(n, now))
    const onBoard = notes.find(n => n.id === noteId)
    const report = await read(tx, 'note_reports', noteId)
    if (admin && (!report || report.ownerId !== ownerId)) fail('这条举报已经处理')
    if (admin && event.decision === 'dismiss') {
      await ref(tx, 'note_reports', noteId).remove()
      return {}
    }
    const stored = !onBoard && ownerId && (ownerId === viewer || admin) && await read(tx, 'note_book', noteId)
    const note = onBoard || (stored?.ownerId === ownerId && stored)
    if (!note) fail('这张纸条已经不在了', 'NOT_FOUND')
    if (action === 'report') {
      if (note.authorId === viewer) fail('不能举报自己的纸条')
      if (report) fail('这张纸条已在处理中')
      const reason = typeof event.reason === 'string' && event.reason.trim().slice(0, 100)
      if (!reason) fail('请选择举报原因')
      await ref(tx, 'note_reports', noteId).set({ data: {
        ownerId, authorId: note.authorId, reporterId: viewer, reason, createdAt: now
      } })
      return {}
    }
    if (action === 'withdraw' && (!onBoard || note.authorId !== viewer)) fail('只能撤回仍在板上的自己的纸条', 'FORBIDDEN')
    if (action === 'takeDown' && (!onBoard || note.pinned || ownerId !== viewer)) fail('只有板主可以摘下访客的纸条', 'FORBIDDEN')
    if (action === 'delete' && ownerId !== viewer) fail('只有板主可以删除留言簿里的纸条', 'FORBIDDEN')
    if (admin && !['remove', 'ban'].includes(event.decision)) fail('请选择处理方式')
    const next = notes.filter(n => n.id !== noteId)
    if (onBoard) await saveBoard(tx, ownerId, next)
    if (action !== 'takeDown') await removeCopies(tx, ownerId, note)
    if (admin && event.decision === 'ban') {
      await ref(tx, 'note_bans', note.authorId).set({ data: { authorName: note.authorName, createdAt: now } })
    }
    return { notes: next, now }
  })
}

async function listPage(db, table, where, skip) {
  const rows = (await db.collection(table).where(where).orderBy('createdAt', 'desc')
    .orderBy('_id', 'desc').skip(Math.max(0, Number(skip) || 0)).limit(21).get()).data
  return { items: rows.slice(0, 20), hasMore: rows.length > 20 }
}

async function reviewQueue(db, user, event) {
  await requireAdmin(db, user)
  if (event.action === 'unban') {
    if (!event.authorId) fail('请选择账号')
    await ref(db, 'note_bans', event.authorId).remove()
    return {}
  }
  if (event.action === 'bans') return listPage(db, 'note_bans', {}, event.skip)
  const page = await listPage(db, 'note_reports', {}, event.skip)
  const boards = new Map()
  for (const item of page.items) {
    const key = boardId(item.ownerId)
    if (!boards.has(key)) boards.set(key, await read(db, 'note_boards', key))
    const live = boards.get(key)?.notes.find(n => n.id === item._id && isLive(n, Date.now()))
    item.note = live || (item.ownerId ? await read(db, 'note_book', item._id) : null)
  }
  return page
}

async function run(db, cloud, event) {
  const user = await currentUser(db, event, cloud.getWXContext())
  const ownerId = event.ownerId || ''
  if (typeof ownerId !== 'string') fail('留言板不存在')
  switch (event.action) {
    case 'board': return loadBoard(db, ownerId, user, event.focusId)
    case 'book': return listPage(db, 'note_book', { ownerId: user._openid }, event.skip)
    case 'post':
    case 'move': return writeNote(db, cloud, user, ownerId, event)
    case 'withdraw':
    case 'takeDown':
    case 'delete':
    case 'report':
    case 'moderate': return manageNote(db, user, ownerId, event)
    case 'reports':
    case 'bans':
    case 'unban': return reviewQueue(db, user, event)
    default: fail('不支持的留言板操作')
  }
}

module.exports = { run }
