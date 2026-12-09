'use strict'

const core = require('./mobile-sync-core')
const MAX_SNAPSHOTS = 12
const SNAPSHOT_BUDGET = 8 * 1024 * 1024
const rows = (state, prefix) => Object.entries(state.records).filter(([id]) => id.startsWith(prefix)).flatMap(([, entries]) => entries.filter(entry => entry.doc).map(entry => core.clone(entry.doc)))
const relevant = state => Object.fromEntries(Object.entries(state.records).filter(([id]) => !id.startsWith('device/')))
const stripLastUsed = doc => {
  if (!doc || !Object.prototype.hasOwnProperty.call(doc, 'lastUsedAt')) return doc
  const copy = { ...doc }
  delete copy.lastUsedAt
  return copy
}
const sameEntriesIgnoringLastUsed = (left = [], right = []) => {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) {
    const a = left[i]; const b = right[i]
    if (!a || !b) return false
    if (a.doc === null || b.doc === null) {
      if (a.doc !== b.doc) return false
      continue
    }
    if (core.stable(stripLastUsed(a.doc)) !== core.stable(stripLastUsed(b.doc))) return false
  }
  return true
}
const changed = (a, b) => {
  if (a.epoch !== b.epoch || a.protocol !== b.protocol) return true
  const aKeys = Object.keys(a.records || {}).filter(id => !id.startsWith('device/'))
  const bKeys = Object.keys(b.records || {}).filter(id => !id.startsWith('device/'))
  if (aKeys.length !== bKeys.length) return true
  for (let i = 0; i < aKeys.length; i++) {
    const id = aKeys[i]
    if (!Object.prototype.hasOwnProperty.call(b.records, id)) return true
    if (a.records[id] !== b.records[id] && !sameEntriesIgnoringLastUsed(a.records[id], b.records[id])) return true
  }
  return false
}
const DEVICE_RECENT_WINDOW = 30 * 24 * 60 * 60 * 1000
const knownPlatforms = new Set(['uTools', 'Windows', 'Edge', 'Chrome', 'Android'])
const genericDeviceNames = new Set(['uTools', 'Windows', 'Edge', 'Chrome', 'Android', '当前设备', 'Desktop', 'Edge 浏览器', 'Chrome 浏览器', '未命名设备'])
const OEM_NOISE_PATTERN = /^(to be filled by o\.e\.m\.|system product name|system manufacturer|default string|not specified|none|unknown|oem)$/i

function cleanDeviceToken (value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  if (!text || OEM_NOISE_PATTERN.test(text)) return ''
  return text
}

