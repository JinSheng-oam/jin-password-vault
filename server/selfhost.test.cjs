'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { webcrypto, randomBytes } = require('node:crypto')
const { createVaultServer } = require('./http.cjs')
const { openStore } = require('./store.cjs')
const { createWebCryptoCodec, createSelfhostTransport, loginSelfhost } = require('../public/selfhost-sync')
const { seal, open } = require('../public/mobile-sync')
const core = require('../public/mobile-sync-core')
const journal = require('../public/mobile-sync-journal')

const origin = 'https://selfhost.example.invalid'
const initial = 'fixture-admin-password'
const password = 'fixture-user-passphrase'
const masterPassword = 'fixture-master-passphrase'

async function listen (options) {
  const { server, store } = createVaultServer({ origin, ...options })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = `http://127.0.0.1:${server.address().port}`
  const response = (path, { method = 'GET', headers = {}, payload } = {}) => fetch(address + path, {
    method, headers: { ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: payload === undefined ? undefined : typeof payload === 'string' ? payload : JSON.stringify(payload)
  })
  const request = async (method, url, headers, body) => {
    assert.equal(new URL(url).origin, origin)
    const result = await response(new URL(url).pathname, { method, headers, payload: body || undefined })
    return { status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() }
  }
  return { store, response, request, close: () => new Promise(resolve => server.close(resolve)) }
}

async function createAdminSession (service) {
  const response = await service.response('/api/v1/admin/login', { method: 'POST', headers: { Origin: origin }, payload: { username: 'admin', password: initial } })
  assert.equal(response.status, 204)
  const cookie = response.headers.get('set-cookie')
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/)
  const headers = { Cookie: cookie.split(';')[0], Origin: origin }
  const session = await service.response('/api/v1/admin/session', { headers })
  assert.equal(session.status, 200)
  headers['X-CSRF-Token'] = (await session.json()).csrf
  return (path, method = 'GET', payload) => service.response('/api/v1/admin' + path, { method, headers, payload })
}

