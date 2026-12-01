'use strict'

const core = require('./mobile-sync-core')

const MANIFEST_KIND = 'utpm-sync-manifest'
const SEGMENT_KIND = 'utpm-sync-segment'
const SNAPSHOT_KIND = 'utpm-sync-snapshot'
const SNAPSHOT_INTERVAL = 64
const MAX_SEGMENTS = 128
const MAX_SEGMENT_BYTES = 4 * 1024 * 1024
const MAX_RECORDS_PER_SEGMENT = 1000
const SEGMENT_READ_CONCURRENCY = 4
const emptyState = (vaultId, epoch, minWriter = core.JOURNAL_WRITER) => ({protocol: core.JOURNAL_PROTOCOL, minWriter, vaultId, epoch, records: {}})
const toJournalState = state => core.validateState({...core.clone(state), protocol: core.JOURNAL_PROTOCOL, minWriter: Math.max(core.JOURNAL_WRITER, state.minWriter || core.JOURNAL_WRITER)})
const safeFile = value => typeof value === 'string' && /^(snapshot|segment)-[a-f0-9-]{8,100}\.json$/i.test(value)

function validateManifest (manifest, expected = {}) {
  const minWriter = manifest?.minWriter ?? core.JOURNAL_WRITER
  if (!manifest || manifest.kind !== MANIFEST_KIND || manifest.version !== 3 || manifest.protocol !== core.JOURNAL_PROTOCOL ||
      ![core.JOURNAL_WRITER, core.DEVICE_DELETE_WRITER].includes(minWriter) ||
      manifest.vaultId !== expected.vaultId || manifest.epoch !== expected.epoch ||
      !Number.isSafeInteger(manifest.revision) || manifest.revision < 1 ||
      !manifest.snapshot || !safeFile(manifest.snapshot.file) ||
      !Number.isSafeInteger(manifest.snapshot.revision) || manifest.snapshot.revision < 1 || manifest.snapshot.revision > manifest.revision ||
      !Number.isFinite(manifest.snapshot.createdAt) ||
      !Array.isArray(manifest.segments) || manifest.segments.length > MAX_SEGMENTS) throw new Error('同步清单格式异常')
  let revision = manifest.snapshot.revision
  const files = new Set([manifest.snapshot.file])
  for (const segment of manifest.segments) {
    if (!segment || !safeFile(segment.file) || files.has(segment.file) ||
        !Number.isSafeInteger(segment.revision) || segment.revision !== revision + 1 ||
        segment.parentRevision !== revision || !Number.isFinite(segment.createdAt)) throw new Error('同步清单日志链异常')
    files.add(segment.file)
    revision = segment.revision
  }
  if (revision !== manifest.revision) throw new Error('同步清单版本不连续')
  return manifest
}

function makeManifest (state, file, revision, now = Date.now()) {
  return validateManifest({
    kind: MANIFEST_KIND,
    version: 3,
    protocol: core.JOURNAL_PROTOCOL,
    minWriter: Math.max(core.JOURNAL_WRITER, state.minWriter || core.JOURNAL_WRITER),
    vaultId: state.vaultId,
    epoch: state.epoch,
    revision,
    snapshot: {file, revision, createdAt: now},
    segments: []
  }, {vaultId: state.vaultId, epoch: state.epoch})
}

function makeSnapshot (state, file, revision) {
  return {kind: SNAPSHOT_KIND, version: 3, protocol: core.JOURNAL_PROTOCOL, vaultId: state.vaultId, epoch: state.epoch, file, revision, state: core.clone(state)}
}

function makeSegment (state, outboxEntries, revision, parentRevision, file, now = Date.now()) {
  const ids = new Set((outboxEntries || []).map(entry => entry.recordId).filter(id => id !== '*'))
  if (ids.size < 1 || ids.size > MAX_RECORDS_PER_SEGMENT) return null
  const records = {}
  ids.forEach(id => {
    if (!core.isRecord(id) || !Array.isArray(state.records[id])) throw new Error('待同步日志记录无效')
    records[id] = core.clone(state.records[id])
  })
  const segment = {kind: SEGMENT_KIND, version: 3, protocol: core.JOURNAL_PROTOCOL, minWriter: Math.max(core.JOURNAL_WRITER, state.minWriter || core.JOURNAL_WRITER), vaultId: state.vaultId, epoch: state.epoch, revision, parentRevision, file, createdAt: now, records}
  if (core.byteLength(JSON.stringify(segment)) > MAX_SEGMENT_BYTES) return null
  return segment
}

