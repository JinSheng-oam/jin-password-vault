const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { safeStorage } = require('electron')
const { createAiVault } = require('../../public/ai-vault')
const { requestAi } = require('../ai-runtime')
const { apiKeyForEndpoint } = require('../../public/preload/ai-import')
const { readJson, writeJsonAtomic, secureAvailable } = require('./files')

function createAiSession({ getVault, storage, dataPath, AI_SETTINGS_FILE, emit }) {
  let aiVaultKey = null

  let aiVaultId = ''

  let aiRevision = ''

  let volatileAiSettings = null

  const aiDocuments = new Map()

  const aiChanges = new Set()

  const cloneJson = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)))

  const encryptAiValue = (key, value) => {
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('AI 密码库密钥不可用')
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
    const ciphertext = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()])
    return 'v2:' + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + ciphertext.toString('hex')
  }

  const decryptAiValue = (key, value) => {
    if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('AI 密码库密钥不可用')
    const parts = String(value || '').split(':')
    if (
      parts.length !== 4 ||
      parts[0] !== 'v2' ||
      !/^[a-f0-9]{24}$/i.test(parts[1]) ||
      !/^[a-f0-9]{32}$/i.test(parts[2]) ||
      !/^(?:[a-f0-9]{2})*$/i.test(parts[3])
    )
      throw new Error('AI 加密数据格式异常')
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex'))
    decipher.setAuthTag(Buffer.from(parts[2], 'hex'))
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8')
  }

  const aiStorePath = () => (aiVaultId ? dataPath(`ai-management-${aiVaultId}.json`) : null)
  const writeHistory = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temporary = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp'
    try {
      fs.writeFileSync(temporary, value, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(temporary, file)
    } finally { try { fs.unlinkSync(temporary) } catch (_) {} }
  }

  const aiStore = {
    read() {
      const file = aiStorePath()
      return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
    },
    write(value) {
      const file = aiStorePath()
      if (!file) throw new Error('无法确定当前密码库的 AI 历史位置')
      writeHistory(file, value)
    },
    clear() {
      const file = aiStorePath()
      if (file && fs.existsSync(file)) fs.unlinkSync(file)
    }
  }

  const aiDb = {
    allDocs(prefix = '') {
      return [...aiDocuments.values()].filter((doc) => doc._id.startsWith(prefix)).map(cloneJson)
    },
    get(id) {
      return cloneJson(aiDocuments.get(id) || null)
    },
    put(doc) {
      if (!doc || typeof doc._id !== 'string') return { ok: false, error: { message: 'AI 记录格式无效' } }
      aiDocuments.set(doc._id, cloneJson(doc))
      aiChanges.add(doc._id)
      return { ok: true, id: doc._id }
    },
    remove(doc) {
      const id = typeof doc === 'string' ? doc : doc && doc._id
      if (!id) return { ok: false, error: { message: 'AI 记录标识无效' } }
      aiDocuments.delete(id)
      aiChanges.add(id)
      return { ok: true, id }
    }
  }

  const defaultAiSettings = () => ({
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    apiMode: 'responses',
    model: 'gpt-5'
  })

  const readAiSettings = () => {
    if (volatileAiSettings) return { ...volatileAiSettings }
    if (!secureAvailable()) return defaultAiSettings()
    const saved = readJson(dataPath(AI_SETTINGS_FILE), null)
    if (!saved || saved.version !== 1 || typeof saved.encrypted !== 'string') return defaultAiSettings()
    try {
      const value = JSON.parse(safeStorage.decryptString(Buffer.from(saved.encrypted, 'base64')))
      return { ...defaultAiSettings(), ...value }
    } catch (_) {
      return defaultAiSettings()
    }
  }

  const publicAiSettings = (value) => ({
    baseUrl: value.baseUrl,
    apiMode: value.apiMode,
    model: value.model,
    configured: Boolean(value.model) && (Boolean(value.apiKey) || ['cli_codex', 'cli_agy'].includes(value.apiMode)),
    keyConfigured: Boolean(value.apiKey),
    secureStorage: secureAvailable()
  })

  const saveAiSettings = (value) => {
    const previous = readAiSettings()
    const apiMode = ['responses', 'chat_completions', 'cli_codex', 'cli_agy'].includes(value?.apiMode)
      ? value.apiMode
      : previous.apiMode
    const baseUrl = String(value?.baseUrl || previous.baseUrl).trim().slice(0, 2000)
    const next = {
      apiKey: value?.clearApiKey
        ? ''
        : apiKeyForEndpoint({ apiKey: typeof value?.apiKey === 'string' ? value.apiKey : '', baseUrl }, previous),
      baseUrl,
      apiMode,
      model: String(typeof value?.model === 'string' ? value.model : previous.model)
        .trim()
        .slice(0, 200)
    }
    if (next.apiKey.length > 16000) throw new Error('API Key 长度超限')
    if (!next.apiMode.startsWith('cli_') && !next.baseUrl) throw new Error('请填写 AI 服务地址')
    if (next.apiMode.startsWith('cli_') && !next.model) throw new Error('请选择或填写 CLI 模型')
    if (secureAvailable()) {
      const encrypted = safeStorage.encryptString(JSON.stringify(next)).toString('base64')
      writeJsonAtomic(dataPath(AI_SETTINGS_FILE), { version: 1, encrypted })
    }
    volatileAiSettings = next
    return publicAiSettings(next)
  }

  const clearAiVaultSession = () => {
    if (aiVaultKey) aiVaultKey.fill(0)
    aiVaultKey = null
    aiVaultId = ''
    aiRevision = ''
    aiDocuments.clear()
    aiChanges.clear()
    if (desktopAiVault) desktopAiVault.reset()
    emit('locked')
  }

  const setAiVaultSession = async (password) => {
    const saved = (await storage.get('standaloneVault')).standaloneVault
    if (!saved || !/^[a-f0-9]{32}$/i.test(saved.salt || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(saved.vaultId || ''))
      throw new Error('无法读取密码库加密配置')
    const nextKey = await new Promise((resolve, reject) => {
      crypto.scrypt(String(password), Buffer.from(saved.salt, 'hex'), 32, {
        N: 16384,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024
      }, (err, key) => (err ? reject(err) : resolve(key)))
    })
    if (aiVaultKey) aiVaultKey.fill(0)
    aiVaultKey = nextKey
    aiVaultId = saved.vaultId + '-' + saved.epoch
    const legacy = dataPath(`ai-management-${saved.vaultId}.json`)
    if (!fs.existsSync(aiStorePath()) && fs.existsSync(legacy)) {
      const raw = fs.readFileSync(legacy, 'utf8')
      let valid = false
      try { JSON.parse(decryptAiValue(aiVaultKey, raw)); valid = true } catch (_) { /* A legacy history from another epoch stays untouched. */ }
      if (valid) writeHistory(aiStorePath(), raw)
    }
    aiRevision = ''
    aiDocuments.clear()
    aiChanges.clear()
    desktopAiVault.reset()
  }

  const refreshAiDocuments = async () => {
    if (!aiVaultKey) throw new Error('密码库已锁定，请重新解锁')
    const snapshot = await getVault().call('ai.snapshot')
    aiDocuments.clear()
    snapshot.docs.forEach((doc) => aiDocuments.set(doc._id, cloneJson(doc)))
    aiChanges.clear()
    aiRevision = snapshot.revision
    return snapshot
  }
  const prepareRekeyHistory = ({ vaultId, epoch, salt, newPassword }) => {
    const raw = aiStore.read()
    if (!raw) return
    const state = JSON.parse(decryptAiValue(aiVaultKey, raw))
    if (state.journal) throw new Error('请先打开 AI 工作区完成上次调整恢复，再维护主密码')
    const nextKey = crypto.scryptSync(newPassword, Buffer.from(salt, 'hex'), 32)
    try { writeHistory(dataPath(`ai-management-${vaultId}-${epoch}.json`), encryptAiValue(nextKey, JSON.stringify(state))) } finally { nextKey.fill(0) }
  }

  const commitAiDocuments = async () => {
    if (!aiChanges.size) return { count: 0 }
    const changes = [...aiChanges].map((id) => ({ id, doc: cloneJson(aiDocuments.get(id) || null) }))
    try {
      const result = await getVault().call('ai.commit', { expectedRevision: aiRevision, changes })
      aiRevision = result.revision
      aiChanges.clear()
      emit('state-changed')
      return { ...result, count: changes.length }
    } catch (error) {
      await refreshAiDocuments().catch(() => {})
      desktopAiVault.reset()
      throw error
    }
  }

  let desktopAiVault = null
  desktopAiVault = createAiVault({
    db: aiDb,
    getKey: () => {
      if (!aiVaultKey) throw new Error('密码库已锁定，请重新解锁')
      return aiVaultKey
    },
    encrypt: encryptAiValue,
    decrypt: decryptAiValue,
    createId: (prefix) => prefix + '/' + crypto.randomBytes(16).toString('hex'),
    store: aiStore,
    request: requestAi
  })
  return {
    readAiSettings,
    publicAiSettings,
    saveAiSettings,
    clearAiVaultSession,
    setAiVaultSession,
    refreshAiDocuments,
    commitAiDocuments,
    prepareRekeyHistory,
    desktopAiVault
  }
}
module.exports = { createAiSession }
