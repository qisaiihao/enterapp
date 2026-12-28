const { createPostsDatabase, withPostResponse, publicVisibilityWhere } = require('./_lib/posts');
// 管理员功能云函数
const cloud = require('wx-server-sdk')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

const db = createPostsDatabase(cloud.database())
const _ = db.command
const $ = _.aggregate
const ACTIVITY_SUMMARY_MAX_LENGTH = 200
const ACTIVITY_RULES_MAX_LENGTH = 5000
const ACTIVITY_NOTICE_TITLE_MAX_LENGTH = 32
const ACTIVITY_NOTICE_SUMMARY_MAX_LENGTH = 80
const ACTIVITY_NOTICE_KICKER_MAX_LENGTH = 12
const ACTIVITY_NOTICE_MARK_MAX_LENGTH = 2
const ACTIVITY_NOTICE_TONES = ['default', 'cooperation', 'weekly', 'market']
const WEEKLY_TITLE_MAX_LENGTH = 48
const WEEKLY_SHELF_TITLE_MAX_LENGTH = 8
const WEEKLY_SUMMARY_MAX_LENGTH = 200
const WEEKLY_HERO_TEXT_MAX_LENGTH = 120
const WEEKLY_STATUSES = ['draft', 'published', 'archived']
const WEEKLY_COLLECTION_ISSUES = 'weekly_issues'
const WEEKLY_COLLECTION_TOPICS = 'weekly_topics'
const WEEKLY_CONFIG_COLLECTION = 'weekly_configs'
const WEEKLY_FEATURED_CONFIG_DOC_ID = 'featured_issues'
const WEEKLY_RANKING_LIMIT = 10
const BATCH_REPLACE_SAMPLE_LIMIT = 10
const BATCH_REPLACE_COLLECTIONS = [
  {
    value: 'users',
    label: 'users',
    fields: ['_openid', 'poemId', 'nickName', 'phoneNumber', 'githubUsername', 'avatarUrl']
  },
  {
    value: 'posts',
    label: 'posts',
    fields: ['_openid', 'authorName', 'authorAvatar', 'title', 'content', 'publishMode', 'activityId', 'joinActivityId']
  },
  {
    value: 'comments',
    label: 'comments',
    fields: ['_openid', 'postId', 'content', 'authorName', 'replyToCommentId', 'replyToUserId', 'parentCommentId']
  },
  {
    value: 'follows',
    label: 'follows',
    fields: ['followerId', 'followedId']
  },
  {
    value: 'favorites',
    label: 'favorites',
    fields: ['userId', 'postId', 'folderId', 'folderName']
  },
  {
    value: 'messages',
    label: 'messages',
    fields: ['userId', 'fromUserId', 'toUserId', 'postId', 'commentId', 'type']
  },
  {
    value: 'feedback',
    label: 'feedback',
    fields: ['openid', 'poemId', 'status', 'content']
  },
  {
    value: 'activities',
    label: 'activities',
    fields: ['title', 'status', 'creatorOpenid']
  },
  {
    value: '__custom__',
    label: 'custom collection',
    fields: ['__custom__']
  }
]
const {
  normalizeDateInput,
  normalizeStatus,
  normalizeSortWeight,
  normalizeActivityRules,
  normalizeAllowUserSubmission,
  buildAdminActivityView
} = require('./_lib/activity')
const { isAdminByPoemId, listAdminUsersByPoemId } = require('./_lib/admin-auth')
const { candidateFolder, setCandidate, listCandidates } = require('./weekly-candidates')
const { submitPostReport, listPostReports, getPostReport, resolvePostReport } = require('./_lib/post-report')
const { listModerationReviews, getModerationReview, resolveModerationReview } = require('./_lib/moderation-review')
const { normalizeType: normalizeMaterialType, normalizeGroupId, normalizeList: normalizeMaterialList, normalizeGroupList, validateMaterialInput, validateMaterialName, validateGroupInput } = require('./_lib/collage-material')

// 验证管理员权限（通过 poemId）
const actionHandlers = {
  updateContactConfig: (event, openid) => updateContactConfig(event, openid),
  getAllPosts: (event) => getAllPosts(event),
  updatePostType: (event) => updatePostType(event),
  setPostRecommendation: (event) => setPostRecommendation(event),
  deletePost: (event) => deletePost(event),
  listPostReports: (event) => listPostReports(db, event),
  getPostReport: (event) => getPostReport(db, event),
  resolvePostReport: (event, openid) => resolvePostReport(db, event, openid, deletePost),
  listModerationReviews: (event) => listModerationReviews(db, event),
  getModerationReview: (event) => getModerationReview(db, event),
  resolveModerationReview: (event, openid) => resolveModerationReview(db, event, openid),
  getUserPassword: (event) => getUserPassword(event),
  findPostingUser: (event) => findPostingUser(event),
  setPostingBan: (event, openid) => setPostingBan(event, openid),
  getPoetList: (event) => getPoetList(event),
  deletePoet: (event) => deletePoet(event),
  getBatchReplaceConfig: () => getBatchReplaceConfig(),
  previewFieldReplace: (event) => previewFieldReplace(event),
  executeFieldReplace: (event) => executeFieldReplace(event),
  getAdminConfig: () => getAdminConfig(),
  updateAdminConfig: (event) => updateAdminConfig(event),
  listCollageMaterials: (event) => listCollageMaterials(event),
  createCollageMaterial: (event, openid) => createCollageMaterial(event, openid),
  updateCollageMaterial: (event) => updateCollageMaterial(event),
  deleteCollageMaterial: (event) => deleteCollageMaterial(event),
  listCollageMaterialGroups: (event) => listCollageMaterialGroups(event),
  createCollageMaterialGroup: (event, openid) => createCollageMaterialGroup(event, openid),
  renameCollageMaterialGroup: (event) => renameCollageMaterialGroup(event),
  deleteCollageMaterialGroup: (event) => deleteCollageMaterialGroup(event),
  listActivities: (event) => listActivities(event),
  createActivity: (event, openid) => createActivity(event, openid),
  updateActivity: (event, openid) => updateActivity(event, openid),
  setActivityStatus: (event) => setActivityStatus(event),
  deleteActivity: (event) => deleteActivity(event),
  getActivityDetail: (event) => getActivityDetail(event),
  listActivityNotices: (event) => listActivityNotices(event),
  createActivityNotice: (event, openid) => createActivityNotice(event, openid),
  updateActivityNotice: (event, openid) => updateActivityNotice(event, openid),
  setActivityNoticeStatus: (event) => setActivityNoticeStatus(event),
  deleteActivityNotice: (event) => deleteActivityNotice(event),
  listWeeklyIssues: (event) => listWeeklyIssues(event),
  createWeeklyIssue: (event, openid) => createWeeklyIssue(event, openid),
  updateWeeklyIssue: (event, openid) => updateWeeklyIssue(event, openid),
  publishWeeklyIssue: (event, openid) => publishWeeklyIssue(event, openid),
  archiveWeeklyIssue: (event, openid) => setWeeklyIssueStatus(event, openid, 'archived'),
  deleteWeeklyIssue: (event, openid) => deleteWeeklyIssue(event, openid),
  getWeeklyFeaturedIssueIds: () => getWeeklyFeaturedIssueIds(),
  setWeeklyFeaturedIssueIds: (event) => setWeeklyFeaturedIssueIds(event),
  generateWeeklyRanking: (event) => generateWeeklyRanking(event),
  listWeeklyCandidatePosts: (event) => listWeeklyCandidatePosts(event),
  listWeeklySavedCandidates: (event, openid) => listWeeklyCandidatePosts(event, { folderOwner: openid }),
  setWeeklyCandidate: (event, openid) => setCandidate(db, WEEKLY_CONFIG_COLLECTION, openid, event, weeklyPoemWhere()),
  listWeeklySubmissionPosts: (event) => listWeeklyCandidatePosts(event, { submissionsOnly: true }),
  inspectWeeklyPosts: (event) => inspectWeeklyPosts(event),
  releaseWeeklyEdition: (event, openid) => releaseWeeklyEdition(event, openid),
  listWeeklyTopics: (event) => listWeeklyTopics(event),
  createWeeklyTopic: (event, openid) => createWeeklyTopic(event, openid),
  updateWeeklyTopic: (event, openid) => updateWeeklyTopic(event, openid),
  publishWeeklyTopic: (event, openid) => publishWeeklyTopic(event, openid),
  archiveWeeklyTopic: (event, openid) => setWeeklyTopicStatus(event, openid, 'archived')
}

// Cloud function entry
exports.main = async (event, context) => {
  try {
    const action = event.action
    console.log('adminManager action:', action)

    // Get openid from context or event.
    const wxContext = typeof cloud.getWXContext === 'function' ? cloud.getWXContext() : null
    const openid = (wxContext && wxContext.OPENID) || (event.userInfo && event.userInfo.openId) || event.openid

    if (!openid) {
      return {
        success: false,
        error: 'unable to get user openid'
      }
    }

    if (action === 'submitPostReport') {
      return await submitPostReport(db, event, openid, async () => {
        return listAdminUsersByPoemId({ db, command: _, loggerPrefix: 'adminManager' })
      })
    }

    // Verify admin permission.
    const hasAdminPermission = await isAdminByPoemId({ db, command: _, openid, loggerPrefix: 'adminManager' })
    if (!hasAdminPermission) {
      return {
        success: false,
        error: 'permission denied'
      }
    }
    const handler = actionHandlers[action]
    if (!handler) {
      return {
        success: false,
        error: `unknown action: ${action}`
      }
    }
    return await handler(event, openid)
  } catch (error) {
    console.error('adminManager error:', error)
    return {
      success: false,
      error: error.message
    }
  }
}

// Batch replacement config
function getBatchReplaceConfig() {
  return {
    success: true,
    collections: BATCH_REPLACE_COLLECTIONS,
    tips: [
      '仅支持单字段精确匹配替换',
      '当前工具按字符串值进行查找与替换',
      'preview before executing replacement'
    ]
  }
}

const ADMIN_CONFIG_COLLECTION = 'adminConfig'
async function updateContactConfig(event, openid) {
  if (typeof event.qrCode !== 'string' || typeof event.contactText !== 'string') {
    return { success: false, error: '联系方式参数无效' }
  }
  const qrCode = event.qrCode.trim()
  const contactText = event.contactText.trim()
  if (!qrCode.startsWith('cloud://') || qrCode.length > 1024) {
    return { success: false, error: '请先上传微信群二维码' }
  }
  if (!contactText || contactText.length > 2000) {
    return { success: false, error: '请填写联系方式，最多 2000 字' }
  }
  await db.collection(ADMIN_CONFIG_COLLECTION).doc('contact').set({
    data: { qrCode, contactText, updatedAt: db.serverDate(), updatedBy: openid }
  })
  return { success: true }
}

const ADMIN_CONFIG_DOC_ID = 'admin'
const ADMIN_LIST_MAX_LENGTH = 50

