const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createAiVault, createFileStore } = require('../public/ai-vault')

const clone = value => JSON.parse(JSON.stringify(value))
const encrypt = (key, text) => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}
const decrypt = (key, text) => {
  const data = Buffer.from(text, 'base64')
  const cipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  cipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8')
}
const op = (type, id, extras = {}) => ({ type, id, targetId: '', field: '', value: '', reason: '按用户要求', ...extras })
function setup (requestOverride) {
  let key = crypto.randomBytes(32)
  let raw = null
  let serial = 0
  let failId = ''
  let response = { reply: '建议调整', operations: [] }
  let sent
  const values = new Map()
  const db = {
    allDocs: prefix => [...values.values()].filter(d => d._id.startsWith(prefix)).map(clone),
    get: id => values.has(id) ? clone(values.get(id)) : null,
    put: doc => {
      if (failId === doc._id) { failId = ''; return { error: true } }
      const current = values.get(doc._id)
      if (current && doc._rev !== current._rev) return { error: true }
      const value = { ...clone(doc), _rev: String(++serial) }
      values.set(doc._id, value)
      return { ok: true, id: doc._id, rev: value._rev }
    },
    remove: doc => { if (failId === doc._id) { failId = ''; return { error: true } } values.delete(doc._id); return { ok: true } }
  }
  const store = { read: () => raw, write: value => { raw = value }, clear: () => { raw = null } }
  const options = { db, getKey: () => { assert.ok(key, 'locked'); return key }, encrypt, decrypt, createId: prefix => prefix + '/new-' + (++serial), store, request: requestOverride || (async args => { sent = args; return JSON.stringify(response) }) }
  const api = createAiVault(options)
  db.put({ _id: 'group/a', name: '工作', parentId: '' })
  db.put({ _id: 'group/b', name: '个人', parentId: '' })
  db.put({ _id: 'group/child', name: '服务器', parentId: 'group/a' })
  db.put({ _id: 'account/a', groupId: 'group/a', title: encrypt(key, '工作邮箱'), username: encrypt(key, 'user@example.com'), remark: encrypt(key, '日常使用'), password: encrypt(key, 'never-send-password'), totp: encrypt(key, 'never-send-totp'), passwordHistory: [{ value: encrypt(key, 'never-send-history') }] })
  db.put({ _id: 'account/b', groupId: 'group/b', title: encrypt(key, '私人账号') })
  const context = scope => api.context(scope || { scope: 'all' })
  const preview = operations => api.validate({ contextToken: context().contextToken, operations })
  return { api, options, db, store, context, preview, encrypt: text => encrypt(key, text), decrypt: text => decrypt(key, text), setKey: value => { key = value }, key: () => key, fail: id => { failId = id }, response: value => { response = value }, sent: () => sent }
}

test('AI only sees scoped metadata, including usernames but no password fields', async () => {
  const s = setup()
  const ctx = s.context({ scope: 'group', groupId: 'group/a' })
  assert.equal(ctx.accounts.length, 1)
  assert.equal(ctx.groups.length, 2)
  assert.equal(ctx.accounts[0].username, 'user@example.com')
  await s.api.analyze({ contextToken: ctx.contextToken, messages: [{ role: 'user', content: '整理分组' }] })
  const serialized = JSON.stringify(s.sent())
  for (const secret of ['never-send-password', 'never-send-totp', 'never-send-history']) assert.ok(!serialized.includes(secret))
  assert.equal(s.sent().messages.length, 2)
  assert.throws(() => s.api.validate({ contextToken: ctx.contextToken, operations: [op('delete_account', 'account/b')] }), /范围/)
})

test('AI management accepts fenced JSON with surrounding explanation', async () => {
  const expected = { reply: '已生成调整草案', operations: [] }
  const s = setup(async () => '下面是调整结果：\n```json\n' + JSON.stringify(expected) + '\n```\n')
  const result = await s.api.analyze({ contextToken: s.context().contextToken, messages: [{ role: 'user', content: '检查当前密码库' }] })
  assert.equal(result.reply, expected.reply)
  assert.deepEqual(result.operations, [])
})