function applySegment (state, segment, reference) {
  if (!segment || segment.kind !== SEGMENT_KIND || segment.version !== 3 || segment.protocol !== core.JOURNAL_PROTOCOL || segment.vaultId !== state.vaultId || segment.epoch !== state.epoch ||
      (segment.minWriter !== undefined && ![core.JOURNAL_WRITER, core.DEVICE_DELETE_WRITER].includes(segment.minWriter)) ||
      segment.file !== reference.file || segment.revision !== reference.revision ||
      segment.parentRevision !== reference.parentRevision || !Number.isFinite(segment.createdAt) ||
      !segment.records || typeof segment.records !== 'object' || Array.isArray(segment.records) ||
      Object.keys(segment.records).length > MAX_RECORDS_PER_SEGMENT) throw new Error('同步日志格式异常')
  const delta = core.validateState({
    protocol: core.JOURNAL_PROTOCOL,
    minWriter: segment.minWriter || core.JOURNAL_WRITER,
    vaultId: state.vaultId,
    epoch: state.epoch,
    records: segment.records
  })
  return core.merge(state, delta)
}

async function readJournalRemote ({remote, transport, decrypt, cursor = null}) {
  if (!remote) return null
  const {envelope} = remote
  if (envelope.protocol !== core.JOURNAL_PROTOCOL) throw new Error('不支持的同步协议版本')
  const identity = {vaultId: envelope.vaultId, epoch: envelope.epoch}
  const payload = await decrypt(envelope)
  if (payload?.kind !== MANIFEST_KIND) throw new Error('同步清单格式异常')
  const manifest = validateManifest(payload, identity)
  if (cursor && cursor.revision > manifest.revision) throw Object.assign(new Error('云端日志版本早于本机记录，请检查 WebDAV 是否恢复了旧备份'), {code: 'SYNC_GENERATION_CHANGED'})
  const needsSnapshot = !cursor || cursor.snapshotId !== manifest.snapshot.file || cursor.revision < manifest.snapshot.revision
  let state
  let appliedRevision
  if (needsSnapshot) {
    const file = await transport.readObject(manifest.snapshot.file)
    if (!file) throw new Error('同步清单引用的恢复快照不存在')
    const snapshot = await decrypt(file.envelope)
    if (!snapshot || snapshot.kind !== SNAPSHOT_KIND || snapshot.version !== 3 || snapshot.protocol !== core.JOURNAL_PROTOCOL || snapshot.vaultId !== identity.vaultId || snapshot.epoch !== identity.epoch || snapshot.file !== manifest.snapshot.file || snapshot.revision !== manifest.snapshot.revision) throw new Error('恢复快照清单标识不一致')
    state = core.validateState(snapshot.state)
    if (state.protocol !== core.JOURNAL_PROTOCOL || state.vaultId !== identity.vaultId || state.epoch !== identity.epoch) throw new Error('恢复快照标识不一致')
    appliedRevision = manifest.snapshot.revision
  } else {
    state = core.validateState(emptyState(identity.vaultId, identity.epoch, manifest.minWriter || core.JOURNAL_WRITER))
    appliedRevision = cursor.revision
  }
  const pending = manifest.segments.filter(reference => reference.revision > appliedRevision)
  for (let offset = 0; offset < pending.length; offset += SEGMENT_READ_CONCURRENCY) {
    const batch = pending.slice(offset, offset + SEGMENT_READ_CONCURRENCY)
    const files = await Promise.all(batch.map(reference => transport.readObject(reference.file)))
    for (let index = 0; index < batch.length; index++) {
      const reference = batch[index]
      if (reference.parentRevision !== appliedRevision) throw new Error('同步日志缺少连续版本')
      if (!files[index]) throw new Error('同步清单引用的日志分段不存在')
      state = applySegment(state, await decrypt(files[index].envelope), reference)
      appliedRevision = reference.revision
    }
  }
  if (appliedRevision !== manifest.revision) throw new Error('同步日志未到达清单头部')
  await transport.rememberManifest?.(remote, manifest)
  return {...remote, state, manifest, cursor: {revision: manifest.revision, snapshotId: manifest.snapshot.file}, legacy: false}
}

async function putImmutable (transport, kind, encode, state, randomId, content) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const file = kind + '-' + await randomId() + '.json'
    const value = typeof content === 'function' ? content(file) : content
    if (value == null) return null
    if (await transport.putObject(file, await encode(value, state))) return file
  }
  throw new Error('无法创建唯一的同步日志文件，请稍后重试')
}

