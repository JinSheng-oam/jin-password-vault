'use strict'

const { createConflictRetry, syncError } = require('./mobile-sync-runtime')

function createSyncCoordinator ({ runtime, syncNow, getStatus, getConflicts, setMode, getMode }) {
  if (!runtime || typeof syncNow !== 'function') throw new Error('同步协调器缺少运行时或立即同步操作')
  return Object.freeze({
    syncNow: (...args) => syncNow(...args),
    wake: () => runtime.wake(),
    pause: () => runtime.pause(),
    resume: () => runtime.resume(),
    setMode: mode => typeof setMode === 'function' ? setMode(mode) : Promise.reject(new Error('此同步客户端不支持同步模式设置')),
    getMode: () => typeof getMode === 'function' ? getMode() : 'bidirectional',
    schedule: () => { runtime.start(); runtime.schedule() },
    stop: () => runtime.stop(),
    getStatus: () => typeof getStatus === 'function' ? getStatus() : runtime.status(),
    getConflicts: () => typeof getConflicts === 'function' ? getConflicts() : Promise.resolve([])
  })
}

const contentClocks = new WeakMap()

function syncDiagnostics ({ state, deviceId, writeMode, maintenance }) {
  const devices = state && typeof maintenance?.deviceList === 'function'
    ? maintenance.deviceList(state, deviceId)
    : state && typeof maintenance?.rows === 'function'
      ? maintenance.rows(state, 'device/')
      : []
  const peer = devices.length
    ? devices
      .filter(device => device._id !== 'device/' + deviceId && !device.retired)
      .sort((left, right) => (right.lastSeen || 0) - (left.lastSeen || 0))[0]
    : null
  const peerId = peer?._id?.slice('device/'.length)
  const uploaded = peerId ? Number(peer.cursor?.uploaded?.[peerId]) || 0 : 0
  const pulled = peerId ? Number(peer.cursor?.pulled?.[peerId]) || 0 : 0
  let contentClock = state && contentClocks.get(state)
  if (peer && !contentClock && typeof maintenance?.contentClock === 'function') {
    contentClock = maintenance.contentClock(state)
    contentClocks.set(state, contentClock)
  }
  const localContent = contentClock?.[deviceId] || 0
  const peerLocalCursor = peer?.cursor?.pulled?.[deviceId] || 0
  return {
    protocol: state?.protocol || 0,
    writeMode: writeMode || 'conditional',
    lastRemoteDevice: peer ? {
      platform: peer.platform || '',
      name: peer.name || '未命名设备',
      lastSeen: peer.lastSeen || 0,
      lastSyncedAt: peer.lastSyncedAt || 0,
      uploadedCounter: uploaded,
      pulledCounter: pulled,
      pulledLocalChanges: localContent && peerLocalCursor ? peerLocalCursor >= localContent : null,
      cursorDevices: Math.max(Object.keys(peer.cursor?.uploaded || {}).length, Object.keys(peer.cursor?.pulled || {}).length)
    } : null
  }
}

// Shared orchestration for reading, merging, conditional upload and retry.
// Adapters own decryption, local transactions, transport and session checks.
async function runSyncCoordinator ({
  runtime,
  readRemote,
  mergeRemote,
  writeRemote,
  getWriteMode,
  commit,
  assertCurrent = () => {},
  onFailure = () => true,
  getSyncMode = () => 'bidirectional',
  invalidateRemoteCache = () => {},
  retryOptions = {},
  now = Date.now
}) {
  const retry = createConflictRetry({ ...retryOptions, now })
  runtime.begin()
  try {
    while (true) {
      runtime.progress?.('pulling', '正在检查其他设备的修改')
      const remote = await readRemote()
      await assertCurrent()

      runtime.progress?.('merging', '正在合并本机与云端修改')
      const prepared = await mergeRemote(remote)
      await assertCurrent()

      const mode = getSyncMode()
      runtime.progress?.('uploading', mode === 'bidirectional' ? (prepared.changed ? '正在上传合并结果' : '正在确认同步状态') : '正在拉取并合并修改')
      const uploaded = mode === 'bidirectional' ? await writeRemote(prepared, remote) : false
      await assertCurrent()
      if (!uploaded) {
        if (mode !== 'bidirectional') {
          const result = await commit(prepared, remote, {uploaded: false, mode})
          runtime.success()
          return result
        }
        try { invalidateRemoteCache() } catch (_) {}
        const writeMode = getWriteMode()
        if (writeMode === 'lock' || !(await retry.wait())) break
        runtime.waiting(retry.nextRetryAt())
        continue
      }

      const result = await commit(prepared, remote, {uploaded: true, mode})
      runtime.success()
      return result
    }

    throw syncError(
      'SYNC_BUSY',
      getWriteMode() === 'lock'
        ? '其他设备正在同步，请稍后重试'
        : '其他设备持续同步中，已保留本机修改；稍后会自动重试'
    )
  } catch (error) {
    try { invalidateRemoteCache() } catch (_) {}
    let shouldReport = true
    try { shouldReport = (await onFailure(error)) !== false } catch (_) {}
    if (shouldReport) runtime.failure(error)
    throw error
  }
}

module.exports = { createSyncCoordinator, runSyncCoordinator, syncDiagnostics }
