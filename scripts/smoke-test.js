const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const { performance } = require('node:perf_hooks')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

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
  const historyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'utools-ai-history-smoke-'))
  global.window = {
    performance,
    localStorage: createStorage(),
    utools: {
      db,
      dbCryptoStorage: createStorage(),
      getPath: () => historyDir,
      isMacOs: () => false
    }
  }
  require('../public/preload.js')
  const services = global.window.services
  await t.test('AI key migration verifies secure storage before retiring plaintext and preserves failed migrations', () => {
    window.localStorage.setItem('aiImport.apiKey', 'fictional-migration-key')
    assert.equal(services.getSecureSetting('aiApiKey'), 'fictional-migration-key')
    assert.equal(window.localStorage.getItem('aiImport.apiKey'), null)
    assert.equal(window.utools.dbCryptoStorage.getItem('password-manager.ai-api-key'), 'fictional-migration-key')
    services.removeSecureSetting('aiApiKey')
    const original = window.utools.dbCryptoStorage.setItem
    window.utools.dbCryptoStorage.setItem = () => {}
    window.localStorage.setItem('aiImport.apiKey', 'fictional-failed-migration')
    assert.throws(() => services.getSecureSetting('aiApiKey'), /校验失败/)
    assert.equal(window.localStorage.getItem('aiImport.apiKey'), 'fictional-failed-migration')
    window.utools.dbCryptoStorage.setItem = original
    assert.equal(services.getSecureSetting('aiApiKey'), 'fictional-failed-migration')
    services.removeSecureSetting('aiApiKey')
  })
  t.after(() => {
    services.lockVaultSession()
    assert.equal(path.dirname(historyDir), path.resolve(os.tmpdir()))
    assert.ok(path.basename(historyDir).startsWith('utools-ai-history-smoke-'))
    fs.rmSync(historyDir, { recursive: true, force: true })
  })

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

    assert.throws(() => services.unlockVaultSession('wrong-passphrase'), error => error.code === 'PASSWORD_INVALID')
    assert.ok(services.unlockVaultSession('old-passphrase'))
    assert.equal(services.getVaultSessionStatus().unlocked, true)
    services.aiVault.saveConversation({ messages: [{ role: 'user', content: '整理测试账号说明' }] })
    services.lockVaultSession()
    assert.equal(services.getVaultSessionStatus().unlocked, false)
  })

  await t.test('password-free entry still requires a master-password session for sync initialization', async () => {
    const keyIV = services.verifyPassword('old-passphrase')
    services.setSecureSetting('dangerousEnabled', '1')
    services.setSecureSetting('dangerousKeyIV', JSON.stringify(keyIV))
    assert.equal(services.getVaultSessionStatus().unlocked, false)
    await assert.rejects(services.mobileSync.enable({ url: 'http://localhost/' }), /请先使用主密码解锁/)
    assert.throws(() => services.unlockVaultSession('wrong-passphrase'), error => error.code === 'PASSWORD_INVALID')
    assert.equal(services.getVaultSessionStatus().unlocked, false)
    assert.equal(services.mobileSync.getStatus().enabled, false)
    services.unlockVaultSession('old-passphrase')
    assert.equal(services.getVaultSessionStatus().unlocked, true)
    // A valid session advances to URL validation without making a network request.
    await assert.rejects(services.mobileSync.enable({ url: 'ftp://localhost/' }), /WebDAV 目录地址/)
    services.lockVaultSession()
    services.removeSecureSetting('dangerousEnabled')
    services.removeSecureSetting('dangerousKeyIV')
  })

  await t.test('password-free retirement verifies the master password and keeps the old mode on storage failure', () => {
    const saved = JSON.stringify(services.verifyPassword('old-passphrase'))
    services.setSecureSetting('dangerousEnabled', '1'); services.setSecureSetting('dangerousKeyIV', saved)
    assert.throws(() => services.retirePasswordFree('wrong-passphrase'), /密码错误/)
    assert.equal(services.getSecureSetting('dangerousKeyIV'), saved)
    const remove = window.utools.dbCryptoStorage.removeItem
    window.utools.dbCryptoStorage.removeItem = () => {}
    assert.throws(() => services.retirePasswordFree('old-passphrase'), /已保留/)
    assert.equal(services.getSecureSetting('dangerousEnabled'), '1')
    window.utools.dbCryptoStorage.removeItem = remove
    assert.equal(services.retirePasswordFree('old-passphrase'), true)
    assert.equal(services.getSecureSetting('dangerousEnabled'), '')
    assert.equal(services.getSecureSetting('dangerousKeyIV'), '')
    services.lockVaultSession()
  })

  await t.test('password-free AI conversations survive session polling and keep previews usable', async () => {
    const keyIV = services.verifyPassword('old-passphrase')
    services.lockVaultSession()
    services.setSecureSetting('dangerousEnabled', '1')
    services.setSecureSetting('dangerousKeyIV', JSON.stringify(keyIV))
    const output = { reply: '可以继续整理', operations: [] }
    const server = http.createServer((request, response) => {
      request.resume()
      request.on('end', () => {
        // Polling an absent master-password session must not close the AI session.
        assert.equal(services.getVaultSessionStatus().unlocked, false)
        assert.equal(services.getVaultSessionKeyIV(), null)
        services.mobileSync.getStatus()
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }))
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
      const messages = []
      for (const content of ['检查当前分组', '继续检查说明']) {
        const context = services.aiVault.context({ scope: 'group', groupId: 'group/test' })
        messages.push({ role: 'user', content })
        const result = await services.aiVault.analyze({ contextToken: context.contextToken, messages, apiKey: 'test-only-key', baseUrl, apiMode: 'chat_completions', model: 'test-model' })
        assert.equal(result.reply, output.reply)
        assert.equal(services.aiVault.hasContext(context.contextToken), true)
        services.aiVault.validate({ contextToken: context.contextToken, operations: [] })
        messages.push({ role: 'assistant', content: result.reply })
        services.aiVault.saveConversation({ id: 'password-free-test', messages, operations: [] })
        assert.equal(services.aiVault.hasContext(context.contextToken), true)
      }
      services.aiVault.close()
      const context = services.aiVault.context({ scope: 'group', groupId: 'group/test' })
      services.lockVaultSession()
      assert.equal(services.aiVault.hasContext(context.contextToken), false)
    } finally {
      await new Promise(resolve => server.close(resolve))
      services.aiVault.deleteConversation('password-free-test')
      services.removeSecureSetting('dangerousEnabled')
      services.removeSecureSetting('dangerousKeyIV')
    }
  })

  await t.test('changes the master password and rolls back failed writes', () => {
    const newKeyIV = services.changeMasterPassword({ oldPassword: 'old-passphrase', newPassword: 'new-passphrase' })
    assert.equal(services.verifyPassword('old-passphrase'), false)
    assert.ok(services.verifyPassword('new-passphrase'))
    assert.equal(services.decryptValue(newKeyIV, db.get('account/test').title), '旧版标题')
    services.unlockVaultSession('new-passphrase')
    assert.equal(services.aiVault.listConversations()[0].messages[0].content, '整理测试账号说明')

    db.failNextBulk = true
    assert.throws(
      () => services.changeMasterPassword({ oldPassword: 'new-passphrase', newPassword: 'broken-passphrase' }),
      /已自动恢复/
    )
    const recoveredKeyIV = services.verifyPassword('new-passphrase')
    assert.ok(recoveredKeyIV)
    assert.equal(services.verifyPassword('broken-passphrase'), false)
    assert.equal(services.decryptValue(recoveredKeyIV, db.get('account/test').title), '旧版标题')
    services.unlockVaultSession('new-passphrase')
    assert.equal(services.aiVault.listConversations().length, 1)
  })

  await t.test('AI management uses both configured endpoints without credentials in context', async () => {
    const requests = []
    const output = { reply: '没有需要调整的内容', operations: [] }
    const server = http.createServer((request, response) => {
      let text = ''
      request.on('data', chunk => { text += chunk })
      request.on('end', () => {
        requests.push({ url: request.url, body: JSON.parse(text) })
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(request.url.endsWith('/chat/completions') ? JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }) : JSON.stringify({ output_text: JSON.stringify(output) }))
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
      for (const apiMode of ['chat_completions', 'responses']) {
        const context = services.aiVault.context({ scope: 'all' })
        const result = await services.aiVault.analyze({ contextToken: context.contextToken, messages: [{ role: 'user', content: '检查账号分组' }], apiKey: 'test-only-key', baseUrl, apiMode, model: 'test-model' })
        assert.equal(result.operations.length, 0)
      }
      assert.deepEqual(requests.map(r => r.url), ['/v1/chat/completions', '/v1/responses'])
      assert.equal(requests[1].body.store, false)
      const contextText = requests[0].body.messages[1].content
      assert.ok(!contextText.includes('"password":'))
      assert.ok(!contextText.includes('"passwordHistory":'))
      assert.ok(!contextText.includes('test-only-key'))
    } finally { await new Promise(resolve => server.close(resolve)) }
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
    assert.match(prompt, /每条只含 source_id 和 group_path/)
    assert.match(prompt, /<source_data>/)

    const exactPrepared = services.prepareBrowserPasswordImport({
      fileName: 'exact.csv',
      content: 'name,url,username,password\nExact,https://example.com," user "," secret "'
    })
    assert.equal(exactPrepared.credentials[0].username, ' user ')
    assert.equal(exactPrepared.credentials[0].password, ' secret ')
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
      const schema = requestBody.response_format.json_schema.schema
      assert.deepEqual(Object.keys(schema.properties), ['accounts'])
      assert.deepEqual(Object.keys(schema.properties.accounts.items.properties), ['source_id', 'group_path'])
      assert.match(requestBody.messages[1].content, /来源类型: Edge\/Chrome 密码 CSV/)
      assert.match(requestBody.messages[1].content, /<source_data>[\s\S]*记录ID: browser-1[\s\S]*<\/source_data>/)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })

  await t.test('large browser CSV imports use complete AI batches instead of one oversized request', async () => {
    let calls = 0
    const server = http.createServer((request, response) => {
      const chunks = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => {
        calls++
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        const content = body.messages[1].content
        const ids = [...content.matchAll(/记录ID: (browser-\d+)/g)].map(match => match[1])
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({
          summary: '批次分析完成',
          confidence: 'high',
          groups: [{ path: ['批量导入'], reason: '测试用分组' }],
          accounts: ids.map(source_id => ({ source_id, group_path: ['批量导入'], title: source_id, username: '', password: '', link: '', remark: '' })),
          warnings: []
        }) } }] }))
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const rows = ['name,url,username,password']
      for (let index = 1; index <= 121; index++) rows.push(`Site ${index},https://example.invalid/${index},user-${index},secret-${index}`)
      const result = await services.analyzeImportWithAI({
        apiKey: 'test-key',
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
        apiMode: 'chat_completions',
        model: 'test-model',
        sourceType: 'browser_password',
        fileName: 'large-passwords.csv',
        content: rows.join('\n')
      })
      assert.equal(calls, 5)
      assert.equal(result.accounts.length, 121)
      assert.equal(result.meta.batchCount, 5)
      assert.equal(result.meta.fallback, undefined)
      assert.equal(new Set(result.accounts.map(account => account.source_id)).size, 121)
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })

  await t.test('browser password import falls back to local heuristic rules on AI failure or timeout', async () => {
    const result = await services.analyzeImportWithAI({
      apiKey: 'test-key',
      baseUrl: 'http://127.0.0.1:9',
      apiMode: 'chat_completions',
      model: 'test-model',
      sourceType: 'browser_password',
      fileName: 'passwords.csv',
      content: '记录ID: browser-1\n名称: GitHub\n用户名: octocat\n网址: https://github.com/login'
    })
    assert.equal(result.accounts.length, 1)
    assert.equal(result.accounts[0].source_id, 'browser-1')
    assert.deepEqual(result.accounts[0].group_path, ['开发与技术', '开发运维'])
    assert.equal(result.accounts[0].title, 'GitHub')
    assert.equal(result.meta.fallback, 'heuristic')
    assert.match(result.warnings[0], /已自动启用本地智能规则/)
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
      services.unlockVaultSession('new-passphrase')
      assert.equal(services.aiVault.listConversations().length, 0)
      services.aiVault.saveConversation({ messages: [{ role: 'user', content: '恢复后保留的历史' }] })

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
      assert.equal(services.aiVault.listConversations()[0].messages[0].content, '恢复后保留的历史')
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
    services.unlockVaultSession('new-passphrase')
    assert.equal(services.aiVault.listConversations().length, 1)
  })

  await t.test('generates RFC 6238 compliant TOTP codes and validates secrets', async () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    ;[
      { t: 59, expected: '94287082' },
      { t: 1111111109, expected: '07081804' },
      { t: 1111111111, expected: '14050471' },
      { t: 1234567890, expected: '89005924' },
      { t: 2000000000, expected: '69279037' },
      { t: 20000000000, expected: '65353130' }
    ].forEach(vector => {
      assert.equal(services.generateTotpCode({ secret, digits: 8, timestamp: vector.t * 1000 }).code, vector.expected)
    })
    assert.equal(services.generateTotpCode({ secret, timestamp: 59000 }).code, '287082')
    assert.equal(services.generateTotpCode({ secret, timestamp: 59000 }).remainingSeconds, 1)

    const parsed = services.parseTotpInput('otpauth://totp/ACME%20Co:john@example.com?secret=JBSWY3DPEHPK3PXP&issuer=ACME%20Co')
    assert.equal(parsed.secret, 'JBSWY3DPEHPK3PXP')
    assert.equal(parsed.issuer, 'ACME Co')
    assert.equal(parsed.algorithm, 'SHA1')
    const parsedSha256 = services.parseTotpInput('otpauth://totp/Bank:alice?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60')
    assert.equal(parsedSha256.algorithm, 'SHA256')
    assert.equal(parsedSha256.digits, 8)
    assert.equal(parsedSha256.period, 60)
    const { totpCode } = require('../public/totp-web')
    for (const algorithm of ['SHA1', 'SHA256', 'SHA512']) {
      const webRes = await totpCode('JBSWY3DPEHPK3PXP', { algorithm, digits: 8, period: 45 }, 1700000000000)
      const nodeRes = services.generateTotpCode({ secret: 'JBSWY3DPEHPK3PXP', algorithm, digits: 8, period: 45, timestamp: 1700000000000 })
      assert.equal(nodeRes.code, webRes.code)
      assert.equal(nodeRes.algorithm, algorithm)
    }
    assert.equal(services.parseTotpInput('jbsw y3dp ehpk 3pxp').secret, 'JBSWY3DPEHPK3PXP')
    assert.throws(() => services.parseTotpInput('otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&algorithm=MD5'), /不支持的 TOTP 算法/)
    assert.throws(() => services.parseTotpInput('not-a-base32-!!!'), /Base32/)
    assert.throws(() => services.generateTotpCode({ secret: '' }), /请输入动态验证码密钥/)
  })

  await t.test('stores the auto lock interval as a secure setting', () => {
    assert.equal(services.getAutoLockMinutes(), 5)
    assert.equal(services.setAutoLockMinutes(30), 30)
    assert.equal(services.getAutoLockMinutes(), 30)
    assert.equal(services.setAutoLockMinutes(999), 240)
    assert.equal(services.setAutoLockMinutes('abc'), 5)
  })

  await t.test('keeps diagnostic logs free of credentials', () => {
    services.clearDiagnostics()
    services.logDiagnostic('warn', 'webdav', '连接 https://user:pass@example.com/dav/backup.json 失败', {
      password: 'super-secret-password',
      backupUrl: 'https://example.com/dav/'
    })
    const text = services.getDiagnosticText()
    assert.equal(services.getDiagnostics().length, 1)
    assert.ok(!text.includes('super-secret-password'))
    assert.ok(!text.includes('user:pass@'))
    assert.ok(text.includes('***'))
    services.clearDiagnostics()
    assert.equal(services.getDiagnostics().length, 0)
  })
})
