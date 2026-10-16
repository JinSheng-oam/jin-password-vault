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
const { seal, open, createDesktopSync } = require('../public/mobile-sync')
const { createTransport } = require('../public/mobile-sync-transport')
const bcrypt = require('../public/bcrypt/bcrypt')
const { createPairing } = require('../public/mobile-pairing')

const deviceA = 'desktop-12345678'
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
  assert.throws(() => open({ ...encrypted, ciphertext: '00' + encrypted.ciphertext.slice(2) }, key, config, hash), /认证失败/)
  assert.throws(() => open(encrypted, { keyV2: '00'.repeat(32) }, config, hash), /认证失败/)
  assert.throws(() => core.createState('vault-12345678', 'epoch-12345678', deviceA, [group, { ...account, password: 'legacy-cbc' }]), /迁移/)
  assert.throws(() => core.syncUrl('http://example.com/dav/', true), /局域网/)
  assert.throws(() => core.syncUrl('https://user:pass@example.com/dav/'), /凭据/)
})

function makeDb (docs) {
  const map = new Map(); let revision = 0
  let fail = false
  const db = {
    get: id => map.has(id) ? core.clone(map.get(id)) : null,
    allDocs: (prefix = '') => [...map.values()].filter(d => d._id.startsWith(prefix)).map(core.clone),
    put: doc => { if (fail) { fail = false; return { error: true } } const previous = map.get(doc._id); if (previous && previous._rev !== doc._rev) return { error: true }; const rev = String(++revision); map.set(doc._id, { ...core.clone(doc), _rev: rev }); return { ok: true, id: doc._id, rev } },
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
    const remoteBase = await server.transport.read()
    const base = open(remoteBase.envelope, key, config, hash)
    const remoteChange = core.write(base, deviceB, account._id, { ...account, password: field('手机编辑') })
    const localAccount = db.get(account._id)
    assert.equal(controller.db.put({ ...localAccount, username: field('电脑编辑') }).ok, true)
    controller.stop()
    assert.ok(!fs.readFileSync(path.join(directory, 'mobile-sync-state.json'), 'utf8').includes('never-on-disk'))
    controller = create()
    assert.equal(controller.getStatus().pending, 1)
    db.fail()
    const before = db.allDocs()
    assert.equal(controller.db.put({ ...db.get(group._id), name: '失败修改' }).error, true)
    assert.deepEqual(db.allDocs(), before)
    assert.equal(await server.transport.put(seal(remoteChange, key, config, hash), remoteBase.etag), true)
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
    await assert.rejects(controller.enable({ url: server.url, allowHttp: true }), /重新建立/)
    await controller.enable({ url: server.url, allowHttp: true, reset: true })
    const newEpoch = open((await server.transport.read()).envelope, key, config, hash)
    assert.throws(() => core.merge(base, newEpoch), /代次/)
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
    const state = open(base.envelope, key, config, hash)
    assert.equal(controller.db.put({ ...db.get(group._id), name: '兼容电脑修改' }).ok, true)
    controller.stop(); controller = create()
    assert.equal(controller.getStatus().writeMode, 'lock')
    assert.equal(controller.getStatus().pending, 1)
    const changed = core.write(state, deviceB, account._id, { ...account, username: field('兼容手机修改') })
    assert.equal(await server.transport.put(seal(changed, key, config, hash), base.etag), true)
    // A stale version must not overwrite the winning upload even without If-Match.
    assert.equal(await server.transport.put(base.envelope, base.etag), false)
    // Creating again must not overwrite an existing vault without If-None-Match.
    assert.equal(await server.transport.put(base.envelope), false)
    await controller.sync()
    const merged = open((await server.transport.read()).envelope, key, config, hash)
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
    const remote = open((await server.transport.read()).envelope, key, config, hash)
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