async function findPostingUser(event) {
  const poemId = typeof event.poemId === 'string' ? event.poemId.trim() : ''
  if (!poemId || poemId.length > 100) return { success: false, error: '请输入有效的用户诗号' }
  const result = await db.collection('users').where({ poemId }).limit(2).get()
  const users = result.data || []
  if (!users.length) return { success: false, error: '未找到该用户' }
  if (users.length > 1) return { success: false, error: '该诗号对应多个账号，请先核查用户数据' }
  const user = users[0]
  return { success: true, user: {
    poemId: user.poemId,
    nickName: user.nickName || '',
    avatarUrl: user.avatarUrl || '',
    postingBanned: user.postingBanned === true
  } }
}

async function setPostingBan(event, openid) {
  if (typeof event.banned !== 'boolean') return { success: false, error: '封禁状态无效' }
  const lookup = await findPostingUser(event)
  if (!lookup.success) return lookup
  const result = await db.collection('users').where({ poemId: lookup.user.poemId }).limit(1).get()
  const user = result.data && result.data[0]
  if (!user || !user._openid) return { success: false, error: '用户数据无效' }
  await db.collection('users').where({ _openid: user._openid }).update({ data: {
    postingBanned: event.banned,
    postingBanUpdatedAt: db.serverDate(),
    postingBanUpdatedBy: openid
  } })
  return { success: true, user: { ...lookup.user, postingBanned: event.banned } }
}

async function getAdminConfig() {
  try {
    let config
    try {
      const res = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get()
      config = res && res.data
    } catch (e) {
      config = null
    }
    if (!config || !Array.isArray(config.adminPoemIds)) {
      config = { adminPoemIds: [], version: 0 }
    }
    const adminPoemIds = config.adminPoemIds
    let admins = []
    if (adminPoemIds.length > 0) {
      const userRes = await db.collection('users').where({
        poemId: _.in(adminPoemIds)
      }).get()
      const userMap = {}
      ;(userRes.data || []).forEach((u) => {
        if (u && u.poemId && !userMap[u.poemId]) {
          userMap[u.poemId] = u
        }
      })
      admins = adminPoemIds.map((poemId) => {
        const u = userMap[poemId]
        return {
          poemId,
          _openid: u ? u._openid : null,
          nickName: u ? u.nickName : '',
          avatarUrl: u ? u.avatarUrl : ''
        }
      })
    }
    return { success: true, adminPoemIds, admins, version: config.version || 0 }
  } catch (error) {
    console.error('[adminManager] getAdminConfig failed:', error)
    return { success: false, error: `get admin config failed: ${error.message}` }
  }
}

async function updateAdminConfig(event) {
  const adminPoemIds = Array.isArray(event && event.adminPoemIds)
    ? event.adminPoemIds.map((id) => String(id).trim()).filter(Boolean)
    : null
  if (!adminPoemIds) {
    return { success: false, error: 'adminPoemIds param invalid' }
  }
  if (adminPoemIds.length > ADMIN_LIST_MAX_LENGTH) {
    return { success: false, error: `admin count exceeds limit ${ADMIN_LIST_MAX_LENGTH}` }
  }
  try {
    const current = await getAdminConfig()
    const nextVersion = (current.version || 0) + 1
    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).set({
      data: {
        adminPoemIds,
        version: nextVersion,
        updatedAt: new Date()
      }
    })
    return { success: true, adminPoemIds, version: nextVersion }
  } catch (error) {
    console.error('[adminManager] updateAdminConfig failed:', error)
    return { success: false, error: `save admin config failed: ${error.message}` }
  }
}

const COLLAGE_MATERIAL_COLLECTION = 'collage_materials'
const COLLAGE_MATERIAL_GROUP_COLLECTION = 'collage_material_groups'
const COLLAGE_MATERIAL_LIST_LIMIT = 200

async function findCollageMaterialGroup(id) {
  if (!id) return null
  try {
    const res = await db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION).doc(id).get()
    return res && res.data ? res.data : null
  } catch (error) {
    return null
  }
}

async function collageMaterialGroupNameExists(type, name, excludeId = '') {
  const result = await db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION).where({ type, name }).limit(10).get()
  return (result.data || []).some(doc => String(doc._id) !== String(excludeId))
}

async function listCollageMaterials(event = {}) {
  const type = normalizeMaterialType(event.type)
  let query = db.collection(COLLAGE_MATERIAL_COLLECTION)
  if (type) query = query.where({ type })
  const result = await query.orderBy('createdAt', 'desc').limit(COLLAGE_MATERIAL_LIST_LIMIT).get()
  const materials = normalizeMaterialList(result.data)
  console.log('[adminManager] listCollageMaterials:', { type: type || 'all', count: materials.length })
  return { success: true, materials }
}

async function createCollageMaterial(event = {}, openid) {
  const validation = validateMaterialInput(event)
  if (!validation.ok) {
    return { success: false, error: validation.error }
  }
  if (validation.value.groupId) {
    const group = await findCollageMaterialGroup(validation.value.groupId)
    if (!group || normalizeMaterialType(group.type) !== validation.value.type) {
      return { success: false, error: '所选分组不存在，请刷新后重试' }
    }
  }
  const now = db.serverDate()
  const added = await db.collection(COLLAGE_MATERIAL_COLLECTION).add({
    data: {
      ...validation.value,
      createdAt: now,
      updatedAt: now,
      createdBy: openid || ''
    }
  })
  console.log('[adminManager] createCollageMaterial:', { id: added._id, type: validation.value.type, name: validation.value.name, groupId: validation.value.groupId })
  return { success: true, id: added._id, material: { id: added._id, ...validation.value } }
}

async function updateCollageMaterial(event = {}) {
  const id = typeof event.id === 'string' ? event.id.trim() : ''
  if (!id) {
    return { success: false, error: '缺少素材 ID' }
  }
  const hasName = Object.prototype.hasOwnProperty.call(event, 'name')
  const hasGroupId = Object.prototype.hasOwnProperty.call(event, 'groupId')
  if (!hasName && !hasGroupId) {
    return { success: false, error: '没有需要更新的内容' }
  }
  let doc = null
  try {
    const res = await db.collection(COLLAGE_MATERIAL_COLLECTION).doc(id).get()
    doc = res && res.data
  } catch (error) {
    doc = null
  }
  if (!doc) {
    return { success: false, error: '素材不存在或已删除' }
  }
  const data = { updatedAt: db.serverDate() }
  if (hasName) {
    const nameCheck = validateMaterialName(event.name)
    if (!nameCheck.ok) {
      return { success: false, error: nameCheck.error }
    }
    data.name = nameCheck.name
  }
  if (hasGroupId) {
    const groupId = normalizeGroupId(event.groupId)
    if (groupId) {
      const group = await findCollageMaterialGroup(groupId)
      if (!group || normalizeMaterialType(group.type) !== normalizeMaterialType(doc.type)) {
        return { success: false, error: '所选分组不存在，请刷新后重试' }
      }
    }
    data.groupId = groupId
  }
  await db.collection(COLLAGE_MATERIAL_COLLECTION).doc(id).update({ data })
  console.log('[adminManager] updateCollageMaterial:', { id, name: data.name, groupId: data.groupId })
  return { success: true, name: data.name, groupId: data.groupId }
}

async function deleteCollageMaterial(event = {}) {
  const id = typeof event.id === 'string' ? event.id.trim() : ''
  if (!id) {
    return { success: false, error: '缺少素材 ID' }
  }
  let doc = null
  try {
    const res = await db.collection(COLLAGE_MATERIAL_COLLECTION).doc(id).get()
    doc = res && res.data
  } catch (error) {
    doc = null
  }
  if (!doc) {
    return { success: false, error: '素材不存在或已删除' }
  }
  await db.collection(COLLAGE_MATERIAL_COLLECTION).doc(id).remove()
  if (doc.fileID) {
    try {
      await cloud.deleteFile({ fileList: [doc.fileID] })
    } catch (error) {
      // 文档已删除，云端文件残留不影响用户端，记录后继续返回成功。
      console.error('[adminManager] deleteCollageMaterial 云文件删除失败:', error)
    }
  }
  console.log('[adminManager] deleteCollageMaterial:', { id })
  return { success: true }
}

async function listCollageMaterialGroups(event = {}) {
  const type = normalizeMaterialType(event.type)
  let query = db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION)
  if (type) query = query.where({ type })
  const result = await query.orderBy('createdAt', 'asc').limit(COLLAGE_MATERIAL_LIST_LIMIT).get()
  const groups = normalizeGroupList(result.data)
  console.log('[adminManager] listCollageMaterialGroups:', { type: type || 'all', count: groups.length })
  return { success: true, groups }
}

async function createCollageMaterialGroup(event = {}, openid) {
  const validation = validateGroupInput(event)
  if (!validation.ok) {
    return { success: false, error: validation.error }
  }
  if (await collageMaterialGroupNameExists(validation.value.type, validation.value.name)) {
    return { success: false, error: '已存在同名分组' }
  }
  const now = db.serverDate()
  const added = await db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION).add({
    data: {
      ...validation.value,
      sort: Date.now(),
      createdAt: now,
      updatedAt: now,
      createdBy: openid || ''
    }
  })
  console.log('[adminManager] createCollageMaterialGroup:', { id: added._id, type: validation.value.type, name: validation.value.name })
  return { success: true, id: added._id, group: { id: added._id, ...validation.value } }
}

async function renameCollageMaterialGroup(event = {}) {
  const id = typeof event.id === 'string' ? event.id.trim() : ''
  if (!id) {
    return { success: false, error: '缺少分组 ID' }
  }
  const group = await findCollageMaterialGroup(id)
  if (!group) {
    return { success: false, error: '分组不存在或已删除' }
  }
  const validation = validateGroupInput({ type: group.type, name: event.name })
  if (!validation.ok) {
    return { success: false, error: validation.error }
  }
  if (await collageMaterialGroupNameExists(group.type, validation.value.name, id)) {
    return { success: false, error: '已存在同名分组' }
  }
  await db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION).doc(id).update({
    data: { name: validation.value.name, updatedAt: db.serverDate() }
  })
  console.log('[adminManager] renameCollageMaterialGroup:', { id, name: validation.value.name })
  return { success: true }
}

async function deleteCollageMaterialGroup(event = {}) {
  const id = typeof event.id === 'string' ? event.id.trim() : ''
  if (!id) {
    return { success: false, error: '缺少分组 ID' }
  }
  const group = await findCollageMaterialGroup(id)
  if (!group) {
    return { success: false, error: '分组不存在或已删除' }
  }
  const countResult = await db.collection(COLLAGE_MATERIAL_COLLECTION).where({ groupId: id }).count()
  const total = countResult.total || 0
  if (total > 0) {
    return { success: false, error: `分组下还有 ${total} 个素材，请先移动或删除` }
  }
  await db.collection(COLLAGE_MATERIAL_GROUP_COLLECTION).doc(id).remove()
  console.log('[adminManager] deleteCollageMaterialGroup:', { id })
  return { success: true }
}

