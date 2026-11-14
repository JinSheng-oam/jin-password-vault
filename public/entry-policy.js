'use strict'

const ENTRY_TYPES = ['login', 'card', 'note', 'identity']
const URI_MATCH_MODES = ['domain', 'host', 'origin', 'exact', 'regex', 'never']
const TOTP_ALGORITHMS = ['SHA1', 'SHA256', 'SHA512']

const COMMON_ENCRYPTED_FIELDS = ['title', 'remark']
const LOGIN_ENCRYPTED_FIELDS = ['username', 'password', 'link', 'totp']
const CARD_ENCRYPTED_FIELDS = ['cardholder', 'number', 'expMonth', 'expYear', 'cvv', 'pin']
const NOTE_ENCRYPTED_FIELDS = ['content']
const IDENTITY_ENCRYPTED_FIELDS = ['fullName', 'idNumber', 'phone', 'email', 'address']

const ENCRYPTED_SCALAR_FIELDS = [
  ...COMMON_ENCRYPTED_FIELDS,
  ...LOGIN_ENCRYPTED_FIELDS,
  ...CARD_ENCRYPTED_FIELDS,
  ...NOTE_ENCRYPTED_FIELDS,
  ...IDENTITY_ENCRYPTED_FIELDS
]

// Non-mergeable credential or structured secrets during CRDT field-level merge.
const SENSITIVE_MERGE_FIELDS = [
  'username',
  'password',
  'passwordHistory',
  'totp',
  'totpConfig',
  'link',
  'uris',
  'templateType',
  ...CARD_ENCRYPTED_FIELDS,
  ...NOTE_ENCRYPTED_FIELDS,
  ...IDENTITY_ENCRYPTED_FIELDS,
  'customFields'
]

// Missing type defaults to login; explicit unknown types fail closed.
const entryType = doc => doc && !Object.prototype.hasOwnProperty.call(doc, 'templateType') ? 'login' : doc?.templateType
const isKnownEntryType = doc => ENTRY_TYPES.includes(entryType(doc))
const isLoginEntry = doc => entryType(doc) === 'login'
const typeLabel = doc => ({ login: '登录账号', card: '银行卡', note: '安全便签', identity: '身份信息' }[entryType(doc)] || '未知类型')

const normalizeMatchMode = mode => (URI_MATCH_MODES.includes(mode) ? mode : 'domain')

const normalizeTotpConfig = config => {
  const algorithm = TOTP_ALGORITHMS.includes(String(config?.algorithm || '').toUpperCase())
    ? String(config.algorithm).toUpperCase()
    : 'SHA1'
  const digits = Number(config?.digits) === 8 ? 8 : 6
  const parsedPeriod = parseInt(config?.period, 10)
  const period = Number.isFinite(parsedPeriod) ? Math.max(10, Math.min(300, parsedPeriod)) : 30
  return { algorithm, digits, period }
}

const normalizeUrisInput = (uris, fallbackLink = '') => {
  if (uris === undefined) {
    const uri = typeof fallbackLink === 'string' ? fallbackLink.trim() : ''
    return uri ? [{ uri, match: 'domain' }] : []
  }
  if (!Array.isArray(uris) || uris.length > 50) throw new Error('网址列表格式无效')
  const normalized = []
  for (const item of uris) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('网址项格式无效')
    const uri = typeof item.uri === 'string' ? item.uri.trim() : ''
    if (uri.length > 4096) throw new Error('网址内容过长')
    if (!uri) continue
    const match = item.match === undefined ? 'domain' : item.match
    if (!URI_MATCH_MODES.includes(match)) throw new Error('网址匹配规则无效')
    normalized.push({ uri, match })
  }
  return normalized
}

const normalizeCustomFieldsInput = fields => {
  if (!Array.isArray(fields) || fields.length > 50) throw new Error('自定义字段格式无效')
  const normalized = []
  for (const item of fields) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('自定义字段项格式无效')
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const value = typeof item.value === 'string' ? item.value : ''
    if (name.length > 200 || value.length > 4096) throw new Error('自定义字段内容过长')
    if (!name && !value) continue
    normalized.push({ name, value, hidden: item.hidden === true })
  }
  return normalized
}

module.exports = {
  ENTRY_TYPES,
  URI_MATCH_MODES,
  TOTP_ALGORITHMS,
  COMMON_ENCRYPTED_FIELDS,
  LOGIN_ENCRYPTED_FIELDS,
  CARD_ENCRYPTED_FIELDS,
  NOTE_ENCRYPTED_FIELDS,
  IDENTITY_ENCRYPTED_FIELDS,
  ENCRYPTED_SCALAR_FIELDS,
  SENSITIVE_MERGE_FIELDS,
  entryType,
  isKnownEntryType,
  isLoginEntry,
  typeLabel,
  normalizeMatchMode,
  normalizeTotpConfig,
  normalizeUrisInput,
  normalizeCustomFieldsInput
}