test('accounts, devices, encrypted sync, concurrent writes and offline database restore', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'moxia-selfhost-'))
  const filename = join(directory, 'server.sqlite')
  const backup = join(directory, 'backup.sqlite')
  const recovered = join(directory, 'recovered.sqlite')
  let time = Date.now()
  let service = await listen({ filename, now: () => time })
  t.after(async () => { if (service) await service.close(); rmSync(directory, { recursive: true, force: true }) })
  const { request, store } = service
  await store.createAccount('admin', 'admin', initial, { onlyFirst: true })
  assert.equal((await service.response('/api/v1/admin/login', { method: 'POST', payload: { username: 'admin', password: initial } })).status, 403)
  const admin = await createAdminSession(service)
  const users = []
  for (const username of ['alpha', 'beta']) {
    const created = await admin('/users', 'POST', { username })
    assert.equal(created.status, 201)
    users.push(await created.json())
  }
  assert.equal((await admin('/users', 'POST', { username: 'Alpha' })).status, 409)
  assert.equal((await admin('/users')).status, 200)
  const login = user => ({ url: origin, username: user.username, password, masterPassword })
  await assert.rejects(loginSelfhost(request, { ...login(users[0]), password: users[0].temporaryPassword }, null, 'first'), { code: 'SELFHOST_PASSWORD_CHANGE' })
  const sessions = []
  for (const user of users) {
    sessions.push(await loginSelfhost(request, { ...login(user), password: user.temporaryPassword, newPassword: password }, null, 'first'))
  }
  const [a, b] = sessions
  assert.notEqual(a.accountId, b.accountId)
  assert.equal((await service.response('/api/v1/admin/users', { headers: { Authorization: 'Bearer ' + a.token } })).status, 401)
  const a2 = await loginSelfhost(request, login(users[0]), a, 'second')
  const salt = randomBytes(16).toString('hex')
  const vaultKey = { keyV2: randomBytes(32).toString('hex') }
  const fakeHash = '$2b$10$' + 'a'.repeat(53)
  const state = core.createState('fixture-vault-123', 'fixture-epoch-123', 'fixture-device-123', [{ _id: 'group/default', name: 'fixture group' }])
  const envelope = seal(state, vaultKey, { salt }, fakeHash)
  const codec = createWebCryptoCodec(webcrypto, () => vaultKey.keyV2)
  const one = createSelfhostTransport(request, a, codec)
  const two = createSelfhostTransport(request, a2, codec)
  const isolated = createSelfhostTransport(request, b, codec)
  const name = 'snapshot-000000000000.json'
  assert.equal(await one.putObject(name, envelope), true)
  assert.equal(await isolated.readObject(name), null)
  assert.equal(await isolated.putObject(name, envelope), true)
  assert.equal(await isolated.putObject(name, envelope), false)
  assert.deepEqual((await isolated.readObject(name)).envelope, envelope)
  const raw = await request('GET', origin + '/api/v1/sync/objects/' + name, { Authorization: 'Bearer ' + a.token }, '')
  assert.equal(raw.status, 200)
  assert.doesNotMatch(raw.body, /passwordHash|fixture group|utpm-mobile-sync/)
  const wire = JSON.parse(raw.body)
  const { iv, ciphertext, ...meta } = wire
  await assert.rejects(codec.open(wire, meta, b.accountId, name), { code: 'SYNC_INTEGRITY_FAILED' })
  await assert.rejects(codec.open(wire, meta, a.accountId, 'manifest'), { code: 'SYNC_INTEGRITY_FAILED' })
  await assert.rejects(codec.open({ ...wire, ciphertext: (ciphertext[0] === 'A' ? 'B' : 'A') + ciphertext.slice(1) }, meta, a.accountId, name), { code: 'SYNC_INTEGRITY_FAILED' })
  await assert.rejects(createWebCryptoCodec(webcrypto, () => randomBytes(32)).open({ ...wire, iv }, meta, a.accountId, name), { code: 'SYNC_INTEGRITY_FAILED' })
  assert.equal((await request('PUT', origin + '/api/v1/sync/manifest', { Authorization: 'Bearer ' + a.token, 'Content-Type': 'application/json' }, raw.body)).status, 428)
  const published = await journal.publishJournal({ remote: {}, transport: one, state,
    encode: (value, next) => seal({ ...next, ...value }, vaultKey, { salt }, fakeHash), randomId: () => randomBytes(16).toString('hex') })
  assert.equal(published.ok, true)
  const head = await one.read()
  assert.equal((await request('GET', origin + '/api/v1/sync/manifest', { Authorization: 'Bearer ' + a.token, 'If-None-Match': head.etag }, '')).status, 304)
  assert.deepEqual((await Promise.all([one.put(envelope, head.etag), two.put(envelope, head.etag)])).sort(), [false, true])
  const legacyHead = await two.read()
  assert.deepEqual(open(legacyHead.envelope, vaultKey, { salt }, fakeHash), state)
  assert.equal(legacyHead.needsRefs, true)
  const legacyEtag = legacyHead.etag
  await two.rememberManifest(legacyHead, published.manifest)
  assert.equal(legacyHead.needsRefs, false)
  assert.notEqual(legacyHead.etag, legacyEtag)
  assert.equal(await one.put(envelope, legacyEtag), false)
  assert.deepEqual((await one.read()).envelope, envelope)
  const device = (await (await admin('/users/' + a.accountId + '/devices')).json()).find(item => item.name === 'second')
  assert.equal((await admin('/users/' + b.accountId + '/devices/' + device.id, 'DELETE')).status, 404)
  assert.equal((await admin('/users/' + a.accountId + '/devices/' + device.id, 'DELETE')).status, 204)
  await assert.rejects(two.read(), { code: 'SYNC_AUTH' })
  assert.equal((await admin('/users/' + a.accountId + '/disable', 'POST')).status, 204)
  await assert.rejects(one.read(), { code: 'SYNC_AUTH' })
  await assert.rejects(loginSelfhost(request, login(users[0]), a, 'disabled'), { code: 'SYNC_FORBIDDEN' })
  assert.equal((await admin('/users/' + a.accountId + '/enable', 'POST')).status, 204)
  const fresh = await loginSelfhost(request, login(users[0]), a, 'fresh')
  const reset = await (await admin('/users/' + a.accountId + '/reset-password', 'POST')).json()
  await assert.rejects(createSelfhostTransport(request, fresh, codec).read(), { code: 'SYNC_AUTH' })
  const resetSession = await loginSelfhost(request, { ...login(users[0]), password: reset.temporaryPassword, newPassword: password }, a, 'reset')
  assert.equal((await createSelfhostTransport(request, resetSession, codec).read()).envelope.vaultId, state.vaultId)
  time += 91 * 86400000
  await assert.rejects(isolated.readObject(name), { code: 'SYNC_AUTH' })
  let rejected
  for (let index = 0; index < 13; index++) rejected = await request('POST', origin + '/api/v1/auth/login', { 'Content-Type': 'application/json' }, JSON.stringify({ username: '!', password: '?' }))
  assert.equal(rejected.status, 429)
  assert.ok(Number(rejected.headers['retry-after']) > 0)
  const beforeBackup = await loginSelfhost(request, login(users[0]), a, 'backup')
  const cli = (command, file, db) => execFileSync(process.execPath, [join(__dirname, 'main.cjs'), command, file], { env: { ...process.env, MOXIA_DB: db }, stdio: 'pipe' })
  cli('backup', backup, filename)
  await service.close(); service = null
  service = await listen({ filename, now: () => time })
  assert.equal((await createSelfhostTransport(service.request, beforeBackup, codec).read()).envelope.vaultId, state.vaultId)
  await service.close(); service = null
  cli('restore', backup, recovered)
  assert.throws(() => cli('restore', backup, recovered), /目标已存在/)
  service = await listen({ filename: recovered, now: () => time })
  await assert.rejects(createSelfhostTransport(service.request, beforeBackup, codec).read(), { code: 'SYNC_AUTH' })
  const restored = await loginSelfhost(service.request, login(users[0]), a, 'restored')
  assert.equal(restored.accountId, a.accountId)
  assert.deepEqual((await createSelfhostTransport(service.request, restored, codec).read()).envelope, envelope)
})

