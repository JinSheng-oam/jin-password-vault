const { app, ipcMain, clipboard, dialog, globalShortcut, powerMonitor, shell, safeStorage } = require('electron')

const fs = require('fs')

const path = require('path')

const { createStandaloneVault } = require('../edge-extension/src/standalone-vault')

const { listAiModels } = require('./ai-runtime')
const { apiKeyForEndpoint } = require('../public/preload/ai-import')
const { normalizeTypography } = require('./appearance')
const { registerUpdates } = require('./main/update')

const { decodeUtoolsBackup } = require('./utools-migration')

const { getDesktopDeviceName, primeDesktopHardwareModel } = require('../public/preload/device-info')

const VAULT_FILE = 'vault.dat'

const PREFS_FILE = 'preferences.json'

const CREDENTIAL_FILE = 'webdav-credentials.dat'

const AI_SETTINGS_FILE = 'ai-settings.dat'

const ALLOWED_RPC = new Set([
  'sync.manage',
  'trash.list', 'trash.restore', 'trash.purge',
  'accounts.totp', 'accounts.history', 'tools.health',
  'backup.preview', 'session.clearLocal',
  'imports.begin', 'imports.commitDraft', 'imports.classifyBrowserDraft',
  'sync.pairing',
  'maintenance.changePassword',
  'session.status',
  'groups.list',
  'groups.create',
  'groups.update',
  'groups.delete',
  'accounts.search',
  'accounts.get',
  'accounts.create',
  'accounts.update',
  'accounts.delete',
  'accounts.markUsed',
  'imports.previewBrowserCsv',
  'imports.commit',
  'backup.exportEncrypted',
  'backup.importEncrypted',
  'migration.importUtools',
  'sync.status',
  'sync.run',
  'sync.wake',
  'sync.pause',
  'sync.resume',
  'sync.setMode',
  'sync.conflicts',
  'sync.conflictDetails',
  'sync.resolve',
  'sync.takeoverEpoch',
  'sync.configure',
  'sync.disconnect',
  'sync.enable'
])

const DEFAULT_SHORTCUT = 'Ctrl+Shift+Space'

const DEV_MAIN_RESTART_EXIT_CODE = 87

app.setName('墨匣')

if (!app.isPackaged) {
  try {
    app.setPath('userData', path.join(app.getPath('appData'), '墨匣-dev'))
  } catch (_) {}
}

const gotSingleLock = app.requestSingleInstanceLock()

if (!gotSingleLock) {
  app.quit()
  process.exit(0)
}

app.commandLine.appendSwitch('disable-gpu-shader-disk-cache')

