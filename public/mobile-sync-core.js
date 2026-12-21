'use strict'

const {
  ENTRY_TYPES,
  URI_MATCH_MODES,
  TOTP_ALGORITHMS,
  PASSKEY_ALGORITHMS,
  ENCRYPTED_SCALAR_FIELDS,
  SENSITIVE_MERGE_FIELDS
} = require('./entry-policy')

// Platform-neutral multi-value register using Protocol 3 incremental journal sync.
const PROTOCOL = 3
const WRITER = 3
const LEGACY_DEVICE_WRITER = 2
const JOURNAL_PROTOCOL = 3
const JOURNAL_WRITER = 3
const DEVICE_DELETE_WRITER = 4
const FIELDS = [...ENCRYPTED_SCALAR_FIELDS]
const CIPHER_PATTERN = /^v2:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i
const isCiphertext = value => typeof value === 'string' && CIPHER_PATTERN.test(value)

const utf8Encoder = typeof Buffer === 'undefined' && typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
const clone = value => {
  if (Array.isArray(value)) {
    const out = new Array(value.length)
    for (let i = 0; i < value.length; i++) out[i] = value[i] === undefined ? null : clone(value[i])
    return out
  }
  if (value && typeof value === 'object') {
    const out = {}
    const keys = Object.keys(value)
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]
      const item = value[key]
      if (item !== undefined) out[key] = clone(item)
    }
    return out
  }
  return value
}
const byteLength = text => {
  if (typeof Buffer !== 'undefined') return Buffer.byteLength(text, 'utf8')
  if (utf8Encoder) return utf8Encoder.encode(text).length
  let size = 0; for (const char of text) { const point = char.codePointAt(0); size += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4 } return size
}
const stable = value => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}'
  return JSON.stringify(value)
}
const isRecord = id => typeof id === 'string' && /^(account|group|device|recovery)\/[^\s]{1,200}$/.test(id)
const isBusinessRecord = id => typeof id === 'string' && /^(account|group)\//.test(id)
const compatible = protocol => protocol === JOURNAL_PROTOCOL
const cleanDoc = doc => {
  const result = clone(doc)
  delete result._rev
  delete result.childs
  return result
}
const dominates = (a, b) => Object.keys(b).every(key => (a[key] || 0) >= b[key]) && Object.keys(a).some(key => (a[key] || 0) > (b[key] || 0))
const joinClocks = clocks => {
  const result = {}
  clocks.forEach(clock => Object.keys(clock).forEach(key => { result[key] = Math.max(result[key] || 0, clock[key]) }))
  return result
}
const variants = entries => {
  const unique = new Map()
  entries.flatMap(entry => entry.parts || [entry]).forEach(entry => {
    const key = stable(entry.clock)
    if (unique.has(key) && stable(unique.get(key).doc) !== stable(entry.doc)) throw new Error('同一同步版本包含不同数据')
    unique.set(key, clone(entry))
  })
  const all = [...unique.values()]
  return all.filter(entry => !all.some(other => dominates(other.clock, entry.clock))).sort((a, b) => stable(a.clock).localeCompare(stable(b.clock)))
}

