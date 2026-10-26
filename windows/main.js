const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, clipboard, safeStorage, dialog, globalShortcut, powerMonitor, shell } = require('electron')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { createStandaloneVault } = require('../edge-extension/src/standalone-vault')
const { createAiVault } = require('../public/ai-vault')
const { requestAi, listAiModels } = require('./ai-runtime')
const { decodeUtoolsBackup } = require('./utools-migration')

const VAULT_FILE = 'vault.dat'
const PREFS_FILE = 'preferences.json'
const CREDENTIAL_FILE = 'webdav-credentials.dat'
const AI_SETTINGS_FILE = 'ai-settings.dat'
const ALLOWED_RPC = new Set([
  'session.status', 'groups.list', 'groups.create', 'groups.update', 'groups.delete',
  'accounts.search', 'accounts.get', 'accounts.create', 'accounts.update', 'accounts.delete', 'accounts.markUsed',
  'imports.previewBrowserCsv', 'imports.commit', 'backup.exportEncrypted', 'backup.importEncrypted',
  'migration.importUtools', 'sync.status', 'sync.run', 'sync.conflicts', 'sync.resolve',
  'sync.configure', 'sync.disconnect', 'sync.enable'
])
const DEFAULT_SHORTCUT = 'Ctrl+Shift+Space'
const DEV_MAIN_RESTART_EXIT_CODE = 87
app.setName('密码助手')
if (!app.isPackaged) {
  try {
    app.setPath('userData', path.join(app.getPath('appData'), '密码助手-dev'))
  } catch (_) {}
}

const gotSingleLock = app.requestSingleInstanceLock()
if (!gotSingleLock) {
  app.quit()
  process.exit(0)
}

app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')

const configureSessionData = () => {
  const baseName = !app.isPackaged ? '密码助手-dev' : app.getName()
  const localAppData = process.env.LOCALAPPDATA
  const candidates = [
    path.join(app.getPath('userData'), 'session-data'),
    localAppData && path.join(localAppData, baseName, 'SessionData'),
    path.join(app.getPath('temp'), baseName, 'SessionData')
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      fs.mkdirSync(candidate, { recursive: true })
      fs.accessSync(candidate, fs.constants.R_OK | fs.constants.W_OK)
      app.setPath('sessionData', candidate)
      return
    } catch (_) {}
  }
  console.warn('Unable to configure a writable Electron session-data directory; using the default path.')
}
configureSessionData()
let mainWindow = null
let tray = null
let vault = null
let quitting = false
let clearClipboardTimer = null
let lastCopiedText = ''
const DEFAULT_PREFERENCES = {
  shortcut: DEFAULT_SHORTCUT,
  startAtLogin: false,
  autoLockMode: 'time',
  autoLockMinutes: 5,
  autoLockAction: 'lock',
  themeStyle: 'windows'
}
let preferences = { ...DEFAULT_PREFERENCES }
let volatileCredentials = null
let aiVaultKey = null
let aiVaultId = ''
let aiRevision = ''
let volatileAiSettings = null
const aiDocuments = new Map()
const aiChanges = new Set()

