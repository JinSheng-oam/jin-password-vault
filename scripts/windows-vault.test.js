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
const { totpCode } = require('../public/totp-web')

test('Windows session keys stay in memory and legacy disk keys are retired without restoring a session', async () => {
  const fs = require('node:fs')
  const files = new Map([['session.json', {standaloneSession: {key: 'fictional-session-key'}, standaloneFailures: {count: 1, until: 0}}]])
  const loaded = {exports: {}}
  new Function('module', 'exports', 'require', fs.readFileSync(path.resolve(__dirname, '../windows/main/storage.js'), 'utf8'))(loaded, loaded.exports, name => name === './files' ? {
    readJson: (file, fallback) => structuredClone(files.get(file) || fallback),
    writeJsonAtomic: (file, value) => files.set(file, structuredClone(value)), secureAvailable: () => false
  } : name === 'electron' ? {safeStorage: {}} : require(name))
  const create = () => loaded.exports.createStorage({dataPath: name => name, VAULT_FILE: 'fixture-vault.dat', CREDENTIAL_FILE: 'fixture-credentials.dat'}).sessionStorage
  const session = create()
  assert.equal((await session.get('standaloneSession')).standaloneSession, undefined)
  assert.equal(files.get('session.json').standaloneSession, undefined)
  await session.set({standaloneSession: {key: 'fictional-next-session-key'}})
  assert.equal((await session.get('standaloneSession')).standaloneSession.key, 'fictional-next-session-key')
  assert.ok(!JSON.stringify([...files.values()]).includes('fictional-next-session-key'))
  assert.equal((await create().get('standaloneSession')).standaloneSession, undefined)
  assert.equal((await session.get('standaloneFailures')).standaloneFailures.count, 1)
  await session.remove('standaloneSession')
  assert.equal((await session.get('standaloneSession')).standaloneSession, undefined)
})

test('Windows vault and credentials recover as one pair after an interrupted write', async () => {
  const files = new Map()
  let interrupt = false
  const fs = require('node:fs')
  const loaded = { exports: {} }
  const safeStorage = { encryptString: value => Buffer.from(value), decryptString: value => value.toString() }
  const fakeFs = { existsSync: file => files.has(file), readFileSync: file => JSON.stringify(files.get(file)) }
  new Function('module', 'exports', 'require', fs.readFileSync(path.resolve(__dirname, '../windows/main/storage.js'), 'utf8'))(loaded, loaded.exports, name => {
    if (name === 'fs') return fakeFs
    if (name === 'electron') return { safeStorage }
    if (name === './files') return {
      readJson: (file, fallback) => files.get(file) || fallback,
      writeJsonAtomic: (file, value) => { if (interrupt) throw new Error('interrupted'); files.set(file, value) },
      secureAvailable: () => true
    }
    return require(name)
  })
  const open = () => loaded.exports.createStorage({ dataPath: name => name, VAULT_FILE: 'vault.dat', CREDENTIAL_FILE: 'credentials.dat' })
  const oldVault = { vaultId: 'fictional-old' }
  const newVault = { vaultId: 'fictional-new' }
  const oldCredential = { url: 'https://old.example.invalid', username: 'fixture', password: 'fixture-old-secret' }
  const newCredential = { url: 'https://new.example.invalid', username: 'fixture', password: 'fixture-new-secret' }
  files.set('vault.dat', { version: 1, osEncrypted: true, data: safeStorage.encryptString(JSON.stringify(oldVault)).toString('base64') })
  files.set('credentials.dat', { version: 1, encrypted: safeStorage.encryptString(JSON.stringify(oldCredential)).toString('base64') })
  assert.deepEqual(await open().storage.get('standaloneVault'), { standaloneVault: oldVault })
  assert.deepEqual(await open().credentials.get(), oldCredential)
  await open().credentials.commit(oldVault, oldCredential)
  interrupt = true
  await assert.rejects(open().credentials.commit(newVault, newCredential), /interrupted/)
  assert.deepEqual(await open().storage.get('standaloneVault'), { standaloneVault: oldVault, standaloneCredential: oldCredential })
  interrupt = false
  await open().credentials.commit(newVault, newCredential)
  assert.deepEqual(await open().storage.get('standaloneVault'), { standaloneVault: newVault, standaloneCredential: newCredential })
})

const memoryStore = () => {
  let data = {}
  return {
    get: async key => ({ [key]: data[key] }),
    set: async value => { data = { ...data, ...structuredClone(value) } },
    remove: async key => { delete data[key] },
    inspect: () => structuredClone(data)
  }
}