async function previewFieldReplace(event) {
  const params = normalizeBatchReplaceParams(event)
  if (!params.success) {
    return params
  }

  try {
    const collectionRef = db.collection(params.collectionName)
    const whereCondition = {
      [params.fieldName]: params.findValue
    }
    const [countRes, sampleRes] = await Promise.all([
      collectionRef.where(whereCondition).count(),
      collectionRef.where(whereCondition).limit(BATCH_REPLACE_SAMPLE_LIMIT).get()
    ])

    return {
      success: true,
      mode: 'preview',
      collectionName: params.collectionName,
      fieldName: params.fieldName,
      findValue: params.findValue,
      replaceValue: params.replaceValue,
      matchedCount: countRes.total || 0,
      sampleDocs: sampleRes.data || []
    }
  } catch (error) {
    console.error('[adminManager] previewFieldReplace failed:', error)
    return {
      success: false,
      error: `预览失败`
    }
  }
}

async function executeFieldReplace(event) {
  const params = normalizeBatchReplaceParams(event)
  if (!params.success) {
    return params
  }

  try {
    const collectionRef = db.collection(params.collectionName)
    const whereCondition = {
      [params.fieldName]: params.findValue
    }

    const [countRes, sampleRes] = await Promise.all([
      collectionRef.where(whereCondition).count(),
      collectionRef.where(whereCondition).limit(BATCH_REPLACE_SAMPLE_LIMIT).get()
    ])

    const matchedCount = countRes.total || 0
    if (!matchedCount) {
      return {
        success: true,
        mode: 'execute',
        collectionName: params.collectionName,
        fieldName: params.fieldName,
        findValue: params.findValue,
        replaceValue: params.replaceValue,
        matchedCount: 0,
        updatedCount: 0,
        sampleDocs: [],
        message: 'no matching records'
      }
    }

    const updateRes = await collectionRef.where(whereCondition).update({
      data: {
        [params.fieldName]: params.replaceValue
      }
    })

    return {
      success: true,
      mode: 'execute',
      collectionName: params.collectionName,
      fieldName: params.fieldName,
      findValue: params.findValue,
      replaceValue: params.replaceValue,
      matchedCount,
      updatedCount: (updateRes && updateRes.stats && updateRes.stats.updated) || 0,
      sampleDocs: sampleRes.data || [],
      message: '批量替换完成'
    }
  } catch (error) {
    console.error('[adminManager] executeFieldReplace failed:', error)
    return {
      success: false,
      error: `执行替换失败`
    }
  }
}

function normalizeBatchReplaceParams(event = {}) {
  const collectionName = normalizeCollectionName(event.collectionName || event.collection)
  const fieldName = normalizeFieldName(event.fieldName || event.field)
  const findValue = normalizeReplaceValue(event.findValue)
  const replaceValue = normalizeReplaceValue(event.replaceValue, { allowEmpty: true })

  if (!collectionName) {
    return {
      success: false,
      error: '请选择集合名称'
    }
  }

  if (!fieldName) {
    return {
      success: false,
      error: '请选择字段名称'
    }
  }

  if (findValue === '') {
    return {
      success: false,
      error: 'search value cannot be empty'
    }
  }

  if (findValue === replaceValue) {
    return {
      success: false,
      error: 'search and replacement values cannot be the same'
    }
  }

  return {
    success: true,
    collectionName,
    fieldName,
    findValue,
    replaceValue
  }
}

function normalizeCollectionName(value) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized) return ''
  return /^[A-Za-z0-9_-]+$/.test(normalized) ? normalized : ''
}

function normalizeFieldName(value) {
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (!normalized) return ''
  return /^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/.test(normalized) ? normalized : ''
}

function normalizeReplaceValue(value, { allowEmpty = false } = {}) {
  if (value === null || value === undefined) {
    return allowEmpty ? '' : ''
  }
  const normalized = String(value)
  if (!allowEmpty && normalized === '') {
    return ''
  }
  return normalized
}

async function getAllPosts(data) {
  const { page = 0, pageSize = 20, postType = 'all' } = data
  const safePage = Number.isFinite(Number(page)) ? Math.max(0, Math.floor(Number(page))) : 0
  const safePageSize = Number.isFinite(Number(pageSize)) ? Math.min(50, Math.max(1, Math.floor(Number(pageSize)))) : 20
  if (!['all', 'normal', 'original', 'non-original', 'discussion'].includes(postType)) {
    return { success: false, error: '帖子类型无效' }
  }
  // 与下方展示分类一致：讨论优先，其次按诗歌/原创标志分类。
  // neq(true) 同时兼容旧帖缺少布尔字段的情况。
  const filters = {}
  if (data.onlyNotRecommended === true) filters.recommendationDisabled = true
  if (postType === 'discussion') {
    filters.isDiscussion = true
  } else if (postType !== 'all') {
    filters.isDiscussion = _.neq(true)
    filters.isPoem = postType === 'normal' ? _.neq(true) : true
    if (postType === 'original') filters.isOriginal = true
    if (postType === 'non-original') filters.isOriginal = _.neq(true)
  }
  
  try {
    const result = await db.collection('posts')
      .where(filters)
      .orderBy('createTime', 'desc')
      .skip(safePage * safePageSize)
      .limit(safePageSize + 1)
      .get()
    
    // Add postType for frontend display.
    const posts = result.data.slice(0, safePageSize).map(post => {
      let postType = 'normal'
      
      if (post.isDiscussion === true) {
        postType = 'discussion'
      } else if (post.isPoem === true) {
        if (post.isOriginal === true) {
          postType = 'original'
        } else {
          postType = 'non-original'
        }
      }
      
      return {
        ...post,
        recommendationDisabled: post.recommendationDisabled === true,
        postType
      }
    })
    
    return {
      success: true,
      posts,
      hasMore: result.data.length > safePageSize
    }
  } catch (error) {
    console.error('获取帖子列表失败:', error)
    return {
      success: false,
      error: '获取帖子列表失败'
    }
  }
}

// 只修改管理员的分发开关。作者的可见范围、审核状态、发帖及编辑时间均保持不变。
async function setPostRecommendation(data) {
  const postId = typeof data.postId === 'string' ? data.postId.trim() : ''
  const { recommendationDisabled } = data
  if (!postId || postId.length > 128 || typeof recommendationDisabled !== 'boolean') {
    return { success: false, error: '帖子 ID 或推荐设置无效' }
  }
  const target = db.collection('posts').where({ _id: postId, isDeleted: _.neq(true) })
  const result = await target.update({
    data: { recommendationDisabled: recommendationDisabled ? true : _.remove() }
  })
  // 重试同一设置时，数据库可能报告没有变更。
  if (!result.stats.updated && !(await target.count()).total) {
    return { success: false, error: '帖子不存在或已删除' }
  }
  return { success: true, postId, recommendationDisabled }
}

// 更新帖子类型
async function updatePostType(data) {
  const { postId, postType } = data
  
  if (!postId || !postType) {
    return {
      success: false,
      error: '缺少必要参数'
    }
  }
  
  // 验证帖子类型
  const validTypes = ['normal', 'original', 'non-original', 'discussion']
  if (!validTypes.includes(postType)) {
    return {
      success: false,
      error: 'invalid post type'
    }
  }
  
  try {
    // Build update payload from postType.
    let updateData = {
      updateTime: new Date()
    }
    
    if (postType === 'discussion') {
      updateData.isDiscussion = true
      updateData.isPoem = false
      updateData.isOriginal = false
    } else if (postType === 'original') {
      updateData.isDiscussion = false
      updateData.isPoem = true
      updateData.isOriginal = true
    } else if (postType === 'non-original') {
      updateData.isDiscussion = false
      updateData.isPoem = true
      updateData.isOriginal = false
    } else { // normal
      updateData.isDiscussion = false
      updateData.isPoem = false
      updateData.isOriginal = false
    }
    
    await db.collection('posts').doc(postId).update({
      data: updateData
    })
    
    return {
      success: true,
      message: '帖子类型更新成功'
    }
  } catch (error) {
    console.error('更新帖子类型失败:', error)
    return {
      success: false,
      error: '更新帖子类型失败'
    }
  }
}

// 删除帖子
async function deletePost(data) {
  const { postId } = data
  
  if (!postId) {
    return {
      success: false,
      error: '缺少帖子ID'
    }
  }
  
  try {
    // 删除帖子
    await require('./_lib/post-cleanup').deletePost(db, postId, { admin: true })

    return {
      success: true,
      message: '帖子删除成功'
    }
  } catch (error) {
    console.error('删除帖子失败:', error)
    return {
      success: false,
      error: '删除帖子失败'
    }
  }
}

// 查询用户密码
async function getUserPassword(data) {
  const { query } = data
  
  if (!query) {
    return {
      success: false,
      error: '请输入昵称或poemid'
    }
  }
  
  try {
    // 先尝试按poemId查询
    let result = await db.collection('users').where({
      poemId: query
    }).get()
    
    // 如果没找到，再按昵称查询
    if (result.data.length === 0) {
      result = await db.collection('users').where({
        nickName: query
      }).get()
    }
    
    if (result.data.length === 0) {
      return {
        success: false,
        error: '未找到该用户'
      }
    }
    
    const user = result.data[0]
    
    return {
      success: true,
      user: {
        nickName: user.nickName,
        poemId: user.poemId,
        password: user.password || 'not set'
      }
    }
  } catch (error) {
    console.error('查询用户失败:', error)
    return {
      success: false,
      error: '查询用户失败'
    }
  }
}

// 获取诗人列表
async function getPoetList(data) {
  const { offset = 0, limit = 20 } = data
  
  try {
    const result = await db.collection('poets')
      .orderBy('updateTime', 'desc')
      .skip(offset)
      .limit(limit)
      .get()
    
    // Count works for each poet.
    const poets = await Promise.all(result.data.map(async (poet) => {
      try {
        const countResult = await db.collection('posts')
          .where({
            author: poet.name,
            isPoem: true,
            isOriginal: false
          })
          .count()
        
        return {
          ...poet,
          postCount: countResult.total || 0
        }
      } catch (err) {
        console.error('统计诗人作品数失败:', err)
        return {
          ...poet,
          postCount: 0
        }
      }
    }))
    
    return {
      success: true,
      poets
    }
  } catch (error) {
    console.error('获取诗人列表失败:', error)
    return {
      success: false,
      error: '获取诗人列表失败'
    }
  }
}

// 删除诗人
async function deletePoet(data) {
  const { poetId } = data
  
  if (!poetId) {
    return {
      success: false,
      error: '缺少诗人ID'
    }
  }
  
  try {
    // 删除诗人记录
    await db.collection('poets').doc(poetId).remove()
    
    return {
      success: true,
      message: '诗人删除成功'
    }
  } catch (error) {
    console.error('删除诗人失败:', error)
    return {
      success: false,
      error: '删除诗人失败'
    }
  }
}