const dataPath = name => path.join(app.getPath('userData'), name)
const assertTrustedSender = event => {
  const senderUrl = event.senderFrame && event.senderFrame.url || ''
  if (!mainWindow || event.sender !== mainWindow.webContents || !senderUrl.startsWith('file://') || !senderUrl.endsWith('/index.html')) {
    throw new Error('拒绝来自非客户端页面的请求')
  }
}
const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
  assertTrustedSender(event)
  return callback(event, ...args)
})
const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (_) { return fallback }
}
const writeJsonAtomic = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, file)
}
const secureAvailable = () => process.platform === 'win32' && safeStorage.isEncryptionAvailable()
const cloneJson = value => value == null ? value : JSON.parse(JSON.stringify(value))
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
  if (parts.length !== 4 || parts[0] !== 'v2' || !/^[a-f0-9]{24}$/i.test(parts[1]) || !/^[a-f0-9]{32}$/i.test(parts[2]) || !/^(?:[a-f0-9]{2})*$/i.test(parts[3])) throw new Error('AI 加密数据格式异常')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex'))
  decipher.setAuthTag(Buffer.from(parts[2], 'hex'))
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8')
}
const aiStorePath = () => aiVaultId ? dataPath(`ai-management-${aiVaultId}.json`) : null
const aiStore = {
  read() {
    const file = aiStorePath()
    return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  },
  write(value) {
    const file = aiStorePath()
    if (!file) throw new Error('无法确定当前密码库的 AI 历史位置')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temporary = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp'
    try {
      fs.writeFileSync(temporary, value, { encoding: 'utf8', mode: 0o600 })
      fs.renameSync(temporary, file)
    } finally { try { fs.unlinkSync(temporary) } catch (_) {} }
  },
  clear() {
    const file = aiStorePath()
    if (file && fs.existsSync(file)) fs.unlinkSync(file)
  }
}
const aiDb = {
  allDocs(prefix = '') { return [...aiDocuments.values()].filter(doc => doc._id.startsWith(prefix)).map(cloneJson) },
  get(id) { return cloneJson(aiDocuments.get(id) || null) },
  put(doc) {
    if (!doc || typeof doc._id !== 'string') return { ok: false, error: { message: 'AI 记录格式无效' } }
    aiDocuments.set(doc._id, cloneJson(doc)); aiChanges.add(doc._id)
    return { ok: true, id: doc._id }
  },
  remove(doc) {
    const id = typeof doc === 'string' ? doc : doc && doc._id
    if (!id) return { ok: false, error: { message: 'AI 记录标识无效' } }
    aiDocuments.delete(id); aiChanges.add(id)
    return { ok: true, id }
  }
}
const defaultAiSettings = () => ({ apiKey: '', baseUrl: 'https://api.openai.com/v1', apiMode: 'responses', model: 'gpt-5' })
const readAiSettings = () => {
  if (volatileAiSettings) return { ...volatileAiSettings }
  if (!secureAvailable()) return defaultAiSettings()
  const saved = readJson(dataPath(AI_SETTINGS_FILE), null)
  if (!saved || saved.version !== 1 || typeof saved.encrypted !== 'string') return defaultAiSettings()
  try {
    const value = JSON.parse(safeStorage.decryptString(Buffer.from(saved.encrypted, 'base64')))
    return { ...defaultAiSettings(), ...value }
  } catch (_) { return defaultAiSettings() }
}
const publicAiSettings = value => ({
  baseUrl: value.baseUrl,
  apiMode: value.apiMode,
  model: value.model,
  configured: Boolean(value.apiKey) || value.apiMode === 'cli_codex',
  keyConfigured: Boolean(value.apiKey),
  secureStorage: secureAvailable()
})
const saveAiSettings = value => {
  const previous = readAiSettings()
  const apiMode = ['responses', 'chat_completions', 'cli_codex'].includes(value?.apiMode) ? value.apiMode : previous.apiMode
  const next = {
    apiKey: value?.clearApiKey ? '' : (typeof value?.apiKey === 'string' && value.apiKey ? value.apiKey : previous.apiKey),
    baseUrl: String(value?.baseUrl || previous.baseUrl).trim().slice(0, 2000),
    apiMode,
    model: String(value?.model || previous.model).trim().slice(0, 200)
  }
  if (next.apiKey.length > 16000) throw new Error('API Key 长度超限')
  if (next.apiMode !== 'cli_codex' && !next.baseUrl) throw new Error('请填写 AI 服务地址')
  if (secureAvailable()) {
    const encrypted = safeStorage.encryptString(JSON.stringify(next)).toString('base64')
    writeJsonAtomic(dataPath(AI_SETTINGS_FILE), { version: 1, encrypted })
  }
  volatileAiSettings = next
  return publicAiSettings(next)
}
const clearAiVaultSession = () => {
  if (aiVaultKey) aiVaultKey.fill(0)
  aiVaultKey = null; aiVaultId = ''; aiRevision = ''
  aiDocuments.clear(); aiChanges.clear()
  if (desktopAiVault) desktopAiVault.reset()
  emit('locked')
}
const setAiVaultSession = async password => {
  const saved = (await storage.get('standaloneVault')).standaloneVault
  if (!saved || !/^[a-f0-9]{32}$/i.test(saved.salt || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(saved.vaultId || '')) throw new Error('无法读取密码库加密配置')
  const nextKey = crypto.scryptSync(String(password), Buffer.from(saved.salt, 'hex'), 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  if (aiVaultKey) aiVaultKey.fill(0)
  aiVaultKey = nextKey; aiVaultId = saved.vaultId
  aiRevision = ''; aiDocuments.clear(); aiChanges.clear()
  desktopAiVault.reset()
}
const refreshAiDocuments = async () => {
  if (!aiVaultKey) throw new Error('密码库已锁定，请重新解锁')
  const snapshot = await vault.call('ai.snapshot')
  aiDocuments.clear()
  snapshot.docs.forEach(doc => aiDocuments.set(doc._id, cloneJson(doc)))
  aiChanges.clear(); aiRevision = snapshot.revision
  return snapshot
}
const commitAiDocuments = async () => {
  if (!aiChanges.size) return { count: 0 }
  const changes = [...aiChanges].map(id => ({ id, doc: cloneJson(aiDocuments.get(id) || null) }))
  try {
    const result = await vault.call('ai.commit', { expectedRevision: aiRevision, changes })
    aiRevision = result.revision; aiChanges.clear()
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
  createId: prefix => prefix + '/' + crypto.randomBytes(16).toString('hex'),
  store: aiStore,
  request: requestAi
})
const copyToClipboard = value => {
  if (!value || value.length > 20000) throw new Error('没有可复制的内容')
  clipboard.writeText(value)
  lastCopiedText = value
  clearTimeout(clearClipboardTimer)
  clearClipboardTimer = setTimeout(() => {
    if (clipboard.readText() === lastCopiedText) clipboard.clear()
    lastCopiedText = ''
  }, 30000)
}

const credentials = {
  async save(value) {
    volatileCredentials = { url: value.url, username: value.username, password: value.password }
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
    } catch (_) { return null }
  }
}

const storage = {
  async get(key) {
    if (key !== 'standaloneVault') return {}
    const file = dataPath(VAULT_FILE)
    if (!fs.existsSync(file)) return {}
    let record
    try { record = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (_) { throw new Error('密码库文件格式异常，文件未被修改。') }
    if (!record || record.version !== 1 || !Object.prototype.hasOwnProperty.call(record, 'data')) throw new Error('密码库文件版本异常，文件未被修改。')
    try {
      if (record.osEncrypted) {
        if (!secureAvailable()) throw new Error('Windows 安全存储暂不可用，密码库文件未被修改。请稍后重启应用或检查当前 Windows 用户会话。')
        return { standaloneVault: JSON.parse(safeStorage.decryptString(Buffer.from(record.data, 'base64'))) }
      }
      return { standaloneVault: record.data }
    } catch (failure) { throw new Error(failure.message || '密码库文件无法解密，文件未被修改。') }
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
      try { fs.unlinkSync(dataPath(VAULT_FILE)) } catch (_) {}
    }
  }
}
const sessionStorage = {
  async get(key) { return { [key]: readJson(dataPath('session.json'), {})[key] } },
  async set(values) { writeJsonAtomic(dataPath('session.json'), { ...readJson(dataPath('session.json'), {}), ...values }) },
  async remove(key) {
    const values = readJson(dataPath('session.json'), {})
    delete values[key]
    writeJsonAtomic(dataPath('session.json'), values)
  }
}

const safeSnapshot = async () => {
  const status = await vault.call('session.status')
  const stored = await storage.get('standaloneVault')
  const initialized = Boolean(stored.standaloneVault)
  if (!initialized) return { ...status, initialized: false, connection: 'unpaired', vaultMode: 'standalone', groups: [], accounts: [], standaloneExists: false }
  if (!status.unlocked) return { ...status, initialized: true, connection: 'locked', vaultMode: 'standalone', groups: [], accounts: [], standaloneExists: true }
  const [groups, accounts] = await Promise.all([vault.call('groups.list'), vault.call('accounts.search', { query: '' })])
  return { ...status, connection: 'unlocked', vaultMode: 'standalone', groups, accounts, standaloneExists: true }
}

const readUtoolsBackup = async password => {
  const result = await dialog.showOpenDialog(mainWindow, { title: '选择 uTools 密码库加密备份', properties: ['openFile'], filters: [{ name: 'JSON 备份', extensions: ['json'] }] })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const raw = fs.readFileSync(result.filePaths[0], 'utf8')
  if (raw.length > 128 * 1024 * 1024) throw new Error('备份文件超过 128 MB')
  let backup
  try { backup = JSON.parse(raw) } catch (_) { throw new Error('无法读取 JSON 备份文件') }
  return { canceled: false, docs: await decodeUtoolsBackup(backup, password) }
}

const applyAutoLockPolicy = () => {
  if (vault) {
    try {
      vault.setAutoLockPolicy(
        preferences.autoLockMode || 'time',
        preferences.autoLockMinutes || 5,
        preferences.autoLockAction || 'lock'
      )
    } catch (e) {
      console.warn('Failed to apply auto lock policy:', e)
    }
  }
}
const showWindow = () => {
  if (!mainWindow) createWindow()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}
const emit = (event, payload) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:event', { event, payload }) }
const registerShortcut = (accelerator, fallback = preferences.shortcut || DEFAULT_SHORTCUT) => {
  globalShortcut.unregisterAll()
  let registered = false
  try {
    registered = Boolean(accelerator) && globalShortcut.register(accelerator, () => {
      showWindow()
      emit('quick-picker')
    })
  } catch (_) {}
  if (!registered) {
    if (fallback && fallback !== accelerator) {
      try { globalShortcut.register(fallback, () => { showWindow(); emit('quick-picker') }) } catch (_) {}
    }
    throw new Error('快捷键已被其他程序占用，已恢复上一个设置')
  }
}
const createTray = () => {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'tray-icon.png'))
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
  tray.setToolTip('密码助手')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示密码助手', click: showWindow },
    { label: '锁定密码库', click: async () => { vault.lock(); emit('locked') } },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit() } }
  ]))
  tray.on('double-click', showWindow)
}
const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 860,
    minHeight: 600,
    show: false,
    backgroundColor: '#f3ede1',
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })
  mainWindow.loadFile(path.join(__dirname, 'index.html'))
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      if (['https:', 'http:'].includes(parsed.protocol)) shell.openExternal(parsed.toString()).catch(() => {})
    } catch (_) {}
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('maximize', () => emit('window-maximized', true))
  mainWindow.on('unmaximize', () => emit('window-maximized', false))
  mainWindow.on('minimize', () => { if (vault) vault.lockOnImmediate() })
  mainWindow.on('close', event => {
    if (!quitting) {
      event.preventDefault()
      mainWindow.hide()
      if (vault) vault.lockOnImmediate()
    }
  })
  mainWindow.on('closed', () => { mainWindow = null })

  if (!app.isPackaged) {
    let rendererReloadTimer = null
    let mainRestartTimer = null
    try {
      fs.watch(__dirname, (eventType, filename) => {
        const changedFile = filename && filename.toString()
        if (changedFile === 'main.cjs' && process.env.PASSWORD_VAULT_DEV_WATCH === '1') {
          clearTimeout(mainRestartTimer)
          mainRestartTimer = setTimeout(() => {
            console.log('检测到 Electron 主进程更新，正在重启以重新注册 IPC 通道...')
            if (vault) vault.lock()
            globalShortcut.unregisterAll()
            clearTimeout(clearClipboardTimer)
            app.exit(DEV_MAIN_RESTART_EXIT_CODE)
          }, 300)
        } else if (changedFile && (changedFile.endsWith('.js') || changedFile.endsWith('.css') || changedFile.endsWith('.html'))) {
          clearTimeout(rendererReloadTimer)
          rendererReloadTimer = setTimeout(() => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.reload()
            }
          }, 150)
        }
      })
    } catch (_) {}

    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown') {
        if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
          mainWindow.webContents.toggleDevTools()
          event.preventDefault()
        } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
          mainWindow.webContents.reload()
          event.preventDefault()
        }
      }
    })
  }
}

