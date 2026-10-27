'use strict'

const { DEFAULT_AUTO_LOCK_MINUTES } = require('./constants')
const { AUTO_LOCK_MIN_MINUTES } = require('./constants')
const { AUTO_LOCK_MAX_MINUTES } = require('./constants')

const secureSettingKeys = {
  aiApiKey: 'password-manager.ai-api-key',
  dangerousEnabled: 'password-manager.dangerous-enabled',
  dangerousKeyIV: 'password-manager.dangerous-keyiv',
  webdavUsername: 'password-manager.webdav-username',
  webdavPassword: 'password-manager.webdav-password',
  edgePairingSecret: 'password-manager.edge-pairing-secret',
  edgePairedOrigin: 'password-manager.edge-paired-origin',
  autoLockMinutes: 'password-manager.auto-lock-minutes'
}

const getSecureStorage = () => {
  const storage = window.utools.dbCryptoStorage
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    throw new Error('当前 uTools 版本不支持安全凭据存储，请升级 uTools')
  }
  return storage
}

const readSecureSetting = (key, legacyLocalStorageKey = '') => {
  const storage = getSecureStorage()
  let value = storage.getItem(key)
  if (value && legacyLocalStorageKey && window.localStorage.getItem(legacyLocalStorageKey) === String(value)) window.localStorage.removeItem(legacyLocalStorageKey)
  if ((value === null || value === undefined || value === '') && legacyLocalStorageKey) {
    const legacyValue = window.localStorage.getItem(legacyLocalStorageKey)
    if (legacyValue !== null && legacyValue !== '') {
      storage.setItem(key, legacyValue)
      if (String(storage.getItem(key)) !== legacyValue) throw new Error('安全配置迁移校验失败，原配置已保留')
      window.localStorage.removeItem(legacyLocalStorageKey)
      value = legacyValue
    }
  }
  return value === null || value === undefined ? '' : String(value)
}

const writeSecureSetting = (key, value) => {
  const storage = getSecureStorage()
  const next = String(value || '')
  storage.setItem(key, next)
  if (String(storage.getItem(key) ?? '') !== next) throw new Error('安全配置保存校验失败')
  return true
}

const removeSecureSetting = (key, legacyLocalStorageKey = '') => {
  const storage = getSecureStorage()
  if (typeof storage.removeItem === 'function') storage.removeItem(key)
  else storage.setItem(key, '')
  if (storage.getItem(key)) throw new Error('安全配置删除校验失败')
  if (legacyLocalStorageKey) window.localStorage.removeItem(legacyLocalStorageKey)
  return true
}

const normalizeAutoLockMinutes = (value) => {
  const parsed = parseInt(value, 10)
  if (Number.isNaN(parsed)) return DEFAULT_AUTO_LOCK_MINUTES
  if (parsed <= 0) return 0
  return Math.max(AUTO_LOCK_MIN_MINUTES, Math.min(AUTO_LOCK_MAX_MINUTES, parsed))
}

const getAutoLockMinutes = () => {
  try {
    return normalizeAutoLockMinutes(readSecureSetting(secureSettingKeys.autoLockMinutes))
  } catch (error) {
    return DEFAULT_AUTO_LOCK_MINUTES
  }
}

const getEdgeSessionTtlMs = () => {
  const minutes = getAutoLockMinutes()
  return minutes === 0 ? DEFAULT_AUTO_LOCK_MINUTES * 60 * 1000 : minutes * 60 * 1000
}

module.exports = {
  secureSettingKeys,
  getSecureStorage,
  readSecureSetting,
  writeSecureSetting,
  removeSecureSetting,
  normalizeAutoLockMinutes,
  getAutoLockMinutes,
  getEdgeSessionTtlMs
}
