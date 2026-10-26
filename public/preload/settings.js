'use strict'

const { DEFAULT_AUTO_LOCK_MINUTES } = require('./constants')
const { AUTO_LOCK_MIN_MINUTES } = require('./constants')
const { AUTO_LOCK_MAX_MINUTES } = require('./constants')

const secureSettingKeys = {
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
  if ((value === null || value === undefined || value === '') && legacyLocalStorageKey) {
    const legacyValue = window.localStorage.getItem(legacyLocalStorageKey)
    if (legacyValue !== null && legacyValue !== '') {
      storage.setItem(key, legacyValue)
      window.localStorage.removeItem(legacyLocalStorageKey)
      value = legacyValue
    }
  }
  return value === null || value === undefined ? '' : String(value)
}

const writeSecureSetting = (key, value) => {
  getSecureStorage().setItem(key, String(value || ''))
  return true
}

const removeSecureSetting = (key, legacyLocalStorageKey = '') => {
  const storage = getSecureStorage()
  if (typeof storage.removeItem === 'function') storage.removeItem(key)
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
