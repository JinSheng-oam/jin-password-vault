import { callBridge as callLocalBridge, clearStoredPairing, hasStoredPairing as hasLocalPairing, registerPairing } from './bridge-client'
import { createStandaloneVault } from './standalone-vault'
import { isInsecurePage, rankAccountForUrl, sortAccountsForUrl } from './matching'
import { isExcludedSite, normalizePreferences } from './preferences'
import { generatePassword } from './ui-api'

const UI_RPC_METHODS = new Set([
  'groups.create',
  'groups.update',
  'groups.delete',
  'accounts.get',
  'accounts.create',
  'accounts.update',
  'accounts.delete',
  'accounts.markUsed',
  'imports.previewBrowserCsv',
  'imports.commit',
  'backup.exportEncrypted',
  'sync.status', 'sync.run', 'sync.configure', 'sync.disconnect', 'sync.conflicts', 'sync.resolve'
])

const standalone = createStandaloneVault(chrome.storage.local, chrome.storage.session)
const getVaultMode = async () => (await chrome.storage.local.get('vaultMode')).vaultMode === 'standalone' ? 'standalone' : 'utools'
const callBridge = async (method, params = {}) => (await getVaultMode()) === 'standalone' ? standalone.call(method, params) : callLocalBridge(method, params)
const hasStoredPairing = async () => (await getVaultMode()) === 'standalone' ? Boolean((await chrome.storage.local.get('standaloneVault')).standaloneVault) : hasLocalPairing()
const getPreferences = async () => normalizePreferences((await chrome.storage.local.get('extensionPreferences')).extensionPreferences)
const startupRecovery = (async () => {
  const preferences = await getPreferences()
  await standalone.setAutoLockPolicy(preferences.autoLockMode, preferences.autoLockMinutes, preferences.autoLockAction)
  const mode = await getVaultMode()
  const resumed = mode === 'standalone' ? await standalone.restoreSession() : { unlocked: false }
  if (resumed.unlocked) return
  const { standaloneSessionActive } = await chrome.storage.local.get('standaloneSessionActive')
  if (!standaloneSessionActive) return
  if (preferences.autoLockAction === 'logout' && mode === 'standalone') await chrome.storage.local.remove('standaloneVault')
  await chrome.storage.local.remove('standaloneSessionActive')
})()

const setTrustedStorage = async () => {
  try {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  } catch (error) {}
}

setTrustedStorage()
chrome.runtime.onInstalled.addListener(setTrustedStorage)
chrome.alarms.create('standalone-webdav-sync', { periodInMinutes: 1 })
chrome.idle.setDetectionInterval(15)
chrome.idle.onStateChanged.addListener(async state => {
  await startupRecovery
  if (state === 'locked' && await getVaultMode() === 'standalone') await standalone.lockOnSystemLock()
})
chrome.runtime.onStartup.addListener(async () => { await startupRecovery })
chrome.alarms.onAlarm.addListener(async alarm => {
  await startupRecovery
  if (alarm.name !== 'standalone-webdav-sync') return
  await expirePendingLogins()
  if (await getVaultMode() !== 'standalone') return
  if ((await standalone.call('session.status')).unlocked) {
    try { await standalone.call('sync.run', { automatic: true }) } catch (_) {}
  }
})

const activeTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  return tabs[0] || null
}

const safeWindowDimension = (value, fallback, minimum, maximum) => {
  const dimension = Number(value)
  return Math.max(minimum, Math.min(maximum, Number.isFinite(dimension) ? Math.round(dimension) : fallback))
}

const registerSurfaceHandoff = async url => chrome.storage.session.set({
  extensionUiHandoff: { url: String(url || ''), expiresAt: Date.now() + 10000 }
})

const clearSurfaceHandoff = async url => {
  const { extensionUiHandoff } = await chrome.storage.session.get('extensionUiHandoff')
  if (extensionUiHandoff && extensionUiHandoff.url === String(url || '')) await chrome.storage.session.remove('extensionUiHandoff')
}

const getSessionMaps = async () => {
  const data = await chrome.storage.session.get(['formFrames', 'pendingLogins'])
  return {
    formFrames: data.formFrames || {},
    pendingLogins: data.pendingLogins || {}
  }
}

let sessionMutationTail = Promise.resolve()
const withSessionMutation = operation => {
  const task = sessionMutationTail.then(operation)
  sessionMutationTail = task.catch(() => {})
  return task
}

