const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { JSDOM } = require('jsdom')
const { EventEmitter } = require('node:events')
const core = require('../public/mobile-sync-core')
const { seal, open, equivalentAccount, createDesktopSync } = require('../public/mobile-sync')
const { createTransport } = require('../public/mobile-sync-transport')
const bcrypt = require('../public/bcrypt/bcrypt')
const { createPairing } = require('../public/mobile-pairing')
const maintenance = require('../public/mobile-sync-maintenance')
const { createSyncRuntime, createConflictRetry, classifyError, syncError } = require('../public/mobile-sync-runtime')
const { createSyncCoordinator, runSyncCoordinator, syncDiagnostics } = require('../public/mobile-sync-coordinator')
const outbox = require('../public/mobile-sync-outbox')
const journal = require('../public/mobile-sync-journal')

test('peer pull status compares the peer receipt against the current local content clock', () => {
  const self = 'fixture-local'
  const peer = 'fixture-peer'
  let state = core.createState('fixture-vault', 'fixture-epoch', self, [])
  state = core.write(state, self, 'group/fixture', { _id: 'group/fixture', name: 'Fixture' })
  state = maintenance.heartbeat(state, peer, 'Edge', 1, { cursor: { pulled: { [peer]: 99 }, uploaded: {} } })
  assert.equal(syncDiagnostics({ state, deviceId: self, maintenance }).lastRemoteDevice.pulledLocalChanges, null)
  state = maintenance.recordSyncCursor(state, state, peer, 'Edge', 'bidirectional', 2)
  assert.equal(syncDiagnostics({ state, deviceId: self, maintenance }).lastRemoteDevice.pulledLocalChanges, true)
  state = core.write(state, self, 'group/fixture', { _id: 'group/fixture', name: 'New fixture' })
  assert.equal(syncDiagnostics({ state, deviceId: self, maintenance }).lastRemoteDevice.pulledLocalChanges, false)
})

test('shared scheduler backs off retryable errors, pauses authentication and cancels on lock', async () => {
  let now = 1000; let task; let enabled = true; let calls = 0; let skip = false
  const runtime = createSyncRuntime({ run: async () => { if (skip) return; calls++; runtime.begin(); runtime.success() }, enabled: () => enabled, now: () => now, random: () => 0.5, timers: { setTimeout: (fn, delay) => { task = { fn, delay }; return task }, clearTimeout: () => { task = null } } })
  runtime.start(); assert.equal(task.delay, 1000)
  task.fn(); await Promise.resolve(); assert.equal(calls, 1); assert.equal(task.delay, 30000)
  skip = true; await runtime.wake(); assert.equal(task.delay, 30000, 'coalesced requests must not consume the polling timer'); skip = false
  runtime.failure(syncError('SYNC_NETWORK', 'fictional offline')); assert.equal(task.delay, 5000)
  now += 5000; runtime.begin(); runtime.failure(syncError('SYNC_NETWORK', 'fictional offline')); assert.equal(task.delay, 10000)
  runtime.failure(syncError('SYNC_AUTH', 'fictional expired access')); assert.equal(task, null); assert.equal(runtime.status().phase, 'attention')
  runtime.schedule(); assert.equal(task, null)
  runtime.begin(); runtime.schedule(); runtime.success(); assert.equal(task.delay, 1000, 'an edit during upload must upload promptly')
  const stale = task.fn; enabled = false; runtime.stop(); stale(); await Promise.resolve(); assert.equal(calls, 1); assert.equal(runtime.status().retryAt, 0)
})

test('wake starts an inactive scheduler and advances recovery after network restoration', async () => {
  let task = null
  let calls = 0
  let runtime
  runtime = createSyncRuntime({
    run: async () => {
      calls++
      runtime.begin()
      if (calls === 1) runtime.failure(syncError('SYNC_NETWORK', 'fixture offline'))
      else runtime.success()
    },
    enabled: () => true,
    random: () => 0.5,
    timers: {
      setTimeout: (fn, delay) => (task = {fn, delay}),
      clearTimeout: () => { task = null }
    }
  })
  await runtime.wake()
  assert.equal(calls, 1, 'a network wake should work before the periodic loop has started')
  assert.equal(task.delay, 5000)
  await runtime.wake()
  assert.equal(calls, 2, 'network restoration should bypass ordinary exponential backoff')
  assert.equal(runtime.status().phase, 'ready')
  assert.equal(task.delay, 30000)
})

test('conflict retry keeps re-reading within a bounded deadline with backoff', async () => {
  let now = 1000; const waits = []
  const retry = createConflictRetry({ deadlineMs: 5000, now: () => now, random: () => 0.5, sleep: async delay => { waits.push(delay); now += delay } })
  assert.equal(await retry.wait(), true)
  assert.equal(retry.nextRetryAt(), now)
  assert.equal(await retry.wait(), true)
  assert.equal(await retry.wait(), true)
  assert.equal(waits[0], 250)
  assert.equal(waits[1], 500)
  assert.equal(await retry.wait(), true)
  assert.equal(await retry.wait(), false)
  assert.ok(now >= retry.deadline)
})

test('shared sync coordinator persists before upload and re-reads after CAS conflicts', async () => {
  let now = 1000
  let reads = 0
  let writes = 0
  let persisted = false
  const phases = []
  const runtime = {
    begin: () => phases.push('begin'),
    progress: phase => phases.push(phase),
    waiting: retryAt => phases.push(`wait:${retryAt}`),
    success: () => phases.push('success'),
    failure: error => phases.push(`failure:${error.code}`)
  }
  const result = await runSyncCoordinator({
    runtime,
    readRemote: async () => ({etag: `fixture-${++reads}`}),
    mergeRemote: async remote => {
      persisted = true
      return {changed: true, remote}
    },
    writeRemote: async () => {
      assert.equal(persisted, true, 'merged state is persisted before network upload')
      writes++
      return writes === 3
    },
    getWriteMode: () => 'conditional',
    commit: async prepared => prepared.remote.etag,
    assertCurrent: () => {},
    retryOptions: {deadlineMs: 5000, random: () => 0.5, sleep: async delay => { now += delay }},
    now: () => now
  })
  assert.equal(result, 'fixture-3')
  assert.equal(reads, 3)
  assert.equal(writes, 3)
  assert.deepEqual(phases.filter(phase => ['pulling', 'merging', 'uploading'].includes(phase)), [
    'pulling', 'merging', 'uploading', 'pulling', 'merging', 'uploading', 'pulling', 'merging', 'uploading'
  ])
  assert.equal(phases.at(-1), 'success')
  assert.equal(phases.some(phase => String(phase).startsWith('wait:')), true)
})

test('shared sync coordinator releases a contended lock without an in-request retry loop', async () => {
  const phases = []
  const runtime = {
    begin: () => phases.push('begin'),
    progress: phase => phases.push(phase),
    waiting: () => phases.push('waiting'),
    success: () => phases.push('success'),
    failure: error => phases.push(`failure:${error.code}`)
  }
  await assert.rejects(runSyncCoordinator({
    runtime,
    readRemote: async () => ({etag: 'fixture'}),
    mergeRemote: async () => ({changed: true}),
    writeRemote: async () => false,
    getWriteMode: () => 'lock',
    commit: async () => {},
    assertCurrent: () => {},
    retryOptions: {sleep: async () => { throw new Error('lock mode must return without sleeping') }}
  }), error => error.code === 'SYNC_BUSY')
  assert.equal(phases.includes('waiting'), false)
  assert.equal(phases.at(-1), 'failure:SYNC_BUSY')
})

test('pull-only sync applies remote state without writing or acknowledging pending edits', async () => {
  let writes = 0
  let commitContext
  const runtime = {begin() {}, progress() {}, success() {}, failure() {}}
  const result = await runSyncCoordinator({
    runtime,
    readRemote: async () => ({etag: 'fixture'}),
    mergeRemote: async () => ({changed: true}),
    writeRemote: async () => { writes++; return true },
    getWriteMode: () => 'conditional',
    getSyncMode: () => 'pull-only',
    commit: async (_prepared, _remote, context) => { commitContext = context; return 'pulled' },
    assertCurrent: () => {}
  })
  assert.equal(result, 'pulled')
  assert.equal(writes, 0)
  assert.deepEqual(commitContext, {uploaded: false, mode: 'pull-only'})
})

test('coordinator exposes one wake, pause, resume, sync and conflict interface', async () => {
  let task = null
  let enabled = true
  let syncCalls = 0
  const runtime = createSyncRuntime({
    run: async () => {},
    enabled: () => enabled,
    timers: {
      setTimeout: (fn, delay) => (task = {fn, delay}),
      clearTimeout: () => { task = null }
    }
  })
  const coordinator = createSyncCoordinator({
    runtime,
    syncNow: async () => { syncCalls++; return 'complete' },
    getStatus: () => ({...runtime.status(), enabled}),
    getConflicts: async () => [{id: 'account/fixture'}]
  })
  coordinator.schedule()
  assert.equal(task.delay, 1000)
  coordinator.pause()
  assert.equal(task, null)
  assert.equal(coordinator.getStatus().action, '同步已暂停')
  coordinator.wake()
  coordinator.schedule()
  assert.equal(task, null, 'paused coordinators must ignore lifecycle and edit wakeups')
  assert.deepEqual(await coordinator.getConflicts(), [{id: 'account/fixture'}])
  assert.equal(await coordinator.syncNow(), 'complete', 'manual sync remains available while background sync is paused')
  assert.equal(syncCalls, 1)
  coordinator.resume()
  assert.equal(task.delay, 1000)
})

test('conditional GET reuses only the matching endpoint cache and errors retain actionable categories', async () => {
  const calls = []; const cache = {}
  const request = async (method, url, headers) => {
    calls.push({ method, url, headers })
    if (url.includes('forbidden')) return { status: 401, headers: {}, body: '' }
    if (headers['If-None-Match'] === '"fixture-1"') return { status: 304, headers: { etag: '"fixture-1"' }, body: '' }
    return { status: 200, headers: { etag: '"fixture-1"' }, body: '{"fixture":true}' }
  }
  const first = createTransport(request, 'https://example.invalid/one/', () => 'fixture', { cache })
  assert.deepEqual((await first.read()).envelope, { fixture: true })
  assert.deepEqual((await first.read()).envelope, { fixture: true })
  assert.equal(calls[1].headers['If-None-Match'], '"fixture-1"')
  await createTransport(request, 'https://example.invalid/two/', () => 'fixture', { cache }).read()
  assert.equal(calls[2].headers['If-None-Match'], undefined)
  await assert.rejects(createTransport(request, 'https://example.invalid/forbidden/', () => 'fixture').read(), error => error.code === 'SYNC_AUTH')
})

