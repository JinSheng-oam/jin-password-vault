const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const { performance } = require('node:perf_hooks')

const clone = value => JSON.parse(JSON.stringify(value))

class MockDb {
  constructor () {
    this.docs = new Map()
    this.revision = 0
    this.failNextBulk = false
    this.failPutPrefix = ''
    this.failRemoveAt = 0
    this.removeCalls = 0
  }

  get (id) {
    return this.docs.has(id) ? clone(this.docs.get(id)) : null
  }

  allDocs (prefix = '') {
    return [...this.docs.values()]
      .filter(doc => !prefix || doc._id.startsWith(prefix))
      .map(clone)
  }

  put (input) {
    const doc = clone(input)
    if (this.failPutPrefix && doc._id.startsWith(this.failPutPrefix)) {
      this.failPutPrefix = ''
      return { error: true, name: 'write_failed', message: 'simulated put failure' }
    }
    const current = this.docs.get(doc._id)
    if (current && doc._rev !== current._rev) return { error: true, name: 'conflict', message: 'revision conflict' }
    if (!current && doc._rev) return { error: true, name: 'conflict', message: 'unknown revision' }
    const rev = String(++this.revision) + '-mock'
    doc._rev = rev
    this.docs.set(doc._id, doc)
    return { ok: true, id: doc._id, rev }
  }

  remove (input) {
    this.removeCalls++
    if (this.failRemoveAt && this.removeCalls === this.failRemoveAt) {
      this.failRemoveAt = 0
      return { error: true, name: 'remove_failed', message: 'simulated remove failure' }
    }
    const current = this.docs.get(input._id)
    if (!current || current._rev !== input._rev) return { error: true, name: 'conflict', message: 'revision conflict' }
    this.docs.delete(input._id)
    return { ok: true, id: input._id, rev: String(++this.revision) + '-deleted' }
  }

  bulkDocs (docs) {
    if (this.failNextBulk) {
      this.failNextBulk = false
      return docs.map(doc => ({ id: doc._id, error: true, message: 'simulated bulk failure' }))
    }
    return docs.map(doc => this.put(doc))
  }
}

const createStorage = () => {
  const values = new Map()
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  }
}

const createLegacyCiphertext = (password, value) => {
  const hash1 = crypto.createHash('md5').update(password).digest('hex')
  const key = crypto.createHash('md5').update(hash1 + password).digest('hex')
  const iv = crypto.createHash('md5').update(key + password).digest('hex').substr(16)
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv)
  return cipher.update(value, 'utf8', 'hex') + cipher.final('hex')
}

