const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { transformFileSync } = require('@babel/core')
const { createRequire } = require('node:module')
const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const { decodeUtoolsBackup } = require('../windows/utools-migration')

const filename = path.resolve(__dirname, '../edge-extension/src/standalone-vault.js')
const moduleForTest = { exports: {} }
new Function('module', 'exports', 'require', transformFileSync(filename, { presets: [['@babel/preset-env', { targets: { node: '24' }, modules: 'commonjs' }]] }).code)(moduleForTest, moduleForTest.exports, createRequire(filename))
const { createStandaloneVault } = moduleForTest.exports

const memoryStore = () => {
  let data = {}
  return {
    get: async key => ({ [key]: data[key] }),
    set: async value => { data = { ...data, ...structuredClone(value) } },
    remove: async key => { delete data[key] },
    inspect: () => structuredClone(data)
  }
}

test('Windows local vault creates offline, encrypts data, imports decrypted uTools records, and unlocks after restart', async t => {
  const storage = memoryStore()
  const sessions = memoryStore()
  const first = createStandaloneVault(storage, sessions)
  t.after(() => first.lock())
  await first.createLocal('fixture-windows-master-password')
  assert.equal((await first.call('session.status')).unlocked, true)
  const imported = await first.call('migration.importUtools', { docs: [
    { _id: 'group/fixture', name: '虚构迁移分组', parentId: '' },
    { _id: 'account/fixture', groupId: 'group/fixture', title: '虚构迁移账号', username: 'fixture-login', password: 'fixture-account-secret', link: 'https://example.invalid/' }
  ] })
  assert.equal(imported.imported, 1)
  assert.equal((await first.call('accounts.search'))[0].title, '虚构迁移账号')
  const saved = JSON.stringify(storage.inspect())
  for (const secret of ['fixture-windows-master-password', 'fixture-login', 'fixture-account-secret', '虚构迁移账号']) assert.ok(!saved.includes(secret), '磁盘数据不得包含明文密码库内容')
  first.lock()
  const restarted = createStandaloneVault(storage, sessions)
  t.after(() => restarted.lock())
  assert.equal((await restarted.call('session.status')).unlocked, false)
  await restarted.call('session.unlock', { password: 'fixture-windows-master-password' })
  const account = (await restarted.call('accounts.search'))[0]
  assert.equal(account.username, 'fixture-login')
  assert.equal((await restarted.call('accounts.get', { id: account.id })).password, 'fixture-account-secret')
})

test('Windows credential adapter persists WebDAV credentials separately from the local vault envelope', async t => {
  const storage = memoryStore()
  const sessions = memoryStore()
  let savedCredentials = null
  const credentialStorage = {
    save: async value => { savedCredentials = { url: value.url, username: value.username, password: value.password } },
    get: async () => savedCredentials
  }
  const files = new Map()
  let version = 0
  const request = async (url, options) => {
    const current = files.get(url)
    const response = (status, body = null, headers = {}) => new Response(body, { status, headers })
    if (options.method === 'MKCOL') return response(201)
    if (options.method === 'GET') return current ? response(200, current.body, { ETag: current.etag }) : response(404)
    if (options.method === 'DELETE') { files.delete(url); return response(204) }
    if (options.method === 'PUT') {
      if ((options.headers['If-None-Match'] === '*' && current) || (options.headers['If-Match'] && current?.etag !== options.headers['If-Match'])) return response(412)
      files.set(url, { body: options.body, etag: '"v' + (++version) + '"' })
      return response(201)
    }
    return response(405)
  }
  const vault = createStandaloneVault(storage, sessions, request, credentialStorage)
  t.after(() => vault.lock())
  await vault.createLocal('fixture-master-password')
  await vault.call('sync.enable', { url: 'https://dav.example.invalid/passwords/', username: 'fixture-user', password: 'fixture-dav-secret' })
  assert.equal(savedCredentials.password, 'fixture-dav-secret')
  const stored = JSON.stringify(storage.inspect())
  assert.ok(!stored.includes('fixture-dav-secret'))
  assert.ok(!stored.includes('fixture-user'))
  assert.equal((await vault.call('sync.status')).requiresCredentials, false)
})

test('uTools migration verifies the old master password and decrypts current GCM plus legacy CBC fields', async () => {
  const password = 'fixture-utools-master'
  const salt = '00112233445566778899aabbccddeeff'
  const first = crypto.createHash('md5').update(password).digest('hex')
  const second = crypto.createHash('md5').update(first + password).digest('hex')
  const third = crypto.createHash('md5').update(second + password).digest('hex')
  const aesKey = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32, { N: 16384, r: 8, p: 1 })
  const encryptGcm = value => {
    const iv = Buffer.alloc(12, 7)
    const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv)
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return `v2:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${ciphertext.toString('hex')}`
  }
  const encryptCbc = value => {
    const cipher = crypto.createCipheriv('aes-256-cbc', second, third.slice(16))
    return Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]).toString('hex')
  }
  const backup = {
    app: 'utools-password-manager',
    version: 2,
    docs: [
      { _id: 'bcryptpass', value: bcrypt.hashSync(password, 4) },
      { _id: 'system/crypto-config', version: 2, salt },
      { _id: 'group/fixture', name: '迁移分组', parentId: '' },
      { _id: 'account/fixture', groupId: 'group/fixture', title: encryptGcm('账号标题'), username: encryptCbc('旧版用户名'), password: encryptGcm('测试密码'), passwordHistory: [{ value: encryptCbc('历史密码'), updateAt: 1 }] }
    ]
  }
  const docs = await decodeUtoolsBackup(backup, password)
  assert.equal(docs[1].title, '账号标题')
  assert.equal(docs[1].username, '旧版用户名')
  assert.equal(docs[1].password, '测试密码')
  assert.equal(docs[1].passwordHistory[0].value, '历史密码')
  await assert.rejects(decodeUtoolsBackup(backup, 'fixture-wrong-password'), /开门密码错误/)
})

test('Windows vault enforces session timeout policy, immediate lock, system lock and onLock callback', async t => {
  const storage = memoryStore()
  const sessions = memoryStore()
  let lockCallCount = 0
  const vault = createStandaloneVault(storage, sessions, fetch, null, () => {
    lockCallCount++
  })
  t.after(() => vault.lock())

  vault.setAutoLockPolicy('time', 10, 'lock')
  await vault.createLocal('fixture-master-password')
  assert.equal((await vault.call('session.status')).unlocked, true)
  assert.ok((await vault.call('session.status')).expiresAt > Date.now())

  await vault.lockOnImmediate()
  assert.equal((await vault.call('session.status')).unlocked, true)

  await vault.lockOnSystemLock()
  assert.equal((await vault.call('session.status')).unlocked, true)

  vault.setAutoLockPolicy('system-lock', 5, 'lock')
  await vault.lockOnSystemLock()
  assert.equal((await vault.call('session.status')).unlocked, false)
  assert.ok(lockCallCount >= 1)

  await vault.call('session.unlock', { password: 'fixture-master-password' })
  assert.equal((await vault.call('session.status')).unlocked, true)

  vault.setAutoLockPolicy('immediately', 5, 'lock')
  await vault.lockOnImmediate()
  assert.equal((await vault.call('session.status')).unlocked, false)
  assert.ok(lockCallCount >= 2)
})