const configureSessionData = () => {
  const baseName = !app.isPackaged ? '墨匣-dev' : app.getName()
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

let vault = null

const DEFAULT_PREFERENCES = {
  shortcut: DEFAULT_SHORTCUT,
  startAtLogin: false,
  autoLockMode: 'time',
  autoLockMinutes: 5,
  autoLockAction: 'lock',
  themeStyle: 'windows',
  ...normalizeTypography()
}

let preferences = { ...DEFAULT_PREFERENCES }

const dataPath = (name) => path.join(app.getPath('userData'), name)

const { readJson, writeJsonAtomic, secureAvailable } = require('./main/files')
const { createStorage } = require('./main/storage')
const { createClipboard } = require('./main/clipboard')
const { createDesktopShell } = require('./main/shell')
const { createAiSession } = require('./main/ai-session')
const { createQuickUnlockManager } = require('./main/quick-unlock')
const { credentials, storage, sessionStorage } = createStorage({ dataPath, VAULT_FILE, CREDENTIAL_FILE })
const { copyToClipboard, cancelClipboardClear } = createClipboard(clipboard)
const {
  showWindow,
  showQuickPicker,
  hideQuickPicker,
  emit,
  registerShortcut,
  createTray,
  createWindow,
  getWindow,
  getQuickWindow,
  setQuickBlurSuppressed,
  beginQuit
} = createDesktopShell({
  getVault: () => vault,
  getPreferences: () => preferences,
  DEFAULT_SHORTCUT,
  DEV_MAIN_RESTART_EXIT_CODE,
  cancelClipboardClear,
  assetDirectory: __dirname
})
const quickUnlock = createQuickUnlockManager({
  filePath: dataPath('quick-unlock.dat'),
  safeStorage,
  isEncryptionAvailable: secureAvailable
})
let unlockedWithQuickUnlock = false
const {
  readAiSettings,
  publicAiSettings,
  saveAiSettings,
  clearAiVaultSession,
  setAiVaultSession,
  refreshAiDocuments,
  commitAiDocuments,
  desktopAiVault,
  prepareRekeyHistory
} = createAiSession({ getVault: () => vault, storage, dataPath, AI_SETTINGS_FILE, emit })

const assertTrustedSender = (event) => {
  const senderUrl = (event.senderFrame && event.senderFrame.url) || ''
  let parsedUrl
  try {
    parsedUrl = new URL(senderUrl)
  } catch (_) {
    throw new Error('拒绝来自非客户端页面的请求')
  }
  const mainSender = getWindow()?.webContents
  const quickSender = getQuickWindow()?.webContents
  const isKnownSender = (mainSender && event.sender === mainSender) || (quickSender && event.sender === quickSender)
  if (!isKnownSender || parsedUrl.protocol !== 'file:' || !parsedUrl.pathname.endsWith('/index.html')) {
    throw new Error('拒绝来自非客户端页面的请求')
  }
}

const handle = (channel, callback) =>
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event)
    return callback(event, ...args)
  })

registerUpdates({ handle, app, shell, folder: () => dataPath('updates') })

const safeSnapshot = async () => {
  const heartbeat = vault.heartbeat()
  const status = heartbeat.session
  const localRevision = heartbeat.sync.localRevision
  const stored = await storage.get('standaloneVault')
  const initialized = Boolean(stored.standaloneVault)
  if (!initialized)
    return {
      ...status,
      localRevision,
      initialized: false,
      connection: 'unpaired',
      vaultMode: 'standalone',
      groups: [],
      accounts: [],
      standaloneExists: false
    }
  if (!status.unlocked)
    return {
      ...status,
      localRevision,
      initialized: true,
      connection: 'locked',
      vaultMode: 'standalone',
      groups: [],
      accounts: [],
      standaloneExists: true
    }
  const [groups, accounts] = await Promise.all([
    vault.call('groups.list'),
    vault.call('accounts.search', { query: '' })
  ])
  return { ...status, localRevision, connection: 'unlocked', vaultMode: 'standalone', groups, accounts, standaloneExists: true }
}

