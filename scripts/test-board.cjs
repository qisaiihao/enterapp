const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { deploy } = require('./deploy-board.cjs')
const { runtime, ok } = require('./test-societies.cjs')
const root = path.resolve(__dirname, '../functions/boardManager')

async function checkDeployment() {
  const tables = [], indexes = [], uploaded = []
  const manager = {
    database: {
      listCollections: async () => ({ Collections: [] }),
      createCollection: async name => tables.push(name),
      describeCollection: async () => ({ Indexes: [] }),
      updateCollection: async name => indexes.push(name)
    },
    commonService: () => ({ call: async ({ Action, Param }) => {
      if (Action === 'ModifyDatabaseACL') assert.equal(Param.AclTag, 'ADMINONLY')
      return { AclTag: 'ADMINONLY' }
    } }),
    functions: {
      listFunctions: async () => [],
      createFunction: async ({ func, functionPath }) => {
        assert.equal(func.handler, 'index.main')
        assert.ok(fs.existsSync(path.join(functionPath, 'index.js')))
        uploaded.push(func.name)
      },
      invokeFunction: async () => ({ InvokeResult: 0, RetMsg: '{"code":"AUTH_REQUIRED"}' })
    }
  }
  await deploy(manager, () => {}, { includeCancelAccount: true })
  assert.deepEqual(tables, ['note_boards', 'note_book', 'note_reports', 'note_bans'])
  assert.deepEqual(indexes, ['note_book', 'note_reports', 'note_bans'])
  assert.deepEqual(uploaded, ['boardManager', 'cancelAccount'])
  uploaded.length = 0
  await deploy(manager, () => {})
  assert.deepEqual(uploaded, ['boardManager'])
}

