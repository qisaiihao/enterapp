import { callCloudAndUnwrap } from './_shared/cloud-wrapper.js'
import { getCurrentUserId } from '@/utils/auth.js'

export async function boardRequest(action, data = {}, context) {
  const viewer = getCurrentUserId()
  if (!viewer) throw new Error('请先登录')
  const result = await callCloudAndUnwrap('boardManager', { ...data, action }, {
    pageTag: 'board:' + action, context, requireAuth: true, silent: true,
    timeoutMs: action === 'post' ? 80000 : undefined
  }, '留言板暂时不可用')
  if (viewer !== getCurrentUserId()) throw new Error('账号已切换，请重新打开留言板')
  return result
}

export function noteDate(time) {
  const date = new Date(time)
  const pad = value => String(value).padStart(2, '0')
  return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日 ' +
    pad(date.getHours()) + ':' + pad(date.getMinutes())
}