const deviceA = 'desktop-12345678'
test('short lock leases are refreshed before upload and insufficient renewed leases reject writing', async () => {
  let refreshed = false; let validLease = true; let writes = 0
  const request = async (method, url, headers, body) => {
    if (method === 'LOCK') {
      if (!body) refreshed = true
      return { status: 200, headers: { 'lock-token': '<urn:uuid:fixture-lock>', timeout: !body && validLease ? 'Second-60' : 'Second-5' }, body: '' }
    }
    if (method === 'GET') return { status: 200, headers: { etag: '"fixture-1"' }, body: '{}' }
    if (method === 'PUT') { assert.equal(refreshed, true); writes++; return { status: 204, headers: {}, body: '' } }
    return { status: 204, headers: {}, body: '' }
  }
  const transport = createTransport(request, 'https://fixture.example.invalid/dav/', () => 'fixture', { writeMode: 'lock' })
  assert.equal(await transport.put({ fixture: true }, '"fixture-1"'), true)
  validLease = false; refreshed = false
  await assert.rejects(transport.put({ fixture: true }, '"fixture-1"'), error => error.code === 'SYNC_BUSY')
  assert.equal(writes, 1)
})
const deviceB = 'android-12345678'
const config = { salt: '00112233445566778899aabbccddeeff' }
const password = '测试主密码!中文🔐'
const key = { keyV2: crypto.scryptSync(password, Buffer.from(config.salt, 'hex'), 32).toString('hex') }
const hash = bcrypt.hashSync(password, 10)
test('pairing code encrypts credentials and authenticates purpose, expiry and vault generation', () => {
  const connection = { url: 'https://example.invalid/dav/', username: '中文用户', password: 'invented-webdav-secret', allowHttp: false }
  const value = createPairing({ state: {vaultId: 'fixture-vault-1234', epoch: 'fixture-epoch-1234'}, key, config, passwordHash: hash, connection, now: 1000 })
  const envelope = JSON.parse(Buffer.from(value.code.slice('utpm-pair:'.length), 'base64url').toString())
  assert.equal(value.expiresAt, 181000)
  assert.ok(!JSON.stringify(envelope).includes(connection.password))
  const {iv, tag, ciphertext, ...header} = envelope
  const decode = meta => {
    const cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key.keyV2, 'hex'), Buffer.from(iv, 'hex'))
    cipher.setAAD(Buffer.from(core.stable(meta))); cipher.setAuthTag(Buffer.from(tag, 'hex'))
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(ciphertext, 'hex')), cipher.final()]).toString())
  }
  assert.deepEqual(decode(header), connection)
  assert.throws(() => decode({...header, expiresAt: header.expiresAt + 1}))
  assert.throws(() => decode({...header, app: 'utpm-mobile-sync'}))
  assert.throws(() => decode({...header, epoch: 'another-epoch-1234'}))
  assert.throws(() => createPairing({state: header, key, config, passwordHash: hash, connection: {...connection, url: 'http://outside.example.invalid/dav/'}}))
})
const field = value => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key.keyV2, 'hex'), iv)
  const valueBytes = Buffer.concat([cipher.update(value), cipher.final()])
  return 'v2:' + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + valueBytes.toString('hex')
}
const group = { _id: 'group/main', name: '工作 / 子分组', parentId: '' }
const account = { _id: 'account/a', groupId: group._id, title: field('中文账号'), username: field('user+特殊@example.com'), password: field('🔐密碼\n<>'), remark: '', link: field('https://example.com/login'), totp: field('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), passwordHistory: [{ value: field('旧密码'), updateAt: 123 }] }
const initial = () => core.createState('vault-12345678', 'epoch-12345678', deviceA, [group, account])

test('equal plaintext encrypted separately is equivalent only when every protected field matches', () => {
  const first = { ...account, updateAt: 10, lastUsedAt: 20, extra: { safe: true } }
  const same = { ...first, title: field('中文账号'), username: field('user+特殊@example.com'), password: field('🔐密碼\n<>'), link: field('https://example.com/login'), totp: field('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), passwordHistory: [{ value: field('旧密码'), updateAt: 123 }], updateAt: 11, lastUsedAt: 19 }
  const entries = [{ doc: first }, { doc: same }]
  const merged = equivalentAccount(entries, key)
  assert.equal(merged.password, first.password)
  assert.equal(merged.updateAt, 11)
  assert.equal(merged.lastUsedAt, 20)
  for (const change of [
    { password: field('different') }, { totp: field('different') },
    { passwordHistory: [{ value: field('different'), updateAt: 123 }] },
    { extra: { safe: false } }, { groupId: 'group/else' }, { title: 'v2:invalid' }
  ]) assert.equal(equivalentAccount([{ doc: first }, { doc: { ...same, ...change } }], key), null)
  assert.equal(equivalentAccount([{ doc: first }, { doc: null }], key), null)
  assert.equal(equivalentAccount(entries, { keyV2: crypto.randomBytes(32).toString('hex') }), null)
})

test('causal merge preserves independent offline edits, concurrent changes and deletion conflicts', () => {
  const base = initial()
  const a = core.write(base, deviceA, account._id, { ...account, username: field('电脑修改') })
  const b = core.write(base, deviceB, group._id, { ...group, name: '手机修改分组' })
  const independent = core.merge(a, b)
  assert.equal(core.conflicts(independent).length, 0)
  assert.equal(core.materialize(independent).find(d => d._id === group._id).name, '手机修改分组')
  const changed = core.write(base, deviceB, account._id, { ...account, password: field('手机新密码') })
  const concurrent = core.merge(a, changed)
  assert.equal(core.conflicts(concurrent).length, 1)
  assert.equal(concurrent.records[account._id].length, 2)
  assert.equal(core.stable(core.merge(a, changed)), core.stable(core.merge(changed, a)))
  assert.equal(core.stable(core.merge(concurrent, concurrent)), core.stable(concurrent))
  const deleted = core.write(base, deviceB, account._id, null)
  const deletionConflict = core.merge(a, deleted)
  assert.equal(core.conflicts(deletionConflict).length, 1)
  assert.ok(core.materialize(deletionConflict).some(doc => doc._id === account._id))
  const deleteIndex = deletionConflict.records[account._id].findIndex(e => !e.doc)
  const resolved = core.resolve(deletionConflict, deviceA, account._id, deleteIndex)
  assert.equal(core.conflicts(core.merge(resolved, a)).length, 0)
  assert.ok(!core.materialize(core.merge(resolved, deleted)).some(doc => doc._id === account._id))
})
test('merge is associative across three offline devices and conflict resolutions dominate all known variants', () => {
  const base = initial()
  const a = core.write(base, deviceA, account._id, { ...account, favorite: true })
  const b = core.write(base, deviceB, account._id, { ...account, remark: field('手机修改') })
  const c = core.write(base, 'third-device-1234', account._id, null)
  assert.equal(core.stable(core.merge(core.merge(a, b), c)), core.stable(core.merge(a, core.merge(b, c))))
  const merged = core.merge(core.merge(a, b), c)
  const resolved = core.resolve(merged, deviceB, account._id, 0)
  assert.equal(core.merge(resolved, merged).records[account._id].length, 1)
  assert.throws(() => core.reconcile(merged, deviceA, [group]), /冲突/)
})

test('conflict diagnostics expose changed field names and deletion state without field values', () => {
  const entries = [
    {doc: {_id: 'account/fixture', username: 'cipher-one', password: 'secret-one', link: 'https://example.invalid'}, clock: {a: 1}},
    {doc: {_id: 'account/fixture', username: 'cipher-two', password: 'secret-two', link: 'https://example.invalid'}, clock: {b: 1}}
  ]
  assert.deepEqual(maintenance.differences(entries), ['用户名', '密码'])
  assert.deepEqual(maintenance.differences([entries[0], {doc: null, clock: {b: 2}}]), ['删除状态', '用户名', '密码', '主网址'])
})

test('encrypted outbox records local causal changes, coalesces safely and acknowledges only captured IDs', async () => {
  const base = core.createState('vault-outbox-12345', 'epoch-outbox-12345', deviceA, [account])
  const edited = core.write(base, deviceA, account._id, {...account, username: field('cipher-new')})
  const remoteOnly = core.write(base, deviceB, account._id, {...account, remark: field('remote-change')})
  assert.deepEqual(outbox.collectLocalChanges(base, remoteOnly, deviceA), [])
  const firstChange = outbox.collectLocalChanges(base, edited, deviceA)
  assert.equal(firstChange.length, 1)
  const encryptPayload = async value => Buffer.from(JSON.stringify(value)).toString('base64')
  const firstQueue = await outbox.appendOutbox(outbox.emptyOutbox(), firstChange, {deviceId: deviceA, encryptPayload, now: () => 100})
  const firstId = firstQueue.entries[0].id
  assert.equal(firstQueue.entries[0].operation, 'upsert')
  assert.equal(firstQueue.entries[0].retryCount, 0)
  assert.ok(!firstQueue.entries[0].encryptedPayload.includes('cipher-new'))
  const editedAgain = core.write(edited, deviceA, account._id, {...account, username: field('cipher-latest')})
  const latestQueue = await outbox.appendOutbox(firstQueue, outbox.collectLocalChanges(edited, editedAgain, deviceA), {deviceId: deviceA, encryptPayload, now: () => 200})
  assert.equal(latestQueue.entries.length, 1, 'one pending record is coalesced to its newest encrypted version')
  assert.notEqual(latestQueue.entries[0].id, firstId)
  assert.deepEqual(latestQueue.entries[0].baseClock, firstQueue.entries[0].baseClock)
  assert.equal(outbox.acknowledgeOutbox(latestQueue, [firstId]).entries.length, 1, 'an in-flight acknowledgement cannot clear a later edit')
  assert.equal(outbox.retryOutbox(latestQueue, [latestQueue.entries[0].id]).entries[0].retryCount, 1)
  const restored = await outbox.seedSnapshotOutbox(outbox.emptyOutbox(), editedAgain, deviceA, {encryptPayload, now: () => 300})
  assert.equal(restored.entries[0].operation, 'snapshot')
})

test('protocol 3 bootstraps an encrypted snapshot manifest and fetches only later journal segments', async () => {
  const initialState = core.createState('journal-vault-12345', 'journal-epoch-12345', deviceA, [group, account])
  const objects = new Map()
  let sequence = 0
  let head = null
  const transport = {
    readObject: async name => objects.get(name) || null,
    putObject: async (name, envelope) => {
      if (objects.has(name)) return false
      objects.set(name, {envelope, etag: `object-${++sequence}`, bytes: JSON.stringify(envelope).length})
      return true
    },
    put: async (envelope, etag) => {
      if ((head?.etag || null) !== (etag || null)) return false
      head = {envelope, etag: `etag-${++sequence}`}
      return true
    }
  }
  const encode = async (payload, state) => ({protocol: 3, vaultId: state.vaultId, epoch: state.epoch, payload})
  const decrypt = async envelope => envelope.payload
  const ids = () => (++sequence).toString(16).padStart(32, '0')
  const seeded = await journal.publishJournal({remote: {}, transport, state: initialState, encode, randomId: ids, now: () => 1000})
  assert.equal(seeded.ok, true)
  assert.equal(seeded.cursor.revision, 1)
  const full = await journal.readJournalRemote({remote: head, transport, decrypt, cursor: null})
  assert.deepEqual(full.state, initialState)

  const changed = core.write(initialState, deviceA, account._id, {...account, title: field('Incremental title')})
  const unchangedRemote = await journal.readJournalRemote({remote: head, transport, decrypt, cursor: full.cursor})
  assert.equal(Object.keys(unchangedRemote.state.records).length, 0, 'a current cursor does not download the full snapshot')
  const appended = await journal.publishJournal({remote: unchangedRemote, transport, state: changed, outboxEntries: [{deviceId: deviceA, counter: 2, recordId: account._id}], encode, randomId: ids, now: () => 2000})
  assert.equal(appended.ok, true)
  const delta = await journal.readJournalRemote({remote: head, transport, decrypt, cursor: full.cursor})
  assert.equal(Object.keys(delta.state.records).length, 1)
  assert.deepEqual(core.merge(full.state, delta.state), changed)
  assert.equal(delta.cursor.revision, 2)
  const segments = Array.from({length: journal.SNAPSHOT_INTERVAL - 1}, (_, index) => ({
    file: `segment-${(index + 100).toString(16).padStart(32, '0')}.json`,
    revision: index + 2,
    parentRevision: index + 1,
    createdAt: 3000 + index
  }))
  const crowdedManifest = journal.validateManifest({
    kind: journal.MANIFEST_KIND,
    version: 3,
    protocol: 3,
    vaultId: changed.vaultId,
    epoch: changed.epoch,
    revision: segments.length + 1,
    snapshot: {file: full.cursor.snapshotId, revision: 1, createdAt: 1000},
    segments
  }, {vaultId: changed.vaultId, epoch: changed.epoch})
  for (const reference of segments) {
    objects.set(reference.file, {envelope: await encode(
      journal.makeSegment(changed, [{recordId: account._id}], reference.revision, reference.parentRevision, reference.file, reference.createdAt), changed)})
  }
  let activeReads = 0
  let maxReads = 0
  const caughtUp = await journal.readJournalRemote({
    remote: {envelope: await encode(crowdedManifest, changed)},
    transport: {readObject: async name => {
      maxReads = Math.max(maxReads, ++activeReads)
      await Promise.resolve()
      activeReads--
      return objects.get(name)
    }},
    decrypt,
    cursor: full.cursor
  })
  assert.equal(maxReads, 4)
  assert.equal(caughtUp.cursor.revision, crowdedManifest.revision)
  assert.deepEqual(core.merge(full.state, caughtUp.state), changed)
  const compacted = await journal.publishJournal({remote: {...head, manifest: crowdedManifest}, transport, state: changed, outboxEntries: [{deviceId: deviceA, counter: 2, recordId: account._id}], encode, randomId: ids, now: () => 5000})
  assert.equal(compacted.manifest.revision, journal.SNAPSHOT_INTERVAL + 1)
  assert.equal(compacted.manifest.segments.length, 0)
  assert.equal(compacted.manifest.snapshot.revision, journal.SNAPSHOT_INTERVAL + 1)

  const protectedState = maintenance.heartbeat(
    core.validateState({...changed, minWriter: core.DEVICE_DELETE_WRITER}),
    deviceA,
    'uTools',
    6000,
    {platform: 'uTools'}
  )
  const protectedRemote = await journal.readJournalRemote({remote: head, transport, decrypt, cursor: compacted.cursor})
  const protectedWrite = await journal.publishJournal({
    remote: protectedRemote,
    transport,
    state: protectedState,
    outboxEntries: [{deviceId: deviceA, counter: 1, recordId: 'device/' + deviceA}],
    encode,
    randomId: ids,
    now: () => 6000
  })
  assert.equal(protectedWrite.ok, true)
  assert.equal(protectedWrite.manifest.minWriter, core.DEVICE_DELETE_WRITER)
  const protectedDelta = await journal.readJournalRemote({remote: head, transport, decrypt, cursor: compacted.cursor})
  assert.equal(protectedDelta.state.minWriter, core.DEVICE_DELETE_WRITER)
  assert.equal(protectedDelta.state.records['device/' + deviceA][0].doc.writer, core.DEVICE_DELETE_WRITER)
})

test('uTools moves an existing vault without changing its identity or touching the old server', async t => {
  const original = await serverFixture()
  const target = await serverFixture()
  const values = new Map()
  const db = makeDb([group, account])
  const controller = createDesktopSync({ db, getKey: () => key, getConfig: () => config, getHash: () => hash,
    settings: { getItem: id => values.get(id), setItem: (id, value) => values.set(id, value) } })
  t.after(async () => { controller.stop(); await original.close(); await target.close() })
  await controller.enable({ url: original.url, allowHttp: true })
  const originalHead = (await original.transport.read()).envelope
  await assert.rejects(controller.changeServer({ url: target.url, allowHttp: true }), /没有密码库/)
  assert.equal(controller.getStatus().url, original.url)
  assert.equal(controller.db.put({ ...db.get(account._id), title: field('local before migration') }).ok, true)
  await controller.changeServer({ url: target.url, allowHttp: true, seed: true, confirmed: true })
  assert.equal(controller.getStatus().url, target.url)
  assert.equal(controller.getStatus().pending, 0)
  assert.deepEqual((await original.transport.read()).envelope, originalHead)
  const migratedRemote = await readRemoteJournal(target)
  assert.equal(migratedRemote.manifest.epoch, originalHead.epoch)
  assert.equal(migratedRemote.manifest.vaultId, originalHead.vaultId)
  assert.equal(core.materialize(migratedRemote.state).find(doc => doc._id === account._id).title, db.get(account._id).title)
})

test('uTools protocol-3 sync uploads local journal deltas and pull-only mode keeps its outbox', async () => {
  const server = await serverFixture()
  const values = new Map()
  const db = makeDb([group, account])
  const controller = createDesktopSync({db, getKey: () => key, getConfig: () => config, getHash: () => hash, settings: {getItem: id => values.get(id), setItem: (id, value) => values.set(id, value)}})
  try {
    await controller.enable({url: server.url, allowHttp: true})
    await controller.sync()
    const firstHead = await server.transport.read()
    assert.equal(firstHead.envelope.protocol, 3)
    const filesAtStart = server.files.size
    assert.ok(filesAtStart >= 2)

    await controller.setSyncMode('pull-only')
    assert.equal(controller.db.put({...db.get(account._id), title: field('Pull-only edit')}).ok, true)
    const beforePull = await server.transport.read()
    const filesBeforePull = server.files.size
    await controller.sync()
    assert.deepEqual((await server.transport.read()).envelope, beforePull.envelope)
    assert.equal(server.files.size, filesBeforePull)
    assert.ok(controller.getStatus().pending > 0)

    await controller.setSyncMode('bidirectional')
    await controller.sync()
    assert.equal((await server.transport.read()).envelope.protocol, 3)
    assert.equal(server.files.size, filesBeforePull + 1, 'the next bidirectional commit adds one journal segment')
    assert.equal(controller.getStatus().pending, 0)
  } finally { controller.stop(); await server.close() }
})
test('unrelated metadata never appears in records; orphan accounts and concurrent group cycles remain reachable', () => {
  const base = initial()
  assert.equal(core.stable(core.reconcile(base, deviceA, [{ ...group, _rev: '9-x', childs: [] }, { ...account, _rev: '9-y' }])), core.stable(base))
  const deleted = core.write(base, deviceA, group._id, null)
  const docs = core.materialize(deleted)
  assert.ok(docs.some(d => d._id === 'group/sync-recovered'))
  assert.equal(docs.find(d => d._id === account._id).groupId, 'group/sync-recovered')
  let cycle = core.write(base, deviceA, 'group/b', { _id: 'group/b', name: 'B', parentId: group._id })
  cycle = core.write(cycle, deviceB, group._id, { ...group, parentId: 'group/b' })
  assert.ok(core.materialize(cycle).filter(d => d._id.startsWith('group/')).some(d => !d.parentId))
  assert.throws(() => core.merge(base, { ...base, epoch: 'different-epoch' }), /代次/)
})
test('whole-envelope authentication binds identity, password hash and salt and rejects tampering', () => {
  const base = initial()
  const encrypted = seal(base, key, config, hash)
  assert.deepEqual(open(encrypted, key, config, hash), base)
  assert.ok(!JSON.stringify(encrypted).includes('工作'))
  assert.throws(() => open({ ...encrypted, epoch: 'different-epoch' }, key, config, hash), /认证失败/)
  const lastByte = encrypted.ciphertext.slice(-2)
  const changedLastByte = lastByte === '00' ? '01' : '00'
  assert.throws(() => open({ ...encrypted, ciphertext: encrypted.ciphertext.slice(0, -2) + changedLastByte }, key, config, hash), /认证失败/)
  assert.throws(() => open(encrypted, { keyV2: '00'.repeat(32) }, config, hash), /认证失败/)
  assert.throws(() => core.createState('vault-12345678', 'epoch-12345678', deviceA, [group, { ...account, password: 'legacy-cbc' }]), /重加密/)
  assert.throws(() => core.syncUrl('http://example.com/dav/', true), /局域网/)
  assert.throws(() => core.syncUrl('https://user:pass@example.com/dav/'), /凭据/)
})

function makeDb (docs) {
  const map = new Map(); let revision = 0
  let fail = false
  const db = {
    get: id => map.has(id) ? core.clone(map.get(id)) : null,
    allDocs: (prefix = '') => [...map.values()].filter(d => d._id.startsWith(prefix)).map(core.clone),
    put: doc => { if (fail) { fail = false; return { error: true } } const previous = map.get(doc._id); if (previous && previous._rev !== doc._rev) return { error: true, name: 'conflict' }; const rev = String(++revision); map.set(doc._id, { ...core.clone(doc), _rev: rev }); return { ok: true, id: doc._id, rev } },
    remove: doc => { const previous = map.get(doc._id); if (!previous || previous._rev !== doc._rev) return { error: true }; map.delete(doc._id); return { ok: true } },
    bulkDocs: docs => docs.map(db.put),
    fail: () => { fail = true }
  }
  docs.forEach(db.put); return db
}
async function serverFixture (ignoreConditions = false, locking = false) {
  const files = new Map(); let revision = 0; let delayNextGet = null
  const locks = new Map()
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk
    if (req.method === 'MKCOL') { res.writeHead(201).end(); return }
    const current = files.get(req.url)
    if (locking && req.method === 'LOCK') {
      if (locks.has(req.url)) { res.writeHead(423).end(); return }
      const token = '<urn:uuid:' + crypto.randomUUID() + '>'
      locks.set(req.url, token)
      if (!current) files.set(req.url, { body: '', etag: '"' + (++revision) + '"' })
      res.writeHead(current ? 200 : 201, { 'Lock-Token': token }).end(); return
    }
    if (locking && req.method === 'UNLOCK') {
      if (locks.get(req.url) !== req.headers['lock-token']) { res.writeHead(409).end(); return }
      locks.delete(req.url); res.writeHead(204).end(); return
    }
    if (req.method === 'GET') {
      if (delayNextGet && req.url.endsWith('/vault.json')) { const fn = delayNextGet; delayNextGet = null; await fn() }
      if (!current) { res.writeHead(404).end(); return }
      res.writeHead(200, { ETag: current.etag }).end(current.body); return
    }
    if (req.method === 'PUT') {
      if (locking && req.headers.if && req.headers.if !== '(' + locks.get(req.url) + ')') { res.writeHead(412).end(); return }
      if (locking && locks.has(req.url) && !req.headers.if) { res.writeHead(423).end(); return }
      if (!ignoreConditions && ((req.headers['if-none-match'] === '*' && current) || (req.headers['if-match'] && req.headers['if-match'] !== current?.etag))) { res.writeHead(412).end(); return }
      const etag = '"' + (++revision) + '"'; files.set(req.url, { body, etag }); res.writeHead(current ? 204 : 201, { ETag: etag }).end(); return
    }
    if (req.method === 'DELETE') { files.delete(req.url); res.writeHead(204).end(); return }
    res.writeHead(405).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port + '/dav/'
  const request = (method, url, headers, body) => new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, res => { let text = ''; res.on('data', chunk => { text += chunk }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text })) }); req.on('error', reject); req.end(body)
  })
  return { url, files, transport: createTransport(request, core.syncUrl(url, true), () => crypto.randomBytes(8).toString('hex')), delay: fn => { delayNextGet = fn }, close: () => new Promise(resolve => server.close(resolve)) }
}
const sealRemotePayload = (value, state, k = key, cfg = config, h = hash) => {
  const header = { app: 'utpm-mobile-sync', protocol: 3, vaultId: state.vaultId, epoch: state.epoch, salt: cfg.salt, passwordHash: h }
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(k.keyV2, 'hex'), iv)
  cipher.setAAD(Buffer.from(core.stable(header)))
  const content = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return { ...header, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: content.toString('hex') }
}
const openRemotePayload = (envelope, k = key) => {
  const header = core.envelopeHeader(envelope)
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(k.keyV2, 'hex'), Buffer.from(envelope.iv, 'hex'))
  decipher.setAAD(Buffer.from(core.stable(header))); decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'hex')), decipher.final()]).toString('utf8'))
}
const readRemoteJournal = async (server, k = key) => journal.readJournalRemote({ remote: await server.transport.read(), transport: server.transport, decrypt: async env => openRemotePayload(env, k) })
const writeRemoteJournal = async (server, nextState, outboxEntries = [{ recordId: '*' }], k = key, cfg = config, h = hash) => {
  const remote = await readRemoteJournal(server, k)
  return (await journal.publishJournal({ remote: remote || {}, transport: server.transport, state: nextState, outboxEntries, encode: async (value, st) => sealRemotePayload(value, st, k, cfg, h), randomId: () => crypto.randomBytes(16).toString('hex') })).ok
}