// List activities for admin.
async function listActivities(data) {
  const {
    skip = 0,
    limit = 20,
    status = '',
    includeDeleted = false
  } = data || {}

  try {
    const safeSkip = Math.max(0, Number(skip) || 0)
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20))

    const where = {}
    if (!includeDeleted) where.isDeleted = _.neq(true)
    if (status) {
      const safeStatus = normalizeStatus(status)
      if (!safeStatus) {
        return { success: false, error: 'invalid activity status' }
      }
      where.status = safeStatus
    }

    const [countRes, listRes] = await Promise.all([
      db.collection('activities').where(where).count(),
      db.collection('activities')
        .where(where)
        .orderBy('sortWeight', 'desc')
        .orderBy('startTime', 'desc')
        .skip(safeSkip)
        .limit(safeLimit)
        .get()
    ])

    const activities = (listRes.data || []).map((activity) => buildAdminActivityView(activity))
    const total = countRes.total || 0

    return {
      success: true,
      activities,
      total,
      hasMore: safeSkip + activities.length < total
    }
  } catch (error) {
    console.error('获取活动列表失败:', error)
    return {
      success: false,
      error: '获取活动列表失败'
    }
  }
}

// 创建活动
async function createActivity(data, openid) {
  const {
    title = '',
    summary = '',
    rules = '',
    coverImage = '',
    startTime,
    endTime,
    status = 'draft',
    sortWeight = 0,
    allowUserSubmission = true
  } = data || {}

  const safeTitle = String(title || '').trim()
  const safeSummary = String(summary || '').trim().slice(0, ACTIVITY_SUMMARY_MAX_LENGTH)
  const safeRules = normalizeActivityRules(rules, ACTIVITY_RULES_MAX_LENGTH)
  const safeCover = String(coverImage || '').trim()
  const safeStart = normalizeDateInput(startTime)
  const safeEnd = normalizeDateInput(endTime)
  const safeStatus = normalizeStatus(status || 'draft')
  const safeSortWeight = normalizeSortWeight(sortWeight, 0)
  const safeAllowUserSubmission = normalizeAllowUserSubmission(allowUserSubmission, true)

  if (!safeTitle) return { success: false, error: '活动标题不能为空' }
  if (!safeStart || !safeEnd) return { success: false, error: '活动开始/结束时间无效' }
  if (safeEnd.getTime() < safeStart.getTime()) {
    return { success: false, error: 'activity end time cannot be earlier than start time' }
  }
  if (!safeStatus) return { success: false, error: 'invalid activity status' }

  try {
    const now = new Date()
    const payload = {
      title: safeTitle,
      summary: safeSummary,
      rules: safeRules,
      coverImage: safeCover,
      startTime: safeStart,
      endTime: safeEnd,
      status: safeStatus,
      sortWeight: safeSortWeight,
      allowUserSubmission: safeAllowUserSubmission,
      postCount: 0,
      lastPostTime: null,
      createdBy: openid,
      createdAt: now,
      updatedAt: now,
      isDeleted: false
    }

    const addRes = await db.collection('activities').add({ data: payload })
    return {
      success: true,
      activityId: addRes._id,
      activity: buildAdminActivityView({ _id: addRes._id, ...payload })
    }
  } catch (error) {
    console.error('创建活动失败:', error)
    return {
      success: false,
      error: '创建活动失败'
    }
  }
}

// 更新活动
async function updateActivity(data, openid) {
  const { activityId } = data || {}
  if (!activityId) {
    return { success: false, error: '缺少活动ID' }
  }

  try {
    const docRes = await db.collection('activities').doc(activityId).get()
    if (!docRes.data || docRes.data.isDeleted === true) {
      return { success: false, error: 'activity not found' }
    }
    const current = docRes.data

    const updateData = {}
    if (Object.prototype.hasOwnProperty.call(data, 'title')) {
      const safeTitle = String(data.title || '').trim()
      if (!safeTitle) return { success: false, error: '活动标题不能为空' }
      updateData.title = safeTitle
    }
    if (Object.prototype.hasOwnProperty.call(data, 'summary')) {
      updateData.summary = String(data.summary || '').trim().slice(0, ACTIVITY_SUMMARY_MAX_LENGTH)
    }
    if (Object.prototype.hasOwnProperty.call(data, 'rules')) {
      updateData.rules = normalizeActivityRules(data.rules, ACTIVITY_RULES_MAX_LENGTH)
    }
    if (Object.prototype.hasOwnProperty.call(data, 'coverImage')) {
      updateData.coverImage = String(data.coverImage || '').trim()
    }
    if (Object.prototype.hasOwnProperty.call(data, 'sortWeight')) {
      updateData.sortWeight = normalizeSortWeight(data.sortWeight, current.sortWeight || 0)
    }
    if (Object.prototype.hasOwnProperty.call(data, 'status')) {
      const safeStatus = normalizeStatus(data.status)
      if (!safeStatus) return { success: false, error: 'invalid activity status' }
      updateData.status = safeStatus
    }
    if (Object.prototype.hasOwnProperty.call(data, 'allowUserSubmission')) {
      updateData.allowUserSubmission = normalizeAllowUserSubmission(
        data.allowUserSubmission,
        normalizeAllowUserSubmission(current.allowUserSubmission, true)
      )
    }

    const nextStart = Object.prototype.hasOwnProperty.call(data, 'startTime')
      ? normalizeDateInput(data.startTime)
      : normalizeDateInput(current.startTime)
    const nextEnd = Object.prototype.hasOwnProperty.call(data, 'endTime')
      ? normalizeDateInput(data.endTime)
      : normalizeDateInput(current.endTime)

    if (!nextStart || !nextEnd) {
      return { success: false, error: '活动开始/结束时间无效' }
    }
    if (nextEnd.getTime() < nextStart.getTime()) {
      return { success: false, error: 'activity end time cannot be earlier than start time' }
    }

    if (Object.prototype.hasOwnProperty.call(data, 'startTime')) updateData.startTime = nextStart
    if (Object.prototype.hasOwnProperty.call(data, 'endTime')) updateData.endTime = nextEnd

    if (Object.keys(updateData).length === 0) {
      return { success: false, error: '没有可更新的字段' }
    }

    updateData.updatedAt = new Date()
    updateData.updatedBy = openid

    await db.collection('activities').doc(activityId).update({ data: updateData })
    return {
      success: true,
      message: '活动更新成功'
    }
  } catch (error) {
    console.error('更新活动失败:', error)
    return {
      success: false,
      error: '更新活动失败'
    }
  }
}

// Update activity status.
async function setActivityStatus(data) {
  const { activityId, status } = data || {}
  if (!activityId) return { success: false, error: '缺少活动ID' }
  const safeStatus = normalizeStatus(status)
  if (!safeStatus) return { success: false, error: 'invalid activity status' }

  try {
    await db.collection('activities').doc(activityId).update({
      data: {
        status: safeStatus,
        updatedAt: new Date()
      }
    })
    return {
      success: true,
      message: 'activity status updated'
    }
  } catch (error) {
    console.error('更新活动状态失败:', error)
    return {
      success: false,
      error: 'failed to update activity status'
    }
  }
}

// 删除活动（软删）
async function deleteActivity(data) {
  const { activityId } = data || {}
  if (!activityId) return { success: false, error: '缺少活动ID' }

  try {
    await db.collection('activities').doc(activityId).update({
      data: {
        isDeleted: true,
        status: 'archived',
        updatedAt: new Date()
      }
    })
    return {
      success: true,
      message: '活动删除成功'
    }
  } catch (error) {
    console.error('删除活动失败:', error)
    return {
      success: false,
      error: '删除活动失败'
    }
  }
}

// 获取活动详情
async function getActivityDetail(data) {
  const { activityId } = data || {}
  if (!activityId) return { success: false, error: '缺少活动ID' }

  try {
    const res = await db.collection('activities').doc(activityId).get()
    if (!res.data || res.data.isDeleted === true) {
      return { success: false, error: 'activity not found' }
    }
    return {
      success: true,
      activity: buildAdminActivityView(res.data)
    }
  } catch (error) {
    console.error('获取活动详情失败:', error)
    return {
      success: false,
      error: '获取活动详情失败'
    }
  }
}

function normalizeActivityNoticeTone(value) {
  const tone = String(value || 'default').trim()
  return ACTIVITY_NOTICE_TONES.includes(tone) ? tone : 'default'
}

function normalizeActivityNoticeStatus(value) {
  const status = String(value || 'draft').trim()
  return ['draft', 'published', 'archived'].includes(status) ? status : ''
}

function buildActivityNoticeView(notice = {}) {
  return {
    _id: notice._id,
    kicker: notice.kicker || '',
    title: notice.title || '',
    summary: notice.summary || '',
    mark: notice.mark || '',
    image: notice.image || '',
    linkUrl: notice.linkUrl || '',
    tone: normalizeActivityNoticeTone(notice.tone),
    status: notice.status || 'draft',
    sortWeight: Number(notice.sortWeight) || 0,
    createdBy: notice.createdBy || '',
    createdAt: notice.createdAt || null,
    updatedAt: notice.updatedAt || null,
    isDeleted: notice.isDeleted === true
  }
}

async function ensureActivityNoticeCollection() {
  try {
    await db.createCollection('activity_notices')
  } catch (error) {
    const message = String((error && (error.errMsg || error.message)) || '')
    if (
      (error && error.errCode === -501001) ||
      message.includes('already exists') ||
      message.includes('collection exists') ||
      message.includes('duplicate')
    ) {
      return
    }
    try {
      await db.collection('activity_notices').limit(1).get()
      return
    } catch (_) {}
    throw error
  }
}

function buildActivityNoticePayload(data = {}, current = {}) {
  const payload = {}

  if (Object.prototype.hasOwnProperty.call(data, 'kicker')) {
    payload.kicker = String(data.kicker || '').trim().slice(0, ACTIVITY_NOTICE_KICKER_MAX_LENGTH)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'title')) {
    const title = String(data.title || '').trim().slice(0, ACTIVITY_NOTICE_TITLE_MAX_LENGTH)
    if (!title) return { error: '公告标题不能为空' }
    payload.title = title
  }
  if (Object.prototype.hasOwnProperty.call(data, 'summary')) {
    payload.summary = String(data.summary || '').trim().slice(0, ACTIVITY_NOTICE_SUMMARY_MAX_LENGTH)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'mark')) {
    payload.mark = String(data.mark || '').trim().slice(0, ACTIVITY_NOTICE_MARK_MAX_LENGTH)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'image')) {
    const image = String(data.image || '').trim()
    if (image && !image.startsWith('cloud://')) return { error: 'invalid notice image' }
    payload.image = image
  }
  if (Object.prototype.hasOwnProperty.call(data, 'linkUrl')) {
    const url = typeof data.linkUrl === 'string' ? data.linkUrl.trim() : ''
    const valid = url.length <= 2048 && !/[\s\\\u0000-\u001f\u007f]/.test(url) && (
      /^https?:\/\/[^/?#@]+(?:[/?#].*)?$/i.test(url) ||
      /^\/(?:pages|pages-[a-z-]+)\/[a-zA-Z0-9_/-]+(?:\?[^#]*)?$/.test(url)
    )
    if (url && !valid) return { error: '请填写有效的网页链接或站内页面地址' }
    payload.linkUrl = url
  }
  if (Object.prototype.hasOwnProperty.call(data, 'tone')) {
    payload.tone = normalizeActivityNoticeTone(data.tone)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'sortWeight')) {
    payload.sortWeight = normalizeSortWeight(data.sortWeight, current.sortWeight || 0)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'status')) {
    const status = normalizeActivityNoticeStatus(data.status)
    if (!status) return { error: 'invalid notice status' }
    payload.status = status
  }

  return { payload }
}