function validateAccountDoc (doc) {
  if (!String(doc.groupId || '').startsWith('group/')) throw new Error('账号缺少有效分组')
  if (doc.templateType !== undefined && (typeof doc.templateType !== 'string' || !ENTRY_TYPES.includes(doc.templateType))) {
    throw new Error('不支持的条目类型')
  }
  FIELDS.forEach(field => {
    if (doc[field] && !isCiphertext(doc[field])) throw new Error('账号包含不支持的密文，请先使用主密码重加密')
  })
  if (doc.passwordHistory && (!Array.isArray(doc.passwordHistory) || doc.passwordHistory.some(item => item.value && !isCiphertext(item.value)))) {
    throw new Error('密码历史密文异常')
  }
  if (doc.uris !== undefined) {
    if (!Array.isArray(doc.uris) || doc.uris.length > 50 || doc.uris.some(item =>
      !item || typeof item !== 'object' || Array.isArray(item) ||
      (item.uri && !isCiphertext(item.uri)) ||
      !URI_MATCH_MODES.includes(item.match)
    )) throw new Error('网址列表格式异常')
  }
  if (doc.customFields !== undefined) {
    if (!Array.isArray(doc.customFields) || doc.customFields.length > 50 || doc.customFields.some(item =>
      !item || typeof item !== 'object' || Array.isArray(item) ||
      (item.name && !isCiphertext(item.name)) ||
      (item.value && !isCiphertext(item.value)) ||
      typeof item.hidden !== 'boolean'
    )) throw new Error('自定义字段格式异常')
  }
  if (doc.totpConfig !== undefined) {
    const cfg = doc.totpConfig
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) ||
        !TOTP_ALGORITHMS.includes(cfg.algorithm) ||
        ![6, 8].includes(cfg.digits) ||
        !Number.isSafeInteger(cfg.period) || cfg.period < 10 || cfg.period > 300) {
      throw new Error('TOTP 参数格式异常')
    }
  }
  if (doc.tags !== undefined && (!Array.isArray(doc.tags) || doc.tags.length > 100 || doc.tags.some(tag => typeof tag !== 'string'))) {
    throw new Error('标签格式异常')
  }
  if (doc.passkeys !== undefined) {
    if (doc.templateType !== undefined && doc.templateType !== 'login') throw new Error('仅登录账号支持通行密钥')
    if (!Array.isArray(doc.passkeys) || doc.passkeys.length > 50 || doc.passkeys.some(item =>
      !item || typeof item !== 'object' || Array.isArray(item) ||
      typeof item.id !== 'string' || !item.id || item.id.length > 128 ||
      !item.credentialId || !isCiphertext(item.credentialId) ||
      !item.rpId || !isCiphertext(item.rpId) ||
      !item.privateKey || !isCiphertext(item.privateKey) ||
      ['rpName', 'userHandle', 'userName', 'userDisplayName', 'publicKey'].some(field => item[field] && !isCiphertext(item[field])) ||
      !PASSKEY_ALGORITHMS.includes(item.algorithm) ||
      !Number.isSafeInteger(item.signCount) || item.signCount < 0 ||
      (item.transports !== undefined && (!Array.isArray(item.transports) || item.transports.length > 8 || item.transports.some(t => typeof t !== 'string' || !t || t.length > 32))) ||
      typeof item.discoverable !== 'boolean' ||
      !Number.isFinite(item.createdAt) || item.createdAt < 0 ||
      (item.lastUsedAt !== undefined && (!Number.isFinite(item.lastUsedAt) || item.lastUsedAt < 0))
    )) {
      throw new Error('通行密钥格式异常')
    }
  }
}

