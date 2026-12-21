'use strict'
const COS = require('cos-nodejs-sdk-v5')

const BUCKET = '636c-cloud1-5gb0pbyl400845f5-1378788263'
const paths = import('./paths.mjs')

// 只为本环境的公开图片签发短期 GET 地址，客户端无需持有存储密钥。
exports.main = async ({ keys } = {}) => {
  if (!Array.isArray(keys) || keys.length > 30) return { success: false }
  const { isPublicImageKey } = await paths
  const cos = new COS({
    SecretId: process.env.TENCENTCLOUD_SECRETID,
    SecretKey: process.env.TENCENTCLOUD_SECRETKEY,
    SecurityToken: process.env.TENCENTCLOUD_SESSIONTOKEN
  })
  const urls = {}
  for (const key of new Set(keys)) {
    if (!isPublicImageKey(key)) continue
    urls[key] = cos.getObjectUrl({
      Bucket: BUCKET, Region: 'ap-shanghai', Key: key, Sign: true, Expires: 900
    })
  }
  return { success: true, urls }
}