async function listActivityNotices(data) {
  const {
    skip = 0,
    limit = 20,
    status = '',
    includeDeleted = false
  } = data || {}

  try {
    await ensureActivityNoticeCollection()
    const safeSkip = Math.max(0, Number(skip) || 0)
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20))

    const where = {}
    if (!includeDeleted) where.isDeleted = _.neq(true)
    if (status) {
      const safeStatus = normalizeActivityNoticeStatus(status)
      if (!safeStatus) return { success: false, error: 'invalid notice status' }
      where.status = safeStatus
    }

    const [countRes, listRes] = await Promise.all([
      db.collection('activity_notices').where(where).count(),
      db.collection('activity_notices')
        .where(where)
        .orderBy('sortWeight', 'desc')
        .orderBy('updatedAt', 'desc')
        .skip(safeSkip)
        .limit(safeLimit)
        .get()
    ])

    const notices = (listRes.data || []).map((notice) => buildActivityNoticeView(notice))
    return {
      success: true,
      notices,
      total: countRes.total || 0,
      hasMore: safeSkip + notices.length < (countRes.total || 0)
    }
  } catch (error) {
    console.error('获取活动公告列表失败:', error)
    return {
      success: false,
      error: '获取活动公告列表失败'
    }
  }
}

async function createActivityNotice(data, openid) {
  const { payload, error } = buildActivityNoticePayload({
    kicker: data && data.kicker,
    title: data && data.title,
    summary: data && data.summary,
    mark: data && data.mark,
    image: data && data.image,
    linkUrl: data && data.linkUrl,
    tone: data && data.tone,
    sortWeight: data && data.sortWeight,
    status: data && (data.status || 'draft')
  })
  if (error) return { success: false, error }
  if (!payload.title) return { success: false, error: '公告标题不能为空' }

  try {
    await ensureActivityNoticeCollection()
    const now = new Date()
    const doc = {
      kicker: payload.kicker || '公告',
      title: payload.title,
      summary: payload.summary || '',
      mark: payload.mark || '',
      image: payload.image || '',
      linkUrl: payload.linkUrl || '',
      tone: payload.tone || 'default',
      status: payload.status || 'draft',
      sortWeight: Number(payload.sortWeight) || 0,
      createdBy: openid,
      createdAt: now,
      updatedAt: now,
      isDeleted: false
    }
    const addRes = await db.collection('activity_notices').add({ data: doc })
    return {
      success: true,
      noticeId: addRes._id,
      notice: buildActivityNoticeView({ _id: addRes._id, ...doc })
    }
  } catch (err) {
    console.error('创建活动公告失败:', err)
    return {
      success: false,
      error: '创建活动公告失败'
    }
  }
}

async function updateActivityNotice(data, openid) {
  const noticeId = data && data.noticeId
  if (!noticeId) return { success: false, error: '缺少公告ID' }

  try {
    await ensureActivityNoticeCollection()
    const docRes = await db.collection('activity_notices').doc(noticeId).get()
    if (!docRes.data || docRes.data.isDeleted === true) {
      return { success: false, error: 'notice not found' }
    }

    const { payload, error } = buildActivityNoticePayload(data, docRes.data)
    if (error) return { success: false, error }
    if (Object.keys(payload).length === 0) {
      return { success: false, error: '没有可更新的字段' }
    }

    payload.updatedAt = new Date()
    payload.updatedBy = openid

    await db.collection('activity_notices').doc(noticeId).update({ data: payload })
    return {
      success: true,
      message: '公告更新成功'
    }
  } catch (err) {
    console.error('更新活动公告失败:', err)
    return {
      success: false,
      error: '更新活动公告失败'
    }
  }
}

async function setActivityNoticeStatus(data) {
  const noticeId = data && data.noticeId
  const safeStatus = normalizeActivityNoticeStatus(data && data.status)
  if (!noticeId) return { success: false, error: '缺少公告ID' }
  if (!safeStatus) return { success: false, error: 'invalid notice status' }

  try {
    await ensureActivityNoticeCollection()
    await db.collection('activity_notices').doc(noticeId).update({
      data: {
        status: safeStatus,
        updatedAt: new Date()
      }
    })
    return {
      success: true,
      message: 'notice status updated'
    }
  } catch (err) {
    console.error('更新活动公告状态失败:', err)
    return {
      success: false,
      error: 'failed to update notice status'
    }
  }
}

async function deleteActivityNotice(data) {
  const noticeId = data && data.noticeId
  if (!noticeId) return { success: false, error: '缺少公告ID' }

  try {
    await ensureActivityNoticeCollection()
    await db.collection('activity_notices').doc(noticeId).update({
      data: {
        isDeleted: true,
        status: 'archived',
        updatedAt: new Date()
      }
    })
    return {
      success: true,
      message: '公告删除成功'
    }
  } catch (err) {
    console.error('删除活动公告失败:', err)
    return {
      success: false,
      error: '删除活动公告失败'
    }
  }
}

function normalizeWeeklyStatus(value) {
  const status = String(value || 'draft').trim()
  return WEEKLY_STATUSES.includes(status) ? status : ''
}

function normalizeWeeklyDate(value) {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const compact = trimmed.match(/^(\d{4})(\d{2})(\d{2})$/)
    if (compact) {
      return normalizeDateInput(`${compact[1]}-${compact[2]}-${compact[3]}`)
    }
    const ymd = trimmed.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
    if (ymd) {
      return normalizeDateInput(`${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`)
    }
    return normalizeDateInput(trimmed)
  }
  return normalizeDateInput(value)
}

function getWeeklyPeriodBounds(periodStart, periodEnd) {
  const start = normalizeWeeklyDate(periodStart)
  const end = normalizeWeeklyDate(periodEnd)
  if (!start || !end) return null
  const safeStart = new Date(start)
  const safeEnd = new Date(end)
  safeStart.setHours(0, 0, 0, 0)
  safeEnd.setHours(23, 59, 59, 999)
  if (safeEnd.getTime() < safeStart.getTime()) return null
  return { start: safeStart, end: safeEnd }
}

function normalizeStringArray(value, max = 100) {
  const source = Array.isArray(value)
    ? value
    : String(value || '')
        .split(/[\n,，\s]+/)
        .filter(Boolean)
  return [...new Set(source.map(item => String(item || '').trim()).filter(Boolean))].slice(0, max)
}

function normalizeHeroItems(value) {
  const source = Array.isArray(value) ? value : []
  return source
    .map((item, index) => {
      const rawText = typeof item === 'string' ? item : (item && item.text)
      const text = String(rawText || '').trim().slice(0, WEEKLY_HERO_TEXT_MAX_LENGTH)
      return text
        ? {
            value: (item && item.value) || `hero-${index + 1}`,
            text
          }
        : null
    })
    .filter(Boolean)
    .slice(0, 6)
}