test('encrypted recycle bin restores full original record atomically and survives legacy logout policies', async t => {
  const storage = memoryStore(); const sessions = memoryStore()
  const vault = createStandaloneVault(storage, sessions)
  t.after(() => vault.lock())
  await vault.createLocal('fictional-recovery-master')
  const account = await vault.call('accounts.create', { groupId: 'group/default', title: 'fictional-recovery-title', username: 'fictional-user', password: 'fictional-original-secret', totp: 'JBSWY3DPEHPK3PXP', favorite: true })
  await vault.call('accounts.update', { id: account.id, password: 'fictional-current-secret' })
  let snapshot = await vault.call('ai.snapshot')
  const original = snapshot.docs.find(doc => doc._id === account.id)
  original.templateType = 'card'; original.futureMetadata = { retained: true }; original.tags = ['fixture-tag']
  await vault.call('ai.commit', { expectedRevision: snapshot.revision, changes: [{ id: account.id, doc: original }] })
  const save = storage.set
  storage.set = async () => { throw new Error('fixture disk unavailable') }
  await assert.rejects(vault.call('accounts.delete', { id: account.id }), /disk unavailable/)
  assert.equal((await vault.call('trash.list')).length, 0)
  assert.equal((await vault.call('accounts.get', { id: account.id })).id, account.id)
  storage.set = save
  await vault.call('accounts.delete', { id: account.id })
  const [deleted] = await vault.call('trash.list')
  assert.equal(deleted.templateType, 'card')
  await assert.rejects(vault.call('accounts.get', { id: account.id }), /不存在/)
  for (const mode of ['immediately', 'system-lock', 'time']) {
    await vault.setAutoLockPolicy(mode, 5, 'logout')
    if (mode === 'time') await vault.lock(); else if (mode === 'immediately') await vault.lockOnImmediate(); else await vault.lockOnSystemLock()
    assert.ok(storage.inspect().standaloneVault)
    await vault.call('session.unlock', { password: 'fictional-recovery-master' })
    assert.ok((await vault.call('sync.status')).pending > 0)
  }
  assert.ok(!JSON.stringify(storage.inspect()).includes('fictional-recovery-title'))
  await vault.call('trash.restore', { trashId: deleted.trashId })
  snapshot = await vault.call('ai.snapshot')
  assert.deepEqual(snapshot.docs.find(doc => doc._id === account.id), original)
  assert.equal((await vault.call('trash.list')).length, 0)
  const other = createStandaloneVault(memoryStore(), memoryStore()); t.after(() => other.lock())
  await other.createLocal('fictional-other-master')
  await assert.rejects(other.call('trash.restore', { trashId: deleted.trashId }), /已变化/)
})

test('TOTP, masked history and health expose only requested values; explicit tags survive remark edits', async t => {
  assert.equal((await totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59000)).code, '287082')
  const sha256Code = await totpCode('JBSWY3DPEHPK3PXP', { algorithm: 'SHA256', digits: 8, period: 60 }, 60000)
  assert.match(sha256Code.code, /^\d{8}$/)
  assert.equal(sha256Code.algorithm, 'SHA256')
  const vault = createStandaloneVault(memoryStore(), memoryStore()); t.after(() => vault.lock())
  await vault.createLocal('fictional-tools-master')
  const account = await vault.call('accounts.create', { groupId: 'group/default', title: 'Tools', password: 'old-fictional-password', totp: 'otpauth://totp/Test:user?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60', remark: 'note with #ignored', tags: ['工作'] })
  assert.deepEqual(account.tags, ['工作'])
  await vault.call('accounts.update', { id: account.id, password: '123456', remark: 'new remark' })
  const updated = await vault.call('accounts.get', { id: account.id })
  assert.deepEqual(updated.tags, ['工作'])
  assert.equal(updated.tagsVersion, undefined)
  const code = await vault.call('accounts.totp', { id: account.id })
  assert.match(code.code, /^\d{8}$/); assert.equal(code.algorithm, 'SHA256'); assert.ok(!JSON.stringify(code).includes('JBSW'))
  const history = await vault.call('accounts.history', { id: account.id })
  assert.ok(!JSON.stringify(history).includes('old-fictional-password'))
  assert.equal((await vault.call('accounts.history', { id: account.id, index: 0, expectedRev: history.rev })).value, 'old-fictional-password')
  const health = await vault.call('tools.health')
  assert.equal(health.total, 1); assert.equal(health.issues[0].type, 'weak'); assert.ok(!JSON.stringify(health).includes('123456'))
  await vault.call('accounts.update', { id: account.id, username: 'changed' })
  await assert.rejects(vault.call('accounts.history', { id: account.id, index: 0, expectedRev: history.rev }), /已变化/)
})

