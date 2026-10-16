const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { chromium } = require('@playwright/test')
const { open } = require('../public/mobile-sync')
const core = require('../public/mobile-sync-core')

async function run () {
  const root = path.resolve(__dirname, '..')
  const artifacts = path.join(root, 'artifacts/qa')
  const temporary = path.join(root, 'tmp')
  fs.mkdirSync(artifacts, { recursive: true }); fs.mkdirSync(temporary, { recursive: true })
  const profile = fs.mkdtempSync(path.join(temporary, 'edge-webdav-e2e-'))
  const files = new Map(); let version = 0; let online = true; let loginSubmitted = false
  const server = http.createServer(async (request, response) => {
    if (request.url === '/login') {
      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.end('<html><body><form><input name="username" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>登录</button></form><script>document.querySelector("form").onsubmit=e=>{e.preventDefault();fetch("/submitted")}</script></body></html>'); return
    }
    if (request.url === '/submitted') { loginSubmitted = true; response.end('fixture'); return }
    if (!online) { response.writeHead(503); response.end(); return }
    if (request.headers.authorization !== 'Basic ' + Buffer.from('fixture-dav-user:fixture-dav-password').toString('base64')) { response.writeHead(401); response.end(); return }
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = Buffer.concat(chunks).toString('utf8')
    const file = files.get(request.url)
    if (request.method === 'MKCOL') { response.writeHead(201); response.end(); return }
    if (request.method === 'GET') {
      response.writeHead(file ? 200 : 404, file ? { ETag: file.etag } : {}); response.end(file?.body || ''); return
    }
    if (request.method === 'PUT') {
      if ((request.headers['if-none-match'] === '*' && file) || (request.headers['if-match'] && file?.etag !== request.headers['if-match'])) { response.writeHead(412); response.end(); return }
      files.set(request.url, { body, etag: '"fixture-' + (++version) + '"' }); response.writeHead(201); response.end(); return
    }
    if (request.method === 'DELETE') { files.delete(request.url); response.writeHead(204); response.end(); return }
    response.writeHead(405); response.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  const extensionPath = path.join(root, 'dist-edge')
  const launch = () => chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`] })
  let context = await launch()
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
    const id = new URL(worker.url()).host
    const panel = await context.newPage()
    await panel.setViewportSize({ width: 390, height: 820 })
    await panel.goto(`chrome-extension://${id}/sidepanel.html`)
    await panel.getByRole('button', { name: 'WebDAV 同步', exact: true }).click()
    const dialog = panel.getByRole('dialog', { name: 'WebDAV 独立同步' })
    await dialog.getByRole('radio', { name: '创建新密码库' }).check()
    await dialog.getByLabel('WebDAV 目录', { exact: true }).fill(url + '/dav/')
    await dialog.getByLabel('WebDAV 用户名', { exact: true }).fill('fixture-dav-user')
    await dialog.getByLabel('WebDAV 密码', { exact: true }).fill('fixture-dav-password')
    await dialog.getByRole('checkbox', { name: '允许受信任局域网 HTTP' }).check()
    await dialog.getByLabel('密码库主密码', { exact: true }).fill('fixture-master-password')
    await dialog.getByLabel('再次输入主密码', { exact: true }).fill('fixture-master-password')
    await panel.screenshot({ path: path.join(artifacts, 'edge-webdav-setup.png'), animations: 'disabled' })
    await dialog.getByRole('button', { name: '创建并启用独立同步' }).click()
    await dialog.waitFor({ state: 'hidden' })
    await panel.getByRole('button', { name: '新增账号' }).click()
    await panel.getByLabel('标题', { exact: true }).fill('虚构 WebDAV 账号')
    await panel.getByLabel('用户名', { exact: true }).fill('fixture-login-user')
    await panel.getByLabel('密码', { exact: true }).fill('fixture-account-password')
    await panel.getByLabel('登录地址').fill(url + '/login')
    await panel.getByRole('button', { name: '创建账号' }).click()
    await panel.getByText('账号已创建', { exact: true }).waitFor()
    await panel.getByRole('button', { name: '返回账号列表' }).click()
    const login = await context.newPage()
    await login.goto(url + '/login')
    await login.bringToFront()
    const quick = panel.getByRole('region', { name: '当前网站快捷操作' })
    await quick.getByRole('button', { name: /填\s*充/ }).click()
    assert.equal(await login.locator('[name=password]').inputValue(), 'fixture-account-password')
    assert.equal(loginSubmitted, false)
    await panel.getByRole('button', { name: 'WebDAV 同步', exact: true }).click()
    await dialog.getByRole('button', { name: '立即同步' }).click()
    await dialog.getByText('同步完成', { exact: true }).waitFor()
    const envelope = JSON.parse(files.get('/dav/utpm-sync-v1/vault.json').body)
    const key = { keyV2: crypto.scryptSync('fixture-master-password', Buffer.from(envelope.salt, 'hex'), 32).toString('hex') }
    const state = open(envelope, key, { salt: envelope.salt }, envelope.passwordHash)
    assert.equal(core.materialize(state).filter(doc => doc._id.startsWith('account/')).length, 1)
    const stored = await panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))
    for (const secret of ['fixture-master-password', 'fixture-dav-password', 'fixture-account-password', 'fixture-login-user']) assert.ok(!stored.includes(secret))
    await dialog.waitFor()
    await panel.waitForFunction(() => {
      const dialog = document.querySelector('.webdav-modal')
      return dialog && getComputedStyle(dialog).opacity === '1' && !dialog.className.includes('ant-zoom-appear')
    })
    await panel.screenshot({ path: path.join(artifacts, 'edge-webdav-connected.png'), animations: 'disabled' })
    online = false
    await dialog.getByRole('button', { name: '立即同步' }).click()
    await dialog.getByText(/读取同步文件失败/).first().waitFor()
    online = true
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await panel.getByRole('button', { name: '锁定密码库' }).click()
    await panel.getByRole('heading', { name: '解锁密码库' }).waitFor()
    assert.equal(await panel.getByLabel('开门密码').inputValue(), '')
    await context.close()
    context = await launch()
    const restarted = await context.newPage()
    await restarted.setViewportSize({ width: 320, height: 820 })
    await restarted.goto(`chrome-extension://${id}/sidepanel.html`)
    await restarted.getByRole('heading', { name: '解锁密码库' }).waitFor()
    await restarted.getByLabel('开门密码').fill('fixture-master-password')
    await restarted.locator('form button[type=submit]').click()
    await restarted.getByRole('button', { name: '新增账号' }).waitFor()
    assert.ok(await restarted.getByRole('button', { name: '虚构 WebDAV 账号 fixture-login-user' }).isVisible())
    assert.ok(await restarted.locator('body').evaluate(body => body.scrollWidth <= body.clientWidth))
    await restarted.screenshot({ path: path.join(artifacts, 'edge-webdav-restarted-320.png'), fullPage: true })
    console.log('独立 WebDAV Chromium E2E 通过：无 uTools、创建、加密存储、管理、填充、同步、离线错误、锁定和重启解锁')
  } finally {
    await context.close()
    await new Promise(resolve => server.close(resolve))
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
