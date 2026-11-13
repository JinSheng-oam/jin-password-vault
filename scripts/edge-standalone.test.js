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
test('standalone server migration publishes a complete journal and rejoining preserves pending edits', async t => {
  const dav = fixtureDav()
  const desktop = createStandaloneVault(storage(), storage(), dav.request)
  const peer = createStandaloneVault(storage(), storage(), dav.request)
  t.after(async () => { await desktop.lock(); await peer.lock() })
  const old = { url: 'https://old.example.invalid/dav/', username: 'fixture', password: 'fixture-dav', masterPassword: 'fixture-master', create: true }
  const next = { ...old, url: 'https://new.example.invalid/dav/' }
  const file = url => core.syncUrl(url) + 'vault.json'
  await desktop.connect(old)
  const status = await desktop.call('sync.manage', { action: 'status' })
  await desktop.call('sync.manage', { action: 'upgrade', protocol: 3, revision: status.revision, confirmed: true })
  await desktop.call('sync.run')
  await peer.connect({ ...old, create: false })
  const offline = await peer.call('accounts.create', { groupId: 'group/default', title: 'peer pending', password: 'fixture-password' })
  const source = await desktop.call('accounts.create', { groupId: 'group/default', title: 'source pending', password: 'fixture-password' })
  const oldHead = dav.files.get(file(old.url)).body
  await assert.rejects(desktop.call('sync.configure', next), /没有密码库/)
  assert.equal((await desktop.call('sync.status')).url, old.url)
  await desktop.call('sync.configure', { ...next, seed: true, confirmed: true })
  assert.equal(dav.files.get(file(old.url)).body, oldHead)
  const newHead = JSON.parse(dav.files.get(file(next.url)).body)
  assert.equal(newHead.epoch, JSON.parse(oldHead).epoch)
  assert.equal(newHead.protocol, 3)
  assert.equal((await desktop.call('sync.status')).pending, 0)
  await assert.rejects(peer.call('sync.configure', { ...next, seed: true, confirmed: true }), /已有密码库/)
  assert.equal((await peer.call('sync.status')).url, old.url)
  await peer.call('sync.configure', next)
  assert.equal((await peer.call('accounts.get', { id: source.id })).title, 'source pending')
  assert.ok((await peer.call('sync.status')).pending > 0)
  await peer.call('sync.run')
  await desktop.call('sync.run')
  assert.equal((await desktop.call('accounts.get', { id: offline.id })).title, 'peer pending')
})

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
  const sessionState = session.inspect().standaloneSession
  assert.match(sessionState.key, /^[a-f0-9]{64}$/i)
  assert.ok(sessionState.expiresAt > Date.now())
  assert.ok(!JSON.stringify(local.inspect()).includes(sessionState.key), '派生密钥不得写入持久化密码库')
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
  const pairing = await vault.call('sync.pairing')
  const pairingEnvelope = JSON.parse(Buffer.from(pairing.code.slice('utpm-pair:'.length), 'base64url').toString())
  const { iv, tag, ciphertext, ...pairingHeader } = pairingEnvelope
  assert.ok(pairing.expiresAt <= Date.now() + 180000)
  const cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(nativeKey.keyV2, 'hex'), Buffer.from(iv, 'hex'))
  cipher.setAAD(Buffer.from(core.stable(pairingHeader))); cipher.setAuthTag(Buffer.from(tag, 'hex'))
  const connection = JSON.parse(Buffer.concat([cipher.update(Buffer.from(ciphertext, 'hex')), cipher.final()]).toString())
  assert.equal(connection.password, params.password); assert.equal(connection.url, params.url)
  assert.equal(pairingHeader.app, 'utpm-mobile-pairing')
  await vault.lock()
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
  await assert.rejects(restarted.call('sync.configure', { ...params, url: 'https://other.example.invalid/' }), /没有密码库/)
})