const readUtoolsBackup = async (password) => {
  const result = await dialog.showOpenDialog(getWindow(), {
    title: '选择 uTools 密码库加密备份',
    properties: ['openFile'],
    filters: [{ name: 'JSON 备份', extensions: ['json'] }]
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const raw = fs.readFileSync(result.filePaths[0], 'utf8')
  if (raw.length > 128 * 1024 * 1024) throw new Error('备份文件超过 128 MB')
  let backup
  try {
    backup = JSON.parse(raw)
  } catch (_) {
    throw new Error('无法读取 JSON 备份文件')
  }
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

handle('desktop:status', safeSnapshot)
handle('desktop:heartbeat', () => vault.heartbeat())

const currentVaultId = async () => {
  try {
    const stored = await storage.get('standaloneVault')
    return stored?.standaloneVault?.vaultId || ''
  } catch (_) {
    return ''
  }
}

handle('desktop:create-local', async (_, password) => {
  const secret = String(password || '')
  unlockedWithQuickUnlock = false
  quickUnlock.disable()
  await vault.createLocal(secret)
  await setAiVaultSession(secret)
  applyAutoLockPolicy()
  emit('state-changed')
  return safeSnapshot()
})

handle('desktop:connect', async (_, params) => {
  const options = params || {}
  unlockedWithQuickUnlock = false
  quickUnlock.disable()
  await vault.connect(options)
  await setAiVaultSession(String(options.masterPassword || ''))
  applyAutoLockPolicy()
  emit('state-changed')
  return safeSnapshot()
})

handle('desktop:unlock', async (_, password) => {
  const secret = String(password || '')
  unlockedWithQuickUnlock = false
  applyAutoLockPolicy()
  await vault.call('session.unlock', { password: secret })
  await setAiVaultSession(secret)
  emit('state-changed')
  return safeSnapshot()
})

handle('desktop:quick-unlock-status', async () => quickUnlock.status({ vaultId: await currentVaultId() }))

handle('desktop:quick-unlock-enable', async (_, options = {}) => {
  const masterPassword = String(options.masterPassword || '')
  if (!masterPassword) throw new Error('请输入当前主密码以验证身份')
  await vault.call('session.unlock', { password: masterPassword })
  setQuickBlurSuppressed(true)
  try {
    return await quickUnlock.enable({
      mode: options.mode,
      pin: options.pin,
      masterPassword,
      vaultId: await currentVaultId()
    })
  } finally {
    setQuickBlurSuppressed(false)
  }
})

handle('desktop:quick-unlock-disable', async () => {
  quickUnlock.disable()
  return quickUnlock.status({ vaultId: await currentVaultId() })
})

handle('desktop:quick-unlock-unlock', async (_, options = {}) => {
  const vaultId = await currentVaultId()
  setQuickBlurSuppressed(true)
  let secret = ''
  try {
    secret = await quickUnlock.unlock({ pin: options.pin, vaultId })
    applyAutoLockPolicy()
    await vault.call('session.unlock', { password: secret })
    unlockedWithQuickUnlock = true
    await setAiVaultSession(secret)
    emit('state-changed')
    return safeSnapshot()
  } finally {
    secret = ''
    setQuickBlurSuppressed(false)
  }
})

handle('desktop:lock', async () => {
  unlockedWithQuickUnlock = false
  vault.lock()
  emit('locked')
  return safeSnapshot()
})

handle('desktop:reset-vault', async () => {
  unlockedWithQuickUnlock = false
  quickUnlock.disable()
  const file = dataPath(VAULT_FILE)
  if (fs.existsSync(file)) {
    const backupFile = dataPath(VAULT_FILE + '.corrupt-' + Date.now())
    try {
      fs.renameSync(file, backupFile)
    } catch (_) {
      try { fs.unlinkSync(file) } catch (_) {}
    }
  }
  if (vault) {
    try { vault.lock() } catch (_) {}
  }
  emit('locked')
  return safeSnapshot()
})

handle('desktop:rpc', async (_, method, params = {}) => {
  if (!ALLOWED_RPC.has(method)) throw new Error('不允许调用该密码库操作')
  const result = await vault.call(method, params)
  if (
    (method === 'maintenance.changePassword' && result?.changed) ||
    (method === 'sync.takeoverEpoch' && result?.takenOver)
  ) {
    quickUnlock.disable()
    unlockedWithQuickUnlock = false
  }
  if (
    [
      'trash.restore', 'session.clearLocal', 'maintenance.changePassword', 'sync.takeoverEpoch',
      'accounts.create',
      'accounts.update',
      'accounts.delete',
      'accounts.markUsed',
      'groups.create',
      'groups.update',
      'groups.delete',
      'imports.commit',
      'backup.importEncrypted',
      'migration.importUtools'
    ].includes(method)
  )
    emit('state-changed')
  return result
})

handle('desktop:ai-settings', () => publicAiSettings(readAiSettings()))
handle('desktop:cli-diagnostics', (_, params) => require('../public/preload/cli-diagnostics').diagnoseCli(params))

handle('desktop:ai-save-settings', (_, settings) => saveAiSettings(settings || {}))

handle('desktop:ai-list-models', async (_, params = {}) => {
  const saved = readAiSettings()
  const baseUrl = params.baseUrl || saved.baseUrl
  return listAiModels({
    apiMode: params.apiMode || saved.apiMode,
    baseUrl,
    apiKey: apiKeyForEndpoint({ apiKey: params.apiKey, baseUrl }, saved),
    refresh: params.refresh === true
  })
})

const aiProgress = (sender, progressId) => Number.isSafeInteger(progressId) ? progress => {
  if (!sender.isDestroyed()) sender.send('desktop:ai-progress', { progressId, progress })
} : undefined

handle('desktop:ai-import', async (event, input = {}) => {
  const before = await vault.call('ai.snapshot')
  const settings = readAiSettings()
  if (!publicAiSettings(settings).configured) throw new Error('请先配置 AI 服务或本地 CLI')
  const { analyzeDesktopImport } = require('./main/import-ai')
  const result = await analyzeDesktopImport(settings, input, undefined, aiProgress(event.sender, input.progressId))
  const after = await vault.call('ai.snapshot')
  if (after.revision !== before.revision) throw new Error('分析期间密码库已变化，请重新分析')
  return result
})

handle('desktop:ai-context', async (_, params = {}) => {
  await refreshAiDocuments()
  return desktopAiVault.context(params)
})

handle('desktop:ai-analyze', async (event, params = {}) => {
  await refreshAiDocuments()
  const settings = readAiSettings()
  if (!publicAiSettings(settings).configured) throw new Error('请先在应用设置中配置 AI API Key 或本地 CLI')
  return desktopAiVault.analyze({ ...params, ...settings }, aiProgress(event.sender, params.progressId))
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

handle('desktop:ai-close', () => {
  desktopAiVault.close()
  return true
})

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
      const accountCount = Object.keys(records).filter((k) => k.startsWith('account/')).length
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
  const result = await dialog.showOpenDialog(getWindow(), {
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
    const picked = await dialog.showOpenDialog(getWindow(), {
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
  const result = await dialog.showOpenDialog(getWindow(), {
    title: '导入加密密码库备份',
    properties: ['openFile'],
    filters: [{ name: 'JSON 备份', extensions: ['json'] }]
  })
  if (result.canceled || !result.filePaths[0]) return { canceled: true }
  const raw = fs.readFileSync(result.filePaths[0], 'utf8')
  if (raw.length > 128 * 1024 * 1024) throw new Error('备份文件超过 128 MB')
  const envelope = JSON.parse(raw)
  const imported = await vault.call('backup.importEncrypted', { envelope })
  emit('state-changed')
  return imported
})

handle('desktop:export-encrypted', async (_, masterPassword) => {
  if (unlockedWithQuickUnlock || masterPassword !== undefined) {
    const secret = String(masterPassword || '')
    if (!secret) throw new Error('导出加密备份需要验证主密码')
    await vault.call('session.unlock', { password: secret })
  }
  const backup = await vault.call('backup.exportEncrypted')
  const result = await dialog.showSaveDialog(getWindow(), {
    title: '导出加密密码库备份',
    defaultPath: backup.fileName,
    filters: [{ name: 'JSON 备份', extensions: ['json'] }]
  })
  if (!result.canceled && result.filePath)
    fs.writeFileSync(result.filePath, backup.content, { encoding: 'utf8', mode: 0o600 })
  backup.content = ''
  return { canceled: result.canceled }
})

handle('desktop:copy', async (_, text) => {
  const value = String(text || '')
  copyToClipboard(value)
  return true
})

const SENSITIVE_CLIPBOARD_FIELDS = new Set(['password', 'number', 'cvv', 'pin', 'content', 'idNumber', 'totp'])

handle('desktop:copy-account-field', async (_, accountId, field) => {
  if (!['username', 'password', 'totp', 'cardholder', 'number', 'content', 'idNumber', 'email'].includes(field)) {
    throw new Error('不支持复制此字段')
  }
  if (field === 'totp') {
    const totp = await vault.call('accounts.totp', { id: String(accountId || '') })
    if (!totp?.configured || !totp.code) throw new Error('该条目未配置动态验证码')
    copyToClipboard(totp.code)
    return { remaining: totp.remaining, copiedField: 'totp' }
  }
  const account = await vault.call('accounts.get', {
    id: String(accountId || ''),
    includePassword: SENSITIVE_CLIPBOARD_FIELDS.has(field)
  })
  try {
    if (!account[field]) {
      throw new Error(field === 'password' ? '该账号没有保存密码' : '该条目没有填写此字段')
    }
    copyToClipboard(account[field])
    await vault.call('accounts.markUsed', { id: account.id, expectedRev: account.rev })
      .then(() => emit('state-changed'))
      .catch(() => {})
    return { copiedField: field }
  } finally {
    for (const secretKey of ['password', 'number', 'cvv', 'pin', 'content', 'idNumber']) {
      if (Object.prototype.hasOwnProperty.call(account, secretKey)) account[secretKey] = ''
    }
  }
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
  try {
    registerShortcut(accelerator, previous)
  } catch (error) {
    preferences.shortcut = previous
    throw error
  }
  preferences.shortcut = accelerator
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return preferences.shortcut
})

handle('desktop:set-auto-lock', (_, policy = {}) => {
  const nextMode = String(policy.mode || preferences.autoLockMode || 'time')
  const nextMinutes = Number(policy.minutes ?? preferences.autoLockMinutes ?? 5)
  const nextAction = String(policy.action || preferences.autoLockAction || 'lock')
  if (!['immediately', 'time', 'system-lock', 'never'].includes(nextMode)) throw new Error('自动锁定方式无效')
  if (!Number.isInteger(nextMinutes) || nextMinutes < 1 || nextMinutes > 1440)
    throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
  if (!['lock', 'logout'].includes(nextAction)) throw new Error('超时操作无效')
  preferences.autoLockMode = nextMode
  preferences.autoLockMinutes = nextMinutes
  preferences.autoLockAction = 'lock'
  applyAutoLockPolicy()
  writeJsonAtomic(dataPath(PREFS_FILE), preferences)
  return {
    autoLockMode: preferences.autoLockMode,
    autoLockMinutes: preferences.autoLockMinutes,
    autoLockAction: preferences.autoLockAction
  }
})

handle('desktop:save-preferences', (_, patch = {}) => {
  if (patch.autoLockMode !== undefined || patch.autoLockMinutes !== undefined || patch.autoLockAction !== undefined) {
    const nextMode = String(patch.autoLockMode ?? preferences.autoLockMode ?? 'time')
    const nextMinutes = Number(patch.autoLockMinutes ?? preferences.autoLockMinutes ?? 5)
    const nextAction = String(patch.autoLockAction ?? preferences.autoLockAction ?? 'lock')
    if (!['immediately', 'time', 'system-lock', 'never'].includes(nextMode)) throw new Error('自动锁定方式无效')
    if (!Number.isInteger(nextMinutes) || nextMinutes < 1 || nextMinutes > 1440)
      throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
    if (!['lock', 'logout'].includes(nextAction)) throw new Error('超时操作无效')
    preferences.autoLockMode = nextMode
    preferences.autoLockMinutes = nextMinutes
    preferences.autoLockAction = 'lock'
    applyAutoLockPolicy()
  }
  if (typeof patch.startAtLogin === 'boolean') {
    preferences.startAtLogin = patch.startAtLogin
    app.setLoginItemSettings({ openAtLogin: preferences.startAtLogin, args: ['--hidden'] })
  }
  if (typeof patch.shortcut === 'string') {
    if (patch.shortcut.length > 80) throw new Error('快捷键格式无效')
    const previous = preferences.shortcut
    try {
      registerShortcut(patch.shortcut, previous)
    } catch (error) {
      preferences.shortcut = previous
      throw error
    }
    preferences.shortcut = patch.shortcut
  }
  if (['windows', 'extension', 'classic'].includes(patch.themeStyle)) {
    preferences.themeStyle = patch.themeStyle
    emit('theme-changed', preferences.themeStyle)
  }
  const previousTypography = normalizeTypography(preferences)
  const nextTypography = normalizeTypography({ ...previousTypography, ...patch })
  const nextPreferences = { ...preferences, ...nextTypography }
  writeJsonAtomic(dataPath(PREFS_FILE), nextPreferences)
  preferences = nextPreferences
  if (nextTypography.fontSize !== previousTypography.fontSize || nextTypography.fontFamily !== previousTypography.fontFamily) {
    emit('typography-changed', nextTypography)
  }
  return { ...preferences, secureStorage: secureAvailable() }
})

handle('desktop:show', () => {
  showWindow()
  return true
})

handle('desktop:request-quick-picker', () => {
  showQuickPicker()
  return true
})

handle('desktop:hide-quick-picker', () => {
  hideQuickPicker()
  return true
})

handle('desktop:open-external', async (_, value) => {
  let parsed
  try {
    parsed = new URL(String(value || ''))
  } catch (_) {
    throw new Error('网址格式不正确')
  }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password)
    throw new Error('只允许打开普通 HTTP 或 HTTPS 网址')
  await shell.openExternal(parsed.toString())
  return true
})

handle('desktop:window-minimize', () => {
  if (getWindow()) {
    getWindow().minimize()
    if (vault) vault.lockOnImmediate()
  }
  return true
})

handle('desktop:window-maximize', () => {
  if (!getWindow()) return false
  if (getWindow().isMaximized()) {
    getWindow().unmaximize()
    return false
  } else {
    getWindow().maximize()
    return true
  }
})

handle('desktop:window-is-maximized', () => (getWindow() ? getWindow().isMaximized() : false))

handle('desktop:window-close', () => {
  if (getWindow()) getWindow().close()
  return true
})

app.whenReady().then(() => {
  const savedPreferences = readJson(dataPath(PREFS_FILE), {})
  preferences = { ...preferences, ...savedPreferences, ...normalizeTypography(savedPreferences), autoLockAction: 'lock' }
  if (savedPreferences.autoLockAction === 'logout') {
    try { writeJsonAtomic(dataPath(PREFS_FILE), preferences) } catch (_) { /* Runtime policy still locks if the preference file is read-only. */ }
  }
  primeDesktopHardwareModel()
  vault = createStandaloneVault(storage, sessionStorage, fetch, credentials, clearAiVaultSession, undefined, { prepareRekeyHistory }, {
    platform: 'Windows',
    getDeviceName: () => getDesktopDeviceName('Windows')
  })
  applyAutoLockPolicy()
  createTray()
  try {
    registerShortcut(preferences.shortcut || DEFAULT_SHORTCUT)
  } catch (_) {
    preferences.shortcut = 'Ctrl+Alt+P'
    try {
      registerShortcut(preferences.shortcut, '')
    } catch (_) {
      preferences.shortcut = ''
    }
  }
  createWindow()
  getWindow().on('focus', () => vault?.wake?.())
  powerMonitor.on('resume', () => vault?.wake?.())
  app.on('second-instance', showWindow)
  if (process.argv.includes('--hidden')) getWindow().hide()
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

app.on('before-quit', () => {
  beginQuit()
  if (vault) vault.lock()
  globalShortcut.unregisterAll()
  cancelClipboardClear()
})
