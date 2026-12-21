import { clearStoredPairing, registerPairing } from '../bridge-client'
import { isExcludedSite, normalizePreferences } from '../preferences'
import { startupRecovery, getPreferences, standalone, getVaultMode, callBridge } from './runtime'
import { assertUiSender, activeTab, safeWindowDimension, currentContentTab } from './tabs'
import { configureContextMenus, runBrowserAction, openVault } from './actions'
import { getSnapshot } from './snapshots'
import {
  registerSurfaceHandoff,
  clearSurfaceHandoff,
  withSessionMutation,
  getSessionMaps,
  setPendingBadge,
  notifyCaptureChanged
} from './state'
import { fillAccount, loginStage, discoverPageAccounts, fillContentAccount } from './fill'
import {
  savePendingLogin,
  dismissPendingLogin,
  getCapturePrompt,
  handleCapturePrompt,
  isUnchangedSavedLogin
} from './capture'
import {
  beginPasskeyRequest,
  cancelPasskeyRequest,
  checkPasskeyCapability,
  confirmPasskeyRequest,
  unlockPasskeyRequest
} from './passkey'

export const UI_RPC_METHODS = new Set([
  'groups.list',
  'groups.create',
  'groups.update',
  'groups.delete',
  'accounts.search',
  'accounts.get',
  'accounts.totp',
  'accounts.history',
  'accounts.create',
  'accounts.update',
  'accounts.delete',
  'accounts.markUsed',
  'passkeys.delete',
  'tools.health',
  'trash.list',
  'trash.restore',
  'trash.purge',
  'imports.begin',
  'imports.commitDraft',
  'imports.previewBrowserCsv',
  'imports.commit',
  'backup.exportEncrypted',
  'backup.preview',
  'backup.importEncrypted',
  'session.clearLocal',
  'session.status',
  'sync.status',
  'sync.setMode',
  'sync.run',
  'sync.manage',
  'sync.pairing',
  'sync.configure',
  'sync.disconnect',
  'sync.conflicts',
  'sync.conflictDetails',
  'sync.resolve',
  'sync.takeoverEpoch',
  'maintenance.changePassword',
  'migration.importUtools'
])