const CAPTURE_LIFETIME = 10 * 60 * 1000
const captureIsFresh = pending => pending && Date.now() - pending.createdAt < CAPTURE_LIFETIME
const notifyCaptureChanged = tabId => chrome.tabs.sendMessage(tabId, { source: 'utpm-service', type: 'CAPTURE_CHANGED' }).catch(() => {})

const expirePendingLogins = () => withSessionMutation(async () => {
  const maps = await getSessionMaps()
  const expired = Object.keys(maps.pendingLogins).filter(key => !captureIsFresh(maps.pendingLogins[key]))
  if (!expired.length) return
  for (const key of expired) {
    maps.pendingLogins[key].password = ''
    delete maps.pendingLogins[key]
  }
  await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
  await Promise.all(expired.map(async key => {
    await setPendingBadge(Number(key), false).catch(() => {})
    await notifyCaptureChanged(Number(key))
  }))
})

const setPendingBadge = async (tabId, hasPending) => {
  await chrome.action.setBadgeBackgroundColor({ color: '#047857', tabId })
  await chrome.action.setBadgeText({ text: hasPending ? '!' : '', tabId })
}

const sanitizeTab = (tab) => tab
  ? { id: tab.id, windowId: tab.windowId, url: tab.url || '', title: tab.title || '' }
  : null

const getSnapshotCurrent = async () => {
  const paired = await hasStoredPairing()
  const tab = await activeTab()
  if (!paired) return { connection: 'unpaired', tab: sanitizeTab(tab), groups: [], accounts: [], matchedAccounts: [], pending: null }
  let session = null
  try {
    session = await callBridge('session.status')
  } catch (error) {
    return { connection: 'offline', error: error.message, tab: sanitizeTab(tab), groups: [], accounts: [], matchedAccounts: [], pending: null }
  }
  if (!session.unlocked) {
    return { connection: 'locked', session, tab: sanitizeTab(tab), groups: [], accounts: [], matchedAccounts: [], pending: null }
  }
  const [groups, accounts, maps, preferences] = await Promise.all([
    callBridge('groups.list'),
    callBridge('accounts.search', { query: '' }),
    getSessionMaps(),
    getPreferences()
  ])
  const rawPending = tab && maps.pendingLogins[String(tab.id)]
  let pending = null
  if (captureIsFresh(rawPending)) {
    const existing = accounts.find(account => account.username === rawPending.username && rankAccountForUrl(account, rawPending.url) > 0)
    pending = {
      captureId: rawPending.captureId,
      title: rawPending.title,
      username: rawPending.username,
      url: rawPending.url,
      createdAt: rawPending.createdAt,
      mode: existing ? 'update' : 'create',
      existingAccountId: existing ? existing.id : ''
    }
  }
  return {
    connection: 'unlocked',
    session,
    tab: sanitizeTab(tab),
    groups,
    accounts,
    matchedAccounts: tab ? sortAccountsForUrl(accounts, tab.url, preferences.matchDetection) : [],
    insecurePage: Boolean(tab && isInsecurePage(tab.url)),
    pending
  }
}

const getSnapshot = async () => ({ ...await getSnapshotCurrent(), preferences: await getPreferences(), shortcuts: await chrome.commands.getAll(), vaultMode: await getVaultMode(), standaloneExists: Boolean((await chrome.storage.local.get('standaloneVault')).standaloneVault) })

const assertUiSender = (sender) => {
  const expectedPrefix = 'chrome-extension://' + chrome.runtime.id + '/'
  if (!sender || sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(expectedPrefix)) {
    throw new Error('不允许的扩展消息来源')
  }
}

const findTargetFrame = async (tab) => {
  const { formFrames } = await getSessionMaps()
  const frames = Object.values(formFrames)
    .filter(item => item.tabId === tab.id && (item.hasPassword || item.hasUsername) &&
      (item.frameId !== 0 || item.url === tab.url) && Date.now() - item.updatedAt < 10 * 60 * 1000)
    .sort((a, b) => Number(a.frameId !== 0) - Number(b.frameId !== 0) || Number(b.hasPassword) - Number(a.hasPassword) || b.updatedAt - a.updatedAt)
  return frames[0] || { frameId: 0, url: tab.url }
}

const assertCurrentFillTab = async (payload) => {
  const active = await activeTab()
  if (!active || active.id !== payload.tabId || !/^https?:\/\//i.test(active.url || '')) {
    throw new Error('当前标签页已变化，请在目标网页重试')
  }
  if (!payload.pageUrl || active.url !== payload.pageUrl) {
    throw new Error('页面地址已变化，请核对后重试')
  }
  return active
}