async function publishJournal ({remote, transport, state, outboxEntries = [], encode, randomId, now = Date.now}) {
  const nextState = toJournalState(state)
  if (!remote.manifest) {
    const file = await putImmutable(transport, 'snapshot', encode, nextState, randomId, target => makeSnapshot(nextState, target, 1))
    const manifest = makeManifest(nextState, file, 1, now())
    const ok = await transport.put(await encode(manifest, nextState), remote.etag, manifest)
    return {ok, cursor: {revision: 1, snapshotId: file}, manifest}
  }
  const current = remote.manifest
  if (!outboxEntries.length) return {ok: true, cursor: remote.cursor, manifest: current}
  const revision = current.revision + 1
  const needsSnapshot = outboxEntries.some(entry => entry.recordId === '*') ||
    current.segments.length >= SNAPSHOT_INTERVAL - 1 || outboxEntries.length > MAX_RECORDS_PER_SEGMENT
  if (needsSnapshot) {
    const file = await putImmutable(transport, 'snapshot', encode, nextState, randomId, target => makeSnapshot(nextState, target, revision))
    const manifest = makeManifest(nextState, file, revision, now())
    const ok = await transport.put(await encode(manifest, nextState), remote.etag, manifest)
    return {ok, cursor: {revision, snapshotId: file}, manifest}
  }
  const segment = await putImmutable(transport, 'segment', encode, nextState, randomId,
    target => makeSegment(nextState, outboxEntries, revision, current.revision, target, now()))
  if (!segment) {
    const snapshotFile = await putImmutable(transport, 'snapshot', encode, nextState, randomId, target => makeSnapshot(nextState, target, revision))
    const manifest = makeManifest(nextState, snapshotFile, revision, now())
    const ok = await transport.put(await encode(manifest, nextState), remote.etag, manifest)
    return {ok, cursor: {revision, snapshotId: snapshotFile}, manifest}
  }
  const manifest = validateManifest({
    ...current,
    minWriter: Math.max(core.JOURNAL_WRITER, nextState.minWriter || core.JOURNAL_WRITER),
    revision,
    segments: [...current.segments, {file: segment, revision, parentRevision: current.revision, createdAt: now()}]
  }, {vaultId: current.vaultId, epoch: current.epoch})
  const ok = await transport.put(await encode(manifest, nextState), remote.etag, manifest)
  return {ok, cursor: {revision, snapshotId: current.snapshot.file}, manifest}
}

// A new endpoint has its own journal timeline; never reuse the old endpoint's cursor.
async function prepareServerChange ({transport, state, seed, encode, decrypt, randomId, assertCurrent, cursor, verifySeed = false, allowSeedRetry = false}) {
  const remote = await transport.read()
  assertCurrent()
  if (seed ? remote && !allowSeedRetry : !remote) throw new Error(seed ? '目标已有密码库，请使用空目录；未覆盖任何数据' : '新地址没有密码库，请先在一台设备迁移当前库')
  if (remote) {
    const h = core.envelopeHeader(remote.envelope)
    if (h.vaultId !== state.vaultId || h.epoch !== state.epoch || h.protocol !== state.protocol) {
      throw new Error('目标不是当前密码库、同步代次或协议版本；原连接未修改')
    }
  }
  const capabilities = await transport.probe()
  assertCurrent()
  if (remote) {
    const loaded = await readJournalRemote({remote, transport, decrypt: envelope => {
      assertCurrent()
      if (core.stable(core.envelopeHeader(envelope)) !== core.stable(core.envelopeHeader(remote.envelope))) {
        throw new Error('新服务器的同步对象与密码库不匹配')
      }
      return decrypt(envelope)
    }})
    assertCurrent()
    if (cursor && loaded.cursor.revision < cursor.revision) throw new Error('云端日志版本早于本机记录，请核对备份')
    const merged = core.merge(state, loaded.state)
    return {state: merged, cursor: loaded.cursor, writeMode: capabilities.writeMode, needsUpload: core.stable(merged) !== core.stable(loaded.state)}
  }
  const published = await publishJournal({remote: {etag: undefined}, transport, state, encode: async (...args) => { assertCurrent(); const result = await encode(...args); assertCurrent(); return result }, randomId})
  if (!published.ok) throw new Error('新目录已被其他设备初始化，请检查后重试')
  if (verifySeed) {
    const checked = await readJournalRemote({ remote: await transport.read(), transport, decrypt })
    assertCurrent()
    if (!checked || checked.state.vaultId !== state.vaultId || checked.state.epoch !== state.epoch || checked.cursor.revision < published.cursor.revision) throw new Error('无法读回目标密码库，原连接已保留')
    const merged = core.merge(state, checked.state)
    return { state: merged, cursor: checked.cursor, writeMode: capabilities.writeMode, needsUpload: core.stable(merged) !== core.stable(checked.state) }
  }
  assertCurrent()
  return {state, cursor: published.cursor, writeMode: capabilities.writeMode, needsUpload: false}
}

module.exports = {MANIFEST_KIND, SEGMENT_KIND, SNAPSHOT_KIND, SNAPSHOT_INTERVAL, MAX_SEGMENTS, MAX_SEGMENT_BYTES, emptyState, toJournalState, validateManifest, makeManifest, makeSnapshot, makeSegment, applySegment, readJournalRemote, publishJournal, prepareServerChange}
