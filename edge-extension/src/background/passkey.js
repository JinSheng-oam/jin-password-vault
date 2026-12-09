import { isLoginEntry } from '../../../public/entry-policy'
import { rankAccountForUrl } from '../matching'
import { isExcludedSite } from '../preferences'
import {
  assertValidRpId,
  buildAssertionResponse,
  buildRegistrationResponse,
  generatePasskeyMaterial,
  pickPasskeyAlgorithm
} from '../webauthn'
import { callBridge, getPreferences, hasStoredPairing, standalone, getVaultMode } from './runtime'

const PASSKEY_REQUEST_TTL_MS = 120 * 1000
const SESSION_KEY = 'pendingPasskeyRequests'

const pruneRequests = (map, now = Date.now()) => {
  const next = {}
  for (const [id, item] of Object.entries(map || {})) {
    if (item && Number(item.expiresAt || 0) > now) next[id] = item
  }
  return next
}

const getPendingMap = async () => {
  const data = await chrome.storage.session.get(SESSION_KEY)
  return pruneRequests(data[SESSION_KEY])
}

const savePendingMap = async (map) => {
  await chrome.storage.session.set({ [SESSION_KEY]: pruneRequests(map) })
}

const buildUnlockedPrompt = async (record, themeStyle) => {
  if (record.action === 'create') {
    const excludeIds = new Set((record.options.excludeCredentials || []).map((item) => item.id).filter(Boolean))
    if (excludeIds.size > 0) {
      const existingCreds = await callBridge('passkeys.findForRp', {
        rpId: record.rpId,
        credentialIds: [...excludeIds]
      })
      if (existingCreds.length > 0) {
        throw Object.assign(new Error('此账号已存在匹配的通行密钥'), { name: 'InvalidStateError' })
      }
    }
    const [groups, accounts] = await Promise.all([
      callBridge('groups.list'),
      callBridge('accounts.search', { query: '' })
    ])
    const existingAccounts = accounts
      .filter((acc) => isLoginEntry(acc) && rankAccountForUrl(acc, record.url) >= 2)
      .slice(0, 20)
      .map((acc) => ({ id: acc.id, title: acc.title, username: acc.username }))
    return {
      requestId: record.requestId,
      state: 'ready',
      action: 'create',
      origin: record.origin,
      rpId: record.rpId,
      rpName: record.options.rp?.name || record.rpId,
      userName: record.options.user?.name || '',
      userDisplayName: record.options.user?.displayName || '',
      groups: (groups || []).map((group) => ({ id: group.id, name: group.name })),
      existingAccounts,
      themeStyle
    }
  }

  const allowIds = (record.options.allowCredentials || []).map((item) => item.id).filter(Boolean)
  const matches = await callBridge('passkeys.findForRp', {
    rpId: record.rpId,
    credentialIds: allowIds.length ? allowIds : undefined
  })
  if (!matches.length) {
    return { fallback: true }
  }
  return {
    requestId: record.requestId,
    state: 'ready',
    action: 'get',
    origin: record.origin,
    rpId: record.rpId,
    matches,
    themeStyle
  }
}

const assertActivePasskeyTab = async (sender) => {
  const tab = await chrome.tabs.get(sender.tab.id)
  if (!tab.active || tab.url !== sender.tab.url) {
    throw Object.assign(new Error('当前标签页已变化，请在目标网页重试'), { name: 'NotAllowedError' })
  }
  return tab
}

const assertSenderMatchesRecord = (sender, record) => {
  const origin = new URL(sender.url || sender.tab.url).origin
  if (
    !record ||
    record.expiresAt <= Date.now() ||
    record.tabId !== sender.tab.id ||
    record.frameId !== sender.frameId ||
    record.origin !== origin
  ) {
    throw Object.assign(new Error('通行密钥请求已过期或页面已变化，请重试'), { name: 'NotAllowedError' })
  }
}

export const checkPasskeyCapability = async (sender) => {
  try {
    const preferences = await getPreferences()
    if (!preferences.enablePasskeys || isExcludedSite(preferences, sender.url)) {
      return { enabled: false }
    }
    if (!(await hasStoredPairing())) return { enabled: false }
    const mode = await getVaultMode()
    if (mode === 'standalone') return { enabled: true }
    const status = await callBridge('session.status')
    return { enabled: Boolean(status?.initialized) }
  } catch (_) {
    return { enabled: false }
  }
}

