const crypto = require('crypto')
const { isLoginEntry } = require('./entry-policy')

const bcrypt = require('./bcrypt/bcrypt.js')
const { createEdgeBridge } = require('./edge-bridge.js')
const { createAiVault, createFileStore } = require('./ai-vault.js')

const { createDesktopSync } = require('./mobile-sync.js')

const {
  CRYPTO_CONFIG_ID,
  MASTER_PASSWORD_MIGRATION_ID,
  MASTER_PASSWORD_BACKUP_PREFIX,
  WEBDAV_RESTORE_JOURNAL_ID
} = require('./preload/constants')
const { diagnosticEntries, pushDiagnostic, describeError, getDiagnosticText } = require('./preload/diagnostics')
const { createDocumentId } = require('./preload/document-id')
const { createCrypto } = require('./preload/crypto')
const {
  AI_IMPORT_SCHEMA,
  buildAiImportInstructions,
  extractResponseText,
  buildAiImportUserText,
  buildExternalAiImportPrompt,
  normalizeApiBaseUrl,
  extractChatCompletionText,
  normalizeAiImportResult,
  parseAiImportResultText
} = require('./preload/ai-import')
const { requestJson, requestText } = require('./preload/network')
const {
  webdavHeaders,
  normalizeWebdavFileUrl,
  parseBackupTimestampFromFileName,
  buildWebdavBackupUrls,
  getFileNameFromUrl,
  listWebdavHistoryBackups,
  cleanupWebdavHistoryBackups
} = require('./preload/webdav')
const { createBackup } = require('./preload/backup')
const { prepareBrowserPasswordImport, parseBrowserCsvHeuristically } = require('./preload/browser-import')
const {
  getNow,
  waitForAutofill,
  AUTOFILL_DELAY,
  recordAutofillTiming,
  pasteTextToActiveWindow
} = require('./preload/autofill')
const { checkLocalCli, callLocalCli } = require('./preload/local-cli')
const { diagnoseCli } = require('./preload/cli-diagnostics')
const { parseHeuristicAccounts } = require('./preload/heuristic-import')
const {
  secureSettingKeys,
  readSecureSetting,
  writeSecureSetting,
  removeSecureSetting,
  normalizeAutoLockMinutes,
  getAutoLockMinutes
} = require('./preload/settings')
const { parseTotpInput, generateTotpCode } = require('./preload/totp')
const { createMigration } = require('./preload/migration')
const { createSession } = require('./preload/session')
const { createEdgeRpc } = require('./preload/edge-rpc')

const {
  getLegacyKeyIv,
  assertDbResult,
  assertBulkDocsResult,
  getOrCreateCryptoConfig,
  getKeyIv,
  encryptValue,
  decryptValue
} = createCrypto({ getDb: () => vaultDb })

const {
  isOperationJournal,
  getVaultDocs,
  exportBackupDocs,
  stripRevision,
  removeDocsStrictly,
  insertDocsStrictly,
  createOperationBackups,
  readOperationBackups,
  cleanupOperationBackups,
  cleanupOperationBackupsSafely,
  rollbackWebdavRestore,
  importBackupDocs,
  getBackupSummary,
  validateBackupData
} = createBackup({ assertDbResult, assertBulkDocsResult, getDb: () => vaultDb, getAiVault: () => aiVault })

const {
  migrateAccountDoc,
  putOriginalDoc,
  rollbackMasterPasswordMigration,
  recoverInterruptedOperations,
  initializeVault,
  migrateLegacyEncryption
} = createMigration({
  assertDbResult,
  assertBulkDocsResult,
  getKeyIv,
  stripRevision,
  readOperationBackups,
  cleanupOperationBackupsSafely,
  rollbackWebdavRestore,
  encryptValue,
  decryptValue,
  getSync: () => mobileSync,
  getDb: () => vaultDb,
  getAiVault: () => aiVault
})

const {
  edgeVaultSession,
  lockEdgeVaultSession,
  touchEdgeVaultSession,
  getEdgeVaultSessionKeyIV,
  unlockEdgeVaultSession,
  requireEdgeVaultSession
} = createSession({ getKeyIv, migrateLegacyEncryption, getSync: () => mobileSync, getAiVault: () => aiVault })

const {
  edgeString,
  edgeAccountValue,
  getEdgeGroup,
  getEdgeAccount,
  edgeGroupPath,
  serializeEdgeAccount,
  assertExpectedRevision,
  encryptEdgeAccountFields,
  pendingEdgeImports,
  prunePendingEdgeImports,
  dispatchEdgeRpc
} = createEdgeRpc({
  assertDbResult,
  exportBackupDocs,
  encryptValue,
  decryptValue,
  edgeVaultSession,
  lockEdgeVaultSession,
  getEdgeVaultSessionKeyIV,
  unlockEdgeVaultSession,
  requireEdgeVaultSession,
  getDb: () => vaultDb
})

