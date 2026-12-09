import {
  CARD_ENCRYPTED_FIELDS,
  ENCRYPTED_SCALAR_FIELDS,
  ENTRY_TYPES,
  IDENTITY_ENCRYPTED_FIELDS,
  NOTE_ENCRYPTED_FIELDS,
  PASSKEY_ENCRYPTED_FIELDS,
  TOTP_ALGORITHMS,
  URI_MATCH_MODES,
  entryType,
  isLoginEntry,
  normalizeCustomFieldsInput,
  normalizeMatchMode,
  normalizeTotpConfig,
  normalizeUrisInput,
  typeLabel
} from '../public/entry-policy'
import { entryTags, normalizeTags } from '../public/entry-tags'

export const ENTRY_TYPE_OPTIONS = ENTRY_TYPES.map((value) => ({
  value,
  label: typeLabel({ templateType: value })
}))

export const MATCH_MODE_LABELS = {
  domain: '主域名',
  host: '主机名',
  origin: '同源',
  exact: '精确网址',
  regex: '正则',
  never: '从不匹配'
}

export const MATCH_MODE_OPTIONS = URI_MATCH_MODES.map((value) => ({
  value,
  label: MATCH_MODE_LABELS[value] || value
}))

export const TOTP_ALGORITHM_OPTIONS = TOTP_ALGORITHMS.map((value) => ({
  value,
  label: value
}))

export const PASSKEY_ALGORITHM_LABELS = {
  '-7': 'ES256 (P-256)',
  '-8': 'EdDSA (Ed25519)',
  '-257': 'RS256 (RSA)'
}

export const TEXT_INPUT_FIELDS = ENCRYPTED_SCALAR_FIELDS.filter((field) => field !== 'totp')

const TYPE_EXCLUSIVE_FIELDS = [
  'username',
  'password',
  'link',
  'totp',
  'totpConfig',
  'uris',
  'passkeys',
  'passwordHistory',
  ...CARD_ENCRYPTED_FIELDS,
  ...NOTE_ENCRYPTED_FIELDS,
  ...IDENTITY_ENCRYPTED_FIELDS
]

export const safeDecrypt = (keyIV, raw, decryptValue = window.services?.decryptValue) => {
  if (!raw) return { value: '', failed: false }
  if (typeof decryptValue !== 'function') return { value: '', failed: true }
  try {
    return { value: String(decryptValue(keyIV, raw) ?? ''), failed: false }
  } catch (error) {
    return { value: '', failed: true }
  }
}

export const formatCardLast4 = (number) => {
  const digits = String(number || '').replace(/\s+/g, '')
  return digits ? digits.slice(-4) : ''
}

export const buildEntrySubtitle = ({
  templateType,
  username = '',
  cardholder = '',
  cardLast4 = '',
  fullName = '',
  phone = '',
  email = ''
}) => {
  if (templateType === 'card') {
    return [cardholder || '银行卡', cardLast4 ? '尾号 ' + cardLast4 : ''].filter(Boolean).join(' · ')
  }
  if (templateType === 'note') return '安全便签'
  if (templateType === 'identity') {
    return [fullName, phone || email].filter(Boolean).join(' · ') || '身份信息'
  }
  return username || ''
}

export const buildDecryptSummary = (account, keyIV, decryptValue = window.services?.decryptValue) => {
  const type = entryType(account) || 'login'
  let decryptError = false
  const read = (field) => {
    const res = safeDecrypt(keyIV, account?.[field], decryptValue)
    if (res.failed) decryptError = true
    return res.value
  }
  const title = read('title')
  const username = read('username')
  const link = read('link')
  let cardholder = ''
  let cardLast4 = ''
  let fullName = ''
  let phone = ''
  let email = ''
  if (type === 'card') {
    cardholder = read('cardholder')
    cardLast4 = formatCardLast4(read('number'))
  } else if (type === 'identity') {
    fullName = read('fullName')
    phone = read('phone')
    email = read('email')
  }
  const subtitle = buildEntrySubtitle({
    templateType: type,
    username,
    cardholder,
    cardLast4,
    fullName,
    phone,
    email
  })
  return {
    account,
    templateType: type,
    title: title || (decryptError ? '数据无法解密' : ''),
    username,
    link,
    cardholder,
    cardLast4,
    fullName,
    phone,
    email,
    subtitle,
    tags: entryTags(account),
    decryptError
  }
}

