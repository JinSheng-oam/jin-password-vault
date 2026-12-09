import { scryptAsync } from '@noble/hashes/scrypt.js'
import bcrypt from 'bcryptjs'
import core from '../../public/mobile-sync-core'
import { createTransport } from '../../public/mobile-sync-transport'
import { MAX_WIRE_BYTES, connectionIdentity, loginSelfhost, revokeSelfhost, createSelfhostTransport, createWebCryptoCodec } from '../../public/selfhost-sync'
import { createSyncRuntime, syncError, classifyError } from '../../public/mobile-sync-runtime'
import { createSyncCoordinator, runSyncCoordinator, syncDiagnostics } from '../../public/mobile-sync-coordinator'
import outbox from '../../public/mobile-sync-outbox'
import journal from '../../public/mobile-sync-journal'
import maintenance from '../../public/mobile-sync-maintenance'
import { AUTO_LOCK_MODES } from './preferences'
import {
  ENTRY_TYPES,
  PASSKEY_ENCRYPTED_FIELDS,
  entryType,
  isLoginEntry,
  normalizeCustomFieldsInput,
  normalizePasskeysInput,
  normalizeTotpConfig,
  normalizeUrisInput
} from '../../public/entry-policy'
import { parseTotpInput, totpCode } from '../../public/totp-web'
import { evaluatePasswordStrength } from '../../public/password-health'
import { entryTags, normalizeTags } from '../../public/entry-tags'
import { browserLoginKey, planBrowserImport, selectBrowserImports } from '../../public/browser-import-plan'
import { readBrowserPasswordCsv } from '../../public/preload/browser-import'

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const bytes = text => {
  if (typeof text !== 'string' || !/^(?:[a-f0-9]{2})*$/i.test(text)) throw new Error('密文格式异常')
  return Uint8Array.from(text.match(/.{2}/g) || [], value => parseInt(value, 16))
}
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(16)))
const headerFor = record => core.envelopeHeader(record)
export const deriveVaultKey = async (password, salt) => {
  return (await deriveVaultKeyMaterial(password, salt)).key
}
const deriveVaultKeyMaterial = async (password, salt) => {
  const input = encoder.encode(password)
  try {
    const raw = await scryptAsync(input, bytes(salt), { N: 16384, r: 8, p: 1, dkLen: 32 })
    try {
      return {
        key: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
        sessionKey: hex(raw)
      }
    } finally { raw.fill(0) }
  } finally { input.fill(0) }
}
const deriveForSalt = password => {
  let salt; let derived
  return value => {
    if (salt !== value) { salt = value; derived = deriveVaultKeyMaterial(password, salt) }
    return derived
  }
}
const hasCredential = connection => Boolean(connection?.provider === 'selfhost' ? connection.token : connection?.password)
const withoutCredential = ({ password, token, ...connection }) => connection.provider === 'selfhost' ? connection : { ...connection, password: '' }
const restoreCredential = (connection, saved) => {
  if (!saved || saved.url !== connection.url || saved.username !== connection.username || saved.provider !== connection.provider || saved.accountId !== connection.accountId) return connection
  return { ...connection, ...(connection.provider === 'selfhost' ? { token: saved.token } : { password: saved.password }) }
}
const sealValue = async (key, value, header) => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = encoder.encode(JSON.stringify(value))
  try {
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(core.stable(header)) }, key, plain))
    return { ...header, iv: hex(iv), tag: hex(encrypted.slice(-16)), ciphertext: hex(encrypted.slice(0, -16)) }
  } finally { plain.fill(0) }
}
const openValue = async (key, envelope, header) => {
  if (!/^[a-f0-9]{24}$/i.test(envelope.iv || '') || !/^[a-f0-9]{32}$/i.test(envelope.tag || '') || String(envelope.ciphertext || '').length > 64 * 1024 * 1024) throw new Error('密文格式异常')
  const data = bytes(envelope.ciphertext + envelope.tag)
  let plain
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(envelope.iv), additionalData: encoder.encode(core.stable(header)) }, key, data))
    return JSON.parse(decoder.decode(plain))
  } catch (_) { throw new Error('主密码错误或同步数据认证失败') } finally { plain?.fill(0) }
}
export const openSyncEnvelope = async (key, envelope) => {
  const state = await openValue(key, envelope, headerFor(envelope))
  core.validateState(state)
  if (state.vaultId !== envelope.vaultId || state.epoch !== envelope.epoch || state.protocol !== envelope.protocol) throw new Error('同步文件标识不一致')
  return state
}
export const sealSyncEnvelope = (key, state, header) => sealValue(key, core.validateState(state), headerFor({ ...header, protocol: state.protocol }))