handle('desktop:status', safeSnapshot)
handle('desktop:create-local', async (_, password) => {
  const secret = String(password || '')
  await vault.createLocal(secret)
  await setAiVaultSession(secret)
  applyAutoLockPolicy()
  return safeSnapshot()
})
handle('desktop:connect', async (_, params) => {
  const options = params || {}
  await vault.connect(options)
  await setAiVaultSession(String(options.masterPassword || ''))
  applyAutoLockPolicy()
  return safeSnapshot()
})
handle('desktop:unlock', async (_, password) => {
  const secret = String(password || '')
  applyAutoLockPolicy()
  await vault.call('session.unlock', { password: secret })
  await setAiVaultSession(secret)
  return safeSnapshot()
})
handle('desktop:lock', async () => { vault.lock(); return safeSnapshot() })
handle('desktop:reset-vault', async () => {
  clearAiVaultSession()
  const file = dataPath(VAULT_FILE)
  if (fs.existsSync(file)) {
    const backupName = `${file}.bak-${Date.now()}`
    try { fs.renameSync(file, backupName) } catch (_) { fs.unlinkSync(file) }
  }
  try { fs.unlinkSync(dataPath('session.json')) } catch (_) {}
  try { fs.unlinkSync(dataPath(CREDENTIAL_FILE)) } catch (_) {}
  vault = createStandaloneVault(storage, sessionStorage, fetch, credentials, clearAiVaultSession)
  applyAutoLockPolicy()
  return safeSnapshot()
})
handle('desktop:rpc', async (_, method, params = {}) => {
  if (!ALLOWED_RPC.has(method)) throw new Error('不允许调用该密码库操作')
  const result = await vault.call(method, params)
  if (['accounts.create', 'accounts.update', 'accounts.delete', 'groups.create', 'groups.update', 'groups.delete', 'imports.commit', 'backup.importEncrypted', 'migration.importUtools'].includes(method)) emit('state-changed')
  return result
})
handle('desktop:ai-settings', () => publicAiSettings(readAiSettings()))
handle('desktop:ai-save-settings', (_, settings) => saveAiSettings(settings || {}))
handle('desktop:ai-list-models', async (_, params = {}) => {
  const saved = readAiSettings()
  return listAiModels({
    apiMode: params.apiMode || saved.apiMode,
    baseUrl: params.baseUrl || saved.baseUrl,
    apiKey: String(params.apiKey || saved.apiKey || ''),
    refresh: params.refresh === true
  })
})
handle('desktop:ai-context', async (_, params = {}) => {
  await refreshAiDocuments()
  return desktopAiVault.context(params)
})
handle('desktop:ai-analyze', async (_, params = {}) => {
  await refreshAiDocuments()
  const settings = readAiSettings()
  if (!publicAiSettings(settings).configured) throw new Error('请先在应用设置中配置 AI API Key 或本地 CLI')
  return desktopAiVault.analyze({ ...params, ...settings })
})
handle('desktop:ai-validate', async (_, params = {}) => {
  await refreshAiDocuments()
  return desktopAiVault.validate(params)
})
handle('desktop:ai-apply', async (_, params = {}) => {
  await refreshAiDocuments()
  const result = desktopAiVault.apply(params)
  await commitAiDocuments()
  return result
})
handle('desktop:ai-undo', async () => {
  await refreshAiDocuments()
  const result = desktopAiVault.undoLast()
  await commitAiDocuments()
  return result
})
handle('desktop:ai-recover', async () => {
  await refreshAiDocuments()
  const recovered = desktopAiVault.recover()
  if (recovered) await commitAiDocuments()
  return recovered
})
handle('desktop:ai-can-undo', () => desktopAiVault.canUndo())
handle('desktop:ai-random-password', () => desktopAiVault.randomPassword())
handle('desktop:ai-list-conversations', () => desktopAiVault.listConversations())
handle('desktop:ai-save-conversation', (_, value) => desktopAiVault.saveConversation(value || {}))
handle('desktop:ai-delete-conversation', (_, id) => desktopAiVault.deleteConversation(String(id || '')))
handle('desktop:ai-clear-conversations', () => desktopAiVault.clearConversations())
handle('desktop:ai-close', () => { desktopAiVault.close(); return true })
handle('desktop:import-utools', async (_, password) => {
  const backup = await readUtoolsBackup(password)
  if (backup.canceled) return backup
  const result = await vault.call('migration.importUtools', { docs: backup.docs })
  emit('state-changed')
  return result
})
handle('desktop:detect-utools', async () => {
  try {
    const appData = app.getPath('appData')
    const syncStateFile = path.join(appData, 'uTools', 'utools-password-manager', 'mobile-sync-state.json')
    if (fs.existsSync(syncStateFile)) {
      const content = JSON.parse(fs.readFileSync(syncStateFile, 'utf8'))
      const records = content?.state?.records || {}
      const accountCount = Object.keys(records).filter(k => k.startsWith('account/')).length
      return {
        detected: true,
        webdavUrl: content.url || '',
        accountCount
      }
    }
  } catch (_) {}
  return { detected: false }
})
handle('desktop:pick-utools-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择 uTools 密码库加密备份',
    properties: ['openFile'],
    filters: [
      { name: 'JSON 备份 (*.json)', extensions: ['json'] },
      { name: '所有文件 (*.*)', extensions: ['*'] }
    ]
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  return {
    canceled: false,
    filePath: result.filePaths[0],
    fileName: path.basename(result.filePaths[0])
  }
})
handle('desktop:init-from-utools', async (_, options = {}) => {
  let targetPath = options.filePath
  if (!targetPath) {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: '选择 uTools 密码库加密备份',
      properties: ['openFile'],
      filters: [
        { name: 'JSON 备份 (*.json)', extensions: ['json'] },
        { name: '所有文件 (*.*)', extensions: ['*'] }
      ]
    })
    if (picked.canceled || !picked.filePaths[0]) return { canceled: true }
    targetPath = picked.filePaths[0]
  }

  const utoolsPassword = String(options.utoolsPassword || '')
  if (!utoolsPassword) throw new Error('请输入原 uTools 密码库的开门密码')

  const raw = fs.readFileSync(targetPath, 'utf8')
  if (raw.length > 128 * 1024 * 1024) throw new Error('备份文件超过 128 MB')
  let backup
  try {
    backup = JSON.parse(raw)
  } catch (_) {
    throw new Error('无法读取备份文件，文件不是合法的 JSON 格式')
  }

  const docs = await decodeUtoolsBackup(backup, utoolsPassword)
  const masterPassword = String(options.newMasterPassword || utoolsPassword)
  if (masterPassword.length < 8) throw new Error('新密码库主密码至少需要 8 个字符')

  await vault.createLocal(masterPassword)
  const result = await vault.call('migration.importUtools', { docs })
  await setAiVaultSession(masterPassword)

  emit('state-changed')
  return { canceled: false, imported: result.imported, total: docs.length }
})
handle('desktop:import-encrypted', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { title: '导入加密密码库备份', properties: ['openFile'], filters: [{ name: 'JSON 备份', extensions: ['json'] }] })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const raw = fs.readFileSync(result.filePaths[0], 'utf8')
  if (raw.length > 128 * 1024 * 1024) throw new Error('备份文件超过 128 MB')
  const envelope = JSON.parse(raw)
  const imported = await vault.call('backup.importEncrypted', { envelope })
  emit('state-changed')
  return imported
})
handle('desktop:export-encrypted', async () => {
  const backup = await vault.call('backup.exportEncrypted')
  const result = await dialog.showSaveDialog(mainWindow, { title: '导出加密密码库备份', defaultPath: backup.fileName, filters: [{ name: 'JSON 备份', extensions: ['json'] }] })
  if (!result.canceled && result.filePath) fs.writeFileSync(result.filePath, backup.content, { encoding: 'utf8', mode: 0o600 })
  backup.content = ''
  return { canceled: result.canceled }
})
handle('desktop:copy', async (_, text) => {
  const value = String(text || '')
  copyToClipboard(value)
  return true
})
handle('desktop:copy-account-field', async (_, accountId, field) => {
  if (!['username', 'password'].includes(field)) throw new Error('不支持复制此字段')
  const account = await vault.call('accounts.get', { id: String(accountId || ''), includePassword: field === 'password' })
  try {
    if (!account[field]) throw new Error(field === 'password' ? '该账号没有保存密码' : '该账号没有填写用户名')
    copyToClipboard(account[field])
    await vault.call('accounts.markUsed', { id: account.id, expectedRev: account.rev }).catch(() => {})
    return true
  } finally { if (Object.prototype.hasOwnProperty.call(account, 'password')) account.password = '' }
})
handle('desktop:get-preferences', () => ({ ...preferences, secureStorage: secureAvailable() }))
handle('desktop:set-startup', (_, enabled) => {
  preferences.startAtLogin = Boolean(enabled)
  app.setLoginItemSettings({ openAtLogin: preferences.startAtLogin, args: ['--hidden'] })
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return preferences.startAtLogin
})
handle('desktop:set-shortcut', (_, accelerator) => {
  if (typeof accelerator !== 'string' || accelerator.length > 80) throw new Error('快捷键格式无效')
  const previous = preferences.shortcut
  try { registerShortcut(accelerator, previous) } catch (error) { preferences.shortcut = previous; throw error }
  preferences.shortcut = accelerator
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return preferences.shortcut
})
handle('desktop:set-auto-lock', (_, policy = {}) => {
  const nextMode = String(policy.mode || preferences.autoLockMode || 'time')
  const nextMinutes = Number(policy.minutes ?? preferences.autoLockMinutes ?? 5)
  const nextAction = String(policy.action || preferences.autoLockAction || 'lock')
  if (!['immediately', 'time', 'system-lock', 'never'].includes(nextMode)) throw new Error('自动锁定方式无效')
  if (!Number.isInteger(nextMinutes) || nextMinutes < 1 || nextMinutes > 1440) throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
  if (!['lock', 'logout'].includes(nextAction)) throw new Error('超时操作无效')
  preferences.autoLockMode = nextMode
  preferences.autoLockMinutes = nextMinutes
  preferences.autoLockAction = nextAction
  applyAutoLockPolicy()
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return { autoLockMode: preferences.autoLockMode, autoLockMinutes: preferences.autoLockMinutes, autoLockAction: preferences.autoLockAction }
})
handle('desktop:save-preferences', (_, patch = {}) => {
  if (patch.autoLockMode !== undefined || patch.autoLockMinutes !== undefined || patch.autoLockAction !== undefined) {
    const nextMode = String(patch.autoLockMode ?? preferences.autoLockMode ?? 'time')
    const nextMinutes = Number(patch.autoLockMinutes ?? preferences.autoLockMinutes ?? 5)
    const nextAction = String(patch.autoLockAction ?? preferences.autoLockAction ?? 'lock')
    if (!['immediately', 'time', 'system-lock', 'never'].includes(nextMode)) throw new Error('自动锁定方式无效')
    if (!Number.isInteger(nextMinutes) || nextMinutes < 1 || nextMinutes > 1440) throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
    if (!['lock', 'logout'].includes(nextAction)) throw new Error('超时操作无效')
    preferences.autoLockMode = nextMode
    preferences.autoLockMinutes = nextMinutes
    preferences.autoLockAction = nextAction
    applyAutoLockPolicy()
  }
  if (typeof patch.startAtLogin === 'boolean') {
    preferences.startAtLogin = patch.startAtLogin
    app.setLoginItemSettings({ openAtLogin: preferences.startAtLogin, args: ['--hidden'] })
  }
  if (typeof patch.shortcut === 'string') {
    if (patch.shortcut.length > 80) throw new Error('快捷键格式无效')
    const previous = preferences.shortcut
    try { registerShortcut(patch.shortcut, previous) } catch (error) { preferences.shortcut = previous; throw error }
    preferences.shortcut = patch.shortcut
  }
  if (['windows', 'extension', 'classic'].includes(patch.themeStyle)) {
    preferences.themeStyle = patch.themeStyle
  }
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return { ...preferences, secureStorage: secureAvailable() }
})
handle('desktop:show', () => { showWindow(); return true })
handle('desktop:request-quick-picker', () => { showWindow(); emit('quick-picker'); return true })
handle('desktop:open-external', async (_, value) => {
  let parsed
  try { parsed = new URL(String(value || '')) } catch (_) { throw new Error('网址格式不正确') }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('只允许打开普通 HTTP 或 HTTPS 网址')
  await shell.openExternal(parsed.toString())
  return true
})
handle('desktop:window-minimize', () => {
  if (mainWindow) {
    mainWindow.minimize()
    if (vault) vault.lockOnImmediate()
  }
  return true
})
handle('desktop:window-maximize', () => {
  if (!mainWindow) return false
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize()
    return false
  } else {
    mainWindow.maximize()
    return true
  }
})
handle('desktop:window-is-maximized', () => mainWindow ? mainWindow.isMaximized() : false)
handle('desktop:window-close', () => { if (mainWindow) mainWindow.close(); return true })

app.whenReady().then(() => {
  preferences = { ...preferences, ...readJson(dataPath(PREFS_FILE), {}) }
  vault = createStandaloneVault(storage, sessionStorage, fetch, credentials, clearAiVaultSession)
  applyAutoLockPolicy()
  createTray()
  try { registerShortcut(preferences.shortcut || DEFAULT_SHORTCUT) } catch (_) {
    preferences.shortcut = 'Ctrl+Alt+P'
    try { registerShortcut(preferences.shortcut, '') } catch (_) { preferences.shortcut = '' }
  }
  createWindow()
  app.on('second-instance', showWindow)
  if (process.argv.includes('--hidden')) mainWindow.hide()
  powerMonitor.on('lock-screen', () => {
    if (vault) {
      if (preferences.autoLockMode === 'system-lock') {
        vault.lockOnSystemLock()
      } else if (preferences.autoLockMode === 'immediately') {
        vault.lockOnImmediate()
      }
    }
  })
  app.on('activate', showWindow)
})
app.on('before-quit', () => { quitting = true; if (vault) vault.lock(); globalShortcut.unregisterAll(); clearTimeout(clearClipboardTimer) })
