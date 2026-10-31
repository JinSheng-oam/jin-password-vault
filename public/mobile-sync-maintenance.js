'use strict'

const core = require('./mobile-sync-core')
const MAX_SNAPSHOTS = 12
const SNAPSHOT_BUDGET = 8 * 1024 * 1024
const rows = (state, prefix) => Object.entries(state.records).filter(([id]) => id.startsWith(prefix)).flatMap(([, entries]) => entries.filter(entry => entry.doc).map(entry => core.clone(entry.doc)))
const relevant = state => Object.fromEntries(Object.entries(state.records).filter(([id]) => !id.startsWith('device/')))
const changed = (a, b) => a.epoch !== b.epoch || a.protocol !== b.protocol || core.stable(relevant(a)) !== core.stable(relevant(b))
function stats (state) {
  const entries = Object.values(state.records).flat()
  return { protocol: state.protocol, minWriter: state.minWriter || 1, records: Object.keys(state.records).length, accounts: core.materialize(state).filter(doc => doc._id.startsWith('account/')).length, tombstones: entries.filter(entry => entry.doc === null).length, devices: rows(state, 'device/'), recovery: rows(state, 'recovery/').length, bytes: core.byteLength(JSON.stringify(state)), conflicts: core.conflicts(state).length }
}
function upgrade (state, protocol = 2) {
  if (protocol !== 2 && protocol !== core.JOURNAL_PROTOCOL) throw new Error('不支持的同步协议升级')
  return core.validateState({ ...core.clone(state), protocol, minWriter: protocol === core.JOURNAL_PROTOCOL ? core.JOURNAL_WRITER : core.WRITER })
}
function contentClock (state) {
  const clock = {}
  Object.entries(state.records || {}).filter(([id]) => !id.startsWith('device/')).forEach(([, entries]) => {
    entries.forEach(entry => Object.entries(entry.clock || {}).forEach(([device, counter]) => { clock[device] = Math.max(clock[device] || 0, counter) }))
  })
  return clock
}
function heartbeat (state, deviceId, name, now = Date.now(), options = {}) {
  if (state.protocol < 2) return state
  const id = 'device/' + deviceId
  const old = state.records[id]?.find(entry => entry.doc)?.doc
  const cursor = options.cursor ? core.clone(options.cursor) : old?.cursor
  const cursorChanged = Boolean(options.cursor && core.stable(options.cursor) !== core.stable(old?.cursor || null))
  const heartbeatDue = !old || old.retired || now - old.lastSeen >= 15 * 60000
  const syncDue = Boolean(options.cursor && (!old?.lastSyncedAt || now - old.lastSyncedAt >= 15 * 60000))
  if (old && !cursorChanged && !heartbeatDue && !syncDue) return state
  return core.write(state, deviceId, id, {
    _id: id,
    name: String(old?.name || name).slice(0, 80),
    writer: state.protocol === core.JOURNAL_PROTOCOL ? core.JOURNAL_WRITER : core.WRITER,
    lastSeen: heartbeatDue || cursorChanged ? now : old.lastSeen,
    retired: false,
    ...(cursor ? {cursor} : {}),
    ...(cursorChanged || syncDue ? {lastSyncedAt: now} : old?.lastSyncedAt ? {lastSyncedAt: old.lastSyncedAt} : {})
  })
}
function recordSyncCursor (state, remoteState, deviceId, name, mode, now = Date.now()) {
  if (state.protocol < 2 || remoteState.protocol < 2) return state
  const id = 'device/' + deviceId
  const old = state.records[id]?.find(entry => entry.doc)?.doc
  const cursor = {
    uploaded: mode === 'bidirectional' ? contentClock(state) : core.clone(old?.cursor?.uploaded || {}),
    pulled: core.joinClocks([old?.cursor?.pulled || {}, contentClock(remoteState)])
  }
  return heartbeat(state, deviceId, name, now, {cursor})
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
  while (core.byteLength(JSON.stringify(result)) > SNAPSHOT_BUDGET && result.length > 1) result.pop()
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
  next.protocol = state.protocol
  if (state.protocol >= 2) {
    next.minWriter = state.protocol === core.JOURNAL_PROTOCOL ? core.JOURNAL_WRITER : core.WRITER
    for (const doc of rows(state, 'recovery/')) next.records[doc._id] = [{ clock: { [deviceId]: 1 }, doc }]
  }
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
function inspect (local) {
  return { ...stats(local.state), revision: local.managementRevision || 0, snapshots: (local.snapshots || []).map(({ id, createdAt, reason, state }) => ({ id, createdAt, reason, accounts: stats(state).accounts, epoch: state.epoch })), recovery: rows(local.state, 'recovery/').slice(0, 100).map(doc => ({ id: doc._id, sourceId: doc.sourceId, deletedAt: doc.deletedAt, type: doc.original.templateType || (doc.sourceId.startsWith('group/') ? 'group' : 'login') })) }
}
function differences (entries) {
  const labels = { title: '名称', name: '分组或设备名称', username: '用户名', password: '密码', passwordHistory: '密码历史', totp: 'TOTP', link: '网址', remark: '备注', groupId: '分组', parentId: '上级分组', favorite: '收藏', templateType: '类型', tags: '标签' }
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
  if (params.action === 'upgrade') state = heartbeat(upgrade(state, params.protocol || 2), deviceId, params.name || '当前设备')
  else if (params.action === 'restore') {
    const item = (local.snapshots || []).find(row => row.id === params.snapshotId)
    if (!item) throw new Error('快照已变化，请刷新')
    state = restore(state, deviceId, item.state, params.ids)
  } else if (params.action === 'recovery.restore') state = recoveryRestore(state, deviceId, params.id, params.groupId)
  else if (params.action === 'recovery.purge') {
    if (!rows(state, 'recovery/').some(doc => doc._id === params.id)) throw new Error('回收记录已变化')
    state = core.write(state, deviceId, params.id, null)
  } else if (params.action === 'device.rename' || params.action === 'device.retire') {
    const item = rows(state, 'device/').find(doc => doc._id === params.id)
    if (!item || (state.records[params.id] || []).length !== 1) throw new Error('设备记录已变化，请刷新')
    if (params.action === 'device.retire' && params.id === 'device/' + deviceId) throw new Error('不能退役当前设备')
    if (params.action === 'device.rename' && (typeof params.name !== 'string' || !params.name.trim() || params.name.length > 80)) throw new Error('设备名称需为 1 至 80 个字符')
    state = core.write(state, deviceId, params.id, { ...item, ...(params.action === 'device.retire' ? { retired: true } : { name: params.name.trim() }) })
  } else throw new Error('不支持的同步维护操作')
  return { ...local, state, pending: (local.pending || 0) + 1, ...(params.action === 'upgrade' ? { protocolUpgradePending: true } : {}) }
}
module.exports = { stats, upgrade, heartbeat, contentClock, recordSyncCursor, snapshot, mergeSnapshots, restore, checkpoint, recoveryRestore, rows, changed, inspect, apply, differences, selectable, preview }
