'use strict'
const path = require('node:path')
const fs = require('node:fs')
const { createManager, initialize } = require('./init-societies-db.cjs')
const { envId, functions, framework } = require('../cloudbaserc.json')
const definitions = functions.concat(framework.plugins.functions.inputs.functions)
const root = path.resolve(__dirname, '..')
const collections = {
  note_boards: [],
  note_book: ['ownerId', 'createdAt', '_id'],
  note_reports: ['createdAt', '_id'],
  note_bans: ['createdAt', '_id']
}

function targets(includeCancelAccount) {
  return includeCancelAccount ? ['boardManager', 'cancelAccount'] : ['boardManager']
}

async function deploy(manager, log, { includeCancelAccount = false } = {}) {
  await initialize(manager, envId, log, Object.keys(collections))
  for (const [table, fields] of Object.entries(collections)) {
    if (!fields.length) continue
    const keys = fields.map(Name => ({ Name, Direction: Name === 'ownerId' ? '1' : '-1' }))
    const { Indexes } = await manager.database.describeCollection(table)
    if (Indexes.some(index => index.Keys?.length === keys.length &&
        keys.every((k, i) => index.Keys[i].Name === k.Name && String(index.Keys[i].Direction) === k.Direction))) continue
    await manager.database.updateCollection(table, { CreateIndexes: [{
      IndexName: 'board_' + fields.join('_'), MgoKeySchema: { MgoIndexKeys: keys, MgoIsUnique: false }
    }] })
  }
  const existing = new Set()
  for (let offset = 0; ; offset += 100) {
    const rows = await manager.functions.listFunctions(100, offset)
    rows.forEach(f => existing.add(f.FunctionName))
    if (rows.length < 100) break
  }
  const backup = path.join(root, 'unpackage/board-backup', String(Date.now()))
  for (const name of targets(includeCancelAccount)) {
    const definition = definitions.find(f => f.name === name)
    const functionPath = path.join(root, definition.root)
    const func = { name, runtime: definition.runtime, handler: definition.handler || 'index.main', installDependency: true, isWaitInstall: true }
    if (existing.has(name)) {
      const download = await manager.functions.getFunctionDownloadUrl(name)
      const response = await fetch(download.Url)
      if (!response.ok) throw Error(name + ' 备份失败')
      fs.mkdirSync(backup, { recursive: true })
      fs.writeFileSync(path.join(backup, name + '.zip'), Buffer.from(await response.arrayBuffer()))
      await manager.functions.updateFunctionCode({ func, functionPath })
    } else {
      await manager.functions.createFunction({
        func: { ...func, timeout: definition.timeout, memorySize: definition.memory }, functionPath
      })
    }
    log(name + ' 已部署')
  }
  const probe = await manager.functions.invokeFunction('boardManager', { action: 'book' })
  if (probe.InvokeResult !== 0 || JSON.parse(probe.RetMsg).code !== 'AUTH_REQUIRED') throw Error('留言簿登录限制验证失败')
  log('未登录读取已拒绝')
}

async function main(args) {
  const includeCancelAccount = args.includes('--include-cancel-account')
  if (args.some(arg => !['--apply', '--include-cancel-account'].includes(arg))) {
    throw Error('仅支持 --apply 和 --include-cancel-account')
  }
  if (!args.includes('--apply')) {
    console.log('预览', envId, Object.keys(collections), targets(includeCancelAccount).join(', '))
    return
  }
  await deploy(await createManager({ envId }), console.log, { includeCancelAccount })
}

if (require.main === module) main(process.argv.slice(2)).catch(e => {
  console.error('留言板部署未完成', e.code || e.message)
  process.exitCode = 1
})

module.exports = { deploy }