test('Edge and Windows shared vault upgrade to protocol 3 and retain edits in pull-only mode', async t => {
  const local = storage(); const session = storage(); const dav = fixtureDav()
  const vault = createStandaloneVault(local, session, dav.request)
  t.after(() => vault.lock())
  const params = {url: 'https://dav.example.invalid/journal/', username: 'fixture-user', password: 'fixture-dav-secret', masterPassword: 'fixture-master-secret', create: true}
  await vault.connect(params)
  const info = await vault.call('sync.manage', {action: 'status'})
  await vault.call('sync.manage', {action: 'upgrade', protocol: 3, revision: info.revision, confirmed: true})
  await vault.call('sync.run')
  const file = core.syncUrl(params.url) + 'vault.json'
  assert.equal(JSON.parse(dav.files.get(file).body).protocol, 3)
  assert.equal(dav.files.size, 2, 'the protocol-3 directory has a manifest and one full snapshot')

  const groups = await vault.call('groups.list')
  const account = await vault.call('accounts.create', {groupId: groups[0].id, title: '增量账号', username: 'fixture-user', password: 'fixture-password'})
  await vault.call('sync.run')
  assert.equal(dav.files.size, 3, 'a record edit adds one immutable journal segment')
  await vault.call('sync.setMode', {mode: 'pull-only'})
  await vault.call('accounts.update', {id: account.id, expectedRev: account.rev, username: 'local-only-user'})
  const savedManifest = dav.files.get(file).body
  const fileCount = dav.files.size
  await vault.call('sync.run')
  assert.equal(dav.files.get(file).body, savedManifest)
  assert.equal(dav.files.size, fileCount)
  assert.ok((await vault.call('sync.status')).pending > 0)
  await vault.call('sync.setMode', {mode: 'bidirectional'})
  await vault.call('sync.run')
  assert.equal(dav.files.size, fileCount + 1)
  assert.equal((await vault.call('sync.status')).pending, 0)

  const second = createStandaloneVault(storage(), storage(), dav.request)
  t.after(() => second.lock())
  await second.connect({...params, create: false})
  assert.equal((await second.call('sync.status')).protocol, 3)
  assert.ok((await second.call('accounts.search', {query: ''})).some(row => row.title === '增量账号'))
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
  const repeatCsv = 'name,url,username,password\nSame,https://example.invalid/other, user ," secret,""quoted"" "\nOther site,https://other.invalid/, user ," secret,""quoted"" "\nChanged,https://example.invalid/login, user ,different\nMissing,https://example.invalid/, user ,'
  const retry = await vault.call('imports.previewBrowserCsv', { content: repeatCsv })
  assert.deepEqual(retry.counts, { create: 1, duplicate: 1, review: 1, invalid: 1 })
  await assert.rejects(vault.call('imports.commit', { token: retry.token, groupId: 'group/default', approved: ['0'] }), /确认无效/)
  const committed = await vault.call('imports.commit', { token: retry.token, groupId: 'group/default', approved: ['2'] })
  assert.equal(committed.imported, 2)
  const repeated = await vault.call('imports.previewBrowserCsv', { content: repeatCsv })
  assert.deepEqual(repeated.counts, { create: 0, duplicate: 3, review: 0, invalid: 1 })
  assert.equal((await vault.call('imports.commit', { token: repeated.token, groupId: 'group/default' })).imported, 0)
  assert.equal((await vault.call('accounts.get', { id: account.id })).password, ' secret,"quoted" ')
  await assert.rejects(vault.call('accounts.update', { id: account.id, expectedRev: account.rev, title: '' }), /标题/)
  await assert.rejects(vault.call('groups.create', { name: 'fake', parentId: account.id }), /父分组/)
  const stale = await vault.call('imports.previewBrowserCsv', { content: 'name,url,username,password\nStale,https://stale.invalid/,fixture,fictional-secret' })
  await vault.call('accounts.create', { title: 'Concurrent save', link: 'https://stale.invalid/', username: 'fixture', password: 'fictional-secret', groupId: 'group/default' })
  await assert.rejects(vault.call('imports.commit', { token: stale.token, groupId: 'group/default' }), /密码库已变化/)
  await vault.call('sync.run')
  const cleanInspect = () => {
    const data = { ...local.inspect() }
    delete data.standaloneSessionActive
    return JSON.stringify(data)
  }
  const before = cleanInspect()
  const started = new Promise(resolve => { entered = resolve })
  hold = true
  const operation = vault.call('sync.run')
  await started
  vault.lock(); release()
  await assert.rejects(operation, /已锁定/)
  assert.equal((await vault.call('session.status')).unlocked, false)
  assert.equal(cleanInspect(), before)
})

