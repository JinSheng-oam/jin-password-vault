const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')

const resolveBrowserExecutable = () => {
  if (process.env.UTPM_TEST_BROWSER_EXECUTABLE) {
    return process.env.UTPM_TEST_BROWSER_EXECUTABLE
  }
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser'
  ]
  return candidates.find(candidate => fs.existsSync(candidate))
}

async function main () {
  const root = path.resolve(__dirname, '..')
  const out = process.env.UTPM_SYNC_UI_OUTPUT_DIR
    ? path.resolve(process.env.UTPM_SYNC_UI_OUTPUT_DIR)
    : path.join(root, 'artifacts', 'qa', 'mobile-sync')
  const config = require('../webpack.config')
  await new Promise((resolve, reject) => {
    const compiler = webpack({ ...config, mode: 'development', devtool: false, entry: path.join(__dirname, 'fixtures/mobile-sync-ui.js'), output: { path: out, filename: 'ui.js' }, plugins: [], optimization: { minimize: false } })
    compiler.run((error, stats) => compiler.close(() => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  })
  const executablePath = resolveBrowserExecutable()
  const launchOptions = { headless: true }
  if (executablePath) launchOptions.executablePath = executablePath
  const browser = await chromium.launch(launchOptions)
  try {
    const pairingCode = 'utpm-pair:' + crypto.randomBytes(450).toString('base64url')
    for (const scenario of [{ unlocked: false, lock: false }, { unlocked: true, lock: false }, { unlocked: false, lock: true }]) {
      const { unlocked } = scenario
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('http://mobile-sync.test/', route => route.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div></body></html>' }))
      await page.goto('http://mobile-sync.test/')
      await page.evaluate(initial => {
        window.sessionUnlocked = initial.unlocked
        window.pairingCode = initial.pairingCode
        window.compatWarning = initial.lock ? '兼容模式：服务不支持条件写入，使用独占锁串行上传。' : ''
        window.syncCalls = []
        window.unlockCalls = 0
        window.manualSyncCalls = 0
        window.autoMergeFixture = false
        window.autoMergedFixture = false
        window.services = {
          getVaultSessionStatus: () => ({ unlocked: window.sessionUnlocked }),
          unlockVaultSession: password => {
            window.unlockCalls++
            if (password !== 'fixture-master') throw new Error('开门密码错误')
            window.sessionUnlocked = true
          },
          mobileSync: {
            getStatus: () => ({ enabled: window.syncCalls.length > 0, pending: 0, conflicts: window.syncCalls.length && !window.autoMergedFixture ? 1 : 0, warning: window.syncCalls.length ? window.compatWarning : '' }),
            enable: async args => {
              assertUnlocked()
              window.syncCalls.push(args)
            },
            pairing: () => { assertUnlocked(); return {code: window.pairingCode, expiresAt: Date.now() + 5000} },
            listConflicts: () => { assertUnlocked(); if (window.autoMergeFixture) { window.autoMergedFixture = true; return [] } return [{ id: 'account/fixture', entries: [{ doc: { title: '测试账号', username: 'fictional-user', link: 'https://example.invalid/login', password: 'fictional-password', remark: '虚构说明' } }, { doc: { title: '测试账号', password: 'other-fictional-password' } }] }] },
            sync: () => { assertUnlocked(); window.manualSyncCalls++ }
          },
          decryptValue: (key, value) => value
        }
        function assertUnlocked () { if (!window.sessionUnlocked) throw new Error('请先使用主密码解锁') }
      }, { ...scenario, pairingCode })
      await page.addScriptTag({ path: path.join(out, 'ui.js') })
      await page.getByPlaceholder('https://nas.example.com/dav/passwords/').fill('https://fixture.test/dav/')
      await page.locator('label').filter({ hasText: 'WebDAV 用户名' }).locator('input').fill('fixture-user')
      await page.locator('label').filter({ hasText: 'WebDAV 密码' }).locator('input').fill('fixture-dav-password')
      await page.getByRole('button', { name: '初始化手机同步', exact: true }).click()
      if (!unlocked) {
        const modal = page.getByRole('dialog').filter({ hasText: '验证主密码以初始化同步' })
        await modal.waitFor()
        assert.equal(await page.evaluate(() => window.syncCalls.length), 0)
        await modal.getByRole('button', { name: /取\s*消/ }).click()
        await modal.waitFor({ state: 'hidden' })
        assert.equal(await page.evaluate(() => window.syncCalls.length), 0)
        await page.getByRole('button', { name: '初始化手机同步', exact: true }).click()
        const password = modal.getByLabel('密码库主密码')
        await password.fill('wrong-master')
        await modal.getByRole('button', { name: '验证并初始化' }).click()
        await modal.getByText('开门密码错误', { exact: true }).waitFor()
        assert.equal(await password.inputValue(), '')
        assert.equal(await page.evaluate(() => window.syncCalls.length), 0)
        await password.fill('fixture-master')
        await password.press('Enter')
      }
      await page.getByRole('button', { name: '立即同步', exact: true }).waitFor()
      if (scenario.lock) await page.getByText('兼容模式：服务不支持条件写入，使用独占锁串行上传。', { exact: true }).waitFor()
      const calls = await page.evaluate(() => window.syncCalls)
      assert.deepEqual(calls, [{ url: 'https://fixture.test/dav/', username: 'fixture-user', password: 'fixture-dav-password', allowHttp: false, reset: false }])
      assert.equal(await page.getByLabel('密码库主密码').count(), 0)
      assert.equal(await page.evaluate(() => window.unlockCalls), unlocked ? 0 : 2)
      assert.ok(!JSON.stringify(await page.evaluate(() => ({ ...localStorage }))).includes('fixture-master'))
      await page.getByRole('button', {name: '扫码连接手机', exact: true}).click()
      const pairing = page.getByRole('dialog').filter({hasText: '手机扫码连接'})
      await pairing.waitFor()
      await page.waitForTimeout(350)
      await page.addScriptTag({path: require.resolve('jsqr')})
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.ant-qrcode canvas')
        if (!canvas) return false
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        return pixels.some((value, index) => index % 4 === 3 && value > 0)
      })
      for (const viewport of [{ width: 800, height: 600 }, { width: 683, height: 358 }, { width: 360, height: 600 }]) {
        await page.setViewportSize(viewport)
        const content = await pairing.locator('.ant-modal-content').boundingBox()
        const code = await pairing.locator('.ant-qrcode').boundingBox()
        const expiry = await pairing.getByText(/^有效至/).boundingBox()
        assert.ok(content.y >= 0 && content.y + content.height <= viewport.height + 1, JSON.stringify({ viewport, content }))
        assert.ok(code.x >= content.x && code.x + code.width <= content.x + content.width + 1, JSON.stringify({ viewport, content, code }))
        assert.ok(code.y >= content.y && expiry.y + expiry.height <= content.y + content.height + 1, JSON.stringify({ viewport, content, code, expiry }))
        assert.ok(await pairing.locator('.ant-modal-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        const png = await pairing.locator('.ant-qrcode').screenshot()
        const visibleCode = await page.evaluate(async data => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width; canvas.height = image.height
          const context = canvas.getContext('2d')
          context.drawImage(image, 0, 0)
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
          return window.jsQR(pixels.data, pixels.width, pixels.height)?.data || null
        }, png.toString('base64'))
        assert.equal(visibleCode, pairingCode, 'visible QR should be readable at ' + JSON.stringify(viewport))
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      const scanned = await pairing.locator('canvas').evaluate(canvas => {
        const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        // Canvas transparency is displayed on white by the modal, so composite likewise.
        for (let i = 0; i < data.data.length; i += 4) {
          const alpha = data.data[i + 3] / 255
          for (let channel = 0; channel < 3; channel++) data.data[i + channel] = Math.round(data.data[i + channel] * alpha + 255 * (1 - alpha))
          data.data[i + 3] = 255
        }
        return window.jsQR(data.data, data.width, data.height)?.data
      })
      assert.equal(scanned, pairingCode)
      await pairing.waitFor({state: 'hidden', timeout: 10000})
      await page.evaluate(() => { window.sessionUnlocked = false })
      await page.getByRole('button', { name: /处理冲突/ }).click()
      const conflictUnlock = page.getByRole('dialog').filter({ hasText: '验证主密码以处理冲突' })
      await conflictUnlock.getByLabel('密码库主密码').fill('wrong-master')
      await conflictUnlock.getByRole('button', { name: '验证并继续' }).click()
      await conflictUnlock.getByText('开门密码错误', { exact: true }).waitFor()
      await conflictUnlock.getByLabel('密码库主密码').fill('fixture-master')
      await conflictUnlock.getByRole('button', { name: '验证并继续' }).click()
      const conflicts = page.getByRole('dialog').filter({ hasText: '选择保留的冲突版本' })
      await conflicts.getByText('测试账号', { exact: true }).first().waitFor()
      if (unlocked) for (const viewport of [{ width: 800, height: 600 }, { width: 683, height: 358 }, { width: 360, height: 600 }]) {
        await page.setViewportSize(viewport)
        const content = conflicts.locator('.ant-modal-content')
        const box = await content.boundingBox()
        assert.ok(box.y >= 0 && box.y + box.height <= viewport.height + 1, JSON.stringify(box))
        assert.equal(await conflicts.locator('.setting-conflict-label').filter({ hasText: '密码' }).first().evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap')
        await conflicts.getByRole('button', { name: '使用此版本' }).last().scrollIntoViewIfNeeded()
        const action = await conflicts.getByRole('button', { name: '使用此版本' }).last().boundingBox()
        const currentBox = await content.boundingBox()
        assert.ok(action.y >= currentBox.y && action.y + action.height <= currentBox.y + currentBox.height + 1, JSON.stringify({ viewport, currentBox, action }))
        assert.ok(await conflicts.locator('.ant-modal-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      }
      await conflicts.getByRole('button', { name: 'Close' }).click()
      await conflicts.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => [...document.querySelectorAll('.ant-modal-wrap')].every(el => getComputedStyle(el).display === 'none'))
      await page.evaluate(() => { window.autoMergeFixture = true })
      await page.getByRole('button', { name: /处理冲突/ }).click()
      await page.getByText('已自动合并 1 条内容一致的冲突', { exact: true }).waitFor()
      await page.evaluate(() => { window.sessionUnlocked = false })
      await page.getByRole('button', { name: '立即同步', exact: true }).click()
      const syncUnlock = page.getByRole('dialog').filter({ hasText: '验证主密码以同步' })
      await syncUnlock.getByLabel('密码库主密码').fill('fixture-master')
      await syncUnlock.getByRole('button', { name: '验证并继续' }).click()
      await page.waitForFunction(() => window.manualSyncCalls === 1)
      await syncUnlock.waitFor({ state: 'hidden' })
      await page.waitForFunction(() => [...document.querySelectorAll('.ant-modal-wrap')].every(el => getComputedStyle(el).display === 'none'))
      await page.evaluate(() => {
        window.maintenanceCalls = []
        window.deviceFixture = [
          {_id: 'device/windows-current-1234', name: '主电脑', platform: 'Windows', deviceSuffix: 'nt-1234', lastSeen: Date.now(), lastSyncedAt: Date.now(), retired: false, current: true, status: 'current', conflicted: false, versions: 1},
          {_id: 'device/android-idle-1234', name: '旅行手机', platform: 'Android', deviceSuffix: 'le-1234', lastSeen: Date.now() - 40 * 86400000, lastSyncedAt: Date.now() - 40 * 86400000, retired: false, current: false, status: 'inactive', conflicted: true, versions: 2},
          {_id: 'device/edge-retired-1234', name: '旧浏览器', platform: 'Edge', deviceSuffix: 'ed-1234', lastSeen: Date.now() - 70 * 86400000, lastSyncedAt: Date.now() - 70 * 86400000, retired: true, current: false, status: 'retired', conflicted: false, versions: 1}
        ]
        window.services.mobileSync.manage = async params => {
          window.maintenanceCalls.push(params)
          if (params.action === 'preview') return { revision: 5, items: [{ id: 'account/fixture', title: 'Fixture restore', type: 'login' }] }
          if (params.action === 'device.delete') window.deviceFixture = window.deviceFixture.filter(row => row._id !== params.id)
          return {
            protocol: 3, revision: 5, accounts: 1, tombstones: 1, bytes: 1024,
            devices: window.deviceFixture,
            recovery: [], snapshots: [{ id: 'fixture-snapshot', createdAt: 1000, accounts: 1, reason: '测试快照' }]
          }
        }
      })
      await page.getByText('同步与恢复管理', { exact: true }).click()
      const management = page.getByRole('dialog').filter({hasText: '同步与恢复管理'})
      await management.getByRole('tab', {name: /设备记录/}).click()
      const deviceRows = management.locator('.sync-mgmt-device-item')
      assert.equal(await deviceRows.count(), 3)
      assert.equal(await deviceRows.nth(0).getByText('本机', {exact: true}).count(), 1)
      assert.equal(await deviceRows.nth(1).getByText('30天以上未同步', {exact: true}).count(), 1)
      assert.equal(await deviceRows.nth(1).getByText(/并发记录/).count(), 1)
      assert.equal(await deviceRows.nth(2).getByRole('button', {name: '重新启用'}).count(), 1)
      assert.equal(await deviceRows.nth(0).getByRole('button', {name: '删除记录'}).count(), 0)
      assert.equal(await deviceRows.nth(1).getByRole('button', {name: '删除记录'}).count(), 1)
      for (const width of [683, 360]) {
        await page.setViewportSize({width, height: 720})
        await deviceRows.first().evaluate(el => {
          const scrollable = (node) => {
            for (let parent = node.parentElement; parent; parent = parent.parentElement) {
              if (parent.scrollHeight > parent.clientHeight + 1) return parent
            }
            return null
          }
          const parent = scrollable(el)
          if (parent) parent.scrollTop += el.getBoundingClientRect().top - parent.getBoundingClientRect().top - 12
        })
        await page.screenshot({path: path.join(out, `devices-${width}.png`), animations: 'disabled'})
      }
      await page.setViewportSize({width: 1100, height: 820})
      await deviceRows.nth(2).getByRole('button', {name: '重新启用'}).click()
      await page.locator('.ant-modal-confirm').filter({hasText: '重新启用此设备？'}).getByRole('button', {name: '重新启用', exact: true}).click()
      await page.waitForFunction(() => window.maintenanceCalls.some(call => call.action === 'device.reactivate'))
      await deviceRows.nth(2).getByRole('button', {name: '删除记录'}).click()
      await page.locator('.ant-modal-confirm').filter({hasText: '删除此设备记录？'}).getByRole('button', {name: '删除记录', exact: true}).click()
      await page.waitForFunction(() => window.maintenanceCalls.some(call => call.action === 'device.delete'))
      await page.waitForFunction(() => document.querySelectorAll('.sync-mgmt-device-item').length === 2)
      await deviceRows.nth(1).getByRole('button', {name: '退役设备'}).click()
      await page.locator('.ant-modal-confirm').filter({hasText: '退役此设备？'}).getByRole('button', {name: '退役设备', exact: true}).click()
      await page.waitForFunction(() => window.maintenanceCalls.some(call => call.action === 'device.retire'))
      await management.getByRole('tab', {name: /本机快照/}).click()
      await management.getByRole('button', {name: /预览恢复/}).click()
      assert.equal(await management.getByRole('button', {name: '确认选择性恢复', exact: true}).isDisabled(), true)
      await management.getByRole('checkbox', {name: 'Fixture restore · login'}).check()
      await management.getByRole('button', {name: '确认选择性恢复', exact: true}).click()
      await page.getByRole('dialog').filter({hasText: '恢复选中的 1 条记录？'}).getByRole('button', {name: /^确\s*认$/}).click()
      await page.waitForFunction(() => window.maintenanceCalls.some(call => call.action === 'restore'))
      const restore = await page.evaluate(() => window.maintenanceCalls.find(call => call.action === 'restore'))
      assert.deepEqual(restore.ids, ['account/fixture']); assert.equal(restore.revision, 5); assert.equal(restore.confirmed, true)
      await page.locator('.ant-modal-confirm').waitFor({state: 'hidden'})
      if (unlocked) for (const width of [683, 360]) {
        await page.setViewportSize({width, height: 720})
        await management.locator('.ant-modal-body > div').evaluate(el => { el.scrollTop = 0 })
        await page.screenshot({path: path.join(out, `management-${width}.png`), animations: 'disabled'})
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
    console.log('同步界面回归通过：会话、配对、设备状态、退役/重新启用/删除与快照恢复')
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
