'use strict'

const ENTRY_TYPES = ['login', 'card', 'note', 'identity']
const URI_MATCH_MODES = ['domain', 'host', 'origin', 'exact', 'regex', 'never']
const TOTP_ALGORITHMS = ['SHA1', 'SHA256', 'SHA512']
const PASSKEY_ALGORITHMS = [-7, -8, -257]
const PASSKEY_ENCRYPTED_FIELDS = ['credentialId', 'rpId', 'rpName', 'userHandle', 'userName', 'userDisplayName', 'privateKey', 'publicKey']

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
  'customFields',
  'passkeys'
]

// Missing type defaults to login; explicit unknown types fail closed.
const entryType = doc => doc && !Object.prototype.hasOwnProperty.call(doc, 'templateType') ? 'login' : doc?.templateType
const isKnownEntryType = doc => ENTRY_TYPES.includes(entryType(doc))
const isLoginEntry = doc => entryType(doc) === 'login'
const typeLabel = doc => ({ login: '登录账号', card: '银行卡', note: '安全便签', identity: '身份信息' }[entryType(doc)] || '未知类型')

const normalizeMatchMode = mode => (URI_MATCH_MODES.includes(mode) ? mode : 'domain')

const normalizeTotpConfig = config => {
  const encoder = String(config?.encoder || '').toLowerCase() === 'steam' ? 'steam' : 'totp'
  if (encoder === 'steam') {
    return { algorithm: 'SHA1', digits: 5, period: 30, encoder: 'steam' }
  }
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

const normalizePasskeysInput = passkeys => {
  if (!Array.isArray(passkeys) || passkeys.length > 50) throw new Error('通行密钥格式无效')
  const normalized = []
  for (const item of passkeys) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('通行密钥项格式无效')
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const credentialId = typeof item.credentialId === 'string' ? item.credentialId.trim() : ''
    const rpId = typeof item.rpId === 'string' ? item.rpId.trim().toLowerCase() : ''
    const rpName = typeof item.rpName === 'string' ? item.rpName.trim() : ''
    const userHandle = typeof item.userHandle === 'string' ? item.userHandle.trim() : ''
    const userName = typeof item.userName === 'string' ? item.userName : ''
    const userDisplayName = typeof item.userDisplayName === 'string' ? item.userDisplayName : ''
    const privateKey = typeof item.privateKey === 'string' ? item.privateKey.trim() : ''
    const publicKey = typeof item.publicKey === 'string' ? item.publicKey.trim() : ''
    const algorithm = Number(item.algorithm)
    const signCount = item.signCount === undefined ? 0 : Number(item.signCount)
    const createdAt = item.createdAt === undefined ? Date.now() : Number(item.createdAt)
    const lastUsedAt = item.lastUsedAt === undefined ? 0 : Number(item.lastUsedAt)
    const transports = item.transports === undefined
      ? ['internal']
      : (Array.isArray(item.transports) ? item.transports : null)
    if (!id || id.length > 128) throw new Error('通行密钥标识无效')
    if (!credentialId || credentialId.length > 1024) throw new Error('通行密钥凭证标识无效')
    if (!rpId || rpId.length > 255) throw new Error('通行密钥域名无效')
    if (rpName.length > 255 || userHandle.length > 256 || userName.length > 512 || userDisplayName.length > 512) {
      throw new Error('通行密钥用户信息过长')
    }
    if (!privateKey || privateKey.length > 8192 || publicKey.length > 4096) {
      throw new Error('通行密钥数据格式无效')
    }
    if (!PASSKEY_ALGORITHMS.includes(algorithm)) throw new Error('不支持的通行密钥签名算法')
    if (!Number.isSafeInteger(signCount) || signCount < 0) throw new Error('通行密钥签名计数无效')
    if (!transports || transports.length > 8 || transports.some(t => typeof t !== 'string' || !t || t.length > 32)) {
      throw new Error('通行密钥传输方式无效')
    }
    if (!Number.isFinite(createdAt) || createdAt < 0 || !Number.isFinite(lastUsedAt) || lastUsedAt < 0) {
      throw new Error('通行密钥时间戳无效')
    }
    normalized.push({
      id,
      credentialId,
      rpId,
      rpName,
      userHandle,
      userName,
      userDisplayName,
      algorithm,
      privateKey,
      publicKey,
      signCount,
      transports: [...new Set(transports)],
      discoverable: item.discoverable !== false,
      createdAt,
      lastUsedAt
    })
  }
  return normalized
}

module.exports = {
  ENTRY_TYPES,
  URI_MATCH_MODES,
  TOTP_ALGORITHMS,
  PASSKEY_ALGORITHMS,
  PASSKEY_ENCRYPTED_FIELDS,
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
  normalizeCustomFieldsInput,
  normalizePasskeysInput
}