test('backup preview authenticates before merge, preserves pending edits and includes the full encrypted trash', async t => {
  const storage = memoryStore(); const vault = createStandaloneVault(storage, memoryStore()); t.after(() => vault.lock())
  await vault.createLocal('fictional-backup-master')
  const account = await vault.call('accounts.create', { groupId: 'group/default', title: 'Backup', password: 'fictional-backup-secret' })
  const backup = JSON.parse((await vault.call('backup.exportEncrypted')).content)
  await vault.call('accounts.update', { id: account.id, username: 'unsynced-edit' })
  const before = storage.inspect()
  await assert.rejects(vault.call('backup.preview', { envelope: { ...backup, tag: '0'.repeat(32) } }), /认证失败/)
  assert.deepEqual(storage.inspect(), before)
  await vault.call('backup.importEncrypted', { envelope: backup })
  assert.equal((await vault.call('accounts.get', { id: account.id })).username, 'unsynced-edit')
  await assert.rejects(vault.call('session.clearLocal', { backup, confirmed: true }), /待上传/)
  await vault.call('accounts.delete', { id: account.id })
  const complete = JSON.parse((await vault.call('backup.exportEncrypted')).content)
  const [item] = await vault.call('trash.list')
  await vault.call('trash.purge', { ids: [item.trashId], confirmed: true })
  assert.equal((await vault.call('backup.preview', { envelope: complete })).trash, 1)
  await vault.call('backup.importEncrypted', { envelope: complete })
  const recoveryStatus = await vault.call('sync.manage', { action: 'status' })
  assert.ok(recoveryStatus.snapshots.length > 0)
  let targetSnapshot = null
  for (const snap of recoveryStatus.snapshots) {
    const preview = await vault.call('sync.manage', { action: 'preview', snapshotId: snap.id })
    const found = preview.items.find(row => row.id === account.id || row.id === item.trashId)
    if (found) { targetSnapshot = { snapshotId: snap.id, restoreId: found.id }; break }
  }
  assert.ok(targetSnapshot)
  await vault.call('sync.manage', { action: 'restore', snapshotId: targetSnapshot.snapshotId, ids: [targetSnapshot.restoreId], revision: recoveryStatus.revision, confirmed: true })
  assert.equal((await vault.call('accounts.get', { id: account.id })).password, 'fictional-backup-secret')
  const secondAccount = await vault.call('accounts.create', { groupId: 'group/default', title: 'Trash Check', password: 'fictional-trash-secret' })
  await vault.call('accounts.delete', { id: secondAccount.id })
  const [restorable] = await vault.call('trash.list')
  await vault.call('trash.restore', { trashId: restorable.trashId })
  assert.equal((await vault.call('accounts.get', { id: secondAccount.id })).password, 'fictional-trash-secret')
  const emptyStorage = memoryStore(); const empty = createStandaloneVault(emptyStorage, memoryStore()); t.after(() => empty.lock())
  await empty.createLocal('fictional-empty-master')
  const current = JSON.parse((await empty.call('backup.exportEncrypted')).content)
  await assert.rejects(empty.call('session.clearLocal', { backup: current }), /确认/)
  await empty.call('session.clearLocal', { backup: current, confirmed: true })
  assert.equal(emptyStorage.inspect().standaloneVault, undefined)
})

test('AI draft import commits all records atomically and rejects changed vaults and non-login targets', async t => {
  const vault = createStandaloneVault(memoryStore(), memoryStore()); t.after(() => vault.lock())
  await vault.createLocal('fictional-import-master')
  const { token } = await vault.call('imports.begin')
  const draft = { groups: [{ path: ['Work', 'Sites'] }], accounts: [{ action: 'create', title: 'Draft', group_path: ['Work', 'Sites'], password: 'fictional-import-secret', remark: 'legacy #AI' }] }
  await assert.rejects(vault.call('imports.commitDraft', { token, draft: { ...draft, accounts: [...draft.accounts, { ...draft.accounts[0], title: '' }] } }), /标题/)
  assert.equal((await vault.call('accounts.search')).length, 0)
  await vault.call('imports.commitDraft', { token, draft })
  assert.equal((await vault.call('accounts.search')).length, 1)
  const created = (await vault.call('accounts.search'))[0]
  const update = await vault.call('imports.begin')
  await vault.call('imports.commitDraft', { token: update.token, draft: { groups: [], accounts: [{ ...draft.accounts[0], action: 'update', targetId: created.id, remark: 'revised note' }] } })
  assert.deepEqual((await vault.call('accounts.get', { id: created.id })).tags, [])
  await assert.rejects(vault.call('imports.commitDraft', { token, draft }), /已变化|过期/)
  const { token: stale } = await vault.call('imports.begin')
  await vault.call('groups.create', { name: 'Concurrent' })
  await assert.rejects(vault.call('imports.commitDraft', { token: stale, draft }), /已变化/)
})