test('quota and session checks run inside the guarded SQLite write', async t => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  await store.createAccount('test', 'user', password)
  const now = Date.now()
  const token = store.issueSession(store.findAccount('test', 'user'), 'fixture', now)
  const request = { token, name: 'manifest', body: Buffer.from('fixture'), ifNoneMatch: '*', quota: 5, now }
  assert.equal(store.writeObject(request), 507)
  assert.equal(store.writeObject({ ...request, quota: 10 }), 201)
  store.logoutAll()
  assert.equal(store.writeObject({ ...request, quota: 10 }), 401)
})

test('reclaiming old objects releases quota without deleting active, archived or legacy uploads', async t => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const id = await store.createAccount('collector', 'user', password)
  const day = 86400000
  let now = 10 * day
  const token = store.issueSession(store.findAccount('collector', 'user'), 'fixture', now)
  const old = 'snapshot-00000001.json'
  const active = 'snapshot-00000002.json'
  const archived = 'snapshot-00000003.json'
  const orphan = 'segment-00000004.json'
  const legacy = 'segment-00000005.json'
  const fresh = 'segment-00000006.json'
  const unknown = 'segment-00000007.json'
  const body = Buffer.alloc(10)
  const put = (name, additional = {}) => store.writeObject({ token, name, body, ifNoneMatch: '*', quota: 80, now, managed: true, ...additional })
  for (const name of [old, active, archived, orphan]) assert.equal(put(name), 201)
  assert.equal(put(legacy, { managed: false }), 201)
  assert.equal(put('manifest', { refs: [old] }), 201)
  assert.equal(put('archive-generation-0000000000000.json', { refs: [archived] }), 201)
  const previous = store.readObject(id, 'manifest').etag
  const orphanEtag = store.readObject(id, orphan).etag
  now += day / 2
  assert.equal(put('manifest', { ifMatch: previous, body: Buffer.alloc(10, 1), refs: [active] }), 204)
  assert.equal(put(fresh), 201)
  now += day / 2 + 1
  // A rejected replacement must still own its original bytes and ETag.
  assert.equal(put(orphan, { ifMatch: orphanEtag, body: Buffer.alloc(20) }), 507)
  assert.equal(store.readObject(id, orphan).etag, orphanEtag)
  // Old head is still inside its grace period, but the orphan can make room.
  assert.equal(put(unknown), 201)
  assert.equal(put('segment-00000008.json'), 507)
  assert.equal(store.readObject(id, orphan).status, 404)
  assert.equal(store.readObject(id, old).status, 200)
  now += day / 2
  const current = store.readObject(id, 'manifest').etag
  assert.equal(put('manifest', { ifMatch: current, refs: [active, orphan] }), 409)
  assert.equal(store.readObject(id, 'manifest').etag, current)
  assert.equal(put('manifest', { ifMatch: current, body: Buffer.alloc(10, 2), refs: [active, fresh] }), 204)
  assert.equal(store.readObject(id, old).status, 404)
  for (const name of [active, archived, legacy, fresh, unknown]) {
    assert.equal(store.readObject(id, name).status, 200, name)
  }
})
