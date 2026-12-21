const fs = require('fs')

const { safeStorage } = require('electron')
const { readJson, writeJsonAtomic, secureAvailable } = require('./files')

function createStorage({ dataPath, VAULT_FILE, CREDENTIAL_FILE }) {
  let volatileCredentials
  let vaultCache = null
  let vaultCacheValid = false
  let sessionCache = null

  const invalidateVaultCache = () => {
    vaultCache = null
    vaultCacheValid = false
  }

  const unpack = record => {
    const data = record.osEncrypted
      ? JSON.parse(safeStorage.decryptString(Buffer.from(record.data, 'base64')))
      : record.data
    if (!record.credentialsBundled) return { standaloneVault: data }
    if (record.osEncrypted && (!data?.vault || !Object.hasOwn(data, 'credential'))) throw new Error('密码库与凭据文件格式异常。')
    return {
      standaloneVault: record.osEncrypted ? data.vault : data,
      standaloneCredential: record.osEncrypted ? data.credential : volatileCredentials ?? null
    }
  }

  const credentials = {
    async commit(vault, connection) {
      const credential = !connection ? null : connection.provider === 'selfhost'
        ? { provider: connection.provider, url: connection.url, username: connection.username, accountId: connection.accountId, token: connection.token }
        : { url: connection.url, username: connection.username, password: connection.password }
      const osEncrypted = secureAvailable()
      const data = osEncrypted
        ? safeStorage.encryptString(JSON.stringify({ vault, credential })).toString('base64')
        : vault
      writeJsonAtomic(dataPath(VAULT_FILE), { version: 1, osEncrypted, credentialsBundled: true, data }, true)
      volatileCredentials = osEncrypted ? undefined : credential
      invalidateVaultCache()
    },
    async get() {
      if (!secureAvailable()) return null
      const record = readJson(dataPath(CREDENTIAL_FILE), null)
      if (!record || record.version !== 1 || typeof record.encrypted !== 'string') return null
      try {
        return JSON.parse(safeStorage.decryptString(Buffer.from(record.encrypted, 'base64')))
      } catch (_) {
        return null
      }
    }
  }

  const storage = {
    async get(key) {
      if (key !== 'standaloneVault') return {}
      if (vaultCacheValid) return vaultCache ? { ...vaultCache } : {}
      const file = dataPath(VAULT_FILE)
      if (!fs.existsSync(file)) {
        vaultCache = null
        vaultCacheValid = true
        return {}
      }
      let record
      try {
        record = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch (_) {
        throw new Error('密码库文件格式异常，文件未被修改。')
      }
      if (!record || record.version !== 1 || !Object.prototype.hasOwnProperty.call(record, 'data'))
        throw new Error('密码库文件版本异常，文件未被修改。')
      try {
        if (record.osEncrypted) {
          if (!secureAvailable())
            throw new Error('Windows 安全存储暂不可用，密码库文件未被修改。请稍后重启应用或检查当前 Windows 用户会话。')
          try {
            const unpacked = unpack(record)
            vaultCache = unpacked
            vaultCacheValid = true
            return { ...unpacked }
          } catch (decryptErr) {
            const bakCandidates = [
              dataPath(VAULT_FILE + '.bak-dpapi'),
              dataPath(VAULT_FILE + '.bak')
            ]
            for (const bak of bakCandidates) {
              if (fs.existsSync(bak)) {
                try {
                  const bakRecord = JSON.parse(fs.readFileSync(bak, 'utf8'))
                  if (bakRecord && Object.prototype.hasOwnProperty.call(bakRecord, 'data')) {
                    const recovered = unpack(bakRecord)
                    if (recovered.standaloneVault?.vaultId) {
                      console.warn('[密码管理] 密码库当前文件解密失败，已从可用备份中成功恢复：', bak)
                      return recovered
                    }
                  }
                } catch (_) {}
              }
            }
            throw decryptErr
          }
        }
        const unpacked = unpack(record)
        vaultCache = unpacked
        vaultCacheValid = true
        return { ...unpacked }
      } catch (failure) {
        throw new Error(failure.message || '密码库文件无法解密，文件未被修改。')
      }
    },
    async set(values) {
      if (!Object.prototype.hasOwnProperty.call(values, 'standaloneVault')) return
      const data = values.standaloneVault
      if (secureAvailable()) {
        const encrypted = safeStorage.encryptString(JSON.stringify(data)).toString('base64')
        writeJsonAtomic(dataPath(VAULT_FILE), { version: 1, osEncrypted: true, data: encrypted })
      } else {
        // The vault envelope itself is authenticated and encrypted with the master password.
        writeJsonAtomic(dataPath(VAULT_FILE), { version: 1, osEncrypted: false, data })
      }
      invalidateVaultCache()
    },
    async remove(key) {
      if (key === 'standaloneVault') {
        const file = dataPath(VAULT_FILE)
        if (fs.existsSync(file)) fs.unlinkSync(file)
        volatileCredentials = undefined
        invalidateVaultCache()
      }
    }
  }

  let volatileSession
  const readSession = () => {
    if (sessionCache) return sessionCache
    const values = readJson(dataPath('session.json'), {})
    // Old desktop adapters persisted a browser session key. Retire that field
    // without restoring it; disk data must never be an unlock source.
    if (Object.prototype.hasOwnProperty.call(values, 'standaloneSession')) {
      delete values.standaloneSession
      try { writeJsonAtomic(dataPath('session.json'), values) } catch (_) { throw new Error('旧会话信息无法安全迁移，请检查客户端数据目录的写入权限') }
    }
    sessionCache = values
    return values
  }
  try { readSession() } catch (_) { /* Retry before any unlock/session operation so the UI can report the error. */ }
  const sessionStorage = {
    async get(key) {
      const values = readSession()
      return { [key]: key === 'standaloneSession' ? volatileSession : values[key] }
    },
    async set(values) {
      const saved = readSession()
      const persistent = { ...values }
      if (Object.prototype.hasOwnProperty.call(persistent, 'standaloneSession')) {
        volatileSession = persistent.standaloneSession
        delete persistent.standaloneSession
      }
      if (Object.keys(persistent).length) {
        const next = { ...saved, ...persistent }
        writeJsonAtomic(dataPath('session.json'), next)
        sessionCache = next
      }
    },
    async remove(key) {
      const values = readSession()
      if (key === 'standaloneSession') { volatileSession = undefined; return }
      const next = { ...values }
      delete next[key]
      writeJsonAtomic(dataPath('session.json'), next)
      sessionCache = next
    }
  }
  return { credentials, storage, sessionStorage }
}
module.exports = { createStorage }