test('sync safely converges concurrent identical account edits without losing clocks', async () => {
  const server = await serverFixture()
  const values = new Map()
  const settings = { getItem: id => values.get(id), setItem: (id, value) => values.set(id, value) }
  const db = makeDb([group, account])
  const controller = createDesktopSync({ db, getKey: () => key, getConfig: () => config, getHash: () => hash, settings })
  try {
    await controller.enable({ url: server.url, username: 'fixture', password: 'fixture', allowHttp: true })
    const base = (await readRemoteJournal(server)).state
    const remoteState = core.write(base, deviceB, account._id, { ...account, title: field('相同标题'), updateAt: 20 })
    const current = db.get(account._id)
    assert.ok(controller.db.put({ ...current, title: field('相同标题'), updateAt: 10 }).ok)
    controller.stop()
    assert.equal(await writeRemoteJournal(server, remoteState, [{ recordId: account._id }]), true)
    await controller.sync()
    assert.equal(controller.getStatus().conflicts, 0)
    assert.equal(db.get(account._id).updateAt, 20)
    const synced = (await readRemoteJournal(server)).state
    assert.equal(synced.records[account._id].length, 1)
    assert.ok(core.dominates(synced.records[account._id][0].clock, remoteState.records[account._id][0].clock))
    await controller.sync()
    assert.equal(controller.getStatus().conflicts, 0)
  } finally { controller.stop(); await server.close() }
})
test('password-free local edits retain encrypted snapshots without unlocking cloud sync', async () => {
  const server = await serverFixture()
  const values = new Map()
  const db = makeDb([group, account])
  let unlocked = true; let localKey = true
  const controller = createDesktopSync({
    db, getKey: () => unlocked ? key : null,
    getSnapshotKey: () => unlocked || localKey ? key : null,
    getConfig: () => config, getHash: () => hash,
    settings: { getItem: id => values.get(id), setItem: (id, value) => values.set(id, value) }
  })
  try {
    await controller.enable({ url: server.url, username: 'fixture', password: 'fixture', allowHttp: true })
    controller.stop(); unlocked = false
    const beforeRemote = await server.transport.read()
    const changed = { ...db.get(account._id), title: field('本地修改') }
    assert.equal(controller.db.put(changed).ok, true)
    controller.stop()
    assert.equal(db.get(account._id).title, changed.title)
    assert.equal(controller.getStatus().pending, 1)
    await controller.sync()
    assert.deepEqual((await server.transport.read()).envelope, beforeRemote.envelope)
    localKey = false
    const before = db.get(account._id)
    const rejected = controller.db.put({ ...before, title: field('不可保存') })
    assert.equal(rejected.error, true)
    assert.match(rejected.message, /快照已锁定/)
    assert.deepEqual(db.get(account._id), before)
    unlocked = true
    await controller.sync()
    assert.equal(controller.getStatus().pending, 0)
    assert.equal((await readRemoteJournal(server)).state.records[account._id][0].doc.title, changed.title)
  } finally { controller.stop(); await server.close() }
})