const getEdgeDbStorage = () => window.utools.dbStorage || window.localStorage

const edgeBridge = createEdgeBridge({
  getSecret: () => readSecureSetting(secureSettingKeys.edgePairingSecret),
  setSecret: (value) => writeSecureSetting(secureSettingKeys.edgePairingSecret, value),
  removeSecret: () => removeSecureSetting(secureSettingKeys.edgePairingSecret),
  getPairedOrigin: () => readSecureSetting(secureSettingKeys.edgePairedOrigin),
  setPairedOrigin: (value) =>
    value
      ? writeSecureSetting(secureSettingKeys.edgePairedOrigin, value)
      : removeSecureSetting(secureSettingKeys.edgePairedOrigin),
  getPreferredPort: () => getEdgeDbStorage().getItem('password-manager.edge-bridge-port') || 32117,
  setPreferredPort: (value) => getEdgeDbStorage().setItem('password-manager.edge-bridge-port', String(value)),
  dispatch: dispatchEdgeRpc,
  onLock: lockEdgeVaultSession
})

if (process.versions && process.versions.electron) {
  edgeBridge.start().catch((error) => console.warn('[密码管理][Edge 桥接启动失败]', error.message))
}

const pendingWebdavBackups = new Map()

const runWebdavBackup = async ({ url, username = '', password = '', retentionCount = 10 }) => {
  if (window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID) || window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)) {
    throw new Error('本地数据正在执行安全迁移，请稍后再备份')
  }
  const urls = buildWebdavBackupUrls(url)
  const backup = exportBackupDocs()
  const content = JSON.stringify(backup, null, 2)
  const headers = webdavHeaders(username, password, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(content)
  })
  await requestText(
    urls.fixedUrl,
    {
      method: 'PUT',
      headers
    },
    content
  )
  await requestText(
    urls.historyUrl,
    {
      method: 'PUT',
      headers
    },
    content
  )
  let cleanup = null
  try {
    cleanup = await cleanupWebdavHistoryBackups({
      directoryUrl: urls.directoryUrl,
      username,
      password,
      retentionCount
    })
  } catch (error) {
    cleanup = { error: error.message || '历史备份清理失败' }
  }
  pushDiagnostic('info', 'webdav', '云备份完成', {
    docCount: backup.docs.length,
    retentionCount,
    cleanupError: cleanup && cleanup.error ? cleanup.error : ''
  })
  return { fixedUrl: urls.fixedUrl, historyUrl: urls.historyUrl, cleanup }
}

const mobileSync = createDesktopSync({
  db: window.utools.db,
  getKey: () => getEdgeVaultSessionKeyIV(false),
  getSnapshotKey: () => {
    const key = getEdgeVaultSessionKeyIV(false)
    if (key) return key
    if (readSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled') !== '1') return null
    try {
      const saved = JSON.parse(readSecureSetting(secureSettingKeys.dangerousKeyIV, 'dangerousNoPassword.keyIV') || 'null')
      return /^[0-9a-f]{64}$/i.test(saved?.keyV2 || '') ? saved : null
    } catch (_) { return null }
  },
  getConfig: () => window.utools.db.get(CRYPTO_CONFIG_ID),
  getHash: () => window.utools.db.get('bcryptpass')?.value,
  deriveKey: (passphrase, salt) => ({
    ...getLegacyKeyIv(String(passphrase || '')),
    version: 2,
    keyV2: crypto.scryptSync(String(passphrase || ''), Buffer.from(salt, 'hex'), 32).toString('hex')
  }),
  verifyPassword: (passphrase, hash) => bcrypt.compareSync(String(passphrase || ''), hash),
  adoptCredentials: ({ salt, passwordHash, keyIV }) => {
    const existingConfig = window.utools.db.get(CRYPTO_CONFIG_ID)
    assertDbResult(
      vaultDb.put({
        ...(existingConfig || { _id: CRYPTO_CONFIG_ID, createdAt: Date.now() }),
        version: 2,
        salt
      }),
      '更新加密配置失败'
    )
    const existingPass = window.utools.db.get('bcryptpass')
    assertDbResult(
      vaultDb.put({
        ...(existingPass || { _id: 'bcryptpass' }),
        value: passwordHash
      }),
      '更新开门密码配置失败'
    )
    if (readSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled') === '1') {
      writeSecureSetting(secureSettingKeys.dangerousKeyIV, JSON.stringify(keyIV))
    }
    lockEdgeVaultSession()
  },
  storageDirectory: window.utools.getPath
    ? require('path').join(
        window.utools.getPath('userData'),
        typeof window.utools.isDev === 'function' && window.utools.isDev()
          ? 'utools-password-manager-dev'
          : 'utools-password-manager'
      )
    : null,
  settings: {
    getItem: (key) => readSecureSetting('password-manager.' + key),
    setItem: (key, value) => writeSecureSetting('password-manager.' + key, value)
  },
  beforeSync: () => {
    if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('mobile-sync-before'))
  },
  onChanged: () => {
    if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event('mobile-sync-changed'))
  }
})

