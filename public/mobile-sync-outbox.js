'use strict'

const copy = value => {
  if (value == null || typeof value !== 'object') return value
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value))
}
const copyClock = clock => clock && typeof clock === 'object' ? { ...clock } : {}

const maxDeviceCounter = (versions, deviceId) =>
  Math.max(0, ...(versions || []).map(version => Number(version.clock?.[deviceId]) || 0))

const mergeClock = versions => {
  const clock = {}
  for (const version of versions || []) {
    for (const [deviceId, counter] of Object.entries(version.clock || {})) {
      clock[deviceId] = Math.max(clock[deviceId] || 0, Number(counter) || 0)
    }
  }
  return clock
}

function collectLocalChanges (previousState, nextState, deviceId) {
  if (!previousState || !nextState || previousState.vaultId !== nextState.vaultId || previousState.epoch !== nextState.epoch) return []
  const ids = new Set([...Object.keys(previousState.records || {}), ...Object.keys(nextState.records || {})])
  const changes = []
  for (const recordId of ids) {
    const previous = previousState.records?.[recordId] || []
    const next = nextState.records?.[recordId] || []
    const previousCounter = maxDeviceCounter(previous, deviceId)
    const nextCounter = maxDeviceCounter(next, deviceId)
    if (nextCounter <= previousCounter) continue
    const matching = next.filter(item => (Number(item.clock?.[deviceId]) || 0) === nextCounter)
    const version = matching[matching.length - 1]
    if (!version) continue
    changes.push({
      recordId,
      operation: version.doc ? 'upsert' : 'delete',
      baseClock: mergeClock(previous),
      clock: copyClock(version.clock),
      payload: copy(version.doc || null)
    })
  }
  return changes
}

const emptyOutbox = () => ({version: 1, nextCounter: 1, entries: []})

function normalizeOutbox (outbox) {
  if (!outbox || outbox.version !== 1 || !Array.isArray(outbox.entries)) return emptyOutbox()
  return {
    version: 1,
    nextCounter: Math.max(1, Number(outbox.nextCounter) || 1),
    entries: outbox.entries.filter(entry => entry && typeof entry.id === 'string' && typeof entry.recordId === 'string')
  }
}

function appendEntry (result, change, {deviceId, now = Date.now, idFor = (id, counter) => `${id}:${counter}`}, encryptedPayload) {
  const entries = result.entries
  let firstPrev = null
  let maxRetry = 0
  let writeIdx = 0
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i]
    if (item.recordId === change.recordId) {
      if (!firstPrev) firstPrev = item
      const r = Number(item.retryCount) || 0
      if (r > maxRetry) maxRetry = r
    } else {
      entries[writeIdx++] = item
    }
  }
  entries.length = writeIdx
  const counter = result.nextCounter++
  const entry = {
    id: idFor(deviceId, counter),
    deviceId,
    counter,
    recordId: change.recordId,
    operation: change.operation,
    baseClock: copyClock(firstPrev?.baseClock || change.baseClock),
    clock: copyClock(change.clock),
    createdAt: Number(firstPrev?.createdAt) || now(),
    retryCount: maxRetry,
    encryptedPayload
  }
  entries.push(entry)
}

function appendOutboxSync (outbox, changes, options = {}) {
  const {encryptPayload} = options
  if (typeof encryptPayload !== 'function') throw new Error('待同步队列缺少加密器')
  const result = normalizeOutbox(outbox)
  for (const change of changes || []) {
    const encryptedPayload = encryptPayload(change.payload, {deviceId: options.deviceId, counter: result.nextCounter, recordId: change.recordId, operation: change.operation})
    if (encryptedPayload && typeof encryptedPayload.then === 'function') throw new Error('同步队列加密器必须同步返回密文')
    appendEntry(result, change, options, encryptedPayload)
  }
  result.entries.sort((left, right) => left.counter - right.counter)
  return result
}

async function appendOutbox (outbox, changes, options = {}) {
  const {encryptPayload} = options
  if (typeof encryptPayload !== 'function') throw new Error('待同步队列缺少加密器')
  const result = normalizeOutbox(outbox)
  for (const change of changes || []) {
    const encryptedPayload = await encryptPayload(change.payload, {deviceId: options.deviceId, counter: result.nextCounter, recordId: change.recordId, operation: change.operation})
    appendEntry(result, change, options, encryptedPayload)
  }
  result.entries.sort((left, right) => left.counter - right.counter)
  return result
}

async function seedSnapshotOutbox (outbox, state, deviceId, options = {}) {
  const result = normalizeOutbox(outbox)
  if (result.entries.length || !state) return result
  return appendOutbox(result, [{recordId: '*', operation: 'snapshot', baseClock: {}, clock: {}, payload: state}], { ...options, deviceId })
}

function seedSnapshotOutboxSync (outbox, state, deviceId, options = {}) {
  const result = normalizeOutbox(outbox)
  if (result.entries.length || !state) return result
  return appendOutboxSync(result, [{recordId: '*', operation: 'snapshot', baseClock: {}, clock: {}, payload: state}], {...options, deviceId})
}

function acknowledgeOutbox (outbox, ids) {
  const acknowledged = new Set(ids || [])
  const result = normalizeOutbox(outbox)
  result.entries = result.entries.filter(entry => !acknowledged.has(entry.id))
  return result
}

function retryOutbox (outbox, ids) {
  const retryIds = new Set(ids || [])
  const result = normalizeOutbox(outbox)
  result.entries = result.entries.map(entry => retryIds.has(entry.id) ? {...entry, retryCount: (Number(entry.retryCount) || 0) + 1} : entry)
  return result
}

function prepareSyncOutbox (outbox) {
  const queued = normalizeOutbox(outbox)
  return {
    changed: queued.entries.length > 0,
    outboxIds: queued.entries.map(entry => entry.id),
    outboxEntries: queued.entries
  }
}

function commitSyncOutbox (outbox, ids, uploaded) {
  const queued = normalizeOutbox(outbox)
  return uploaded ? acknowledgeOutbox(queued, ids) : queued
}

function retryAllOutbox (outbox) {
  const queued = normalizeOutbox(outbox)
  if (!queued.entries.length) return null
  return retryOutbox(queued, queued.entries.map(entry => entry.id))
}

module.exports = { collectLocalChanges, emptyOutbox, normalizeOutbox, appendOutbox, appendOutboxSync, seedSnapshotOutbox, seedSnapshotOutboxSync, acknowledgeOutbox, retryOutbox, prepareSyncOutbox, commitSyncOutbox, retryAllOutbox }
