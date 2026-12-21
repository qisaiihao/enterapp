'use strict'
const cloud = require('wx-server-sdk')
const { run } = require('./service')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database({ throwOnNotFound: false })

exports.main = async (event = {}) => {
  try {
    return { success: true, ...await run(db, cloud, event) }
  } catch (error) {
    if (error.boardCode) return { success: false, code: error.boardCode, message: error.message }
    console.error('[boardManager]', event.action, error.code || error.errCode)
    return { success: false, code: 'SERVICE_ERROR', message: '留言板暂时不可用，请稍后重试' }
  }
}