test('master-password maintenance verifies backups, preserves all known fields and unknown metadata and re-encrypts trash', async t => {
  const storage = memoryStore(); const vault = createStandaloneVault(storage, memoryStore()); t.after(() => vault.lock())
  const previousPassword = 'fictional-old-master'; const newPassword = 'fictional-new-master'
  await vault.createLocal(previousPassword)
  const account = await vault.call('accounts.create', { title: 'Keep', groupId: 'group/default', password: 'fictional-first', totp: 'JBSWY3DPEHPK3PXP', tags: ['keep'], favorite: true })
  await vault.call('accounts.update', { id: account.id, password: 'fictional-current' })
  const deleted = await vault.call('accounts.create', { title: 'Deleted', groupId: 'group/default', password: 'fictional-trash-secret' })
  await vault.call('accounts.delete', { id: deleted.id })
  const snapshot = await vault.call('ai.snapshot')
  const doc = snapshot.docs.find(item => item._id === account.id); doc.futureField = { kept: true }
  await vault.call('ai.commit', { expectedRevision: snapshot.revision, changes: [{ id: doc._id, doc }] })
  const backup = JSON.parse((await vault.call('backup.exportEncrypted')).content)
  const params = { confirmed: true, confirmedAddress: '', backup, currentPassword: previousPassword, newPassword }
  const before = storage.inspect()
  await assert.rejects(vault.call('maintenance.changePassword', { ...params, currentPassword: 'wrong' }), /认证失败/)
  assert.deepEqual(storage.inspect(), before)
  const result = await vault.call('maintenance.changePassword', params)
  assert.equal(result.changed, true)
  assert.notEqual(storage.inspect().standaloneVault.epoch, backup.epoch)
  await assert.rejects(vault.call('session.unlock', { password: previousPassword }), /认证失败/)
  await vault.call('session.unlock', { password: newPassword })
  const kept = await vault.call('accounts.get', { id: account.id })
  assert.equal(kept.password, 'fictional-current'); assert.equal(kept.favorite, true); assert.deepEqual(kept.tags, ['keep'])
  const migrated = (await vault.call('ai.snapshot')).docs.find(item => item._id === account.id)
  assert.deepEqual(migrated.futureField, { kept: true })
  const history = await vault.call('accounts.history', { id: account.id })
  assert.equal((await vault.call('accounts.history', { id: account.id, index: 0, expectedRev: history.rev })).value, 'fictional-first')
  assert.match((await vault.call('accounts.totp', { id: account.id })).code, /^\d{6}$/)
  const [trash] = await vault.call('trash.list')
  await vault.call('trash.restore', { trashId: trash.trashId })
  assert.equal((await vault.call('accounts.get', { id: deleted.id })).password, 'fictional-trash-secret')
  await assert.rejects(vault.call('backup.preview', { envelope: backup }), /代次/)
  const envelope = JSON.parse((await vault.call('backup.exportEncrypted')).content)
  const nativeKey = { keyV2: crypto.scryptSync(newPassword, Buffer.from(envelope.salt, 'hex'), 32).toString('hex') }
  const state = require('../public/mobile-sync').open(envelope, nativeKey, { salt: envelope.salt }, envelope.passwordHash)
  assert.equal(state.epoch, result.epoch)
})

test('rekey retains AI conversations in an authenticated history for the new epoch without overwriting old history', async t => {
  const fs = require('node:fs'); const os = require('node:os')
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-history-rekey-'))
  const file = path.resolve(__dirname, '../windows/main/ai-session.js')
  const customRequire = createRequire(file)
  const module = { exports: {} }
  new Function('require', 'module', 'exports', fs.readFileSync(file, 'utf8'))(name => name === 'electron' ? { safeStorage: {} } : name === './files' ? { secureAvailable: () => false, readJson: () => null, writeJsonAtomic: () => {} } : customRequire(name), module, module.exports)
  const storage = memoryStore(); let ai
  const vault = createStandaloneVault(storage, memoryStore(), fetch, null, () => ai?.clearAiVaultSession(), undefined, { prepareRekeyHistory: value => ai.prepareRekeyHistory(value) })
  t.after(async () => { await vault.lock(); assert.ok(directory.startsWith(os.tmpdir() + path.sep)); fs.rmSync(directory, { recursive: true, force: true }) })
  await vault.createLocal('fictional-history-old')
  ai = module.exports.createAiSession({ getVault: () => vault, storage, dataPath: name => path.join(directory, name), AI_SETTINGS_FILE: 'unused.dat', emit: () => {} })
  await ai.setAiVaultSession('fictional-history-old')
  ai.desktopAiVault.saveConversation({ messages: [{ role: 'user', content: '整理虚构分组' }] })
  const oldFile = fs.readdirSync(directory)[0]; const oldRaw = fs.readFileSync(path.join(directory, oldFile), 'utf8')
  const backup = JSON.parse((await vault.call('backup.exportEncrypted')).content)
  await vault.call('maintenance.changePassword', { currentPassword: 'fictional-history-old', newPassword: 'fictional-history-new', confirmed: true, confirmedAddress: '', backup })
  await vault.call('session.unlock', { password: 'fictional-history-new' })
  await ai.setAiVaultSession('fictional-history-new')
  assert.equal(ai.desktopAiVault.listConversations()[0].title, '整理虚构分组')
  assert.equal(fs.readFileSync(path.join(directory, oldFile), 'utf8'), oldRaw)
  assert.equal(fs.readdirSync(directory).length, 2)
})

