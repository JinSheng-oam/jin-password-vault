const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const crypto = require('node:crypto')
const { chromium } = require('@playwright/test')
const { screenshot, refreshOnForeground } = require('./fixtures/edge-e2e-helpers')
const core = require('../public/mobile-sync-core')
const journal = require('../public/mobile-sync-journal')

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
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium'
  ]
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate
    } catch (_) {}
  }
  return undefined
}

async function run () {
  const root = path.resolve(__dirname, '..')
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
  const executablePath = resolveBrowserExecutable()
  const launchOptions = {
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  }
  if (executablePath) {
    launchOptions.executablePath = executablePath
  } else {
    launchOptions.channel = 'chromium'
  }
  const temporary = path.resolve(os.tmpdir())
  let profile, context
  const launch = () => chromium.launchPersistentContext(profile, launchOptions)
  try {
    profile = fs.mkdtempSync(path.join(temporary, 'edge-webdav-e2e-'))
    context = await launch()
    context.setDefaultTimeout(30000)
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
    const id = new URL(worker.url()).host
    const panel = await context.newPage()
    await panel.setViewportSize({ width: 390, height: 820 })
    await panel.goto(`chrome-extension://${id}/sidepanel.html`)
    await panel.getByRole('button', { name: '多端同步中心', exact: true }).click()
    const dialog = panel.getByRole('dialog', { name: '多端同步中心' })
    await dialog.getByRole('radio', { name: '创建新密码库' }).check()
    await dialog.getByRole('checkbox', { name: '同时配置 WebDAV 云同步' }).check()
    await dialog.getByLabel('WebDAV 目录', { exact: true }).fill(url + '/dav/')
    await dialog.getByLabel('WebDAV 用户名', { exact: true }).fill('fixture-dav-user')
    await dialog.getByLabel('WebDAV 密码', { exact: true }).fill('fixture-dav-password')
    await dialog.getByRole('checkbox', { name: '允许受信任局域网 HTTP' }).check()
    await dialog.getByLabel('密码库主密码', { exact: true }).fill('fixture-master-password')
    await dialog.getByLabel('再次输入主密码', { exact: true }).fill('fixture-master-password')
    await screenshot(panel, 'edge-webdav-setup.png', { animations: 'disabled' })
    await dialog.getByRole('button', { name: '创建并启用独立同步' }).click()
    try { await dialog.waitFor({ state: 'hidden', timeout: 10000 }) } catch (failure) {
      throw new Error(`${failure.message}\nWebDAV dialog: ${await dialog.innerText()}`)
    }
    await panel.getByRole('button', { name: '新增账号' }).click()
    await panel.getByLabel('标题', { exact: true }).fill('虚构 WebDAV 账号')
    await panel.getByLabel('用户名', { exact: true }).fill('fixture-login-user')
    await panel.getByLabel('密码', { exact: true }).fill('fixture-account-password')
    await panel.getByLabel('登录地址').fill(url + '/login')
    await panel.getByRole('button', { name: '创建条目' }).click()
    await panel.getByText(/^已保存到本机/).waitFor()
    await panel.getByRole('button', { name: '返回账号详情' }).click()
    await panel.getByRole('region', { name: '账号详情' }).waitFor({ state: 'visible' })
    await panel.getByRole('button', { name: '返回账号目录' }).click()
    await panel.getByRole('region', { name: '账号列表' }).waitFor({ state: 'visible' })
    const csv = panel.locator('input[type=file][accept=".csv,text/csv"]')
    await csv.setInputFiles({
      name: 'fictional.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`name,url,username,password\n虚构重复,${url}/login,fixture-login-user,fixture-account-password\n虚构变更,${url}/login,fixture-login-user,fixture-other-password`)
    })
    const importDialog = panel.getByRole('dialog', { name: '浏览器 CSV 导入' })
    await importDialog.getByText('新增 0 · 重复 1 · 待确认 1 · 无效 0', { exact: true }).waitFor()
    const submitImport = importDialog.getByRole('button', { name: /^导\s*入$/ })
    assert.equal(await submitImport.isDisabled(), true)
    await importDialog.getByRole('checkbox', { name: '另存 虚构变更' }).check()
    assert.equal(await importDialog.getByRole('button', { name: '导入 1 条' }).isEnabled(), true)
    await screenshot(panel, 'edge-csv-review.png', { animations: 'disabled' })
    await importDialog.getByRole('button', { name: /^取\s*消$/ }).click()
    const login = await context.newPage()
    await login.goto(url + '/login')
    await login.bringToFront()
    const quick = panel.getByRole('region', { name: '当前网站快捷操作' })
    await quick.getByRole('button', { name: /填\s*充/ }).click()
    await login.waitForFunction(() => document.querySelector('[name=password]').value === 'fixture-account-password')
    assert.equal(await login.locator('[name=password]').inputValue(), 'fixture-account-password')
    assert.equal(loginSubmitted, false)
    await panel.getByRole('button', { name: '多端同步中心', exact: true }).click()
    const syncBefore = await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'VAULT_RPC', payload: { method: 'sync.status', params: {} }
    }))
    assert.equal(syncBefore.ok, true)
    await dialog.getByRole('button', { name: '立即同步' }).click()
    await panel.waitForFunction(async lastSuccess => {
      const response = await chrome.runtime.sendMessage({
        source: 'utpm-ui', type: 'VAULT_RPC', payload: { method: 'sync.status', params: {} }
      })
      const status = response?.result
      return response?.ok &&
        status.lastSuccess > lastSuccess &&
        !status.busy &&
        status.pending === 0 &&
        status.conflicts === 0
    }, syncBefore.result.lastSuccess)
    const envelope = JSON.parse(files.get('/dav/utpm-sync-v1/vault.json').body)
    assert.equal(envelope.protocol, 3)
    const key = crypto.scryptSync('fixture-master-password', Buffer.from(envelope.salt, 'hex'), 32)
    const decryptRemote = async item => {
      const header = core.envelopeHeader(item)
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(item.iv, 'hex'))
      cipher.setAAD(Buffer.from(core.stable(header))); cipher.setAuthTag(Buffer.from(item.tag, 'hex'))
      return JSON.parse(Buffer.concat([cipher.update(Buffer.from(item.ciphertext, 'hex')), cipher.final()]).toString('utf8'))
    }
    const remoteJournal = await journal.readJournalRemote({
      remote: { envelope },
      transport: {
        readObject: async name => {
          const entry = files.get('/dav/utpm-sync-v1/' + name)
          return entry ? { envelope: JSON.parse(entry.body), etag: entry.etag } : null
        }
      },
      decrypt: decryptRemote
    })
    assert.equal(core.materialize(remoteJournal.state).filter(doc => doc._id.startsWith('account/')).length, 1)
    const stored = await panel.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))
    for (const secret of ['fixture-master-password', 'fixture-dav-password', 'fixture-account-password', 'fixture-login-user']) assert.ok(!stored.includes(secret))
    await dialog.waitFor()
    await screenshot(panel, 'edge-webdav-connected.png', { animations: 'disabled' })
    online = false
    await dialog.getByRole('button', { name: '立即同步' }).click()
    await dialog.getByText(/WebDAV 服务暂不可用/).first().waitFor()
    const failedSync = await panel.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'VAULT_RPC', payload: { method: 'sync.status', params: {} } }))
    assert.equal(failedSync.ok, true)
    assert.equal(failedSync.result.phase, 'retrying')
    assert.ok(failedSync.result.retryAt > Date.now(), 'temporary server failure must schedule a retry')
    online = true
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    const savedPolicy = await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'time', autoLockMinutes: 1 }
    }))
    assert.equal(savedPolicy.ok, true)
    // The test saves through RPC, outside the mounted UI. Reload its snapshot
    // instead of assuming that the background polling interval has elapsed.
    await panel.reload()
    await panel.bringToFront()
    await panel.setViewportSize({ width: 800, height: 1000 })
    await panel.getByRole('button', { name: '自动填充设置', exact: true }).click()
    const settings = panel.getByRole('dialog', { name: '自动填充设置' })
    assert.equal(await settings.locator('.ant-select-selection-item').nth(1).innerText(), '1 分钟', '设置界面应显示已保存的 1 分钟超时')
    await settings.getByRole('switch', { name: '输入框旁显示账号入口' }).click()
    await settings.getByRole('button', { name: '保存设置' }).click()
    await settings.waitFor({ state: 'hidden', timeout: 10000 })
    const timeoutState = await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'GET_STATE', payload: {}
    }))
    assert.equal(timeoutState.result.preferences.autoLockMode, 'time')
    assert.equal(timeoutState.result.preferences.autoLockMinutes, 1, '设置界面保存的无操作时长必须持久化')
    const timeoutDeadline = timeoutState.result.session.expiresAt
    assert.ok(timeoutDeadline > Date.now() && timeoutDeadline - Date.now() <= 61_000, '保存超时后应按新的 1 分钟时长重新计时')
    const afterRefresh = await refreshOnForeground(panel)
    assert.equal(afterRefresh.ok, true)
    assert.equal(afterRefresh.result.session.expiresAt, timeoutDeadline, '侧栏刷新状态不得延长空闲超时')
    await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMinutes: 5 }
    }))
    await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'immediately' }
    }))
    const windowLauncher = await context.newPage()
    await windowLauncher.setViewportSize({ width: 380, height: 700 })
    await windowLauncher.goto(`chrome-extension://${id}/popup.html`)
    await windowLauncher.getByRole('button', { name: '选择密码库打开方式' }).click()
    const independentWindowPromise = context.waitForEvent('page', {
      predicate: page => page.url().startsWith(`chrome-extension://${id}/sidepanel.html`),
      timeout: 10000
    })
    await windowLauncher.getByRole('menuitem', { name: '在独立窗口打开' }).click()
    const independentWindow = await independentWindowPromise
    await independentWindow.getByRole('button', { name: '新增账号' }).waitFor()
    await screenshot(independentWindow, 'edge-webdav-independent-window.png', { fullPage: true })
    await independentWindow.close()
    await panel.waitForFunction(async () => {
      const response = await chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} })
      return response.ok && response.result.connection === 'locked'
    })
    await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'time' }
    }))
    await panel.getByRole('heading', { name: '解锁密码库' }).waitFor()
    await panel.getByLabel('开门密码').fill('fixture-master-password')
    await panel.locator('form button[type=submit]').click()
    await panel.getByRole('button', { name: '新增账号' }).waitFor()
    await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'immediately' }
    }))
    const sidepanelLauncher = await context.newPage()
    await sidepanelLauncher.setViewportSize({ width: 380, height: 700 })
    await sidepanelLauncher.goto(`chrome-extension://${id}/popup.html`)
    await sidepanelLauncher.getByRole('button', { name: '选择密码库打开方式' }).click()
    const sidepanelLauncherClosed = sidepanelLauncher.waitForEvent('close', { timeout: 10000 })
    await sidepanelLauncher.getByRole('menuitem', { name: '在侧边栏打开' }).click()
    await sidepanelLauncherClosed
    await panel.waitForFunction(async () => {
      const { extensionUiHandoff } = await chrome.storage.session.get('extensionUiHandoff')
      return !extensionUiHandoff
    })
    const sidepanelHandoffState = await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'GET_STATE', payload: {}
    }))
    assert.equal(sidepanelHandoffState.result.connection, 'unlocked', '立即锁定模式下打开侧边栏不应锁定密码库')
    await panel.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'time' }
    }))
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
    await screenshot(restarted, 'edge-webdav-restarted-320.png', { fullPage: true })
    const original = files.get('/dav/utpm-sync-v1/vault.json').body
    await restarted.getByRole('button', { name: '多端同步中心', exact: true }).click()
    await restarted.getByRole('button', { name: '更换 WebDAV 服务器' }).click()
    const migration = restarted.getByRole('dialog', { name: '更换 WebDAV 服务器' })
    await migration.getByRole('radio', { name: '迁移到空目录' }).check()
    await migration.getByLabel('WebDAV 目录', { exact: true }).fill(url + '/migrated/')
    await migration.getByLabel('WebDAV 密码', { exact: true }).fill('fixture-dav-password')
    await migration.getByRole('checkbox', { name: /允许受信任局域网 HTTP/ }).check()
    await migration.getByRole('checkbox', { name: /我已备份/ }).check()
    await migration.getByRole('button', { name: '迁移并切换' }).click()
    await migration.waitFor({ state: 'hidden' })
    assert.equal(files.get('/dav/utpm-sync-v1/vault.json').body, original)
    assert.equal(JSON.parse(files.get('/migrated/utpm-sync-v1/vault.json').body).vaultId, JSON.parse(original).vaultId)
    console.log('独立 WebDAV Chromium E2E 通过：迁移、无 uTools、创建、加密存储、管理、填充、同步、离线错误、锁定和重启解锁')
  } finally {
    try {
      await context?.close()
    } finally {
      await new Promise(resolve => server.close(resolve))
      if (profile && path.dirname(profile) === temporary) {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
