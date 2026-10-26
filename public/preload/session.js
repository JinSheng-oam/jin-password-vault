'use strict'

const bcrypt = require('../bcrypt/bcrypt.js')
const { EdgeBridgeError } = require('../edge-bridge.js')
const { EDGE_UNLOCK_FAILURE_LIMIT } = require('./constants')
const { EDGE_UNLOCK_COOLDOWN_MS } = require('./constants')
const { pushDiagnostic } = require('./diagnostics')
const { getEdgeSessionTtlMs } = require('./settings')

function createSession({ getKeyIv, migrateLegacyEncryption, getSync, getAiVault }) {
  const edgeVaultSession = {
    keyIV: null,
    expiresAt: 0,
    timer: null,
    failedAttempts: 0,
    cooldownUntil: 0
  }

  const lockEdgeVaultSession = () => {
    getSync().stop()
    const wasUnlocked = Boolean(edgeVaultSession.keyIV)
    getAiVault().reset()
    if (edgeVaultSession.timer) clearTimeout(edgeVaultSession.timer)
    edgeVaultSession.timer = null
    edgeVaultSession.keyIV = null
    edgeVaultSession.expiresAt = 0
    if (wasUnlocked && typeof window.dispatchEvent === 'function')
      window.dispatchEvent(new window.Event('vault-locked'))
    return true
  }

  const touchEdgeVaultSession = () => {
    if (!edgeVaultSession.keyIV) return false
    if (edgeVaultSession.expiresAt <= Date.now()) {
      lockEdgeVaultSession()
      return false
    }
    const ttlMs = getEdgeSessionTtlMs()
    edgeVaultSession.expiresAt = Date.now() + ttlMs
    if (edgeVaultSession.timer) clearTimeout(edgeVaultSession.timer)
    edgeVaultSession.timer = setTimeout(lockEdgeVaultSession, ttlMs)
    return true
  }

  const getEdgeVaultSessionKeyIV = (touch = true) => {
    // Password-free entry has no master-password session; reading it must not reset AI state.
    if (!edgeVaultSession.keyIV) return null
    if (edgeVaultSession.expiresAt <= Date.now()) {
      lockEdgeVaultSession()
      return null
    }
    if (touch) touchEdgeVaultSession()
    return edgeVaultSession.keyIV
  }

  const unlockEdgeVaultSession = (password) => {
    const now = Date.now()
    if (edgeVaultSession.cooldownUntil > now) {
      const seconds = Math.ceil((edgeVaultSession.cooldownUntil - now) / 1000)
      throw new EdgeBridgeError('UNLOCK_COOLDOWN', '解锁失败次数过多，请 ' + seconds + ' 秒后重试')
    }
    const passDoc = window.utools.db.get('bcryptpass')
    if (!passDoc || !bcrypt.compareSync(String(password || ''), passDoc.value)) {
      edgeVaultSession.failedAttempts++
      if (edgeVaultSession.failedAttempts >= EDGE_UNLOCK_FAILURE_LIMIT) {
        edgeVaultSession.failedAttempts = 0
        edgeVaultSession.cooldownUntil = now + EDGE_UNLOCK_COOLDOWN_MS
        pushDiagnostic('warn', 'unlock', '开门密码连续校验失败，进入冷却', {
          cooldownSeconds: EDGE_UNLOCK_COOLDOWN_MS / 1000
        })
      } else {
        pushDiagnostic('warn', 'unlock', '开门密码校验失败', { failedAttempts: edgeVaultSession.failedAttempts })
      }
      throw new EdgeBridgeError('PASSWORD_INVALID', '开门密码错误')
    }
    const keyIV = getKeyIv(String(password))
    getSync().recover()
    getAiVault().recover(keyIV)
    migrateLegacyEncryption(keyIV)
    edgeVaultSession.keyIV = keyIV
    edgeVaultSession.failedAttempts = 0
    edgeVaultSession.cooldownUntil = 0
    const ttlMs = getEdgeSessionTtlMs()
    edgeVaultSession.expiresAt = now + ttlMs
    touchEdgeVaultSession()
    pushDiagnostic('info', 'unlock', '密码库已解锁', { ttlMinutes: ttlMs / 60000 })
    getSync().schedule()
    return keyIV
  }

  const requireEdgeVaultSession = () => {
    const keyIV = getEdgeVaultSessionKeyIV(true)
    if (!keyIV) throw new EdgeBridgeError('VAULT_LOCKED', '密码库已锁定，请重新输入开门密码')
    return keyIV
  }
  return {
    edgeVaultSession,
    lockEdgeVaultSession,
    touchEdgeVaultSession,
    getEdgeVaultSessionKeyIV,
    unlockEdgeVaultSession,
    requireEdgeVaultSession
  }
}
module.exports = { createSession }
