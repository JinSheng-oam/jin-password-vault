const fs = require('fs')

const { safeStorage } = require('electron')
const { readJson, writeJsonAtomic, secureAvailable } = require('./files')

function createStorage({ dataPath, VAULT_FILE, CREDENTIAL_FILE }) {
  let volatileCredentials = null

  const credentials = {
    async save(value) {
      volatileCredentials = value.provider === 'selfhost'
        ? { provider: value.provider, url: value.url, username: value.username, accountId: value.accountId, token: value.token }
        : { url: value.url, username: value.username, password: value.password }
      if (!secureAvailable()) return
      const encrypted = safeStorage.encryptString(JSON.stringify(volatileCredentials)).toString('base64')
      writeJsonAtomic(dataPath(CREDENTIAL_FILE), { version: 1, encrypted })
    },
    async get() {
      if (volatileCredentials) return volatileCredentials
      if (!secureAvailable()) return null
      const record = readJson(dataPath(CREDENTIAL_FILE), null)
      if (!record || record.version !== 1 || typeof record.encrypted !== 'string') return null
      try {
        volatileCredentials = JSON.parse(safeStorage.decryptString(Buffer.from(record.encrypted, 'base64')))
        return volatileCredentials
      } catch (_) {
        return null
      }
    }
  }

  const storage = {
    async get(key) {
      if (key !== 'standaloneVault') return {}
      const file = dataPath(VAULT_FILE)
      if (!fs.existsSync(file)) return {}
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
            return { standaloneVault: JSON.parse(safeStorage.decryptString(Buffer.from(record.data, 'base64'))) }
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
                    const recovered = bakRecord.osEncrypted
                      ? JSON.parse(safeStorage.decryptString(Buffer.from(bakRecord.data, 'base64')))
                      : bakRecord.data
                    if (recovered && recovered.vaultId) {
                      console.warn('[密码管理] 密码库当前文件解密失败，已从可用备份中成功恢复：', bak)
                      return { standaloneVault: recovered }
                    }
                  }
                } catch (_) {}
              }
            }
            throw decryptErr
          }
        }
        return { standaloneVault: record.data }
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
    },
    async remove(key) {
      if (key === 'standaloneVault') {
        const file = dataPath(VAULT_FILE)
        if (fs.existsSync(file)) fs.unlinkSync(file)
      }
    }
  }

  let volatileSession
  const readSession = () => {
    const values = readJson(dataPath('session.json'), {})
    // Old desktop adapters persisted a browser session key. Retire that field
    // without restoring it; disk data must never be an unlock source.
    if (Object.prototype.hasOwnProperty.call(values, 'standaloneSession')) {
      delete values.standaloneSession
      try { writeJsonAtomic(dataPath('session.json'), values) } catch (_) { throw new Error('旧会话信息无法安全迁移，请检查客户端数据目录的写入权限') }
    }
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
      if (Object.keys(persistent).length) writeJsonAtomic(dataPath('session.json'), { ...saved, ...persistent })
    },
    async remove(key) {
      const values = readSession()
      if (key === 'standaloneSession') { volatileSession = undefined; return }
      delete values[key]
      writeJsonAtomic(dataPath('session.json'), values)
    }
  }
  return { credentials, storage, sessionStorage }
}
module.exports = { createStorage }