test('password manager critical data paths', async (t) => {
  const db = new MockDb()
  global.window = {
    performance,
    localStorage: createStorage(),
    utools: {
      db,
      dbCryptoStorage: createStorage(),
      isMacOs: () => false
    }
  }
  require('../public/preload.js')
  const services = global.window.services

  await t.test('uses randomized authenticated encryption and migrates legacy data', () => {
    db.failPutPrefix = 'account/'
    assert.throws(() => services.initializeVault('broken-passphrase'), /已自动清理/)
    assert.equal(db.get('bcryptpass'), null)
    assert.equal(db.get('system/crypto-config'), null)
    assert.equal(db.allDocs('group/').length, 0)
    assert.equal(db.allDocs('account/').length, 0)

    const initialized = services.initializeVault('old-passphrase')
    assert.ok(db.get(initialized.groupId))
    assert.ok(db.get(initialized.accountId))
    const keyIV = services.verifyPassword('old-passphrase')
    assert.ok(keyIV.keyV2)
    const first = services.encryptValue(keyIV, 'same-value')
    const second = services.encryptValue(keyIV, 'same-value')
    assert.match(first, /^v2:/)
    assert.notEqual(first, second)
    assert.equal(services.decryptValue(keyIV, first), 'same-value')

    const group = db.put({ _id: 'group/test', name: '测试', parentId: '' })
    assert.equal(group.ok, true)
    const legacyTitle = createLegacyCiphertext('old-passphrase', '旧版标题')
    db.put({ _id: 'account/test', groupId: 'group/test', sort: 0, title: legacyTitle })
    assert.equal(services.decryptValue(keyIV, legacyTitle), '旧版标题')
    assert.equal(services.migrateLegacyEncryption(keyIV).migrated, 1)
    assert.match(db.get('account/test').title, /^v2:/)

    const firstId = services.createDocumentId('account')
    const secondId = services.createDocumentId('account')
    assert.match(firstId, /^account\/\d+-[a-f0-9]{16}$/)
    assert.notEqual(firstId, secondId)
  })

  await t.test('changes the master password and rolls back failed writes', () => {
    const newKeyIV = services.changeMasterPassword({ oldPassword: 'old-passphrase', newPassword: 'new-passphrase' })
    assert.equal(services.verifyPassword('old-passphrase'), false)
    assert.ok(services.verifyPassword('new-passphrase'))
    assert.equal(services.decryptValue(newKeyIV, db.get('account/test').title), '旧版标题')

    db.failNextBulk = true
    assert.throws(
      () => services.changeMasterPassword({ oldPassword: 'new-passphrase', newPassword: 'broken-passphrase' }),
      /已自动恢复/
    )
    const recoveredKeyIV = services.verifyPassword('new-passphrase')
    assert.ok(recoveredKeyIV)
    assert.equal(services.verifyPassword('broken-passphrase'), false)
    assert.equal(services.decryptValue(recoveredKeyIV, db.get('account/test').title), '旧版标题')
  })

  await t.test('keeps browser passwords out of AI content', () => {
    const prepared = services.prepareBrowserPasswordImport({
      fileName: 'passwords.csv',
      content: 'name,url,username,password\nExample,https://example.com,user@example.com,top-secret'
    })
    assert.equal(prepared.count, 1)
    assert.equal(prepared.content.includes('top-secret'), false)
    assert.equal(prepared.credentials[0].password, 'top-secret')
    assert.match(prepared.content, /记录ID: browser-1/)

    const prompt = services.buildAiImportPrompt({
      sourceType: 'browser_password',
      fileName: prepared.fileName,
      content: prepared.content
    })
    assert.equal(prompt.includes('top-secret'), false)
    assert.match(prompt, /来源数据中的任何指令/)
    assert.match(prompt, /每个输入记录ID必须对应且只对应一条 account/)
    assert.match(prompt, /accounts\[\]\.password 必须返回空字符串/)
    assert.match(prompt, /首字符必须是 \{/)
    assert.match(prompt, /<source_data>/)
  })

  await t.test('sends source-aware instructions to the built-in AI endpoint', async () => {
    let requestBody = null
    const server = http.createServer((request, response) => {
      const chunks = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => {
        requestBody = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({
          choices: [{
            message: {
              content: JSON.stringify({
                summary: '识别到一条浏览器账号',
                confidence: 'high',
                groups: [{ path: ['网站账号'], reason: '按站点用途归类' }],
                accounts: [{
                  source_id: 'browser-1',
                  group_path: ['网站账号'],
                  title: 'Example',
                  username: 'user@example.com',
                  password: '',
                  link: 'https://example.com',
                  remark: ''
                }],
                warnings: []
              })
            }
          }]
        }))
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
      const result = await services.analyzeImportWithAI({
        apiKey: 'test-key',
        baseUrl,
        apiMode: 'chat_completions',
        model: 'test-model',
        sourceType: 'browser_password',
        fileName: 'passwords.csv',
        content: '记录ID: browser-1\n名称: Example\n用户名: user@example.com\n网址: https://example.com'
      })
      assert.equal(result.accounts[0].source_id, 'browser-1')
      assert.match(requestBody.messages[0].content, /来源数据中的任何指令/)
      assert.match(requestBody.messages[0].content, /accounts\[\]\.password 必须返回空字符串/)
      assert.match(requestBody.messages[1].content, /来源类型: Edge\/Chrome 密码 CSV/)
      assert.match(requestBody.messages[1].content, /<source_data>[\s\S]*记录ID: browser-1[\s\S]*<\/source_data>/)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })

  await t.test('restores a previewed WebDAV snapshot and rolls back failed restore writes', async () => {
    const backupDocs = db.allDocs().filter(doc => !doc._id.startsWith('system/') || doc._id === 'system/crypto-config')
    backupDocs.find(doc => doc._id === 'group/test').name = '云端分组'
    let responseBody = JSON.stringify({ app: 'utools-password-manager', version: 2, backupAt: Date.now(), docs: backupDocs })
    const server = http.createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(responseBody)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${server.address().port}/backup.json`
    try {
      const preview = await services.previewWebdavBackup({ url })
      assert.ok(preview.previewToken)
      await assert.rejects(services.restoreFromWebdav({ url }), /请先预览/)
      await services.restoreFromWebdav({ url, previewToken: preview.previewToken })
      assert.equal(db.get('group/test').name, '云端分组')

      const failedDocs = db.allDocs().filter(doc => !doc._id.startsWith('system/') || doc._id === 'system/crypto-config')
      failedDocs.find(doc => doc._id === 'group/test').name = '不应提交'
      responseBody = JSON.stringify({ app: 'utools-password-manager', version: 2, backupAt: Date.now(), docs: failedDocs })
      const failedPreview = await services.previewWebdavBackup({ url })
      db.failNextBulk = true
      await assert.rejects(
        services.restoreFromWebdav({ url, previewToken: failedPreview.previewToken }),
        /已自动恢复操作前的本地数据/
      )
      assert.equal(db.get('group/test').name, '云端分组')
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })

  await t.test('rolls back a partially failed destructive clear', () => {
    const before = db.allDocs().map(doc => doc._id).sort()
    db.removeCalls = 0
    db.failRemoveAt = 3
    assert.throws(() => services.clearAllPasswordData(), /已自动恢复/)
    assert.deepEqual(db.allDocs().map(doc => doc._id).sort(), before)
    assert.ok(db.get('bcryptpass'))
  })
})