test('AI excludes card, note and explicit unknown types before decrypting metadata or authorizing changes', async () => {
  const s = setup()
  for (const templateType of ['card', 'note', 'future', '', null]) {
    s.db.put({ _id: 'account/type-' + String(templateType), groupId: 'group/a', templateType, username: s.encrypt('fixture-sensitive-number'), remark: s.encrypt('fixture-sensitive-note') })
  }
  s.db.put({ _id: 'account/login', groupId: 'group/a', templateType: 'login', title: s.encrypt('explicit login') })
  const ctx = s.context()
  assert.deepEqual(ctx.accounts.map(a => a.id).sort(), ['account/a', 'account/b', 'account/login'])
  await s.api.analyze({ contextToken: ctx.contextToken, messages: [{ role: 'user', content: '整理登录条目' }] })
  assert.ok(!JSON.stringify(s.sent()).includes('fixture-sensitive'))
  assert.throws(() => s.api.validate({ contextToken: ctx.contextToken, operations: [op('delete_account', 'account/type-card')] }), /范围/)
})

test('AI remark updates preserve explicit tags and undo retains original remark and tags', () => {
  const s = setup(); const account = s.db.get('account/a')
  account.remark = s.encrypt('legacy #工作'); account.tags = ['显式标签']; s.db.put(account)
  const preview = s.preview([op('update_account', 'account/a', { field: 'remark', value: 'new note' })])
  s.api.apply({ previewToken: preview.previewToken })
  assert.deepEqual(s.db.get('account/a').tags, ['显式标签'])
  assert.equal(s.decrypt(s.db.get('account/a').remark), 'new note')
  s.api.undoLast()
  assert.equal(s.decrypt(s.db.get('account/a').remark), 'legacy #工作')
  assert.deepEqual(s.db.get('account/a').tags, ['显式标签'])
})

test('partial drafts must migrate both accounts and child groups before deleting a group', () => {
  const s = setup()
  const operations = [op('move_account', 'account/a', { targetId: 'group/b' }), op('move_group', 'group/child', { targetId: 'group/b' }), op('delete_group', 'group/a')]
  assert.throws(() => s.preview([operations[2]]), /迁移/)
  assert.throws(() => s.preview([operations[0], operations[2]]), /子分组/)
  const p = s.preview(operations)
  assert.equal(p.deleteCount, 1)
  assert.throws(() => s.api.apply({ previewToken: p.previewToken }), /确认删除/)
  s.api.apply({ previewToken: p.previewToken, confirmedDeletes: true })
  assert.equal(s.db.get('group/a'), null)
  assert.equal(s.db.get('account/a').groupId, 'group/b')
  assert.equal(s.db.get('group/child').parentId, 'group/b')
  s.api.undoLast()
  assert.ok(s.db.get('group/a'))
  assert.equal(s.db.get('account/a').groupId, 'group/a')
})

test('new groups support unordered dependencies and account moves', () => {
  const s = setup()
  const p = s.preview([op('move_account', 'account/a', { targetId: 'new:child' }), op('create_group', 'new:child', { value: '子级', targetId: 'new:parent' }), op('create_group', 'new:parent', { value: '新分类' })])
  s.api.apply({ previewToken: p.previewToken })
  const parent = s.db.allDocs('group/').find(g => g.name === '新分类')
  const child = s.db.allDocs('group/').find(g => g.name === '子级')
  assert.equal(child.parentId, parent._id)
  assert.equal(s.db.get('account/a').groupId, child._id)
  s.api.undoLast()
  assert.equal(s.db.get(child._id), null)
})

test('cycles, unknown operations, duplicate conflicts and unsafe fields are rejected', () => {
  const s = setup()
  assert.throws(() => s.preview([op('move_group', 'group/a', { targetId: 'group/child' })]), /自身或子分组/)
  assert.throws(() => s.preview([op('execute_code', 'account/a')]), /不允许/)
  assert.throws(() => s.preview([op('rename_group', 'group/a', { value: '个人' })]), /同名/)
  assert.throws(() => s.preview([op('update_account', 'account/a', { field: 'totp', value: 'unsafe' })]), /不允许/)
  assert.throws(() => s.preview([op('replace_password', 'account/a', { value: 'unsafe' })]), /本机/)
  assert.throws(() => s.preview([op('delete_account', 'account/a'), op('update_account', 'account/a', { field: 'remark', value: 'new' })]), /不存在|删除和修改/)
  assert.throws(() => s.preview([op('move_account', 'account/a', { targetId: 'missing' })]), /目标分组/)
})