test('WebDAV capability probe rejects servers ignoring conditional writes and CAS prevents concurrent overwrite', async () => {
  const server = await serverFixture(); const unsafe = await serverFixture(true)
  try {
    await server.transport.probe()
    await assert.rejects(unsafe.transport.probe(), /独占锁/)
    assert.equal(await server.transport.put(seal(initial(), key, config, hash)), true)
    const old = await server.transport.read()
    const changed = seal(core.write(initial(), deviceA, account._id, null), key, config, hash)
    assert.equal(await server.transport.put(changed, old.etag), true)
    assert.equal(await server.transport.put(old.envelope, old.etag), false)
    assert.equal(await server.transport.put(old.envelope), false)
    assert.deepEqual((await server.transport.read()).envelope, changed)
  } finally { await server.close(); await unsafe.close() }
})

test('WebDAV capability probe accepts second-granularity mtime+size ETags while still rejecting static ETags', async () => {
  const makeProbeTransport = staticEtag => {
    const files = new Map()
    const request = async (method, url, headers = {}, body = '') => {
      if (method === 'MKCOL') return { status: 201, headers: {}, body: '' }
      const current = files.get(url)
      if (method === 'GET') {
        if (!current) return { status: 404, headers: {}, body: '' }
        return { status: 200, headers: { etag: current.etag }, body: current.body }
      }
      if (method === 'PUT') {
        if ((headers['If-None-Match'] === '*' && current) || (headers['If-Match'] && headers['If-Match'] !== current?.etag)) {
          return { status: 412, headers: {}, body: '' }
        }
        const etag = staticEtag ? '"static-etag"' : `"6afa7f3e-${Buffer.byteLength(body).toString(16)}"`
        files.set(url, { body, etag })
        return { status: current ? 204 : 201, headers: { etag }, body: '' }
      }
      if (method === 'DELETE') {
        files.delete(url)
        return { status: 204, headers: {}, body: '' }
      }
      return { status: 405, headers: {}, body: '' }
    }
    return createTransport(request, 'https://dav.example.invalid/dav/', () => 'probe-id')
  }
  const openlistLike = await makeProbeTransport(false).probe()
  assert.equal(openlistLike.writeMode, 'conditional')
  await assert.rejects(makeProbeTransport(true).probe(), /版本标识没有随写入变化/)
})

test('WebDAV object transport creates, reads and protects immutable journal files in both write modes', async () => {
  const conditional = await serverFixture()
  const locking = await serverFixture(true, true)
  const name = 'segment-0123456789abcdef.json'
  const first = {protocol: 3, ciphertext: 'fictional-ciphertext'}
  try {
    assert.equal(await conditional.transport.putObject(name, first), true)
    const saved = await conditional.transport.readObject(name)
    assert.deepEqual(saved.envelope, first)
    assert.equal(await conditional.transport.putObject(name, {protocol: 3, ciphertext: 'replacement'}), false)
    assert.equal(await locking.transport.probe().then(result => result.writeMode), 'lock')
    assert.equal(await locking.transport.putObject(name, first), true)
    assert.deepEqual((await locking.transport.readObject(name)).envelope, first)
    assert.equal(await locking.transport.putObject(name, {protocol: 3, ciphertext: 'replacement'}), false)
  } finally {
    await conditional.close()
    await locking.close()
  }
})
test('lock release failure preserves successful, conflicted and failed PUT outcomes', async () => {
  for (const status of [204, 412, 507]) {
    const methods = []
    const transport = createTransport(async method => {
      methods.push(method)
      if (method === 'LOCK') return {status: 200, headers: {'lock-token': '<urn:test>'}}
      if (method === 'GET') return {status: 200, headers: {etag: '"current"'}}
      return {status: method === 'PUT' ? status : 503, headers: {}}
    }, 'https://example.invalid/', () => 'unused', {writeMode: 'lock'})
    const write = transport.put({test: true}, '"current"')
    if (status === 507) await assert.rejects(write, {code: 'SYNC_QUOTA'})
    else assert.equal(await write, status === 204)
    assert.deepEqual(methods, ['LOCK', 'GET', 'PUT', 'UNLOCK'])
  }
})

