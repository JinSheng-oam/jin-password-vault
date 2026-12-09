'use strict'

const COMPARE_FIELDS = [
  ['title', '标题'],
  ['name', '分组名称'],
  ['username', '用户名'],
  ['password', '密码'],
  ['totp', 'TOTP 密钥'],
  ['uris', '网址 / 匹配规则'],
  ['customFields', '自定义字段'],
  ['passkeys', '通行密钥'],
  ['cardholder', '持卡人'],
  ['number', '卡号'],
  ['expMonth', '有效期月'],
  ['expYear', '有效期年'],
  ['cvv', 'CVV'],
  ['pin', 'PIN'],
  ['content', '备忘正文'],
  ['fullName', '姓名'],
  ['idNumber', '证件号'],
  ['phone', '电话'],
  ['email', '邮箱'],
  ['address', '地址'],
  ['tags', '标签'],
  ['remark', '备注']
]

function normalizeFieldDisplay (version, field) {
  if (!version || version.deleted) return '（此版本已删除该记录）'
  if (field === 'uris') {
    const items = Array.isArray(version.uris) ? version.uris : []
    return items.map(item => `${item.uri || ''}${item.match ? ` (${item.match})` : ''}`).filter(Boolean).join('；') || (version.link || '')
  }
  if (field === 'customFields') {
    const items = Array.isArray(version.customFields) ? version.customFields : []
    return items.map(item => `${item.name || '字段'}: ${item.value ?? ''}`).join('；')
  }
  if (field === 'passkeys') {
    const items = Array.isArray(version.passkeys) ? version.passkeys : []
    return items.map(item => `${item.rpId || ''}${item.userName ? ` (${item.userName})` : ''}`).filter(Boolean).join('；')
  }
  if (field === 'tags') {
    const tags = Array.isArray(version.tags) ? version.tags : []
    return tags.join('、')
  }
  return String(version[field] ?? '')
}

function getConflictPlaintextRows (versions = []) {
  const rows = []
  for (const [field, label] of COMPARE_FIELDS) {
    const values = versions.map(version => normalizeFieldDisplay(version, field))
    const hasAny = values.some(Boolean)
    const differs = new Set(values).size > 1
    if (hasAny && (differs || field === 'password' || field === 'totp')) {
      rows.push({ field, label, differs, values })
    }
  }
  return rows
}

module.exports = {
  getConflictPlaintextRows
}
