'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const core = require('./mobile-sync-core')
const { PASSKEY_ENCRYPTED_FIELDS } = require('./entry-policy')
const { createTransport } = require('./mobile-sync-transport')
const { MAX_WIRE_BYTES, connectionIdentity, loginSelfhost, revokeSelfhost, createSelfhostTransport, createWebCryptoCodec } = require('./selfhost-sync')
const { createSyncRuntime, syncError, classifyError } = require('./mobile-sync-runtime')
const { createSyncCoordinator, runSyncCoordinator, syncDiagnostics } = require('./mobile-sync-coordinator')
const outbox = require('./mobile-sync-outbox')
const journal = require('./mobile-sync-journal')
const maintenance = require('./mobile-sync-maintenance')
const { createPairing } = require('./mobile-pairing')
const { getDesktopDeviceName, primeDesktopHardwareModel } = require('./preload/device-info')

const sealPayload = (value, keyIV, header) => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyIV.keyV2, 'hex'), iv)
  cipher.setAAD(Buffer.from(core.stable(header)))
  const content = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return { ...header, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: content.toString('hex') }
}
const openPayload = (envelope, keyIV, header) => {
  if (!/^[0-9a-f]{24}$/i.test(envelope.iv || '') || !/^[0-9a-f]{32}$/i.test(envelope.tag || '') || !/^(?:[0-9a-f]{2})+$/i.test(envelope.ciphertext || '') || envelope.ciphertext.length > 64 * 1024 * 1024) throw new Error('同步密文格式异常')
  try {
    const cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyIV.keyV2, 'hex'), Buffer.from(envelope.iv, 'hex'))
    cipher.setAAD(Buffer.from(core.stable(header))); cipher.setAuthTag(Buffer.from(envelope.tag, 'hex'))
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(envelope.ciphertext, 'hex')), cipher.final()]).toString('utf8'))
  } catch (_) { throw new Error('同步数据认证失败，未应用任何更改') }
}

const seal = (state, keyIV, config, passwordHash) => {
  core.validateState(state)
  const header = { app: 'utpm-mobile-sync', protocol: state.protocol, vaultId: state.vaultId, epoch: state.epoch, salt: config.salt, passwordHash }
  core.envelopeHeader(header)
  return sealPayload(state, keyIV, header)
}
const open = (envelope, keyIV, config, passwordHash) => {
  const header = core.envelopeHeader(envelope)
  if (header.salt !== config.salt || header.passwordHash !== passwordHash) throw new Error('密码库密钥配置已变化，请重新连接')
  const state = openPayload(envelope, keyIV, header)
  core.validateState(state)
  if (state.vaultId !== header.vaultId || state.epoch !== header.epoch || state.protocol !== header.protocol) throw new Error('同步文件标识不一致')
  return state
}

// Compare all account data in memory; authenticated plaintext never enters the sync state.
function equivalentAccount (entries, keyIV) {
  if (!keyIV?.keyV2 || entries.length < 2 || entries.some(entry => !entry.doc || !entry.doc._id.startsWith('account/'))) return null
  const decrypt = value => {
    const parts = value.split(':')
    if (parts.length !== 4 || parts[0] !== 'v2') throw new Error('invalid ciphertext')
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyIV.keyV2, 'hex'), Buffer.from(parts[1], 'hex'))
    decipher.setAuthTag(Buffer.from(parts[2], 'hex'))
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8')
  }
  try {
    const normalize = doc => {
      const value = core.cleanDoc(doc)
      for (const field of ['updateAt', 'lastUsedAt']) {
        if (value[field] !== undefined && (typeof value[field] !== 'number' || !Number.isFinite(value[field]))) throw new Error('invalid timestamp')
        delete value[field]
      }
      for (const field of core.FIELDS) {
        if (value[field] === '') delete value[field]
        else if (value[field] !== undefined && value[field] !== null) value[field] = decrypt(value[field])
      }
      if (Array.isArray(value.passwordHistory)) value.passwordHistory = value.passwordHistory.map(item => ({ ...item, ...(item.value ? { value: decrypt(item.value) } : {}) }))
      if (Array.isArray(value.uris)) value.uris = value.uris.map(item => ({ ...item, uri: item.uri ? decrypt(item.uri) : '' }))
      if (Array.isArray(value.customFields)) value.customFields = value.customFields.map(item => ({ ...item, name: item.name ? decrypt(item.name) : '', value: item.value ? decrypt(item.value) : '' }))
      if (Array.isArray(value.passkeys)) {
        value.passkeys = value.passkeys.map(item => {
          const next = { ...item }
          for (const field of PASSKEY_ENCRYPTED_FIELDS) {
            if (next[field]) next[field] = decrypt(next[field])
          }
          return next
        })
      }
      return core.stable(value)
    }
    const first = normalize(entries[0].doc)
    if (entries.some(entry => normalize(entry.doc) !== first)) return null
    const result = core.cleanDoc(entries[0].doc)
    for (const field of ['updateAt', 'lastUsedAt']) {
      const values = entries.map(entry => entry.doc[field]).filter(value => value !== undefined)
      if (values.length) result[field] = Math.max(...values)
    }
    return result
  } catch (_) { return null }
}