test('desktop pull-only retains pending edits without accelerating polling', async () => {
  const server = await serverFixture()
  const values = new Map()
  const db = makeDb([group, account])
  const controller = createDesktopSync({db, getKey: () => key, getConfig: () => config, getHash: () => hash, settings: {getItem: k => values.get(k), setItem: (k, v) => values.set(k, v)}})
  try {
    await controller.enable({url: server.url, allowHttp: true})
    controller.setSyncMode('pull-only')
    assert.equal(controller.db.put({...db.get(account._id), username: field('pending edit')}).ok, true)
    const before = await server.transport.read()
    await controller.sync()
    const status = controller.getStatus()
    assert.ok(status.pending > 0)
    assert.ok(status.nextCheck - status.lastCheck >= 30000, 'pull-only should keep the regular polling interval')
    assert.equal((await server.transport.read()).etag, before.etag)
    controller.setSyncMode('bidirectional')
    assert.equal((await controller.sync()).pending, 0)
    assert.notEqual((await server.transport.read()).etag, before.etag)
  } finally {
    controller.stop()
    await server.close()
  }
})

test('desktop write ledger survives restart, rolls back failed writes and merges a real second client', async () => {
  const server = await serverFixture()
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-'))
  const settingsMap = new Map()
  const settings = { getItem: key => settingsMap.get(key), setItem: (key, value) => settingsMap.set(key, value) }
  const db = makeDb([group, account]); let unlocked = true
  const create = () => createDesktopSync({ db, getKey: () => unlocked ? key : null, getConfig: () => config, getHash: () => hash, storageDirectory: directory, settings })
  let controller = create()
  try {
    await controller.enable({ url: server.url, username: 'nas-user', password: 'never-on-disk', allowHttp: true })
    const base = (await readRemoteJournal(server)).state
    const remoteChange = core.write(base, deviceB, account._id, { ...account, password: field('手机编辑') })
    const localAccount = db.get(account._id)
    const updatedUsername = field('电脑编辑')
    assert.equal(controller.db.put({ ...localAccount, username: updatedUsername }).ok, true)
    assert.equal(controller.db.put({ ...localAccount, title: field('旧版本修改') }).name, 'conflict')
    assert.equal(db.get(account._id).username, updatedUsername)
    controller.stop()
    assert.ok(!fs.readFileSync(path.join(directory, 'mobile-sync-state.json'), 'utf8').includes('never-on-disk'))
    controller = create()
    assert.equal(controller.getStatus().pending, 1)
    db.fail()
    const before = db.allDocs()
    assert.equal(controller.db.put({ ...db.get(group._id), name: '失败修改' }).error, true)
    assert.deepEqual(db.allDocs(), before)
    assert.equal(await writeRemoteJournal(server, remoteChange, [{ recordId: account._id }]), true)
    await controller.sync()
    assert.equal(controller.getStatus().conflicts, 1)
    const conflict = controller.listConflicts()[0]
    controller.resolveConflict({ id: conflict.id, index: 0, copyIndex: 1, fingerprint: core.stable(conflict.entries) })
    controller.stop()
    await controller.sync()
    assert.equal(controller.getStatus().conflicts, 0)
    assert.equal(db.allDocs('account/').length, 2)
    assert.equal(controller.getStatus().pending, 0)
    controller.disable()
    await controller.enable({ url: server.url, allowHttp: true })
    assert.equal(controller.getStatus().enabled, true, 'a matching remote vault can be connected without resetting its generation')
    controller.disable()
    await controller.enable({ url: server.url, allowHttp: true, reset: true })
    const newEpoch = (await readRemoteJournal(server)).state
    assert.throws(() => core.merge(base, newEpoch), /代次/)
    // Simulate an older client having persisted two equivalent encrypted variants.
    controller.stop()
    const statePath = path.join(directory, 'mobile-sync-state.json')
    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'))
    const doc = core.cleanDoc(db.get(account._id))
    saved.state.records[account._id] = [
      { clock: { [deviceA]: 1 }, doc },
      { clock: { [deviceB]: 1 }, doc: { ...doc, title: field('中文账号') } }
    ]
    fs.writeFileSync(statePath, JSON.stringify(saved))
    controller = create()
    assert.equal(controller.getStatus().conflicts, 1)
    assert.equal(controller.listConflicts().length, 0)
    assert.equal(controller.getStatus().conflicts, 0)
    assert.ok(controller.getStatus().pending > 0)
    const resolved = JSON.parse(fs.readFileSync(statePath, 'utf8')).state.records[account._id][0]
    assert.ok(core.dominates(resolved.clock, { [deviceA]: 1 }))
    assert.ok(core.dominates(resolved.clock, { [deviceB]: 1 }))
  } finally { controller.stop(); await server.close(); fs.rmSync(directory, { recursive: true, force: true }) }
})
test('lock compatibility preserves CAS, pending edits and restart on a server ignoring HTTP conditions', async () => {
  const server = await serverFixture(true, true)
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-lock-'))
  const values = new Map()
  const db = makeDb([group, account])
  const create = () => createDesktopSync({ db, getKey: () => key, getConfig: () => config, getHash: () => hash, storageDirectory: directory, settings: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) } })
  let controller = create()
  try {
    await controller.enable({ url: server.url, allowHttp: true })
    assert.equal(controller.getStatus().writeMode, 'lock')
    assert.match(controller.getStatus().warning, /不支持条件写入/)
    assert.equal((await server.transport.probe()).writeMode, 'lock')
    const base = await server.transport.read()
    const state = (await readRemoteJournal(server)).state
    assert.equal(controller.db.put({ ...db.get(group._id), name: '兼容电脑修改' }).ok, true)
    controller.stop(); controller = create()
    assert.equal(controller.getStatus().writeMode, 'lock')
    assert.equal(controller.getStatus().pending, 1)
    const changed = core.write(state, deviceB, account._id, { ...account, username: field('兼容手机修改') })
    assert.equal(await writeRemoteJournal(server, changed, [{ recordId: account._id }]), true)
    // A stale version must not overwrite the winning upload even without If-Match.
    assert.equal(await server.transport.put(base.envelope, base.etag), false)
    // Creating again must not overwrite an existing vault without If-None-Match.
    assert.equal(await server.transport.put(base.envelope), false)
    await controller.sync()
    const merged = (await readRemoteJournal(server)).state
    assert.equal(core.materialize(merged).find(d => d._id === group._id).name, '兼容电脑修改')
    assert.equal(merged.records[account._id][0].doc.username, changed.records[account._id][0].doc.username)
    assert.equal(controller.getStatus().pending, 0)
    assert.equal(controller.getStatus().conflicts, 0)
  } finally { controller.stop(); await server.close(); fs.rmSync(directory, { recursive: true, force: true }) }
})

test('desktop sync supports browser URL objects and a two-argument request API', async () => {
  const browser = new JSDOM('')
  const modulePath = path.resolve(__dirname, '../public/mobile-sync.js')
  const loaded = { exports: {} }
  const nodeRequire = createRequire(modulePath)
  // The host's request(options, callback) API must receive a function in slot two.
  const hostHttp = {
    request: (options, listener) => {
      new EventEmitter().once('response', listener)
      return http.request(options, listener)
    }
  }
  vm.runInNewContext(fs.readFileSync(modulePath, 'utf8'), {
    module: loaded, require: name => name === 'http' ? hostHttp : nodeRequire(name), Buffer, URL: browser.window.URL, setTimeout, clearTimeout
  }, { filename: modulePath })
  const server = await serverFixture()
  const values = new Map()
  const db = makeDb([group, account])
  const controller = loaded.exports.createDesktopSync({ db, getKey: () => key, getConfig: () => config, getHash: () => hash, storageDirectory: null, settings: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) } })
  try {
    await controller.enable({ url: server.url, username: 'fixture-user', password: 'fixture-password', allowHttp: true })
    assert.equal(controller.getStatus().enabled, true)
    assert.equal(controller.db.put({ ...db.get(group._id), name: '浏览器 URL 环境更新' }).ok, true)
    controller.stop()
    await controller.sync()
    assert.equal(controller.getStatus().pending, 0)
    const remote = (await readRemoteJournal(server)).state
    assert.equal(core.materialize(remote).find(d => d._id === group._id).name, '浏览器 URL 环境更新')
  } finally { controller.stop(); await server.close(); browser.window.close() }
})

test('locking during a pending GET prevents remote application and upload', async () => {
  const server = await serverFixture()
  const values = new Map(); let unlocked = true
  const db = makeDb([group, account])
  const controller = createDesktopSync({ db, getKey: () => unlocked ? key : null, getConfig: () => config, getHash: () => hash, storageDirectory: null, settings: { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) } })
  try {
    await controller.enable({ url: server.url, allowHttp: true })
    const before = db.allDocs(); const remote = await server.transport.read()
    let release; let ready
    const pending = new Promise(resolve => { release = resolve })
    const entered = new Promise(resolve => { ready = resolve })
    server.delay(async () => { ready(); await pending })
    const operation = controller.sync(); await entered
    unlocked = false; controller.stop(); release()
    await assert.rejects(operation, /锁定/)
    assert.deepEqual(db.allDocs(), before)
    assert.equal((await server.transport.read()).etag, remote.etag)
  } finally { controller.stop(); await server.close() }
})

test('protocol 3 preserves cross-device recovery and safely merges disjoint fields while protecting credentials', () => {
  const doc = {_id: 'account/shared', groupId: 'group/default', title: field('Fictional title'), username: field('fictional-user'), password: field('fictional-password'), remark: field('Fictional note'), templateType: 'login', tags: ['fixture'], futureMetadata: {retained: true}};
  const original = core.createState('fixture-vault-1234', 'fixture-epoch-1234', deviceA, [{_id: 'group/default', name: 'Fixture'}, doc]);
  const a = core.write(original, deviceA, doc._id, {...doc, title: field('Changed title')});
  const b = core.write(original, deviceB, doc._id, {...doc, remark: field('Changed note')});
  const merged = core.merge(a, b);
  const c = core.write(original, 'third-device-1234', doc._id, {...doc, favorite: true});
  assert.deepEqual(core.merge(core.merge(a,b), c), core.merge(a, core.merge(b,c)), 'field merge must remain associative across three devices');
  assert.deepEqual(core.merge(merged, merged), merged, 'field merge must be idempotent');
  assert.equal(core.conflicts(merged).length, 0);
  assert.equal(core.materialize(merged).find(row => row._id === doc._id).title, a.records[doc._id][0].doc.title);
  assert.equal(core.materialize(merged).find(row => row._id === doc._id).remark, b.records[doc._id][0].doc.remark);
  const username = core.write(original, deviceA, doc._id, {...doc, username: field('changed-user')});
  const passwordChange = core.write(original, deviceB, doc._id, {...doc, password: field('changed-password')});
  assert.equal(core.conflicts(core.merge(username, passwordChange)).length, 1);
  const deleted = core.write(merged, deviceA, doc._id, null);
  const remote = core.merge(original, deleted);
  const [recovery] = maintenance.rows(remote, 'recovery/');
  assert.deepEqual(recovery.original.futureMetadata, {retained: true});
  const purged = core.write(remote, deviceA, recovery._id, null);
  const fromSnapshot = maintenance.restore(purged, deviceB, remote, [recovery._id]);
  assert.deepEqual(core.materialize(fromSnapshot).find(row => row._id === doc._id), recovery.original);

  const restored = maintenance.recoveryRestore(remote, deviceB, recovery._id);
  assert.equal(maintenance.rows(restored, 'recovery/').length, 0);
  assert.deepEqual(core.materialize(restored).find(row => row._id === doc._id), recovery.original);
  assert.throws(() => maintenance.recoveryRestore(restored, deviceB, recovery._id));
  const checkpoint = maintenance.checkpoint(remote, deviceA, 'fixture-next-epoch');
  assert.equal(maintenance.stats(checkpoint).tombstones, 0);
  assert.equal(maintenance.stats(checkpoint).recovery, 1);
  assert.throws(() => core.merge(checkpoint, original), /代次/);
  assert.throws(() => core.validateState({...original, protocol: 4}), /协议/);
});

