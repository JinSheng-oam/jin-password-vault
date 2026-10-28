const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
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
  const out = path.join(root, 'artifacts', 'qa', 'mobile-sync')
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
    for (const scenario of [{ unlocked: false, lock: false }, { unlocked: true, lock: false }, { unlocked: false, lock: true }]) {
      const { unlocked } = scenario
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('http://mobile-sync.test/', route => route.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div></body></html>' }))
      await page.goto('http://mobile-sync.test/')
      await page.evaluate(initial => {
        window.sessionUnlocked = initial.unlocked
        window.compatWarning = initial.lock ? '兼容模式：服务不支持条件写入，使用独占锁串行上传。' : ''
        window.syncCalls = []
        window.unlockCalls = 0
        window.services = {
          getVaultSessionStatus: () => ({ unlocked: window.sessionUnlocked }),
          unlockVaultSession: password => {
            window.unlockCalls++
            if (password !== 'fixture-master') throw new Error('开门密码错误')
            window.sessionUnlocked = true
          },
          mobileSync: {
            getStatus: () => ({ enabled: window.syncCalls.length > 0, pending: 0, conflicts: 0, warning: window.syncCalls.length ? window.compatWarning : '' }),
            enable: async args => {
              assertUnlocked()
              window.syncCalls.push(args)
            },
            pairing: () => { assertUnlocked(); return {code: 'utpm-pair:invented-encrypted-fixture', expiresAt: Date.now() + 5000} }
          }
        }
        function assertUnlocked () { if (!window.sessionUnlocked) throw new Error('请先使用主密码解锁') }
      }, scenario)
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
      await page.addScriptTag({path: require.resolve('jsqr')})
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.ant-qrcode canvas')
        if (!canvas) return false
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        return pixels.some((value, index) => index % 4 === 3 && value > 0)
      })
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
      assert.equal(scanned, 'utpm-pair:invented-encrypted-fixture')
      await pairing.waitFor({state: 'hidden', timeout: 10000})
      await page.evaluate(() => {
        window.maintenanceCalls = []
        window.services.mobileSync.manage = async params => {
          window.maintenanceCalls.push(params)
          if (params.action === 'preview') return { revision: 5, items: [{ id: 'account/fixture', title: 'Fixture restore', type: 'login' }] }
          return { protocol: 2, revision: 5, accounts: 1, tombstones: 1, bytes: 1024, devices: [], recovery: [], snapshots: [{ id: 'fixture-snapshot', createdAt: 1000, accounts: 1, reason: '测试快照' }] }
        }
      })
      await page.getByRole('button', {name: '同步与恢复管理', exact: true}).click()
      const management = page.getByRole('dialog').filter({hasText: '本机恢复快照'})
      await management.getByRole('button', {name: '预览恢复', exact: true}).click()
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
    console.log('手机同步界面回归通过：初始化解锁、取消、重试、有效会话、配对二维码、到期关闭、快照预览和显式选择性恢复')
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