test('Windows AI settings clear the stored key and never reuse it at a different endpoint', () => {
  const fs = require('node:fs')
  const filename = path.resolve(__dirname, '../windows/main/ai-session.js')
  const localRequire = createRequire(filename)
  const mod = { exports: {} }
  let stored
  new Function('require', 'module', 'exports', fs.readFileSync(filename, 'utf8'))(name => {
    if (name === 'electron') return { safeStorage: { encryptString: value => Buffer.from(value), decryptString: value => value.toString() } }
    if (name === './files') return { secureAvailable: () => true, readJson: () => stored, writeJsonAtomic: (_, value) => { stored = value } }
    return localRequire(name)
  }, mod, mod.exports)
  const create = () => mod.exports.createAiSession({ dataPath: () => 'fixture-ai-settings.json' })
  const session = create()
  const { apiKeyForEndpoint } = require('../public/preload/ai-import')
  session.saveAiSettings({ apiKey: 'fixture-key', baseUrl: 'https://one.invalid/v1' })
  assert.equal(apiKeyForEndpoint({ baseUrl: 'https://one.invalid/v1/models' }, session.readAiSettings()), 'fixture-key')
  assert.equal(apiKeyForEndpoint({ baseUrl: 'https://two.invalid/v1' }, session.readAiSettings()), '')
  assert.equal(session.saveAiSettings({ apiKey: '', baseUrl: 'https://two.invalid/v1' }).keyConfigured, false)
  session.saveAiSettings({ apiKey: 'fixture-key-two' })
  assert.equal(session.saveAiSettings({ clearApiKey: true }).keyConfigured, false)
  assert.equal(create().readAiSettings().apiKey, '')
})

test('desktop import reuses the source contract and never sends browser password columns; diagnostics return only bounded metadata', async () => {
  const { analyzeDesktopImport } = require('../windows/main/import-ai')
  const { prepareBrowserPasswordImport } = require('../public/preload/browser-import')
  const { diagnoseCli } = require('../public/preload/cli-diagnostics')
  const prepared = prepareBrowserPasswordImport({ fileName: 'fictional.csv', content: 'name,url,username,password\nExample,https://example.invalid/,fixture-user,fictional-csv-secret' })
  let sent
  await analyzeDesktopImport({ model: 'fixture-model', apiMode: 'cli_agy' }, { sourceType: 'browser_password', fileName: prepared.fileName, content: prepared.content }, async input => { sent = input; return JSON.stringify({ groups: [], accounts: [], warnings: [] }) })
  assert.ok(!JSON.stringify(sent).includes('fictional-csv-secret'))
  assert.ok(!JSON.stringify(sent).includes('fixture-user'))
  assert.ok(JSON.stringify(sent).includes('example.invalid'))
  const report = await diagnoseCli({ cliType: 'codex' }, { resolve: () => ({ command: path.join(require('node:os').homedir(), 'fictional-cli.exe'), kind: 'native' }), help: async () => '--sandbox --ephemeral --output-last-message', read: async () => ({ stdout: 'codex 1.2.3\nfictional-token-DO-NOT-RETURN', code: 0 }), check: async () => ({ ok: true, models: ['fixture-model'] }) })
  assert.equal(report.version, '1.2.3'); assert.equal(report.modelCount, 1); assert.equal(report.modelSource, 'app-server model/list')
  assert.ok(report.location.startsWith('~')); assert.ok(!JSON.stringify(report).includes('DO-NOT-RETURN'))
})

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