test('device sync cursors track content clocks without creating a device-record feedback loop', () => {
  const initial = core.createState('cursor-vault-12345', 'cursor-epoch-12345', deviceA, [group, account])
  const remote = core.write(initial, deviceB, account._id, {...account, title: field('Remote title')})
  const merged = core.merge(initial, remote)
  const withCursor = maintenance.recordSyncCursor(merged, remote, deviceA, 'Fixture desktop', 'bidirectional', 1000)
  const current = maintenance.rows(withCursor, 'device/').find(device => device._id === 'device/' + deviceA)
  assert.equal(current.cursor.uploaded[deviceB], 1)
  assert.equal(current.cursor.pulled[deviceB], 1)
  assert.equal(current.lastSyncedAt, 1000)
  assert.equal(maintenance.recordSyncCursor(withCursor, remote, deviceA, 'Fixture desktop', 'bidirectional', 2000), withCursor)
})

test('device records show platform and activity, and retirement requires explicit reactivation from another device', () => {
  const now = 2_000_000_000_000
  const initial = core.createState('device-vault-12345', 'device-epoch-12345', deviceA, [group, account])
  let state = maintenance.heartbeat(initial, deviceA, 'uTools', now, {platform: 'uTools'})
  state = maintenance.heartbeat(state, deviceB, 'Android', now - 40 * 24 * 60 * 60 * 1000, {platform: 'Android'})
  const phoneId = 'device/' + deviceB
  const phone = maintenance.rows(state, 'device/').find(row => row._id === phoneId)
  state = core.write(state, deviceA, phoneId, {...phone, name: '旅行手机'})

  const listed = maintenance.deviceList(state, deviceA, now)
  assert.equal(listed[0].status, 'current')
  assert.equal(listed[0].platform, 'uTools')
  const listedPhone = listed.find(row => row._id === phoneId)
  assert.equal(listedPhone.name, '旅行手机')
  assert.equal(listedPhone.platform, 'Android')
  assert.equal(listedPhone.status, 'inactive')

  const retiredBranch = core.write(state, deviceA, phoneId, {...phone, retired: true})
  const activeBranch = core.write(state, deviceB, phoneId, {...phone, lastSeen: now})
  const concurrent = core.merge(retiredBranch, activeBranch)
  const conflictedPhone = maintenance.deviceList(concurrent, deviceA, now).find(row => row._id === phoneId)
  assert.equal(conflictedPhone.retired, true, 'a concurrent retired version must remain blocked')
  assert.equal(conflictedPhone.conflicted, true)
  assert.equal(maintenance.isDeviceRetired(concurrent, deviceB), true)
  assert.equal(maintenance.heartbeat(concurrent, deviceB, 'Android', now + 60 * 60 * 1000), concurrent)
  assert.throws(() => maintenance.recordSyncCursor(concurrent, concurrent, deviceB, 'Android', 'bidirectional', now), error => error.code === 'SYNC_DEVICE_RETIRED')
  assert.deepEqual(classifyError(Object.assign(new Error('retired'), {code: 'SYNC_DEVICE_RETIRED'})), {
    kind: 'attention', retry: false, action: '请在另一台活动设备上重新启用此设备后再同步'
  })

  const local = {state: concurrent, managementRevision: 7, pending: 0}
  assert.throws(() => maintenance.apply(local, deviceB, {action: 'device.reactivate', id: phoneId, revision: 7, confirmed: true}), /当前设备/)
  const reactivated = maintenance.apply(local, deviceA, {action: 'device.reactivate', id: phoneId, revision: 7, confirmed: true})
  assert.equal(maintenance.isDeviceRetired(reactivated.state, deviceB), false)
  assert.equal(reactivated.state.records[phoneId].length, 1, 'explicit reactivation joins concurrent versions')
  const afterReconnect = core.merge(concurrent, reactivated.state)
  assert.doesNotThrow(() => maintenance.recordSyncCursor(afterReconnect, reactivated.state, deviceB, 'Android', 'bidirectional', now + 2 * 60 * 60 * 1000))

  const recentPhone = maintenance.heartbeat(initial, deviceB, 'Android', Date.now(), {platform: 'Android'})
  assert.throws(() => maintenance.apply({state: recentPhone, managementRevision: 1}, deviceA, {action: 'device.delete', id: phoneId, revision: 1, confirmed: true}), /30 天内有同步/)
  const retiredForDelete = maintenance.apply({...local, state: reactivated.state}, deviceA, {action: 'device.retire', id: phoneId, revision: 7, confirmed: true})
  const deleted = maintenance.apply({...local, state: retiredForDelete.state}, deviceA, {action: 'device.delete', id: phoneId, revision: 7, confirmed: true})
  assert.equal(deleted.state.minWriter, core.DEVICE_DELETE_WRITER)
  assert.equal(deleted.state.records[phoneId][0].doc.writer, core.DEVICE_DELETE_WRITER)
  assert.equal(deleted.state.records[phoneId][0].doc.name, '已删除设备')
  assert.equal(deleted.state.records[phoneId][0].doc.cursor, undefined, 'deletion keeps only the private minimum blocker data')
  assert.equal(maintenance.deviceList(deleted.state, deviceA).some(row => row._id === phoneId), false)
  assert.equal(maintenance.isDeviceRetired(deleted.state, deviceB), true, 'a hidden deletion marker must keep stale clients blocked')
  assert.equal(maintenance.heartbeat(deleted.state, deviceB, 'Android'), deleted.state)
  assert.throws(() => maintenance.recordSyncCursor(deleted.state, deleted.state, deviceB, 'Android', 'bidirectional'), error => error.code === 'SYNC_DEVICE_RETIRED')
  assert.throws(() => maintenance.apply({...local, state: deleted.state}, deviceA, {action: 'device.reactivate', id: phoneId, revision: 7, confirmed: true}), /已删除/)
  assert.equal(maintenance.deviceList(core.merge(deleted.state, state), deviceA).some(row => row._id === phoneId), false, 'stale records must not make a deleted device reappear')

  assert.throws(() => core.validateState({...initial, protocol: 2}), /协议/)
})

test('selective snapshot restore preserves unrelated edits and requires a fresh explicit confirmation', () => {
  const initial = core.createState('fixture-vault-1234', 'fixture-epoch-1234', deviceA, [{_id: 'group/default', name: 'Fixture'}, {_id: 'account/one', groupId: 'group/default', title: field('One')}, {_id: 'account/two', groupId: 'group/default', title: field('Two')}]);
  const snapshots = maintenance.snapshot([], initial, 'fixture snapshot', 'fixture-snapshot');
  let state = core.write(initial, deviceA, 'account/one', {...core.materialize(initial)[1], title: field('Changed one')});
  state = core.write(state, deviceA, 'account/two', {...core.materialize(initial)[2], title: field('Changed two')});
  const local = {state, snapshots, managementRevision: 3, pending: 2};
  assert.throws(() => maintenance.apply(local, deviceA, {action: 'restore', snapshotId: 'fixture-snapshot', ids: ['account/one']}), /确认/);
  assert.throws(() => maintenance.apply(local, deviceA, {action: 'restore', snapshotId: 'fixture-snapshot', ids: ['account/one'], confirmed: true, revision: 2}), /变化/);
  const restored = maintenance.apply(local, deviceA, {action: 'restore', snapshotId: 'fixture-snapshot', ids: ['account/one'], confirmed: true, revision: 3});
  assert.equal(restored.state.records['account/one'][0].doc.title, initial.records['account/one'][0].doc.title);
  assert.equal(restored.state.records['account/two'][0].doc.title, state.records['account/two'][0].doc.title);
  assert.equal(restored.pending, 3);
  const withDevice = {...local, state: maintenance.heartbeat(local.state, deviceA, 'Desktop'), pending: 0};
  const renamed = maintenance.apply(withDevice, deviceA, {action: 'device.rename', id: 'device/' + deviceA, name: 'Fixture desktop', revision: 3, confirmed: true});
  const heartbeat = maintenance.heartbeat(renamed.state, deviceA, 'uTools', Date.now() + 20 * 60000);
  assert.equal(maintenance.rows(heartbeat, 'device/')[0].name, 'Fixture desktop');
  assert.throws(() => maintenance.apply(renamed, deviceA, {action: 'device.retire', id: 'device/' + deviceA, revision: 3, confirmed: true}), /当前设备/);
});
test('uTools management encrypts local snapshots, exports compatible backups and restores selected records after restart', async () => {
  const server = await serverFixture();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-managed-sync-'));
  const values = new Map(); const settings = {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)};
  const db = makeDb([group, account]);
  let activeKey = key; let activeHash = hash;
  const make = () => createDesktopSync({db, getKey: () => activeKey, getConfig: () => config, getHash: () => activeHash, storageDirectory: directory, settings});
  let controller = make();
  try {
    await controller.enable({url: server.url, allowHttp: true});
    await controller.sync();
    assert.equal((await server.transport.read()).envelope.protocol, 3);
    assert.equal(controller.db.remove(db.get(account._id)).error, undefined);
    await controller.sync();
    let info = controller.manage({action: 'status'});
    assert.equal(info.recovery.length, 1);
    controller.manage({action: 'recovery.restore', id: info.recovery[0].id, revision: info.revision, confirmed: true});
    const backup = JSON.parse(controller.manage({action: 'export'}).content);
    assert.equal(controller.manage({action: 'file.preview', envelope: backup}).accounts, 1);
    assert.ok(!JSON.stringify(backup).includes(group.name));
    const disk = JSON.parse(fs.readFileSync(path.join(directory, 'mobile-sync-state.json'), 'utf8'));
    assert.ok(disk.snapshots.length);
    assert.ok(disk.snapshots.every(row => row.envelope && !row.state));
    controller.stop(); controller = make();
    info = controller.manage({action: 'status'});
    const item = info.snapshots.find(row => row.accounts === 1);
    const preview = controller.manage({action: 'preview', snapshotId: item.id});
    assert.ok(preview.items.some(row => row.id === account._id));
    assert.ok(!JSON.stringify(preview).includes('keyV2'));
    controller.manage({action: 'restore', snapshotId: item.id, ids: [account._id], revision: info.revision, confirmed: true});
    assert.equal(db.get(account._id).password, account.password);
    await controller.sync(); controller.disable();
    const saved = controller.readRaw(); const oldDocs = db.allDocs();
    const latest = JSON.parse(controller.manage({action: 'export'}).content);
    const nextKey = {keyV2: crypto.scryptSync('fictional-next-root-master', Buffer.from(config.salt, 'hex'), 32).toString('hex')};
    const nextHash = bcrypt.hashSync('fictional-next-root-master', 10);
    const codec = require('../public/preload/crypto').createCrypto({getDb: () => db});
    const migrateDoc = (doc, oldKey, newKey) => {
      const result = core.clone(doc);
      core.FIELDS.forEach(name => {if(result[name]) result[name] = codec.encryptValue(newKey, codec.decryptValue(oldKey, result[name]));});
      if(result.passwordHistory) result.passwordHistory = result.passwordHistory.map(row => ({...row, value: codec.encryptValue(newKey, codec.decryptValue(oldKey, row.value))}));
      return result;
    };
    assert.throws(() => controller.prepareMasterPasswordChange({oldKey:key, newKey:nextKey, newHash:nextHash, migrateDoc}), /最新同步加密备份/);
    const migrated = controller.prepareMasterPasswordChange({oldKey:key, newKey:nextKey, newHash:nextHash, migrateDoc, backup:latest});
    for(const doc of core.materialize(migrated.state)) db.put({...doc, _rev:db.get(doc._id)?._rev});
    controller.restoreRaw(migrated); activeKey=nextKey; activeHash=nextHash;
    const migratedInfo = controller.manage({action:'status'});
    assert.equal(migratedInfo.protocol, 3);
    for(const snapshot of migratedInfo.snapshots) controller.manage({action:'preview', snapshotId:snapshot.id});
    assert.equal(codec.decryptValue(nextKey, db.get(account._id).password), codec.decryptValue(key, account.password));
    await assert.rejects(controller.enable({url:server.url, allowHttp:true}), /新的空/);
    for(const doc of oldDocs) db.put({...doc, _rev:db.get(doc._id)?._rev});
    controller.restoreRaw(saved); activeKey=key; activeHash=hash;
    assert.equal(controller.manage({action:'status'}).protocol, 3);
  } finally {controller.stop(); await server.close(); fs.rmSync(directory, {recursive: true, force: true});}
});