export const handleUiMessage = async (message, sender) => {
  await startupRecovery
  assertUiSender(sender)
  switch (message.type) {
    case 'SAVE_PREFERENCES': {
      const current = await getPreferences()
      const patch = message.payload || {}
      const next = normalizePreferences({
        ...current,
        ...patch,
        generator: { ...current.generator, ...patch.generator }
      })
      await chrome.storage.local.set({ extensionPreferences: next })
      await standalone.setAutoLockPolicy(next.autoLockMode, next.autoLockMinutes, next.autoLockAction)
      // Preference persistence and the in-memory timeout policy are the save
      // boundary; tab/menu refreshes are best effort and must not hold the UI open.
      configureContextMenus().catch(() => {})
      chrome.tabs
        .query({})
        .then((tabs) =>
          Promise.allSettled(
            tabs
              .filter((tab) => /^https?:\/\//i.test(tab.url || ''))
              .map((tab) => chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' }))
          )
        )
        .catch(() => {})
      return next
    }
    case 'FILL_NEXT_ACCOUNT':
      return runBrowserAction('fill-login')
    case 'GENERATE_ON_PAGE':
      return runBrowserAction('generate-password', message.payload || {})
    case 'OPEN_SHORTCUT_SETTINGS':
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
      return { opened: true }
    case 'GET_STATE':
      return getSnapshot()
    case 'SYNC_WAKE':
      if ((await getVaultMode()) === 'standalone') return standalone.call('sync.wake')
      return { skipped: true }
    case 'EXTENSION_UI_CLOSED':
      if ((await getVaultMode()) === 'standalone') {
        const { extensionUiHandoff } = await chrome.storage.session.get('extensionUiHandoff')
        if (extensionUiHandoff && extensionUiHandoff.url === sender?.url && Date.now() < extensionUiHandoff.expiresAt) {
          await chrome.storage.session.remove('extensionUiHandoff')
          return { handedOff: true }
        }
        if (extensionUiHandoff) await chrome.storage.session.remove('extensionUiHandoff')
        return standalone.lockOnImmediate()
      }
      return { unlocked: false }
    case 'PREPARE_SURFACE_HANDOFF':
      await registerSurfaceHandoff(sender?.url)
      return { prepared: true }
    case 'CANCEL_SURFACE_HANDOFF':
      await clearSurfaceHandoff(sender?.url)
      return { cancelled: true }
    case 'CONNECT_WEBDAV':
      {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(
          preferences.autoLockMode,
          preferences.autoLockMinutes,
          preferences.autoLockAction
        )
      }
      await standalone.connect(message.payload || {})
      return getSnapshot()
    case 'CREATE_LOCAL_VAULT':
      {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(
          preferences.autoLockMode,
          preferences.autoLockMinutes,
          preferences.autoLockAction
        )
      }
      await standalone.createLocal(String(message.payload?.masterPassword || ''))
      return getSnapshot()
    case 'SCHEDULE_CLIPBOARD_CLEAR': {
      const digest = String(message.payload?.digest || '')
      const clearAt = Number(message.payload?.clearAt || 0)
      if (!digest || !Number.isFinite(clearAt) || clearAt <= Date.now()) return { scheduled: false }
      await chrome.storage.session.set({ pendingClipboardClear: { digest, clearAt } })
      await chrome.alarms.create('clear-clipboard', { when: clearAt })
      return { scheduled: true }
    }
    case 'CONSUME_CLIPBOARD_CLEAR': {
      const { pendingClipboardClear } = await chrome.storage.session.get('pendingClipboardClear')
      if (!pendingClipboardClear) return null
      if (Date.now() >= Number(pendingClipboardClear.clearAt || 0)) {
        await chrome.storage.session.remove('pendingClipboardClear')
        return pendingClipboardClear
      }
      return null
    }
    case 'USE_VAULT_MODE':
      await callBridge('session.lock').catch(() => {})
      await standalone.lock()
      await chrome.storage.local.set({ vaultMode: message.payload?.mode === 'standalone' ? 'standalone' : 'utools' })
      {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(
          preferences.autoLockMode,
          preferences.autoLockMinutes,
          preferences.autoLockAction
        )
      }
      return getSnapshot()
    case 'PAIR':
      await registerPairing(message.payload && message.payload.code)
      return getSnapshot()
    case 'UNPAIR':
      if ((await getVaultMode()) === 'standalone') {
        await standalone.lock()
        return getSnapshot()
      }
      try {
        await callBridge('pair.revoke')
      } catch (error) {}
      await clearStoredPairing()
      return getSnapshot()
    case 'UNLOCK': {
      if ((await getVaultMode()) === 'standalone') {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(
          preferences.autoLockMode,
          preferences.autoLockMinutes,
          preferences.autoLockAction
        )
      }
      await callBridge('session.unlock', { password: String((message.payload && message.payload.password) || '') })
      const snapshot = await getSnapshot()
      if (snapshot.tab && /^https?:\/\//i.test(snapshot.tab.url)) {
        try {
          await chrome.tabs.sendMessage(snapshot.tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' })
        } catch (error) {}
      }
      return snapshot
    }
    case 'LOCK':
      await runBrowserAction('lock-vault')
      return getSnapshot()
    case 'VAULT_RPC': {
      const method = String((message.payload && message.payload.method) || '')
      if (!UI_RPC_METHODS.has(method)) throw new Error('不允许调用该扩展方法')
      return callBridge(method, message.payload.params || {})
    }
    case 'FILL_ACCOUNT':
      return fillAccount(message.payload || {})
    case 'SAVE_CAPTURE':
      return withSessionMutation(() => savePendingLogin(message.payload || {}))
    case 'DISMISS_CAPTURE':
      return withSessionMutation(() => dismissPendingLogin(message.payload || {}))
    case 'OPEN_SIDEPANEL': {
      const tab = await activeTab()
      if (!tab) throw new Error('没有可用的浏览器窗口')
      await chrome.sidePanel.open({ windowId: tab.windowId })
      return { opened: true }
    }
    case 'OPEN_VAULT_WINDOW': {
      const url = chrome.runtime.getURL('sidepanel.html')
      const windows = await chrome.windows.getAll({ populate: true })
      const existing = windows.find(
        (browserWindow) =>
          browserWindow.type === 'popup' && browserWindow.tabs?.some((tab) => String(tab.url || '').startsWith(url))
      )
      const opened = existing
        ? await chrome.windows.update(existing.id, { focused: true })
        : await chrome.windows.create({
            url,
            type: 'popup',
            focused: true,
            width: safeWindowDimension(message.payload?.width, 1120, 760, 1320),
            height: safeWindowDimension(message.payload?.height, 840, 620, 1000)
          })
      if (!opened) throw new Error('独立窗口打开失败，请重试')
      await registerSurfaceHandoff(sender?.url || chrome.runtime.getURL('popup.html'))
      return { opened: true, reused: Boolean(existing), windowId: opened.id }
    }
    default:
      throw new Error('未知扩展消息')
  }
}

export const handleContentMessage = async (message, sender) => {
  await startupRecovery
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab || !Number.isInteger(sender.frameId))
    throw new Error('不允许的网页消息来源')
  if (!/^https?:\/\//i.test(String(sender.url || sender.tab.url || ''))) throw new Error('不支持的网页来源')
  if (message.type === 'PASSKEY_CAPABILITY') return checkPasskeyCapability(sender)
  if (message.type === 'PASSKEY_BEGIN') return beginPasskeyRequest(sender, message.payload || {})
  if (message.type === 'PASSKEY_UNLOCK') return unlockPasskeyRequest(sender, message.payload || {})
  if (message.type === 'PASSKEY_CONFIRM') return confirmPasskeyRequest(sender, message.payload || {})
  if (message.type === 'PASSKEY_CANCEL') return cancelPasskeyRequest(sender, message.payload || {})
  if (message.type === 'OPEN_INLINE_VAULT') {
    await currentContentTab(sender, message.payload?.pageUrl, false)
    return openVault()
  }
  if (message.type === 'LOGIN_USERNAME') {
    const preferences = await getPreferences()
    if (sender.tab.incognito || isExcludedSite(preferences, sender.url)) return { ignored: true }
    const username = String(message.payload?.username || '').slice(0, 4096)
    await withSessionMutation(async () => {
      const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
      const stage = await loginStage(sender)
      stages[`${sender.tab.id}:${sender.frameId}`] = {
        origin: new URL(sender.url).origin,
        username,
        accountId: stage?.username === username ? stage.accountId : '',
        rev: stage?.username === username ? stage.rev : '',
        createdAt: Date.now()
      }
      await chrome.storage.session.set({ loginStages: stages })
    })
    return { recorded: true }
  }
  if (message.type === 'GET_CAPTURE_PROMPT') return getCapturePrompt(sender)
  if (message.type === 'SAVE_CAPTURE_PROMPT' || message.type === 'DISMISS_CAPTURE_PROMPT')
    return handleCapturePrompt(message, sender)
  if (message.type === 'FORM_STATE') {
    const payload = message.payload || {}
    const hasFields = Boolean(payload.hasPassword || payload.hasUsername || payload.totpOnly)
    const frameKey = `${sender.tab.id}:${sender.frameId}`
    await withSessionMutation(async () => {
      const maps = await getSessionMaps()
      if (!hasFields) {
        if (maps.formFrames[frameKey]) {
          delete maps.formFrames[frameKey]
          await chrome.storage.session.set({ formFrames: maps.formFrames })
        }
        return
      }
      maps.formFrames[frameKey] = {
        tabId: sender.tab.id,
        frameId: sender.frameId,
        url: String(payload.url || '').slice(0, 4096),
        hasPassword: Boolean(payload.hasPassword),
        hasUsername: Boolean(payload.hasUsername),
        usernameOnly: Boolean(payload.usernameOnly),
        totpOnly: Boolean(payload.totpOnly),
        passwordCount: Math.max(0, Math.min(20, Number(payload.passwordCount || 0))),
        updatedAt: Date.now()
      }
      await chrome.storage.session.set({ formFrames: maps.formFrames })
    })
    const [result, preferences] = await Promise.all([discoverPageAccounts(sender, payload), getPreferences()])
    return { ...result, themeStyle: preferences.themeStyle || 'extension' }
  }
  if (message.type === 'INLINE_FILL') {
    return fillContentAccount(sender, message.payload || {})
  }
  if (message.type === 'LOGIN_CAPTURE') {
    if (sender.tab.incognito) return { ignored: true }
    const preferences = await getPreferences()
    if (!preferences.promptToSave || isExcludedSite(preferences, sender.url)) return { ignored: true }
    const stage = await loginStage(sender)
    const payload = { ...message.payload, username: message.payload?.username || stage?.username || '' }
    const password = String(payload.password || '')
    if (!password || password.length > 4096) return { ignored: true }
    return withSessionMutation(async () => {
      if (await isUnchangedSavedLogin(sender.url, String(payload.username || ''), password)) {
        return { ignored: true, unchanged: true }
      }
      const maps = await getSessionMaps()
      const key = String(sender.tab.id)
      const previous = maps.pendingLogins[key]
      if (
        previous &&
        previous.url === sender.url &&
        previous.frameId === sender.frameId &&
        previous.username === String(payload.username || '') &&
        previous.password === password &&
        Date.now() - previous.createdAt < 1000
      ) {
        return { pending: true }
      }
      if (maps.pendingLogins[key]) maps.pendingLogins[key].password = ''
      maps.pendingLogins[key] = {
        captureId: crypto.randomUUID(),
        tabId: sender.tab.id,
        frameId: sender.frameId,
        title: String(payload.title || sender.tab.title || '').slice(0, 4096),
        username: String(payload.username || '').slice(0, 4096),
        password,
        url: String(sender.url).slice(0, 4096),
        origin: new URL(sender.url).origin,
        createdAt: Date.now()
      }
      await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
      await setPendingBadge(sender.tab.id, true)
      // The source frame may already be unloading. New documents also request
      // the prompt on startup, so same-origin redirects retain confirmation.
      notifyCaptureChanged(sender.tab.id)
      return { pending: true }
    })
  }
  throw new Error('未知网页消息')
}