function formatDateRange(start, end) {
  const format = (value) => {
    const date = normalizeWeeklyDate(value)
    if (!date) return ''
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}${m}${d}`
  }
  const s = format(start)
  const e = format(end)
  return s && e ? `${s}-${e}` : ''
}

function buildPostSnapshot(post = {}, rank = 0) {
  const content = String(post.content || '')
  const firstLines = content
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 4)
  const copy = firstLines.length ? firstLines.join('\n') : String(post.title || 'Untitled')
  const votes = Number(post.votes) || 0
  const comments = Number(post.commentCount || post.comments) || 0
  const viewScore = Number(post.viewScore) || 0
  const imageUrls = Array.isArray(post.imageUrls)
    ? post.imageUrls
    : (post.imageUrl ? [post.imageUrl] : [])
  const originalImageUrls = Array.isArray(post.originalImageUrls)
    ? post.originalImageUrls
    : (post.originalImageUrl ? [post.originalImageUrl] : [])
  return {
    postId: post._id || post.postId || '',
    rank,
    title: post.title || 'Untitled',
    content: post.content || '',
    copy,
    authorName: post.authorName || post.authorNameSnapshot || post.author || '匿名用户',
    authorAvatar: post.authorAvatar || post.authorAvatarSnapshot || '',
    authorSignature: post.isAnonymous ? '' : post.authorSignature || '',
    isAnonymous: !!post.isAnonymous,
    isOriginal: post.isOriginal !== false,
    signatureLayout: post.signatureLayout || null,
    backgroundColor: post.backgroundColor || '',
    textColor: post.textColor || '',
    imageUrl: post.imageUrl || post.poemBgImage || imageUrls[0] || '',
    imageUrls,
    originalImageUrl: post.originalImageUrl || originalImageUrls[0] || '',
    originalImageUrls,
    poemBgImage: post.poemBgImage || '',
    votes,
    comments,
    views: Number(post.views || post.viewCount || viewScore) || 0,
    score: Number(post.score) || votes * 3 + comments * 2 + viewScore,
    createTime: post.createTime || null
  }
}

async function fetchPostsByIds(postIds = []) {
  const ids = normalizeStringArray(postIds, 100)
  if (!ids.length) return []
  const result = await db.collection('posts')
    .where({
      _id: _.in(ids),
      ...weeklyPostWhere()
    })
    .limit(ids.length)
    .get()
  const byId = new Map((result.data || []).map(post => [post._id, post]))
  return ids.map(id => byId.get(id)).filter(Boolean)
}

async function buildSelectedPostSnapshots(postIds = []) {
  const posts = await fetchPostsByIds(postIds)
  return posts.map((post, index) => buildPostSnapshot(post, index + 1))
}

// 只给编辑端返回阅读所需的字段，不把整条帖子、账号标识写入草稿或公开快照。
function buildEditorPost(post, rank) {
  const card = buildPostSnapshot(post, rank)
  const blocks = post.seriesBlocks?.length ? post.seriesBlocks : post.seriesPoems
  const parts = Array.isArray(blocks) ? blocks.filter(Boolean) : []
  const highlights = item => {
    const lines = (Array.isArray(item.highlightLines) ? item.highlightLines : [])
      .filter(line => typeof line === 'string' && line.trim())
    return lines.length ? lines : [item.highlightSentence || '']
  }
  const direct = highlights(post)
  const lines = direct.some(Boolean) ? direct : parts.flatMap(highlights)
  card.copy = lines.join('\n').split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n') || card.copy
  card.seriesBlocks = parts.map(item => ({ subtitle: item.subtitle || '', content: item.content || '' }))
  card.activityTitle = post.joinedActivityTitleSnapshot || ''
  card.activityId = post.joinedActivityId || ''
  return card
}

async function inspectWeeklyPosts({ postIds } = {}) {
  if (!Array.isArray(postIds) || postIds.length > 100) return { success: false, error: '每次最多核对 100 首作品' }
  const rows = await fetchPostsByIds(postIds)
  const counts = new Map()
  for (const post of rows) {
    if (post._openid && !post.isAnonymous) counts.set(post._openid, (counts.get(post._openid) || 0) + 1)
  }
  return {
    success: true,
    posts: rows.map((post, index) => ({
      ...buildEditorPost(post, index + 1),
      authorCount: post.isAnonymous ? 0 : counts.get(post._openid) || 0
    }))
  }
}

// 草稿和已发布内容共用文档。写入时校验打开编辑器时的版本，避免覆盖另一个管理员的更新。
async function writeWeeklyEdition(collection, current, fields, expectedUpdatedAt) {
  const version = current.updatedAt ? +new Date(current.updatedAt) : 0
  const conflict = { success: false, error: '内容已被其他操作更新，请先保留本机草稿并重新打开最新版本' }
  if (expectedUpdatedAt !== undefined && Number(expectedUpdatedAt) !== version) return conflict
  const updatedAt = new Date(Math.max(Date.now(), version + 1))
  const firstPublication = collection === WEEKLY_COLLECTION_ISSUES && fields.status === 'published' &&
    current.status === 'draft' && !current.publishedAt
  if (firstPublication) {
    // 发布和清空同一事务提交。锁定当前版本，重试、编辑旧刊都不能清掉下一期候选。
    return db.runTransaction(async transaction => {
      const issue = transaction.collection(collection).doc(current._id)
      const { data: latest } = await issue.get()
      if (!latest || latest.isDeleted || latest.status !== 'draft' || latest.publishedAt ||
        (latest.updatedAt ? +new Date(latest.updatedAt) : 0) !== version) return conflict
      const write = await issue.update({ data: { ...fields, updatedAt } })
      if (write.stats?.updated === 0) throw new Error(conflict.error)
      await candidateFolder(transaction, WEEKLY_CONFIG_COLLECTION, fields.updatedBy).set({ data: { postIds: [] } })
      return { success: true, updatedAt, candidatesCleared: true }
    })
  }
  const where = { _id: current._id, isDeleted: _.neq(true) }
  if (current.updatedAt !== undefined) where.updatedAt = current.updatedAt
  else where.updatedAt = _.exists(false)
  const result = await db.collection(collection).where(where).update({ data: { ...fields, updatedAt } })
  if (result.stats.updated !== 1) return conflict
  return { success: true, updatedAt }
}

// 新客户端提交整个预览版本。直到校验、快照和热榜全部准备好才执行一次写入。
async function releaseWeeklyEdition({ kind, edition = {} }, openid) {
  const topic = kind === 'topic'
  const id = topic ? edition.topicId : edition.issueId
  if ((!topic && kind !== 'issue') || !id) return { success: false, error: '缺少待发布的周刊或主题' }
  if (!Number.isFinite(edition.expectedUpdatedAt)) return { success: false, error: '缺少编辑版本，请重新打开最新稿件' }
  const collection = topic ? WEEKLY_COLLECTION_TOPICS : WEEKLY_COLLECTION_ISSUES
  const { data: current } = await db.collection(collection).doc(id).get()
  if (!current || current.isDeleted) return { success: false, error: '该内容已删除' }
  const ids = topic ? edition.selectedPostIds : edition.featuredPostIds
  if (!Array.isArray(ids) || !ids.length || normalizeStringArray(ids, ids.length).length !== ids.length) {
    return { success: false, error: '请检查收录清单，至少选择一首且不能重复' }
  }
  if (ids.length > (topic ? 50 : 30)) return { success: false, error: topic ? '每个主题最多收录 50 首作品' : '每期周刊最多收录 30 首作品' }
  const build = topic ? buildWeeklyTopicPayload : buildWeeklyIssuePayload
  const { data, error } = await build(edition, { current, requireTitle: true })
  if (error) return { success: false, error }
  if ((topic ? data.selectedSnapshots : data.featuredSnapshots).length !== ids.length) {
    return { success: false, error: '有作品已隐藏或删除，请返回编排重新核对' }
  }
  if (!topic) data.rankingSnapshot = await computeWeeklyRanking(data.periodStart, data.periodEnd)
  return writeWeeklyEdition(collection, current, {
    ...data, status: 'published', updatedBy: openid,
    publishedAt: current.status === 'published' && current.publishedAt ? current.publishedAt : new Date()
  }, edition.expectedUpdatedAt)
}

function buildWeeklyIssueView(issue = {}) {
  return {
    _id: issue._id || '',
    title: issue.title || '',
    coverImage: issue.coverImage || '',
    shelfTitle: issue.shelfTitle || '',
    periodStart: issue.periodStart || null,
    periodEnd: issue.periodEnd || null,
    dateRange: issue.dateRange || formatDateRange(issue.periodStart, issue.periodEnd),
    status: issue.status || 'draft',
    heroItems: Array.isArray(issue.heroItems) ? issue.heroItems : [],
    featuredPostIds: Array.isArray(issue.featuredPostIds) ? issue.featuredPostIds : [],
    featuredSnapshots: Array.isArray(issue.featuredSnapshots) ? issue.featuredSnapshots : [],
    topicIds: Array.isArray(issue.topicIds) ? issue.topicIds : [],
    rankingSnapshot: Array.isArray(issue.rankingSnapshot) ? issue.rankingSnapshot : [],
    sortWeight: Number(issue.sortWeight) || 0,
    createdAt: issue.createdAt || null,
    updatedAt: issue.updatedAt || null,
    publishedAt: issue.publishedAt || null,
    isDeleted: issue.isDeleted === true
  }
}

function buildWeeklyTopicView(topic = {}) {
  return {
    activityId: topic.activityId || '',
    _id: topic._id || '',
    title: topic.title || '',
    coverImage: topic.coverImage || '',
    summary: topic.summary || '',
    periodStart: topic.periodStart || null,
    periodEnd: topic.periodEnd || null,
    dateRange: topic.dateRange || formatDateRange(topic.periodStart, topic.periodEnd),
    selectedPostIds: Array.isArray(topic.selectedPostIds) ? topic.selectedPostIds : [],
    selectedSnapshots: Array.isArray(topic.selectedSnapshots) ? topic.selectedSnapshots : [],
    status: topic.status || 'draft',
    sortWeight: Number(topic.sortWeight) || 0,
    createdAt: topic.createdAt || null,
    updatedAt: topic.updatedAt || null,
    publishedAt: topic.publishedAt || null,
    isDeleted: topic.isDeleted === true
  }
}

async function ensureWeeklyCollections() {
  for (const name of [WEEKLY_COLLECTION_ISSUES, WEEKLY_COLLECTION_TOPICS, WEEKLY_CONFIG_COLLECTION]) {
    try {
      await db.createCollection(name)
    } catch (error) {
      const message = String((error && (error.errMsg || error.message)) || '')
      if (
        (error && error.errCode === -501001) ||
        message.includes('already exists') ||
        message.includes('collection exists') ||
        message.includes('duplicate')
      ) {
        continue
      }
      try {
        await db.collection(name).limit(1).get()
      } catch (_) {
        throw error
      }
    }
  }
}

async function listWeeklyIssues(data = {}) {
  try {
    await ensureWeeklyCollections()
    const skip = Math.max(0, Number(data.skip) || 0)
    const limit = Math.min(50, Math.max(1, Number(data.limit) || 20))
    const where = { isDeleted: _.neq(true) }
    const status = data.status ? normalizeWeeklyStatus(data.status) : ''
    if (status) where.status = status

    const query = db.collection(WEEKLY_COLLECTION_ISSUES).where(where)
    const [countRes, listRes] = await Promise.all([
      db.collection(WEEKLY_COLLECTION_ISSUES).where(where).count(),
      (data.summaryOnly ? query.field({ featuredSnapshots: false, rankingSnapshot: false }) : query)
        .orderBy('publishedAt', 'desc')
        .orderBy('periodEnd', 'desc')
        .orderBy('_id', 'desc')
        .skip(skip)
        .limit(limit)
        .get()
    ])

    const issues = (listRes.data || []).map(buildWeeklyIssueView)
    return {
      success: true,
      issues,
      total: countRes.total || 0,
      hasMore: skip + issues.length < (countRes.total || 0)
    }
  } catch (error) {
    console.error('[adminManager] listWeeklyIssues failed:', error)
    return { success: false, error: '获取周刊列表失败' }
  }
}

async function createWeeklyIssue(data = {}, openid) {
  const payload = await buildWeeklyIssuePayload(data, { requireTitle: true })
  if (payload.error) return { success: false, error: payload.error }

  try {
    await ensureWeeklyCollections()
    const now = new Date()
    const doc = {
      ...payload.data,
      status: payload.data.status || 'draft',
      createdBy: openid,
      createdAt: now,
      updatedAt: now,
      isDeleted: false
    }
    const addRes = await db.collection(WEEKLY_COLLECTION_ISSUES).add({ data: doc })
    return {
      success: true,
      issueId: addRes._id,
      issue: buildWeeklyIssueView({ _id: addRes._id, ...doc })
    }
  } catch (error) {
    console.error('[adminManager] createWeeklyIssue failed:', error)
    return { success: false, error: '创建周刊失败' }
  }
}

async function updateWeeklyIssue(data = {}, openid) {
  const issueId = data.issueId || data._id
  if (!issueId) return { success: false, error: '缺少周刊ID' }

  try {
    await ensureWeeklyCollections()
    const currentRes = await db.collection(WEEKLY_COLLECTION_ISSUES).doc(issueId).get()
    if (!currentRes.data || currentRes.data.isDeleted === true) {
      return { success: false, error: 'weekly issue not found' }
    }
    const payload = await buildWeeklyIssuePayload(data, { current: currentRes.data })
    if (payload.error) return { success: false, error: payload.error }
    if (!Object.keys(payload.data).length) return { success: false, error: 'no updatable fields' }

    if (data.draftOnly && currentRes.data.status !== 'draft') return { success: false, error: '当前周刊已不是草稿，请重新打开' }
    payload.data.updatedBy = openid
    return await writeWeeklyEdition(WEEKLY_COLLECTION_ISSUES, currentRes.data, payload.data, data.expectedUpdatedAt)
  } catch (error) {
    console.error('[adminManager] updateWeeklyIssue failed:', error)
    return { success: false, error: '更新周刊失败' }
  }
}

async function publishWeeklyIssue(data = {}, openid) {
  const issueId = data.issueId || data._id
  if (!issueId) return { success: false, error: '缺少周刊ID' }
  try {
    const docRes = await db.collection(WEEKLY_COLLECTION_ISSUES).doc(issueId).get()
    if (!docRes.data || docRes.data.isDeleted === true) return { success: false, error: 'weekly issue not found' }
    const current = docRes.data
    const rankingSnapshot = await computeWeeklyRanking(current.periodStart, current.periodEnd)
    const featuredSnapshots = await buildSelectedPostSnapshots(current.featuredPostIds || [])
    if (featuredSnapshots.length !== (current.featuredPostIds || []).length) return { success: false, error: '有作品已不可见，请重新选诗' }
    const result = await writeWeeklyEdition(WEEKLY_COLLECTION_ISSUES, current, {
      status: 'published', rankingSnapshot, featuredSnapshots, publishedAt: new Date(), updatedBy: openid
    })
    if (!result.success) return result
    return { ...result, message: 'weekly issue published', rankingSnapshot, featuredSnapshots }
  } catch (error) {
    console.error('[adminManager] publishWeeklyIssue failed:', error)
    return { success: false, error: '发布周刊失败' }
  }
}

async function setWeeklyIssueStatus(data = {}, openid, status) {
  const issueId = data.issueId || data._id
  if (!issueId) return { success: false, error: '缺少周刊ID' }
  try {
    await db.collection(WEEKLY_COLLECTION_ISSUES).doc(issueId).update({
      data: {
        status,
        updatedAt: new Date(),
        updatedBy: openid
      }
    })
    return { success: true, message: '状态已更新' }
  } catch (error) {
    console.error('[adminManager] setWeeklyIssueStatus failed:', error)
    return { success: false, error: 'failed to update weekly issue status' }
  }
}

async function getWeeklyFeaturedIssueIds() {
  try {
    await ensureWeeklyCollections()
    let issueIds = []
    try {
      const res = await db.collection(WEEKLY_CONFIG_COLLECTION).doc(WEEKLY_FEATURED_CONFIG_DOC_ID).get()
      issueIds = res && res.data && Array.isArray(res.data.issueIds) ? res.data.issueIds : []
    } catch (_) {
      issueIds = []
    }
    return {
      success: true,
      issueIds: issueIds.map((id) => String(id || '').trim()).filter(Boolean)
    }
  } catch (error) {
    console.error('[adminManager] getWeeklyFeaturedIssueIds failed:', error)
    return { success: false, error: 'failed to load featured issues' }
  }
}

async function setWeeklyFeaturedIssueIds(data = {}) {
  const issueIds = Array.isArray(data && data.issueIds)
    ? data.issueIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 20)
    : []
  try {
    await ensureWeeklyCollections()
    await db.collection(WEEKLY_CONFIG_COLLECTION).doc(WEEKLY_FEATURED_CONFIG_DOC_ID).set({
      data: {
        issueIds,
        updatedAt: new Date()
      }
    })
    return { success: true, issueIds }
  } catch (error) {
    console.error('[adminManager] setWeeklyFeaturedIssueIds failed:', error)
    return { success: false, error: 'failed to save featured issues' }
  }
}

async function deleteWeeklyIssue(data = {}, openid) {
  const issueId = data.issueId || data._id
  if (!issueId) return { success: false, error: '缺少周刊ID' }
  try {
    await db.collection(WEEKLY_COLLECTION_ISSUES).doc(issueId).update({
      data: {
        isDeleted: true,
        status: 'archived',
        updatedAt: new Date(),
        updatedBy: openid
      }
    })
    return { success: true, message: 'weekly issue deleted' }
  } catch (error) {
    console.error('[adminManager] deleteWeeklyIssue failed:', error)
    return { success: false, error: '删除周刊失败' }
  }
}

async function buildWeeklyIssuePayload(data = {}, { current = {}, requireTitle = false } = {}) {
  const payload = {}
  if (Object.prototype.hasOwnProperty.call(data, 'title') || requireTitle) {
    const title = String(data.title || '').trim().slice(0, WEEKLY_TITLE_MAX_LENGTH)
    if (!title) return { error: '周刊标题不能为空' }
    payload.title = title
  }
  if (Object.prototype.hasOwnProperty.call(data, 'shelfTitle')) {
    payload.shelfTitle = String(data.shelfTitle || '').trim().slice(0, WEEKLY_SHELF_TITLE_MAX_LENGTH)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'coverImage')) {
    const coverImage = String(data.coverImage || '').trim()
    payload.coverImage = coverImage.length <= 200 ? coverImage : ''
  }
  if (Object.prototype.hasOwnProperty.call(data, 'periodStart')) {
    const periodStart = normalizeWeeklyDate(data.periodStart)
    if (!periodStart) return { error: 'invalid start date' }
    payload.periodStart = periodStart
  }
  if (Object.prototype.hasOwnProperty.call(data, 'periodEnd')) {
    const periodEnd = normalizeWeeklyDate(data.periodEnd)
    if (!periodEnd) return { error: '结束日期无效' }
    payload.periodEnd = periodEnd
  }
  const nextStart = payload.periodStart || normalizeWeeklyDate(current.periodStart)
  const nextEnd = payload.periodEnd || normalizeWeeklyDate(current.periodEnd)
  if ((payload.periodStart || payload.periodEnd || requireTitle) && (!nextStart || !nextEnd)) {
    return { error: '统计周期不能为空' }
  }
  if (nextStart && nextEnd && nextEnd.getTime() < nextStart.getTime()) {
    return { error: 'end date cannot be earlier than start date' }
  }
  if (Object.prototype.hasOwnProperty.call(data, 'status')) {
    const status = normalizeWeeklyStatus(data.status)
    if (!status) return { error: 'invalid weekly issue status' }
    payload.status = status
  }
  if (Object.prototype.hasOwnProperty.call(data, 'heroItems')) {
    payload.heroItems = normalizeHeroItems(data.heroItems)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'featuredPostIds')) {
    payload.featuredPostIds = normalizeStringArray(data.featuredPostIds, 31)
    if (payload.featuredPostIds.length > 30) return { error: '每期周刊最多收录 30 首作品' }
    payload.featuredSnapshots = await buildSelectedPostSnapshots(payload.featuredPostIds)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'topicIds')) {
    payload.topicIds = normalizeStringArray(data.topicIds, 20)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'rankingSnapshot')) {
    payload.rankingSnapshot = Array.isArray(data.rankingSnapshot) ? data.rankingSnapshot.slice(0, 20) : []
  }
  if (Object.prototype.hasOwnProperty.call(data, 'sortWeight')) {
    payload.sortWeight = normalizeSortWeight(data.sortWeight, current.sortWeight || 0)
  }
  if (payload.periodStart || payload.periodEnd) {
    payload.dateRange = formatDateRange(payload.periodStart || current.periodStart, payload.periodEnd || current.periodEnd)
  }
  return { data: payload }
}

function weeklyPostWhere() {
  return { recommendationDisabled: _.neq(true), isHidden: _.neq(true), isDeleted: _.neq(true), $and: [publicVisibilityWhere()] }
}

function weeklyPoemWhere() {
  return { ...weeklyPostWhere(), isPoem: true, isOriginal: true }
}

async function listWeeklyCandidatePosts(data = {}, { submissionsOnly = false, folderOwner = '' } = {}) {
  const skip = Math.max(0, Number(data.skip) || 0)
  const limit = Math.min(200, Math.max(1, Number(data.limit) || 20))
  const keyword = String(data.keyword || '').trim()
  const where = submissionsOnly ? weeklyPostWhere() : weeklyPoemWhere()
  if (submissionsOnly) {
    const activityId = String(data.activityId || '').trim()
    where.joinedActivityId = activityId || { $exists: true, $nin: ['', null] }
  } else if (!folderOwner && data.periodStart && data.periodEnd) {
    const bounds = getWeeklyPeriodBounds(data.periodStart, data.periodEnd)
    if (bounds) where.createTime = _.gte(bounds.start).and(_.lte(bounds.end))
  }
  if (keyword) {
    const regexp = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = db.RegExp({ regexp, options: 'i' })
    where.$or = ['title', 'content', 'authorName', 'authorNameSnapshot', 'author', 'tags', 'seriesBlocks.subtitle']
      .map(field => ({ [field]: match }))
  }
  try {
    if (folderOwner) {
      const { posts, total } = await listCandidates(db, WEEKLY_CONFIG_COLLECTION, folderOwner, where, skip, limit)
      return { success: true, posts: posts.map((post, i) => buildEditorPost(post, skip + i + 1)), total, hasMore: skip + posts.length < total }
    }
    const query = db.collection('posts').where(where)
    const ordered = query.orderBy('createTime', 'desc')
    const [countRes, listRes] = await Promise.all([
      query.count(),
      ordered.orderBy('_id', 'desc').skip(skip).limit(limit).get()
    ])
    const posts = (listRes.data || []).map((post, index) => buildEditorPost(post, skip + index + 1))
    return {
      success: true,
      posts,
      total: countRes.total || 0,
      hasMore: skip + posts.length < (countRes.total || 0)
    }
  } catch (error) {
    console.error('[adminManager] listWeeklyCandidatePosts failed:', error)
    return { success: false, error: submissionsOnly ? '加载投稿作品失败' : 'failed to fetch candidate posts' }
  }
}

async function computeWeeklyRanking(periodStart, periodEnd, limit = 10) {
  const bounds = getWeeklyPeriodBounds(periodStart, periodEnd)
  if (!bounds) return []

  const posts = await listWeeklyRankingCandidatePosts(bounds)
  const statsMap = await getWeeklyRankingStatsMap(posts)
  const rankingLimit = Math.min(20, Math.max(1, Number(limit) || WEEKLY_RANKING_LIMIT))

  return posts
    .map(post => {
      const stats = statsMap.get(post._id) || {}
      const votes = Number(stats.votes || post.votes) || 0
      const comments = Number(stats.comments || post.commentCount || post.comments) || 0
      const views = Number(stats.views || post.views || post.viewCount || post.viewScore) || 0
      return buildPostSnapshot({
        ...post,
        votes,
        comments,
        viewScore: views,
        score: votes * 3 + comments * 2 + views
      }, 0)
    })
    .sort((left, right) => {
      const scoreDiff = (Number(right.score) || 0) - (Number(left.score) || 0)
      if (scoreDiff !== 0) return scoreDiff
      return new Date(right.createTime || 0).getTime() - new Date(left.createTime || 0).getTime()
    })
    .slice(0, rankingLimit)
    .map((item, index) => ({ ...item, rank: index + 1 }))
}

async function listWeeklyRankingCandidatePosts(bounds = {}) {
  const posts = []
  const pageSize = 100

  for (let skip = 0; ; skip += pageSize) {
    const res = await db.collection('posts')
      .where({
        ...weeklyPoemWhere(),
        createTime: _.gte(bounds.start).and(_.lte(bounds.end))
      })
      .orderBy('createTime', 'desc')
      .orderBy('_id', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get()

    const batch = res.data || []
    posts.push(...batch)
    if (batch.length < pageSize) break
  }

  return posts
}

async function aggregateWeeklyPostCountMap(collectionName, postIds = [], extraMatch = {}) {
  const ids = normalizeStringArray(postIds, postIds.length)
  const countMap = new Map()
  if (!ids.length) return countMap

  for (let index = 0; index < ids.length; index += 100) {
    const chunk = ids.slice(index, index + 100)
    const agg = await db.collection(collectionName).aggregate()
      .match({
        ...extraMatch,
        postId: _.in(chunk)
      })
      .group({
        _id: '$postId',
        count: $.sum(1)
      })
      .limit(chunk.length)
      .end()
    ;(agg.list || []).forEach(item => {
      if (item && item._id) {
        countMap.set(item._id, Number(item.count) || 0)
      }
    })
  }

  return countMap
}

async function safeAggregateWeeklyPostCountMap(collectionName, postIds = [], extraMatch = {}) {
  try {
    return await aggregateWeeklyPostCountMap(collectionName, postIds, extraMatch)
  } catch (error) {
    console.warn(`[adminManager] ${collectionName} ranking stats unavailable:`, error)
    return new Map()
  }
}

async function getWeeklyRankingStatsMap(posts = []) {
  const ids = posts.map(post => post && post._id).filter(Boolean)
  if (!ids.length) return new Map()

  const [voteMap, commentMap, viewMap] = await Promise.all([
    safeAggregateWeeklyPostCountMap('votes_log', ids, { type: 'post' }),
    safeAggregateWeeklyPostCountMap('comments', ids),
    safeAggregateWeeklyPostCountMap('view_events', ids)
  ])

  return new Map(posts.map(post => {
    const postId = post._id
    const votes = voteMap.has(postId) ? Number(voteMap.get(postId)) || 0 : Number(post.votes) || 0
    const comments = commentMap.has(postId) ? Number(commentMap.get(postId)) || 0 : Number(post.commentCount || post.comments) || 0
    const views = viewMap.has(postId) ? Number(viewMap.get(postId)) || 0 : Number(post.views || post.viewCount || post.viewScore) || 0
    return [postId, { votes, comments, views }]
  }))
}

async function generateWeeklyRanking(data = {}) {
  try {
    let periodStart = data.periodStart
    let periodEnd = data.periodEnd
    if ((!periodStart || !periodEnd) && data.issueId) {
      const docRes = await db.collection(WEEKLY_COLLECTION_ISSUES).doc(data.issueId).get()
      if (docRes.data) {
        periodStart = docRes.data.periodStart
        periodEnd = docRes.data.periodEnd
      }
    }
    const ranking = await computeWeeklyRanking(periodStart, periodEnd, data.limit || 10)
    if (data.issueId) {
      await db.collection(WEEKLY_COLLECTION_ISSUES).doc(data.issueId).update({
        data: {
          rankingSnapshot: ranking,
          updatedAt: new Date()
        }
      })
    }
    return { success: true, ranking }
  } catch (error) {
    console.error('[adminManager] generateWeeklyRanking failed:', error)
    return { success: false, error: '生成热榜失败' }
  }
}

async function listWeeklyTopics(data = {}) {
  try {
    await ensureWeeklyCollections()
    const skip = Math.max(0, Number(data.skip) || 0)
    const limit = Math.min(50, Math.max(1, Number(data.limit) || 20))
    const where = { isDeleted: _.neq(true) }
    const status = data.status ? normalizeWeeklyStatus(data.status) : ''
    if (status) where.status = status
    const query = db.collection(WEEKLY_COLLECTION_TOPICS).where(where)
    const [countRes, listRes] = await Promise.all([
      db.collection(WEEKLY_COLLECTION_TOPICS).where(where).count(),
      (data.summaryOnly ? query.field({ selectedSnapshots: false }) : query)
        .orderBy('publishedAt', 'desc')
        .orderBy('periodEnd', 'desc')
        .orderBy('_id', 'desc')
        .skip(skip)
        .limit(limit)
        .get()
    ])
    const topics = (listRes.data || []).map(buildWeeklyTopicView)
    return {
      success: true,
      topics,
      total: countRes.total || 0,
      hasMore: skip + topics.length < (countRes.total || 0)
    }
  } catch (error) {
    console.error('[adminManager] listWeeklyTopics failed:', error)
    return { success: false, error: '获取主题列表失败' }
  }
}

async function createWeeklyTopic(data = {}, openid) {
  const payload = await buildWeeklyTopicPayload(data, { requireTitle: true })
  if (payload.error) return { success: false, error: payload.error }
  try {
    await ensureWeeklyCollections()
    const now = new Date()
    const status = payload.data.status || 'draft'
    const doc = {
      ...payload.data,
      status,
      ...(status === 'published' ? { publishedAt: now } : {}),
      createdBy: openid,
      createdAt: now,
      updatedAt: now,
      isDeleted: false
    }
    const addRes = await db.collection(WEEKLY_COLLECTION_TOPICS).add({ data: doc })
    return {
      success: true,
      topicId: addRes._id,
      topic: buildWeeklyTopicView({ _id: addRes._id, ...doc })
    }
  } catch (error) {
    console.error('[adminManager] createWeeklyTopic failed:', error)
    return { success: false, error: '创建主题失败' }
  }
}

async function updateWeeklyTopic(data = {}, openid) {
  const topicId = data.topicId || data._id
  if (!topicId) return { success: false, error: '缺少主题ID' }
  try {
    const currentRes = await db.collection(WEEKLY_COLLECTION_TOPICS).doc(topicId).get()
    if (!currentRes.data || currentRes.data.isDeleted === true) return { success: false, error: '主题不存在' }
    const payload = await buildWeeklyTopicPayload(data, { current: currentRes.data })
    if (payload.error) return { success: false, error: payload.error }
    if (!Object.keys(payload.data).length) return { success: false, error: '没有可更新的字段' }
    const now = new Date()
    if (payload.data.status === 'published' && !currentRes.data.publishedAt) {
      payload.data.publishedAt = now
    }
    if (data.draftOnly && currentRes.data.status !== 'draft') return { success: false, error: '当前主题已不是草稿，请重新打开' }
    payload.data.updatedBy = openid
    return await writeWeeklyEdition(WEEKLY_COLLECTION_TOPICS, currentRes.data, payload.data, data.expectedUpdatedAt)
  } catch (error) {
    console.error('[adminManager] updateWeeklyTopic failed:', error)
    return { success: false, error: '更新主题失败' }
  }
}

async function publishWeeklyTopic(data = {}, openid) {
  const topicId = data.topicId || data._id
  if (!topicId) return { success: false, error: '缺少主题ID' }
  try {
    const docRes = await db.collection(WEEKLY_COLLECTION_TOPICS).doc(topicId).get()
    if (!docRes.data || docRes.data.isDeleted === true) return { success: false, error: '主题不存在' }
    const selectedSnapshots = await buildSelectedPostSnapshots(docRes.data.selectedPostIds || [])
    if (selectedSnapshots.length !== (docRes.data.selectedPostIds || []).length) return { success: false, error: '有作品已不可见，请重新选诗' }
    await db.collection(WEEKLY_COLLECTION_TOPICS).doc(topicId).update({
      data: {
        status: 'published',
        selectedSnapshots,
        publishedAt: new Date(),
        updatedAt: new Date(),
        updatedBy: openid
      }
    })
    return { success: true, message: '主题已发布', selectedSnapshots }
  } catch (error) {
    console.error('[adminManager] publishWeeklyTopic failed:', error)
    return { success: false, error: '发布主题失败' }
  }
}

async function setWeeklyTopicStatus(data = {}, openid, status) {
  const topicId = data.topicId || data._id
  if (!topicId) return { success: false, error: '缺少主题ID' }
  try {
    await db.collection(WEEKLY_COLLECTION_TOPICS).doc(topicId).update({
      data: {
        status,
        updatedAt: new Date(),
        updatedBy: openid
      }
    })
    return { success: true, message: '主题状态已更新' }
  } catch (error) {
    console.error('[adminManager] setWeeklyTopicStatus failed:', error)
    return { success: false, error: '更新主题状态失败' }
  }
}

async function buildWeeklyTopicPayload(data = {}, { current = {}, requireTitle = false } = {}) {
  const payload = {}
  if (typeof data.activityId === 'string') payload.activityId = data.activityId.trim().slice(0, 128)
  if (Object.prototype.hasOwnProperty.call(data, 'coverImage')) {
    const coverImage = String(data.coverImage || '').trim()
    payload.coverImage = coverImage.length <= 200 ? coverImage : ''
  }
  if (Object.prototype.hasOwnProperty.call(data, 'title') || requireTitle) {
    const title = String(data.title || '').trim().slice(0, WEEKLY_TITLE_MAX_LENGTH)
    if (!title) return { error: '主题标题不能为空' }
    payload.title = title
  }
  if (Object.prototype.hasOwnProperty.call(data, 'summary')) {
    payload.summary = String(data.summary || '').trim().slice(0, WEEKLY_SUMMARY_MAX_LENGTH)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'periodStart')) {
    const periodStart = normalizeWeeklyDate(data.periodStart)
    if (!periodStart) return { error: '开始日期无效' }
    payload.periodStart = periodStart
  }
  if (Object.prototype.hasOwnProperty.call(data, 'periodEnd')) {
    const periodEnd = normalizeWeeklyDate(data.periodEnd)
    if (!periodEnd) return { error: '结束日期无效' }
    payload.periodEnd = periodEnd
  }
  const nextStart = payload.periodStart || normalizeWeeklyDate(current.periodStart)
  const nextEnd = payload.periodEnd || normalizeWeeklyDate(current.periodEnd)
  if ((payload.periodStart || payload.periodEnd || requireTitle) && (!nextStart || !nextEnd)) {
    return { error: '主题周期不能为空' }
  }
  if (nextStart && nextEnd && nextEnd.getTime() < nextStart.getTime()) {
    return { error: '结束日期不能早于开始日期' }
  }
  if (Object.prototype.hasOwnProperty.call(data, 'status')) {
    const status = normalizeWeeklyStatus(data.status)
    if (!status) return { error: '主题状态无效' }
    payload.status = status
  }
  if (Object.prototype.hasOwnProperty.call(data, 'selectedPostIds')) {
    payload.selectedPostIds = normalizeStringArray(data.selectedPostIds, 51)
    if (payload.selectedPostIds.length > 50) return { error: '每个主题最多收录 50 首作品' }
    payload.selectedSnapshots = await buildSelectedPostSnapshots(payload.selectedPostIds)
  }
  if (Object.prototype.hasOwnProperty.call(data, 'sortWeight')) {
    payload.sortWeight = normalizeSortWeight(data.sortWeight, current.sortWeight || 0)
  }
  if (payload.periodStart || payload.periodEnd) {
    payload.dateRange = formatDateRange(payload.periodStart || current.periodStart, payload.periodEnd || current.periodEnd)
  }
  return { data: payload }
}

exports.main = withPostResponse(exports.main);