test('standalone idle timeout follows the saved duration and directory polling does not extend it', async t => {
  const local = storage(); const dav = fixtureDav()
  let now = Date.now(); let nextId = 0
  const timers = new Map()
  const sessionTimerApi = {
    setTimeout (callback, delay) {
      const id = ++nextId
      timers.set(id, { callback, dueAt: now + delay })
      return id
    },
    clearTimeout (id) { timers.delete(id) },
    advance (milliseconds) {
      now += milliseconds
      const due = [...timers.entries()].filter(([, timer]) => timer.dueAt <= now)
      for (const [id, timer] of due) {
        timers.delete(id)
        timer.callback()
      }
    },
    nextDueAt () { return Math.min(...[...timers.values()].map(timer => timer.dueAt)) }
  }
  const vault = createStandaloneVault(local, storage(), dav.request, null, () => {}, sessionTimerApi)
  t.after(() => vault.lock())
  await vault.connect({ url: 'https://dav.example.invalid/', username: 'fixture-user', password: 'fixture-dav-secret', masterPassword: 'fixture-master-secret', create: true })
  const groups = await vault.call('groups.list')
  const account = await vault.call('accounts.create', { groupId: groups[0].id, title: 'Timer fixture', totp: 'JBSWY3DPEHPK3PXP' })
  vault.setAutoLockPolicy('time', 1, 'logout')
  const deadline = sessionTimerApi.nextDueAt()
  assert.equal(deadline - now, 60_000)
  for (let i = 0; i < 8; i++) {
    await vault.call('session.status')
    await vault.call('groups.list')
    await vault.call('accounts.search', { query: '' })
    await vault.call('sync.status')
    await vault.call('accounts.totp', { id: account.id })
    sessionTimerApi.advance(5_000)
    assert.equal(sessionTimerApi.nextDueAt(), deadline, '只读状态刷新不得重置空闲计时')
  }
  assert.equal((await vault.call('session.status')).unlocked, true)
  sessionTimerApi.advance(20_000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await vault.call('session.status')).unlocked, false, '达到设置的 1 分钟后必须锁定')
  assert.ok(local.inspect().standaloneVault, '旧登出策略也只能锁定，不能删除待上传修改')
})

test('unlocked session and remaining timeout survive a service worker restart within the browser session', async t => {
  const local = storage(); const session = storage(); const dav = fixtureDav()
  const makeTimers = () => {
    let now = Date.now(); let nextId = 0
    const timers = new Map()
    return {
      setTimeout (callback, delay) {
        const id = ++nextId
        timers.set(id, { callback, dueAt: now + delay })
        return id
      },
      clearTimeout (id) { timers.delete(id) },
      advance (milliseconds) {
        now += milliseconds
        const due = [...timers.entries()].filter(([, timer]) => timer.dueAt <= now)
        for (const [id, timer] of due) { timers.delete(id); timer.callback() }
      }
    }
  }
  const firstWorkerTimers = makeTimers()
  const firstWorker = createStandaloneVault(local, session, dav.request, null, () => {}, firstWorkerTimers)
  const nextWorkerTimers = makeTimers()
  const nextWorker = createStandaloneVault(local, session, dav.request, null, () => {}, nextWorkerTimers)
  t.after(async () => { await firstWorker.lock(); await nextWorker.lock() })
  await firstWorker.connect({ url: 'https://dav.example.invalid/', username: 'fixture-user', password: 'fixture-dav-secret', masterPassword: 'fixture-master-secret', create: true })
  await firstWorker.setAutoLockPolicy('time', 1, 'lock')
  const firstSession = await firstWorker.call('session.status')
  const resumed = await nextWorker.restoreSession()
  assert.equal(resumed.unlocked, true)
  assert.equal(resumed.expiresAt, firstSession.expiresAt, '恢复后台时不得重置剩余倒计时')
  assert.equal((await nextWorker.call('groups.list')).length, 1)
  nextWorkerTimers.advance(60_000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await nextWorker.call('session.status')).unlocked, false, '恢复后的会话仍应按原截止时间锁定')
  assert.equal(session.inspect().standaloneSession, undefined, '锁定后必须清除会话派生密钥')
})