function createDesktopSync ({ db, getKey, getSnapshotKey = getKey, getConfig, getHash, deriveKey = (passphrase, salt) => ({ version: 2, keyV2: crypto.scryptSync(String(passphrase || ''), Buffer.from(salt, 'hex'), 32).toString('hex') }), verifyPassword, adoptCredentials, storageDirectory, settings, onChanged = () => {}, beforeSync = () => {} }) {
  primeDesktopHardwareModel()
  const randomId = () => crypto.randomBytes(16).toString('hex')
  let memory = null
  let lastSavedBindingJson = ''
  const openedSnapshotCache = new Map()
  const snapshotCacheKey = (row, key) => key?.keyV2 && row?.envelope?.iv && row?.envelope?.tag
    ? `${key.keyV2}:${row.id || ''}:${row.envelope.iv}:${row.envelope.tag}`
    : ''
  const cacheOpenedSnapshot = (row, key, state) => {
    const cacheKey = snapshotCacheKey(row, key)
    if (!cacheKey || !state) return
    if (openedSnapshotCache.size >= 24) openedSnapshotCache.clear()
    openedSnapshotCache.set(cacheKey, state)
  }
  const statePath = storageDirectory ? path.join(storageDirectory, 'mobile-sync-state.json') : null
  const stateBackupPath = statePath ? statePath + '.bak' : null
  const journalPath = storageDirectory ? path.join(storageDirectory, 'mobile-sync-journal.json') : null
  const readFile = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  const writeFile = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    if (file === statePath && stateBackupPath && fs.existsSync(file)) {
      try { fs.copyFileSync(file, stateBackupPath) } catch (_) {}
    }
    fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
  }
  let deviceId = settings.getItem('mobile-sync-device')
  if (!deviceId) { deviceId = randomId(); settings.setItem('mobile-sync-device', deviceId) }
  let busy = false
  let suppressed = false
  let cancelGeneration = 0
  let status = { enabled: false, busy: false, pending: 0, conflicts: 0, lastSuccess: 0, error: '' }
  let remoteCache = {}
  const currentDocs = () => db.allDocs().filter(doc => core.isBusinessRecord(doc._id)).map(core.cleanDoc)
  const localSeedState = (previous, docs = currentDocs()) => {
    if (previous?.state) return core.reconcile(previous.state, deviceId, docs)
    const salt = getConfig()?.salt
    if (!salt) throw new Error('请先建立本机密码库')
    const id = label => crypto.createHash('sha256').update(`moxia-selfhost:${label}:${salt}`).digest('hex').slice(0, 32)
    return core.createState(id('vault'), id('epoch'), deviceId, docs)
  }
  const resolveEquivalent = (state, key) => {
    let next = state
    for (const conflict of core.conflicts(state)) {
      const doc = equivalentAccount(conflict.entries, key)
      if (doc) next = core.write(next, deviceId, conflict.id, doc)
    }
    return next
  }
  const load = () => {
    if (!memory && statePath) {
      try {
        memory = readFile(statePath)
      } catch (_) {
        memory = null
      }
      if (!memory && stateBackupPath && fs.existsSync(stateBackupPath)) {
        try {
          const recovered = readFile(stateBackupPath)
          if (recovered?.state) {
            writeFile(statePath, recovered)
            memory = recovered
          }
        } catch (_) {}
      }
    }
    return memory
  }
  const readRememberedBinding = () => {
    try {
      const parsed = JSON.parse(settings.getItem('mobile-sync-binding') || 'null')
      return parsed && typeof parsed.url === 'string' && parsed.url ? parsed : null
    } catch (_) { return null }
  }
  const requireSnapshotKey = () => {
    const key = getSnapshotKey()
    if (!key?.keyV2) throw new Error('本地同步快照已锁定，请重新解锁密码库后保存')
    return key
  }
  const snapshotHistory = local => {
    const key = (local?.snapshots || []).some(row => !row.state) ? requireSnapshotKey() : null
    const config = key ? getConfig() : null
    const hash = key ? getHash() : null
    return (local?.snapshots || []).map(row => {
      if (row.state) return row
      const cached = openedSnapshotCache.get(snapshotCacheKey(row, key))
      if (cached) return { ...row, state: cached }
      const state = open(row.envelope, key, config, hash)
      cacheOpenedSnapshot(row, key, state)
      return { ...row, state }
    })
  }
  const save = value => {
    if (value?.state && memory?.state && (value.state.vaultId !== memory.state.vaultId || value.state.epoch !== memory.state.epoch)) {
      const { remoteCursor, outboxEnvelope, ...fresh } = value
      value = { ...fresh, pending: 0 }
    }
    if (value?.outboxEnvelope && value.state && (value.outboxEnvelope.vaultId !== value.state.vaultId || value.outboxEnvelope.epoch !== value.state.epoch || value.outboxEnvelope.deviceId !== deviceId)) {
      const { outboxEnvelope, ...fresh } = value
      value = { ...fresh, pending: 0 }
    }
    const needsSeal = (value?.snapshots || []).some(row => !row.envelope)
    const snapshotKey = needsSeal ? requireSnapshotKey() : null
    const snapshotConfig = snapshotKey ? getConfig() : null
    const snapshotHash = snapshotKey ? getHash() : null
    const next = value ? { ...value, snapshots: (value.snapshots || []).map(row => {
      const { state, ...meta } = row
      const envelope = row.envelope || seal(state, snapshotKey, snapshotConfig, snapshotHash)
      const savedRow = {
        ...meta,
        ...(state ? { accounts: maintenance.stats(state).accounts, epoch: state.epoch } : {}),
        envelope
      }
      if (state && snapshotKey) cacheOpenedSnapshot(savedRow, snapshotKey, state)
      return savedRow
    }) } : value
    if (statePath) writeFile(statePath, next)
    memory = next ? {
      ...core.clone({ ...next, snapshots: [] }),
      snapshots: (next.snapshots || []).map(row => ({ ...row }))
    } : next
    if (next?.url) {
      try {
        const bindingJson = JSON.stringify({
          provider: next.provider || 'webdav',
          url: next.url,
          username: next.username || readCredentials().username || '',
          allowHttp: Boolean(next.allowHttp)
        })
        if (bindingJson !== lastSavedBindingJson) {
          settings.setItem('mobile-sync-binding', bindingJson)
          lastSavedBindingJson = bindingJson
        }
      } catch (_) {}
    }
  }
  const outboxHeader = state => ({ app: 'utpm-sync-outbox', version: 1, vaultId: state.vaultId, epoch: state.epoch, deviceId })
  const outboxEntryHeader = (state, metadata) => ({ app: 'utpm-sync-outbox-entry', version: 1, vaultId: state.vaultId, epoch: state.epoch, deviceId, counter: metadata.counter, recordId: metadata.recordId, operation: metadata.operation })
  const readOutbox = local => local?.outboxEnvelope
    ? outbox.normalizeOutbox(openPayload(local.outboxEnvelope, requireSnapshotKey(), outboxHeader(local.state)))
    : outbox.emptyOutbox()
  const sealOutbox = (local, queue) => sealPayload(queue, requireSnapshotKey(), outboxHeader(local.state))
  const encodeJournal = (value, state, key = getKey()) => {
    if (!key?.keyV2) throw new Error('请先解锁密码库再执行增量同步')
    const config = getConfig()
    const header = {app: 'utpm-mobile-sync', protocol: state.protocol, vaultId: state.vaultId, epoch: state.epoch, salt: config.salt, passwordHash: getHash()}
    core.envelopeHeader(header)
    return sealPayload(value, key, header)
  }
  const decodeJournal = (envelope, key = getKey(), expectedConfig = getConfig(), expectedHash = getHash()) => {
    if (!key?.keyV2) throw new Error('请先解锁密码库再读取增量同步数据')
    const header = core.envelopeHeader(envelope)
    if (header.salt !== expectedConfig.salt || header.passwordHash !== expectedHash) throw new Error('密码库密钥配置已变化，请重新连接')
    return openPayload(envelope, key, header)
  }
  const attachOutbox = (previous, next) => {
    if (!next?.state) return next
    if (previous?.state && (previous.state.vaultId !== next.state.vaultId || previous.state.epoch !== next.state.epoch)) {
      const { outboxEnvelope, ...fresh } = next
      return { ...fresh, pending: 0 }
    }
    const key = getKey()
    if (!key) {
      const deferred = previous?.enabled && previous?.state && core.stable(previous.state) !== core.stable(next.state)
      return deferred ? { ...next, outboxDeferred: true } : next
    }
    let queue = readOutbox(previous)
    let changed = false
    if (previous?.outboxDeferred) {
      queue = outbox.seedSnapshotOutboxSync(queue, next.state, deviceId, {
        encryptPayload: (payload, metadata) => sealPayload(payload, key, outboxEntryHeader(next.state, metadata))
      })
      changed = true
    }
    if (!previous?.outboxEnvelope && (previous?.pending || 0) > 0 && previous.state) {
      queue = outbox.seedSnapshotOutboxSync(queue, previous.state, deviceId, {
        encryptPayload: (payload, metadata) => sealPayload(payload, key, outboxEntryHeader(previous.state, metadata))
      })
      changed = true
    }
    const changes = outbox.collectLocalChanges(previous?.state, next.state, deviceId)
    if (changes.length) {
      queue = outbox.appendOutboxSync(queue, changes, {
        deviceId,
        encryptPayload: (payload, metadata) => sealPayload(payload, key, outboxEntryHeader(next.state, metadata))
      })
      changed = true
    }
    const { outboxDeferred, ...savedNext } = next
    if (!changed) return previous?.outboxEnvelope
      ? { ...savedNext, outboxEnvelope: previous.outboxEnvelope, pending: queue.entries.length }
      : savedNext
    return { ...savedNext, outboxEnvelope: sealOutbox(savedNext, queue), pending: queue.entries.length }
  }
  const assertResult = result => {
    if (!result || result.error || result.ok === false) {
      const error = new Error(result?.name === 'conflict' ? '账号版本已变化' : '同步本地写入失败')
      if (result?.name === 'conflict') error.name = 'conflict'
      throw error
    }
  }
  const replace = docs => {
    const desired = new Map(docs.map(doc => [doc._id, doc]))
    db.allDocs().filter(doc => core.isRecord(doc._id)).forEach(doc => {
      if (!desired.has(doc._id)) assertResult(db.remove(doc))
    })
    docs.forEach(doc => {
      const existing = db.get(doc._id)
      if (!existing || core.stable(core.cleanDoc(existing)) !== core.stable(doc)) assertResult(db.put({ ...doc, ...(existing ? { _rev: existing._rev } : {}) }))
    })
  }
  const recover = () => {
    if (!journalPath) return
    const journal = readFile(journalPath)
    if (!journal) return
    suppressed = true
    try { replace(journal.docs); save(journal.previous); fs.unlinkSync(journalPath) } finally { suppressed = false }
  }
  const transaction = (next, docs, operation, preserveOutbox = false, skipDbSync = false, preloadedDocs = null) => {
    const previous = load()
    const original = skipDbSync ? null : (preloadedDocs || currentDocs())
    if (previous?.state && (previous.state !== next.state) && core.stable(previous.state) !== core.stable(next.state)) {
      next = {
        ...next,
        managementRevision: (previous.managementRevision || 0) + 1,
        snapshots: maintenance.changed(previous.state, next.state)
          ? maintenance.snapshot(snapshotHistory(next), previous.state, '修改或同步前', randomId(), Date.now(), { nextState: next.state })
          : next.snapshots || previous.snapshots
      }
    }
    if (!preserveOutbox) next = attachOutbox(previous, next)
    if (journalPath && !skipDbSync) writeFile(journalPath, { previous, docs: original })
    suppressed = true
    try {
      const result = skipDbSync ? null : (operation ? operation() : replace(docs))
      if (!skipDbSync && operation) Array.isArray(result) ? result.forEach(assertResult) : assertResult(result)
      save(next)
      if (journalPath && !skipDbSync && fs.existsSync(journalPath)) fs.unlinkSync(journalPath)
      return result
    } catch (error) {
      if (!skipDbSync) replace(original)
      save(previous)
      if (journalPath && !skipDbSync && fs.existsSync(journalPath)) fs.unlinkSync(journalPath)
      throw error
    } finally { suppressed = false }
  }
  const getStatus = () => {
    const local = load()
    const rememberedConnection = !local ? readRememberedBinding() : null
    return { ...status, ...runtime.status(), ...syncDiagnostics({ state: local?.state, deviceId, writeMode: local?.writeMode, maintenance }), url: local?.url || '', provider: local?.provider || 'webdav', username: local?.username || '', rememberedConnection, hasHistory: Boolean(local), maintenanceRequired: Boolean(local?.maintenanceRequiresNewDirectory), enabled: Boolean(local?.enabled), syncMode: local?.syncMode === 'paused' || local?.syncMode === 'pull-only' ? local.syncMode : 'bidirectional', warning: local?.maintenanceRequiresNewDirectory ? '主密码已维护，请使用新的空同步目标并重新连接其他设备。' : local?.writeMode === 'lock' ? '兼容模式：服务不支持条件写入，上传使用独占锁串行执行，锁被占用时需重试。所有设备请更新至支持兼容模式的版本。' : '', busy, pending: local?.pending || 0, conflicts: local ? core.conflicts(local.state).length : 0, lastSuccess: local?.lastSuccess || 0 }
  }
  const track = (method, input) => {
    const local = load()
    const inputs = Array.isArray(input) ? input : [input]
    if (suppressed || !local?.enabled || !inputs.some(doc => core.isRecord(doc._id))) return db[method](input)
    try {
      const docs = currentDocs()
      let next = core.reconcile(local.state, deviceId, docs)
      inputs.filter(doc => core.isRecord(doc._id)).forEach(doc => {
        if ((next.records[doc._id] || []).length > 1) throw new Error('此记录存在同步冲突，请先处理')
        next = core.write(next, deviceId, doc._id, method === 'remove' ? null : doc)
      })
      const result = transaction({ ...local, state: next, pending: (local.pending || 0) + 1 }, null, () => db[method](input), false, false, docs)
      schedule()
      return result
    } catch (error) {
      status.error = error.message
      const failure = { error: true, message: error.message, ...(error.name === 'conflict' ? { name: 'conflict' } : {}) }
      return Array.isArray(input) ? input.map(() => failure) : failure
    }
  }
  const trackedDb = { get: (...args) => db.get(...args), allDocs: (...args) => db.allDocs(...args), put: doc => track('put', doc), remove: doc => track('remove', doc), bulkDocs: docs => track('bulkDocs', docs) }
  const request = (credentials, selfhost = false) => (method, url, headers, body) => new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const transport = require(parsed.protocol === 'https:' ? 'https' : 'http')
    // Use options + callback: browser URL objects and host Node overloads differ.
    const req = transport.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: parsed.port || undefined,
      path: parsed.pathname + parsed.search,
      method,
      headers: { ...(credentials ? { Authorization: 'Basic ' + Buffer.from(credentials.username + ':' + credentials.password).toString('base64') } : {}), ...headers, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' }
    }, res => {
      let size = 0
      const chunks = []
      res.on('data', chunk => { size += chunk.length; if (size > (selfhost ? MAX_WIRE_BYTES : 32 * 1024 * 1024)) req.destroy(new Error('同步文件过大')); else chunks.push(chunk) })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
      res.on('error', () => reject(new Error('同步连接中断')))
    })
    req.setTimeout(20000, () => req.destroy(new Error('同步连接超时')))
    const deadline = setTimeout(() => req.destroy(new Error('同步连接超时')), 25000)
    deadline.unref?.()
    req.once('close', () => clearTimeout(deadline))
    req.on('error', error => reject(syncError(/CERT|TLS/.test(error.code || '') ? 'SYNC_TLS' : 'SYNC_NETWORK', `无法连接 ${selfhost ? '自建服务器' : 'WebDAV'}，请检查网络与证书`)))
    req.end(body)
  })
  const readCredentials = () => JSON.parse(settings.getItem('mobile-sync-credentials') || '{}')
  const webdavBinding = { provider: undefined, accountId: undefined, username: undefined }
  const selfhostTransport = (connection, cache, masterPassword) => {
    let salt; let initialKey
    const codec = createWebCryptoCodec(crypto.webcrypto, meta => {
      if (!masterPassword) return meta.salt === getConfig()?.salt ? getKey()?.keyV2 : null
      if (salt !== meta.salt) { salt = meta.salt; initialKey = deriveKey(masterPassword, salt).keyV2 }
      return initialKey
    })
    return createSelfhostTransport(request(null, true), connection, codec, cache)
  }
  const transportFor = local => {
    const credentials = local.credentials || readCredentials()
    if (local.provider === 'selfhost') {
      if (credentials.accountId !== local.accountId || credentials.url !== local.url) throw syncError('SYNC_AUTH', '请重新登录自建服务器')
      return selfhostTransport(credentials, remoteCache)
    }
    return createTransport(request(credentials), core.syncUrl(local.url, local.allowHttp), randomId, { writeMode: local.writeMode, cache: remoteCache })
  }
  const assertSession = (key, generation) => { if (generation !== cancelGeneration || getKey()?.keyV2 !== key.keyV2) throw new Error('密码库已锁定，同步已暂停') }
  const sameBusinessDocs = (a, b) => {
    if (a.length !== b.length) return false
    const byId = new Map(a.map(doc => [doc._id, doc]))
    for (let i = 0; i < b.length; i++) {
      const prev = byId.get(b[i]._id)
      if (!prev || core.stable(prev) !== core.stable(b[i])) return false
    }
    return true
  }
  const sync = async (options = {}) => {
    if (load()?.syncMode === 'paused') return getStatus()
    if (options.automatic && load()?.enabled && getKey()) runtime.start()
    if (options.automatic && (runtime.status().phase === 'attention' || runtime.status().retryAt > Date.now())) return getStatus()
    if (options.automatic && !load()?.pending && Date.now() - runtime.status().lastCheck < 2000) return getStatus()
    const local = load()
    if (!local?.enabled || busy) return getStatus()
    const key = getKey()
    if (!key) return getStatus()
    const generation = cancelGeneration
    busy = true; status.error = ''
    try {
      const transport = transportFor(local)
      return await runSyncCoordinator({
        runtime,
        readRemote: async () => {
          const remote = await transport.read()
          return journal.readJournalRemote({remote, transport, decrypt: envelope => decodeJournal(envelope, key), cursor: load()?.remoteCursor})
        },
        mergeRemote: async remote => {
          assertSession(key, generation)
          if (!remote) throw new Error('云端同步文件已删除，请在电脑重新初始化同步')
          beforeSync()
          const current = load()
          const prevDocs = currentDocs()
          const state = core.reconcile(current.state, deviceId, prevDocs)
          const remoteState = remote.state
          if (remoteState.protocol < state.protocol) throw syncError('SYNC_GENERATION_CHANGED', '云端协议已回退，请保留本机数据并核对备份')
          const merged = maintenance.recordSyncCursor(resolveEquivalent(core.merge(state, remoteState), key), remoteState, deviceId, getDesktopDeviceName('uTools'), getStatus().syncMode, undefined, { platform: 'uTools' })
          const nextDocs = core.materialize(merged)
          const docsChanged = !sameBusinessDocs(prevDocs, nextDocs)
          // Persist merged versions before network I/O, so local edits can build on them.
          transaction({ ...current, state: merged, pending: current.pending || 0 }, nextDocs, null, false, !docsChanged, prevDocs)
          if (docsChanged) onChanged()
          const saved = load()
          const queued = readOutbox(saved)
          return { merged, remoteState, remoteJournal: remote, changed: queued.entries.length > 0, outboxIds: queued.entries.map(entry => entry.id), outboxEntries: queued.entries }
        },
        writeRemote: async (prepared, remote) => {
          const published = await journal.publishJournal({remote, transport, state: prepared.merged, outboxEntries: prepared.outboxEntries, encode: (value, state) => encodeJournal(value, state, key), randomId})
          if (published.ok) prepared.remoteCursor = published.cursor
          return published.ok
        },
        getWriteMode: () => transport.getCapabilities().writeMode,
        assertCurrent: () => assertSession(key, generation),
        getSyncMode: () => getStatus().syncMode,
        invalidateRemoteCache: () => transport.invalidateCache?.(),
        commit: (prepared, remote, context) => {
          const latest = load()
          const queued = readOutbox(latest)
          const remaining = context.uploaded ? outbox.acknowledgeOutbox(queued, prepared.outboxIds) : queued
          const unchanged = core.stable(latest.state) === core.stable(prepared.merged)
          save({ ...latest, outboxEnvelope: sealOutbox(latest, remaining), remoteCursor: prepared.remoteCursor || remote.cursor || latest.remoteCursor, pending: remaining.entries.length, lastSuccess: Date.now() })
          if (context.mode === 'bidirectional' && (!unchanged || remaining.entries.length)) schedule()
          return getStatus()
        },
        onFailure: error => {
          if (generation !== cancelGeneration) return false
          remoteCache = {}
          status.error = error.message
          if (classifyError(error).retry) {
            const latest = load()
            const queued = readOutbox(latest)
            const retried = outbox.retryOutbox(queued, queued.entries.map(entry => entry.id))
            if (retried.entries.length) save({ ...latest, outboxEnvelope: sealOutbox(latest, retried), pending: retried.entries.length })
          }
          return true
        }
      })
    } finally { busy = false }
  }
  const runtime = createSyncRuntime({ run: () => sync({ automatic: true }), enabled: () => Boolean(load()?.enabled && getKey() && load()?.syncMode !== 'paused') })
  const setSyncMode = mode => {
    if (!['bidirectional', 'pull-only', 'paused'].includes(mode)) throw new Error('同步模式无效')
    const local = load()
    if (!local) throw new Error('同步尚未初始化')
    if (!getKey()) throw new Error('请先解锁密码库再修改同步模式')
    save({ ...local, syncMode: mode })
    if (mode === 'paused') runtime.pause()
    else { runtime.resume(); coordinator.schedule() }
    return getStatus()
  }
  const schedule = () => coordinator.schedule()
  const enable = async ({ url, username = '', password = '', allowHttp = false, reset = false }) => {
    if (busy) throw new Error('请等待当前同步结束')
    const key = getKey()
    if (!key) throw new Error('请先使用主密码解锁')
    recover()
    const generation = cancelGeneration
    const credentials = { username, password }
    const local = { url, credentials, allowHttp }
    busy = true
    try {
      const transport = transportFor(local)
      const capabilities = await transport.probe(); assertSession(key, generation)
      const remote = await transport.read(); assertSession(key, generation)
      const previous = load()
      if (previous?.enabled) throw new Error('请先停用当前同步')
      if (previous?.maintenanceRequiresNewDirectory && (remote || core.syncUrl(url, allowHttp) === core.syncUrl(previous.url, previous.allowHttp))) throw new Error('主密码维护后请使用新的空 WebDAV 目录，再让其他设备重新连接')
      if (remote && !reset) {
        if (!previous?.state || previous.provider === 'selfhost') throw new Error('目录已有密码库；请先导入此密码库或明确确认重新建立同步')
        const remoteData = await journal.readJournalRemote({remote, transport, decrypt: envelope => decodeJournal(envelope, key), cursor: previous.remoteCursor})
        const remoteHeader = core.envelopeHeader(remote.envelope)
        if (remoteHeader.vaultId !== previous.state.vaultId || remoteHeader.epoch !== previous.state.epoch) throw new Error('目标不是此密码库的当前同步代次；未覆盖任何数据')
        if (remoteData.state.protocol < previous.state.protocol) throw new Error('云端协议已回退，请保留本机数据并核对备份')
        const localState = core.reconcile(previous.state, deviceId, currentDocs())
        const merged = maintenance.recordSyncCursor(core.merge(localState, remoteData.state), remoteData.state, deviceId, getDesktopDeviceName('uTools'), previous.syncMode || 'bidirectional', undefined, { platform: 'uTools' })
        transaction({...previous, state: merged, remoteCursor: remoteData.cursor, pending: previous.pending || 0}, core.materialize(merged))
        const connected = {...load(), enabled: true, url, allowHttp, writeMode: capabilities.writeMode, remoteCursor: remoteData.cursor, lastSuccess: previous.lastSuccess || 0}
        settings.setItem('mobile-sync-credentials', JSON.stringify(credentials))
        save(connected)
        assertSession(key, generation)
        remoteCache = {}
        onChanged()
        schedule()
        return getStatus()
      }
      const state = previous?.state ? maintenance.checkpoint({ ...previous.state, records: core.reconcile(previous.state, deviceId, currentDocs()).records }, deviceId, randomId()) : core.createState(randomId(), randomId(), deviceId, currentDocs())
      const snapshots = previous?.state && previous.state.epoch !== state.epoch ? maintenance.snapshot(snapshotHistory(previous), previous.state, '重建代次前', randomId(), Date.now(), { nextState: state }) : previous?.snapshots
      const published = await journal.publishJournal({remote: {etag: remote?.etag}, transport, state, encode: (value, nextState) => encodeJournal(value, nextState, key), randomId})
      if (!published.ok) throw new Error('云端版本已变化，请重试初始化')
      assertSession(key, generation)
      // Credentials are written to encrypted settings, never to this local state file.
      settings.setItem('mobile-sync-credentials', JSON.stringify(credentials))
      save({ ...previous, ...webdavBinding, snapshots, maintenanceRequiresNewDirectory: false, enabled: true, url, allowHttp, writeMode: capabilities.writeMode, state, remoteCursor: published.cursor, pending: 0, lastSuccess: Date.now() })
      remoteCache = {}; schedule()
      return getStatus()
    } finally { busy = false }
  }
  // Merge local DB items back into a fetched remote state when local sync state was lost.
  const mergeRemoteAndLocalState = ({ remoteState, localDocs, key }) => {
    let merged = core.clone(remoteState)
    let nextCounter = 0
    for (const entries of Object.values(merged.records)) {
      for (const entry of entries || []) {
        nextCounter = Math.max(nextCounter, Number(entry.clock?.[deviceId]) || 0)
      }
    }
    const appendConcurrent = (id, doc) => {
      const counter = ++nextCounter
      merged = core.merge(merged, {
        protocol: core.JOURNAL_PROTOCOL,
        minWriter: merged.minWriter || core.JOURNAL_WRITER,
        vaultId: merged.vaultId,
        epoch: merged.epoch,
        records: { [id]: [{ clock: { [deviceId]: counter }, doc }] }
      })
    }
    const docs = localDocs.filter(doc => core.isBusinessRecord(doc._id)).map(core.cleanDoc)
    for (const localDoc of docs) {
      const id = localDoc._id
      const remoteEntries = merged.records[id] || []
      if (!remoteEntries.length) {
        merged = core.write(merged, deviceId, id, localDoc)
        nextCounter = Math.max(nextCounter, Number(merged.records[id]?.[0]?.clock?.[deviceId]) || 0)
        continue
      }
      if (remoteEntries.length > 1) {
        const matchesExisting = remoteEntries.some(entry => entry.doc && (
          core.stable(entry.doc) === core.stable(localDoc) ||
          (id.startsWith('account/') && equivalentAccount([entry, { clock: {}, doc: localDoc }], key))
        ))
        if (matchesExisting) continue
        const hasNewerOwn = remoteEntries.some(entry =>
          entry.doc &&
          Object.keys(entry.clock).every(k => k === deviceId) &&
          (entry.doc.updateAt || 0) > (localDoc.updateAt || 0)
        )
        if (!hasNewerOwn && remoteEntries.length < 64) appendConcurrent(id, localDoc)
        continue
      }
      const remoteEntry = remoteEntries[0]
      const hasOtherDevice = Object.keys(remoteEntry.clock).some(k => k !== deviceId)
      if (remoteEntry.doc === null) {
        if (hasOtherDevice) appendConcurrent(id, localDoc)
        else {
          merged = core.write(merged, deviceId, id, localDoc)
          nextCounter = Math.max(nextCounter, Number(merged.records[id]?.[0]?.clock?.[deviceId]) || 0)
        }
        continue
      }
      if (core.stable(remoteEntry.doc) === core.stable(localDoc)) continue
      if (id.startsWith('account/') && equivalentAccount([remoteEntry, { clock: {}, doc: localDoc }], key)) continue
      if (hasOtherDevice) {
        appendConcurrent(id, localDoc)
      } else if ((localDoc.updateAt || 0) >= (remoteEntry.doc.updateAt || 0)) {
        merged = core.write(merged, deviceId, id, localDoc)
        nextCounter = Math.max(nextCounter, Number(merged.records[id]?.[0]?.clock?.[deviceId]) || 0)
      }
    }
    return resolveEquivalent(core.validateState(merged), key)
  }

  const connectExisting = async ({ url, username = '', password = '', allowHttp = false, masterPassword, confirmed = false, provider, newPassword, mergeLocal = false }) => {
    if (busy) throw new Error('请等待当前同步结束')
    if (!confirmed) throw new Error(mergeLocal ? '请确认将本机数据与云端已有密码库合并并建立同步' : '请确认使用云端已有密码库替换本机数据并建立同步')
    if (!masterPassword) throw new Error('请输入云端密码库的主密码')
    recover()
    const previous = load()
    if (previous?.enabled) throw new Error('请先停用当前同步')
    if (previous?.maintenanceRequiresNewDirectory) throw new Error('主密码维护后请使用新的空 WebDAV 目录，再让其他设备重新连接')
    const localConfig = getConfig()
    const localHash = getHash()
    const localKey = getKey()
    if (mergeLocal) {
      if (!localConfig?.salt || !localHash) throw new Error('本机尚未初始化密码库，请改用覆盖接入')
      if (!localKey?.keyV2) throw new Error('请先解锁本机密码库后再合并接入')
    }
    const selfhost = provider === 'selfhost'
    if (selfhost && !mergeLocal && (getHash() || currentDocs().some(doc => doc._id !== 'group/default'))) throw new Error('本机已有密码库，请解锁后在同步设置中接入同一个库')
    let credentials = { username, password }
    let committed = false
    busy = true
    try {
      if (selfhost) credentials = await loginSelfhost(request(null, true), { url, username, password, newPassword, masterPassword }, null, getDesktopDeviceName('uTools'))
      const transport = selfhost ? selfhostTransport(credentials, {}, masterPassword) : transportFor({ url, credentials, allowHttp })
      const capabilities = await transport.probe()
      const remote = await transport.read()
      if (!remote) throw new Error('此目录没有同步密码库，请使用“初始化手机同步”或核对地址')
      const remoteHeader = core.envelopeHeader(remote.envelope)
      if (verifyPassword && !verifyPassword(masterPassword, remoteHeader.passwordHash)) throw new Error('云端密码库主密码错误')
      const remoteKey = deriveKey(masterPassword, remoteHeader.salt)
      if (mergeLocal) {
        if (localConfig.salt !== remoteHeader.salt || localHash !== remoteHeader.passwordHash) {
          throw new Error('云端密码库与本机主密码配置不一致，无法直接合并；如确认以云端为准，请改用覆盖接入')
        }
        if (localKey.keyV2 !== remoteKey.keyV2) throw new Error('本机解锁密钥与云端密码库主密码不一致')
      }
      const remoteData = await journal.readJournalRemote({
        remote,
        transport,
        decrypt: envelope => decodeJournal(envelope, remoteKey, { salt: remoteHeader.salt }, remoteHeader.passwordHash)
      })
      const credentialsChanged = !mergeLocal && (!localConfig || localConfig.salt !== remoteHeader.salt || localHash !== remoteHeader.passwordHash)
      const baseState = mergeLocal
        ? mergeRemoteAndLocalState({ remoteState: remoteData.state, localDocs: currentDocs(), key: localKey })
        : remoteData.state
      const merged = maintenance.recordSyncCursor(baseState, remoteData.state, deviceId, getDesktopDeviceName('uTools'), 'bidirectional', undefined, { platform: 'uTools' })
      let queue = outbox.emptyOutbox()
      let mergedLocalChanges = 0
      if (mergeLocal) {
        const changes = outbox.collectLocalChanges(remoteData.state, merged, deviceId)
        mergedLocalChanges = changes.filter(entry => core.isBusinessRecord(entry.recordId)).length
        if (changes.length) {
          queue = outbox.appendOutboxSync(queue, changes, {
            deviceId,
            encryptPayload: (payload, metadata) => sealPayload(payload, localKey, outboxEntryHeader(merged, metadata))
          })
        }
      }
      const connected = {
        ...(previous || {}),
        maintenanceRequiresNewDirectory: false,
        enabled: true,
        url: selfhost ? credentials.url : url,
        ...(selfhost ? { provider, accountId: credentials.accountId, username: credentials.username } : webdavBinding),
        allowHttp,
        writeMode: capabilities.writeMode,
        state: merged,
        remoteCursor: remoteData.cursor,
        syncMode: 'bidirectional',
        pending: queue.entries.length,
        lastSuccess: Date.now()
      }
      if (mergeLocal) connected.outboxEnvelope = sealOutbox(connected, queue)
      else delete connected.outboxEnvelope
      delete connected.snapshots
      transaction(connected, core.materialize(merged), null, true)
      settings.setItem('mobile-sync-credentials', JSON.stringify(credentials))
      committed = true
      remoteCache = {}
      if (credentialsChanged && adoptCredentials) {
        adoptCredentials({ salt: remoteHeader.salt, passwordHash: remoteHeader.passwordHash, keyIV: remoteKey })
      } else {
        onChanged()
        schedule()
      }
      return { ...getStatus(), credentialsChanged, mergeLocal: Boolean(mergeLocal), mergedLocalChanges, conflicts: core.conflicts(merged).length }
    } finally {
      if (selfhost && !committed) await revokeSelfhost(request(null, true), credentials).catch(() => {})
      busy = false
    }
  }
  const configureSelfhost = async params => {
    if (busy) throw new Error('请等待当前同步结束')
    const key = getKey()
    const config = getConfig()
    if (!key || !config?.salt || !params.masterPassword || deriveKey(params.masterPassword, config.salt).keyV2 !== key.keyV2) throw new Error('请输入当前密码库的正确主密码')
    if (params.seed && !params.confirmed) throw new Error('请确认已导出加密备份并迁移到空密码库')
    recover()
    const generation = cancelGeneration
    const assertCurrent = () => assertSession(key, generation)
    const initial = load()
    const bound = initial?.provider === 'selfhost' && !initial.maintenanceRequiresNewDirectory ? initial : null
    if (initial?.enabled && !bound) {
      if (initial.syncMode === 'paused') throw new Error('请先恢复并完成原密码库同步')
      await sync()
      if (load()?.pending || core.conflicts(load().state).length) throw new Error('请先完成原密码库同步并处理冲突')
    }
    assertCurrent()
    const previous = load()
    const oldCredentials = readCredentials()
    let connection
    let committed = false
    busy = true
    try {
      connection = await loginSelfhost(request(null, true), params, bound, getDesktopDeviceName('uTools'))
      assertCurrent()
      const target = selfhostTransport(connection, {})
      const same = Boolean(bound && connectionIdentity(bound) === connectionIdentity(connection))
      const binding = { url: connection.url, provider: 'selfhost', accountId: connection.accountId, username: connection.username, allowHttp: false }
      if (same) {
        await target.probe(); assertCurrent()
        settings.setItem('mobile-sync-credentials', JSON.stringify(connection))
        save({ ...load(), ...binding, enabled: true })
      } else if (!previous?.state && !params.seed) {
        // When local sync state was lost, adopt the server's vaultId/epoch and merge local items cleanly.
        const remote = await target.read(); assertCurrent()
        if (!remote) throw new Error('新地址没有密码库，请先选择“迁移到空库”')
        await target.probe(); assertCurrent()
        const remoteData = await journal.readJournalRemote({
          remote,
          transport: target,
          decrypt: envelope => {
            assertCurrent()
            if (core.stable(core.envelopeHeader(envelope)) !== core.stable(core.envelopeHeader(remote.envelope))) {
              throw new Error('新服务器的同步对象与密码库不匹配')
            }
            return decodeJournal(envelope, key)
          }
        })
        assertCurrent()
        const docs = currentDocs()
        const baseMerged = mergeRemoteAndLocalState({ remoteState: remoteData.state, localDocs: docs, key })
        const merged = maintenance.recordSyncCursor(baseMerged, remoteData.state, deviceId, getDesktopDeviceName('uTools'), 'bidirectional', undefined, { platform: 'uTools' })
        let queue = outbox.emptyOutbox()
        const changes = outbox.collectLocalChanges(remoteData.state, merged, deviceId)
        if (changes.length) {
          queue = outbox.appendOutboxSync(queue, changes, {
            deviceId,
            encryptPayload: (payload, metadata) => sealPayload(payload, key, outboxEntryHeader(merged, metadata))
          })
        }
        settings.setItem('mobile-sync-credentials', JSON.stringify(connection))
        transaction({ ...previous, ...binding, enabled: true, maintenanceRequiresNewDirectory: false, writeMode: 'conditional', state: merged, remoteCursor: remoteData.cursor,
          outboxEnvelope: sealOutbox({ state: merged }, queue), pending: queue.entries.length, lastSuccess: Date.now() }, core.materialize(merged), null, true)
      } else {
        if (previous?.maintenanceRequiresNewDirectory && oldCredentials.accountId === connection.accountId && oldCredentials.url === connection.url) throw new Error('主密码维护后请使用新的空同步目标')
        const docs = currentDocs()
        const state = localSeedState(previous, docs)
        const next = await journal.prepareServerChange({ transport: target, state, seed: Boolean(params.seed), randomId, assertCurrent,
          encode: (value, nextState) => encodeJournal(value, nextState, key), decrypt: envelope => decodeJournal(envelope, key), verifySeed: true, allowSeedRetry: !previous?.maintenanceRequiresNewDirectory })
        if (core.stable(docs) !== core.stable(currentDocs()) || load() !== previous) throw new Error('迁移期间本机密码库发生变化，原连接已保留，请重试')
        let queue = { ...readOutbox(previous), entries: [] }
        if (next.needsUpload) queue = outbox.seedSnapshotOutboxSync(queue, next.state, deviceId, { encryptPayload: (payload, meta) => sealPayload(payload, key, outboxEntryHeader(next.state, meta)) })
        settings.setItem('mobile-sync-credentials', JSON.stringify(connection))
        transaction({ ...previous, ...binding, enabled: true, maintenanceRequiresNewDirectory: false, writeMode: 'conditional', state: next.state, remoteCursor: next.cursor,
          outboxEnvelope: sealOutbox({ state: next.state }, queue), pending: queue.entries.length, lastSuccess: Date.now() }, core.materialize(next.state), null, true)
      }
      committed = true
      coordinator.stop(); remoteCache = {}; status.error = ''; onChanged(); schedule()
      return getStatus()
    } finally {
      if (!committed && connection && readCredentials().token === connection.token) settings.setItem('mobile-sync-credentials', JSON.stringify(oldCredentials))
      await revokeSelfhost(request(null, true), committed ? oldCredentials : connection).catch(() => {})
      busy = false
    }
  }
  const exportSelfhostBackup = () => {
    const key = getKey()
    if (!key) throw new Error('请先解锁密码库再导出备份')
    if (load()) return manage({ action: 'export' })
    const state = localSeedState(null)
    const envelope = seal(state, key, getConfig(), getHash())
    open(envelope, key, getConfig(), getHash())
    return { fileName: 'utpm-sync-backup-' + Date.now() + '.json', content: JSON.stringify(envelope) }
  }
  const changeServer = async ({ url, username = '', password = '', allowHttp = false, seed = false, confirmed = false }) => {
    if (busy) throw new Error('请等待当前同步结束')
    const key = getKey()
    if (!key) throw new Error('请先使用主密码解锁')
    if (seed && !confirmed) throw new Error('请确认将本机密码库迁移到空目录')
    recover()
    const previous = load()
    if (!previous?.state || previous.maintenanceRequiresNewDirectory) throw new Error('请先初始化当前密码库的同步')
    const target = core.syncUrl(url, allowHttp)
    const same = previous.provider !== 'selfhost' && target === core.syncUrl(previous.url, previous.allowHttp)
    if (same && seed) throw new Error('请输入不同的新同步目录')
    const generation = cancelGeneration
    const assertCurrent = () => assertSession(key, generation)
    const credentials = JSON.stringify({ username, password })
    const previousCredentials = settings.getItem('mobile-sync-credentials')
    busy = true
    try {
      const send = request({ username, password })
      const transport = createTransport((...args) => { assertCurrent(); return send(...args) }, target, randomId)
      const state = core.reconcile(previous.state, deviceId, currentDocs())
      const next = await journal.prepareServerChange({
        transport, state, seed, randomId, assertCurrent,
        encode: (value, state) => encodeJournal(value, state, key),
        decrypt: envelope => decodeJournal(envelope, key),
        cursor: same ? previous.remoteCursor : undefined
      })
      if (load() !== previous || core.stable(state) !== core.stable(core.reconcile(previous.state, deviceId, currentDocs()))) {
        throw new Error('迁移期间本机密码库发生变化，连接未切换。请用“连接已有库”重试；若目标仍为空，可重新迁移。')
      }
      let queue = readOutbox(previous)
      if (!same) {
        queue = { ...queue, entries: [] }
        if (next.needsUpload) {
          queue = outbox.seedSnapshotOutboxSync(queue, next.state, deviceId, {
            encryptPayload: (payload, metadata) => sealPayload(payload, key, outboxEntryHeader(next.state, metadata))
          })
        }
      }
      const connected = { ...previous, ...webdavBinding, enabled: true, url, allowHttp, state: next.state, writeMode: next.writeMode,
        remoteCursor: next.cursor, outboxDeferred: false,
        pending: same ? previous.pending : queue.entries.length || Number(next.needsUpload),
        lastSuccess: same ? previous.lastSuccess : seed ? Date.now() : 0 }
      if (!same) connected.outboxEnvelope = sealOutbox(connected, queue)
      assertCurrent()
      settings.setItem('mobile-sync-credentials', credentials)
      try {
        transaction(connected, core.materialize(next.state), null, !same)
      } catch (failure) {
        settings.setItem('mobile-sync-credentials', previousCredentials || '')
        throw failure
      }
      coordinator.stop()
      remoteCache = {}
      status.error = ''
      onChanged()
      schedule()
    } finally { busy = false }
    return getStatus()
  }
  const disable = () => {
    if (busy) throw new Error('请等待当前同步结束或先锁定密码库')
    const local = load(); if (local) save({ ...local, enabled: false })
    cancelGeneration++; coordinator.stop(); remoteCache = {}
    return getStatus()
  }
  const stop = () => { cancelGeneration++; coordinator.stop(); remoteCache = {}; openedSnapshotCache.clear() }
  const listConflicts = () => {
    const key = getKey()
    if (!key) throw new Error('密码库已锁定')
    const local = load()
    if (!local) return []
    if (!local.enabled || busy) return core.conflicts(local.state).map(conflict => ({ ...conflict, fields: maintenance.differences(conflict.entries) }))
    const next = resolveEquivalent(core.reconcile(local.state, deviceId, currentDocs()), key)
    if (core.stable(next) !== core.stable(local.state)) {
      transaction({ ...local, state: next, pending: (local.pending || 0) + 1 }, core.materialize(next))
      if (!core.conflicts(next).length && /^此记录存在同步冲突/.test(status.error)) status.error = ''
      onChanged(); schedule()
    }
    return core.conflicts(next).map(conflict => ({ ...conflict, fields: maintenance.differences(conflict.entries) }))
  }
  const resolveConflict = ({ id, index, fingerprint, copyIndex = -1 }) => {
    if (!getKey()) throw new Error('密码库已锁定')
    const local = load()
    if (!local?.enabled) throw new Error('同步未启用')
    if (fingerprint !== core.stable(local.state.records[id])) throw new Error('冲突版本已变化，请刷新')
    let next = core.resolve(local.state, deviceId, id, index)
    if (copyIndex >= 0) {
      const doc = local.state.records[id][copyIndex]?.doc
      if (!doc || !id.startsWith('account/')) throw new Error('仅账号的非删除版本可另存')
      const copied = { ...doc, _id: 'account/' + randomId() }
      next = core.write(next, deviceId, copied._id, copied)
    }
    transaction({ ...local, state: next, pending: (local.pending || 0) + 1 }, core.materialize(next))
    onChanged(); schedule(); return getStatus()
  }
  const pairing = () => {
    const key = getKey()
    if (!key) throw new Error('请先使用主密码解锁')
    const local = load()
    if (!local?.enabled || busy) throw new Error('请先启用同步，并等待当前同步完成')
    if (local.provider === 'selfhost') throw new Error('请在其他设备登录自建服务器并输入主密码')
    const credentials = JSON.parse(settings.getItem('mobile-sync-credentials') || '{}')
    return createPairing({ state: local.state, key, config: getConfig(), passwordHash: getHash(), connection: { ...credentials, url: local.url, allowHttp: local.allowHttp } })
  }
  const manage = params => {
    if (!getKey()) throw new Error('密码库已锁定')
    if (busy) throw new Error('请等待同步结束后维护')
    let value = load()
    if (!value) throw new Error('请先启用同步')
    const isDeviceAction = typeof params?.action === 'string' && params.action.startsWith('device.')
    if (!isDeviceAction) {
      const reconciled = core.reconcile(value.state, deviceId, currentDocs())
      if (core.stable(reconciled) !== core.stable(value.state)) {
        transaction({ ...value, state: reconciled, pending: value.pending + 1 }, core.materialize(reconciled))
        value = load()
      }
    }
    const snapshotsMissingMeta = localValue => (localValue?.snapshots || []).some(row => !Number.isFinite(row.accounts))
    const needsDecryptedSnapshots = ['export', 'file.preview', 'file.import', 'preview', 'restore'].includes(params.action) || (params.action === 'status' && snapshotsMissingMeta(value))
    const local = { ...value, snapshots: needsDecryptedSnapshots ? snapshotHistory(value) : (value.snapshots || []) }
    const title = doc => {
      if (doc.name) return doc.name
      if (!doc.title) return ''
      const [, iv, tag, text] = doc.title.split(':')
      const cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(getKey().keyV2, 'hex'), Buffer.from(iv, 'hex'))
      cipher.setAuthTag(Buffer.from(tag, 'hex'))
      return Buffer.concat([cipher.update(Buffer.from(text, 'hex')), cipher.final()]).toString('utf8')
    }
    if (params.action === 'status') {
      const result = maintenance.inspect(local, deviceId)
      const rows = maintenance.rows(local.state, 'recovery/')
      result.recovery.forEach(row => { row.title = title(rows.find(item => item._id === row.id).original) })
      return result
    }
    if (params.action === 'export') {
      const envelope = seal(local.state, getKey(), getConfig(), getHash())
      envelope.recovery = sealPayload({ trash: [], snapshots: local.snapshots.map(({ envelope, ...row }) => row) }, getKey(), { ...core.envelopeHeader(envelope), app: 'utpm-local-recovery', version: 1 })
      return { fileName: 'utpm-sync-backup-' + Date.now() + '.json', content: JSON.stringify(envelope) }
    }
    if (params.action === 'file.preview' || params.action === 'file.import') {
      const envelope = params.envelope
      const state = open(envelope, getKey(), getConfig(), getHash())
      if (state.vaultId !== local.state.vaultId || state.epoch !== local.state.epoch) throw new Error('备份属于其他密码库或同步代次')
      const recovery = envelope.recovery ? openPayload(envelope.recovery, getKey(), { ...core.envelopeHeader(envelope), app: 'utpm-local-recovery', version: 1 }) : { snapshots: [], trash: [] }
      if (!Array.isArray(recovery.trash) || recovery.trash.length) throw new Error('此备份含 Windows 本机旧回收记录，请在 Windows 恢复后同步；未应用任何更改')
      const snapshots = maintenance.mergeSnapshots(local.snapshots, recovery.snapshots)
      if (params.action === 'file.preview') return { accounts: maintenance.stats(state).accounts, revision: local.managementRevision || 0 }
      if (!params.confirmed || params.revision !== (local.managementRevision || 0)) throw new Error('密码库已变化或尚未确认，请重新预览')
      transaction({ ...local, snapshots, state: core.merge(local.state, state), pending: local.pending + 1 }, core.materialize(core.merge(local.state, state)))
      onChanged(); schedule(); return { imported: maintenance.stats(state).accounts }
    }
    if (params.action === 'preview') {
      const { rows, ...meta } = maintenance.preview(local, params)
      return { ...meta, items: rows.map(row => ({ id: row.id, title: title(row.doc), type: row.doc.templateType || 'login' })) }
    }
    const next = maintenance.apply(local, deviceId, params)
    transaction(next, isDeviceAction ? null : core.materialize(next.state), null, false, isDeviceAction); onChanged(); schedule()
    const saved = load()
    return maintenance.inspect({ ...saved, snapshots: snapshotsMissingMeta(saved) ? snapshotHistory(saved) : (saved.snapshots || []) }, deviceId)
  }
  const prepareMasterPasswordChange = ({ oldKey, newKey, newHash, migrateDoc, backup }) => {
    const previous = load()
    if (!previous) return null
    if (previous.enabled || busy) throw new Error('请先完成同步并暂停同步，再维护主密码')
    if (previous.pending || core.conflicts(previous.state).length) throw new Error('存在待上传修改或冲突，请先重新启用原连接完成同步')
    if (core.stable(core.reconcile(previous.state, deviceId, currentDocs())) !== core.stable(previous.state)) throw new Error('暂停后有本机修改，请先重新启用原连接完成同步')
    if (!backup) throw new Error('请先导出并选择最新同步加密备份，再维护主密码')
    const saved = open(backup, oldKey, getConfig(), getHash())
    if (core.stable(saved) !== core.stable(previous.state)) throw new Error('请选择当前完整版本的同步加密备份')
    const backupRecovery = openPayload(backup.recovery || {}, oldKey, { ...core.envelopeHeader(backup), app: 'utpm-local-recovery', version: 1 })
    const epoch = randomId()
    const rewrite = doc => {
      if (!doc || !doc._id.startsWith('account/')) return doc
      const unknown = Object.fromEntries(Object.entries(doc).filter(([name]) => !core.FIELDS.includes(name) && !['passwordHistory', 'uris', 'customFields', 'passkeys'].includes(name)))
      if (JSON.stringify(unknown).includes('v2:')) throw new Error('条目含未知加密字段，请使用支持此字段的版本维护')
      return core.cleanDoc(migrateDoc(doc, oldKey, newKey))
    }
    const rewriteState = input => {
      const state = core.clone(input); state.epoch = epoch
      for (const [id, entries] of Object.entries(state.records)) for (const entry of entries) {
        entry.doc = rewrite(entry.doc)
        if (entry.base) entry.base = rewrite(entry.base)
        for (const part of entry.parts || []) { part.doc = rewrite(part.doc); if (part.base) part.base = rewrite(part.base) }
        if (entry.doc && id.startsWith('recovery/')) entry.doc.original = rewrite(entry.doc.original)
      }
      return core.validateState(state)
    }
    const history = (previous.snapshots || []).map(row => ({ ...row, state: row.state || open(row.envelope, oldKey, getConfig(), getHash()) }))
    if (core.stable((backupRecovery.snapshots || []).map(row => ({ id: row.id, state: row.state }))) !== core.stable(history.map(row => ({ id: row.id, state: row.state })))) throw new Error('备份缺少当前恢复快照，请重新导出')
    const snapshots = maintenance.snapshot(history, previous.state, '主密码维护前', randomId(), Date.now(), { externalBackupVerified: true }).map(({ envelope, state, ...row }) => ({ ...row, envelope: seal(rewriteState(state), newKey, getConfig(), newHash) }))
    return { ...previous, state: rewriteState(maintenance.checkpoint(previous.state, deviceId, epoch)), snapshots, enabled: false, maintenanceRequiresNewDirectory: true, pending: 0, lastSuccess: 0 }
  }
  const coordinator = createSyncCoordinator({ runtime, syncNow: options => sync(options), getStatus, getConflicts: listConflicts, setMode: mode => Promise.resolve(setSyncMode(mode)), getMode: () => getStatus().syncMode })
  return { db: trackedDb, getStatus, enable, connectExisting, changeServer, configureSelfhost, exportSelfhostBackup, disable, sync: coordinator.syncNow, setSyncMode, coordinator, stop, schedule, recover, listConflicts, resolveConflict, pairing, manage, prepareMasterPasswordChange, readRaw: () => core.clone(load()), restoreRaw: value => { stop(); save(value) } }
}
module.exports = { seal, open, equivalentAccount, createDesktopSync }
