const path = require('node:path')
const assert = require('node:assert/strict')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')

async function main () {
  const root = path.resolve(__dirname, '..')
  const out = path.join(root, 'tmp', 'account-drag-ui')
  const config = require('../webpack.config')
  await new Promise((resolve, reject) => {
    const compiler = webpack({ ...config, mode: 'development', devtool: false, entry: path.join(__dirname, 'fixtures/account-drag-ui.js'), output: { path: out, filename: 'ui.js', publicPath: 'http://account-drag.test/' }, plugins: [], optimization: { minimize: false } })
    compiler.run((error, stats) => compiler.close(() => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('http://account-drag.test/', route => route.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0;height:100vh"><div id="root" style="height:100%"></div></body></html>' }))
    await page.goto('http://account-drag.test/')
    await page.evaluate(() => {
      const docs = [
        { _id: 'group/source', name: '来源分组', parentId: '' },
        { _id: 'group/target', name: '目标分组', parentId: '' },
        ...['测试账号甲', '测试账号乙', '测试账号丙'].map((title, sort) => ({ _id: 'account/' + sort, title, username: 'sample-' + sort, groupId: 'group/source', sort, _rev: '1' }))
      ]
      const clone = value => JSON.parse(JSON.stringify(value))
      const db = {
        allDocs: prefix => docs.filter(d => d._id.startsWith(prefix)).map(clone),
        get: id => { const doc = docs.find(d => d._id === id); return doc ? clone(doc) : null },
        put: doc => { const i = docs.findIndex(d => d._id === doc._id); const saved = { ...clone(doc), _rev: String(Number(doc._rev || 0) + 1) }; if (i === -1) docs.push(saved); else docs[i] = saved; return { ok: true, rev: saved._rev } }
      }
      window.dragDocs = docs
      window.utools = { db, isMacOs: () => false, setSubInput: () => {}, subInputBlur: () => {} }
      window.services = { vaultDb: db, aiVault: { recover: () => false }, decryptValue: (key, text) => text, getSecureSetting: () => '', getVaultSessionStatus: () => ({ unlocked: true, expiresAt: Date.now() + 600000 }) }
    })
    await page.addScriptTag({ path: path.join(out, 'ui.js') })
    await page.evaluate(() => { window.mountDragHome() })
    await page.locator('.account-item').first().waitFor()
    const titleInput = page.getByLabel('标题')
    await page.evaluate(() => { window.accountTitleInput = document.querySelector('#accountFormTitle') })
    await page.locator('.account-list-entry').filter({ hasText: '测试账号乙' }).click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '测试账号乙')
    await page.locator('.account-list-entry').filter({ hasText: '测试账号甲' }).click()
    await page.waitForFunction(() => document.querySelector('#accountFormTitle')?.value === '测试账号甲')
    assert.equal(await titleInput.inputValue(), '测试账号甲')
    assert.equal(await page.evaluate(() => window.accountTitleInput === document.querySelector('#accountFormTitle')), true, 'account switching should reuse the detail input node')
    const source = page.locator('.account-item').filter({ hasText: '测试账号甲' })
    const dataTransfer = await page.evaluateHandle(() => new DataTransfer())
    const start = async () => {
      await source.dispatchEvent('dragstart', { dataTransfer })
      await page.locator('.account-item-dragging').waitFor()
      assert.ok(await source.evaluate(node => Number(getComputedStyle(node).opacity)) > 0, '拖动中的账号不得完全透明')
      assert.equal(await page.locator('.account-item').count(), 3)
    }
    const end = async () => {
      await page.evaluate(() => window.dispatchEvent(new DragEvent('dragend', { bubbles: true })))
      await page.waitForFunction(() => !document.querySelector('.account-item-dragging'))
      assert.equal(await page.locator('.account-item').evaluateAll(nodes => nodes.every(node => Number(getComputedStyle(node).opacity) === 1)), true)
    }
    const drop = async target => {
      const box = await target.boundingBox()
      const event = { dataTransfer, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
      await target.dispatchEvent('dragenter', event)
      await target.dispatchEvent('dragover', event)
      await target.dispatchEvent('drop', event)
      await end()
    }
    await start()
    await end()
    assert.equal(await page.evaluate(() => window.dragDocs.filter(d => d._id.startsWith('account/')).length), 3)
    await start()
    await drop(page.locator('.account-item').filter({ hasText: '测试账号丙' }))
    assert.deepEqual(await page.locator('.account-item-title').allTextContents(), ['测试账号乙', '测试账号甲', '测试账号丙'])
    await page.locator('.account-list-entry').filter({ hasText: '测试账号乙' }).click()
    await page.locator('.account-list-entry').filter({ hasText: '测试账号甲' }).click({ modifiers: ['Control'] })
    await start()
    await end()
    assert.equal(await page.locator('.account-item-selected').count(), 2)
    await start()
    await drop(page.locator('.tree-node').filter({ hasText: '目标分组' }))
    await page.waitForFunction(() => window.dragHome.state.selectedGroupId === 'group/target')
    assert.equal(await page.locator('.account-item').count(), 2)
    assert.deepEqual(await page.locator('.account-item-title').allTextContents(), ['测试账号乙', '测试账号甲'])
    assert.equal(await page.evaluate(() => window.dragDocs.filter(d => d._id.startsWith('account/')).length), 3)
    assert.equal(await page.evaluate(() => window.dragDocs.filter(d => d.groupId === 'group/source').length), 1)

    await page.evaluate(async () => {
      const state = window.dragHome.state
      const accounts = [...state.group2Accounts['group/target']]
      const group2Accounts = { ...state.group2Accounts }
      const decryptAccountDic = { ...state.decryptAccountDic }
      for (let i = 0; i < 300; i++) {
        const account = { _id: 'account/bench-' + i, groupId: 'group/target', sort: accounts.length + i, createAt: i }
        accounts.push(account)
        decryptAccountDic[account._id] = { account, title: '性能样例 ' + i, username: 'sample-' + i, link: '' }
      }
      group2Accounts['group/target'] = accounts
      await new Promise(resolve => window.dragHome.setState({ group2Accounts, decryptAccountDic }, resolve))
    })
    assert.equal(await page.locator('.account-list-entry').count(), 302)
    const samples = []
    for (const index of [299, 300, 301]) {
      const row = page.locator('.account-list-entry').nth(index)
      await row.scrollIntoViewIfNeeded()
      const expected = '性能样例 ' + (index - 2)
      const started = await page.evaluate(() => performance.now())
      await row.click()
      await page.waitForFunction(value => document.querySelector('#accountFormTitle')?.value === value, expected)
      samples.push(await page.evaluate(startedAt => performance.now() - startedAt, started))
      assert.equal(await page.evaluate(() => window.accountTitleInput === document.querySelector('#accountFormTitle')), true)
    }
    samples.sort((a, b) => a - b)
    console.log(`PASS: account switch with 302 rows; median ${samples[1].toFixed(1)}ms; detail node reused`)
    assert.deepEqual(errors, [])
    console.log('PASS: visible drag source, single reorder, multi-select cancel and cross-group drop without record loss')
    await dataTransfer.dispose()
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
