const path = require('node:path')
const assert = require('node:assert/strict')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')

async function main () {
  const root = path.resolve(__dirname, '..')
  const out = path.join(root, 'artifacts', 'qa', 'mobile-sync')
  const config = require('../webpack.config')
  await new Promise((resolve, reject) => {
    const compiler = webpack({ ...config, mode: 'development', devtool: false, entry: path.join(__dirname, 'fixtures/mobile-sync-ui.js'), output: { path: out, filename: 'ui.js' }, plugins: [], optimization: { minimize: false } })
    compiler.run((error, stats) => compiler.close(() => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  })
  const browser = await chromium.launch({ headless: true })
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
      assert.deepEqual(errors, [])
      await page.close()
    }
    console.log('手机同步界面回归通过：初始化解锁、取消、重试、有效会话、配对二维码解码与到期关闭')
  } finally { await browser.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