const fillAccount = async (payload, forcedTarget = null) => {
  const tab = await assertCurrentFillTab(payload)
  const account = await callBridge('accounts.get', { id: payload.accountId, includePassword: false })
  await assertCurrentFillTab(payload)
  const matchRank = rankAccountForUrl(account, tab.url)
  const target = forcedTarget || await findTargetFrame(tab)
  const needsConfirmation = matchRank !== 3 || rankAccountForUrl(account, target.url) !== 3
  if (needsConfirmation && !payload.allowMismatch) {
    return { requiresConfirmation: true, account: { id: account.id, title: account.title, link: account.link }, pageUrl: tab.url, frameUrl: target.url }
  }
  if (needsConfirmation && (payload.confirmedUrl !== tab.url || payload.confirmedLink !== account.link || payload.confirmedFrameUrl !== target.url)) {
    throw new Error('确认期间页面或账号地址已变化，请重新核对')
  }
  const described = await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'DESCRIBE_FORM' }, { frameId: target.frameId })
  if (!described?.ok || described.result.url !== target.url || !described.result.formToken) throw new Error('登录表单已变化，请重新核对')
  const credential = await callBridge('accounts.get', { id: payload.accountId, includePassword: !described.result.usernameOnly })
  let response = null
  try {
    if (credential.rev !== account.rev) throw new Error('账号已更新，请重新核对后填充')
    await assertCurrentFillTab(payload)
    response = await chrome.tabs.sendMessage(tab.id, {
      source: 'utpm-service',
      type: 'FILL_CREDENTIAL',
      payload: { username: credential.username, password: credential.password, expectedFrameUrl: target.url, formToken: described.result.formToken }
    }, { frameId: target.frameId })
  } finally {
    credential.password = ''
  }
  if (!response || !response.ok) throw new Error(response && response.error || '当前页面无法完成自动填充')
  if (response.result?.usernameOnly) await rememberLoginStage(tab.id, target.frameId, target.url, account.id, account.rev, credential.username)
  try {
    const used = await callBridge('accounts.markUsed', { id: account.id, expectedRev: account.rev })
    if (response.result?.usernameOnly && used?.rev) await updateStageRevision(tab.id, target.frameId, account.id, account.rev, used.rev)
  } catch (markUsedError) {}
  return { filled: true, matchRank, frameId: target.frameId, result: response.result }
}

const currentContentTab = async (sender, pageUrl, automatic) => {
  if (!pageUrl || pageUrl !== sender.url || !/^https:\/\//i.test(pageUrl)) {
    throw new Error('登录页面已变化，请重新核对')
  }
  const tab = automatic
    ? await assertCurrentFillTab({ tabId: sender.tab.id, pageUrl: sender.tab.url })
    : await chrome.tabs.get(sender.tab.id)
  if (!tab.active || tab.url !== sender.tab.url || tab.incognito && automatic) {
    throw new Error('当前标签页已变化，请在目标网页重试')
  }
  if (automatic && sender.frameId !== 0) throw new Error('嵌入式登录框需要手动选择账号')
  return tab
}

const fillContentAccount = async (sender, payload, automatic = false, knownAccount = null) => {
  await currentContentTab(sender, payload.pageUrl, automatic)
  if (!payload.formToken) throw new Error('登录表单已变化，请重试')
  const account = knownAccount || await callBridge('accounts.get', { id: payload.accountId, includePassword: false })
  if (rankAccountForUrl(account, payload.pageUrl) !== 3) throw new Error('账号与当前网页来源不一致，请到扩展中核对')
  const described = await chrome.tabs.sendMessage(sender.tab.id, { source: 'utpm-service', type: 'DESCRIBE_FORM' }, { frameId: sender.frameId })
  if (!described?.ok || described.result.url !== payload.pageUrl || described.result.formToken !== payload.formToken) throw new Error('登录表单已变化，请重试')
  const credential = await callBridge('accounts.get', { id: account.id, includePassword: !described.result.usernameOnly })
  let response = null
  try {
    if (credential.rev !== account.rev) throw new Error('账号已更新，请重新核对后填充')
    await currentContentTab(sender, payload.pageUrl, automatic)
    response = await chrome.tabs.sendMessage(sender.tab.id, {
      source: 'utpm-service',
      type: 'FILL_CREDENTIAL',
      payload: {
        username: credential.username,
        password: credential.password,
        expectedFrameUrl: payload.pageUrl,
        formToken: payload.formToken,
        automatic
      }
    }, { frameId: sender.frameId })
  } finally {
    credential.password = ''
  }
  if (!response || !response.ok) throw new Error(response && response.error || '当前页面无法完成自动填充')
  if (!response.result || !response.result.passwordFilled && !response.result.usernameFilled) return { filled: false, skipped: true }
  if (response.result.usernameOnly) await rememberLoginStage(sender.tab.id, sender.frameId, sender.url, account.id, account.rev, credential.username)
  try {
    const used = await callBridge('accounts.markUsed', { id: account.id, expectedRev: account.rev })
    if (response.result.usernameOnly && used?.rev) await updateStageRevision(sender.tab.id, sender.frameId, account.id, account.rev, used.rev)
  } catch (markUsedError) {}
  return { filled: true }
}