function formatDeviceLabel ({ fallback = '当前设备', brand = '', model = '', host = '', os = '' } = {}) {
  const cleanBrand = cleanDeviceToken(brand)
  const cleanModel = cleanDeviceToken(model)
  const cleanHost = cleanDeviceToken(host)
  const cleanOs = cleanDeviceToken(os)
  let hardware = cleanModel
  if (cleanBrand && cleanModel) {
    hardware = cleanModel.toLowerCase().startsWith(cleanBrand.toLowerCase()) ? cleanModel : `${cleanBrand} ${cleanModel}`
  } else if (cleanBrand && !cleanModel) {
    hardware = cleanBrand
  }
  let label = ''
  if (hardware && cleanHost) {
    const lowHardware = hardware.toLowerCase()
    const lowHost = cleanHost.toLowerCase()
    if (lowHardware === lowHost || lowHardware.includes(lowHost)) label = hardware
    else if (lowHost.includes(lowHardware)) label = cleanHost
    else label = `${hardware} (${cleanHost})`
  } else {
    label = hardware || cleanHost || (cleanOs ? `${fallback} (${cleanOs})` : fallback)
  }
  return label.slice(0, 80)
}
function isDeviceRetired (state, deviceId) {
  return (state?.records?.['device/' + deviceId] || []).some(entry => entry.doc?.retired === true || entry.doc?.deleted === true)
}
function deviceList (state, currentDeviceId = '', now = Date.now()) {
  return Object.entries(state.records || {}).filter(([id]) => id.startsWith('device/')).flatMap(([id, entries]) => {
    const docs = entries.filter(entry => entry.doc).map(entry => entry.doc)
    if (!docs.length || docs.some(doc => doc.deleted === true)) return []
    const retiredDocs = docs.filter(doc => doc.retired === true)
    const latest = [...docs].sort((left, right) =>
      Math.max(right.lastSeen || 0, right.lastSyncedAt || 0) - Math.max(left.lastSeen || 0, left.lastSyncedAt || 0) ||
      core.stable(left).localeCompare(core.stable(right))
    )[0]
    const lastSeen = Math.max(...docs.map(doc => doc.lastSeen || 0))
    const lastSyncedAt = Math.max(...docs.map(doc => doc.lastSyncedAt || 0))
    const deviceId = id.slice('device/'.length)
    const retired = retiredDocs.length > 0
    const current = Boolean(currentDeviceId && currentDeviceId === deviceId)
    const status = retired ? 'retired' : current ? 'current' : lastSeen > 0 && now - lastSeen <= DEVICE_RECENT_WINDOW ? 'recent' : 'inactive'
    const platform = latest.platform || (knownPlatforms.has(latest.name) ? latest.name : '')
    return [{
      _id: id,
      name: latest.name || '未命名设备',
      platform,
      deviceSuffix: deviceId.slice(-8),
      lastSeen,
      lastSyncedAt,
      retired,
      current,
      status,
      conflicted: entries.length > 1,
      versions: entries.length,
      cursor: latest.cursor ? core.clone(latest.cursor) : null
    }]
  }).sort((left, right) => {
    const rank = { current: 0, recent: 1, inactive: 2, retired: 3 }
    return rank[left.status] - rank[right.status] || right.lastSeen - left.lastSeen || left._id.localeCompare(right._id)
  })
}
function stats (state) {
  const entries = Object.values(state.records).flat()
  return { protocol: state.protocol, minWriter: state.minWriter || core.JOURNAL_WRITER, records: Object.keys(state.records).length, accounts: core.materialize(state).filter(doc => doc._id.startsWith('account/')).length, tombstones: entries.filter(entry => entry.doc === null).length, devices: deviceList(state), recovery: rows(state, 'recovery/').length, bytes: core.byteLength(JSON.stringify(state)), conflicts: core.conflicts(state).length }
}
function contentClock (state) {
  const clock = {}
  Object.entries(state.records || {}).filter(([id]) => !id.startsWith('device/')).forEach(([, entries]) => {
    entries.forEach(entry => Object.entries(entry.clock || {}).forEach(([device, counter]) => { clock[device] = Math.max(clock[device] || 0, counter) }))
  })
  return clock
}
function heartbeat (state, deviceId, name, now = Date.now(), options = {}) {
  const id = 'device/' + deviceId
  if (isDeviceRetired(state, deviceId)) return state
  const oldDocs = (state.records[id] || []).filter(entry => entry.doc).map(entry => entry.doc)
  const old = oldDocs.sort((left, right) => Math.max(right.lastSeen || 0, right.lastSyncedAt || 0) - Math.max(left.lastSeen || 0, left.lastSyncedAt || 0))[0]
  const cursor = options.cursor ? core.clone(options.cursor) : old?.cursor
  const cursorChanged = Boolean(options.cursor && core.stable(options.cursor) !== core.stable(old?.cursor || null))
  const heartbeatDue = !old || now - old.lastSeen >= 15 * 60000
  const syncDue = Boolean(options.cursor && (!old?.lastSyncedAt || now - old.lastSyncedAt >= 15 * 60000))
  const platformChanged = Boolean(options.platform && old?.platform !== options.platform)
  const candidateName = String(name || options.platform || '当前设备').trim().slice(0, 80)
  const shouldUpgradeName = !old?.name || (genericDeviceNames.has(old.name) && candidateName && !genericDeviceNames.has(candidateName) && candidateName !== old.name)
  const resolvedName = shouldUpgradeName ? candidateName : String(old.name).slice(0, 80)
  const nameChanged = Boolean(old && resolvedName !== old.name)
  if (old && !cursorChanged && !heartbeatDue && !syncDue && !platformChanged && !nameChanged) return state
  return core.write(state, deviceId, id, {
    _id: id,
    name: resolvedName,
    ...(options.platform || old?.platform ? { platform: options.platform || old?.platform } : {}),
    writer: Math.max(core.JOURNAL_WRITER, state.minWriter || core.JOURNAL_WRITER),
    lastSeen: heartbeatDue || cursorChanged ? now : old.lastSeen,
    retired: false,
    ...(cursor ? {cursor} : {}),
    ...(cursorChanged || syncDue ? {lastSyncedAt: now} : old?.lastSyncedAt ? {lastSyncedAt: old.lastSyncedAt} : {})
  })
}
function recordSyncCursor (state, remoteState, deviceId, name, mode, now = Date.now(), options = {}) {
  if (isDeviceRetired(state, deviceId)) {
    throw Object.assign(new Error('此设备已退役，不能继续同步。请在另一台活动设备上重新启用本机记录'), { code: 'SYNC_DEVICE_RETIRED' })
  }
  const id = 'device/' + deviceId
  const old = state.records[id]?.find(entry => entry.doc)?.doc
  const cursor = {
    uploaded: mode === 'bidirectional' ? contentClock(state) : core.clone(old?.cursor?.uploaded || {}),
    pulled: core.joinClocks([old?.cursor?.pulled || {}, contentClock(remoteState)])
  }
  const platform = options.platform || (knownPlatforms.has(name) ? name : old?.platform || '')
  return heartbeat(state, deviceId, name, now, { cursor, ...(platform ? { platform } : {}) })
}
const snapshotRowBytes = new WeakMap()
const measureSnapshotRowBytes = row => {
  let cached = snapshotRowBytes.get(row)
  if (cached === undefined) {
    cached = core.byteLength(JSON.stringify(row))
    snapshotRowBytes.set(row, cached)
  }
  return cached
}
function snapshot (history, state, reason, id, now = Date.now(), options = {}) {
  if (!state || !Object.keys(state.records).length) return history || []
  if (history?.length && core.stable(history[0].state) === core.stable(state)) return history
  let size = core.byteLength(JSON.stringify(state))
  if (size > SNAPSHOT_BUDGET && options.nextState) {
    const selected = Object.fromEntries(Object.entries(state.records).filter(([key, entries]) => !key.startsWith('device/') && core.stable(entries.map(entry => entry.doc)) !== core.stable((options.nextState.records[key] || []).map(entry => entry.doc))))
    const groups = core.materialize(state).filter(doc => doc._id.startsWith('group/'))
    groups.forEach(doc => { if (state.records[doc._id]) selected[doc._id] = state.records[doc._id] })
    if (!Object.keys(selected).length) return history || []
    state = { ...state, records: selected }
    size = core.byteLength(JSON.stringify(state)); reason += '（受影响记录）'
  }
  if (size > SNAPSHOT_BUDGET) {
    if (options.externalBackupVerified) return history || []
    throw Object.assign(new Error('本次恢复快照超过 8 MiB，请分批操作，或先保留完整加密备份再重新连接'), { code: 'SYNC_SIZE' })
  }
  const result = [{ id, createdAt: now, reason, state: core.clone(state) }, ...(history || [])].slice(0, MAX_SNAPSHOTS)
  let totalBytes = 2 + Math.max(0, result.length - 1)
  for (let i = 0; i < result.length; i++) totalBytes += measureSnapshotRowBytes(result[i])
  while (totalBytes > SNAPSHOT_BUDGET && result.length > 1) {
    const dropped = result.pop()
    totalBytes -= measureSnapshotRowBytes(dropped) + 1
  }
  return result
}
function mergeSnapshots (a = [], b = []) {
  if (!Array.isArray(b) || b.length > MAX_SNAPSHOTS) throw new Error('备份快照格式异常')
  for (const row of b) {
    if (typeof row.id !== 'string' || row.id.length > 100 || !Number.isFinite(row.createdAt) || typeof row.reason !== 'string' || row.reason.length > 100) throw new Error('备份快照格式异常')
    core.validateState(row.state)
  }
  const all = [...new Map([...a, ...b].map(row => [row.id, row])).values()].sort((x, y) => y.createdAt - x.createdAt).slice(0, MAX_SNAPSHOTS)
  while (all.length > 1 && core.byteLength(JSON.stringify(all)) > SNAPSHOT_BUDGET) all.pop()
  if (core.byteLength(JSON.stringify(all)) > SNAPSHOT_BUDGET) throw new Error('备份快照过大')
  return all
}
const selectable = state => [...core.materialize(state).map(doc => ({ id: doc._id, doc })), ...rows(state, 'recovery/').map(item => ({ id: item._id, doc: item.original }))]
function restore (state, deviceId, source, ids) {
  core.validateState(source)
  if (state.vaultId !== source.vaultId || state.epoch !== source.epoch) throw new Error('快照属于其他密码库或代次，请使用对应加密备份')
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || new Set(ids).size !== ids.length) throw new Error('请选择 1 至 1000 条恢复记录')
  const docs = new Map(selectable(source).map(row => [row.id, row.doc]))
  if (new Set(ids.map(id => docs.get(id)?._id)).size !== ids.length) throw new Error('同一记录请选择一个快照版本后恢复')
  const groupDocs = new Map([...docs.values()].filter(doc => doc._id.startsWith('group/')).map(doc => [doc._id, doc]))
  let next = state
  const selected = new Set(ids)
  ids.forEach(id => {
    const doc = docs.get(id)
    if (!doc || (next.records[doc._id] || []).length > 1) throw new Error('恢复记录不存在或存在同步冲突')
    if (doc.groupId && !core.materialize(next).some(group => group._id === doc.groupId)) selected.add(doc.groupId)
  })
  // Restore parents before accounts; never overwrite an unrelated active group.
  const restoreGroup = (id, seen = new Set(), force = false) => {
    if (!force && core.materialize(next).some(doc => doc._id === id)) return
    if (seen.has(id)) throw new Error('快照分组存在循环')
    seen.add(id)
    const doc = groupDocs.get(id)
    if (!doc || !id.startsWith('group/') || (next.records[id] || []).length > 1) throw new Error('快照分组不可恢复')
    if (doc.parentId) restoreGroup(doc.parentId, seen)
    next = core.write(next, deviceId, id, doc)
  }
  for (const id of selected) if (id.startsWith('group/')) restoreGroup(id, new Set(), ids.includes(id))
  for (const id of ids) {
    const doc = docs.get(id)
    if (doc._id.startsWith('account/')) next = core.write(next, deviceId, doc._id, doc)
    else if (id.startsWith('recovery/')) restoreGroup(doc._id, new Set(), true)
  }
  return next
}
function checkpoint (state, deviceId, epoch) {
  if (core.conflicts(state).length) throw new Error('请先处理全部冲突')
  const next = core.createState(state.vaultId, epoch, deviceId, core.materialize(state))
  next.protocol = core.JOURNAL_PROTOCOL
  next.minWriter = Math.max(core.JOURNAL_WRITER, state.minWriter || core.JOURNAL_WRITER)
  for (const doc of rows(state, 'recovery/')) next.records[doc._id] = [{ clock: { [deviceId]: 1 }, doc }]
  return core.validateState(next)
}
function recoveryRestore (state, deviceId, id, groupId) {
  const item = rows(state, 'recovery/').find(doc => doc._id === id)
  if (!item || state.records[id].length !== 1) throw new Error('回收记录已变化，请刷新')
  if (state.records[item.sourceId]?.some(entry => entry.doc) || state.records[item.sourceId]?.length > 1) throw new Error('原记录已存在或存在冲突，未覆盖')
  const doc = core.clone(item.original)
  if (groupId && doc._id.startsWith('account/')) doc.groupId = groupId
  if (doc.groupId && !core.materialize(state).some(group => group._id === doc.groupId)) throw new Error('请先恢复原分组或选择目标分组')
  return core.write(core.write(state, deviceId, doc._id, doc), deviceId, id, null)
}
function inspect (local, deviceId = local.deviceId || '') {
  return {
    ...stats(local.state),
    devices: deviceList(local.state, deviceId),
    revision: local.managementRevision || 0,
    snapshots: (local.snapshots || []).map(({ id, createdAt, reason, state, accounts, epoch, envelope }) => ({
      id,
      createdAt,
      reason,
      accounts: Number.isFinite(accounts) ? accounts : stats(state).accounts,
      epoch: epoch || state?.epoch || envelope?.epoch || ''
    })),
    recovery: rows(local.state, 'recovery/').slice(0, 100).map(doc => ({ id: doc._id, sourceId: doc.sourceId, deletedAt: doc.deletedAt, type: doc.original.templateType || (doc.sourceId.startsWith('group/') ? 'group' : 'login') }))
  }
}
function differences (entries) {
  const labels = {
    title: '名称',
    name: '分组或设备名称',
    username: '用户名',
    password: '密码',
    passwordHistory: '密码历史',
    totp: 'TOTP 密钥',
    totpConfig: 'TOTP 参数',
    link: '主网址',
    uris: '网址列表',
    remark: '备注',
    groupId: '分组',
    parentId: '上级分组',
    favorite: '收藏',
    templateType: '类型',
    tags: '标签',
    cardholder: '持卡人',
    number: '卡号',
    expMonth: '有效期月',
    expYear: '有效期年',
    cvv: '安全码',
    pin: 'PIN 码',
    content: '便签正文',
    fullName: '姓名',
    idNumber: '证件号',
    phone: '手机号',
    email: '邮箱',
    address: '地址',
    customFields: '自定义字段',
    passkeys: '通行密钥'
  }
  const result = Object.entries(labels).filter(([key]) => new Set(entries.map(entry => core.stable(entry.doc?.[key]))).size > 1).map(([, label]) => label)
  if (entries.some(entry => !entry.doc)) result.unshift('删除状态')
  return result
}
function preview (local, params) {
  const item = (local.snapshots || []).find(row => row.id === params.snapshotId)
  if (!item) throw new Error('快照已变化，请刷新')
  const offset = params.offset || 0
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw new Error('快照分页无效')
  const all = selectable(item.state)
  return { revision: local.managementRevision || 0, offset, total: all.length, rows: all.slice(offset, offset + 1000) }
}
function apply (local, deviceId, params) {
  if (params.confirmed !== true) throw new Error('请先预览并明确确认此操作')
  if (params.revision !== (local.managementRevision || 0)) throw new Error('密码库已变化，请刷新后重新确认')
  let state = local.state
  if (params.action === 'restore') {
    const item = (local.snapshots || []).find(row => row.id === params.snapshotId)
    if (!item) throw new Error('快照已变化，请刷新')
    state = restore(state, deviceId, item.state, params.ids)
  } else if (params.action === 'recovery.restore') state = recoveryRestore(state, deviceId, params.id, params.groupId)
  else if (params.action === 'recovery.purge') {
    if (!rows(state, 'recovery/').some(doc => doc._id === params.id)) throw new Error('回收记录已变化')
    state = core.write(state, deviceId, params.id, null)
  } else if (params.action === 'device.rename' || params.action === 'device.retire' || params.action === 'device.reactivate' || params.action === 'device.delete') {
    const docs = (state.records[params.id] || []).filter(entry => entry.doc).map(entry => entry.doc)
    if (typeof params.id !== 'string' || !params.id.startsWith('device/') || !docs.length) throw new Error('设备记录已变化，请刷新')
    const protectedAction = ['device.retire', 'device.reactivate', 'device.delete'].includes(params.action)
    if (protectedAction && params.id === 'device/' + deviceId) throw new Error('不能退役、重新启用或删除当前设备记录')
    if (docs.some(doc => doc.deleted === true)) throw new Error('此设备记录已删除，不能继续操作')
    if (params.action === 'device.rename' && (typeof params.name !== 'string' || !params.name.trim() || params.name.length > 80)) throw new Error('设备名称需为 1 至 80 个字符')
    if (params.action === 'device.delete') {
      const target = deviceList(state, deviceId).find(row => row._id === params.id)
      if (!target || (!target.retired && target.status !== 'inactive')) throw new Error('设备最近 30 天内有同步，请先退役后再删除')
    }
    const retired = isDeviceRetired(state, params.id.slice('device/'.length))
    const item = docs.sort((left, right) => Math.max(right.lastSeen || 0, right.lastSyncedAt || 0) - Math.max(left.lastSeen || 0, left.lastSyncedAt || 0))[0]
    const next = params.action === 'device.rename'
      ? { ...item, name: params.name.trim(), ...(retired ? { retired: true } : {}) }
      : params.action === 'device.delete'
        ? { _id: item._id, name: '已删除设备', writer: core.DEVICE_DELETE_WRITER, lastSeen: 0, retired: true, deleted: true }
        : { ...item, retired: params.action === 'device.retire' }
    if (params.action === 'device.delete') state = core.validateState({ ...state, minWriter: core.DEVICE_DELETE_WRITER })
    state = core.write(state, deviceId, params.id, next)
  } else throw new Error('不支持的同步维护操作')
  return { ...local, state, pending: (local.pending || 0) + 1 }
}
async function inspectWithTitles (local, deviceId, readTitle) {
  const result = inspect(local, deviceId)
  const recoveryRows = rows(local.state, 'recovery/')
  for (const row of result.recovery) {
    const doc = recoveryRows.find(item => item._id === row.id).original
    row.title = doc.name || (await readTitle(doc)) || ''
  }
  return result
}

async function previewWithTitles (local, params, readTitle) {
  const { rows: previewRows, ...meta } = preview(local, params)
  const items = await Promise.all(previewRows.map(async row => ({
    id: row.id,
    title: row.doc.name || (await readTitle(row.doc)) || '',
    type: row.doc.templateType || 'login'
  })))
  return { ...meta, items }
}

module.exports = { stats, heartbeat, contentClock, recordSyncCursor, snapshot, mergeSnapshots, restore, checkpoint, recoveryRestore, rows, deviceList, isDeviceRetired, changed, inspect, inspectWithTitles, apply, differences, selectable, preview, previewWithTitles, formatDeviceLabel }