test('uTools connectExisting imports an existing WebDAV vault and adopts its salt and passwordHash when local differs', async () => {
  const bcrypt = require('../public/bcrypt/bcrypt');
  const server = await serverFixture();
  const emptyServer = await serverFixture();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-src-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-dst-'));
  const remotePassword = 'remote-vault-master-password';
  const remoteSalt = crypto.randomBytes(16).toString('hex');
  const remoteHash = bcrypt.hashSync(remotePassword, 4);
  const remoteKey = { version: 2, keyV2: crypto.scryptSync(remotePassword, Buffer.from(remoteSalt, 'hex'), 32).toString('hex') };
  const remoteConfig = { _id: 'system/crypto-config', version: 2, salt: remoteSalt };
  const remoteCodec = require('../public/preload/crypto').createCrypto({ getDb: () => makeDb([remoteConfig]) });
  const remoteAccount = { _id: 'account/remote-1', groupId: group._id, title: remoteCodec.encryptValue(remoteKey, '云端账号'), username: remoteCodec.encryptValue(remoteKey, 'alice'), password: remoteCodec.encryptValue(remoteKey, 's3cr3t'), updateAt: 100 };
  const dbA = makeDb([group, remoteAccount]);
  const settingsA = new Map();
  const controllerA = createDesktopSync({ db: dbA, getKey: () => remoteKey, getConfig: () => remoteConfig, getHash: () => remoteHash, storageDirectory: dirA, settings: { getItem: k => settingsA.get(k), setItem: (k, v) => settingsA.set(k, v) } });

  const localSalt = crypto.randomBytes(16).toString('hex');
  const localHash = bcrypt.hashSync('local-different-password', 4);
  const localKey = { version: 2, keyV2: crypto.scryptSync('local-different-password', Buffer.from(localSalt, 'hex'), 32).toString('hex') };
  let activeConfig = { _id: 'system/crypto-config', version: 2, salt: localSalt };
  let activeHash = localHash;
  let activeKey = localKey;
  let adopted = 0;
  const dbB = makeDb([{ _id: 'group/local-only', name: '本机旧分组', parentId: '' }]);
  const settingsB = new Map();
  const controllerB = createDesktopSync({
    db: dbB,
    getKey: () => activeKey,
    getConfig: () => activeConfig,
    getHash: () => activeHash,
    verifyPassword: (pass, h) => bcrypt.compareSync(String(pass || ''), h),
    adoptCredentials: ({ salt, passwordHash, keyIV }) => {
      adopted += 1;
      activeConfig = { _id: 'system/crypto-config', version: 2, salt };
      activeHash = passwordHash;
      activeKey = keyIV;
    },
    storageDirectory: dirB,
    settings: { getItem: k => settingsB.get(k), setItem: (k, v) => settingsB.set(k, v) }
  });

  try {
    await controllerA.enable({ url: server.url, allowHttp: true });
    await assert.rejects(controllerB.enable({ url: server.url, allowHttp: true }), /目录已有密码库/);
    await assert.rejects(controllerB.connectExisting({ url: server.url, allowHttp: true, masterPassword: remotePassword, confirmed: false }), /确认/);
    await assert.rejects(controllerB.connectExisting({ url: emptyServer.url, allowHttp: true, masterPassword: remotePassword, confirmed: true }), /没有同步密码库/);
    await assert.rejects(controllerB.connectExisting({ url: server.url, allowHttp: true, masterPassword: 'wrong-password', confirmed: true }), /主密码错误/);
    assert.equal(adopted, 0);

    const result = await controllerB.connectExisting({ url: server.url, allowHttp: true, masterPassword: remotePassword, confirmed: true });
    assert.equal(result.enabled, true);
    assert.equal(result.credentialsChanged, true);
    assert.equal(adopted, 1);
    assert.equal(activeConfig.salt, remoteSalt);
    assert.equal(activeHash, remoteHash);
    assert.equal(dbB.get('group/local-only'), null);
    assert.equal(dbB.get(group._id)?.name, group.name);
    assert.equal(remoteCodec.decryptValue(activeKey, dbB.get(remoteAccount._id).title), '云端账号');
    await controllerB.sync();
    assert.equal(controllerB.getStatus().pending, 0);
  } finally {
    controllerA.stop();
    controllerB.stop();
    await server.close();
    await emptyServer.close();
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test('upgraded protocol 3 vaults remain compatible with legacy writer 2 device records', () => {
  const initial = core.createState('fixture-vault-legacy-dev', 'fixture-epoch-legacy-dev', deviceA, [
    { _id: 'group/default', name: 'Fixture' }
  ]);
  const legacyDeviceState = {
    ...initial,
    records: {
      ...initial.records,
      ['device/' + deviceB]: [{
        clock: { [deviceB]: 1 },
        doc: {
          _id: 'device/' + deviceB,
          name: 'Legacy Edge Device',
          writer: 2,
          lastSeen: Date.now() - 86400000,
          retired: false
        }
      }]
    }
  };
  assert.doesNotThrow(() => core.validateState(legacyDeviceState));
  const merged = maintenance.recordSyncCursor(legacyDeviceState, legacyDeviceState, deviceA, 'uTools', 'bidirectional');
  assert.equal(maintenance.deviceList(merged, deviceA).length, 2);
});

test('device labels include model/host and upgrade generic placeholder names without overwriting custom names', () => {
  assert.equal(maintenance.formatDeviceLabel({ fallback: 'Windows', model: 'JIAOLONG Series', host: 'Jin-Notebook' }), 'JIAOLONG Series (Jin-Notebook)');
  assert.equal(maintenance.formatDeviceLabel({ fallback: 'Android', brand: 'Xiaomi', model: '23116PN5BC', host: '小米14' }), 'Xiaomi 23116PN5BC (小米14)');
  assert.equal(maintenance.formatDeviceLabel({ fallback: 'Windows', model: 'To be filled by O.E.M.', host: 'Workstation-01' }), 'Workstation-01');
  assert.equal(maintenance.formatDeviceLabel({ fallback: 'Edge', os: 'Windows' }), 'Edge (Windows)');

  const initial = core.createState('fixture-vault-device-name', 'fixture-epoch-device-name', deviceA, [
    { _id: 'group/default', name: 'Fixture' }
  ]);
  const withGeneric = maintenance.recordSyncCursor(initial, initial, deviceA, 'uTools', 'bidirectional');
  const upgraded = maintenance.recordSyncCursor(withGeneric, withGeneric, deviceA, 'JIAOLONG Series (Jin-Notebook)', 'bidirectional', Date.now() + 1000, { platform: 'uTools' });
  const upgradedDevice = maintenance.deviceList(upgraded, deviceA).find(row => row._id === 'device/' + deviceA);
  assert.equal(upgradedDevice.name, 'JIAOLONG Series (Jin-Notebook)');
  assert.equal(upgradedDevice.platform, 'uTools');

  const renamed = maintenance.apply({ state: upgraded, managementRevision: 0 }, deviceA, {
    action: 'device.rename',
    id: 'device/' + deviceA,
    name: '公司主力机',
    revision: 0,
    confirmed: true
  });
  const afterNextSync = maintenance.recordSyncCursor(renamed.state, renamed.state, deviceA, 'Other Model (Host)', 'bidirectional', Date.now() + 2000, { platform: 'uTools' });
  assert.equal(maintenance.deviceList(afterNextSync, deviceA).find(row => row._id === 'device/' + deviceA).name, '公司主力机');
});

test('protocol 3 validates encrypted passkeys, prevents silent concurrent passkey merge, and summarizes passkey conflicts', () => {
  const { getConflictPlaintextRows } = require('../public/conflict-diff');
  const key = { version: 2, keyV2: crypto.randomBytes(32).toString('hex') };
  const enc = value => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key.keyV2, 'hex'), iv);
    const out = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
    return 'v2:' + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + out.toString('hex');
  };
  const makePasskey = (id, rpId, userName) => ({
    id,
    credentialId: enc('cred-' + id),
    rpId: enc(rpId),
    rpName: enc('Example'),
    userHandle: enc('uh-' + id),
    userName: enc(userName),
    userDisplayName: enc(userName),
    algorithm: -7,
    privateKey: enc('pkcs8-secret-' + id),
    publicKey: enc('spki-pub-' + id),
    signCount: 0,
    transports: ['internal'],
    discoverable: true,
    createdAt: 1700000000000,
    lastUsedAt: 0
  });

  const baseDoc = {
    _id: 'account/pk1',
    groupId: 'group/default',
    templateType: 'login',
    title: enc('Example'),
    passkeys: [makePasskey('pk-1', 'example.com', 'alice@example.com')]
  };
  let stateA = core.createState('vault-pk', 'epoch-pk', deviceA, [{ _id: 'group/default', name: '默认分组' }, baseDoc]);
  let stateB = core.clone(stateA);

  assert.throws(() => core.write(stateA, deviceA, 'account/pk-bad', {
    _id: 'account/pk-bad',
    groupId: 'group/default',
    templateType: 'note',
    title: enc('Note'),
    passkeys: [makePasskey('pk-bad', 'example.com', 'a')]
  }), /仅登录账号支持通行密钥/);

  assert.throws(() => core.write(stateA, deviceA, 'account/pk-plain', {
    _id: 'account/pk-plain',
    groupId: 'group/default',
    templateType: 'login',
    title: enc('Plain'),
    passkeys: [{ ...makePasskey('pk-plain', 'example.com', 'a'), privateKey: 'plaintext-secret' }]
  }), /通行密钥格式异常/);

  stateA = core.write(stateA, deviceA, 'account/pk1', {
    ...baseDoc,
    passkeys: [makePasskey('pk-a', 'example.com', 'alice-a@example.com')]
  });
  stateB = core.write(stateB, deviceB, 'account/pk1', {
    ...baseDoc,
    passkeys: [makePasskey('pk-b', 'example.com', 'alice-b@example.com')]
  });

  const merged = core.merge(stateA, stateB);
  const conflicts = core.conflicts(merged);
  assert.equal(conflicts.length, 1);
  assert.ok(maintenance.differences(conflicts[0].entries).includes('通行密钥'));

  const rows = getConflictPlaintextRows([
    { passkeys: [{ rpId: 'example.com', userName: 'alice-a@example.com' }] },
    { passkeys: [{ rpId: 'example.com', userName: 'alice-b@example.com' }] }
  ]);
  assert.ok(rows.some(r => r.field === 'passkeys' && r.differs && r.values[0].includes('alice-a@example.com')));
});