test('account edits show before/after, local passwords retain encrypted history', () => {
  const s = setup()
  const p = s.preview([op('update_account', 'account/a', { field: 'remark', value: '工作用途' }), op('replace_password', 'account/a')])
  assert.equal(p.rows[0].before, '日常使用')
  assert.equal(p.rows[0].after, '工作用途')
  assert.throws(() => s.api.apply({ previewToken: p.previewToken }), /填写新密码/)
  s.api.apply({ previewToken: p.previewToken, passwords: { 'account/a': 'local-only-new-password' } })
  const account = s.db.get('account/a')
  assert.equal(s.decrypt(account.password), 'local-only-new-password')
  assert.equal(s.decrypt(account.passwordHistory.at(-1).value), 'never-send-password')
  assert.ok(!s.store.read().includes('local-only-new-password'))
})

test('stale preview and undo never overwrite later changes', () => {
  const s = setup()
  const p = s.preview([op('update_account', 'account/a', { field: 'remark', value: '草案' })])
  const account = s.db.get('account/a'); account.remark = s.encrypt('较新修改'); s.db.put(account)
  assert.throws(() => s.api.apply({ previewToken: p.previewToken }), /已变化/)
  assert.equal(s.decrypt(s.db.get('account/a').remark), '较新修改')
  const p2 = s.preview([op('rename_group', 'group/a', { value: '更新名称' })])
  s.api.apply({ previewToken: p2.previewToken })
  const group = s.db.get('group/a'); group.name = '手动更新'; s.db.put(group)
  assert.throws(() => s.api.undoLast(), /后续变化/)
})

test('mid-batch failure restores all originals and removes newly created records', () => {
  const s = setup()
  const p = s.preview([op('create_group', 'new:group', { value: '新增' }), op('update_account', 'account/a', { field: 'remark', value: '修改' })])
  s.fail('account/a')
  assert.throws(() => s.api.apply({ previewToken: p.previewToken }), /自动恢复原数据/)
  assert.equal(s.decrypt(s.db.get('account/a').remark), '日常使用')
  assert.ok(!s.db.allDocs('group/').some(g => g.name === '新增'))
  assert.equal(s.api.recover(), false)
})

test('encrypted journal recovers interrupted writes on next unlock', () => {
  const s = setup()
  const original = s.db.get('account/a')
  const state = { conversations: [], journal: { before: [{ id: original._id, doc: original }, { id: 'group/interrupted', doc: null }] } }
  s.store.write(encrypt(s.key(), JSON.stringify(state)))
  original.remark = s.encrypt('未完成修改'); s.db.put(original)
  s.db.put({ _id: 'group/interrupted', name: '残留', parentId: '' })
  const restarted = createAiVault(s.options)
  assert.equal(restarted.recover(), true)
  assert.equal(s.decrypt(s.db.get('account/a').remark), '日常使用')
  assert.equal(s.db.get('group/interrupted'), null)
})

test('history is encrypted, bounded, removable and migrates with the master key', () => {
  const s = setup()
  for (let i = 0; i < 32; i++) s.api.saveConversation({ messages: [{ role: 'user', content: '整理说明 ' + i }], operations: [op('replace_password', 'account/a', { value: 'must-not-persist' })] })
  assert.equal(s.api.listConversations().length, 30)
  assert.equal(s.api.listConversations()[0].operations[0].value, '')
  assert.ok(!s.store.read().includes('整理说明'))
  const oldKey = s.key(); const newKey = crypto.randomBytes(32)
  s.api.migrate(oldKey, newKey); s.setKey(newKey)
  assert.equal(s.api.listConversations().length, 30)
  const id = s.api.listConversations()[0].id
  s.api.deleteConversation(id)
  assert.equal(s.api.listConversations().length, 29)
  s.api.clearConversations(); assert.equal(s.api.listConversations().length, 0)
  s.api.clear(); assert.equal(s.store.read(), null)
})

test('locking or changing scope invalidates in-flight responses and previews', async () => {
  const s = setup()
  const p = s.preview([op('rename_group', 'group/a', { value: '更名' })])
  s.api.reset()
  assert.throws(() => s.api.apply({ previewToken: p.previewToken }), /失效/)
  const contextToken = s.context().contextToken
  const request = s.api.analyze({ contextToken, messages: [{ role: 'user', content: '整理分组' }] })
  s.api.close()
  await assert.rejects(request, /关闭|变化/)
  await assert.rejects(s.api.analyze({ contextToken: s.context().contextToken, messages: [{ role: 'user', content: '密码：Secret123' }] }), /本机输入/)
})