function validateStateHeader (state) {
  if (!state || !compatible(state.protocol) || !/^[a-zA-Z0-9-]{8,100}$/.test(state.vaultId || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(state.epoch || '')) throw new Error('不支持的同步协议或密码库标识')
  if (![JOURNAL_WRITER, DEVICE_DELETE_WRITER].includes(state.minWriter)) throw new Error('同步格式需要更新客户端')
  if (!state.records || Array.isArray(state.records) || typeof state.records !== 'object' || Object.keys(state.records).length > 100000) throw new Error('同步记录格式异常')
}
function validateRecordEntries (state, id, entries) {
  if (!isRecord(id) || !Array.isArray(entries) || entries.length < 1 || entries.length > 64) throw new Error('同步记录标识或冲突数量异常')
  entries.forEach(entry => {
    if (entry.parts) {
      if (!Array.isArray(entry.parts) || entry.parts.length < 2 || entry.parts.length > 64 || entry.parts.some(part => part.parts)) throw new Error('字段合并来源格式异常')
      validateState({ protocol: JOURNAL_PROTOCOL, minWriter: state.minWriter || JOURNAL_WRITER, vaultId: state.vaultId, epoch: state.epoch, records: { [id]: entry.parts } })
      if (stable(entry.clock) !== stable(joinClocks(entry.parts.map(part => part.clock)))) throw new Error('字段合并来源版本异常')
    }
    if (!entry.clock || typeof entry.clock !== 'object' || Array.isArray(entry.clock) || !Object.keys(entry.clock).length || Object.keys(entry.clock).length > 100) throw new Error('同步版本格式异常')
    Object.entries(entry.clock).forEach(([device, counter]) => {
      if (!/^[a-zA-Z0-9-]{8,100}$/.test(device) || !Number.isSafeInteger(counter) || counter < 1) throw new Error('同步版本计数异常')
    })
    if (entry.doc !== null && (!entry.doc || entry.doc._id !== id || Array.isArray(entry.doc))) throw new Error('同步文档标识不一致')
    if (entry.doc && id.startsWith('group/')) {
      if (typeof entry.doc.name !== 'string' || entry.doc.name.length > 1000 || (entry.doc.parentId && !isRecord(entry.doc.parentId))) throw new Error('分组数据异常')
    }
    if (entry.doc && id.startsWith('account/')) validateAccountDoc(entry.doc)
    if (entry.doc && id.startsWith('device/')) {
      const writers = [LEGACY_DEVICE_WRITER, JOURNAL_WRITER, DEVICE_DELETE_WRITER]
      if (typeof entry.doc.name !== 'string' || entry.doc.name.length > 80 || !writers.includes(entry.doc.writer) || !Number.isFinite(entry.doc.lastSeen)) throw new Error('设备记录格式异常')
      if (entry.doc.lastSyncedAt !== undefined && !Number.isFinite(entry.doc.lastSyncedAt)) throw new Error('设备同步时间格式异常')
      if (entry.doc.platform !== undefined && (typeof entry.doc.platform !== 'string' || entry.doc.platform.length > 40)) throw new Error('设备平台格式异常')
      if (entry.doc.retired !== undefined && typeof entry.doc.retired !== 'boolean') throw new Error('设备退役状态格式异常')
      if (entry.doc.deleted !== undefined && typeof entry.doc.deleted !== 'boolean') throw new Error('设备删除状态格式异常')
      if (entry.doc.cursor !== undefined) {
        const cursor = entry.doc.cursor
        if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor) || !cursor.uploaded || !cursor.pulled || Array.isArray(cursor.uploaded) || Array.isArray(cursor.pulled)) throw new Error('设备同步游标格式异常')
        for (const clock of [cursor.uploaded, cursor.pulled]) {
          if (Object.keys(clock).length > 100 || Object.entries(clock).some(([device, counter]) => !/^[a-zA-Z0-9-]{8,100}$/.test(device) || !Number.isSafeInteger(counter) || counter < 0)) throw new Error('设备同步游标格式异常')
        }
      }
    }
    if (entry.doc && id.startsWith('recovery/')) {
      const original = entry.doc.original
      if (!original || original._id !== entry.doc.sourceId || !isBusinessRecord(original._id) || !Number.isFinite(entry.doc.deletedAt)) throw new Error('回收记录格式异常')
      validateState({ protocol: JOURNAL_PROTOCOL, minWriter: state.minWriter || JOURNAL_WRITER, vaultId: state.vaultId, epoch: state.epoch, records: { [original._id]: [{ clock: entry.clock, doc: original }] } })
    }
  })
  variants(entries)
}
function validateState (state) {
  validateStateHeader(state)
  Object.entries(state.records).forEach(([id, entries]) => {
    validateRecordEntries(state, id, entries)
  })
  return state
}
function createState (vaultId, epoch, deviceId, docs) {
  const state = { protocol: JOURNAL_PROTOCOL, minWriter: JOURNAL_WRITER, vaultId, epoch, records: {} }
  docs.filter(doc => isRecord(doc._id)).forEach(doc => { state.records[doc._id] = [{ clock: { [deviceId]: 1 }, doc: cleanDoc(doc) }] })
  return validateState(state)
}
function deepEqual (a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false
    return true
  }
  if (Array.isArray(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]
    if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false
  }
  return true
}
function merge (a, b) {
  validateState(a); validateState(b)
  if (a.vaultId !== b.vaultId || a.epoch !== b.epoch) throw new Error('密码库或同步代次已变化，请重新连接')
  const result = clone(a)
  result.protocol = JOURNAL_PROTOCOL
  result.minWriter = Math.max(JOURNAL_WRITER, a.minWriter || JOURNAL_WRITER, b.minWriter || JOURNAL_WRITER)
  Object.entries(b.records).forEach(([id, entries]) => { result.records[id] = variants([...(result.records[id] || []), ...entries]) })
  Object.entries(result.records).forEach(([id, entries]) => {
    if (!id.startsWith('account/') || entries.length < 2 || entries.some(entry => !entry.doc || !entry.base)) return
    if (entries.some(entry => !deepEqual(entry.base, entries[0].base))) return
    const base = entries[0].base
    const keys = new Set([...Object.keys(base), ...entries.flatMap(entry => Object.keys(entry.doc))])
    const changed = entries.map(entry => new Set([...keys].filter(key => !['_id', 'updateAt', 'lastUsedAt'].includes(key) && !deepEqual(entry.doc[key], base[key]))))
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
      if (SENSITIVE_MERGE_FIELDS.some(key => changed[i].has(key)) && SENSITIVE_MERGE_FIELDS.some(key => changed[j].has(key))) return
      if ([...changed[i]].some(key => changed[j].has(key) && !deepEqual(entries[i].doc[key], entries[j].doc[key]))) return
    }
    const doc = clone(base)
    entries.forEach((entry, index) => changed[index].forEach(key => { if (entry.doc[key] === undefined) delete doc[key]; else doc[key] = clone(entry.doc[key]) }))
    doc.updateAt = Math.max(...entries.map(entry => entry.doc.updateAt || 0))
    doc.lastUsedAt = Math.max(...entries.map(entry => entry.doc.lastUsedAt || 0))
    result.records[id] = [{ clock: joinClocks(entries.map(entry => entry.clock)), doc, parts: clone(entries) }]
  })
  return validateState(result)
}
function write (state, deviceId, id, doc) {
  if (!isRecord(id) || !/^[a-zA-Z0-9-]{8,100}$/.test(deviceId)) throw new Error('无效的记录或设备标识')
  const result = clone(state)
  validateStateHeader(result)
  const clock = joinClocks((result.records[id] || []).map(entry => entry.clock))
  clock[deviceId] = (clock[deviceId] || 0) + 1
  const previous = result.records[id] || []
  result.records[id] = [{ clock, doc: doc ? cleanDoc(doc) : null, ...(id.startsWith('account/') && doc && previous.length === 1 && previous[0].doc ? { base: cleanDoc(previous[0].doc) } : {}) }]
  const touched = [id]
  if (!doc && isBusinessRecord(id)) {
    let counter = Object.values(result.records).reduce((max, entries) => entries.reduce((value, entry) => Math.max(value, entry.clock[deviceId] || 0), max), 0)
    previous.filter(entry => entry.doc).forEach(entry => {
      const recoveryId = 'recovery/' + deviceId + '-' + (++counter)
      result.records[recoveryId] = [{ clock: { [deviceId]: counter }, doc: { _id: recoveryId, sourceId: id, original: cleanDoc(entry.doc), deletedAt: Date.now() } }]
      touched.push(recoveryId)
    })
  }
  for (let i = 0; i < touched.length; i++) validateRecordEntries(result, touched[i], result.records[touched[i]])
  return result
}
function conflicts (state) {
  return Object.entries(state.records).filter(([, entries]) => entries.length > 1).map(([id, entries]) => ({ id, entries: clone(entries) }))
}
function materialize (state) {
  // Stable projection keeps unresolved versions available in the conflict screen.
  const docs = Object.entries(state.records).filter(([id]) => isBusinessRecord(id)).map(([, entries]) => entries.find(entry => entry.doc !== null)?.doc).filter(Boolean).map(cleanDoc)
  const groups = new Map(docs.filter(doc => doc._id.startsWith('group/')).map(doc => [doc._id, doc]))
  const missing = docs.some(doc => doc._id.startsWith('account/') && !groups.has(doc.groupId))
  if (missing) {
    const id = 'group/sync-recovered'
    if (!groups.has(id)) { const group = { _id: id, name: '同步恢复的账号', parentId: '', sort: 0 }; docs.push(group); groups.set(id, group) }
    docs.filter(doc => doc._id.startsWith('account/') && !groups.has(doc.groupId)).forEach(doc => { doc.groupId = id })
  }
  groups.forEach(group => {
    const seen = new Set([group._id])
    let parent = group.parentId
    while (parent) {
      if (seen.has(parent) || !groups.has(parent)) { group.parentId = ''; break }
      seen.add(parent); parent = groups.get(parent).parentId
    }
  })
  return docs
}
function reconcile (state, deviceId, docs) {
  let result = state
  const before = new Map(materialize(state).map(doc => [doc._id, doc]))
  const after = new Map(docs.filter(doc => isBusinessRecord(doc._id)).map(doc => [doc._id, cleanDoc(doc)]))
  new Set([...before.keys(), ...after.keys()]).forEach(id => {
    if (!deepEqual(before.get(id) || null, after.get(id) || null)) {
      if ((state.records[id] || []).length > 1) throw new Error('此记录存在同步冲突，请先选择保留版本')
      result = write(result, deviceId, id, after.get(id) || null)
    }
  })
  return result
}
function resolve (state, deviceId, id, index) {
  const entries = state.records[id]
  if (!entries || !Number.isInteger(index) || index < 0 || index >= entries.length) throw new Error('冲突版本已变化，请刷新')
  return write(state, deviceId, id, entries[index].doc)
}
function envelopeHeader (envelope) {
  if (!envelope || envelope.app !== 'utpm-mobile-sync' || !compatible(envelope.protocol) || !/^[0-9a-f]{32}$/i.test(envelope.salt || '') || !/^\$2[aby]\$\d\d\$[./a-zA-Z0-9]{53}$/.test(envelope.passwordHash || '')) throw new Error('同步加密配置异常')
  if (!/^[a-zA-Z0-9-]{8,100}$/.test(envelope.vaultId || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(envelope.epoch || '')) throw new Error('同步标识异常')
  return { app: envelope.app, protocol: envelope.protocol, vaultId: envelope.vaultId, epoch: envelope.epoch, salt: envelope.salt, passwordHash: envelope.passwordHash }
}
function syncUrl (url, allowHttp = false) {
  const parsed = new URL(String(url || '').trim())
  if (parsed.username || parsed.password || parsed.search || parsed.hash || !['https:', 'http:'].includes(parsed.protocol)) throw new Error('请输入不含凭据或查询参数的 WebDAV 目录地址')
  if (parsed.protocol === 'http:' && !allowHttp) throw new Error('HTTP 需要显式启用仅供局域网使用的选项')
  const host = parsed.hostname.toLowerCase()
  if (parsed.protocol === 'http:' && !/^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\[::1\]|[^.]+\.local)$/.test(host)) throw new Error('HTTP 仅允许局域网地址，请使用 HTTPS')
  return parsed.toString().replace(/\/*$/, '/') + 'utpm-sync-v1/'
}
module.exports = { PROTOCOL, WRITER, JOURNAL_PROTOCOL, JOURNAL_WRITER, DEVICE_DELETE_WRITER, FIELDS, byteLength, stable, clone, cleanDoc, isRecord, isBusinessRecord, dominates, joinClocks, validateState, createState, merge, write, conflicts, materialize, reconcile, resolve, envelopeHeader, syncUrl }
