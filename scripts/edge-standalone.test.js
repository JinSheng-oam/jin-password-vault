const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { transformFileSync } = require('@babel/core')
const { createRequire } = require('node:module')
const crypto = require('node:crypto')
const core = require('../public/mobile-sync-core')
const { seal, open } = require('../public/mobile-sync')
const bcrypt = require('bcryptjs')

const filename = path.resolve(__dirname, '../edge-extension/src/standalone-vault.js')
const moduleForTest = { exports: {} }
new Function('module', 'exports', 'require', transformFileSync(filename, { presets: [['@babel/preset-env', { targets: { node: '24' }, modules: 'commonjs' }]] }).code)(moduleForTest, moduleForTest.exports, createRequire(filename))
const { createStandaloneVault, deriveVaultKey, openSyncEnvelope, sealSyncEnvelope } = moduleForTest.exports
const storage = () => {
  let data = {}
  return { get: async key => key ? { [key]: data[key] } : structuredClone(data), set: async value => { data = { ...data, ...structuredClone(value) } }, remove: async key => { delete data[key] }, inspect: () => structuredClone(data) }
}
const fixtureDav = () => {
  const files = new Map(); let version = 0; let offline = false
  const request = async (url, options) => {
    if (offline) throw new Error('fixture-offline')
    const current = files.get(url)
    const response = (status, body = null, headers = {}) => new Response(body, { status, headers })
    if (options.method === 'MKCOL') return response(201)
    if (options.method === 'GET') return current ? response(200, current.body, { ETag: current.etag }) : response(404)
    if (options.method === 'DELETE') { files.delete(url); return response(204) }
    if (options.method === 'PUT') {
      if ((options.headers['If-None-Match'] === '*' && current) || (options.headers['If-Match'] && current?.etag !== options.headers['If-Match'])) return response(412)
      files.set(url, { body: options.body, etag: '"v' + (++version) + '"' }); return response(201)
    }
    return response(405)
  }
  return { files, request, offline: value => { offline = value } }
}
test('Edge WebCrypto envelopes interoperate with desktop scrypt/AES-GCM and reject tampering', async () => {
  const config = { salt: '00112233445566778899aabbccddeeff' }
  const password = '虚构主密码🔐!'
  const key = { keyV2: crypto.scryptSync(password, Buffer.from(config.salt, 'hex'), 32).toString('hex') }
  const passwordHash = bcrypt.hashSync(password, 10)
  const state = core.createState('fixture-vault-1234', 'fixture-epoch-1234', 'desktop-12345678', [{ _id: 'group/main', name: '虚构分组' }])
  const envelope = seal(state, key, config, passwordHash)
  const webKey = await deriveVaultKey(password, config.salt)
  assert.deepEqual(await openSyncEnvelope(webKey, envelope), state)
  const roundtrip = await sealSyncEnvelope(webKey, state, envelope)
  assert.deepEqual(open(roundtrip, key, config, passwordHash), state)
  await assert.rejects(openSyncEnvelope(webKey, { ...envelope, epoch: 'different-epoch-1234' }), /认证失败/)
  await assert.rejects(openSyncEnvelope(await deriveVaultKey('wrong-fixture-pass', config.salt), envelope), /认证失败/)
})
test('standalone vault stores only ciphertext, supports offline CRUD, conflict resolution, lock and restart', async t => {
  const local = storage(); const session = storage(); const dav = fixtureDav()
  const vault = createStandaloneVault(local, session, dav.request)
  t.after(() => vault.lock())
  const params = { url: 'https://dav.example.invalid/passwords/', username: 'fixture-user', password: 'fixture-dav-secret', masterPassword: 'fixture-master-secret', create: true }
  await vault.connect(params)
  assert.equal((await vault.call('session.status')).unlocked, true)
  const groups = await vault.call('groups.list')
  const created = await vault.call('accounts.create', { groupId: groups[0].id, title: '虚构账号', username: 'fixture-login', password: 'fixture-account-secret', link: 'https://site.example.invalid/login' })
  assert.equal(created.password, 'fixture-account-secret')
  const stored = JSON.stringify(local.inspect())
  for (const secret of [params.username, params.password, params.masterPassword, created.username, created.password, created.title]) assert.ok(!stored.includes(secret), '本地存储不应含明文')
  assert.deepEqual(Object.keys(session.inspect()), [])
  await vault.call('sync.run')
  const file = core.syncUrl(params.url) + 'vault.json'
  const remote = JSON.parse(dav.files.get(file).body)
  const nativeKey = { keyV2: crypto.scryptSync(params.masterPassword, Buffer.from(remote.salt, 'hex'), 32).toString('hex') }
  assert.ok(await bcrypt.compare(params.masterPassword, remote.passwordHash))
  const baseline = open(remote, nativeKey, { salt: remote.salt }, remote.passwordHash)
  const remoteDoc = core.materialize(baseline).find(doc => doc._id === created.id)
  // Concurrent remote deletion and offline local edit must both survive.
  const remotelyDeleted = core.write(baseline, 'desktop-12345678', created.id, null)
  const encoded = seal(remotelyDeleted, nativeKey, { salt: remote.salt }, remote.passwordHash)
  dav.files.set(file, { body: JSON.stringify(encoded), etag: '"remote-2"' })
  dav.offline(true)
  await vault.call('accounts.update', { id: created.id, expectedRev: created.rev, username: 'offline-login' })
  await assert.rejects(vault.call('sync.run'), /连接失败/)
  assert.equal((await vault.call('accounts.get', { id: created.id })).username, 'offline-login')
  dav.offline(false)
  const syncStatus = await vault.call('sync.run')
  assert.equal(syncStatus.conflicts, 1)
  const conflicts = await vault.call('sync.conflicts')
  assert.equal(conflicts.length, 1)
  assert.ok(!JSON.stringify(conflicts).includes('fixture-account-secret'))
  const retained = conflicts[0].versions.findIndex(version => !version.deleted)
  await assert.rejects(vault.call('sync.resolve', { id: created.id, index: retained, fingerprint: 'stale' }), /已变化/)
  await vault.call('sync.resolve', { id: created.id, index: retained, fingerprint: conflicts[0].fingerprint })
  assert.equal((await vault.call('sync.status')).conflicts, 0)
  await vault.call('sync.run')
  assert.ok(remoteDoc.password.startsWith('v2:'))
  vault.lock()
  await assert.rejects(vault.call('accounts.get', { id: created.id }), /已锁定/)
  const restarted = createStandaloneVault(local, session, dav.request)
  t.after(() => restarted.lock())
  assert.equal((await restarted.call('session.status')).unlocked, false)
  for (let i = 0; i < 5; i++) await assert.rejects(restarted.call('session.unlock', { password: 'wrong-password' }), /认证失败/)
  await assert.rejects(restarted.call('session.unlock', { password: params.masterPassword }), /30 秒/)
  await session.remove('standaloneFailures')
  await restarted.call('session.unlock', { password: params.masterPassword })
  assert.equal((await restarted.call('accounts.get', { id: created.id })).username, 'offline-login')
  await restarted.call('sync.disconnect')
  assert.equal((await restarted.call('sync.status')).enabled, false)
  assert.equal((await restarted.call('accounts.get', { id: created.id })).password, 'fixture-account-secret')
  await assert.rejects(restarted.call('sync.configure', { ...params, url: 'https://other.example.invalid/' }), /没有当前密码库/)
})
test('connection refuses unsafe HTTP, wrong passwords and overwriting an existing cloud vault', async t => {
  const dav = fixtureDav(); const first = createStandaloneVault(storage(), storage(), dav.request)
  const params = { url: 'https://dav.example.invalid/', username: 'fake', password: 'fake', masterPassword: 'fixture-master-password', create: true }
  t.after(() => first.lock())
  await first.connect(params)
  const second = createStandaloneVault(storage(), storage(), dav.request)
  t.after(() => second.lock())
  const before = JSON.stringify([...dav.files])
  await assert.rejects(second.connect(params), /已有密码库/)
  await assert.rejects(second.connect({ ...params, create: false, masterPassword: 'wrong' }), /认证失败/)
  assert.equal(JSON.stringify([...dav.files]), before)
  await assert.rejects(second.connect({ ...params, url: 'http://public.example.invalid/', allowHttp: true }), /仅允许局域网/)
  await second.connect({ ...params, create: false })
  assert.equal((await second.call('groups.list'))[0].name, '默认分组')
})
test('CSV import commits atomically and a lock during network I/O cannot restore an unlocked session', async t => {
  const local = storage(); const dav = fixtureDav()
  let hold = false; let entered; let release
  const request = async (url, options) => {
    if (hold && options.method === 'GET' && url.endsWith('vault.json')) {
      entered(); await new Promise(resolve => { release = resolve })
    }
    return dav.request(url, options)
  }
  const vault = createStandaloneVault(local, storage(), request)
  t.after(() => vault.lock())
  await vault.connect({ url: 'https://dav.example.invalid/', username: 'fake', password: 'fake', masterPassword: 'fixture-master-password', create: true })
  const preview = await vault.call('imports.previewBrowserCsv', { content: 'name,url,username,password\r\n"Quoted, title",https://example.invalid/," user "," secret,""quoted"" "\r\n' })
  assert.ok(!JSON.stringify(preview).includes('secret'))
  assert.equal((await vault.call('accounts.search')).length, 0)
  await vault.call('imports.commit', { token: preview.token, groupId: 'group/default' })
  const account = (await vault.call('accounts.search'))[0]
  assert.equal(account.title, 'Quoted, title')
  assert.equal((await vault.call('accounts.get', { id: account.id })).password, ' secret,"quoted" ')
  await assert.rejects(vault.call('accounts.update', { id: account.id, expectedRev: account.rev, title: '' }), /标题/)
  await assert.rejects(vault.call('groups.create', { name: 'fake', parentId: account.id }), /父分组/)
  await vault.call('sync.run')
  const before = JSON.stringify(local.inspect())
  const started = new Promise(resolve => { entered = resolve })
  hold = true
  const operation = vault.call('sync.run')
  await started
  vault.lock(); release()
  await assert.rejects(operation, /已锁定/)
  assert.equal((await vault.call('session.status')).unlocked, false)
  assert.equal(JSON.stringify(local.inspect()), before)
})
