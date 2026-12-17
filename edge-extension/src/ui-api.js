export class ExtensionUiError extends Error {
  constructor (code, message) {
    super(message)
    this.code = code
  }
}

export const CLIPBOARD_CLEAR_MS = 30000

let clipboardClearTimer = null
let clipboardScheduledDigest = ''

export const sha256Hex = async (value) => {
  const bytes = new TextEncoder().encode(String(value || ''))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export const clearClipboardIfMatchesDigest = async (expectedDigest, clipboardApi = globalThis.navigator?.clipboard) => {
  if (!expectedDigest || !clipboardApi || typeof clipboardApi.readText !== 'function' || typeof clipboardApi.writeText !== 'function') {
    return false
  }
  try {
    const current = await clipboardApi.readText()
    if (!current) return false
    const currentDigest = await sha256Hex(current)
    if (currentDigest === expectedDigest) {
      await clipboardApi.writeText('')
      return true
    }
  } catch (_) {}
  return false
}

export const copySensitiveText = async (
  value,
  delayMs = CLIPBOARD_CLEAR_MS,
  { clipboardApi = globalThis.navigator?.clipboard, scheduleNotify = sendUiMessage } = {}
) => {
  const secret = String(value || '')
  if (!secret || !clipboardApi || typeof clipboardApi.writeText !== 'function') {
    throw new Error('没有可复制的内容')
  }
  await clipboardApi.writeText(secret)
  const digest = await sha256Hex(secret)
  clipboardScheduledDigest = digest
  if (clipboardClearTimer) clearTimeout(clipboardClearTimer)
  clipboardClearTimer = setTimeout(() => {
    clipboardClearTimer = null
    if (clipboardScheduledDigest !== digest) return
    clipboardScheduledDigest = ''
    clearClipboardIfMatchesDigest(digest, clipboardApi).catch(() => {})
  }, delayMs)
  if (typeof globalThis.chrome?.runtime?.sendMessage === 'function' && typeof scheduleNotify === 'function') {
    scheduleNotify('SCHEDULE_CLIPBOARD_CLEAR', { digest, clearAt: Date.now() + delayMs }).catch(() => {})
  }
  return { copied: true, delayMs }
}

export const cancelScheduledClipboardClear = () => {
  if (clipboardClearTimer) {
    clearTimeout(clipboardClearTimer)
    clipboardClearTimer = null
  }
  clipboardScheduledDigest = ''
}

export const sendUiMessage = async (type, payload = {}) => {
  const response = await chrome.runtime.sendMessage({ source: 'utpm-ui', type, payload })
  if (!response || !response.ok) {
    const error = (response && response.error) || {}
    throw new ExtensionUiError(error.code || 'EXTENSION_ERROR', error.message || '扩展操作失败')
  }
  return response.result
}

export const callVault = (method, params = {}) => sendUiMessage('VAULT_RPC', { method, params })

const COPYABLE_FIELDS = new Set(['username', 'password', 'totp', 'number', 'cvv', 'pin', 'content', 'idNumber', 'phone', 'email', 'fullName'])
const SENSITIVE_COPY_FIELDS = new Set(['password', 'number', 'cvv', 'pin', 'content', 'idNumber'])
const EMPTY_FIELD_LABELS = {
  username: '该账号没有填写用户名',
  password: '该账号没有保存密码',
  number: '该银行卡未填写卡号',
  cvv: '该银行卡未填写安全码',
  pin: '该银行卡未填写取款密码',
  content: '该安全便签暂无内容',
  idNumber: '该身份信息未填写证件号',
  phone: '该身份信息未填写电话',
  email: '该身份信息未填写邮箱',
  fullName: '该身份信息未填写姓名'
}

export const copyAccountField = async (accountId, field) => {
  if (!COPYABLE_FIELDS.has(field)) throw new Error('不支持复制此字段')
  if (field === 'totp') {
    const totp = await callVault('accounts.totp', { id: accountId })
    if (!totp?.configured || !totp.code) throw new Error('该条目未配置动态验证码')
    await copySensitiveText(totp.code)
    return { copiedField: 'totp', remaining: totp.remaining }
  }
  const account = await callVault('accounts.get', { id: accountId, includePassword: field === 'password' })
  try {
    if (!account[field]) throw new Error(EMPTY_FIELD_LABELS[field] || '没有可复制的内容')
    if (SENSITIVE_COPY_FIELDS.has(field)) {
      await copySensitiveText(account[field])
    } else {
      await navigator.clipboard.writeText(account[field])
    }
    if (account.id && account.rev) {
      try {
        await callVault('accounts.markUsed', { id: account.id, expectedRev: account.rev })
      } catch (markUsedError) {}
    }
    return { copiedField: field }
  } finally {
    if (Object.prototype.hasOwnProperty.call(account, 'password')) account.password = ''
  }
}

export { generatePassword } from '../../web-shared/password-generator'
