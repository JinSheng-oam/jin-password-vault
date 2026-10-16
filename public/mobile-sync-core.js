'use strict'

// Platform-neutral multi-value register. Times are display-only; clocks decide causality.
const PROTOCOL = 1
const FIELDS = ['title', 'username', 'password', 'remark', 'link', 'totp']
const clone = value => JSON.parse(JSON.stringify(value))
const stable = value => {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}'
  return JSON.stringify(value)
}
const isRecord = id => typeof id === 'string' && /^(account|group)\/[^\s]{1,200}$/.test(id)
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
  entries.forEach(entry => {
    const key = stable(entry.clock)
    if (unique.has(key) && stable(unique.get(key).doc) !== stable(entry.doc)) throw new Error('同一同步版本包含不同数据')
    unique.set(key, clone(entry))
  })
  const all = [...unique.values()]
  return all.filter(entry => !all.some(other => dominates(other.clock, entry.clock))).sort((a, b) => stable(a.clock).localeCompare(stable(b.clock)))
}
function validateState (state) {
  if (!state || state.protocol !== PROTOCOL || !/^[a-zA-Z0-9-]{8,100}$/.test(state.vaultId || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(state.epoch || '')) throw new Error('不支持的同步协议或密码库标识')
  if (!state.records || Array.isArray(state.records) || typeof state.records !== 'object' || Object.keys(state.records).length > 100000) throw new Error('同步记录格式异常')
  Object.entries(state.records).forEach(([id, entries]) => {
    if (!isRecord(id) || !Array.isArray(entries) || entries.length < 1 || entries.length > 64) throw new Error('同步记录标识或冲突数量异常')
    entries.forEach(entry => {
      if (!entry.clock || typeof entry.clock !== 'object' || Array.isArray(entry.clock) || !Object.keys(entry.clock).length || Object.keys(entry.clock).length > 100) throw new Error('同步版本格式异常')
      Object.entries(entry.clock).forEach(([device, counter]) => {
        if (!/^[a-zA-Z0-9-]{8,100}$/.test(device) || !Number.isSafeInteger(counter) || counter < 1) throw new Error('同步版本计数异常')
      })
      if (entry.doc !== null && (!entry.doc || entry.doc._id !== id || Array.isArray(entry.doc))) throw new Error('同步文档标识不一致')
      if (entry.doc && id.startsWith('group/')) {
        if (typeof entry.doc.name !== 'string' || entry.doc.name.length > 1000 || (entry.doc.parentId && !isRecord(entry.doc.parentId))) throw new Error('分组数据异常')
      }
      if (entry.doc && id.startsWith('account/')) {
        if (!String(entry.doc.groupId || '').startsWith('group/')) throw new Error('账号缺少有效分组')
        FIELDS.forEach(field => {
          if (entry.doc[field] && (typeof entry.doc[field] !== 'string' || !/^v2:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i.test(entry.doc[field]))) throw new Error('账号包含不支持的密文，请先在电脑解锁迁移')
        })
        if (entry.doc.passwordHistory && (!Array.isArray(entry.doc.passwordHistory) || entry.doc.passwordHistory.some(item => item.value && !/^v2:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i.test(item.value)))) throw new Error('密码历史密文异常')
      }
    })
    variants(entries)
  })
  return state
}
function createState (vaultId, epoch, deviceId, docs) {
  const state = { protocol: PROTOCOL, vaultId, epoch, records: {} }
  docs.filter(doc => isRecord(doc._id)).forEach(doc => { state.records[doc._id] = [{ clock: { [deviceId]: 1 }, doc: cleanDoc(doc) }] })
  return validateState(state)
}
function merge (a, b) {
  validateState(a); validateState(b)
  if (a.vaultId !== b.vaultId || a.epoch !== b.epoch) throw new Error('密码库或同步代次已变化，请重新连接')
  const result = clone(a)
  Object.entries(b.records).forEach(([id, entries]) => { result.records[id] = variants([...(result.records[id] || []), ...entries]) })
  return validateState(result)
}
function write (state, deviceId, id, doc) {
  if (!isRecord(id) || !/^[a-zA-Z0-9-]{8,100}$/.test(deviceId)) throw new Error('无效的记录或设备标识')
  const result = clone(state)
  const clock = joinClocks((result.records[id] || []).map(entry => entry.clock))
  clock[deviceId] = (clock[deviceId] || 0) + 1
  result.records[id] = [{ clock, doc: doc ? cleanDoc(doc) : null }]
  return validateState(result)
}
function conflicts (state) {
  return Object.entries(state.records).filter(([, entries]) => entries.length > 1).map(([id, entries]) => ({ id, entries: clone(entries) }))
}
function materialize (state) {
  // Stable projection keeps unresolved versions available in the conflict screen.
  const docs = Object.entries(state.records).map(([, entries]) => entries.find(entry => entry.doc !== null)?.doc).filter(Boolean).map(cleanDoc)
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
  let result = clone(state)
  const before = new Map(materialize(state).map(doc => [doc._id, doc]))
  const after = new Map(docs.filter(doc => isRecord(doc._id)).map(doc => [doc._id, cleanDoc(doc)]))
  new Set([...before.keys(), ...after.keys()]).forEach(id => {
    if (stable(before.get(id) || null) !== stable(after.get(id) || null)) {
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
  if (!envelope || envelope.app !== 'utpm-mobile-sync' || envelope.protocol !== PROTOCOL || !/^[0-9a-f]{32}$/i.test(envelope.salt || '') || !/^\$2[aby]\$\d\d\$[./a-zA-Z0-9]{53}$/.test(envelope.passwordHash || '')) throw new Error('同步加密配置异常')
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
module.exports = { PROTOCOL, FIELDS, stable, clone, cleanDoc, isRecord, dominates, joinClocks, validateState, createState, merge, write, conflicts, materialize, reconcile, resolve, envelopeHeader, syncUrl }
