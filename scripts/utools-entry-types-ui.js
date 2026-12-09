const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')
const mobileSyncCore = require('../public/mobile-sync-core')
const { parseTotpInput, generateTotpCode } = require('../public/preload/totp')

const encodeMockCipher = (value) => {
  const iv = crypto.randomBytes(12).toString('hex')
  const tag = crypto.randomBytes(16).toString('hex')
  const body = Buffer.from(String(value), 'utf8').toString('hex')
  return `v2:${iv}:${tag}:${body}`
}

const decodeMockCipher = (raw) => {
  if (!raw) return ''
  const parts = String(raw).split(':')
  if (parts[0] === 'v2' && parts.length === 4) {
    return Buffer.from(parts[3], 'hex').toString('utf8')
  }
  return String(raw)
}

async function main () {
  const root = path.resolve(__dirname, '..')
  const out = path.join(root, 'tmp', 'utools-entry-types-ui')
  const config = require('../webpack.config')
  await new Promise((resolve, reject) => {
    const compiler = webpack({
      ...config,
      mode: 'development',
      devtool: false,
      entry: path.join(__dirname, 'fixtures/account-drag-ui.js'),
      output: { path: out, filename: 'ui.js', publicPath: 'http://entry-types.test/' },
      plugins: [],
      optimization: { minimize: false }
    })
    compiler.run((error, stats) => compiler.close(() => (error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve())))
  })

  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    const errors = []
    const clipboard = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.exposeFunction('__mockParseTotp', (input) => parseTotpInput(input))
    await page.exposeFunction('__mockGenerateTotp', (opts) => generateTotpCode(opts))
    await page.exposeFunction('__mockCopy', (text) => clipboard.push(String(text)))

    await page.route('http://entry-types.test/*.js', (route) => {
      const fileName = path.basename(new URL(route.request().url()).pathname)
      const filePath = path.join(out, fileName)
      if (fs.existsSync(filePath)) {
        return route.fulfill({ contentType: 'application/javascript; charset=utf-8', body: fs.readFileSync(filePath) })
      }
      return route.abort()
    })
    await page.route('http://entry-types.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<html><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div></body></html>'
      })
    )
    await page.goto('http://entry-types.test/')

    const initialDocs = [
      { _id: 'group/main', name: '常用资产', parentId: '' },
      {
        _id: 'account/login-1',
        templateType: 'login',
        groupId: 'group/main',
        sort: 0,
        createAt: 1000,
        title: encodeMockCipher('GitHub 主账号'),
        username: encodeMockCipher('alice@example.com'),
        password: encodeMockCipher('S3cret!Pass'),
        link: encodeMockCipher('https://github.com'),
        totp: encodeMockCipher('JBSWY3DPEHPK3PXP'),
        totpConfig: { algorithm: 'SHA256', digits: 8, period: 60 },
        uris: [{ uri: encodeMockCipher('https://gist.github.com'), match: 'host' }],
        customFields: [{ name: encodeMockCipher('恢复邮箱'), value: encodeMockCipher('backup@example.com'), hidden: true }],
        tags: ['开发', '重要'],
        passkeys: [
          {
            id: 'pk-1',
            credentialId: encodeMockCipher('cred-id-1'),
            rpId: encodeMockCipher('github.com'),
            rpName: encodeMockCipher('GitHub'),
            userHandle: encodeMockCipher('uh-1'),
            userName: encodeMockCipher('alice@example.com'),
            userDisplayName: encodeMockCipher('Alice'),
            algorithm: -7,
            privateKey: encodeMockCipher('priv-1'),
            publicKey: encodeMockCipher('pub-1'),
            signCount: 3,
            transports: ['internal'],
            discoverable: true,
            createdAt: 1700000000000,
            lastUsedAt: 1700000100000
          }
        ],
        _rev: '1'
      },
      {
        _id: 'account/card-1',
        templateType: 'card',
        groupId: 'group/main',
        sort: 1,
        createAt: 2000,
        title: encodeMockCipher('招商银行储蓄卡'),
        cardholder: encodeMockCipher('张三'),
        number: encodeMockCipher('6225880100005678'),
        expMonth: encodeMockCipher('08'),
        expYear: encodeMockCipher('2030'),
        cvv: encodeMockCipher('321'),
        pin: encodeMockCipher('123456'),
        tags: ['金融'],
        _rev: '1'
      },
      {
        _id: 'account/note-1',
        templateType: 'note',
        groupId: 'group/main',
        sort: 2,
        createAt: 3000,
        title: encodeMockCipher('助记词备份'),
        content: encodeMockCipher('ocean timber orbit sample note line'),
        remark: encodeMockCipher('离线保管'),
        tags: ['加密'],
        _rev: '1'
      },
      {
        _id: 'account/identity-1',
        templateType: 'identity',
        groupId: 'group/main',
        sort: 3,
        createAt: 4000,
        title: encodeMockCipher('个人身份档案'),
        fullName: encodeMockCipher('李四'),
        idNumber: encodeMockCipher('110101199001011234'),
        phone: encodeMockCipher('13800001111'),
        email: encodeMockCipher('lisi@example.com'),
        address: encodeMockCipher('北京市朝阳区测试路 1 号'),
        tags: ['证件'],
        _rev: '1'
      }
    ]

    await page.evaluate((docsInput) => {
      const docs = JSON.parse(JSON.stringify(docsInput))
      const clone = (value) => JSON.parse(JSON.stringify(value))
      const toHex = (str) => {
        const bytes = new TextEncoder().encode(String(str))
        return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
      }
      const fromHex = (hex) => {
        const pairs = String(hex).match(/.{1,2}/g) || []
        const bytes = new Uint8Array(pairs.map((h) => parseInt(h, 16)))
        return new TextDecoder().decode(bytes)
      }
      const fixedIv = '00112233445566778899aabb'
      const fixedTag = '00112233445566778899aabbccddeeff'
      const db = {
        allDocs: (prefix = '') => docs.filter((d) => d._id.startsWith(prefix)).map(clone),
        get: (id) => {
          const doc = docs.find((d) => d._id === id)
          return doc ? clone(doc) : null
        },
        put: (doc) => {
          const idx = docs.findIndex((d) => d._id === doc._id)
          const saved = { ...clone(doc), _rev: String(Number(doc._rev || 0) + 1) }
          if (idx === -1) docs.push(saved)
          else docs[idx] = saved
          return { ok: true, id: saved._id, rev: saved._rev }
        },
        remove: (doc) => {
          const idx = docs.findIndex((d) => d._id === doc._id)
          if (idx !== -1) docs.splice(idx, 1)
          return { ok: true, id: doc._id }
        }
      }
      window.entryDocs = docs
      window.exportedFiles = []
      let idSeq = 1
      window.utools = {
        db,
        isMacOs: () => false,
        setSubInput: (cb) => { window.triggerSubInput = cb },
        subInputBlur: () => {},
        hideMainWindow: () => {},
        showMainWindow: () => {},
        copyText: (text) => window.__mockCopy(text)
      }
      window.services = {
        vaultDb: db,
        createDocumentId: (prefix) => `${prefix}/test-${idSeq++}`,
        aiVault: { recover: () => false },
        encryptValue: (_, text) => `v2:${fixedIv}:${fixedTag}:${toHex(text)}`,
        decryptValue: (_, raw) => {
          if (!raw) return ''
          const parts = String(raw).split(':')
          if (parts[0] === 'v2' && parts.length === 4) return fromHex(parts[3])
          return String(raw)
        },
        parseTotpInput: (input) => {
          // Synchronous fallback parser for UI test modal
          const text = String(input || '').trim()
          if (/^otpauth:\/\//i.test(text)) {
            const url = new URL(text)
            return {
              secret: url.searchParams.get('secret') || '',
              algorithm: (url.searchParams.get('algorithm') || 'SHA1').toUpperCase(),
              digits: Number(url.searchParams.get('digits') || 6),
              period: Number(url.searchParams.get('period') || 30),
              issuer: url.searchParams.get('issuer') || '',
              account: ''
            }
          }
          return { secret: text.replace(/[\s-]/g, '').toUpperCase(), algorithm: 'SHA1', digits: 6, period: 30, issuer: '', account: '' }
        },
        generateTotpCode: ({ digits = 6, period = 30 }) => ({
          code: digits === 8 ? '12345678' : '123456',
          remainingSeconds: period
        }),
        getSecureSetting: () => '',
        getVaultSessionStatus: () => ({ unlocked: true, expiresAt: Date.now() + 600000 }),
        verifyPassword: (pass) => (pass === 'master-123' ? { mock: true } : null),
        mobileSync: { getStatus: () => ({ enabled: false }), wake: async () => {} },
        exportFile: (content) => { window.exportedFiles.push(content) }
      }
    }, initialDocs)

    await page.addScriptTag({ path: path.join(out, 'ui.js') })
    await page.evaluate(() => { window.mountDragHome() })
    await page.locator('.account-item').first().waitFor()

    // 1. Inspect synced login item: TOTP badge, URIs, customFields, Passkeys delete
    await page.locator('.account-form-totp-badge', { hasText: 'SHA256 · 8位 · 60s' }).waitFor()
    assert.equal(await page.getByLabel('附加网址 1', { exact: true }).inputValue(), 'https://gist.github.com')
    assert.equal(await page.getByLabel('自定义字段名 1', { exact: true }).inputValue(), '恢复邮箱')
    assert.equal(await page.getByLabel('自定义字段值 1', { exact: true }).getAttribute('type'), 'password')
    const customRowHeights = await page.evaluate(() => {
      const nameEl = document.querySelector('.account-form-custom-name')
      const valueWrap = document.querySelector('.account-form-custom-value')
      return {
        nameHeight: Math.round(nameEl.getBoundingClientRect().height),
        valueHeight: Math.round(valueWrap.getBoundingClientRect().height)
      }
    })
    assert.equal(customRowHeights.nameHeight, customRowHeights.valueHeight, 'custom field name & value heights must match: ' + JSON.stringify(customRowHeights))
    await page.getByLabel('复制自定义字段值 1', { exact: true }).click()
    assert.equal(await page.evaluate(() => document.querySelectorAll('.snackbar-message').length), 0)
    await page.getByLabel('显示自定义字段值 1', { exact: true }).click()
    assert.equal(await page.getByLabel('自定义字段值 1', { exact: true }).getAttribute('type'), 'text')
    assert.equal(await page.getByLabel('自定义字段值 1', { exact: true }).inputValue(), 'backup@example.com')

    await page.locator('.account-form-passkey-card', { hasText: 'GitHub' }).waitFor()
    await page.getByLabel('删除通行密钥 GitHub', { exact: true }).click()
    await page.locator('.ant-popconfirm .ant-btn-dangerous').click()
    await page.waitForFunction(() => !document.querySelector('.account-form-passkey-card'))

    // Add extra URI rule; switching match mode on an empty row must keep the row visible
    await page.getByRole('button', { name: '添加网址规则' }).click()
    await page.locator('.account-form-match-select').nth(1).click()
    await page.locator('.ant-select-dropdown .ant-select-item-option', { hasText: '主机名' }).click()
    assert.equal(await page.getByLabel('附加网址 2', { exact: true }).isVisible(), true)
    await page.getByLabel('附加网址 2', { exact: true }).fill('https://api.github.com')
    await page.waitForTimeout(400)

    // Toggle "隐藏" on an empty custom field row; it must remain visible until removed
    await page.getByRole('button', { name: '添加自定义字段' }).click()
    const row2Hide = page.locator('.account-form-custom-row').nth(1).locator('.ant-checkbox-input')
    await row2Hide.click()
    assert.equal(await page.getByLabel('自定义字段名 2', { exact: true }).isVisible(), true)
    await page.getByLabel('删除自定义字段 2', { exact: true }).click()
    assert.equal(await page.locator('.account-form-custom-row').count(), 1)

    // 2. Inspect synced card entry -> masked card number + reveal + subtitle
    const cardRow = page.locator('.account-list-entry').filter({ hasText: '招商银行储蓄卡' })
    assert.ok((await cardRow.textContent()).includes('张三 · 尾号 5678'))
    await cardRow.click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '招商银行储蓄卡')
    assert.equal(await page.getByLabel('持卡人', { exact: true }).inputValue(), '张三')
    assert.equal(await page.getByLabel('卡号', { exact: true }).getAttribute('type'), 'password')
    await page.getByLabel('显示卡号', { exact: true }).click()
    assert.equal(await page.getByLabel('卡号', { exact: true }).getAttribute('type'), 'text')
    assert.equal(await page.getByLabel('卡号', { exact: true }).inputValue(), '6225880100005678')
    await page.getByLabel('显示安全码 (CVV)', { exact: true }).click()
    assert.equal(await page.getByLabel('安全码 (CVV)', { exact: true }).inputValue(), '321')

    // 3. Inspect synced note entry
    const noteRow = page.locator('.account-list-entry').filter({ hasText: '助记词备份' })
    assert.ok((await noteRow.textContent()).includes('安全便签'))
    await noteRow.click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '助记词备份')
    assert.equal(await page.getByLabel('笔记正文', { exact: true }).inputValue(), 'ocean timber orbit sample note line')

    // 4. Inspect synced identity entry
    const identityRow = page.locator('.account-list-entry').filter({ hasText: '个人身份档案' })
    assert.ok((await identityRow.textContent()).includes('李四 · 13800001111'))
    await identityRow.click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '个人身份档案')
    assert.equal(await page.getByLabel('姓名', { exact: true }).inputValue(), '李四')
    await page.getByLabel('显示证件号', { exact: true }).click()
    assert.equal(await page.getByLabel('证件号', { exact: true }).inputValue(), '110101199001011234')

    // 5. Create new bank card via `+` context menu and verify immediate jump + title focus
    await page.getByLabel('新增帐号', { exact: true }).click({ button: 'right' })
    await page.locator('.ant-dropdown-menu-item', { hasText: '新增银行卡' }).click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '')
    await page.waitForFunction(() => document.activeElement?.id === 'accountFormTitle')
    await page.getByLabel('标题', { exact: true }).fill('工商银行信用卡')
    await page.getByLabel('持卡人', { exact: true }).fill('王五')
    await page.getByLabel('卡号', { exact: true }).fill('4000123456789999')
    await page.waitForTimeout(450)
    const createdCardRow = page.locator('.account-list-entry').filter({ hasText: '工商银行信用卡' })
    assert.ok((await createdCardRow.textContent()).includes('王五 · 尾号 9999'))

    // 6. Click `+` then rapidly switch empty draft tabs without remounting title input or losing focus
    await page.getByLabel('新增帐号', { exact: true }).click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '')
    await page.waitForFunction(() => document.activeElement?.id === 'accountFormTitle')
    await page.evaluate(() => { window.__draftTitleEl = document.querySelector('#accountFormTitle') })
    const tabMetrics = await page.locator('.account-form-type-tab').evaluateAll((els) =>
      els.map((el) => ({ top: Math.round(el.getBoundingClientRect().top), sw: el.scrollWidth, cw: el.clientWidth }))
    )
    assert.equal(new Set(tabMetrics.map((t) => t.top)).size, 1, 'type tabs must stay on one row: ' + JSON.stringify(tabMetrics))
    assert.ok(tabMetrics.every((t) => t.sw <= t.cw), 'type tab text must not clip: ' + JSON.stringify(tabMetrics))
    await page.getByRole('tab', { name: '银行卡' }).click()
    await page.getByRole('tab', { name: '身份信息' }).click()
    await page.getByRole('tab', { name: '安全便签' }).click()
    await page.getByLabel('笔记正文', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.__draftTitleEl === document.querySelector('#accountFormTitle')), true)
    assert.equal(await page.evaluate(() => window.getSelection()?.toString() || ''), '')
    await page.getByLabel('标题', { exact: true }).fill('服务器 SSH Key 说明')
    await page.getByLabel('笔记正文', { exact: true }).fill('ssh-ed25519 AAAA...')
    await page.waitForTimeout(450)

    // 7. Search finds card by cardholder / identity by phone / note by tag
    await page.evaluate(() => { window.triggerSubInput({ text: '13800001111' }) })
    await page.locator('.search-result', { hasText: '个人身份档案' }).waitFor()
    await page.evaluate(() => { window.triggerSubInput({ text: '金融' }) })
    await page.locator('.search-result', { hasText: '招商银行储蓄卡' }).waitFor()
    await page.evaluate(() => { window.triggerSubInput({ text: '' }) })

    // 8. Verify TXT export includes card, note, identity, tags, custom fields & URIs
    await page.evaluate(() => {
      window.dragHome.handleExport(window.dragHome.state.groupTree[0])
    })
    await page.getByPlaceholder('开门密码').fill('master-123')
    await page.getByRole('button', { name: /导出 TXT/ }).click()
    await page.waitForFunction(() => window.exportedFiles.length === 1)
    const exportedText = await page.evaluate(() => window.exportedFiles[0])
    assert.ok(exportedText.includes('6225880100005678'))
    assert.ok(exportedText.includes('ocean timber orbit sample note line'))
    assert.ok(exportedText.includes('110101199001011234'))
    assert.ok(exportedText.includes('#金融'))
    assert.ok(exportedText.includes('https://api.github.com'))

    // 9. Verify Protocol 3 validateState across all created/edited docs
    const finalDocs = await page.evaluate(() => window.entryDocs)
    const records = {}
    finalDocs.forEach((doc) => {
      const clean = { ...doc }
      delete clean._rev
      records[doc._id] = [{ clock: { 'device-test-1': 1 }, doc: clean }]
    })
    mobileSyncCore.validateState({
      protocol: 3,
      minWriter: 3,
      vaultId: 'vault-test-1234',
      epoch: 'epoch-test-1234',
      records
    })

    // Double check passkeys deleted cleanly on login-1 and new card/note persisted
    const loginDoc = finalDocs.find((d) => d._id === 'account/login-1')
    assert.equal(loginDoc.passkeys, undefined)
    assert.equal(loginDoc.uris.length, 2)
    assert.equal(decodeMockCipher(loginDoc.uris[1].uri), 'https://api.github.com')

    const createdCard = finalDocs.find((d) => d.templateType === 'card' && decodeMockCipher(d.title) === '工商银行信用卡')
    assert.ok(createdCard)
    assert.equal(decodeMockCipher(createdCard.cardholder), '王五')
    assert.equal(decodeMockCipher(createdCard.number), '4000123456789999')

    const createdNote = finalDocs.find((d) => d.templateType === 'note' && decodeMockCipher(d.title) === '服务器 SSH Key 说明')
    assert.ok(createdNote)
    assert.equal(decodeMockCipher(createdNote.content), 'ssh-ed25519 AAAA...')

    assert.deepEqual(errors, [])
    console.log('PASS: uTools 4-entry-type UI, URIs, customFields, tags, passkey delete, search & Protocol 3 validation passed')
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