export const beginPasskeyRequest = async (sender, payload = {}) => {
  const preferences = await getPreferences()
  if (!preferences.enablePasskeys || sender.tab.incognito || isExcludedSite(preferences, sender.url)) {
    return { fallback: true }
  }
  let status
  let initialized = false
  try {
    if (!(await hasStoredPairing())) return { fallback: true }
    const mode = await getVaultMode()
    status = await callBridge('session.status')
    initialized = mode === 'standalone' ? true : Boolean(status?.initialized)
  } catch (_) {
    return { fallback: true }
  }
  if (!initialized) return { fallback: true }

  const pageUrl = String(sender.url || sender.tab.url || '')
  const origin = new URL(pageUrl).origin
  const action = payload.action === 'create' ? 'create' : 'get'
  const options = payload.options || {}
  const requestedRpId = action === 'create' ? options.rp?.id : options.rpId
  const rpId = assertValidRpId(requestedRpId, origin)

  if (action === 'create') {
    try {
      pickPasskeyAlgorithm(options.pubKeyCredParams)
    } catch (error) {
      if (error?.name === 'NotSupportedError') return { fallback: true }
      throw error
    }
  } else if (!status.unlocked && options.mediation === 'conditional') {
    return { fallback: true }
  }

  const requestId = crypto.randomUUID()
  const record = {
    requestId,
    action,
    tabId: sender.tab.id,
    frameId: sender.frameId,
    url: pageUrl,
    origin,
    rpId,
    options,
    expiresAt: Date.now() + PASSKEY_REQUEST_TTL_MS
  }

  const map = await getPendingMap()
  map[requestId] = record
  await savePendingMap(map)

  const themeStyle = preferences.themeStyle || 'extension'
  if (!status.unlocked) {
    return {
      prompt: {
        requestId,
        state: 'locked',
        action,
        origin,
        rpId,
        themeStyle
      }
    }
  }

  try {
    const prompt = await buildUnlockedPrompt(record, themeStyle)
    if (prompt.fallback) {
      delete map[requestId]
      await savePendingMap(map)
      return { fallback: true }
    }
    return { prompt }
  } catch (error) {
    delete map[requestId]
    await savePendingMap(map)
    throw error
  }
}

export const unlockPasskeyRequest = async (sender, payload = {}) => {
  await assertActivePasskeyTab(sender)
  const map = await getPendingMap()
  const record = map[String(payload.requestId || '')]
  assertSenderMatchesRecord(sender, record)

  const preferences = await getPreferences()
  if ((await getVaultMode()) === 'standalone') {
    await standalone.setAutoLockPolicy(
      preferences.autoLockMode,
      preferences.autoLockMinutes,
      preferences.autoLockAction
    )
  }
  await callBridge('session.unlock', { password: String(payload.password || '') })

  const prompt = await buildUnlockedPrompt(record, preferences.themeStyle || 'extension')
  if (prompt.fallback) {
    delete map[record.requestId]
    await savePendingMap(map)
    return { fallback: true }
  }
  return prompt
}

export const confirmPasskeyRequest = async (sender, payload = {}) => {
  await assertActivePasskeyTab(sender)
  const map = await getPendingMap()
  const requestId = String(payload.requestId || '')
  const record = map[requestId]
  assertSenderMatchesRecord(sender, record)

  delete map[requestId]
  await savePendingMap(map)

  if (record.action === 'create') {
    const alg = pickPasskeyAlgorithm(record.options.pubKeyCredParams)
    const excludeIds = new Set((record.options.excludeCredentials || []).map((item) => item.id).filter(Boolean))
    if (excludeIds.size > 0) {
      const existing = await callBridge('passkeys.findForRp', {
        rpId: record.rpId,
        credentialIds: [...excludeIds]
      })
      if (existing.length > 0) {
        throw Object.assign(new Error('此账号已存在匹配的通行密钥'), { name: 'InvalidStateError' })
      }
    }
    const material = await generatePasskeyMaterial({
      rpId: record.rpId,
      rpName: String(record.options.rp?.name || record.rpId).slice(0, 255),
      userHandle: String(record.options.user?.id || '').slice(0, 256),
      userName: String(record.options.user?.name || '').slice(0, 512),
      userDisplayName: String(record.options.user?.displayName || '').slice(0, 512),
      algorithm: alg
    })
    try {
      await callBridge('passkeys.register', {
        accountId: payload.accountId ? String(payload.accountId) : '',
        groupId: payload.groupId ? String(payload.groupId) : '',
        title: String(payload.title || record.options.rp?.name || record.rpId).slice(0, 4096),
        link: record.origin,
        username: String(record.options.user?.name || ''),
        passkey: {
          ...material.passkeyRecord,
          id: crypto.randomUUID()
        }
      })
      const credential = await buildRegistrationResponse({
        challenge: record.options.challenge,
        origin: record.origin,
        crossOrigin: record.options.crossOrigin,
        rpId: record.rpId,
        material,
        credProps: Boolean(record.options.extensions?.credProps)
      })
      return { credential }
    } finally {
      material.passkeyRecord.privateKey = ''
    }
  }

  // action === 'get'
  const accountId = String(payload.accountId || '')
  const passkeyId = String(payload.passkeyId || '')
  const matches = await callBridge('passkeys.findForRp', { rpId: record.rpId })
  const selected = matches.find((item) => item.accountId === accountId && item.passkey.id === passkeyId)
  if (!selected) {
    throw Object.assign(new Error('所选通行密钥与当前站点不匹配'), { name: 'NotAllowedError' })
  }
  const allowIds = new Set((record.options.allowCredentials || []).map((item) => item.id).filter(Boolean))
  if (allowIds.size > 0 && !allowIds.has(selected.passkey.credentialId)) {
    throw Object.assign(new Error('所选通行密钥不在站点允许列表中'), { name: 'NotAllowedError' })
  }
  const consumed = await callBridge('passkeys.consume', { accountId, passkeyId })
  try {
    const credential = await buildAssertionResponse({
      challenge: record.options.challenge,
      origin: record.origin,
      crossOrigin: record.options.crossOrigin,
      passkey: consumed
    })
    return { credential }
  } finally {
    consumed.privateKey = ''
  }
}

export const cancelPasskeyRequest = async (sender, payload = {}) => {
  const map = await getPendingMap()
  const requestId = String(payload.requestId || '')
  const record = map[requestId]
  if (record && record.tabId === sender.tab.id && record.frameId === sender.frameId) {
    delete map[requestId]
    await savePendingMap(map)
  }
  return { cancelled: true }
}