const rememberLoginStage = (tabId, frameId, url, accountId, rev, username) => withSessionMutation(async () => {
  const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
  const now = Date.now()
  for (const key of Object.keys(stages)) if (now - stages[key].createdAt > 5 * 60 * 1000) delete stages[key]
  stages[`${tabId}:${frameId}`] = { origin: new URL(url).origin, accountId, rev, username, createdAt: now }
  await chrome.storage.session.set({ loginStages: stages })
})

const loginStage = async sender => {
  const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
  const stage = stages[`${sender.tab.id}:${sender.frameId}`]
  return stage && Date.now() - stage.createdAt < 5 * 60 * 1000 && stage.origin === new URL(sender.url).origin ? stage : null
}

const updateStageRevision = (tabId, frameId, accountId, oldRev, nextRev) => withSessionMutation(async () => {
  const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
  const stage = stages[`${tabId}:${frameId}`]
  if (stage?.accountId === accountId && stage.rev === oldRev) {
    stage.rev = nextRev
    await chrome.storage.session.set({ loginStages: stages })
  }
})

const discoverPageAccounts = async (sender, payload) => {
  if (sender.frameId === 0 && !captureIsFresh((await getSessionMaps()).pendingLogins[String(sender.tab.id)])) {
    await chrome.action.setBadgeText({ text: '', tabId: sender.tab.id })
  }
  if ((!payload.hasPassword && !payload.hasUsername) || !payload.loginForm || payload.url !== sender.url || !/^https:\/\//i.test(sender.url || '')) return { recorded: true, matches: [] }
  let preferences
  const resultFor = (state, message) => ({ recorded: true, matches: [], inline: preferences?.showInlineMenu ? { state, message, origin: new URL(sender.url).origin } : null })
  try {
    preferences = await getPreferences()
    if (isExcludedSite(preferences, sender.url)) return { recorded: true, matches: [] }
    if (!await hasStoredPairing()) return resultFor('unpaired', '连接密码库后即可选择账号。')
    const session = await callBridge('session.status')
    if (!session.unlocked) return resultFor('locked', '密码库已锁定，请先解锁。')
    const accounts = await callBridge('accounts.search', { query: '' })
    const exactMatches = sortAccountsForUrl(accounts, sender.url, preferences.matchDetection).filter(account => account.matchRank === 3)
    const matches = preferences.showInlineMenu ? exactMatches.map(account => ({ id: account.id, title: account.title, username: account.username })) : []
    if (sender.frameId === 0 && !(await getSessionMaps()).pendingLogins[String(sender.tab.id)]) {
      await chrome.action.setBadgeBackgroundColor({ color: '#1e3a5f', tabId: sender.tab.id })
      await chrome.action.setBadgeText({ text: preferences.showMatchCount && exactMatches.length ? String(Math.min(exactMatches.length, 99)) : '', tabId: sender.tab.id })
    }
    let autoFilled = false
    const stage = !payload.hasUsername && payload.hasPassword ? await loginStage(sender) : null
    const eligibleAccounts = stage ? exactMatches.filter(account => stage.accountId ? account.id === stage.accountId && account.rev === stage.rev : account.username === stage.username) : exactMatches
    if (preferences.autoFillOnLoad && eligibleAccounts.length === 1 && (payload.hasUsername || stage) && payload.autoFillEligible && sender.frameId === 0 && !sender.tab.incognito) {
      try {
        const result = await fillContentAccount(sender, {
          accountId: eligibleAccounts[0].id,
          pageUrl: sender.url,
          formToken: payload.formToken
        }, true, eligibleAccounts[0])
        autoFilled = result.filled
      } catch (error) {}
    }
    return { recorded: true, matches, autoFilled, inline: preferences.showInlineMenu ? { state: matches.length ? 'ready' : 'no-match', origin: new URL(sender.url).origin, message: matches.length ? '' : '没有同源账号，请在密码库中核对保存的登录地址。' } : null }
  } catch (error) {
    return resultFor('unavailable', '暂时无法连接密码库，请重试或打开扩展检查连接。')
  }
}

const isUnchangedSavedLogin = async (url, username, password) => {
  if (!username) return false
  try {
    if (!await hasStoredPairing()) return false
    const accounts = await callBridge('accounts.search', { query: '' })
    const matching = sortAccountsForUrl(accounts, url)
      .filter(account => account.matchRank === 3 && account.username === username)
      .slice(0, 5)
    for (const account of matching) {
      const saved = await callBridge('accounts.get', { id: account.id })
      try {
        if (saved.password === password) return true
      } finally {
        saved.password = ''
      }
    }
  } catch (error) {}
  return false
}

const savePendingLogin = async (payload) => {
  const maps = await getSessionMaps()
  const key = String(payload.tabId)
  const pending = maps.pendingLogins[key]
  if (!captureIsFresh(pending)) throw new Error('待保存登录信息已过期，请重新登录')
  if (!payload.captureId || pending.captureId !== payload.captureId) throw new Error('登录信息已更新，请核对最新记录后再保存')
  let result = null
  if (payload.mode === 'update' && payload.accountId) {
    const account = await callBridge('accounts.get', { id: payload.accountId })
    try {
      if (account.username !== pending.username || rankAccountForUrl(account, pending.url) === 0) {
        throw new Error('匹配账号已变化，请刷新后重新核对')
      }
      result = await callBridge('accounts.update', {
        ...account,
        id: account.id,
        expectedRev: account.rev,
        password: pending.password
      })
    } finally {
      account.password = ''
    }
  } else {
    result = await callBridge('accounts.create', {
      groupId: payload.groupId,
      title: payload.title || pending.title || new URL(pending.url).hostname,
      username: pending.username,
      password: pending.password,
      link: pending.url,
      remark: ''
    })
  }
  pending.password = ''
  delete maps.pendingLogins[key]
  await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
  await setPendingBadge(payload.tabId, false)
  await notifyCaptureChanged(payload.tabId)
  return { saved: true, mode: payload.mode, account: result }
}

const dismissPendingLogin = async (payload) => {
  const maps = await getSessionMaps()
  const key = String(payload.tabId)
  const pending = maps.pendingLogins[key]
  if (!pending || !payload.captureId || pending.captureId !== payload.captureId) {
    throw new Error('登录信息已更新，请核对最新记录后再忽略')
  }
  pending.password = ''
  delete maps.pendingLogins[key]
  await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
  await setPendingBadge(payload.tabId, false)
  await notifyCaptureChanged(payload.tabId)
  return { dismissed: true }
}

const contentCapture = async (sender, captureId) => {
  if (sender.tab.incognito) return null
  const maps = await getSessionMaps()
  const pending = maps.pendingLogins[String(sender.tab.id)]
  if (!captureIsFresh(pending)) return null
  if (pending.frameId !== sender.frameId || new URL(sender.url).origin !== new URL(pending.url).origin) return null
  if (captureId && pending.captureId !== captureId) throw new Error('登录信息已更新，请核对最新记录后再保存')
  return pending
}

const getCapturePrompt = async sender => {
  const preferences = await getPreferences()
  if (!preferences.promptToSave || isExcludedSite(preferences, sender.url)) return null
  const pending = await contentCapture(sender)
  if (!pending) return null
  let connection = 'locked'
  let groups = []
  let existing = null
  try {
    if (await hasStoredPairing() && (await callBridge('session.status')).unlocked) {
      const [vaultGroups, accounts] = await Promise.all([callBridge('groups.list'), callBridge('accounts.search', { query: '' })])
      groups = vaultGroups.map(group => ({ id: group.id, name: group.name }))
      existing = accounts.find(account => account.username === pending.username && rankAccountForUrl(account, pending.url) === 3)
      connection = 'unlocked'
    }
  } catch (_) {}
  return {
    captureId: pending.captureId,
    username: pending.username,
    origin: new URL(pending.url).origin,
    mode: existing ? 'update' : 'create',
    existingAccountId: existing?.id || '',
    groups,
    connection,
    themeStyle: preferences.themeStyle || 'extension'
  }
}

const handleCapturePrompt = (message, sender) => withSessionMutation(async () => {
  const payload = message.payload || {}
  const pending = await contentCapture(sender, payload.captureId)
  if (!pending || !payload.captureId) throw new Error('待保存登录信息已过期，请重新登录')
  const tab = await chrome.tabs.get(sender.tab.id)
  if (!tab.active || tab.url !== sender.tab.url) throw new Error('当前页面已变化，请重新核对')
  if (message.type === 'DISMISS_CAPTURE_PROMPT') return dismissPendingLogin({ tabId: tab.id, captureId: pending.captureId })
  const prompt = await getCapturePrompt(sender)
  if (!prompt || prompt.connection !== 'unlocked') throw new Error('请先在扩展中解锁密码库，再确认保存')
  if (prompt.mode === 'create' && !prompt.groups.some(group => group.id === payload.groupId)) throw new Error('请选择有效的保存分组')
  await savePendingLogin({
    tabId: tab.id,
    captureId: pending.captureId,
    mode: prompt.mode,
    accountId: prompt.existingAccountId,
    groupId: payload.groupId
  })
  // Never return an account response (which may contain a password) to a page.
  return { saved: true, mode: prompt.mode }
})

const handleUiMessage = async (message, sender) => {
  await startupRecovery
  assertUiSender(sender)
  switch (message.type) {
    case 'SAVE_PREFERENCES': {
      const current = await getPreferences()
      const patch = message.payload || {}
      const next = normalizePreferences({ ...current, ...patch, generator: { ...current.generator, ...patch.generator } })
      await chrome.storage.local.set({ extensionPreferences: next })
      await standalone.setAutoLockPolicy(next.autoLockMode, next.autoLockMinutes, next.autoLockAction)
      // Preference persistence and the in-memory timeout policy are the save
      // boundary; tab/menu refreshes are best effort and must not hold the UI open.
      configureContextMenus().catch(() => {})
      chrome.tabs.query({}).then(tabs => Promise.allSettled(
        tabs.filter(tab => /^https?:\/\//i.test(tab.url || '')).map(tab => chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' }))
      )).catch(() => {})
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
    case 'EXTENSION_UI_CLOSED':
      if (await getVaultMode() === 'standalone') {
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
        await standalone.setAutoLockPolicy(preferences.autoLockMode, preferences.autoLockMinutes, preferences.autoLockAction)
      }
      await standalone.connect(message.payload || {})
      return getSnapshot()
    case 'USE_VAULT_MODE':
      await callBridge('session.lock').catch(() => {})
      await standalone.lock()
      await chrome.storage.local.set({ vaultMode: message.payload?.mode === 'standalone' ? 'standalone' : 'utools' })
      {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(preferences.autoLockMode, preferences.autoLockMinutes, preferences.autoLockAction)
      }
      return getSnapshot()
    case 'PAIR':
      await registerPairing(message.payload && message.payload.code)
      return getSnapshot()
    case 'UNPAIR':
      if (await getVaultMode() === 'standalone') { await standalone.lock(); return getSnapshot() }
      try { await callBridge('pair.revoke') } catch (error) {}
      await clearStoredPairing()
      return getSnapshot()
    case 'UNLOCK': {
      if (await getVaultMode() === 'standalone') {
        const preferences = await getPreferences()
        await standalone.setAutoLockPolicy(preferences.autoLockMode, preferences.autoLockMinutes, preferences.autoLockAction)
      }
      await callBridge('session.unlock', { password: String(message.payload && message.payload.password || '') })
      const snapshot = await getSnapshot()
      if (snapshot.tab && /^https?:\/\//i.test(snapshot.tab.url)) {
        try { await chrome.tabs.sendMessage(snapshot.tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' }) } catch (error) {}
      }
      return snapshot
    }
    case 'LOCK':
      await runBrowserAction('lock-vault')
      return getSnapshot()
    case 'VAULT_RPC': {
      const method = String(message.payload && message.payload.method || '')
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
      if (!tab) throw new Error('没有可用的 Edge 窗口')
      await chrome.sidePanel.open({ windowId: tab.windowId })
      return { opened: true }
    }
    case 'OPEN_VAULT_WINDOW': {
      const url = chrome.runtime.getURL('sidepanel.html')
      const windows = await chrome.windows.getAll({ populate: true })
      const existing = windows.find(browserWindow => browserWindow.type === 'popup' &&
        browserWindow.tabs?.some(tab => String(tab.url || '').startsWith(url)))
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

const handleContentMessage = async (message, sender) => {
  await startupRecovery
  if (!sender || sender.id !== chrome.runtime.id || !sender.tab || !Number.isInteger(sender.frameId)) throw new Error('不允许的网页消息来源')
  if (!/^https?:\/\//i.test(String(sender.url || sender.tab.url || ''))) throw new Error('不支持的网页来源')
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
      stages[`${sender.tab.id}:${sender.frameId}`] = { origin: new URL(sender.url).origin, username, accountId: stage?.username === username ? stage.accountId : '', rev: stage?.username === username ? stage.rev : '', createdAt: Date.now() }
      await chrome.storage.session.set({ loginStages: stages })
    })
    return { recorded: true }
  }
  if (message.type === 'GET_CAPTURE_PROMPT') return getCapturePrompt(sender)
  if (message.type === 'SAVE_CAPTURE_PROMPT' || message.type === 'DISMISS_CAPTURE_PROMPT') return handleCapturePrompt(message, sender)
  if (message.type === 'FORM_STATE') {
    const payload = message.payload || {}
    await withSessionMutation(async () => {
      const maps = await getSessionMaps()
      maps.formFrames[`${sender.tab.id}:${sender.frameId}`] = {
        tabId: sender.tab.id,
        frameId: sender.frameId,
        url: String(payload.url || '').slice(0, 4096),
        hasPassword: Boolean(payload.hasPassword),
        hasUsername: Boolean(payload.hasUsername),
        usernameOnly: Boolean(payload.usernameOnly),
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
      if (previous && previous.url === sender.url && previous.frameId === sender.frameId &&
        previous.username === String(payload.username || '') && previous.password === password && Date.now() - previous.createdAt < 1000) {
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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const task = message && message.source === 'utpm-content'
    ? handleContentMessage(message, sender)
    : handleUiMessage(message || {}, sender)
  task.then(result => sendResponse({ ok: true, result })).catch(error => {
    sendResponse({ ok: false, error: { code: error.code || 'EXTENSION_ERROR', message: error.message || '扩展操作失败' } })
  })
  return true
})

chrome.tabs.onRemoved.addListener(tabId => {
  withSessionMutation(async () => {
    const maps = await getSessionMaps()
    if (maps.pendingLogins[String(tabId)]) maps.pendingLogins[String(tabId)].password = ''
    delete maps.pendingLogins[String(tabId)]
    Object.keys(maps.formFrames).forEach(key => {
      if (maps.formFrames[key].tabId === tabId) delete maps.formFrames[key]
    })
    await chrome.storage.session.set(maps)
    const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
    Object.keys(stages).filter(key => key.startsWith(`${tabId}:`)).forEach(key => { delete stages[key] })
    await chrome.storage.session.set({ loginStages: stages })
  })
    .catch(() => {})
})

const openVault = async () => {
  try { await chrome.action.openPopup() } catch (_) { await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') }) }
  return { requiresUnlock: true }
}

const runBrowserAction = async (action, context = {}) => {
  if (action === 'open-vault') return openVault()
  if (action === 'lock-vault') {
    await callBridge('session.lock')
    await chrome.storage.session.remove(['loginStages', 'shortcutCycle'])
    const tabs = await chrome.tabs.query({})
    await Promise.allSettled(tabs.flatMap(tab => [chrome.action.setBadgeText({ tabId: tab.id, text: '' }), chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' })]))
    return { locked: true }
  }
  const tab = await activeTab()
  if (!tab || !/^https?:\/\//i.test(tab.url || '')) throw new Error('请在网站登录页使用此操作')
  const target = Number.isInteger(context.frameId)
    ? { frameId: context.frameId, url: context.frameUrl || tab.url }
    : await findTargetFrame(tab)
  const form = await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'DESCRIBE_FORM' }, { frameId: target.frameId })
  if (!form?.ok || form.result.url !== target.url || !form.result.formToken) throw new Error('未识别到登录输入框，请先点击目标输入框')
  if (action === 'generate-password') {
    const preferences = await getPreferences()
    if (context.password !== undefined) {
      await assertCurrentFillTab({ tabId: context.tabId, pageUrl: context.pageUrl })
      if (typeof context.password !== 'string' || context.password.length < 8 || context.password.length > 128) throw new Error('生成密码长度必须为 8–128 字符')
    }
    const password = context.password === undefined ? generatePassword(preferences.generator) : context.password
    const response = await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'FILL_GENERATED_PASSWORD', payload: { password, expectedFrameUrl: target.url, formToken: form.result.formToken } }, { frameId: target.frameId })
    if (!response?.ok) throw new Error(response?.error || '当前页面无法生成密码')
    return { generated: true }
  }
  if (!(await callBridge('session.status').catch(() => ({ unlocked: false }))).unlocked) return openVault()
  const preferences = await getPreferences()
  const accounts = (await callBridge('accounts.search', { query: '' }))
  const candidates = sortAccountsForUrl(accounts, target.url, preferences.matchDetection)
    .filter(account => rankAccountForUrl(account, target.url) === 3 && rankAccountForUrl(account, tab.url) === 3 && /^https:\/\//i.test(target.url))
    .sort((a, b) => Number(b.lastUsedAt || 0) - Number(a.lastUsedAt || 0) || a.id.localeCompare(b.id))
  if (!candidates.length) throw new Error('没有可直接填充的同源 HTTPS 账号，请打开扩展核对网站地址')
  const previous = (await chrome.storage.session.get('shortcutCycle')).shortcutCycle
  const ids = candidates.map(account => account.id)
  const continuing = previous && previous.tabId === tab.id && previous.pageUrl === tab.url && previous.frameId === target.frameId && previous.frameUrl === target.url && Date.now() - previous.createdAt < 15000 && previous.ids.length === ids.length && previous.ids.every(id => ids.includes(id))
  const orderedIds = continuing ? previous.ids : ids
  const index = continuing ? (previous.index + 1) % orderedIds.length : 0
  const result = await fillAccount({ tabId: tab.id, pageUrl: tab.url, accountId: orderedIds[index] }, target)
  if (result.requiresConfirmation) throw new Error('网站地址已变化，请在扩展中重新核对')
  await chrome.storage.session.set({ shortcutCycle: { tabId: tab.id, pageUrl: tab.url, frameId: target.frameId, frameUrl: target.url, ids: orderedIds, index, createdAt: Date.now() } })
  return { filled: true, index: index + 1, total: orderedIds.length }
}

let menuTail = Promise.resolve()
const configureContextMenus = () => {
  const task = menuTail.then(async () => {
    await chrome.contextMenus.removeAll()
    if (!(await getPreferences()).contextMenu) return
    chrome.contextMenus.create({ id: 'utpm-root', title: '密码助手', contexts: ['editable', 'action'] })
    for (const [id, title] of [['fill-login', '填充登录账号（再次使用切换账号）'], ['generate-password', '生成并填入新密码'], ['open-vault', '打开密码库'], ['lock-vault', '锁定密码库']]) {
      chrome.contextMenus.create({ id, parentId: 'utpm-root', title, contexts: ['editable', 'action'] })
    }
  })
  menuTail = task.catch(() => {})
  return task
}

const performBrowserAction = async (action, context) => {
  try {
    await startupRecovery
    const result = await runBrowserAction(action, context)
    const tab = await activeTab()
    const text = result.generated ? '已填入新生成的密码，提交登录后可确认保存。' : result.filled ? `已填充匹配账号 ${result.index}/${result.total}，再次使用可切换账号。` : result.locked ? '密码库已锁定。' : ''
    if (tab && text) await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'AUTOFILL_STATUS', text }).catch(() => {})
  } catch (error) {
    const tab = await activeTab()
    if (tab) await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'AUTOFILL_STATUS', text: error.message || '操作失败，请打开扩展重试' }).catch(() => {})
  }
}

chrome.commands.onCommand.addListener(command => performBrowserAction(command))
chrome.contextMenus.onClicked.addListener(info => performBrowserAction(String(info.menuItemId), { frameId: info.frameId, frameUrl: info.frameUrl || info.pageUrl }))
chrome.runtime.onInstalled.addListener(() => configureContextMenus().catch(() => {}))
chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({})
  await Promise.allSettled(tabs.filter(tab => /^https?:\/\//i.test(tab.url || '')).map(tab => chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content-script.js'] })))
})
configureContextMenus().catch(() => {})