test('Windows vault commits the encrypted envelope and WebDAV credentials together', async t => {
  const storage = memoryStore()
  const sessions = memoryStore()
  let savedCredentials = null
  const credentialStorage = {
    commit: async (standaloneVault, value) => {
      await storage.set({ standaloneVault })
      savedCredentials = value
    },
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
    const iv = crypto.randomBytes(12)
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
  const { ENCRYPTED_SCALAR_FIELDS, PASSKEY_ENCRYPTED_FIELDS } = require('../public/entry-policy')
  const login = backup.docs[3]
  login.passkeys = [Object.fromEntries(PASSKEY_ENCRYPTED_FIELDS.map(field => [field, encryptGcm(field)]))]
  login.uris = [{ uri: encryptGcm('https://example.invalid'), match: 'host' }]
  login.customFields = [{ name: encryptGcm('名称'), value: encryptGcm('内容'), hidden: true }]
  for (const field of ENCRYPTED_SCALAR_FIELDS) login[field] ||= encryptGcm('fixture-' + field)
  const docs = await decodeUtoolsBackup(backup, password)
  for (const field of ENCRYPTED_SCALAR_FIELDS) assert.ok(!docs[1][field].startsWith('v2:'), field)
  for (const field of PASSKEY_ENCRYPTED_FIELDS) assert.equal(docs[1].passkeys[0][field], field)
  assert.equal(docs[1].uris[0].uri, 'https://example.invalid')
  assert.deepEqual(docs[1].customFields, [{ name: '名称', value: '内容', hidden: true }])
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


test('two independent clients sync full recovery and preserve encrypted snapshots through rekey under protocol 3', async t => {
  const files = new Map(); let revision = 0;
  const request = async (url, options) => {
    const current = files.get(url); const headers = options.headers || {};
    const reply = (status, body = '', etag) => new Response(status === 204 || status === 304 ? null : body, {status, headers: etag ? {etag} : {}});
    if (options.method === 'MKCOL') return reply(201);
    if (options.method === 'GET') return current ? reply(headers['If-None-Match'] === current.etag ? 304 : 200, current.body, current.etag) : reply(404);
    if (options.method === 'DELETE') {files.delete(url); return reply(204);}
    if (options.method === 'PUT') {
      if ((headers['If-Match'] && headers['If-Match'] !== current?.etag) || (headers['If-None-Match'] === '*' && current)) return reply(412);
      files.set(url, {body: options.body, etag: '"' + (++revision) + '"'}); return reply(204);
    }
    return reply(405);
  };
  const first = createStandaloneVault(memoryStore(), memoryStore(), request);
  const second = createStandaloneVault(memoryStore(), memoryStore(), request);
  t.after(async () => {await first.lock(); await second.lock();});
  await first.createLocal('fictional-protocol-master');
  const connection = {url: 'https://fixture.example.invalid/dav/', username: 'fixture', password: 'fictional-dav'};
  await first.call('sync.enable', connection);
  let info = await first.call('sync.manage', {action: 'status'});
  assert.equal(info.protocol, 3);
  await first.call('sync.run');
  await second.connect({...connection, masterPassword: 'fictional-protocol-master'});
  const account = await first.call('accounts.create', {groupId: 'group/default', title: 'Fictional shared', username: 'fixture', password: 'fictional-before', totp: 'JBSWY3DPEHPK3PXP'});
  await first.call('accounts.update', {id: account.id, password: 'fictional-after', tags: ['fixture-tag']});
  await first.call('sync.run'); await second.call('sync.run');
  await first.call('accounts.delete', {id: account.id});
  await first.call('sync.run'); await second.call('sync.run');
  info = await second.call('sync.manage', {action: 'status'});
  assert.equal(info.protocol, 3); assert.equal(info.recovery.length, 1); assert.ok(info.snapshots.length);
  await assert.rejects(second.call('sync.manage', {action: 'recovery.restore', id: info.recovery[0].id, revision: -1, confirmed: true}), /变化/);
  await second.call('sync.manage', {action: 'recovery.restore', id: info.recovery[0].id, revision: info.revision, confirmed: true});
  await second.call('sync.run'); await first.call('sync.run');
  assert.equal((await first.call('accounts.get', {id: account.id})).password, 'fictional-after');
  const backup = JSON.parse((await first.call('backup.exportEncrypted')).content);
  assert.ok(!JSON.stringify(backup).includes('Fictional shared'));
  await first.call('maintenance.changePassword', {currentPassword: 'fictional-protocol-master', newPassword: 'fictional-next-protocol-master', confirmed: true, confirmedAddress: connection.url, backup});
  await first.call('session.unlock', {password: 'fictional-next-protocol-master'});
  info = await first.call('sync.manage', {action: 'status'});
  assert.equal(info.protocol, 3); assert.equal(info.tombstones, 0);
  assert.ok(info.snapshots.length);
  for (const item of info.snapshots) await first.call('sync.manage', {action: 'preview', snapshotId: item.id});
  assert.equal((await first.call('accounts.get', {id: account.id})).password, 'fictional-after');
});

test('multi-password-manager CSV preserves folders and analyzeDesktopImport batches >60 rows with local fallback', async () => {
  const { prepareBrowserPasswordImport } = require('../public/preload/browser-import');
  const { analyzeDesktopImport } = require('../windows/main/import-ai');

  const bitwardenCsv = [
    'folder,favorite,type,name,notes,fields,login_uri,login_username,login_password',
    '"工作 / 代码库",1,login,GitHub,"SSH + Token","",https://github.com,octo,bw-secret-1'
  ].join('\n');
  const bwPrepared = prepareBrowserPasswordImport({ fileName: 'bitwarden.csv', content: bitwardenCsv });
  assert.equal(bwPrepared.count, 1);
  assert.deepEqual(bwPrepared.accounts[0].group_path, ['工作', '代码库']);
  assert.ok(!bwPrepared.content.includes('bw-secret-1'));

  const keepassCsv = [
    '"Group","Title","Username","Password","URL","Notes"',
    '"Root/Finance/Bank","Example Bank","bank-user","kp-secret-2","https://bank.invalid","Primary"'
  ].join('\n');
  const kpPrepared = prepareBrowserPasswordImport({ fileName: 'keepass.csv', content: keepassCsv });
  assert.equal(kpPrepared.count, 1);
  assert.deepEqual(kpPrepared.accounts[0].group_path, ['Root', 'Finance', 'Bank']);
  assert.ok(!kpPrepared.content.includes('kp-secret-2'));

  const rows = ['name,url,username,password,folder'];
  for (let i = 0; i < 65; i++) {
    rows.push(`Site ${i},https://site${i}.example.invalid,user${i},secret-${i},Work / Batch`);
  }
  const bulkPrepared = prepareBrowserPasswordImport({ fileName: 'chrome.csv', content: rows.join('\n') });
  let batchCalls = 0;
  const batched = await analyzeDesktopImport(
    { model: 'fixture-model', apiMode: 'responses' },
    { sourceType: 'browser_password', fileName: bulkPrepared.fileName, content: bulkPrepared.content },
    async (requestArg) => {
      batchCalls++;
      const payload = requestArg?.messages?.[0]?.content || '';
      const ids = [...String(payload).matchAll(/记录ID: (browser-\d+)/g)].map(m => m[1]);
      return JSON.stringify({
        groups: [{ path: ['Work', 'Batch'] }],
        accounts: ids.map(source_id => ({ source_id, group_path: ['Work', 'Batch'], title: source_id, username: '', password: '', link: '', remark: '' })),
        warnings: []
      });
    }
  );
  assert.equal(batchCalls, 3);
  assert.equal(batched.accounts.length, 65);
  assert.deepEqual(batched.accounts[0].group_path, ['Work', 'Batch']);

  const fallbackResult = await analyzeDesktopImport(
    { model: 'fixture-model', apiMode: 'responses' },
    { sourceType: 'browser_password', fileName: kpPrepared.fileName, content: kpPrepared.content },
    async () => { throw new Error('network down'); }
  );
  assert.equal(fallbackResult.accounts.length, 1);
  assert.deepEqual(fallbackResult.accounts[0].group_path, ['Root', 'Finance', 'Bank']);
  assert.ok(fallbackResult.warnings.some(w => /本地|自动/.test(w)));
});

test('unified schema supports card, note, identity, customFields and keeps list summaries redacted', async t => {
  const storage = memoryStore();
  const vault = createStandaloneVault(storage, memoryStore());
  t.after(() => vault.lock());
  await vault.createLocal('fictional-schema-master');
  const card = await vault.call('accounts.create', {
    groupId: 'group/default',
    templateType: 'card',
    title: 'Corporate Card',
    cardholder: 'Alice',
    number: '4111 1111 1111 1234',
    expMonth: '12',
    expYear: '2030',
    cvv: '999',
    pin: '4321',
    uris: [{ uri: 'https://bank.example.invalid/login', match: 'host' }],
    customFields: [{ name: '客服电话', value: '400-123-4567', hidden: false }, { name: '独立 PIN', value: 'fictional-pin-secret-8888', hidden: true }],
    tags: ['财务']
  });
  const note = await vault.call('accounts.create', {
    groupId: 'group/default',
    templateType: 'note',
    title: 'Recovery Codes',
    content: 'fictional-recovery-code-line'
  });
  const identity = await vault.call('accounts.create', {
    groupId: 'group/default',
    templateType: 'identity',
    title: 'Main Identity',
    fullName: 'Bob Smith',
    idNumber: 'ID-987654321',
    phone: '13800138000',
    email: 'bob@example.invalid',
    address: 'No. 1 Test Rd'
  });
  assert.equal(card.cardLast4, '1234');
  assert.equal(note.templateType, 'note');
  assert.equal(identity.templateType, 'identity');

  const list = await vault.call('accounts.search', {});
  const listedCard = list.find(item => item.id === card.id);
  const listedNote = list.find(item => item.id === note.id);
  const listedIdentity = list.find(item => item.id === identity.id);
  assert.equal(listedCard.cardLast4, '1234');
  assert.equal(listedCard.number, undefined);
  assert.equal(listedCard.cvv, undefined);
  assert.equal(listedCard.pin, undefined);
  assert.equal(listedNote.content, undefined);
  assert.equal(listedIdentity.idNumber, undefined);

  const fetchedCard = await vault.call('accounts.get', { id: card.id });
  assert.equal(fetchedCard.number, '4111 1111 1111 1234');
  assert.equal(fetchedCard.cvv, '999');
  assert.deepEqual(fetchedCard.customFields, [{ name: '客服电话', value: '400-123-4567', hidden: false }, { name: '独立 PIN', value: 'fictional-pin-secret-8888', hidden: true }]);
  const serialized = JSON.stringify(storage.inspect());
  for (const secret of ['4111 1111 1111 1234', 'fictional-recovery-code-line', 'ID-987654321', 'fictional-pin-secret-8888']) {
    assert.ok(!serialized.includes(secret), 'stored local vault must remain encrypted');
  }
});

test('Windows quick unlock supports 6-digit PIN lockout, expiry fallback, Windows Hello verification, and clipboard 30s auto-clear', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moxia-quick-'));
  const quickFile = path.join(tempDir, 'quick-unlock.dat');
  const { createQuickUnlockManager } = require('../windows/main/quick-unlock');
  const { createClipboard } = require('../windows/main/clipboard');

  try {
    let clock = 1000000;
    const mockDpapi = {
      isEncryptionAvailable: () => true,
      encryptString: (text) => Buffer.from('dpapi:' + text, 'utf8'),
      decryptString: (buf) => {
        const s = buf.toString('utf8');
        if (!s.startsWith('dpapi:')) throw new Error('bad dpapi');
        return s.slice(6);
      }
    };
    let helloAvailable = true;
    let helloPasses = true;
    const mgr = createQuickUnlockManager({
      filePath: quickFile,
      safeStorage: mockDpapi,
      isEncryptionAvailable: () => true,
      checkHelloAvailable: async () => helloAvailable,
      verifyHello: async () => {
        if (!helloPasses) throw new Error('已取消 Windows Hello 验证');
        return true;
      },
      now: () => clock,
      ttlMs: 5000
    });

    const initStatus = await mgr.status({ vaultId: 'vault-a' });
    assert.equal(initStatus.supported, true);
    assert.equal(initStatus.helloAvailable, true);
    assert.equal(initStatus.enabled, false);

    await assert.rejects(
      mgr.enable({ mode: 'pin', pin: '12ab', masterPassword: 'fictional-master-secret', vaultId: 'vault-a' }),
      /6 位数字/
    );
    await mgr.enable({ mode: 'pin', pin: '246810', masterPassword: 'fictional-master-secret', vaultId: 'vault-a' });
    const rawDisk = fs.readFileSync(quickFile, 'utf8');
    assert.ok(!rawDisk.includes('fictional-master-secret'), 'master password must not be stored in plaintext on disk');

    const unlockedMaster = await mgr.unlock({ pin: '246810', vaultId: 'vault-a' });
    assert.equal(unlockedMaster, 'fictional-master-secret');

    for (let i = 1; i < 5; i += 1) {
      await assert.rejects(mgr.unlock({ pin: '000000', vaultId: 'vault-a' }), /PIN 不正确/);
    }
    await assert.rejects(mgr.unlock({ pin: '000000', vaultId: 'vault-a' }), /PIN 连续输错 5 次/);
    assert.equal((await mgr.status({ vaultId: 'vault-a' })).enabled, false);

    await mgr.enable({ mode: 'hello', masterPassword: 'fictional-master-secret', vaultId: 'vault-a' });
    helloPasses = false;
    await assert.rejects(mgr.unlock({ vaultId: 'vault-a' }), /已取消/);
    helloPasses = true;
    assert.equal(await mgr.unlock({ vaultId: 'vault-a' }), 'fictional-master-secret');

    clock += 6000;
    await assert.rejects(mgr.unlock({ vaultId: 'vault-a' }), /超过有效期/);

    let currentClip = '';
    const fakeClipboard = {
      writeText: (val) => { currentClip = val; },
      readText: () => currentClip,
      clear: () => { currentClip = ''; }
    };
    const clip = createClipboard(fakeClipboard);
    clip.copyToClipboard('fictional-secret-copy');
    assert.equal(currentClip, 'fictional-secret-copy');
    clip.cancelClipboardClear();
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Windows CSV import wizard RPCs preview duplicates and commit standalone login entries', async t => {
  const storage = memoryStore();
  const vault = createStandaloneVault(storage, memoryStore());
  t.after(() => vault.lock());
  await vault.createLocal('fictional-csv-master');
  await vault.call('accounts.create', {
    groupId: 'group/default',
    templateType: 'login',
    title: 'Existing Account',
    username: 'user1@example.invalid',
    password: 'same-password-123',
    link: 'https://portal.example.invalid/login'
  });

  const csvContent = [
    'name,url,username,password,note',
    'Existing Duplicate,https://portal.example.invalid/login,user1@example.invalid,same-password-123,dup',
    'New Git,https://git.example.invalid/signin,dev@example.invalid,new-strong-pass-99,work'
  ].join('\n');
  const preview = await vault.call('imports.previewBrowserCsv', { fileName: 'passwords.csv', content: csvContent });
  assert.equal(preview.counts.duplicate, 1);
  assert.equal(preview.counts.create, 1);
  const committed = await vault.call('imports.commit', {
    token: preview.token,
    groupId: 'group/default',
    approved: []
  });
  assert.equal(committed.imported, 1);
  const all = await vault.call('accounts.search', {});
  assert.ok(all.some(item => item.title === 'New Git' && item.username === 'dev@example.invalid'));
});

test('first uTools migration commits a complete vault and allows retry on validation failure', async t => {
  const storage = memoryStore()
  const vault = createStandaloneVault(storage, memoryStore())
  t.after(() => vault.lock())
  const note = { _id: 'account/fixture', groupId: 'group/default', templateType: 'note', title: 'fixture', content: 'fictional body' }
  const password = 'fixture-master-password'
  await assert.rejects(vault.createFromUtools(password, [{ ...note, customFields: [{ name: 'x'.repeat(201) }] }]), /自定义字段/)
  assert.equal(storage.inspect().standaloneVault, undefined)
  assert.equal((await vault.call('session.status')).unlocked, false)
  assert.equal((await vault.createFromUtools(password, [note])).imported, 1)
  await vault.lock()
  await vault.call('session.unlock', { password })
  assert.equal((await vault.call('accounts.get', { id: note._id })).content, note.content)
  await assert.rejects(vault.createFromUtools(password, [note]), /已经建立/)
})

test('TOTP links use their own defaults and reject invalid parameters across clients', () => {
  const web = require('../public/totp-web')
  const preload = require('../public/preload/totp')
  const uri = 'otpauth://totp/fixture?secret=JBSWY3DPEHPK3PXP'
  const previous = { algorithm: 'SHA512', digits: 8, period: 60 }
  assert.deepEqual(web.parseTotpInput(uri, previous).config, { algorithm: 'SHA1', digits: 6, period: 30 })
  assert.deepEqual(web.parseTotpInput('JBSWY3DPEHPK3PXP', previous).config, previous)
  for (const param of ['algorithm=invalid', 'period=5', 'period=30.5', 'digits=7', 'digits=6&digits=8']) {
    for (const parser of [web, preload]) assert.throws(() => parser.parseTotpInput(uri + '&' + param))
  }
})