const vaultDb = mobileSync.db

const aiVault = createAiVault({
  db: vaultDb,
  getKey: () => {
    const key = getEdgeVaultSessionKeyIV(false)
    if (key) return key
    if (readSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled') === '1') {
      const saved = JSON.parse(
        readSecureSetting(secureSettingKeys.dangerousKeyIV, 'dangerousNoPassword.keyIV') || 'null'
      )
      if (saved && saved.keyV2) return saved
    }
    throw new Error('密码库已锁定，请重新解锁')
  },
  encrypt: encryptValue,
  decrypt: decryptValue,
  createId: createDocumentId,
  store: createFileStore(window.utools.getPath ? (name) => window.utools.getPath(name) : null),
  request: async ({ apiKey, baseUrl, apiMode, model, instructions, schema, messages }) => {
    if (apiMode === 'cli_agy' || apiMode === 'cli_codex') {
      const cliType = apiMode === 'cli_agy' ? 'agy' : 'codex'
      return callLocalCli({ cliType, model, instructions, schema, messages })
    }
    if (!apiKey || !model) throw new Error('请填写 API Key 并选择模型')
    const base = normalizeApiBaseUrl(baseUrl || 'https://api.openai.com/v1')
    const chat = apiMode === 'chat_completions'
    const format = { name: 'vault_adjustments', schema, strict: true }
    const body = chat
      ? {
          model,
          messages: [{ role: 'system', content: instructions }, ...messages],
          response_format: { type: 'json_schema', json_schema: format }
        }
      : {
          model,
          store: false,
          instructions,
          input: messages.map((m) => ({ role: m.role, content: m.content })),
          text: { format: { type: 'json_schema', ...format } }
        }
    const response = await requestJson(
      base + (chat ? '/chat/completions' : '/responses'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey }
      },
      JSON.stringify(body)
    )
    return chat ? extractChatCompletionText(response) : extractResponseText(response)
  }
})