async function main() {
  await checkDeployment()
  const { place, inBounds, WIDTH, HEIGHT, SIZE } = await import('../functions/boardManager/layout.mjs')
  const db = runtime(root)
  const request = (openid, action, data = {}) => db.call({ openid, action, ...data })
  const use = (...args) => ok(request(...args))
  const paper = { text: '海上的灯\n回到云里 🌙', color: 2, x: 70, y: 65, angle: -8 }
  const post = (id, ownerId = '', more = {}) => use(id, 'post', { ...paper, ownerId, ...more })
  const home = ownerId => db.tables.note_boards.find(b => b.ownerId === ownerId).notes

  assert.equal((await request('', 'board')).code, 'AUTH_REQUIRED')
  assert.equal((await db.call({ action: 'book', openid: 'bob' }, 'alice')).code, 'AUTH_REQUIRED')
  assert.equal((await request('alice', 'post', { ...paper, text: '诗'.repeat(101) })).success, false)
  assert.equal((await request('alice', 'post', { ...paper, text: '  ' })).success, false)
  assert.equal((await request('alice', 'post', { ...paper, color: 6 })).success, false)
  assert.equal((await request('alice', 'post', { ...paper, color: { textColor: '#001122' } })).success, false)
  db.state.moderationPassed = false
  assert.equal((await request('alice', 'post', paper)).success, false)
  db.state.moderationPassed = true
  db.state.failWrite = 'messages'
  assert.equal((await request('alice', 'post', { ...paper, ownerId: 'bob' })).success, false)
  assert.equal((db.tables.note_boards || []).length, 0)
  assert.equal((db.tables.note_book || []).length, 0)
  db.state.failWrite = ''

  const welcome = await post('bob', 'bob', { text: '欢迎来访' })
  const edited = await post('bob', 'bob', { noteId: welcome.noteId, text: '留下一句海子的诗' })
  assert.equal(edited.notes.length, 1)
  assert.equal(edited.notes[0].pinned, true)
  const color = { backgroundColor: '#28374D', textColor: '#DDE6ED' }
  const first = await post('alice', 'bob', { color })
  assert.deepEqual(first.notes.find(n => n.id === first.noteId).color, color)
  const [second, third] = await Promise.all([post('alice', 'bob'), post('alice', 'bob')])
  assert.ok(db.state.conflicts > 0)
  assert.equal(home('bob').length, 4)
  const fourth = await post('alice', 'bob')
  assert.equal(fourth.removedId, first.noteId)
  assert.equal(db.tables.messages.length, 4)
  assert.ok(db.tables.messages.every(m => m.type === 'board_note' && m.toUserId === 'bob' && !m.text && !m.content))
  assert.equal((await use('bob', 'book')).items.length, 4)
  assert.equal((await use('other', 'book', { ownerId: 'bob' })).items.length, 0)
  const focus = { ownerId: 'bob', focusId: first.noteId }
  assert.equal((await use('alice', 'board', focus)).archived, null)
  assert.equal((await use('bob', 'board', focus)).archived.text, paper.text)
  assert.deepEqual((await use('bob', 'board', focus)).archived.color, color)
  const entry = { ownerId: 'bob', noteId: first.noteId }
  assert.equal((await request('alice', 'withdraw', entry)).success, false)
  assert.equal((await request('other', 'delete', entry)).success, false)

  const move = { ...entry, noteId: second.noteId, x: 150, y: 375, angle: 11 }
  assert.equal((await request('other', 'move', move)).success, false)
  const order = home('bob').map(n => n.id)
  await use('bob', 'move', move)
  await use('alice', 'move', { ...move, angle: -21 })
  assert.deepEqual(home('bob').map(n => n.id), order)
  assert.equal(home('bob').find(n => n.id === move.noteId).angle, -21)
  await use('bob', 'takeDown', move)
  assert.equal(db.tables.note_book.length, 4)
  await use('bob', 'delete', move)
  await use('alice', 'withdraw', { ownerId: 'bob', noteId: third.noteId })
  assert.equal(db.tables.note_book.length, 2)
  assert.equal(db.tables.messages.length, 2)

  const flagged = { ownerId: 'bob', noteId: fourth.noteId }
  await use('other', 'report', { ...flagged, reason: '广告' })
  await use('bob', 'takeDown', flagged)
  assert.equal((await request('alice', 'reports')).code, 'FORBIDDEN')
  assert.equal((await use('admin', 'reports')).items[0].note.id, fourth.noteId)
  assert.equal((await request('other', 'moderate', { ...flagged, decision: 'ban' })).code, 'FORBIDDEN')
  await use('admin', 'moderate', { ...flagged, decision: 'ban' })
  assert.equal(db.tables.note_book.length, 1)
  assert.equal(db.tables.messages.length, 1)
  assert.equal((await request('alice', 'post', paper)).code, 'FORBIDDEN')
  assert.equal((await use('admin', 'bans')).items[0]._id, 'alice')
  await use('admin', 'unban', { authorId: 'alice' })
  db.seed('blocks', [{ blockerId: 'bob', blockedId: 'alice' }])
  assert.equal((await request('alice', 'post', { ...paper, ownerId: 'bob' })).code, 'FORBIDDEN')
  assert.equal((await request('bob', 'post', { ...paper, ownerId: 'alice' })).code, 'FORBIDDEN')
  await post('alice', '', { text: '🌙'.repeat(100) })
  assert.equal(home('')[0].expiresAt - home('')[0].createdAt, 7 * 86400000)
  home('')[0].expiresAt = Date.now() - 1
  assert.equal((await use('bob', 'board')).notes.length, 0)
  assert.equal(home('').length, 0)
  assert.equal(db.tables.note_book.length, 1)

  const strangers = Array.from({ length: 22 }, (_, i) => ({ _id: 'guest' + i, _openid: 'guest' + i, nickName: '访客' + i }))
  db.seed('users', [...db.tables.users, ...strangers])
  for (const [i, guest] of strangers.entries()) {
    await post(guest._openid, 'bob', { x: 50 + i % 4 * 100, y: 51 + Math.floor(i / 4) * 102, angle: 0 })
  }
  assert.equal(home('bob').length, 20)
  assert.ok(home('bob').some(n => n.id === edited.noteId))
  const recent = await use('bob', 'book')
  const earlier = await use('bob', 'book', { skip: 20 })
  assert.ok(recent.hasMore && !earlier.hasMore)
  assert.equal(new Set([...recent.items, ...earlier.items].map(n => n.id)).size, 23)

  const crowded = []
  for (let i = 0; i < 20; i++) {
    const spot = { x: 50 + (i % 4) * 100, y: 51 + Math.floor(i / 4) * 102, angle: i % 2 ? -5 : 5 }
    const result = place(crowded, spot, 'u' + i)
    assert.deepEqual(result.position, spot)
    assert.equal(result.removedId, '')
    crowded.push({ ...spot, authorId: 'u' + i, id: 'n' + i, pinned: i === 0 })
  }
  assert.equal(place(crowded, paper, 'other').removedId, 'n1')
  const snapped = place([paper], paper, 'other')
  assert.ok(Math.hypot(snapped.position.x - paper.x, snapped.position.y - paper.y) >= SIZE - 6)
  const edge = inBounds({ x: WIDTH, y: HEIGHT, angle: 25 })
  assert.ok(WIDTH - edge.x >= 57 && HEIGHT - edge.y >= 57)
  console.log('留言板通过了身份、审核、事务、摆放、替换、过期、回贴、撤回、举报与禁贴测试')
}
main().catch(e => { console.error(e); process.exitCode = 1 })