const detectBrowserClientIdentity = async (fallbackPlatform = 'Edge') => {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  const brands = Array.isArray(nav?.userAgentData?.brands) ? nav.userAgentData.brands : []
  const ua = String(nav?.userAgent || '')
  const isEdge = brands.some(item => /Edge/i.test(item?.brand || '')) || /Edg\//.test(ua)
  const isChrome = !isEdge && (brands.some(item => /Chrome|Chromium/i.test(item?.brand || '')) || /Chrome\//.test(ua))
  const platform = fallbackPlatform || (isChrome ? 'Chrome' : 'Edge')
  let osName = String(nav?.userAgentData?.platform || '').trim()
  if (!osName) {
    if (/Windows/i.test(ua)) osName = 'Windows'
    else if (/Macintosh|Mac OS X/i.test(ua)) osName = 'macOS'
    else if (/Android/i.test(ua)) osName = 'Android'
    else if (/Linux/i.test(ua)) osName = 'Linux'
  }
  let model = ''
  try {
    if (typeof nav?.userAgentData?.getHighEntropyValues === 'function') {
      const high = await nav.userAgentData.getHighEntropyValues(['model'])
      model = String(high?.model || '').trim()
    }
  } catch (_) {}
  const name = maintenance.formatDeviceLabel({
    fallback: platform,
    model,
    os: model ? '' : osName
  })
  return { platform, name }
}

// Keep the derived key only in storage.session so MV3 worker suspension does not
// shorten the timeout. It never reaches disk and is removed on lock or browser restart.
export function createStandaloneVault (storage, sessionStorage, requestFetch = fetch, credentialStorage = null, onLock = () => {}, sessionTimerApi = {
  setTimeout: (...args) => globalThis.setTimeout(...args),
  clearTimeout: (...args) => globalThis.clearTimeout(...args)
}, maintenanceHooks = null, clientOptions = null) {
  let key = null
  let sessionKey = ''
  let local = null
  let materializedState = null
  let materializedKey = null
  let materializedDocuments = null
  let materializedGroupsById = null
  let materializedGroupsList = null
  let materializedAccountSummaries = null
  const decodedFieldCache = new Map()
  let header = null
  let expiresAt = 0
  let autoLockMode = 'time'
  let idleTimeoutMs = 5 * 60 * 1000
  let generation = 0
  let tail = Promise.resolve()
  let syncing = false
  let error = ''
  let epochTakeoverRequired = false
  let remoteCache = {}
  let sessionTimer = null
  let markerTail = Promise.resolve()
  let sessionStateTail = Promise.resolve()
  let pendingLogout = Promise.resolve()
  const controllers = new Set()
  const previews = new Map()
  const clearDocumentIndex = () => {
    materializedState = null
    materializedKey = null
    materializedDocuments = null
    materializedGroupsById = null
    materializedGroupsList = null
    materializedAccountSummaries = null
    decodedFieldCache.clear()
  }
  const markSessionActive = active => {
    const task = markerTail.then(() => active ? storage.set({ standaloneSessionActive: true }) : storage.remove('standaloneSessionActive'))
    markerTail = task.catch(() => {})
    return markerTail
  }
  const persistSessionState = value => {
    const state = value === undefined
      ? key && sessionKey ? { key: sessionKey, expiresAt } : null
      : value
    const task = sessionStateTail.then(() => state
      ? sessionStorage.set({ standaloneSession: state })
      : sessionStorage.remove('standaloneSession'))
    sessionStateTail = task.catch(() => {})
    return task
  }
  const lock = async () => {
    generation++
    key = null; sessionKey = ''; local = null; header = null; expiresAt = 0; epochTakeoverRequired = false
    clearDocumentIndex()
    coordinator.stop(); remoteCache = {}; sessionTimerApi.clearTimeout(sessionTimer); previews.clear()
    controllers.forEach(controller => controller.abort())
    await Promise.all([persistSessionState(null), markSessionActive(false)])
    try { onLock() } catch (_) {}
    return { unlocked: false }
  }
  const expireSession = async () => {
    await lock()
    return { unlocked: false, loggedOut: false }
  }
  const scheduleSessionTimer = () => {
    sessionTimerApi.clearTimeout(sessionTimer)
    sessionTimer = null
    if (key && autoLockMode === 'time') {
      sessionTimer = sessionTimerApi.setTimeout(() => expireSession().catch(() => {}), Math.max(0, expiresAt - Date.now()))
    }
  }
  const armSessionTimer = () => {
    if (key && autoLockMode === 'time') expiresAt = Date.now() + idleTimeoutMs
    else expiresAt = 0
    scheduleSessionTimer()
    if (key) persistSessionState().catch(() => {})
  }
  const setAutoLockPolicy = async (mode, minutes, action = 'lock') => {
    const nextMinutes = Number(minutes)
    if (!AUTO_LOCK_MODES.includes(mode)) throw new Error('自动锁定方式无效')
    if (!Number.isInteger(nextMinutes) || nextMinutes < 1 || nextMinutes > 1440) throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
    if (!['lock', 'logout'].includes(action)) throw new Error('超时操作无效')
    autoLockMode = mode
    idleTimeoutMs = nextMinutes * 60 * 1000
    if (key) armSessionTimer()
    if (key) await persistSessionState()
  }
  const assertKey = (expected = key, revision = generation, touch = true) => {
    if (autoLockMode === 'time' && expiresAt && Date.now() >= expiresAt && key) expireSession().catch(() => {})
    if (!key || expected !== key || revision !== generation) throw new Error('独立密码库已锁定，请重新解锁')
    if (touch && autoLockMode === 'time') armSessionTimer()
    return key
  }
  const status = () => {
    if (autoLockMode === 'time' && key && expiresAt && Date.now() >= expiresAt) expireSession().catch(() => {})
    return { initialized: Boolean(local), unlocked: Boolean(key), expiresAt }
  }
  const lockOnImmediate = () => autoLockMode === 'immediately' && key ? expireSession() : Promise.resolve({ unlocked: Boolean(key) })
  const lockOnSystemLock = () => autoLockMode === 'system-lock' && key ? expireSession() : Promise.resolve({ unlocked: Boolean(key) })
  const syncStatus = () => ({
    ...runtime.status(),
    ...syncDiagnostics({ state: local?.state, deviceId: local?.deviceId, writeMode: local?.writeMode, maintenance }),
    enabled: Boolean(local?.connection),
    syncMode: local?.syncMode === 'paused' || local?.syncMode === 'pull-only' ? local.syncMode : 'bidirectional',
    requiresCredentials: Boolean(local?.connection && (!hasCredential(local.connection) || runtime.status().errorKind === 'authentication')),
    busy: syncing,
    pending: local?.pending || 0,
    conflicts: local ? core.conflicts(local.state).length : 0,
    lastSuccess: local?.lastSuccess || 0,
    error,
    epochTakeoverRequired,
    url: local?.connection?.url || '',
    username: local?.connection?.username || '',
    provider: local?.connection?.provider || 'webdav',
    warning: local?.writeMode === 'lock' ? 'WebDAV 使用独占锁兼容模式，请确保其他设备也已更新。' : ''
  })
  const decryptJournal = async (envelope, expected, revision) => {
    assertKey(expected, revision, false)
    return openValue(expected, envelope, headerFor(envelope))
  }
  const encryptJournal = async (value, state, expected, revision) => {
    assertKey(expected, revision, false)
    return sealValue(expected, value, headerFor({...header, protocol: state.protocol}))
  }
  const outboxEntryHeader = (state, metadata) => ({ app: 'utpm-sync-outbox-entry', version: 1, vaultId: state.vaultId, epoch: state.epoch, deviceId: metadata.deviceId, counter: metadata.counter, recordId: metadata.recordId, operation: metadata.operation })
  const encryptOutboxPayload = (state, expected, revision) => async (payload, metadata) => {
    assertKey(expected, revision, false)
    return sealValue(expected, payload, outboxEntryHeader(state, metadata))
  }
  const queue = operation => {
    const task = tail.then(operation)
    tail = task.catch(() => {})
    return task
  }
  const storeEnvelope = (envelope, connection) => credentialStorage
    ? credentialStorage.commit(envelope, hasCredential(connection) ? connection : null)
    : storage.set({ standaloneVault: envelope })

  const persist = async (next, expected = key, revision = generation, options = {}) => {
    assertKey(expected, revision, false)
    const previous = local
    if (options.preserveOutbox) {
      const queueState = outbox.normalizeOutbox(next.outbox)
      next = { ...next, outbox: queueState, pending: queueState.entries.length }
    } else if (next.state && previous?.state) {
      const sameEpoch = previous.state.vaultId === next.state.vaultId && previous.state.epoch === next.state.epoch
      if (!sameEpoch) {
        next = { ...next, outbox: outbox.emptyOutbox(), remoteCursor: undefined, pending: 0 }
      } else {
        let queueState = outbox.normalizeOutbox(previous.outbox)
        if (!previous.outbox && (previous.pending || 0) > 0) {
          queueState = await outbox.seedSnapshotOutbox(queueState, previous.state, previous.deviceId, { encryptPayload: encryptOutboxPayload(next.state, expected, revision) })
        }
        const changes = outbox.collectLocalChanges(previous.state, next.state, previous.deviceId)
        if (changes.length) queueState = await outbox.appendOutbox(queueState, changes, { deviceId: previous.deviceId, encryptPayload: encryptOutboxPayload(next.state, expected, revision) })
        next = { ...next, outbox: queueState, pending: queueState.entries.length }
      }
    } else if (next.state) {
      const queueState = outbox.normalizeOutbox(next.outbox)
      next = { ...next, outbox: queueState, pending: queueState.entries.length }
    }
    const nextHeader = { ...header, protocol: next.state.protocol }
    if (local?.state && core.stable(local.state) !== core.stable(next.state)) next = { ...next, managementRevision: (local.managementRevision || 0) + 1, snapshots: maintenance.changed(local.state, next.state) ? maintenance.snapshot(next.snapshots || local.snapshots, local.state, '修改或同步前', randomId(), Date.now(), { nextState: next.state }) : next.snapshots || local.snapshots }
    const stored = credentialStorage && next.connection ? { ...next, connection: withoutCredential(next.connection) } : next
    const envelope = await sealValue(expected, stored, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
    assertKey(expected, revision, false)
    await storeEnvelope(envelope, next.connection)
    options.onStored?.()
    // A lock during persistence may save ciphertext, but never resurrect a session.
    assertKey(expected, revision, false)
    local = next; header = nextHeader
  }
  const requestFor = (expected, revision, selfhost = false) => async (method, url, headers, body) => {
      if (expected) assertKey(expected, revision, false)
      const controller = new AbortController()
      controllers.add(controller)
      const timeout = setTimeout(() => controller.abort(), 20000)
      try {
        const response = await requestFetch(url, { method, headers, body: ['GET', 'HEAD'].includes(method) ? undefined : body, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal })
        const reader = response.body?.getReader()
        const chunks = []; let size = 0
        if (reader) {
          while (true) {
            const part = await reader.read()
            if (part.done) break
            size += part.value.length
            if (size > (selfhost ? MAX_WIRE_BYTES : 32 * 1024 * 1024)) { controller.abort(); throw new Error('同步文件过大') }
            chunks.push(part.value)
          }
        }
        const content = new Uint8Array(size); let offset = 0
        chunks.forEach(chunk => { content.set(chunk, offset); offset += chunk.length })
        return { status: response.status, headers: Object.fromEntries(response.headers.entries()), body: decoder.decode(content) }
      } catch (failure) {
        if (failure.message === '同步文件过大') throw failure
        throw syncError(/CERT|TLS/.test(failure.code || '') ? 'SYNC_TLS' : 'SYNC_NETWORK', `${selfhost ? '自建服务器' : 'WebDAV'} 连接失败，请检查地址、网络、凭据和证书`)
      } finally { clearTimeout(timeout); controllers.delete(controller) }
  }
  const transport = (connection, mode, expected = key, revision = generation, { derive, cache = remoteCache } = {}) => {
    if (connection.provider === 'selfhost') {
      const codec = createWebCryptoCodec(crypto, async meta => {
        if (expected) assertKey(expected, revision, false)
        return derive ? (await derive(meta.salt)).sessionKey : header?.salt === meta.salt ? sessionKey : null
      })
      return createSelfhostTransport(requestFor(expected, revision, true), connection, codec, cache)
    }
    const send = requestFor(expected, revision)
    const authorization = 'Basic ' + btoa(String.fromCharCode(...encoder.encode(connection.username + ':' + connection.password)))
    return createTransport((method, url, headers, body) => send(method, url, { ...headers, Authorization: authorization }, body), core.syncUrl(connection.url, connection.allowHttp), randomId, { writeMode: mode, cache })
  }
  const establishConnection = async (params, expected, revision, current) => {
    if (params.provider === 'selfhost') {
      const name = clientOptions?.getDeviceName ? await clientOptions.getDeviceName() : (await detectBrowserClientIdentity()).name
      return loginSelfhost(requestFor(expected, revision, true), params, current, name)
    }
    const connection = { url: text(params.url).trim(), username: text(params.username), password: text(params.password), allowHttp: params.allowHttp === true }
    if (connection.username.length + connection.password.length > 8192) throw new Error('WebDAV 凭据过长')
    return connection
  }
  const sync = async (automatic = false) => {
    if (local?.syncMode === 'paused') return syncStatus()
    if (automatic && (runtime.status().phase === 'attention' || runtime.status().retryAt > Date.now())) return syncStatus()
    if (automatic && !local?.pending && Date.now() - runtime.status().lastCheck < 2000) return syncStatus()
    const expected = assertKey(undefined, undefined, !automatic); const revision = generation
    if (!local.connection) throw new Error('尚未配置 WebDAV 同步')
    syncing = true; error = ''; epochTakeoverRequired = false
    try {
      const remoteTransport = transport(local.connection, local.writeMode, expected, revision)
      return await runSyncCoordinator({
        runtime,
        readRemote: async () => {
          const remote = await remoteTransport.read()
          if (remote?.envelope && header && remote.envelope.vaultId === header.vaultId && remote.envelope.epoch !== header.epoch) {
            throw Object.assign(new Error('主密码或同步代次已在其他设备更新，输入新主密码即可自动接管当前同步目录'), { code: 'SYNC_EPOCH_TAKEOVER' })
          }
          return journal.readJournalRemote({remote, transport: remoteTransport, decrypt: envelope => decryptJournal(envelope, expected, revision), cursor: local?.remoteCursor})
        },
        mergeRemote: async remote => {
          assertKey(expected, revision, false)
          if (!remote) throw new Error('云端密码库不存在，未上传本地数据')
          const remoteHeader = headerFor(remote.envelope)
          if (core.stable(remoteHeader) !== core.stable(header)) throw new Error('云端密钥或同步代次已变化，请重新连接')
          const remoteState = remote.state
          assertKey(expected, revision, false)
          const clientIdentity = clientOptions?.getDeviceName
            ? { platform: clientOptions.platform || (credentialStorage ? 'Windows' : 'Edge'), name: await clientOptions.getDeviceName() }
            : await detectBrowserClientIdentity(clientOptions?.platform || (credentialStorage ? 'Windows' : ''))
          const merged = maintenance.recordSyncCursor(core.merge(local.state, remoteState), remoteState, local.deviceId, clientIdentity.name, syncStatus().syncMode, undefined, { platform: clientIdentity.platform })
          await persist({ ...local, state: merged }, expected, revision)
          const queued = outbox.normalizeOutbox(local.outbox)
          return { merged, remoteState, remoteJournal: remote, changed: queued.entries.length > 0, outboxIds: queued.entries.map(entry => entry.id), outboxEntries: queued.entries }
        },
        writeRemote: async (prepared, remote) => {
          const published = await journal.publishJournal({remote, transport: remoteTransport, state: prepared.merged, outboxEntries: prepared.outboxEntries, encode: (value, state) => encryptJournal(value, state, expected, revision), randomId})
          if (published.ok) prepared.remoteCursor = published.cursor
          return published.ok
        },
        getWriteMode: () => remoteTransport.getCapabilities().writeMode,
        assertCurrent: () => assertKey(expected, revision, false),
        getSyncMode: () => syncStatus().syncMode,
        invalidateRemoteCache: () => remoteTransport.invalidateCache?.(),
        commit: async (prepared, remote, context) => {
          const unchanged = core.stable(local.state) === core.stable(prepared.merged)
          const queued = outbox.normalizeOutbox(local.outbox)
          const remaining = context.uploaded ? outbox.acknowledgeOutbox(queued, prepared.outboxIds) : queued
          epochTakeoverRequired = false
          await persist({ ...local, outbox: remaining, remoteCursor: prepared.remoteCursor || remote.cursor || local.remoteCursor, pending: remaining.entries.length, lastSuccess: Date.now() }, expected, revision, { preserveOutbox: true })
          if (context.mode === 'bidirectional' && (!unchanged || remaining.entries.length)) schedule()
          return syncStatus()
        },
        onFailure: async failure => {
          if (revision !== generation) return false
          remoteCache = {}
          error = failure.message
          epochTakeoverRequired = failure?.code === 'SYNC_EPOCH_TAKEOVER'
          if (classifyError(failure).retry && local?.outbox?.entries?.length) {
            const retried = outbox.retryOutbox(local.outbox, local.outbox.entries.map(entry => entry.id))
            await persist({ ...local, outbox: retried, pending: retried.entries.length }, expected, revision, { preserveOutbox: true })
          }
          return true
        }
      })
    } finally { syncing = false }
  }
  const runtime = createSyncRuntime({ run: () => queue(() => sync(true)), enabled: () => Boolean(key && hasCredential(local?.connection) && local?.syncMode !== 'paused') })
  const coordinator = createSyncCoordinator({
    runtime,
    syncNow: automatic => sync(automatic === true),
    getStatus: syncStatus,
    getConflicts: () => local ? core.conflicts(local.state).map(conflict => ({
      ...conflict,
      fields: maintenance.differences(conflict.entries)
    })) : [],
    getMode: () => syncStatus().syncMode,
    setMode: mode => queue(() => setSyncMode(mode))
  })
  const schedule = () => { if (local?.connection) coordinator.schedule() }
  const setSyncMode = async mode => {
    if (!['bidirectional', 'pull-only', 'paused'].includes(mode)) throw new Error('同步模式无效')
    if (!local) throw new Error('独立密码库尚未解锁')
    const expected = key; const revision = generation
    await persist({...local, syncMode: mode}, expected, revision, {preserveOutbox: true})
    if (mode === 'paused') coordinator.pause()
    else { coordinator.resume(); schedule() }
    return syncStatus()
  }
  const unlock = async password => {
    await pendingLogout
    const { standaloneFailures = { count: 0, until: 0 } } = await sessionStorage.get('standaloneFailures')
    if (standaloneFailures.until > Date.now()) throw new Error('尝试次数过多，请 30 秒后再试')
    const { standaloneVault, standaloneCredential } = await storage.get('standaloneVault')
    if (!standaloneVault || standaloneVault.app !== 'utpm-edge-local' || standaloneVault.version !== 1) throw new Error('独立密码库尚未建立')
    const revision = generation
    try {
      const nextHeader = headerFor({ ...standaloneVault, app: 'utpm-mobile-sync' })
      const derived = await deriveVaultKeyMaterial(password, nextHeader.salt)
      const nextKey = derived.key
      const next = await openValue(nextKey, standaloneVault, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
      core.validateState(next.state)
      if (credentialStorage && next.connection) {
        const saved = standaloneCredential === undefined ? await credentialStorage.get() : standaloneCredential
        next.connection = restoreCredential(next.connection, saved)
      }
      if (revision !== generation) throw new Error('解锁已取消')
      key = nextKey; sessionKey = derived.sessionKey; local = next; header = nextHeader; expiresAt = autoLockMode === 'time' ? Date.now() + idleTimeoutMs : 0; error = ''; assertKey()
      await sessionStorage.remove('standaloneFailures')
      await markSessionActive(true)
      await persistSessionState()
      if (revision !== generation || key !== nextKey) { await markSessionActive(false); throw new Error('解锁已取消') }
      schedule()
      return status()
    } catch (failure) {
      const count = standaloneFailures.count + 1
      await sessionStorage.set({ standaloneFailures: { count: count >= 5 ? 0 : count, until: count >= 5 ? Date.now() + 30000 : 0 } })
      throw failure
    }
  }
  const restoreSession = async () => {
    await pendingLogout
    const saved = (await sessionStorage.get('standaloneSession')).standaloneSession
    if (!saved || !/^[a-f0-9]{64}$/i.test(saved.key || '')) return { unlocked: false }
    const { standaloneVault, standaloneCredential } = await storage.get('standaloneVault')
    if (!standaloneVault || standaloneVault.app !== 'utpm-edge-local' || standaloneVault.version !== 1) {
      await persistSessionState(null)
      return { unlocked: false }
    }
    try {
      const nextHeader = headerFor({ ...standaloneVault, app: 'utpm-mobile-sync' })
      const rawKey = bytes(saved.key)
      let nextKey
      try { nextKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt', 'decrypt']) } finally { rawKey.fill(0) }
      const next = await openValue(nextKey, standaloneVault, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
      core.validateState(next.state)
      if (credentialStorage && next.connection) {
        const stored = standaloneCredential === undefined ? await credentialStorage.get() : standaloneCredential
        next.connection = restoreCredential(next.connection, stored)
      }
      key = nextKey
      sessionKey = saved.key
      local = next
      header = nextHeader
      expiresAt = autoLockMode === 'time' ? Number(saved.expiresAt) : 0
      if (autoLockMode === 'time' && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) {
        await expireSession()
        return status()
      }
      scheduleSessionTimer()
      await markSessionActive(true)
      schedule()
      return status()
    } catch (failure) {
      key = null; sessionKey = ''; local = null; header = null; expiresAt = 0
      clearDocumentIndex()
      sessionTimerApi.clearTimeout(sessionTimer); sessionTimer = null
      await persistSessionState(null)
      return { unlocked: false }
    }
  }
  const createLocal = async password => {
    await pendingLogout
    if (!password || password.length > 4096) throw new Error('请输入主密码')
    if ((await storage.get('standaloneVault')).standaloneVault) throw new Error('本机密码库已经建立')
    const revision = generation
    const salt = randomId()
    const derived = await deriveVaultKeyMaterial(password, salt)
    const nextKey = derived.key
    const nextHeader = {
      app: 'utpm-mobile-sync',
      protocol: core.JOURNAL_PROTOCOL,
      vaultId: randomId(),
      epoch: randomId(),
      salt,
      passwordHash: await bcrypt.hash(password, 10)
    }
    const deviceId = randomId()
    const state = core.createState(nextHeader.vaultId, nextHeader.epoch, deviceId, [
      { _id: 'group/default', name: '默认分组', parentId: '' }
    ])
    key = nextKey
    sessionKey = derived.sessionKey
    header = nextHeader
    expiresAt = autoLockMode === 'time' ? Date.now() + idleTimeoutMs : 0
    assertKey(nextKey, revision)
    await persist({ state, connection: null, writeMode: 'conditional', deviceId, pending: 0, lastSuccess: 0 }, nextKey, revision)
    await markSessionActive(true)
    await persistSessionState()
    if (revision !== generation || key !== nextKey) { await markSessionActive(false); throw new Error('创建密码库已取消') }
    return status()
  }
  const connect = async params => {
    await pendingLogout
    const existing = (await storage.get('standaloneVault')).standaloneVault
    if (existing) throw new Error('已有独立密码库，请先解锁并在同步设置中重新连接')
    if (!params.masterPassword || params.masterPassword.length > 4096) throw new Error('请输入主密码')
    const revision = generation
    const connection = await establishConnection(params, null, revision)
    const derive = deriveForSalt(params.masterPassword)
    const remoteTransport = transport(connection, undefined, null, revision, { derive, cache: {} })
    syncing = true
    let committed = false
    try {
      const remote = await remoteTransport.read()
      if (!remote && !params.create) throw new Error('此目录没有同步密码库，请选择创建新库或核对地址')
      if (remote && params.create) throw new Error('此目录已有密码库，请使用连接已有库，避免覆盖')
      let nextHeader; let nextKey; let nextSessionKey; let state; let remoteCursor
      if (remote) {
        nextHeader = headerFor(remote.envelope)
        const derived = await derive(nextHeader.salt)
        nextKey = derived.key
        nextSessionKey = derived.sessionKey
        const loaded = await journal.readJournalRemote({remote, transport: remoteTransport, decrypt: envelope => openValue(nextKey, envelope, headerFor(envelope)), cursor: null})
        state = loaded.state
        remoteCursor = loaded.cursor
      } else {
        const salt = randomId()
        const derived = await deriveVaultKeyMaterial(params.masterPassword, salt)
        nextKey = derived.key
        nextSessionKey = derived.sessionKey
        nextHeader = { app: 'utpm-mobile-sync', protocol: core.JOURNAL_PROTOCOL, vaultId: randomId(), epoch: randomId(), salt, passwordHash: await bcrypt.hash(params.masterPassword, 10) }
        state = core.createState(nextHeader.vaultId, nextHeader.epoch, randomId(), [{ _id: 'group/default', name: '默认分组', parentId: '' }])
      }
      const capabilities = await remoteTransport.probe()
      if (revision !== generation) throw new Error('连接已取消')
      if (!remote) {
        const published = await journal.publishJournal({
          remote: { etag: undefined },
          transport: remoteTransport,
          state,
          encode: (value, nextState) => {
            if (revision !== generation) throw new Error('连接已取消')
            return sealValue(nextKey, value, headerFor({ ...nextHeader, protocol: nextState.protocol }))
          },
          randomId
        })
        if (!published.ok) throw new Error('云端目录已被其他设备初始化，请重新连接')
        remoteCursor = published.cursor
        if (connection.provider === 'selfhost') {
          const verified = await journal.readJournalRemote({ remote: await remoteTransport.read(), transport: remoteTransport, decrypt: envelope => openValue(nextKey, envelope, headerFor(envelope)) })
          if (!verified || verified.state.vaultId !== state.vaultId || verified.state.epoch !== state.epoch) throw new Error('无法验证服务器上的新密码库')
          state = verified.state; remoteCursor = verified.cursor
        }
      }
      if (revision !== generation) throw new Error('连接已取消')
      key = nextKey; sessionKey = nextSessionKey; header = nextHeader; expiresAt = autoLockMode === 'time' ? Date.now() + idleTimeoutMs : 0; assertKey()
      await persist({ state, connection, writeMode: capabilities.writeMode, deviceId: randomId(), remoteCursor, pending: 0, lastSuccess: Date.now() },
        nextKey, revision, { onStored: () => { committed = true } })
      await storage.set({ vaultMode: 'standalone' })
      await markSessionActive(true)
      await persistSessionState()
      if (revision !== generation || key !== nextKey) { await markSessionActive(false); throw new Error('连接已取消') }
      return status()
    } catch (failure) {
      if (!committed) await revokeSelfhost(requestFor(null, revision, true), connection).catch(() => {})
      await lock(); throw failure
    } finally { syncing = false }
  }
  const existingImportCredentials = async accounts => {
    const keys = new Set(accounts.filter(account => account.password).map(browserLoginKey))
    const credentials = []
    for (const [id, versions] of Object.entries(local.state.records)) {
      if (!id.startsWith('account/')) continue
      for (const { doc } of versions) {
        if (!doc?.password || !isLoginEntry(doc)) continue
        const summary = { link: await decodeField(doc.link), username: await decodeField(doc.username) }
        if (keys.has(browserLoginKey(summary))) credentials.push({ ...summary, password: await decodeField(doc.password) })
      }
    }
    return credentials
  }
  const decodeField = async value => {
    if (!value) return ''
    const parts = String(value).split(':')
    if (parts.length !== 4 || parts[0] !== 'v2') throw new Error('账号密文不兼容')
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(parts[1]) }, assertKey(undefined, undefined, false), Uint8Array.from([...bytes(parts[3]), ...bytes(parts[2])])))
    try { return decoder.decode(plain) } finally { plain.fill(0) }
  }
  const encodeField = async (value, targetKey = assertKey()) => {
    if (!value) return ''
    const iv = crypto.getRandomValues(new Uint8Array(12)); const plain = encoder.encode(value)
    try {
      const result = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, targetKey, plain))
      return 'v2:' + hex(iv) + ':' + hex(result.slice(-16)) + ':' + hex(result.slice(0, -16))
    } finally { plain.fill(0) }
  }
  const revisionFor = id => core.stable(local.state.records[id])
  const documents = () => {
    const state = local?.state
    if (!state) return []
    if (state !== materializedState) {
      materializedState = state
      materializedDocuments = core.materialize(state)
      materializedGroupsById = new Map(
        materializedDocuments
          .filter(doc => doc._id.startsWith('group/'))
          .map(group => [group._id, group])
      )
      materializedGroupsList = null
      materializedAccountSummaries = null
    }
    return materializedDocuments
  }
  const groupsById = () => {
    documents()
    return materializedGroupsById || new Map()
  }
  const getDoc = id => {
    const doc = documents().find(item => item._id === id)
    if (!doc) throw new Error('记录不存在，请刷新')
    return core.clone(doc)
  }
  const buildGroupPath = (groupId, groupLookup) => {
    const groupPath = []
    let group = groupLookup.get(groupId)
    const seen = new Set()
    while (group && !seen.has(group._id)) {
      seen.add(group._id)
      groupPath.unshift(group.name)
      group = groupLookup.get(group.parentId)
    }
    return groupPath
  }
  const decodeUris = async (doc, fallbackLink = '') => {
    if (Array.isArray(doc?.uris) && doc.uris.length) {
      const items = await Promise.all(doc.uris.map(async item => ({
        uri: item?.uri ? await decodeField(item.uri) : '',
        match: item?.match || 'domain'
      })))
      return normalizeUrisInput(items)
    }
    return fallbackLink ? normalizeUrisInput([], fallbackLink) : []
  }
  const decodeCustomFields = async (doc, includeSecrets = false) => {
    if (!Array.isArray(doc?.customFields) || !doc.customFields.length) return []
    return Promise.all(doc.customFields.map(async item => ({
      name: item?.name ? await decodeField(item.name) : '',
      value: item?.hidden && !includeSecrets ? '' : (item?.value ? await decodeField(item.value) : ''),
      hidden: Boolean(item?.hidden)
    })))
  }
  const decodePasskeys = async (doc, includeSecrets = false, targetKey = key) => {
    if (!Array.isArray(doc?.passkeys) || !doc.passkeys.length) return []
    return Promise.all(doc.passkeys.map(async item => {
      const next = {
        id: item.id,
        credentialId: item.credentialId ? await decodeField(item.credentialId, targetKey) : '',
        rpId: item.rpId ? await decodeField(item.rpId, targetKey) : '',
        rpName: item.rpName ? await decodeField(item.rpName, targetKey) : '',
        userHandle: item.userHandle ? await decodeField(item.userHandle, targetKey) : '',
        userName: item.userName ? await decodeField(item.userName, targetKey) : '',
        userDisplayName: item.userDisplayName ? await decodeField(item.userDisplayName, targetKey) : '',
        algorithm: item.algorithm,
        signCount: Number(item.signCount || 0),
        transports: Array.isArray(item.transports) ? item.transports.slice() : ['internal'],
        discoverable: item.discoverable !== false,
        createdAt: Number(item.createdAt || 0),
        lastUsedAt: Number(item.lastUsedAt || 0)
      }
      if (includeSecrets) {
        next.privateKey = item.privateKey ? await decodeField(item.privateKey, targetKey) : ''
        next.publicKey = item.publicKey ? await decodeField(item.publicKey, targetKey) : ''
      }
      return next
    }))
  }
  const encodePasskeys = async (passkeys, targetKey = key, existingPasskeys = []) => {
    const existingById = new Map((Array.isArray(existingPasskeys) ? existingPasskeys : []).map(item => [item.id, item]))
    const prepared = []
    for (const item of Array.isArray(passkeys) ? passkeys : []) {
      const existing = item?.id ? existingById.get(item.id) : null
      if (existing && !item.privateKey) {
        prepared.push({
          ...item,
          privateKey: await decodeField(existing.privateKey, targetKey),
          publicKey: item.publicKey !== undefined ? item.publicKey : (existing.publicKey ? await decodeField(existing.publicKey, targetKey) : '')
        })
      } else {
        prepared.push(item)
      }
    }
    const normalized = normalizePasskeysInput(prepared)
    return Promise.all(normalized.map(async item => {
      const encrypted = {
        id: item.id,
        algorithm: item.algorithm,
        signCount: item.signCount,
        transports: item.transports,
        discoverable: item.discoverable,
        createdAt: item.createdAt,
        lastUsedAt: item.lastUsedAt
      }
      for (const field of PASSKEY_ENCRYPTED_FIELDS) {
        encrypted[field] = item[field] ? await encodeField(item[field], targetKey) : ''
      }
      return encrypted
    }))
  }
  const decodeAccountSummaryFields = async (doc, currentKey) => {
    const titleCipher = doc.title || ''
    const usernameCipher = doc.username || ''
    const linkCipher = doc.link || ''
    const remarkCipher = doc.remark || ''
    const cardholderCipher = doc.cardholder || ''
    const numberCipher = doc.number || ''
    const fullNameCipher = doc.fullName || ''
    const phoneCipher = doc.phone || ''
    const emailCipher = doc.email || ''
    const urisKey = JSON.stringify(doc.uris || [])
    const passkeysKey = JSON.stringify(doc.passkeys || [])
    const cached = decodedFieldCache.get(doc._id)
    if (
      cached &&
      cached.key === currentKey &&
      cached.titleCipher === titleCipher &&
      cached.usernameCipher === usernameCipher &&
      cached.linkCipher === linkCipher &&
      cached.remarkCipher === remarkCipher &&
      cached.cardholderCipher === cardholderCipher &&
      cached.numberCipher === numberCipher &&
      cached.fullNameCipher === fullNameCipher &&
      cached.phoneCipher === phoneCipher &&
      cached.emailCipher === emailCipher &&
      cached.urisKey === urisKey &&
      cached.passkeysKey === passkeysKey
    ) {
      return cached.decoded
    }
    const [title, username, link, remark, cardholder, cardNumber, fullName, phone, email] = await Promise.all([
      decodeField(titleCipher),
      decodeField(usernameCipher),
      decodeField(linkCipher),
      decodeField(remarkCipher),
      decodeField(cardholderCipher),
      decodeField(numberCipher),
      decodeField(fullNameCipher),
      decodeField(phoneCipher),
      decodeField(emailCipher)
    ])
    const [uris, passkeys] = await Promise.all([
      decodeUris(doc, link),
      decodePasskeys(doc, false, currentKey)
    ])
    const cleanNumber = String(cardNumber || '').replace(/\s+/g, '')
    const decoded = {
      title,
      username,
      link: link || uris[0]?.uri || '',
      uris,
      passkeys,
      remark,
      cardholder,
      cardLast4: cleanNumber ? cleanNumber.slice(-4) : '',
      fullName,
      phone,
      email
    }
    decodedFieldCache.set(doc._id, {
      key: currentKey,
      titleCipher,
      usernameCipher,
      linkCipher,
      remarkCipher,
      cardholderCipher,
      numberCipher,
      fullNameCipher,
      phoneCipher,
      emailCipher,
      urisKey,
      passkeysKey,
      decoded
    })
    return decoded
  }
  const getCachedGroups = () => {
    const currentKey = assertKey(undefined, undefined, false)
    if (materializedKey !== currentKey) {
      clearDocumentIndex()
      materializedKey = currentKey
    }
    const docs = documents()
    if (!materializedGroupsList) {
      materializedGroupsList = docs
        .filter(doc => doc._id.startsWith('group/'))
        .map(doc => ({ id: doc._id, rev: revisionFor(doc._id), name: doc.name, parentId: doc.parentId || '', icon: doc.icon || '' }))
    }
    return materializedGroupsList.map(group => ({ ...group }))
  }
  const getCachedAccountSummaries = async () => {
    const currentKey = assertKey(undefined, undefined, false)
    if (materializedKey !== currentKey) {
      clearDocumentIndex()
      materializedKey = currentKey
    }
    const docs = documents()
    if (materializedAccountSummaries && materializedKey === currentKey) {
      return materializedAccountSummaries
    }
    const groupLookup = groupsById()
    const accountDocs = docs.filter(doc => doc._id.startsWith('account/'))
    const activeIds = new Set(accountDocs.map(doc => doc._id))
    for (const id of decodedFieldCache.keys()) {
      if (!activeIds.has(id)) decodedFieldCache.delete(id)
    }
    const built = await Promise.all(accountDocs.map(async (doc) => {
      const fields = await decodeAccountSummaryFields(doc, currentKey)
      const groupPath = buildGroupPath(doc.groupId, groupLookup)
      const tags = entryTags(doc)
      const summary = {
        id: doc._id,
        rev: revisionFor(doc._id),
        groupId: doc.groupId,
        favorite: Boolean(doc.favorite),
        lastUsedAt: doc.lastUsedAt || 0,
        updateAt: doc.updateAt || 0,
        createAt: doc.createAt || 0,
        groupPath,
        templateType: entryType(doc),
        title: fields.title,
        username: fields.username,
        link: fields.link,
        uris: fields.uris,
        remark: fields.remark,
        cardholder: fields.cardholder,
        cardLast4: fields.cardLast4,
        fullName: fields.fullName,
        phone: fields.phone,
        email: fields.email,
        hasTotp: Boolean(doc.totp),
        totpConfig: normalizeTotpConfig(doc.totpConfig),
        hasPasskey: fields.passkeys.length > 0,
        passkeysCount: fields.passkeys.length,
        passkeys: fields.passkeys,
        tags
      }
      return {
        summary,
        searchText: [
          summary.title,
          summary.username,
          summary.link,
          summary.cardholder,
          summary.cardLast4,
          summary.fullName,
          summary.email,
          summary.phone,
          ...summary.uris.map(item => item.uri),
          ...summary.passkeys.flatMap(item => [item.rpId, item.rpName, item.userName]),
          ...tags,
          ...groupPath
        ].join('\n').toLocaleLowerCase()
      }
    }))
    if (key === currentKey && local?.state === materializedState) {
      materializedAccountSummaries = built
    }
    return built
  }
  const view = async (doc, includeSecrets = false, groupIndex = null) => {
    if (doc._id.startsWith('device/') || doc._id.startsWith('recovery/')) return { id: doc._id, rev: revisionFor(doc._id), name: doc.name || '回收记录', updateAt: doc.lastSeen || doc.deletedAt || 0 }
    if (doc._id.startsWith('group/')) return { id: doc._id, rev: revisionFor(doc._id), name: doc.name, parentId: doc.parentId || '', icon: doc.icon || '' }
    const publicFields = ['title', 'username', 'link', 'remark', 'cardholder', 'expMonth', 'expYear', 'fullName', 'phone', 'email', 'address']
    const secretFields = includeSecrets ? ['password', 'totp', 'number', 'cvv', 'pin', 'content', 'idNumber'] : []
    const fields = [...publicFields, ...secretFields]
    const [decodedValues, uris, customFields, passkeys, rawCardNumber] = await Promise.all([
      Promise.all(fields.map(field => decodeField(doc[field]))),
      decodeUris(doc, ''),
      decodeCustomFields(doc, includeSecrets),
      decodePasskeys(doc, false),
      includeSecrets ? Promise.resolve('') : decodeField(doc.number)
    ])
    const result = {
      id: doc._id,
      rev: revisionFor(doc._id),
      groupId: doc.groupId,
      favorite: Boolean(doc.favorite),
      lastUsedAt: doc.lastUsedAt || 0,
      updateAt: doc.updateAt || 0,
      createAt: doc.createAt || 0,
      groupPath: buildGroupPath(doc.groupId, groupIndex || groupsById()),
      templateType: entryType(doc),
      hasTotp: Boolean(doc.totp),
      totpConfig: normalizeTotpConfig(doc.totpConfig),
      hasPasskey: passkeys.length > 0,
      passkeysCount: passkeys.length,
      passkeys,
      customFields
    }
    fields.forEach((field, index) => { result[field] = decodedValues[index] })
    const resolvedUris = uris.length ? uris : (result.link ? normalizeUrisInput([], result.link) : [])
    result.uris = resolvedUris
    if (!result.link && resolvedUris[0]?.uri) result.link = resolvedUris[0].uri
    const cardNum = includeSecrets ? result.number : rawCardNumber
    const cleanCardNum = String(cardNum || '').replace(/\s+/g, '')
    result.cardLast4 = cleanCardNum ? cleanCardNum.slice(-4) : ''
    result.tags = entryTags(doc)
    return result
  }
  const writeDoc = async (id, doc) => {
    if ((local.state.records[id] || []).length > 1) throw new Error('此记录存在同步冲突，请先处理')
    await persist({ ...local, state: core.write(local.state, local.deviceId, id, doc), pending: local.pending + 1 })
    schedule()
  }
  const text = (value, length = 4096) => {
    if (value !== undefined && typeof value !== 'string') throw new Error('输入格式无效')
    if ((value || '').length > length) throw new Error('输入内容过长')
    return value || ''
  }
  const verifyCurrentBackup = async envelope => {
    if (!envelope || core.stable(headerFor(envelope)) !== core.stable(header)) throw new Error('请选择当前密码库的最新加密备份')
    const state = await openSyncEnvelope(assertKey(), envelope)
    if (core.stable(state) !== core.stable(local.state)) throw new Error('备份不是当前完整版本，请重新导出')
    if ((local.trash || []).length || (local.snapshots || []).length) {
      const recovery = await openValue(assertKey(), envelope.recovery || {}, { ...header, app: 'utpm-local-recovery', version: 1 })
      if (core.stable(recovery.trash || []) !== core.stable(local.trash || [])) throw new Error('备份缺少当前回收站记录')
      if (core.stable(recovery.snapshots || []) !== core.stable(local.snapshots || [])) throw new Error('备份缺少当前恢复快照，请重新导出')
    }
  }
  const touchesSession = (method, params = {}) => !['groups.list', 'accounts.search', 'sync.status', 'accounts.totp'].includes(method) && !(method === 'sync.run' && params.automatic)
  const rpc = async (method, params = {}) => {
    assertKey(undefined, undefined, touchesSession(method, params))
    if (method === 'passkeys.findForRp') {
      const rpId = text(params.rpId, 255).trim().toLowerCase()
      if (!rpId) throw new Error('通行密钥域名无效')
      const allowIds = Array.isArray(params.credentialIds) ? new Set(params.credentialIds.map(id => String(id || ''))) : null
      const entries = await getCachedAccountSummaries()
      const matches = []
      for (const { summary } of entries) {
        if (!isLoginEntry(summary) || !Array.isArray(summary.passkeys) || !summary.passkeys.length) continue
        for (const passkey of summary.passkeys) {
          if (passkey.rpId !== rpId) continue
          if (allowIds && allowIds.size > 0 && !allowIds.has(passkey.credentialId)) continue
          matches.push({
            accountId: summary.id,
            rev: summary.rev,
            title: summary.title,
            username: summary.username,
            passkey
          })
        }
      }
      return matches
    }
    if (method === 'passkeys.register') {
      const incoming = { ...(params.passkey || {}), id: params.passkey?.id || randomId(), createdAt: params.passkey?.createdAt || Date.now(), lastUsedAt: 0 }
      const [normalized] = normalizePasskeysInput([incoming])
      const [encryptedPasskey] = await encodePasskeys([normalized])
      let doc
      let id
      if (params.accountId) {
        id = String(params.accountId)
        doc = getDoc(id)
        if (!isLoginEntry(doc)) throw new Error('仅登录账号支持通行密钥')
        const existing = await decodePasskeys(doc, false)
        const filtered = (doc.passkeys || []).filter((row, index) => {
          const plain = existing[index]
          if (!plain) return true
          if (plain.credentialId === normalized.credentialId) return false
          if (normalized.userHandle && plain.rpId === normalized.rpId && plain.userHandle === normalized.userHandle) return false
          return true
        })
        doc.passkeys = [...filtered, encryptedPasskey].slice(-50)
        doc.updateAt = Date.now()
      } else {
        const groupId = text(params.groupId || 'group/default', 200)
        if (!groupId.startsWith('group/')) throw new Error('请选择分组')
        getDoc(groupId)
        const title = text(params.title || normalized.rpName || normalized.rpId, 4096).trim()
        if (!title) throw new Error('请输入账号标题')
        id = 'account/' + randomId()
        const link = text(params.link || `https://${normalized.rpId}`, 4096)
        doc = {
          _id: id,
          templateType: 'login',
          groupId,
          title: await encodeField(title),
          username: await encodeField(text(params.username !== undefined ? params.username : normalized.userName, 4096)),
          link: await encodeField(link),
          uris: [{ uri: await encodeField(link), match: 'domain' }],
          passkeys: [encryptedPasskey],
          tags: [],
          createAt: Date.now(),
          updateAt: Date.now()
        }
      }
      await writeDoc(id, doc)
      return view(doc, false)
    }
    if (method === 'passkeys.consume') {
      const id = String(params.accountId || '')
      const passkeyId = String(params.passkeyId || '')
      const doc = getDoc(id)
      if (!isLoginEntry(doc)) throw new Error('仅登录账号支持通行密钥')
      const index = Array.isArray(doc.passkeys) ? doc.passkeys.findIndex(item => item?.id === passkeyId) : -1
      if (index < 0) throw new Error('通行密钥不存在或已被删除')
      const plainList = await decodePasskeys(doc, true)
      const target = plainList[index]
      const nextCount = Number(target.signCount || 0) + 1
      const now = Date.now()
      doc.passkeys[index] = { ...doc.passkeys[index], signCount: nextCount, lastUsedAt: now }
      doc.lastUsedAt = now
      doc.updateAt = now
      await writeDoc(id, doc)
      return { ...target, signCount: nextCount, lastUsedAt: now }
    }
    if (method === 'passkeys.delete') {
      const id = String(params.accountId || '')
      const passkeyId = String(params.passkeyId || '')
      const doc = getDoc(id)
      if (params.expectedRev !== undefined && params.expectedRev !== revisionFor(id)) throw new Error('数据已变化，请刷新后重试')
      const next = Array.isArray(doc.passkeys) ? doc.passkeys.filter(item => item?.id !== passkeyId) : []
      if (next.length === (doc.passkeys || []).length) throw new Error('通行密钥不存在或已被删除')
      if (next.length) doc.passkeys = next
      else delete doc.passkeys
      doc.updateAt = Date.now()
      await writeDoc(id, doc)
      return view(doc, false)
    }
    if (method === 'accounts.totp') {
      const doc = getDoc(params.id)
      if (!isLoginEntry(doc)) throw new Error('仅登录账号支持 TOTP')
      if (!doc.totp) return { configured: false }
      return { configured: true, ...await totpCode(await decodeField(doc.totp), doc.totpConfig) }
    }
    if (method === 'accounts.history') {
      const doc = getDoc(params.id)
      if (!isLoginEntry(doc)) throw new Error('仅登录账号支持密码历史')
      const history = (doc.passwordHistory || []).slice(-10)
      if (params.index !== undefined) {
        if (!Number.isInteger(params.index) || !history[params.index]) throw new Error('历史项已变化')
        if (params.expectedRev !== revisionFor(doc._id)) throw new Error('账号已变化，请刷新历史')
        return { value: await decodeField(history[params.index].value) }
      }
      return { rev: revisionFor(doc._id), items: history.map((item, index) => ({ index, updateAt: item.updateAt })) }
    }
    if (method === 'tools.health') {
      const accounts = documents().filter(doc => doc._id.startsWith('account/') && isLoginEntry(doc))
      const passwords = new Map(); const issues = []
      for (const doc of accounts) {
        const account = await view(doc)
        const password = await decodeField(doc.password)
        if (!password) issues.push({ id: account.id, title: account.title, type: 'empty', detail: '本库未保存密码' })
        else {
          if (evaluatePasswordStrength(password).score <= 1) issues.push({ id: account.id, title: account.title, type: 'weak', detail: '密码强度较低' })
          const owners = passwords.get(password) || []; owners.push(account); passwords.set(password, owners)
        }
      }
      passwords.forEach(owners => { if (owners.length > 1) owners.forEach(account => issues.push({ id: account.id, title: account.title, type: 'reused', detail: '与另外 ' + (owners.length - 1) + ' 个账号使用相同密码' })) })
      passwords.clear()
      return { total: accounts.length, issues }
    }
    if (method === 'trash.list') {
      const shared = maintenance.rows(local.state, 'recovery/').filter(item => item.original._id.startsWith('account/')).map(item => ({ trashId: item._id, doc: item.original, deletedAt: item.deletedAt }))
      return Promise.all([...(local.trash || []), ...shared].map(async item => ({ ...await view(item.doc), id: item.trashId, sourceId: item.doc._id, trashId: item.trashId, deletedAt: item.deletedAt })))
    }
    if (method === 'trash.purge') {
      if (params.confirmed !== true) throw new Error('请确认永久删除回收记录')
      const ids = params.ids
      if (!Array.isArray(ids)) throw new Error('回收记录标识无效')
      let state = local.state
      for (const id of ids.filter(id => String(id).startsWith('recovery/'))) {
        if ((state.records[id] || []).length > 1) throw new Error('回收记录存在冲突，请刷新后处理')
        if (state.records[id]?.some(entry => entry.doc)) state = core.write(state, local.deviceId, id, null)
      }
      await persist({ ...local, state, pending: local.pending + (state !== local.state ? 1 : 0), trash: (local.trash || []).filter(item => !ids.includes(item.trashId)) })
      schedule()
      return { removed: true }
    }
    if (method === 'trash.restore') {
      if (String(params.trashId).startsWith('recovery/')) {
        const state = maintenance.recoveryRestore(local.state, local.deviceId, params.trashId, params.groupId)
        await persist({ ...local, state, pending: local.pending + 1 }); schedule(); return { restored: true }
      }
      const item = (local.trash || []).find(row => row.trashId === params.trashId)
      if (!item) throw new Error('回收记录已变化，请刷新')
      const doc = core.clone(item.doc)
      const entries = local.state.records[doc._id] || []
      if (entries.length > 1 || entries.some(entry => entry.doc)) throw new Error('原账号已存在或有同步冲突，未覆盖任何数据')
      if (params.groupId) doc.groupId = text(params.groupId, 200)
      if (!documents().some(group => group._id === doc.groupId && group._id.startsWith('group/'))) throw new Error('原分组已删除，请选择恢复目标分组')
      const state = core.write(local.state, local.deviceId, doc._id, doc)
      await persist({ ...local, state, trash: local.trash.filter(row => row.trashId !== item.trashId), pending: local.pending + 1 })
      schedule()
      return view(doc)
    }
    if (method === 'sync.status') return syncStatus()
    if (method === 'sync.manage') {
      if (params.action === 'export') return rpc('backup.exportEncrypted')
      if (params.action === 'file.preview') return { ...await rpc('backup.preview', params), revision: local.managementRevision || 0 }
      if (params.action === 'file.import') {
        if (!params.confirmed || params.revision !== (local.managementRevision || 0)) throw new Error('密码库已变化或尚未确认，请重新预览')
        return rpc('backup.importEncrypted', params)
      }
      if (params.action === 'status') {
        const result = maintenance.inspect(local, local.deviceId)
        const rows = maintenance.rows(local.state, 'recovery/')
        for (const row of result.recovery) { const doc = rows.find(item => item._id === row.id).original; row.title = doc.name || await decodeField(doc.title) }
        return result
      }
      if (params.action === 'preview') {
        const { rows, ...meta } = maintenance.preview(local, params)
        return { ...meta, items: await Promise.all(rows.map(async row => ({ id: row.id, title: row.doc.name || await decodeField(row.doc.title), type: entryType(row.doc) }))) }
      }
      await persist(maintenance.apply(local, local.deviceId, params))
      schedule()
      return maintenance.inspect(local, local.deviceId)
    }
    if (method === 'sync.pairing') {
      if (local.connection?.provider === 'selfhost') throw new Error('请在其他设备登录自建服务器并输入主密码')
      if (!local.connection || !local.connection.password) throw new Error('请先配置可用的 WebDAV 同步')
      await sync()
      if (local.pending || core.conflicts(local.state).length) throw new Error('请先同步并处理冲突')
      const connection = local.connection
      const expiresAt = Date.now() + 180000
      const envelope = await sealValue(assertKey(), { url: connection.url, username: connection.username, password: connection.password, allowHttp: Boolean(connection.allowHttp) }, { ...header, app: 'utpm-mobile-pairing', nonce: randomId(), expiresAt })
      const encoded = encoder.encode(JSON.stringify(envelope))
      const code = 'utpm-pair:' + btoa(String.fromCharCode(...encoded)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      if (code.length > 2800) throw new Error('连接配置过长，请在手机手动填写')
      return { code, expiresAt, url: connection.url }
    }
    if (method === 'ai.snapshot') return { revision: core.stable(local.state), docs: core.clone(documents()) }
    if (method === 'ai.commit') {
      const changes = params.changes
      if (params.expectedRevision !== core.stable(local.state)) throw new Error('密码库已变化，请刷新范围并重新预览')
      if (!Array.isArray(changes) || changes.length < 1 || changes.length > 300) throw new Error('AI 调整数量无效')
      const seen = new Set()
      let state = local.state
      for (const change of changes) {
        const id = String(change?.id || '')
        if (!core.isRecord(id) || seen.has(id) || (change.doc && change.doc._id !== id)) throw new Error('AI 调整记录格式无效')
        if ((local.state.records[id] || []).length > 1) throw new Error('此记录存在同步冲突，请先处理')
        seen.add(id)
        state = core.write(state, local.deviceId, id, change.doc || null)
      }
      await persist({ ...local, state, pending: local.pending + changes.length })
      schedule()
      return { revision: core.stable(state), pending: local.pending }
    }
    if (method === 'sync.wake') return coordinator.wake().then(syncStatus)
    if (method === 'sync.pause') return queue(() => setSyncMode('paused'))
    if (method === 'sync.resume') return queue(() => setSyncMode('bidirectional'))
    if (method === 'sync.setMode') return queue(async () => setSyncMode(params.mode))
    if (method === 'sync.run') return coordinator.syncNow(params.automatic === true)
    if (method === 'sync.disconnect') {
      const previous = local.connection
      await persist({ ...local, connection: null })
      coordinator.stop(); remoteCache = {}
      await revokeSelfhost(requestFor(null, generation, true), previous).catch(() => {})
      return syncStatus()
    }
    if (method === 'sync.enable') {
      const connection = { url: text(params.url).trim(), username: text(params.username), password: text(params.password), allowHttp: params.allowHttp === true }
      if (!connection.url || !connection.username || !connection.password) throw new Error('请填写 WebDAV 地址、用户名和密码')
      const remoteTransport = transport(connection)
      const remote = await remoteTransport.read()
      if (remote) {
        const remoteHeader = headerFor(remote.envelope)
        if (core.stable({...remoteHeader, protocol: header.protocol}) !== core.stable(header)) throw new Error('目录中已有其他密码库，未覆盖任何数据')
        const loaded = await journal.readJournalRemote({remote, transport: remoteTransport, decrypt: envelope => openValue(assertKey(), envelope, headerFor(envelope)), cursor: local.remoteCursor})
        const remoteState = loaded.state
        const merged = core.merge(local.state, remoteState)
        await persist({ ...local, state: merged, remoteCursor: loaded.cursor, connection }, undefined, generation)
        local = { ...local, state: merged, remoteCursor: loaded.cursor, connection }
        const capabilities = await remoteTransport.probe()
        local = { ...local, writeMode: capabilities.writeMode }
        await persist(local)
        schedule()
        await sync()
        return syncStatus()
      }
      const capabilities = await remoteTransport.probe()
      const published = await journal.publishJournal({
        remote: { etag: undefined },
        transport: remoteTransport,
        state: local.state,
        encode: (value, state) => encryptJournal(value, state, key, generation),
        randomId
      })
      await persist({ ...local, connection, writeMode: capabilities.writeMode, remoteCursor: published.cursor, pending: 0, lastSuccess: Date.now() })
      schedule()
      return syncStatus()
    }
    if (method === 'sync.configure') {
      const expected = assertKey()
      const revision = generation
      const assertCurrent = () => assertKey(expected, revision, false)
      const selfhost = params.provider === 'selfhost'
      const bound = selfhost && local.connection?.provider === 'selfhost' ? local.connection : null
      if (selfhost && (!params.masterPassword || (await deriveVaultKeyMaterial(params.masterPassword, header.salt)).sessionKey !== sessionKey)) throw new Error('请输入当前密码库的正确主密码')
      const seed = params.seed === true
      if (seed && params.confirmed !== true) throw new Error('请确认已导出加密备份并迁移到空密码库')
      if (selfhost && !bound && local.connection) {
        if (syncStatus().syncMode === 'paused') throw new Error('请先恢复并完成原密码库同步')
        await sync()
        if (local.pending || core.conflicts(local.state).length) throw new Error('请先完成原密码库同步并处理冲突')
      }
      const connection = await establishConnection(params, expected, revision, bound)
      const previous = local.connection
      let committed = false
      const onStored = () => { committed = true }
      try {
        assertCurrent()
        const same = Boolean(previous && connectionIdentity(connection) === connectionIdentity(previous))
        const remoteTransport = transport(connection, undefined, expected, revision, { cache: {} })
        if (selfhost && same) {
          await remoteTransport.probe()
          await persist({ ...local, connection }, expected, revision, { preserveOutbox: true, onStored })
        } else {
          if (seed && same) throw new Error('请输入不同的空目录')
          const next = await journal.prepareServerChange({
            transport: remoteTransport, state: local.state, seed, randomId, assertCurrent,
            encode: (value, state) => encryptJournal(value, state, expected, revision),
            decrypt: envelope => {
              if (core.stable({...headerFor(envelope), protocol: header.protocol}) !== core.stable(header)) throw new Error('目标密码库密钥不匹配')
              return decryptJournal(envelope, expected, revision)
            },
            cursor: same ? local.remoteCursor : undefined,
            verifySeed: selfhost, allowSeedRetry: selfhost
          })
          let queued = outbox.normalizeOutbox(local.outbox)
          if (!same) {
            queued = { ...queued, entries: [] }
            if (next.needsUpload) queued = await outbox.seedSnapshotOutbox(queued, next.state, local.deviceId, { encryptPayload: encryptOutboxPayload(next.state, expected, revision) })
          }
          await persist({ ...local, state: next.state, connection, writeMode: next.writeMode, remoteCursor: next.cursor,
            outbox: queued, lastSuccess: same ? local.lastSuccess : seed ? Date.now() : 0 },
          expected, revision, { preserveOutbox: !same, onStored })
        }
        remoteCache = {}; error = ''; coordinator.stop(); schedule()
        return syncStatus()
      } finally {
        await revokeSelfhost(requestFor(null, revision, true), committed ? previous : connection).catch(() => {})
      }
    }
    if (method === 'sync.conflicts') {
      return Promise.all(core.conflicts(local.state).map(async conflict => ({ id: conflict.id, fingerprint: core.stable(conflict.entries), fields: maintenance.differences(conflict.entries), versions: await Promise.all(conflict.entries.map(async entry => ({ deleted: !entry.doc, ...(entry.doc ? await view(entry.doc) : {}), clock: entry.clock }))) })))
    }
    if (method === 'sync.conflictDetails') {
      const id = text(params.id, 200)
      const conflict = core.conflicts(local.state).find(item => item.id === id)
      if (!conflict || params.fingerprint !== core.stable(conflict.entries)) throw new Error('冲突版本已变化，请刷新')
      return {
        id: conflict.id,
        fingerprint: params.fingerprint,
        fields: maintenance.differences(conflict.entries),
        versions: await Promise.all(conflict.entries.map(async entry => ({ deleted: !entry.doc, ...(entry.doc ? await view(entry.doc, true) : {}), clock: entry.clock })))
      }
    }
    if (method === 'sync.takeoverEpoch') {
      const expected = assertKey()
      const revision = generation
      if (!hasCredential(local.connection)) throw new Error('请先在同步设置中验证服务器凭据')
      if (local.connection.provider === 'selfhost' && local.pending) throw new Error('本机有未同步的修改，请先导出加密备份并保留本机数据')
      const nextPassword = text(params.newPassword)
      if (!nextPassword) throw new Error('请输入新的密码库主密码')
      const derive = deriveForSalt(nextPassword)
      const remoteTransport = transport(local.connection, local.writeMode, expected, revision, { derive, cache: {} })
      const remote = await remoteTransport.read()
      if (!remote?.envelope) throw new Error('云端同步目录为空，无法接管')
      const nextHeader = headerFor(remote.envelope)
      if (nextHeader.vaultId !== header.vaultId) throw new Error('云端目录属于其他密码库，不能接管')
      const derived = await derive(nextHeader.salt)
      const loaded = await journal.readJournalRemote({
        remote,
        transport: remoteTransport,
        decrypt: envelope => openValue(derived.key, envelope, headerFor(envelope)),
        cursor: null
      })
      const nextState = core.validateState(loaded.state)
      const nextLocal = {
        ...local,
        state: nextState,
        remoteCursor: loaded.cursor,
        outbox: outbox.emptyOutbox(),
        pending: 0,
        lastSuccess: Date.now(),
        snapshots: []
      }
      const storedLocal = credentialStorage && nextLocal.connection
        ? { ...nextLocal, connection: withoutCredential(nextLocal.connection) }
        : nextLocal
      const envelope = await sealValue(derived.key, storedLocal, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
      if (maintenanceHooks?.prepareRekeyHistory) await maintenanceHooks.prepareRekeyHistory({ ...nextHeader, newPassword: nextPassword })
      assertKey(expected, revision, false)
      await storeEnvelope(envelope, nextLocal.connection)
      const saved = (await storage.get('standaloneVault')).standaloneVault
      await openValue(derived.key, saved, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
      assertKey(expected, revision, false)
      key = derived.key
      sessionKey = derived.sessionKey
      local = nextLocal
      header = nextHeader
      remoteCache = {}
      error = ''
      epochTakeoverRequired = false
      clearDocumentIndex()
      expiresAt = autoLockMode === 'time' ? Date.now() + idleTimeoutMs : 0
      scheduleSessionTimer()
      await persistSessionState()
      schedule()
      return { takenOver: true, epoch: nextHeader.epoch, sync: syncStatus() }
    }
    if (method === 'sync.resolve') {
      if (params.fingerprint !== revisionFor(params.id)) throw new Error('冲突版本已变化，请刷新')
      let state = core.resolve(local.state, local.deviceId, params.id, params.index)
      if (params.copyIndex !== undefined) {
        const doc = local.state.records[params.id]?.[params.copyIndex]?.doc
        if (!doc || !params.id.startsWith('account/') || params.copyIndex === params.index) throw new Error('仅账号的其他非删除版本可以另存')
        const copy = { ...core.clone(doc), _id: 'account/' + randomId() }
        state = core.write(state, local.deviceId, copy._id, copy)
      }
      await persist({ ...local, state, pending: local.pending + 1 }); schedule(); return syncStatus()
    }
    if (method === 'groups.list') return getCachedGroups()
    if (method === 'accounts.search') {
      const query = String(params.query || '').toLocaleLowerCase()
      const entries = await getCachedAccountSummaries()
      const matches = query ? entries.filter(entry => entry.searchText.includes(query)) : entries
      return matches.map(({ summary }) => ({
        ...summary,
        groupPath: summary.groupPath.slice(),
        tags: summary.tags.slice()
      }))
    }
    if (method === 'accounts.get') return view(getDoc(params.id), params.includePassword !== false)
    if (method === 'imports.begin') {
      const token = randomId()
      previews.set(token, { kind: 'draft', revision: core.stable(local.state), expiresAt: Date.now() + 600000 })
      return { token }
    }
    if (method === 'imports.classifyBrowserDraft') {
      const preview = previews.get(params.token)
      if (preview?.kind !== 'draft' || preview.expiresAt <= Date.now() || preview.revision !== core.stable(local.state)) throw new Error('导入期间密码库已变化或预览过期，请重新打开导入')
      if (!Array.isArray(params.accounts) || params.accounts.length > 5000) throw new Error('导入草稿格式无效')
      const accounts = params.accounts.map(account => ({ link: text(account.link), username: text(account.username), password: text(account.password) }))
      return planBrowserImport(accounts, await existingImportCredentials(accounts)).rows.map(({ action }) => ({ action }))
    }
    if (method === 'imports.commitDraft') {
      const preview = previews.get(params.token)
      if (preview?.kind !== 'draft' || preview.expiresAt <= Date.now() || preview.revision !== core.stable(local.state)) throw new Error('导入期间密码库已变化或预览过期，请重新打开导入')
      const draft = params.draft
      if (!draft || !Array.isArray(draft.accounts) || draft.accounts.length > 5000 || !Array.isArray(draft.groups) || draft.groups.length > 1000) throw new Error('导入草稿格式无效')
      if (draft.source === 'browser_password') {
        const { rows } = planBrowserImport(draft.accounts, await existingImportCredentials(draft.accounts))
        if (rows.some((row, index) => draft.accounts[index].action !== 'create' || row.action === 'duplicate' ||
          row.action === 'invalid' || (row.action === 'review' && draft.accounts[index].reviewed !== true))) {
          throw new Error('所选记录有重复、无效或未确认的密码，请重新检查预览')
        }
      }
      let state = local.state; let changed = 0
      const groups = documents().filter(doc => doc._id.startsWith('group/'))
      const ensurePath = path => {
        if (!Array.isArray(path) || path.length > 3) throw new Error('分组路径格式无效')
        let parentId = ''
        for (const part of path.length ? path : ['AI 导入']) {
          const name = text(part, 100).trim()
          if (!name) throw new Error('分组名称不能为空')
          let group = groups.find(item => (item.parentId || '') === parentId && item.name === name)
          if (!group) { group = { _id: 'group/' + randomId(), name, parentId }; groups.push(group); state = core.write(state, local.deviceId, group._id, group); changed++ }
          parentId = group._id
        }
        return parentId
      }
      for (const group of draft.groups) ensurePath(group.path)
      const targets = new Set()
      for (const input of draft.accounts) {
        if (!['create', 'update'].includes(input.action)) throw new Error('导入操作格式无效')
        const id = input.action === 'update' ? text(input.targetId, 200) : 'account/' + randomId()
        if (targets.has(id)) throw new Error('同一账号不能重复覆盖')
        targets.add(id)
        const doc = input.action === 'update' ? getDoc(id) : { _id: id, templateType: 'login', createAt: Date.now(), tags: [] }
        if (!id.startsWith('account/') || !isLoginEntry(doc) || (local.state.records[id] || []).length > 1) throw new Error('只能更新无冲突的登录账号')
        doc.tags = Array.isArray(doc.tags) ? normalizeTags(doc.tags) : []
        if (!text(input.title).trim()) throw new Error('账号标题不能为空')
        doc.groupId = ensurePath(input.group_path)
        if (doc.password && await decodeField(doc.password) !== input.password) doc.passwordHistory = [...(doc.passwordHistory || []), { value: doc.password, updateAt: Date.now() }].slice(-10)
        for (const field of ['title', 'username', 'password', 'remark', 'link']) doc[field] = await encodeField(text(input[field], field === 'remark' ? 20000 : 4096))
        if (input.link !== undefined) {
          const normalizedUris = normalizeUrisInput(doc.uris && doc.uris.length ? await decodeUris(doc, '') : [], input.link)
          doc.uris = await Promise.all(normalizedUris.map(async item => ({ uri: await encodeField(text(item.uri, 4096)), match: item.match })))
        }
        doc.updateAt = Date.now()
        state = core.write(state, local.deviceId, id, doc); changed++
      }
      await persist({ ...local, state, pending: local.pending + changed })
      previews.delete(params.token); schedule()
      return { imported: draft.accounts.length }
    }
    if (method === 'imports.previewBrowserCsv') {
      const accounts = readBrowserPasswordCsv(text(params.content, 1024 * 1024)).map(account => ({
        title: account.title || '浏览器导入账号', username: account.username, password: account.password, link: account.link, remark: account.note
      }))
      if (accounts.length > 5000) throw new Error('CSV 记录超过 5000 条')
      const token = randomId(); const expiresAt = Date.now() + 600000
      const plan = planBrowserImport(accounts, await existingImportCredentials(accounts))
      previews.clear(); previews.set(token, { accounts, expiresAt, plan })
      return { token, expiresAt, count: accounts.length, accounts: plan.rows, counts: plan.counts }
    }
    if (method === 'imports.commit') {
      const preview = previews.get(params.token)
      if (!preview || preview.expiresAt <= Date.now()) throw new Error('导入预览已过期，请重新选择 CSV')
      const groupId = text(params.groupId, 200)
      if (!groupId.startsWith('group/')) throw new Error('请选择分组')
      getDoc(groupId)
      const current = planBrowserImport(preview.accounts, await existingImportCredentials(preview.accounts))
      const selected = selectBrowserImports(preview.accounts, preview.plan, current, params.approved)
      if (!selected.length) return { imported: 0, groupId }
      let state = local.state
      for (const account of selected) {
        const doc = { _id: 'account/' + randomId(), templateType: 'login', groupId, tags: [], createAt: Date.now(), updateAt: Date.now() }
        for (const field of ['title', 'username', 'password', 'link', 'remark']) doc[field] = await encodeField(text(account[field], field === 'remark' ? 20000 : 4096))
        if (account.link) doc.uris = [{ uri: doc.link, match: 'domain' }]
        state = core.write(state, local.deviceId, doc._id, doc)
      }
      await persist({ ...local, state, pending: local.pending + selected.length })
      previews.delete(params.token); schedule(); return { imported: selected.length, groupId }
    }
    if (method === 'backup.exportEncrypted') {
      const envelope = await sealSyncEnvelope(assertKey(), local.state, header)
      envelope.recovery = await sealValue(assertKey(), { trash: local.trash || [], snapshots: local.snapshots || [] }, { ...header, app: 'utpm-local-recovery', version: 1 })
      return { fileName: 'utpm-sync-backup-' + Date.now() + '.json', content: JSON.stringify(envelope) }
    }
    if (method === 'backup.importEncrypted' || method === 'backup.preview') {
      const envelope = params.envelope
      const backupHeader = headerFor(envelope)
      if (core.stable({ ...backupHeader, protocol: header.protocol }) !== core.stable(header)) throw new Error('备份属于其他密码库或同步代次')
      const state = await openSyncEnvelope(assertKey(), envelope)
      const recovery = envelope.recovery ? await openValue(assertKey(), envelope.recovery, { ...backupHeader, app: 'utpm-local-recovery', version: 1 }) : { trash: [] }
      if (!Array.isArray(recovery.trash) || recovery.trash.some(item => !item.doc?._id?.startsWith('account/') || typeof item.trashId !== 'string')) throw new Error('备份回收记录格式异常')
      const snapshots = maintenance.mergeSnapshots(local.snapshots, recovery.snapshots)
      const stateRecoveryCount = maintenance.rows(state, 'recovery/').filter(item => item.original._id.startsWith('account/')).length
      if (method === 'backup.preview') return { accounts: core.materialize(state).filter(doc => doc._id.startsWith('account/')).length, trash: recovery.trash.length + stateRecoveryCount, snapshots: snapshots.length }
      const trash = [...new Map([...(local.trash || []), ...recovery.trash].map(item => [item.trashId, item])).values()]
      await persist({ ...local, state: core.merge(local.state, state), trash, snapshots, pending: local.pending + 1 })
      schedule()
      return { imported: Object.keys(state.records).length }
    }
    if (method === 'session.clearLocal') {
      if (params.confirmed !== true) throw new Error('请明确确认删除本机库')
      if (local.pending || core.conflicts(local.state).length) throw new Error('存在待上传修改或同步冲突，请先同步并处理冲突')
      await verifyCurrentBackup(params.backup)
      await lock()
      await storage.remove('standaloneVault')
      if ((await storage.get('standaloneVault')).standaloneVault) throw new Error('本机库删除校验失败，请检查存储权限')
      return { cleared: true }
    }
    if (method === 'maintenance.changePassword') {
      if (params.confirmed !== true) throw new Error('请确认修改主密码操作')
      if (params.confirmedAddress !== undefined && params.confirmedAddress !== (local.connection?.url || '')) throw new Error('请确认当前同步地址及更换代次流程')
      if (typeof params.newPassword !== 'string' || params.newPassword.length < 8 || params.newPassword.length > 4096 || params.newPassword === params.currentPassword) throw new Error('新主密码需为 8 至 4096 个字符且不同于当前密码')
      const expected = assertKey(); const revision = generation
      const currentEnvelope = (await storage.get('standaloneVault')).standaloneVault
      const current = await deriveVaultKey(text(params.currentPassword), header.salt)
      await openValue(current, currentEnvelope, { ...header, app: 'utpm-edge-local', version: 1 })
      if (params.backup) await verifyCurrentBackup(params.backup)

      let workingState = local.state
      let remoteTransport = null
      let currentRemote = null
      let currentManifest = null
      const keepRemote = Boolean(local.connection && params.keepConnection !== false)
      if (keepRemote) {
        if (!hasCredential(local.connection)) throw new Error('请先在同步设置中验证服务器凭据再修改主密码')
        remoteTransport = transport(local.connection, local.writeMode, expected, revision)
        currentRemote = await remoteTransport.read()
        if (currentRemote?.envelope) {
          const remoteHeader = headerFor(currentRemote.envelope)
          if (remoteHeader.vaultId !== header.vaultId) throw new Error('云端目录属于其他密码库，无法继续')
          if (remoteHeader.epoch !== header.epoch) throw new Error('云端同步代次已在其他设备变更，请先输入新主密码接管同步目录')
          const loaded = await journal.readJournalRemote({
            remote: currentRemote,
            transport: remoteTransport,
            decrypt: envelope => decryptJournal(envelope, expected, revision),
            cursor: local.remoteCursor
          })
          workingState = core.merge(workingState, loaded.state)
          currentManifest = loaded.manifest
        }
      } else if (local.connection && local.pending) {
        throw new Error('请先同步后再修改主密码')
      }
      if (core.conflicts(workingState).length) throw new Error('请先处理全部同步冲突后再修改主密码')

      const recoveryBackup = await sealSyncEnvelope(expected, workingState, header)
      recoveryBackup.recovery = await sealValue(expected, { trash: local.trash || [], snapshots: local.snapshots || [] }, { ...header, app: 'utpm-local-recovery', version: 1 })

      const salt = randomId()
      const derived = await deriveVaultKeyMaterial(params.newPassword, salt)
      const nextHeader = { ...header, salt, epoch: randomId(), passwordHash: await bcrypt.hash(params.newPassword, 10) }
      const rewrite = async input => {
        const doc = core.clone(input)
        for (const field of core.FIELDS) if (doc[field]) doc[field] = await encodeField(await decodeField(doc[field]), derived.key)
        for (const item of doc.passwordHistory || []) if (item.value) item.value = await encodeField(await decodeField(item.value), derived.key)
        for (const item of doc.uris || []) if (item?.uri) item.uri = await encodeField(await decodeField(item.uri), derived.key)
        for (const item of doc.customFields || []) {
          if (item?.name) item.name = await encodeField(await decodeField(item.name), derived.key)
          if (item?.value) item.value = await encodeField(await decodeField(item.value), derived.key)
        }
        for (const item of doc.passkeys || []) {
          for (const field of PASSKEY_ENCRYPTED_FIELDS) {
            if (item?.[field]) item[field] = await encodeField(await decodeField(item[field]), derived.key)
          }
        }
        const unknown = Object.fromEntries(Object.entries(doc).filter(([field]) => !core.FIELDS.includes(field) && !['passwordHistory', 'uris', 'customFields', 'passkeys'].includes(field)))
        if (JSON.stringify(unknown).includes('v2:')) throw new Error('条目含有未知加密字段，请使用支持该字段的版本维护主密码')
        return doc
      }
      const trash = []
      for (const item of local.trash || []) trash.push({ ...item, doc: await rewrite(item.doc) })
      const rewriteState = async input => {
        const result = core.clone(input)
        result.epoch = nextHeader.epoch
        for (const [id, entries] of Object.entries(result.records)) for (const entry of entries) {
          if (entry.doc && id.startsWith('account/')) entry.doc = await rewrite(entry.doc)
          if (entry.base) entry.base = await rewrite(entry.base)
          for (const part of entry.parts || []) { if (part.doc) part.doc = await rewrite(part.doc); if (part.base) part.base = await rewrite(part.base) }
          if (entry.doc && id.startsWith('recovery/') && entry.doc.original._id.startsWith('account/')) entry.doc.original = await rewrite(entry.doc.original)
        }
        return core.validateState(result)
      }
      const state = await rewriteState(maintenance.checkpoint(workingState, local.deviceId, nextHeader.epoch))
      const snapshots = []
      for (const item of maintenance.snapshot(local.snapshots, workingState, '主密码维护前', randomId(), Date.now(), { externalBackupVerified: true })) snapshots.push({ ...item, state: await rewriteState(item.state) })

      let syncedToRemote = false
      let archivedRemote = false
      let nextCursor
      if (keepRemote && remoteTransport) {
        if (currentRemote?.envelope) {
          archivedRemote = await remoteTransport.archiveManifest(header.epoch, currentRemote.envelope, currentManifest)
          if (!archivedRemote && local.connection.provider === 'selfhost') throw new Error('旧同步代次未能归档，请先重新同步再修改主密码')
        }
        const published = await journal.publishJournal({
          remote: { etag: currentRemote?.etag },
          transport: local.connection.provider === 'selfhost'
            ? transport(local.connection, local.writeMode, expected, revision, { derive: value => value === nextHeader.salt ? derived : {}, cache: {} })
            : remoteTransport,
          state,
          outboxEntries: [],
          encode: (value, st) => sealValue(derived.key, value, headerFor({ ...nextHeader, protocol: st.protocol })),
          randomId
        })
        if (!published.ok) throw new Error('远端 WebDAV 在写入新代次时发生并发更新，已安全中止（未更改本地主密码）')
        syncedToRemote = true
        nextCursor = published.cursor
      }

      const previousSyncUrl = local.connection?.url || ''
      const peerDevices = maintenance.deviceList(state, local.deviceId).filter(device => !device.current && !device.retired)
      const next = {
        ...local,
        state,
        trash,
        snapshots,
        connection: syncedToRemote ? local.connection : null,
        outbox: outbox.emptyOutbox(),
        pending: 0,
        lastSuccess: syncedToRemote ? Date.now() : 0,
        previousSyncUrl
      }
      if (syncedToRemote && nextCursor) next.remoteCursor = nextCursor
      else delete next.remoteCursor
      const storedNext = credentialStorage && next.connection
        ? { ...next, connection: withoutCredential(next.connection) }
        : next
      const envelope = await sealValue(derived.key, storedNext, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
      if (maintenanceHooks?.prepareRekeyHistory) await maintenanceHooks.prepareRekeyHistory({ ...nextHeader, newPassword: params.newPassword })
      assertKey(expected, revision, false)
      try {
        await storeEnvelope(envelope, next.connection)
        const saved = (await storage.get('standaloneVault')).standaloneVault
        const verified = await openValue(derived.key, saved, { ...nextHeader, app: 'utpm-edge-local', version: 1 })
        if (core.stable(verified) !== core.stable(storedNext)) throw new Error('校验失败')
      } catch (_) {
        await lock()
        throw new Error('维护保存未完成，已锁定。请保留旧加密备份，并重新解锁核对当前版本')
      }
      const previousEpoch = header.epoch
      await lock()
      return {
        changed: true,
        epoch: nextHeader.epoch,
        previousEpoch,
        previousSyncUrl,
        keptConnection: syncedToRemote,
        syncedToRemote,
        archivedRemote,
        devices: peerDevices,
        recoveryBackup,
        reconnectRequired: !syncedToRemote
      }
    }
    if (method === 'migration.importUtools') {
      const inputDocs = params.docs
      if (!Array.isArray(inputDocs) || inputDocs.length > 100000) throw new Error('uTools 备份文档格式异常')
      const currentDocs = documents()
      if (currentDocs.some(doc => doc._id.startsWith('account/')) || currentDocs.some(doc => doc._id.startsWith('group/') && doc._id !== 'group/default')) throw new Error('只有新建后尚未录入数据的密码库才能导入')
      const docs = []
      for (const input of inputDocs) {
        if (!input || typeof input._id !== 'string') continue
        if (input._id.startsWith('group/')) {
          docs.push({ _id: input._id, name: text(input.name, 100), parentId: text(input.parentId, 200), sort: Number(input.sort || 0) })
        } else if (input._id.startsWith('account/')) {
          const type = ENTRY_TYPES.includes(input.templateType) ? input.templateType : entryType(input)
          const doc = { ...core.cleanDoc(input), templateType: type, groupId: text(input.groupId, 200), tags: entryTags(input), createAt: Number(input.createAt || Date.now()), updateAt: Number(input.updateAt || Date.now()) }
          for (const field of core.FIELDS) {
            if (input[field]) doc[field] = await encodeField(text(input[field], field === 'remark' || field === 'content' ? 20000 : 4096))
          }
          if (Array.isArray(input.uris)) {
            const normalizedUris = normalizeUrisInput(input.uris, input.link)
            doc.uris = await Promise.all(normalizedUris.map(async item => ({ uri: await encodeField(text(item.uri, 4096)), match: item.match })))
          }
          if (Array.isArray(input.customFields)) {
            const normalizedFields = normalizeCustomFieldsInput(input.customFields)
            doc.customFields = await Promise.all(normalizedFields.map(async item => ({ name: await encodeField(text(item.name, 200)), value: await encodeField(text(item.value, 4096)), hidden: item.hidden })))
          }
          if (Array.isArray(input.passkeys) && input.passkeys.length) {
            if (!isLoginEntry(doc)) throw new Error('仅登录账号支持通行密钥')
            doc.passkeys = await encodePasskeys(input.passkeys)
          }
          if (input.totpConfig) doc.totpConfig = normalizeTotpConfig(input.totpConfig)
          if (Array.isArray(input.passwordHistory)) {
            doc.passwordHistory = []
            for (const item of input.passwordHistory.slice(-10)) {
              if (item && item.value) doc.passwordHistory.push({ value: await encodeField(text(item.value)), updateAt: Number(item.updateAt || Date.now()) })
            }
          }
          if (input.favorite === true) doc.favorite = true
          docs.push(doc)
        }
      }
      if (!docs.some(doc => doc._id === 'group/default') && !docs.some(doc => doc._id.startsWith('group/'))) docs.unshift({ _id: 'group/default', name: '默认分组', parentId: '' })
      const state = core.createState(header.vaultId, header.epoch, local.deviceId, docs)
      await persist({ ...local, state, pending: local.connection ? local.pending + docs.length : 0 })
      schedule()
      return { imported: docs.filter(doc => doc._id.startsWith('account/')).length }
    }
    const isGroup = method.startsWith('groups.')
    if (!isGroup && !method.startsWith('accounts.')) throw new Error('独立密码库不支持此操作')
    const creating = method.endsWith('.create')
    const id = creating ? (isGroup ? 'group/' : 'account/') + randomId() : params.id
    if (!String(id).startsWith(isGroup ? 'group/' : 'account/')) throw new Error('记录类型不匹配')
    let doc = creating ? { _id: id, createAt: Date.now() } : getDoc(id)
    if (!isGroup && creating) {
      const targetType = Object.prototype.hasOwnProperty.call(params, 'templateType') ? params.templateType : 'login'
      if (!ENTRY_TYPES.includes(targetType)) throw new Error('不支持的条目类型')
      doc.templateType = targetType
    }
    if (!isGroup && !creating && Object.prototype.hasOwnProperty.call(params, 'templateType') && core.stable(params.templateType) !== core.stable(entryType(doc))) throw new Error('不能转换已有条目的类型')
    if (!creating && params.expectedRev !== undefined && params.expectedRev !== revisionFor(id)) throw new Error('数据已变化，请刷新后重试')
    if (method.endsWith('.delete')) {
      if (isGroup && documents().some(item => item.groupId === id || item.parentId === id)) throw new Error('请先移走分组中的账号或子分组')
      if ((local.state.records[id] || []).length > 1) throw new Error('此记录存在同步冲突，请先处理')
      await persist({ ...local, state: core.write(local.state, local.deviceId, id, null), pending: local.pending + 1 })
      schedule(); return { deleted: true, id }
    }
    if (method === 'accounts.markUsed') doc.lastUsedAt = Date.now()
    else if (isGroup) {
      doc.name = text(params.name, 100).trim(); doc.parentId = text(params.parentId, 200)
      if (params.icon !== undefined) doc.icon = text(params.icon, 50).trim()
      if (!doc.name) throw new Error('请输入分组名称')
      if (doc.parentId) {
        if (!doc.parentId.startsWith('group/')) throw new Error('父分组标识无效')
        let parent = getDoc(doc.parentId); const seen = new Set([id])
        while (parent) { if (seen.has(parent._id)) throw new Error('分组不能循环嵌套'); seen.add(parent._id); parent = parent.parentId ? getDoc(parent.parentId) : null }
      }
    } else {
      if (params.groupId !== undefined || creating) { doc.groupId = text(params.groupId, 200); if (!doc.groupId.startsWith('group/')) throw new Error('请选择分组'); getDoc(doc.groupId) }
      if ((creating || params.title !== undefined) && !text(params.title).trim()) throw new Error('请输入账号标题')
      for (const field of core.FIELDS) {
        if (field === 'totp' || field === 'link' || params[field] === undefined) continue
        if (field === 'password' && doc.password && await decodeField(doc.password) !== params.password) {
          doc.passwordHistory = [...(doc.passwordHistory || []), { value: doc.password, updateAt: Date.now() }].slice(-10)
        }
        doc[field] = await encodeField(text(params[field], field === 'remark' || field === 'content' ? 20000 : 4096))
      }
      if (params.totp !== undefined) {
        if (params.totp) {
          const parsed = parseTotpInput(text(params.totp, 1024), params.totpConfig || doc.totpConfig)
          doc.totp = await encodeField(parsed.secret)
          doc.totpConfig = parsed.config
        } else {
          doc.totp = ''
          if (params.totpConfig === undefined) delete doc.totpConfig
          else doc.totpConfig = normalizeTotpConfig(params.totpConfig)
        }
      } else if (params.totpConfig !== undefined) {
        doc.totpConfig = normalizeTotpConfig(params.totpConfig)
      }
      if (params.uris !== undefined) {
        if (!Array.isArray(params.uris) || params.uris.length > 20) throw new Error('网址列表格式无效')
        const normalizedUris = normalizeUrisInput(params.uris, params.link)
        doc.uris = await Promise.all(normalizedUris.map(async item => ({ uri: await encodeField(text(item.uri, 4096)), match: item.match })))
        const primaryLink = params.link !== undefined ? params.link : (normalizedUris[0]?.uri || '')
        doc.link = await encodeField(text(primaryLink, 4096))
      } else if (params.link !== undefined) {
        const encodedLink = await encodeField(text(params.link, 4096))
        doc.link = encodedLink
        const currentUris = await decodeUris(doc, '')
        const normalizedUris = normalizeUrisInput(currentUris.length ? [{ ...currentUris[0], uri: params.link }, ...currentUris.slice(1)] : [], params.link)
        doc.uris = await Promise.all(normalizedUris.map(async item => ({ uri: await encodeField(text(item.uri, 4096)), match: item.match })))
      }
      if (params.customFields !== undefined) {
        if (!Array.isArray(params.customFields) || params.customFields.length > 50) throw new Error('自定义字段格式无效')
        const normalizedFields = normalizeCustomFieldsInput(params.customFields)
        doc.customFields = await Promise.all(normalizedFields.map(async item => ({
          name: await encodeField(text(item.name, 200)),
          value: await encodeField(text(item.value, 4096)),
          hidden: item.hidden
        })))
      }
      if (params.passkeys !== undefined) {
        if (!Array.isArray(params.passkeys) || params.passkeys.length > 50) throw new Error('通行密钥格式无效')
        if (params.passkeys.length) {
          if (!isLoginEntry(doc)) throw new Error('仅登录账号支持通行密钥')
          doc.passkeys = await encodePasskeys(params.passkeys, key, doc.passkeys)
        } else {
          delete doc.passkeys
        }
      }
      if (params.favorite !== undefined) doc.favorite = params.favorite === true
      if (params.tags !== undefined) {
        if (!Array.isArray(params.tags) || params.tags.some(tag => typeof tag !== 'string') || params.tags.length > 100) throw new Error('标签格式无效')
        doc.tags = normalizeTags(params.tags)
      } else if (!Array.isArray(doc.tags)) {
        doc.tags = []
      }
      delete doc.tagsVersion
      doc.updateAt = Date.now()
    }
    await writeDoc(id, doc)
    return view(doc, !isGroup && method !== 'accounts.markUsed')
  }
  return {
    wake: () => coordinator.wake(),
    coordinator,
    connect: params => queue(() => connect(params)),
    createLocal: password => queue(() => createLocal(password)),
    lock,
    lockOnImmediate,
    lockOnSystemLock,
    setAutoLockPolicy,
    restoreSession,
    heartbeat: () => {
      const session = status()
      const sync = runtime.status()
      return {
        session,
        sync: {
          ...sync,
          enabled: Boolean(local?.connection),
          syncMode: local?.syncMode === 'paused' || local?.syncMode === 'pull-only' ? local.syncMode : 'bidirectional',
          requiresCredentials: syncStatus().requiresCredentials,
          provider: syncStatus().provider,
          busy: syncing,
          pending: local?.pending || 0,
          lastSuccess: local?.lastSuccess || 0,
          localRevision: local?.managementRevision || 0,
          error,
          epochTakeoverRequired,
          url: local?.connection?.url || ''
        }
      }
    },
    call: (method, params = {}) => {
    if (method === 'session.lock') return lock()
    if (method === 'session.status') return Promise.resolve(status())
    if (method === 'sync.wake') return coordinator.wake().then(syncStatus)
    if (method === 'sync.pause') return queue(() => setSyncMode('paused'))
    if (method === 'sync.resume') return queue(() => setSyncMode('bidirectional'))
    if (method === 'sync.setMode') return queue(async () => setSyncMode(params.mode))
    if (method === 'sync.status') return Promise.resolve(coordinator.getStatus())
    return queue(async () => {
      if (method === 'session.unlock') return unlock(params.password)
      const expected = key; const revision = generation
      const result = await rpc(method, params)
      if ((method === 'session.clearLocal' && result?.cleared) || (method === 'maintenance.changePassword' && result?.changed)) return result
      if (method === 'sync.takeoverEpoch' && result?.takenOver) {
        assertKey(key, revision, false)
        return result
      }
      assertKey(expected, revision, false)
      if (touchesSession(method, params)) await persistSessionState()
      return result
    })
  } }
}