window.services = {
  vaultDb,
  checkLocalCli,
  callLocalCli,
  mobileSync: {
    manage: params => mobileSync.manage(params),
    getStatus: mobileSync.getStatus,
    enable: mobileSync.enable,
    connectExisting: mobileSync.connectExisting,
    changeServer: mobileSync.changeServer,
    disable: mobileSync.disable,
    sync: options => mobileSync.coordinator.syncNow(options),
    wake: () => mobileSync.coordinator.wake(),
    pause: () => mobileSync.setSyncMode('paused'),
    resume: () => mobileSync.setSyncMode('bidirectional'),
    setMode: mode => mobileSync.setSyncMode(mode),
    schedule: () => mobileSync.coordinator.schedule(),
    getConflicts: () => mobileSync.coordinator.getConflicts(),
    listConflicts: mobileSync.listConflicts,
    resolveConflict: mobileSync.resolveConflict,
    pairing: mobileSync.pairing
  },
  aiVault: {
    context: aiVault.context,
    analyze: aiVault.analyze,
    validate: aiVault.validate,
    apply: aiVault.apply,
    undoLast: aiVault.undoLast,
    close: aiVault.close,
    canUndo: aiVault.canUndo,
    hasContext: aiVault.hasContext,
    cancelRequest: aiVault.cancelRequest,
    recover: () => aiVault.recover(),
    randomPassword: aiVault.randomPassword,
    listConversations: aiVault.listConversations,
    saveConversation: aiVault.saveConversation,
    deleteConversation: aiVault.deleteConversation,
    clearConversations: aiVault.clearConversations
  },
  initializeVault,
  createDocumentId,
  getEdgeBridgeStatus: () => edgeBridge.getStatus(),
  generateEdgePairingInfo: () => edgeBridge.generatePairing(),
  revokeEdgePairing: () => edgeBridge.revokePairing(),
  unlockVaultSession: unlockEdgeVaultSession,
  getVaultSessionKeyIV: () => getEdgeVaultSessionKeyIV(false),
  getVaultSessionStatus: () => ({
    unlocked: Boolean(getEdgeVaultSessionKeyIV(false)),
    expiresAt: edgeVaultSession.expiresAt
  }),
  lockVaultSession: lockEdgeVaultSession,
  changeMasterPassword: ({ oldPassword, newPassword, syncBackup }) => {
    if (mobileSync.getStatus().enabled) throw new Error('双向同步启用期间不能修改主密码，请先停用同步')
    if (!oldPassword || !newPassword) throw new Error('请输入当前密码和新密码')
    recoverInterruptedOperations()
    const passDoc = window.utools.db.get('bcryptpass')
    if (!passDoc || !bcrypt.compareSync(oldPassword, passDoc.value)) throw new Error('当前开门密码错误')
    const oldKeyIV = getKeyIv(oldPassword)
    aiVault.recover(oldKeyIV)
    const newKeyIV = getKeyIv(newPassword)
    const newHash = bcrypt.hashSync(newPassword, 10)
    const originalSyncState = mobileSync.readRaw()
    const migratedSyncState = mobileSync.prepareMasterPasswordChange({ oldKey: oldKeyIV, newKey: newKeyIV, newHash, migrateDoc: migrateAccountDoc, backup: syncBackup })
    const originalAccounts = window.utools.db.allDocs('account/')
    let migratedAccounts = null
    try {
      migratedAccounts = originalAccounts.map((doc) => migrateAccountDoc(doc, oldKeyIV, newKeyIV))
    } catch (error) {
      throw new Error('存在无法解密的数据，已停止修改密码：' + error.message)
    }
    assertDbResult(
      vaultDb.put({
        _id: MASTER_PASSWORD_MIGRATION_ID,
        createdAt: Date.now(),
        originalPassDoc: passDoc,
        originalAiHistory: aiVault.readRaw(),
        originalSyncState
      }),
      '创建主密码修改安全快照失败'
    )
    try {
      createOperationBackups(MASTER_PASSWORD_BACKUP_PREFIX, originalAccounts, '创建主密码修改安全快照失败')
    } catch (error) {
      const journal = window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)
      if (journal) vaultDb.remove(journal)
      cleanupOperationBackupsSafely(MASTER_PASSWORD_BACKUP_PREFIX)
      throw error
    }
    try {
      const result = migratedAccounts.length > 0 ? vaultDb.bulkDocs(migratedAccounts) : []
      assertBulkDocsResult(result, migratedAccounts.length, '账号数据重新加密失败')
      aiVault.migrate(oldKeyIV, newKeyIV)
      const latestPassDoc = window.utools.db.get('bcryptpass')
      latestPassDoc.value = newHash
      assertDbResult(vaultDb.put(latestPassDoc), '更新开门密码失败')
      if (migratedSyncState) mobileSync.restoreRaw(migratedSyncState)
      try {
        if (readSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled') === '1') {
          writeSecureSetting(secureSettingKeys.dangerousKeyIV, JSON.stringify(newKeyIV))
        }
      } catch (secureStorageError) {
        console.warn('[密码管理][更新免密密钥失败]', secureStorageError)
      }
      const journal = window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)
      if (journal) assertDbResult(vaultDb.remove(journal), '清理主密码迁移日志失败')
      cleanupOperationBackups(MASTER_PASSWORD_BACKUP_PREFIX)
      lockEdgeVaultSession()
      return newKeyIV
    } catch (error) {
      try {
        rollbackMasterPasswordMigration()
      } catch (rollbackError) {
        throw new Error(error.message + '；自动回滚失败：' + rollbackError.message)
      }
      throw new Error(error.message + '；已自动恢复原开门密码和账号数据')
    }
  },
  clearAllPasswordData: () => {
    if (mobileSync.getStatus().enabled) throw new Error('请先停用双向同步再清空数据')
    lockEdgeVaultSession()
    const originalAiHistory = aiVault.readRaw()
    const docs = window.utools.db.allDocs()
    const removedDocs = []
    try {
      docs.forEach((doc) => {
        assertDbResult(vaultDb.remove(doc), '清空数据失败')
        removedDocs.push(doc)
      })
      aiVault.clear()
    } catch (error) {
      try {
        insertDocsStrictly(removedDocs, '清空数据回滚失败')
        aiVault.restoreRaw(originalAiHistory)
      } catch (rollbackError) {
        throw new Error(error.message + '；自动恢复失败：' + rollbackError.message)
      }
      throw new Error(error.message + '；已自动恢复删除前的数据')
    }
    removeSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled')
    removeSecureSetting(secureSettingKeys.dangerousKeyIV, 'dangerousNoPassword.keyIV')
    removeSecureSetting(secureSettingKeys.webdavUsername, 'webdavBackup.username')
    removeSecureSetting(secureSettingKeys.webdavPassword, 'webdavBackup.password')
    removeSecureSetting(secureSettingKeys.edgePairingSecret)
    removeSecureSetting(secureSettingKeys.edgePairedOrigin)
    return true
  },
  recoverInterruptedOperations,
  retirePasswordFree: (password) => {
    unlockEdgeVaultSession(String(password || ''))
    const enabled = readSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled')
    const saved = readSecureSetting(secureSettingKeys.dangerousKeyIV, 'dangerousNoPassword.keyIV')
    try {
      removeSecureSetting(secureSettingKeys.dangerousEnabled, 'dangerousNoPassword.enabled')
      removeSecureSetting(secureSettingKeys.dangerousKeyIV, 'dangerousNoPassword.keyIV')
    } catch (error) {
      writeSecureSetting(secureSettingKeys.dangerousEnabled, enabled)
      writeSecureSetting(secureSettingKeys.dangerousKeyIV, saved)
      throw new Error('免密模式迁移失败，已保留原解锁方式')
    }
    return true
  },
  getSecureSetting: (key) => {
    if (!(key in secureSettingKeys)) throw new Error('不允许读取未知安全配置')
    const legacyKeys = {
      aiApiKey: 'aiImport.apiKey',
      dangerousEnabled: 'dangerousNoPassword.enabled',
      dangerousKeyIV: 'dangerousNoPassword.keyIV',
      webdavUsername: 'webdavBackup.username',
      webdavPassword: 'webdavBackup.password'
    }
    return readSecureSetting(secureSettingKeys[key], legacyKeys[key])
  },
  getLocalCliDiagnostics: diagnoseCli,
  setSecureSetting: (key, value) => {
    if (!(key in secureSettingKeys)) throw new Error('不允许写入未知安全配置')
    const result = writeSecureSetting(secureSettingKeys[key], value)
    if (key === 'aiApiKey') window.localStorage.removeItem('aiImport.apiKey')
    return result
  },
  removeSecureSetting: (key) => {
    if (!(key in secureSettingKeys)) throw new Error('不允许删除未知安全配置')
    const legacyKeys = {
      aiApiKey: 'aiImport.apiKey',
      dangerousEnabled: 'dangerousNoPassword.enabled',
      dangerousKeyIV: 'dangerousNoPassword.keyIV',
      webdavUsername: 'webdavBackup.username',
      webdavPassword: 'webdavBackup.password'
    }
    return removeSecureSetting(secureSettingKeys[key], legacyKeys[key])
  },
  backupToWebdav: async ({ url, username = '', password = '', retentionCount = 10 }) => {
    try {
      return await runWebdavBackup({ url, username, password, retentionCount })
    } catch (error) {
      pushDiagnostic('error', 'webdav', '云备份失败：' + describeError(error), { stage: 'backup' })
      throw error
    }
  },
  listWebdavBackups: async ({ url, username = '', password = '' }) => {
    const urls = buildWebdavBackupUrls(url)
    const historyUrls = await listWebdavHistoryBackups(urls.directoryUrl, username, password)
    pushDiagnostic('info', 'webdav', '已列出云端历史备份', { count: historyUrls.length })
    return {
      directoryUrl: urls.directoryUrl,
      fixedFileUrl: urls.fixedUrl,
      history: historyUrls.map((fileUrl) => ({
        fileUrl,
        fileName: getFileNameFromUrl(fileUrl),
        backupAt: parseBackupTimestampFromFileName(getFileNameFromUrl(fileUrl))
      }))
    }
  },
  previewWebdavBackup: async ({ url = '', username = '', password = '', fileUrl = '' }) => {
    const targetUrl = fileUrl ? normalizeWebdavFileUrl(fileUrl) : normalizeWebdavFileUrl(url)
    const text = await requestText(targetUrl, {
      method: 'GET',
      headers: webdavHeaders(username, password)
    })
    let backup = null
    try {
      backup = JSON.parse(text)
    } catch (error) {
      pushDiagnostic('error', 'webdav', '云备份文件不是合法 JSON', { file: getFileNameFromUrl(targetUrl) })
      throw new Error('WebDAV 备份文件不是合法 JSON')
    }
    const previewToken = crypto.createHash('sha256').update(text).digest('hex')
    pendingWebdavBackups.clear()
    pendingWebdavBackups.set(previewToken, { backup, fileUrl: targetUrl })
    return { ...getBackupSummary(backup), previewToken, fileName: getFileNameFromUrl(targetUrl), fileUrl: targetUrl }
  },
  restoreFromWebdav: async ({ url = '', fileUrl = '', previewToken = '' }) => {
    if (mobileSync.getStatus().enabled) throw new Error('请先停用双向同步，恢复后重新建立同步代次')
    if (!previewToken) throw new Error('请先预览云端备份再确认恢复')
    const pending = pendingWebdavBackups.get(previewToken)
    if (!pending) throw new Error('恢复预览已失效，请重新预览云端备份')
    const expectedUrl = fileUrl ? normalizeWebdavFileUrl(fileUrl) : normalizeWebdavFileUrl(url)
    if (pending.fileUrl !== expectedUrl) throw new Error('恢复地址已变化，请重新预览云端备份')
    const restoredCount = importBackupDocs(pending.backup)
    pendingWebdavBackups.clear()
    pushDiagnostic('info', 'webdav', '已从云端备份恢复', {
      docCount: restoredCount,
      file: getFileNameFromUrl(expectedUrl)
    })
    return restoredCount
  },
  logDiagnostic: (level, scope, message, detail) => {
    const entry = pushDiagnostic(level, scope, message, detail)
    const detailText = entry.detail === undefined ? '' : ' ' + JSON.stringify(entry.detail)
    console.info('[密码管理][诊断][' + entry.scope + '] ' + entry.message + detailText)
    return true
  },
  getDiagnostics: () => diagnosticEntries.map((entry) => ({ ...entry })),
  getDiagnosticText,
  clearDiagnostics: () => {
    diagnosticEntries.length = 0
    return true
  },
  getAutoLockMinutes,
  setAutoLockMinutes: (value) => {
    const minutes = normalizeAutoLockMinutes(value)
    writeSecureSetting(secureSettingKeys.autoLockMinutes, String(minutes))
    // 立即按新设置刷新当前会话的有效期
    if (edgeVaultSession.keyIV) touchEdgeVaultSession()
    pushDiagnostic('info', 'settings', '更新自动锁定时间', { minutes })
    return minutes
  },
  parseTotpInput: (input) => parseTotpInput(input),
  generateTotpCode: (options) => generateTotpCode(options),
  verifyPassword: (password) => {
    const passDoc = window.utools.db.get('bcryptpass')
    if (!passDoc) return false
    if (bcrypt.compareSync(password, passDoc.value)) {
      return getKeyIv(password)
    }
    return false
  },
  encryptValue,
  decryptValue,
  migrateLegacyEncryption,
  autofillCredential: async ({ accountId, username = '', password = '', submit = false, copyPasswordAfter = true }) => {
    const entry = accountId && vaultDb.get(accountId)
    if (!entry || !entry._id.startsWith('account/') || !isLoginEntry(entry)) throw new Error('仅登录账号可用于登录填充')
    if (!window.utools.simulateKeyboardTap) throw new Error('当前 uTools 版本不支持模拟键盘')
    const startedAt = getNow()
    const timings = []
    const isMacOs = window.utools.isMacOs()
    const mode = window.utools.paste ? 'utools.paste' : 'copy+hotkey'
    if (!window.utools.paste) {
      const hideStartedAt = getNow()
      window.utools.hideMainWindow(true)
      recordAutofillTiming(timings, 'hideMainWindow:call', hideStartedAt)
      const hideSleepStartedAt = getNow()
      waitForAutofill(AUTOFILL_DELAY.restoreWindow)
      recordAutofillTiming(timings, 'hideMainWindow:sleep', hideSleepStartedAt)
    }
    await pasteTextToActiveWindow(username, isMacOs, timings, 'username')
    const tabStartedAt = getNow()
    window.utools.simulateKeyboardTap('tab')
    recordAutofillTiming(timings, 'simulateKeyboardTap:tab', tabStartedAt)
    const tabSleepStartedAt = getNow()
    waitForAutofill(AUTOFILL_DELAY.afterTab)
    recordAutofillTiming(timings, 'tabSleep', tabSleepStartedAt)
    await pasteTextToActiveWindow(password, isMacOs, timings, 'password')
    if (!copyPasswordAfter) {
      const clearClipboardStartedAt = getNow()
      window.utools.copyText('')
      recordAutofillTiming(timings, 'clearClipboard', clearClipboardStartedAt)
    }
    if (submit) {
      const submitStartedAt = getNow()
      window.utools.simulateKeyboardTap('enter')
      recordAutofillTiming(timings, 'simulateKeyboardTap:enter', submitStartedAt)
      const submitSleepStartedAt = getNow()
      waitForAutofill(AUTOFILL_DELAY.afterSubmit)
      recordAutofillTiming(timings, 'submitSleep', submitSleepStartedAt)
    }
    const result = {
      mode,
      totalMs: Math.round(getNow() - startedAt),
      timings
    }
    console.info('[密码管理][自动填充耗时]', result)
    console.table(timings)
    return result
  },
  analyzeImportWithAI: async ({
    apiKey,
    baseUrl = 'https://api.openai.com/v1',
    apiMode = 'responses',
    model = 'gpt-5',
    sourceType = 'text',
    fileName = '',
    content = ''
  }) => {
    const isCli = apiMode === 'cli_agy' || apiMode === 'cli_codex'
    if (!apiKey && !isCli) throw new Error('请先输入 OpenAI API Key')
    const { clipped, userText } = buildAiImportUserText({ sourceType, fileName, content })
    if (!clipped.text) throw new Error(sourceType === 'file' ? '请选择要分析的文件' : '请输入要分析的文字')
    const apiBaseUrl = normalizeApiBaseUrl(baseUrl)
    const requestAnalysis = async (requestText) => {
      let response = null
      let text = ''
      if (isCli) {
        const cliType = apiMode === 'cli_agy' ? 'agy' : 'codex'
        text = await callLocalCli({
          cliType,
          model,
          instructions: buildAiImportInstructions(sourceType),
          schema: AI_IMPORT_SCHEMA,
          messages: [{ role: 'user', content: requestText }]
        })
      } else if (apiMode === 'chat_completions') {
        response = await requestJson(
          apiBaseUrl + '/chat/completions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + apiKey
            }
          },
          JSON.stringify({
            model,
            messages: [
              { role: 'system', content: buildAiImportInstructions(sourceType) },
              { role: 'user', content: requestText }
            ],
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'password_import_result',
                schema: AI_IMPORT_SCHEMA,
                strict: true
              }
            }
          })
        )
        text = extractChatCompletionText(response)
      } else {
        response = await requestJson(
          apiBaseUrl + '/responses',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + apiKey
            }
          },
          JSON.stringify({
            model,
            store: false,
            instructions: buildAiImportInstructions(sourceType),
            input: [{ role: 'user', content: [{ type: 'input_text', text: requestText }] }],
            text: {
              format: {
                type: 'json_schema',
                name: 'password_import_result',
                schema: AI_IMPORT_SCHEMA,
                strict: true
              }
            }
          })
        )
        text = extractResponseText(response)
      }
      return text
    }

    const analyzeBrowserBatches = async () => {
      if (sourceType !== 'browser_password') return null
      // The renderer may pass the already-normalized, password-free text. Only
      // parse raw CSV here; normalized input must keep the existing single-call path.
      if (/^记录ID:\s*/m.test(content)) return null
      const prepared = prepareBrowserPasswordImport({ fileName, content })
      const batchSize = 60
      if (prepared.accounts.length <= batchSize) return null
      const batches = []
      for (let start = 0; start < prepared.accounts.length; start += batchSize) {
        const accounts = prepared.accounts.slice(start, start + batchSize)
        const batchContent = [
          '以下是 Edge/Chrome 浏览器导出的密码记录，请根据网址域名、系统名称和用途智能分组。',
          '这一批数据必须完整返回，不得遗漏、复制、合并或改写记录ID。',
          '',
          ...accounts.map((account, index) => [
            '记录 ' + (start + index + 1),
            '记录ID: ' + account.source_id,
            '标题: ' + (account.title || ''),
            '网址: ' + (account.link || ''),
            '用户名: ' + (account.username || ''),
            account.note ? '备注: ' + account.note : ''
          ].filter(Boolean).join('\n'))
        ].join('\n\n')
        const batchUserText = buildAiImportUserText({ sourceType, fileName, content: batchContent }).userText
        const batchText = await requestAnalysis(batchUserText)
        let batchResult
        try { batchResult = JSON.parse(batchText) } catch (_) { throw new Error(`AI 第 ${batches.length + 1} 批返回结果不是合法 JSON`) }
        const normalized = normalizeAiImportResult(batchResult, { sourceType, fileName, truncated: false, apiMode })
        const expectedIds = new Set(accounts.map(account => account.source_id))
        const returnedIds = normalized.accounts.map(account => account.source_id)
        if (normalized.accounts.length !== accounts.length || returnedIds.some(id => !expectedIds.has(id)) || new Set(returnedIds).size !== returnedIds.length) {
          throw new Error(`AI 第 ${batches.length + 1} 批未完整返回 ${accounts.length} 条记录，请重试`)
        }
        batches.push(normalized)
      }
      const groups = new Map()
      batches.flatMap(batch => batch.groups).forEach(group => {
        const path = Array.isArray(group.path) ? group.path : []
        const key = path.join('\u0000')
        if (!groups.has(key)) groups.set(key, group)
      })
      const confidence = batches.some(batch => batch.confidence === 'low') ? 'low' : batches.some(batch => batch.confidence === 'medium') ? 'medium' : 'high'
      return {
        summary: `AI 已完成 ${prepared.accounts.length} 条账号的分批分析，共 ${batches.length} 批`,
        confidence,
        groups: [...groups.values()],
        accounts: batches.flatMap(batch => batch.accounts),
        warnings: batches.flatMap(batch => batch.warnings || []),
        meta: { sourceType, fileName, truncated: false, apiMode, batchCount: batches.length }
      }
    }

    try {
      const batchedResult = await analyzeBrowserBatches()
      if (batchedResult) return batchedResult
      const text = await requestAnalysis(userText)
      if (!text) throw new Error('AI 未返回可解析内容')
      let result = null
      try {
        result = JSON.parse(text)
      } catch (error) {
        throw new Error('AI 返回结果解析失败')
      }
      const normalizedResult = normalizeAiImportResult(result, {
        sourceType,
        fileName,
        truncated: clipped.truncated,
        apiMode
      })
      if (normalizedResult.accounts.length === 0 && normalizedResult.groups.length === 0) {
        const heuristicResult = parseHeuristicAccounts(clipped.text, normalizedResult.meta)
        if (heuristicResult) return heuristicResult
        if (!normalizedResult.summary) {
          normalizedResult.summary = 'AI 未识别到可导入的账号信息'
        }
        if (normalizedResult.warnings.length === 0) {
          normalizedResult.warnings = ['未从输入内容中识别到明确的账号、密码或链接字段']
        }
      }
      return normalizedResult
    } catch (error) {
      if (sourceType === 'browser_password') {
        try {
          const fallback = parseBrowserCsvHeuristically({ fileName, content })
          if (fallback && fallback.accounts && fallback.accounts.length > 0) {
            fallback.warnings = [
              `AI 分析未完成（${error.message || '执行超时'}），已自动启用本地智能规则解析全部 ${fallback.accounts.length} 条账号`
            ]
            fallback.summary = `已使用本地智能规则成功解析 ${fallback.accounts.length} 条账号（AI 异常或超时已自动降级）`
            return fallback
          }
        } catch (_) {}
      } else {
        try {
          const heuristicResult = parseHeuristicAccounts(clipped.text, {
            sourceType,
            fileName,
            truncated: clipped.truncated,
            apiMode,
            fallback: 'heuristic'
          })
          if (heuristicResult && heuristicResult.accounts && heuristicResult.accounts.length > 0) {
            heuristicResult.warnings = [
              `AI 分析未完成（${error.message || '执行异常'}），已使用本地规则识别出 ${heuristicResult.accounts.length} 条记录`
            ]
            return heuristicResult
          }
        } catch (_) {}
      }
      throw error
    }
  },
  buildAiImportPrompt: ({ sourceType = 'text', fileName = '', content = '' }) => {
    return buildExternalAiImportPrompt({ sourceType, fileName, content })
  },
  prepareBrowserPasswordImport,
  parseBrowserCsvHeuristically,
  parseExternalAiImportResult: ({ text = '', sourceType = 'text', fileName = '' }) => {
    const result = parseAiImportResultText(text, {
      sourceType,
      fileName,
      external: true
    })
    if (result.accounts.length === 0 && result.groups.length === 0) {
      if (!result.summary) result.summary = '外部 AI 未识别到可导入的账号信息'
      if (result.warnings.length === 0) result.warnings = ['外部 AI 结果中没有账号或分组数据']
    }
    return result
  },
  listOpenAIModels: async ({ apiKey, baseUrl = 'https://api.openai.com/v1' }) => {
    if (!apiKey) throw new Error('请先输入 OpenAI API Key')
    const apiBaseUrl = normalizeApiBaseUrl(baseUrl)
    const response = await requestJson(apiBaseUrl + '/models', {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + apiKey
      }
    })
    if (!response || !Array.isArray(response.data)) {
      throw new Error('模型列表返回格式异常')
    }
    return response.data
      .map((item) => item && item.id)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
  },
  exportFile: (content, ext = '.txt') => {
    const fs = require('fs')
    const path = require('path')
    const saveFile = path.join(window.utools.getPath('downloads'), 'uTools-密码管理器-' + Date.now() + ext)
    fs.writeFileSync(saveFile, content, 'utf-8')
    window.utools.shellShowItemInFolder(saveFile)
  }
}