test('file store writes and replaces ciphertext atomically', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-vault-test-'))
  try {
    const store = createFileStore(() => dir)
    assert.equal(store.read(), null)
    store.write('ciphertext-one'); store.write('ciphertext-two')
    assert.equal(store.read(), 'ciphertext-two')
    store.clear(); assert.equal(store.read(), null)
  } finally {
    assert.equal(path.dirname(dir), path.resolve(os.tmpdir()))
    assert.ok(path.basename(dir).startsWith('ai-vault-test-'))
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('stale or missing context tokens cannot reuse another scope or silently expand it', async () => {
  const s = setup()
  assert.equal(s.api.hasContext('non-existent-token'), false)
  const ctx = s.context()
  assert.equal(s.api.hasContext(ctx.contextToken), true)
  s.api.reset()
  assert.equal(s.api.hasContext(ctx.contextToken), false)
  for (const contextToken of [ctx.contextToken, undefined]) {
    await assert.rejects(s.api.analyze({ contextToken, messages: [{ role: 'user', content: '测试' }] }), /分析范围已失效/)
    assert.throws(() => s.api.validate({ contextToken, operations: [] }), /分析范围已失效/)
  }
  const selected = s.context({ scope: 'selected', accountIds: ['account/a'] })
  const all = s.context()
  await assert.rejects(s.api.analyze({ contextToken: selected.contextToken, messages: [{ role: 'user', content: '测试' }] }), /分析范围已失效/)
  assert.throws(() => s.api.validate({ contextToken: selected.contextToken, operations: [op('delete_account', 'account/b')] }), /分析范围已失效/)
  assert.equal(s.sent(), undefined)
  assert.equal(s.api.hasContext(all.contextToken), true)
})

test('delayed AI replies remain valid only for their original live session and scope', async () => {
  for (const change of ['none', 'close', 'reset', 'scope', 'cancel', 'lock', 'data']) {
    let resolve
    const s = setup(() => new Promise(done => { resolve = done }))
    const contextToken = s.context({ scope: 'group', groupId: 'group/a' }).contextToken
    const pending = s.api.analyze({ contextToken, messages: [{ role: 'user', content: '检查说明' }] })
    if (change === 'close') s.api.close()
    if (change === 'reset') s.api.reset()
    if (change === 'scope') s.context({ scope: 'group', groupId: 'group/b' })
    if (change === 'cancel') s.api.cancelRequest()
    if (change === 'lock') s.setKey(null)
    if (change === 'data') s.db.put({ ...s.db.get('group/a'), name: '已由用户修改' })
    resolve(JSON.stringify({ reply: '已检查', operations: [] }))
    if (change === 'none') {
      const result = await pending
      assert.equal(result.reply, '已检查')
      assert.equal(s.api.hasContext(contextToken), true)
      s.api.validate({ contextToken, operations: [] })
    } else {
      await assert.rejects(pending, /关闭|变化|locked/, change)
    }
  }
})

test('context exposes tags/favorite and update_account applies & undoes tags and favorite changes', () => {
  const s = setup()
  const existing = s.db.get('account/a')
  s.db.put({ ...existing, tags: ['旧标签'], favorite: false })
  const ctx = s.context()
  const accountCtx = ctx.accounts.find(a => a.id === 'account/a')
  assert.deepEqual(accountCtx.tags, ['旧标签'])
  assert.equal(accountCtx.favorite, false)
  const ops = [
    op('update_account', 'account/a', { field: 'tags', value: '工作, #常用 / 邮箱' }),
    op('update_account', 'account/a', { field: 'favorite', value: '是' })
  ]
  const preview = s.api.validate({ contextToken: ctx.contextToken, operations: ops })
  assert.equal(preview.rows.length, 2)
  s.api.apply({ previewToken: preview.previewToken })
  const afterApply = s.db.get('account/a')
  assert.deepEqual(afterApply.tags, ['工作', '常用', '邮箱'])
  assert.equal(afterApply.tagsVersion, undefined)
  assert.equal(afterApply.favorite, true)
  s.api.undoLast()
  const afterUndo = s.db.get('account/a')
  assert.deepEqual(afterUndo.tags, ['旧标签'])
  assert.equal(afterUndo.favorite, false)
})