export const collectVaultTags = (decryptAccountDic) => {
  const set = new Set()
  Object.values(decryptAccountDic || {}).forEach((entry) => {
    entryTags(entry?.account || entry).forEach((tag) => set.add(tag))
  })
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
}

export const canSwitchEntryType = (doc, pendingFieldValues = null, pendingStructChanges = null) => {
  if (!doc) return false
  for (const field of TYPE_EXCLUSIVE_FIELDS) {
    const docValue = doc[field]
    if (Array.isArray(docValue)) {
      if (docValue.length > 0) return false
    } else if (docValue && typeof docValue === 'object') {
      return false
    } else if (docValue) {
      return false
    }
    if (pendingFieldValues && pendingFieldValues[field]) return false
    if (pendingStructChanges && Array.isArray(pendingStructChanges[field]) && pendingStructChanges[field].length > 0) {
      return false
    }
  }
  return true
}

export const readAccountFormData = (doc, keyIV, decryptAccountDic, decryptValue = window.services?.decryptValue) => {
  const cached = decryptAccountDic && decryptAccountDic[doc._id]
  let decryptFailed = Boolean(cached && cached.decryptError)
  const fieldValues = {}

  TEXT_INPUT_FIELDS.forEach((field) => {
    if (['title', 'username', 'link'].includes(field) && cached && typeof cached[field] === 'string') {
      fieldValues[field + 'Value'] = cached[field]
      return
    }
    const res = safeDecrypt(keyIV, doc[field], decryptValue)
    if (res.failed) decryptFailed = true
    fieldValues[field + 'Value'] = res.value
  })

  const totpRes = safeDecrypt(keyIV, doc.totp, decryptValue)
  if (totpRes.failed) decryptFailed = true

  const uris = Array.isArray(doc.uris)
    ? doc.uris.map((item) => {
        const res = safeDecrypt(keyIV, item?.uri, decryptValue)
        if (res.failed) decryptFailed = true
        return { uri: res.value, match: normalizeMatchMode(item?.match) }
      })
    : []

  const customFields = Array.isArray(doc.customFields)
    ? doc.customFields.map((item) => {
        const nameRes = safeDecrypt(keyIV, item?.name, decryptValue)
        const valRes = safeDecrypt(keyIV, item?.value, decryptValue)
        if (nameRes.failed || valRes.failed) decryptFailed = true
        return { name: nameRes.value, value: valRes.value, hidden: item?.hidden === true }
      })
    : []

  const passkeys = isLoginEntry(doc) && Array.isArray(doc.passkeys)
    ? doc.passkeys.map((item) => {
        const mapped = {
          id: item.id,
          algorithm: Number(item.algorithm),
          signCount: Number(item.signCount || 0),
          transports: Array.isArray(item.transports) ? item.transports.slice() : ['internal'],
          discoverable: item.discoverable !== false,
          createdAt: Number(item.createdAt || 0),
          lastUsedAt: Number(item.lastUsedAt || 0)
        }
        PASSKEY_ENCRYPTED_FIELDS.forEach((field) => {
          if (field === 'privateKey') return
          const res = safeDecrypt(keyIV, item?.[field], decryptValue)
          if (res.failed) decryptFailed = true
          mapped[field] = res.value
        })
        return mapped
      })
    : []

  return {
    ...fieldValues,
    totpSecret: totpRes.value,
    totpConfig: normalizeTotpConfig(doc.totpConfig),
    uris,
    customFields,
    tags: entryTags(doc),
    passkeys,
    decryptFailed
  }
}