test('uTools connectExisting mergeLocal recovers after state loss without overwriting local or remote changes', async () => {
  const bcrypt = require('../public/bcrypt/bcrypt');
  const server = await serverFixture();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-merge-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-sync-merge-b-'));
  const password = 'shared-master-password';
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = bcrypt.hashSync(password, 4);
  const key = { version: 2, keyV2: crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32).toString('hex') };
  const cfg = { _id: 'system/crypto-config', version: 2, salt };
  const codec = require('../public/preload/crypto').createCrypto({ getDb: () => makeDb([cfg]) });
  const encDoc = (id, groupId, title, user, pass, updateAt) => ({
    _id: id,
    groupId,
    templateType: 'login',
    title: codec.encryptValue(key, title),
    username: codec.encryptValue(key, user),
    password: codec.encryptValue(key, pass),
    updateAt
  });

  const shared = encDoc('account/shared-1', group._id, '共享条目', 'alice', 'p1', 100);
  const conflictInitial = encDoc('account/conflict-1', group._id, '两边都改了', 'alice', 'old-pass', 100);
  const dbA = makeDb([group, shared, conflictInitial]);
  const dbB = makeDb([group]);
  const settingsA = new Map();
  const settingsB = new Map();
  let unlockedA = true;
  const controllerA1 = createDesktopSync({
    db: dbA,
    getKey: () => unlockedA ? key : null,
    getConfig: () => cfg,
    getHash: () => hash,
    verifyPassword: (p, h) => bcrypt.compareSync(String(p || ''), h),
    storageDirectory: dirA,
    settings: { getItem: k => settingsA.get(k), setItem: (k, v) => settingsA.set(k, v) }
  });
  const controllerB = createDesktopSync({
    db: dbB,
    getKey: () => key,
    getConfig: () => cfg,
    getHash: () => hash,
    verifyPassword: (p, h) => bcrypt.compareSync(String(p || ''), h),
    storageDirectory: dirB,
    settings: { getItem: k => settingsB.get(k), setItem: (k, v) => settingsB.set(k, v) }
  });

  try {
    await controllerA1.enable({ url: server.url, allowHttp: true });
    await controllerA1.sync();
    await controllerB.connectExisting({ url: server.url, allowHttp: true, masterPassword: password, confirmed: true });

    // Other device B adds new group + account, updates conflictInitial, and syncs.
    const remoteGroup = { _id: 'group/remote-new', name: '其他设备分组', parentId: '' };
    const remoteAccount = encDoc('account/remote-new', remoteGroup._id, '手机新增条目', 'bob', 'remote-pw', 200);
    assert.equal(controllerB.db.put(remoteGroup).ok, true);
    assert.equal(controllerB.db.put(remoteAccount).ok, true);
    assert.equal(controllerB.db.put({
      ...encDoc('account/conflict-1', group._id, '两边都改了', 'alice', 'remote-edited-pw', 250),
      _rev: dbB.get('account/conflict-1')._rev
    }).ok, true);
    await controllerB.sync();

    // Simulate dev uTools losing mobile-sync-state.json while local DB still has local changes.
    controllerA1.stop();
    const stateFile = path.join(dirA, 'mobile-sync-state.json');
    const bakFile = stateFile + '.bak';
    fs.rmSync(stateFile, { force: true });
    fs.rmSync(bakFile, { force: true });

    // Re-encrypt shared entry locally with new IV (same plaintext) + add local-only entry + edit conflict locally.
    assert.equal(dbA.put({
      ...encDoc('account/shared-1', group._id, '共享条目', 'alice', 'p1', 100),
      _rev: dbA.get('account/shared-1')._rev
    }).ok, true);
    assert.equal(dbA.put(encDoc('account/local-new', group._id, '开发版新增条目', 'dev', 'local-pw', 300)).ok, true);
    assert.equal(dbA.put({
      ...encDoc('account/conflict-1', group._id, '两边都改了', 'alice', 'local-edited-pw', 280),
      _rev: dbA.get('account/conflict-1')._rev
    }).ok, true);

    const controllerA2 = createDesktopSync({
      db: dbA,
      getKey: () => unlockedA ? key : null,
      getConfig: () => cfg,
      getHash: () => hash,
      verifyPassword: (p, h) => bcrypt.compareSync(String(p || ''), h),
      storageDirectory: dirA,
      settings: { getItem: k => settingsA.get(k), setItem: (k, v) => settingsA.set(k, v) }
    });
    assert.equal(controllerA2.getStatus().enabled, false);
    assert.equal(controllerA2.getStatus().rememberedConnection.url, server.url);

    unlockedA = false;
    await assert.rejects(
      controllerA2.connectExisting({ url: server.url, allowHttp: true, masterPassword: password, confirmed: true, mergeLocal: true }),
      /先解锁本机密码库/
    );
    unlockedA = true;

    const merged = await controllerA2.connectExisting({
      url: server.url,
      allowHttp: true,
      masterPassword: password,
      confirmed: true,
      mergeLocal: true
    });
    assert.equal(merged.enabled, true);
    assert.equal(merged.credentialsChanged, false);
    assert.equal(merged.mergeLocal, true);
    assert.equal(merged.conflicts, 1);

    // Local now has both remote new items and local new items without false conflict on shared-1.
    assert.equal(dbA.get('group/remote-new')?.name, '其他设备分组');
    assert.equal(codec.decryptValue(key, dbA.get('account/remote-new').title), '手机新增条目');
    assert.equal(codec.decryptValue(key, dbA.get('account/local-new').title), '开发版新增条目');
    const conflictEntries = controllerA2.listConflicts();
    assert.equal(conflictEntries.length, 1);
    assert.equal(conflictEntries[0].id, 'account/conflict-1');

    // Sync uploads local-new + conflict to WebDAV, and device B receives local-new.
    await controllerA2.sync();
    assert.equal(controllerA2.getStatus().pending, 0);
    await controllerB.sync();
    assert.equal(codec.decryptValue(key, dbB.get('account/local-new').title), '开发版新增条目');
    assert.equal(controllerB.listConflicts().length, 1);

    // Verify automatic .bak recovery when primary state file is corrupted.
    controllerA2.stop();
    fs.writeFileSync(stateFile, '{corrupt');
    const controllerA3 = createDesktopSync({
      db: dbA,
      getKey: () => key,
      getConfig: () => cfg,
      getHash: () => hash,
      storageDirectory: dirA,
      settings: { getItem: k => settingsA.get(k), setItem: (k, v) => settingsA.set(k, v) }
    });
    assert.equal(controllerA3.getStatus().enabled, true);
    assert.equal(controllerA3.getStatus().url, server.url);
    controllerA3.stop();
  } finally {
    controllerA1.stop();
    controllerB.stop();
    await server.close();
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test('uTools local sync skips snapshot rotation for lastUsedAt-only writes and suppresses onChanged when remote docs are unchanged', async () => {
  const server = await serverFixture();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-perf-sync-'));
  const settingsMap = new Map();
  const db = makeDb([group, account]);
  let changedCalls = 0;
  const controller = createDesktopSync({
    db,
    getKey: () => key,
    getConfig: () => config,
    getHash: () => hash,
    storageDirectory: directory,
    settings: { getItem: k => settingsMap.get(k), setItem: (k, v) => settingsMap.set(k, v) },
    onChanged: () => { changedCalls += 1; }
  });
  try {
    await controller.enable({ url: server.url, allowHttp: true });
    await controller.sync();
    const initialChanged = changedCalls;

    // A pure lastUsedAt touch should queue outbox sync without overwriting snapshot history.
    const beforeSnapshots = controller.manage({ action: 'status' }).snapshots.map(s => s.id);
    controller.db.put({ ...db.get(account._id), lastUsedAt: Date.now() });
    const afterLastUsedSnapshots = controller.manage({ action: 'status' }).snapshots.map(s => s.id);
    assert.deepEqual(afterLastUsedSnapshots, beforeSnapshots);
    assert.ok(controller.getStatus().pending > 0);

    // Syncing local-only changes back to server when remote has no new business docs must not fire onChanged.
    await controller.sync();
    assert.equal(changedCalls, initialChanged);
    assert.equal(controller.getStatus().pending, 0);

    // Editing a real field creates a snapshot and preserves snapshot preview compatibility via cache.
    controller.db.put({ ...db.get(account._id), favorite: true });
    const statusAfterRealEdit = controller.manage({ action: 'status' });
    assert.ok(statusAfterRealEdit.snapshots.length > beforeSnapshots.length);
    const preview = controller.manage({ action: 'preview', snapshotId: statusAfterRealEdit.snapshots[0].id });
    assert.ok(preview.items.some(row => row.id === account._id));
  } finally {
    controller.stop();
    await server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
