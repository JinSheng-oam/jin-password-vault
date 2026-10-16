'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const core = require('./mobile-sync-core')
const { createTransport } = require('./mobile-sync-transport')
const { createPairing } = require('./mobile-pairing')

const seal = (state, keyIV, config, passwordHash) => {
  core.validateState(state)
  const header = { app: 'utpm-mobile-sync', protocol: 1, vaultId: state.vaultId, epoch: state.epoch, salt: config.salt, passwordHash }
  core.envelopeHeader(header)
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyIV.keyV2, 'hex'), iv)
  cipher.setAAD(Buffer.from(core.stable(header)))
  const content = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()])
  return { ...header, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: content.toString('hex') }
}
const open = (envelope, keyIV, config, passwordHash) => {
  const header = core.envelopeHeader(envelope)
  if (header.salt !== config.salt || header.passwordHash !== passwordHash) throw new Error('密码库密钥配置已变化，请重新连接')
  if (!/^[0-9a-f]{24}$/i.test(envelope.iv || '') || !/^[0-9a-f]{32}$/i.test(envelope.tag || '') || !/^(?:[0-9a-f]{2})+$/i.test(envelope.ciphertext || '') || envelope.ciphertext.length > 64 * 1024 * 1024) throw new Error('同步密文格式异常')
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(keyIV.keyV2, 'hex'), Buffer.from(envelope.iv, 'hex'))
  decipher.setAAD(Buffer.from(core.stable(header)))
  decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'))
  let state
  try { state = JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'hex')), decipher.final()]).toString('utf8')) } catch (_) { throw new Error('同步数据认证失败，未应用任何更改') }
  core.validateState(state)
  if (state.vaultId !== header.vaultId || state.epoch !== header.epoch) throw new Error('同步文件标识不一致')
  return state
}
function createDesktopSync ({ db, getKey, getConfig, getHash, storageDirectory, settings, onChanged = () => {}, beforeSync = () => {} }) {
  const randomId = () => crypto.randomBytes(16).toString('hex')
  let memory = null
  const statePath = storageDirectory ? path.join(storageDirectory, 'mobile-sync-state.json') : null
  const journalPath = storageDirectory ? path.join(storageDirectory, 'mobile-sync-journal.json') : null
  const readFile = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
  const writeFile = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
    fs.renameSync(file + '.tmp', file)
  }
  let deviceId = settings.getItem('mobile-sync-device')
  if (!deviceId) { deviceId = randomId(); settings.setItem('mobile-sync-device', deviceId) }
  let busy = false
  let suppressed = false
  let cancelGeneration = 0
  let status = { enabled: false, busy: false, pending: 0, conflicts: 0, lastSuccess: 0, error: '' }
  const currentDocs = () => db.allDocs().filter(doc => core.isRecord(doc._id)).map(core.cleanDoc)
  const load = () => {
    if (!memory && statePath) memory = readFile(statePath)
    return memory
  }
  const save = value => { if (statePath) writeFile(statePath, value); memory = core.clone(value) }
  const assertResult = result => { if (!result || result.error || result.ok === false) throw new Error('同步本地写入失败') }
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
  const transaction = (next, docs, operation) => {
    const previous = load()
    const original = currentDocs()
    if (journalPath) writeFile(journalPath, { previous, docs: original })
    suppressed = true
    try {
      const result = operation ? operation() : replace(docs)
      if (operation) Array.isArray(result) ? result.forEach(assertResult) : assertResult(result)
      save(next)
      if (journalPath && fs.existsSync(journalPath)) fs.unlinkSync(journalPath)
      return result
    } catch (error) {
      replace(original); save(previous)
      if (journalPath && fs.existsSync(journalPath)) fs.unlinkSync(journalPath)
      throw error
    } finally { suppressed = false }
  }
  const getStatus = () => {
    const local = load()
    return { ...status, enabled: Boolean(local?.enabled), writeMode: local?.writeMode || 'conditional', warning: local?.writeMode === 'lock' ? '兼容模式：服务不支持条件写入，上传使用独占锁串行执行，锁被占用时需重试。所有设备请更新至支持兼容模式的版本。' : '', busy, pending: local?.pending || 0, conflicts: local ? core.conflicts(local.state).length : 0, lastSuccess: local?.lastSuccess || 0 }
  }
  const track = (method, input) => {
    const local = load()
    const inputs = Array.isArray(input) ? input : [input]
    if (suppressed || !local?.enabled || !inputs.some(doc => core.isRecord(doc._id))) return db[method](input)
    try {
      let next = core.reconcile(local.state, deviceId, currentDocs())
      inputs.filter(doc => core.isRecord(doc._id)).forEach(doc => {
        if ((next.records[doc._id] || []).length > 1) throw new Error('此记录存在同步冲突，请先处理')
        next = core.write(next, deviceId, doc._id, method === 'remove' ? null : doc)
      })
      const result = transaction({ ...local, state: next, pending: (local.pending || 0) + 1 }, null, () => db[method](input))
      schedule()
      return result
    } catch (error) {
      status.error = error.message
      const failure = { error: true, message: error.message }
      return Array.isArray(input) ? input.map(() => failure) : failure
    }
  }
  const trackedDb = { get: (...args) => db.get(...args), allDocs: (...args) => db.allDocs(...args), put: doc => track('put', doc), remove: doc => track('remove', doc), bulkDocs: docs => track('bulkDocs', docs) }
  const request = credentials => (method, url, headers, body) => new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const transport = require(parsed.protocol === 'https:' ? 'https' : 'http')
    // Use options + callback: browser URL objects and host Node overloads differ.
    const req = transport.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: parsed.port || undefined,
      path: parsed.pathname + parsed.search,
      method,
      headers: { ...headers, Authorization: 'Basic ' + Buffer.from(credentials.username + ':' + credentials.password).toString('base64'), 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' }
    }, res => {
      let size = 0
      const chunks = []
      res.on('data', chunk => { size += chunk.length; if (size > 32 * 1024 * 1024) req.destroy(new Error('同步文件过大')); else chunks.push(chunk) })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }))
      res.on('error', () => reject(new Error('同步连接中断')))
    })
    req.setTimeout(20000, () => req.destroy(new Error('同步连接超时')))
    req.on('error', () => reject(new Error('无法连接 WebDAV，请检查网络与证书')))
    req.end(body)
  })
  const transportFor = local => createTransport(request(local.credentials || JSON.parse(settings.getItem('mobile-sync-credentials') || '{}')), core.syncUrl(local.url, local.allowHttp), randomId, { writeMode: local.writeMode })
  const assertSession = (key, generation) => { if (generation !== cancelGeneration || getKey()?.keyV2 !== key.keyV2) throw new Error('密码库已锁定，同步已暂停') }
  const sync = async () => {
    const local = load()
    if (!local?.enabled || busy) return getStatus()
    const key = getKey()
    if (!key) return getStatus()
    const generation = cancelGeneration
    busy = true; status.error = ''
    try {
      const transport = transportFor(local)
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await transport.read()
        assertSession(key, generation)
        if (!remote) throw new Error('云端同步文件已删除，请在电脑重新初始化同步')
        beforeSync()
        const current = load()
        const state = core.reconcile(current.state, deviceId, currentDocs())
        const remoteState = open(remote.envelope, key, getConfig(), getHash())
        const merged = core.merge(state, remoteState)
        // Persist merged versions before network I/O, so local edits can build on them.
        transaction({ ...current, state: merged, pending: current.pending || 0 }, core.materialize(merged))
        onChanged()
        const uploaded = core.stable(merged) === core.stable(remoteState) || await transport.put(seal(merged, key, getConfig(), getHash()), remote.etag)
        assertSession(key, generation)
        if (!uploaded) continue
        const latest = load()
        const unchanged = core.stable(latest.state) === core.stable(merged)
        save({ ...latest, pending: unchanged ? 0 : latest.pending, lastSuccess: Date.now() })
        if (!unchanged) schedule()
        return getStatus()
      }
      throw new Error('其他设备正在同步，请稍后重试')
    } catch (error) { status.error = error.message; throw error } finally { busy = false }
  }
  let timer = null
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; sync().catch(() => {}) }, 1000); timer.unref?.() }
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
      if (remote && !reset) throw new Error('目录已有密码库；重新建立同步会让旧设备必须重新连接，请明确确认')
      const previous = load()
      if (previous?.enabled) throw new Error('请先停用当前同步')
      const state = core.createState(previous?.state?.vaultId || randomId(), randomId(), deviceId, currentDocs())
      if (!await transport.put(seal(state, key, getConfig(), getHash()), remote?.etag)) throw new Error('云端版本已变化，请重试初始化')
      assertSession(key, generation)
      // Credentials are written to encrypted settings, never to this local state file.
      settings.setItem('mobile-sync-credentials', JSON.stringify(credentials))
      save({ enabled: true, url, allowHttp, writeMode: capabilities.writeMode, state, pending: 0, lastSuccess: Date.now() })
      return getStatus()
    } finally { busy = false }
  }
  const disable = () => {
    if (busy) throw new Error('请等待当前同步结束或先锁定密码库')
    const local = load(); if (local) save({ ...local, enabled: false })
    cancelGeneration++; if (timer) clearTimeout(timer)
    return getStatus()
  }
  const stop = () => { cancelGeneration++; if (timer) clearTimeout(timer); timer = null }
  const listConflicts = () => { if (!getKey()) throw new Error('密码库已锁定'); return load() ? core.conflicts(load().state) : [] }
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
    const credentials = JSON.parse(settings.getItem('mobile-sync-credentials') || '{}')
    return createPairing({ state: local.state, key, config: getConfig(), passwordHash: getHash(), connection: { ...credentials, url: local.url, allowHttp: local.allowHttp } })
  }
  return { db: trackedDb, getStatus, enable, disable, sync, stop, schedule, recover, listConflicts, resolveConflict, pairing }
}
module.exports = { seal, open, createDesktopSync }