export const applyAccountDocChanges = (
  doc,
  { fieldChanges = null, structChanges = null },
  keyIV,
  encryptValue = window.services?.encryptValue
) => {
  if (fieldChanges) {
    Object.keys(fieldChanges).forEach((field) => {
      const value = fieldChanges[field]
      if (value) doc[field] = encryptValue(keyIV, value)
      else delete doc[field]
    })
  }
  if (structChanges) {
    if (Object.prototype.hasOwnProperty.call(structChanges, 'uris')) {
      const normalizedUris = normalizeUrisInput(structChanges.uris)
      doc.uris = normalizedUris.map((item) => ({
        uri: encryptValue(keyIV, item.uri),
        match: item.match
      }))
    }
    if (Object.prototype.hasOwnProperty.call(structChanges, 'customFields')) {
      const normalizedFields = normalizeCustomFieldsInput(structChanges.customFields)
      doc.customFields = normalizedFields.map((item) => ({
        name: item.name ? encryptValue(keyIV, item.name) : '',
        value: item.value ? encryptValue(keyIV, item.value) : '',
        hidden: item.hidden
      }))
    }
    if (Object.prototype.hasOwnProperty.call(structChanges, 'tags')) {
      doc.tags = normalizeTags(structChanges.tags)
    }
    if (Object.prototype.hasOwnProperty.call(structChanges, 'templateType')) {
      if (ENTRY_TYPES.includes(structChanges.templateType)) {
        doc.templateType = structChanges.templateType
      }
    }
  }
  if (!Array.isArray(doc.tags)) doc.tags = []
  delete doc.tagsVersion
  doc.updateAt = Date.now()
  return doc
}

export const formatExportAccountText = (doc, keyIV, decryptValue = window.services?.decryptValue) => {
  const read = (field) => safeDecrypt(keyIV, doc?.[field], decryptValue).value
  const type = entryType(doc) || 'login'
  const lines = [`【${read('title') || '未命名条目'}】`, `类型：${typeLabel(doc)}`]

  if (type === 'card') {
    const cardholder = read('cardholder')
    const number = read('number')
    const expMonth = read('expMonth')
    const expYear = read('expYear')
    const cvv = read('cvv')
    const pin = read('pin')
    if (cardholder) lines.push('持卡人：' + cardholder)
    if (number) lines.push('卡号：' + number)
    if (expMonth || expYear) lines.push('有效期：' + [expMonth, expYear].filter(Boolean).join('/'))
    if (cvv) lines.push('安全码(CVV)：' + cvv)
    if (pin) lines.push('PIN：' + pin)
  } else if (type === 'note') {
    const content = read('content')
    if (content) lines.push('笔记正文：\n' + content)
  } else if (type === 'identity') {
    const fullName = read('fullName')
    const idNumber = read('idNumber')
    const phone = read('phone')
    const email = read('email')
    const address = read('address')
    if (fullName) lines.push('姓名：' + fullName)
    if (idNumber) lines.push('证件号：' + idNumber)
    if (phone) lines.push('电话：' + phone)
    if (email) lines.push('邮箱：' + email)
    if (address) lines.push('地址：' + address)
  } else {
    lines.push('用户名：' + read('username'))
    lines.push('密码：' + read('password'))
    const link = read('link')
    if (link) lines.push('链接：' + link)
    if (Array.isArray(doc.uris) && doc.uris.length > 0) {
      const uris = doc.uris.map((item) => safeDecrypt(keyIV, item?.uri, decryptValue).value).filter(Boolean)
      if (uris.length > 0) lines.push('附加网址：' + uris.join(', '))
    }
  }

  if (Array.isArray(doc.customFields) && doc.customFields.length > 0) {
    doc.customFields.forEach((item) => {
      const name = safeDecrypt(keyIV, item?.name, decryptValue).value
      const value = safeDecrypt(keyIV, item?.value, decryptValue).value
      if (name || value) lines.push(`${name || '自定义字段'}：${value}`)
    })
  }

  const tags = entryTags(doc)
  if (tags.length > 0) lines.push('标签：' + tags.map((tag) => '#' + tag).join(' '))

  const remark = read('remark')
  if (remark) lines.push('说明：' + remark)

  return lines.join('\n') + '\n'
}
