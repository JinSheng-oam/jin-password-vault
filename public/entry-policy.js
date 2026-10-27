'use strict'

// Missing type is the legacy login format. Explicit unknown types fail closed.
const entryType = doc => doc && !Object.prototype.hasOwnProperty.call(doc, 'templateType') ? 'login' : doc?.templateType
const isLoginEntry = doc => entryType(doc) === 'login'
const typeLabel = doc => ({ login: '登录账号', card: '银行卡', note: '安全便签' }[entryType(doc)] || '未知类型')

module.exports = { entryType, isLoginEntry, typeLabel }
