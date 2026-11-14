const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { chromium, expect } = require('@playwright/test')
const { createEdgeBridge } = require('../public/edge-bridge.js')

const root = path.resolve(__dirname, '..')
const extensionPath = path.join(root, 'dist-edge')
const artifacts = process.env.EDGE_E2E_ARTIFACTS || path.join(root, 'artifacts', 'qa')
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-edge-e2e-'))

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const close = server => new Promise(resolve => server.close(resolve))

// CDP can locate controls inside the closed shadow tree without exposing them
// to page scripts. Dispatch a real mouse click so the trusted-event gate stays tested.
const clickCaptureControl = async (page, name, role, disabled = false) => {
  const cdp = await page.context().newCDPSession(page)
  try {
    let button
    await expect.poll(async () => {
      const { nodes } = await cdp.send('Accessibility.getFullAXTree')
      const dialog = nodes.find(node => node.role?.value === 'dialog' && node.name?.value === '保存登录信息')
      const byId = new Map(nodes.map(node => [node.nodeId, node]))
      const isInPrompt = node => {
        for (let parent = byId.get(node.parentId); parent; parent = byId.get(parent.parentId)) {
          if (parent === dialog) return true
        }
        return false
      }
      button = nodes.find(node => !node.ignored && node.role?.value === role && node.name?.value === name && isInPrompt(node) &&
        Boolean(node.properties?.find(property => property.name === 'disabled')?.value.value) === disabled)
      return Boolean(button?.backendDOMNodeId)
    }, { timeout: 5000 }).toBe(true)
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: button.backendDOMNodeId })
    await page.mouse.click((model.content[0] + model.content[4]) / 2, (model.content[1] + model.content[5]) / 2)
  } finally { await cdp.detach() }
}
const clickCaptureButton = (page, name, disabled = false) => clickCaptureControl(page, name, 'button', disabled)
const editCaptureField = async (page, name, value) => {
  await clickCaptureControl(page, name, 'textbox')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(value)
}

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

const run = async () => {
  fs.mkdirSync(artifacts, { recursive: true })
  const fixtureServer = http.createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<!doctype html><html><body><form id="login"><label>用户名<input id="username" autocomplete="username"></label><label>密码<input id="password" type="password" autocomplete="current-password"></label><button type="submit">登录</button></form><script>document.querySelector("form").addEventListener("submit", event => event.preventDefault())</script></body></html>')
  })
  await listen(fixtureServer)
  const fixtureUrl = `http://127.0.0.1:${fixtureServer.address().port}/login`

  let bridgeSecret = ''
  let pairedOrigin = ''
  let bridgePort = 32117
  let unlocked = false
  let createdAccount = null
  let updatedPassword = null
  let updatedCapture = null
  let autoAccountGetCount = 0
  let splitPasswordGetCount = 0
  let passwordUpdateGate = null
  let notifyPasswordUpdate = null
  const groups = [{ id: 'group/test', rev: '1-test', name: '测试分组', parentId: '' }]
  const accounts = [{
    id: 'account/test',
    rev: '1-test',
    groupId: 'group/test',
    title: '测试站点',
    username: 'person@example.com',
    link: fixtureUrl,
    remark: '',
    favorite: false,
    groupPath: ['测试分组']
  }]
  const bridge = createEdgeBridge({
    getSecret: () => bridgeSecret,
    setSecret: value => { bridgeSecret = value },
    removeSecret: () => { bridgeSecret = '' },
    getPairedOrigin: () => pairedOrigin,
    setPairedOrigin: value => { pairedOrigin = value },
    getPreferredPort: () => bridgePort,
    setPreferredPort: value => { bridgePort = value },
    dispatch: async (method, params) => {
      if (method === 'session.status') return { initialized: true, unlocked, expiresAt: unlocked ? Date.now() + 300000 : 0 }
      if (method === 'session.unlock') {
        if (params.password !== 'test-pass') {
          const error = new Error('开门密码错误')
          error.code = 'PASSWORD_INVALID'
          throw error
        }
        unlocked = true
        return { unlocked: true, expiresAt: Date.now() + 300000 }
      }
      if (method === 'session.lock') {
        unlocked = false
        return { unlocked: false }
      }
      if (!unlocked) {
        const error = new Error('密码库已锁定')
        error.code = 'VAULT_LOCKED'
        throw error
      }
      if (method === 'groups.list') return groups
      if (method === 'accounts.search') return accounts
      if (method === 'accounts.get') {
        const account = accounts.find(item => item.id === params.id)
        if (!account) throw new Error('测试账号不存在')
        if (account.id === 'account/auto' && params.includePassword !== false) autoAccountGetCount += 1
        if (account.id === 'account/split' && params.includePassword !== false) splitPasswordGetCount += 1
        return params.includePassword === false
          ? { ...account }
          : { ...account, password: account.id === 'account/auto'
            ? 'auto-secret-value'
            : account.id === 'account/gemai' ? 'codex-test-only-password' : 'secret-value' }
      }
      if (method === 'accounts.markUsed') {
        const account = accounts.find(item => item.id === params.id)
        account.lastUsedAt = Date.now()
        return { ...account }
      }
      if (method === 'accounts.update') {
        const account = accounts.find(item => item.id === params.id)
        if (Object.prototype.hasOwnProperty.call(params, 'favorite')) account.favorite = Boolean(params.favorite)
        if (Object.prototype.hasOwnProperty.call(params, 'password')) {
          if (passwordUpdateGate) {
            notifyPasswordUpdate()
            await passwordUpdateGate
            passwordUpdateGate = null
          }
          updatedPassword = params.password
          updatedCapture = params
        }
        return { ...account, password: 'secret-value' }
      }
      if (method === 'accounts.create') {
        createdAccount = { ...params, id: 'account/captured', rev: '1-captured' }
        return createdAccount
      }
      throw new Error('Unexpected E2E RPC method: ' + method)
    }
  })
  const pairing = await bridge.generatePairing()
  const executablePath = resolveBrowserExecutable()
  const launchOptions = {
    headless: true,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`
    ]
  }
  if (executablePath) {
    launchOptions.executablePath = executablePath
  } else {
    launchOptions.channel = 'chromium'
  }
  const context = await chromium.launchPersistentContext(userDataDir, launchOptions)
  try {
    let workers = context.serviceWorkers()
    if (workers.length === 0) workers = [await context.waitForEvent('serviceworker')]
    const extensionId = new URL(workers[0].url()).host
    assert.match(extensionId, /^[a-p]{32}$/)

    const popup = await context.newPage()
    await popup.setViewportSize({ width: 380, height: 700 })
    await popup.goto(`chrome-extension://${extensionId}/popup.html`)
    await popup.getByRole('heading', { name: '欢迎使用墨匣' }).waitFor()
    await popup.getByRole('button', { name: '其他连接方式：连接本机 uTools 插件' }).click()
    await popup.getByRole('heading', { name: '连接 uTools 密码库' }).waitFor()
    await popup.getByLabel('配对信息').waitFor()
    await popup.screenshot({ path: path.join(artifacts, 'popup-unpaired.png'), fullPage: true })

    await popup.getByLabel('配对信息').fill(pairing.code)
    await popup.getByRole('button', { name: '完成配对' }).click()
    await popup.getByRole('heading', { name: '解锁密码库' }).waitFor()
    await popup.getByLabel('开门密码').fill('wrong-pass')
    await popup.locator('form button[type="submit"]').click()
    await popup.getByText('开门密码错误', { exact: true }).waitFor()
    assert.equal(await popup.getByLabel('开门密码').inputValue(), '', '提交后不得在输入框保留开门密码')
    await popup.waitForTimeout(5500)
    assert.equal(await popup.getByText('开门密码错误', { exact: true }).isVisible(), true, '轮询不得清除操作错误')
    await popup.getByLabel('开门密码').fill('test-pass')
    await popup.locator('form button[type="submit"]').click()
    await popup.getByText('当前网站', { exact: true }).waitFor()
    assert.equal(await popup.getByLabel('搜索密码库').evaluate(element => element === document.activeElement), true, '解锁后应聚焦搜索')
    await popup.getByLabel('搜索密码库').fill('person@example.com')
    await popup.getByText('测试站点', { exact: true }).waitFor()
    assert.equal(await popup.getByRole('button', { name: /填\s*充$/ }).isDisabled(), true, '非网页页面不可填充')
    await popup.getByLabel('搜索密码库').fill('no-such-account')
    await popup.getByText('没有找到账号，试试其他关键词').waitFor()
    await popup.getByLabel('搜索密码库').fill('')
    await popup.getByText('全部账号 1', { exact: true }).click()
    assert.equal(await popup.getByRole('radio', { name: '全部账号 1' }).isChecked(), true)
    await popup.getByText('测试站点', { exact: true }).waitFor()
    await popup.evaluate(() => {
      window.testClipboard = ''
      navigator.clipboard.writeText = async value => {
        if (window.testClipboardFailure) throw new Error('测试剪贴板不可用')
        window.testClipboard = value
      }
    })
    await popup.getByLabel('搜索密码库').focus()
    await popup.getByLabel('搜索密码库').press('ArrowDown')
    assert.equal(await popup.getByRole('button', { name: '复制用户名：测试站点' }).evaluate(element => element === document.activeElement), true)
    await popup.getByRole('button', { name: '复制用户名：测试站点' }).click()
    await popup.getByText('用户名已复制', { exact: true }).waitFor()
    assert.equal(await popup.evaluate(() => window.testClipboard), 'person@example.com')
    await popup.getByRole('button', { name: '复制密码：测试站点' }).click()
    await popup.getByText('密码已复制，30 秒后自动清理剪贴板', { exact: true }).waitFor()
    assert.equal(await popup.evaluate(() => window.testClipboard), 'secret-value')
    assert.equal(await popup.locator('body').innerText().then(text => text.includes('secret-value')), false)
    await popup.evaluate(() => { window.testClipboardFailure = true })
    await popup.getByRole('button', { name: '复制密码：测试站点' }).click()
    await popup.getByText('测试剪贴板不可用', { exact: true }).waitFor()
    await popup.evaluate(() => { window.testClipboardFailure = false })
    await popup.getByRole('button', { name: '生成密码' }).click()
    const generator = popup.getByRole('dialog', { name: '安全随机密码' })
    await generator.getByLabel('密码长度').fill('32')
    await generator.getByLabel('密码长度').press('Tab')
    assert.equal((await generator.getByLabel('生成结果').inputValue()).length, 32)
    await generator.getByRole('button', { name: '复制密码', exact: true }).click()
    await generator.getByText('随机密码已复制').waitFor()
    assert.equal((await popup.evaluate(() => window.testClipboard)).length, 32)
    await popup.screenshot({ path: path.join(artifacts, 'popup-generator.png'), animations: 'disabled' })
    await generator.getByRole('button', { name: /关\s*闭/ }).last().click()
    await generator.waitFor({ state: 'hidden' })
    await popup.getByLabel('搜索密码库').fill('clear-me')
    await popup.getByLabel('搜索密码库').press('Escape')
    assert.equal(await popup.getByLabel('搜索密码库').inputValue(), '')
    assert.ok(await popup.locator('#root').evaluate(element => element.scrollHeight < 600), '弹窗应按内容收紧，避免底部出现大片空白')
    await popup.screenshot({ path: path.join(artifacts, 'popup-unlocked.png'), fullPage: true })

    const fixture = await context.newPage()
    await fixture.goto(fixtureUrl)
    await fixture.bringToFront()
    await fixture.locator('#password').waitFor()
    await fixture.waitForTimeout(300)
    const fixtureTab = await popup.evaluate(async url => {
      const tabs = await chrome.tabs.query({})
      return tabs.find(tab => tab.url === url)
    }, fixtureUrl)
    assert.ok(fixtureTab && fixtureTab.id)
    const fillResponse = await popup.evaluate(async tabId => chrome.runtime.sendMessage({
      source: 'utpm-ui',
      type: 'FILL_ACCOUNT',
      payload: { accountId: 'account/test', tabId }
    }), fixtureTab.id)
    assert.equal(fillResponse.ok, false, '填充请求必须包含用户看到的页面地址')
    assert.equal(await fixture.locator('#password').inputValue(), '')

    const requestFill = async (payload) => popup.evaluate(async request => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'FILL_ACCOUNT', payload: request
    }), payload)
    const fillRequest = { accountId: 'account/test', tabId: fixtureTab.id, pageUrl: fixtureUrl }
    await fixture.goto(fixtureUrl + '?changed')
    const stalePage = await requestFill(fillRequest)
    assert.equal(stalePage.ok, false, '页面跳转后不得按旧地址填充')
    assert.match(stalePage.error.message, /地址已变化/)
    assert.equal(await fixture.locator('#password').inputValue(), '')
    await fixture.goto(fixtureUrl)

    accounts[0].link = 'https://different.example/login'
    const mismatchResult = await requestFill(fillRequest)
    assert.equal(mismatchResult.ok, true)
    assert.equal(mismatchResult.result.requiresConfirmation, true)
    assert.equal(await fixture.locator('#password').inputValue(), '', '跨站确认前不得填充')
    const staleConfirmation = await requestFill({
      ...fillRequest, allowMismatch: true, confirmedUrl: fixtureUrl + '?changed', confirmedLink: accounts[0].link
    })
    assert.equal(staleConfirmation.ok, false, '跨站确认只能用于确认时的页面')
    const changedAccount = await requestFill({
      ...fillRequest, allowMismatch: true, confirmedUrl: fixtureUrl, confirmedLink: 'https://old.example/login'
    })
    assert.equal(changedAccount.ok, false, '确认后账号地址改变时不得填充')
    const confirmedFill = await requestFill({
      ...fillRequest, allowMismatch: true, confirmedUrl: fixtureUrl, confirmedLink: accounts[0].link, confirmedFrameUrl: fixtureUrl
    })
    assert.equal(confirmedFill.ok, true, '确认页面和账号地址后应允许跨站填充')
    await fixture.locator('#username').fill('')
    await fixture.locator('#password').fill('')
    accounts[0].link = fixtureUrl

    const changedFrame = await popup.evaluate(async ({ tabId, oldUrl }) => chrome.tabs.sendMessage(tabId, {
      source: 'utpm-service', type: 'FILL_CREDENTIAL',
      payload: { username: 'wrong-user', password: 'wrong-password', expectedFrameUrl: oldUrl }
    }, { frameId: 0 }), { tabId: fixtureTab.id, oldUrl: fixtureUrl + '?changed' })
    assert.equal(changedFrame.ok, false, '网页脚本应拒绝旧页面的填充消息')
    assert.equal(await fixture.locator('#password').inputValue(), '')

    await popup.bringToFront()
    const staleTab = await requestFill(fillRequest)
    assert.equal(staleTab.ok, false, '切换标签页后不得向旧标签填充')
    await fixture.bringToFront()

    const validFill = await requestFill(fillRequest)
    assert.equal(validFill.ok, true)
    assert.equal(await fixture.locator('#username').inputValue(), 'person@example.com')
    assert.equal(await fixture.locator('#password').inputValue(), 'secret-value')
    assert.ok(accounts[0].lastUsedAt, '填充成功后应记录最近使用时间')

    await fixture.locator('#password').fill('changed-secret-value')
    await fixture.getByRole('button', { name: '登录' }).click()
    await fixture.waitForTimeout(300)
    const pendingState = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
    assert.equal(pendingState.ok, true)
    assert.equal(pendingState.result.pending.username, 'person@example.com')
    assert.equal(pendingState.result.pending.mode, 'update')
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    assert.equal(updatedPassword, null, '网页显示提示时不得自动写库')
    await fixture.screenshot({ path: path.join(artifacts, 'save-prompt-update.png'), fullPage: true })

    await popup.bringToFront()

    const sidepanel = await context.newPage()
    await sidepanel.setViewportSize({ width: 390, height: 820 })
    await sidepanel.goto(`chrome-extension://${extensionId}/sidepanel.html`)
    await sidepanel.getByRole('navigation', { name: '分组筛选' }).waitFor()
    assert.equal(await sidepanel.getByRole('region', { name: '账号详情' }).isVisible(), false, '窄侧边栏初始应优先显示账号列表')
    await fixture.bringToFront()
    const quickAccess = sidepanel.getByRole('region', { name: '当前网站快捷操作' })
    await quickAccess.waitFor()
    await fixture.locator('#username').fill('')
    await fixture.locator('#password').fill('')
    await quickAccess.getByRole('button', { name: /填\s*充/ }).click()
    await sidepanel.getByText('账号已填入当前登录表单').waitFor()
    assert.equal(await fixture.locator('#password').inputValue(), 'secret-value')
    await sidepanel.getByRole('button', { name: /测试站点 person@example.com/ }).click()
    const accountInspector = sidepanel.getByRole('region', { name: '账号详情' })
    await accountInspector.waitFor({ state: 'visible' })
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-inspector.png'), fullPage: true })
    await sidepanel.getByRole('button', { name: '编辑账号', exact: true }).click()
    const editorTitle = sidepanel.locator('#account-title')
    await editorTitle.waitFor()
    assert.equal(await editorTitle.evaluate(element => element === document.activeElement), true, '明确选择编辑后应定位到编辑表单')
    assert.equal(await sidepanel.getByText('已连接', { exact: true }).isVisible(), true)
    await sidepanel.getByRole('button', { name: '收藏该账号' }).click()
    await sidepanel.getByText('已收藏', { exact: true }).waitFor()
    await sidepanel.getByRole('button', { name: '取消收藏' }).waitFor()
    await sidepanel.evaluate(() => window.scrollTo(0, 0))
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-unlocked.png'), fullPage: true })

    await sidepanel.setViewportSize({ width: 320, height: 820 })
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-320.png'), fullPage: true })
    assert.equal(await sidepanel.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true, '320px 侧边栏出现横向滚动')
    await sidepanel.getByRole('button', { name: '返回账号详情' }).click()
    await sidepanel.getByRole('region', { name: '账号详情' }).waitFor({ state: 'visible' })
    await sidepanel.getByRole('button', { name: '返回账号目录' }).click()
    await sidepanel.getByRole('region', { name: '账号列表' }).waitFor()
    assert.equal(await sidepanel.getByRole('region', { name: '账号详情' }).isVisible(), false)
    await sidepanel.getByRole('button', { name: '更多密码库操作' }).click()
    await sidepanel.getByRole('menuitem', { name: '导出备份' }).waitFor()
    await sidepanel.getByRole('button', { name: '更多密码库操作' }).click()
    await sidepanel.getByRole('menuitem', { name: '导出备份' }).waitFor({ state: 'hidden' })
    await sidepanel.getByLabel('搜索密码库').focus()
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-browse-320.png'), fullPage: true })
    await sidepanel.setViewportSize({ width: 960, height: 820 })
    const desktopAccountRow = sidepanel.locator('.account-list-panel .account-row').first()
    await desktopAccountRow.waitFor({ state: 'visible' })
    await desktopAccountRow.click()
    await sidepanel.getByRole('region', { name: '账号详情' }).waitFor({ state: 'visible' })
    assert.equal(await sidepanel.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true, '宽侧边栏出现横向滚动')
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-wide.png'), fullPage: true })
    await sidepanel.setViewportSize({ width: 1440, height: 900 })
    assert.equal(await sidepanel.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true, '1440px 侧边栏出现横向滚动')
    await sidepanel.screenshot({ path: path.join(artifacts, 'desktop-1440.png'), fullPage: true })

    await sidepanel.setViewportSize({ width: 390, height: 820 })
    await sidepanel.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await sidepanel.reload()
    await sidepanel.getByRole('navigation', { name: '分组筛选' }).waitFor()
    await sidepanel.screenshot({ path: path.join(artifacts, 'sidepanel-dark.png'), fullPage: true })

    assert.equal(await popup.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true, '弹窗出现横向滚动')
    assert.equal(await sidepanel.locator('body').evaluate(element => element.scrollWidth <= element.clientWidth), true, '390px 侧边栏出现横向滚动')
    assert.equal(createdAccount, null, '捕获登录信息不得自动写入密码库')

    await fixture.bringToFront()
    await fixture.locator('#password').fill('new-secret-value')
    await fixture.getByRole('button', { name: '登录' }).click()
    let newerCapture = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      newerCapture = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
      if (newerCapture.result.pending && newerCapture.result.pending.captureId !== pendingState.result.pending.captureId) break
      await fixture.waitForTimeout(100)
    }
    assert.equal(newerCapture.ok, true)
    assert.notEqual(newerCapture.result.pending.captureId, pendingState.result.pending.captureId, '再次提交应生成新的捕获标识')

    const capturePayload = {
      tabId: fixtureTab.id,
      mode: 'update',
      accountId: accounts[0].id,
      captureId: pendingState.result.pending.captureId
    }
    const staleSave = await popup.evaluate(async payload => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'SAVE_CAPTURE', payload }), capturePayload)
    assert.equal(staleSave.ok, false, '旧确认卡不得保存新的捕获记录')
    assert.match(staleSave.error.message, /登录信息已更新/)
    assert.equal(updatedPassword, null)

    const staleDismiss = await popup.evaluate(async payload => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'DISMISS_CAPTURE', payload }), capturePayload)
    assert.equal(staleDismiss.ok, false, '旧确认卡不得忽略新的捕获记录')
    const afterStaleActions = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
    assert.equal(afterStaleActions.result.pending.captureId, newerCapture.result.pending.captureId)

    const updateStarted = new Promise(resolve => { notifyPasswordUpdate = resolve })
    let releasePasswordUpdate = null
    passwordUpdateGate = new Promise(resolve => { releasePasswordUpdate = resolve })
    const validSavePromise = popup.evaluate(async payload => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'SAVE_CAPTURE', payload }), {
      ...capturePayload,
      captureId: newerCapture.result.pending.captureId
    })
    await updateStarted
    try {
      await fixture.locator('#password').fill('third-secret-value')
      await fixture.getByRole('button', { name: '登录' }).click()
      await fixture.waitForTimeout(100)
    } finally {
      releasePasswordUpdate()
    }
    const validSave = await validSavePromise
    assert.equal(validSave.ok, true, '当前确认卡应能保存对应捕获记录')
    assert.equal(updatedPassword, 'new-secret-value')
    let afterSave = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      afterSave = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
      if (afterSave.result.pending && afterSave.result.pending.captureId !== newerCapture.result.pending.captureId) break
      await fixture.waitForTimeout(50)
    }
    assert.ok(afterSave.result.pending, '保存期间再次提交的登录信息应保留待确认')
    assert.notEqual(afterSave.result.pending.captureId, newerCapture.result.pending.captureId)
    assert.equal(updatedPassword, 'new-secret-value', '新捕获记录不得自动写入密码库')

    const currentDismiss = await popup.evaluate(async payload => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'DISMISS_CAPTURE', payload }), {
      tabId: fixtureTab.id,
      captureId: afterSave.result.pending.captureId
    })
    assert.equal(currentDismiss.ok, true)
    const afterDismiss = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
    assert.equal(afterDismiss.result.pending, null)

    // Confirm a new login directly on the website, including navigation and a
    // form-less SPA button; no extension-toolbar click is needed.
    await fixture.bringToFront()
    await fixture.locator('#username').fill('new-login@example.com')
    await fixture.locator('#password').fill('fictional-save-secret')
    await fixture.getByRole('button', { name: '登录' }).click()
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    await context.route('https://unrelated.example.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>Unrelated website</body></html>' }))
    await fixture.goto('https://unrelated.example.test/')
    await fixture.waitForTimeout(400)
    assert.equal(await fixture.locator('[data-utpm-save-prompt]').count(), 0, '跨源跳转不得展示其他网站的登录信息')
    await fixture.goto(fixtureUrl + '?after-login=1')
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    assert.equal(createdAccount, null, '登录跳转不得自动保存')
    await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'LOCK', payload: {} }))
    await fixture.reload()
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    await clickCaptureButton(fixture, '保存密码', true)
    assert.equal(createdAccount, null, '锁定状态下网页保存按钮不得写库')
    await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'UNLOCK', payload: { password: 'test-pass' } }))
    await fixture.waitForTimeout(300)
    await fixture.setViewportSize({ width: 320, height: 700 })
    await fixture.emulateMedia({ colorScheme: 'dark' })
    const promptBox = await fixture.locator('[data-utpm-save-prompt]').boundingBox()
    assert.ok(promptBox.x >= 0 && promptBox.x + promptBox.width <= 320, '窄网页提示不得溢出视口')
    await editCaptureField(fixture, '标题', '我的登录记录')
    await editCaptureField(fixture, '用户名', 'edited-login@example.com')
    await editCaptureField(fixture, '备注', '用于浏览器测试的备注')
    await clickCaptureButton(fixture, '保存到分组 测试分组')
    await fixture.screenshot({ path: path.join(artifacts, 'save-prompt-new-320-dark.png'), fullPage: true })
    await fixture.keyboard.press('End')
    await fixture.keyboard.press('Escape')
    await clickCaptureButton(fixture, '保存到分组 测试分组')
    await fixture.keyboard.press('Enter')
    await clickCaptureButton(fixture, '保存密码')
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'detached' })
    assert.equal(createdAccount.title, '我的登录记录')
    assert.equal(createdAccount.username, 'edited-login@example.com')
    assert.equal(createdAccount.remark, '用于浏览器测试的备注')
    assert.equal(createdAccount.password, 'fictional-save-secret')
    assert.equal(createdAccount.groupId, 'group/test')

    await fixture.evaluate(() => {
      const form = document.querySelector('form')
      form.outerHTML = form.innerHTML.replace('type="submit"', 'type="button"')
    })
    await fixture.locator('#username').fill('person@example.com')
    await fixture.locator('#password').fill('fictional-updated-secret')
    await fixture.getByRole('button', { name: '登录' }).click()
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    await editCaptureField(fixture, '备注', '本次更新的备注')
    await clickCaptureButton(fixture, '更新密码')
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'detached' })
    assert.equal(updatedPassword, 'fictional-updated-secret', '网页确认后才更新原账号密码')
    assert.equal(updatedCapture.title, '测试站点')
    assert.equal(updatedCapture.remark, '本次更新的备注')

    await fixture.locator('#password').fill('fictional-dismissed-secret')
    await fixture.getByRole('button', { name: '登录' }).click()
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    await clickCaptureButton(fixture, '暂不保存')
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'detached' })
    assert.equal(updatedPassword, 'fictional-updated-secret', '暂不保存不得改写密码')

    await fixture.locator('#password').fill('fictional-expired-secret')
    await fixture.getByRole('button', { name: '登录' }).click()
    await fixture.locator('[data-utpm-save-prompt]').waitFor({ state: 'visible' })
    const expiredCaptureId = await popup.evaluate(async tabId => {
      const { pendingLogins } = await chrome.storage.session.get('pendingLogins')
      pendingLogins[String(tabId)].createdAt = Date.now() - 11 * 60 * 1000
      await chrome.storage.session.set({ pendingLogins })
      return pendingLogins[String(tabId)].captureId
    }, fixtureTab.id)
    await fixture.reload()
    await fixture.waitForTimeout(400)
    assert.equal(await fixture.locator('[data-utpm-save-prompt]').count(), 0, '过期登录信息不得继续展示')
    const expiredSave = await popup.evaluate(async ({ tabId, captureId }) => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'SAVE_CAPTURE', payload: { tabId, captureId, mode: 'update', accountId: 'account/test' } }), { tabId: fixtureTab.id, captureId: expiredCaptureId })
    assert.equal(expiredSave.ok, false)
    assert.match(expiredSave.error.message, /过期/)
    assert.equal(updatedPassword, 'fictional-updated-secret', '过期草稿不得写库')

    const autoUrl = 'https://login.example.test/login'
    const autoForm = '<form id="login"><label>用户名<input id="username" name="username" placeholder="输入您的用户名或电子邮件"></label><label>密码<input id="password" name="password" type="password" placeholder="输入密码"></label><button type="submit">登录</button></form>'
    await context.route('https://login.example.test/**', route => {
      const url = new URL(route.request().url())
      let form = url.searchParams.has('different')
        ? autoForm.replace('name="username"', 'name="username" value="someone-else@example.com"')
        : autoForm
      if (url.searchParams.has('hidden')) form = form.replace('type="password"', 'type="password" style="display:none"')
      const body = url.pathname === '/dynamic'
        ? `<!doctype html><html><body><div id="app"></div><script>window.submitCount=0;setTimeout(()=>{document.querySelector('#app').innerHTML=${JSON.stringify(form)};document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();window.submitCount++})},250)</script></body></html>`
        : `<!doctype html><html><body>${form}<script>window.submitCount=0;document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();window.submitCount++})</script></body></html>`
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body })
    })
    accounts.push({
      id: 'account/auto', rev: '1-auto', groupId: 'group/test', title: '自动填充账号',
      username: 'auto@example.com', link: autoUrl, remark: '', favorite: false, groupPath: ['测试分组']
    })
    const autoPage = await context.newPage()
    await autoPage.goto(autoUrl)
    await autoPage.waitForFunction(() => document.querySelector('#password')?.value === 'auto-secret-value')
    assert.equal(await autoPage.locator('#username').inputValue(), 'auto@example.com')
    assert.equal(await autoPage.evaluate(() => window.submitCount), 0, '自动填充不得提交表单')
    const lookupsBeforeSubmit = autoAccountGetCount
    await autoPage.getByRole('button', { name: '登录' }).click()
    for (let attempt = 0; attempt < 20 && autoAccountGetCount === lookupsBeforeSubmit; attempt += 1) await autoPage.waitForTimeout(100)
    assert.ok(autoAccountGetCount > lookupsBeforeSubmit, '提交时应检查是否使用了原密码')
    await autoPage.waitForTimeout(100)
    const unchangedLogin = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} }))
    assert.equal(unchangedLogin.result.pending, null, '使用原密码正常登录不应提示更新密码')
    await autoPage.locator('[data-utpm-inline]').waitFor({ state: 'visible' })
    await autoPage.screenshot({ path: path.join(artifacts, 'inline-autofilled.png'), fullPage: true })
    await autoPage.locator('#password').fill('')
    await autoPage.locator('#password').focus()
    await autoPage.waitForTimeout(250)
    await autoPage.keyboard.press('ArrowDown')
    await autoPage.keyboard.press('Enter')
    await autoPage.waitForFunction(() => document.querySelector('#password')?.value === 'auto-secret-value')

    const lockForAuto = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'LOCK', payload: {} }))
    assert.equal(lockForAuto.ok, true)
    await autoPage.goto(autoUrl + '?locked=1')
    assert.equal(await autoPage.locator('#password').inputValue(), '', '密码库锁定时不得自动填充')
    const unlockForAuto = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'UNLOCK', payload: { password: 'test-pass' } }))
    assert.equal(unlockForAuto.ok, true)
    await autoPage.waitForFunction(() => document.querySelector('#password')?.value === 'auto-secret-value')

    const dynamicPage = await context.newPage()
    await dynamicPage.goto('https://login.example.test/dynamic')
    await dynamicPage.waitForFunction(() => document.querySelector('#password')?.value === 'auto-secret-value')

    accounts.push({
      id: 'account/backup', rev: '1-backup', groupId: 'group/test', title: '备用账号',
      username: 'backup@example.com', link: autoUrl, remark: '', favorite: false, groupPath: ['测试分组']
    })
    const multiPage = await context.newPage()
    await multiPage.goto(autoUrl + '?multi=1')
    await multiPage.locator('[data-utpm-inline]').waitFor({ state: 'visible' })
    assert.equal(await multiPage.locator('#password').inputValue(), '', '多个同源账号不得擅自选一个自动填入')
    const multiPicker = await multiPage.locator('[data-utpm-inline]').boundingBox()
    await multiPage.mouse.click(multiPicker.x + multiPicker.width / 2, multiPicker.y + multiPicker.height / 2)
    await multiPage.screenshot({ path: path.join(artifacts, 'inline-multiple.png'), fullPage: true })
    await multiPage.keyboard.press('Tab')
    await multiPage.keyboard.press('Enter')
    await multiPage.waitForFunction(() => Boolean(document.querySelector('#password')?.value))
    assert.ok(['auto@example.com', 'backup@example.com'].includes(await multiPage.locator('#username').inputValue()))

    accounts.pop()
    const prefilledPage = await context.newPage()
    await prefilledPage.goto(autoUrl + '?different=1')
    await prefilledPage.locator('[data-utpm-inline]').waitFor({ state: 'visible' })
    assert.equal(await prefilledPage.locator('#username').inputValue(), 'someone-else@example.com')
    assert.equal(await prefilledPage.locator('#password').inputValue(), '', '自动填充不得覆盖不同用户名')

    const hiddenPage = await context.newPage()
    await hiddenPage.goto(autoUrl + '?hidden=1')
    await hiddenPage.waitForTimeout(500)
    assert.equal(await hiddenPage.locator('#password').inputValue(), '', '隐藏密码框不得自动填充')
    assert.equal(await hiddenPage.locator('[data-utpm-inline]').count(), 0)

    const updatePreferences = payload => popup.evaluate(async preferences => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: preferences }), payload)
    const browserAction = type => popup.evaluate(async action => chrome.runtime.sendMessage({ source: 'utpm-ui', type: action, payload: {} }), type)
    assert.equal((await updatePreferences({ autoFillOnLoad: false })).ok, true)
    const manualPage = await context.newPage()
    await manualPage.goto(autoUrl + '?manual=1')
    await manualPage.locator('[data-utpm-inline]').waitFor({ state: 'visible' })
    assert.equal(await manualPage.locator('#password').inputValue(), '', '关闭加载填充后必须等待用户主动操作')
    assert.equal((await browserAction('FILL_NEXT_ACCOUNT')).ok, true)
    assert.equal(await manualPage.locator('#password').inputValue(), 'auto-secret-value')
    accounts.push({ id: 'account/cycle', rev: '1-cycle', groupId: 'group/test', title: '循环账号', username: 'cycle@example.com', link: autoUrl, groupPath: ['测试分组'] })
    const firstCycle = await browserAction('FILL_NEXT_ACCOUNT')
    const secondCycle = await browserAction('FILL_NEXT_ACCOUNT')
    assert.equal(firstCycle.result.total, 2)
    assert.equal(secondCycle.result.index, 2, JSON.stringify({ ok: secondCycle.ok, requiresUnlock: secondCycle.result?.requiresUnlock, error: secondCycle.error }))
    assert.equal(await manualPage.locator('#username').inputValue(), 'cycle@example.com', '重复快捷填充应循环切换匹配账号')
    await manualPage.locator('#password').fill('')
    await manualPage.locator('#password').focus()
    await manualPage.waitForTimeout(350)
    await manualPage.keyboard.press('ArrowDown')
    await manualPage.keyboard.press('ArrowDown')
    await manualPage.keyboard.press('Enter')
    await manualPage.waitForFunction(() => Boolean(document.querySelector('#password').value))
    const manualTab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), manualPage.url())
    assert.equal(await popup.evaluate(async tabId => chrome.action.getBadgeText({ tabId }), manualTab.id), '2')
    assert.equal((await updatePreferences({ showInlineMenu: false, showMatchCount: false })).ok, true)
    await manualPage.locator('[data-utpm-inline]').waitFor({ state: 'detached' })
    assert.equal(await popup.evaluate(async tabId => chrome.action.getBadgeText({ tabId }), manualTab.id), '')
    await updatePreferences({ showInlineMenu: true, excludedOrigins: [new URL(autoUrl).origin] })
    await manualPage.locator('#password').fill('fictional-excluded-secret')
    await manualPage.getByRole('button', { name: '登录' }).click()
    await manualPage.waitForTimeout(300)
    assert.equal(await manualPage.locator('[data-utpm-save-prompt]').count(), 0, '停用站点不得再弹保存提示')
    const excludedState = await popup.evaluate(async () => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE' }))
    assert.equal(excludedState.result.pending, null)
    accounts.pop()
    await updatePreferences({ autoFillOnLoad: true, showInlineMenu: true, showMatchCount: true, excludedOrigins: [] })

    await sidepanel.bringToFront()
    await sidepanel.setViewportSize({ width: 320, height: 820 })
    await sidepanel.getByRole('button', { name: '自动填充设置', exact: true }).click()
    await sidepanel.getByRole('switch', { name: '页面加载时自动填充' }).waitFor()
    await sidepanel.waitForTimeout(300)
    assert.equal(await sidepanel.locator('.autofill-settings-body').evaluate(element => element.scrollWidth <= element.clientWidth), true)
    await sidepanel.screenshot({ path: path.join(artifacts, 'autofill-settings-320-dark.png'), fullPage: true })
    await sidepanel.getByRole('button', { name: /^取\s*消$/ }).click()
    await sidepanel.setViewportSize({ width: 480, height: 820 })
    await sidepanel.emulateMedia({ colorScheme: 'light' })
    await sidepanel.reload()
    await sidepanel.getByRole('button', { name: '自动填充设置', exact: true }).click()
    await sidepanel.getByRole('switch', { name: '页面加载时自动填充' }).waitFor()
    await sidepanel.waitForTimeout(300)
    await sidepanel.screenshot({ path: path.join(artifacts, 'autofill-settings-light.png'), fullPage: true })
    await sidepanel.getByRole('button', { name: /^取\s*消$/ }).click()

    await context.route('https://split.example.test/**', route => {
      const usernameStep = new URL(route.request().url()).pathname !== '/password'
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: usernameStep
        ? '<form><input id="username" autocomplete="username"><button type="submit">下一步</button></form><script>document.querySelector("form").addEventListener("submit",event=>{event.preventDefault();location.href="/password"})</script>'
        : '<form><input id="password" type="password" autocomplete="current-password"><button type="submit">登录</button></form><script>document.querySelector("form").addEventListener("submit",event=>event.preventDefault())</script>' })
    })
    accounts.push({ id: 'account/split', rev: '1-split', groupId: 'group/test', title: '分步登录', username: 'split@example.com', link: 'https://split.example.test/username', groupPath: ['测试分组'] })
    const splitPage = await context.newPage()
    await splitPage.goto('https://split.example.test/username')
    await splitPage.waitForFunction(() => document.querySelector('#username').value === 'split@example.com')
    assert.equal(splitPasswordGetCount, 0, '用户名步骤不得读取或下发密码')
    await splitPage.getByRole('button', { name: '下一步' }).click()
    await splitPage.waitForURL('https://split.example.test/password')
    await splitPage.waitForFunction(() => document.querySelector('#password').value === 'secret-value')
    assert.ok(splitPasswordGetCount > 0)
    await splitPage.goto('https://split.example.test/username')
    await splitPage.waitForFunction(() => document.querySelector('#username').value === 'split@example.com')
    await splitPage.locator('#username').fill('different@example.com')
    await splitPage.getByRole('button', { name: '下一步' }).click()
    await splitPage.waitForURL('https://split.example.test/password')
    await splitPage.waitForTimeout(500)
    assert.equal(await splitPage.locator('#password').inputValue(), '', '分步用户名被改动后不得自动填入另一账号密码')

    await context.route('https://shadow.example.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<section id="host"></section><script>setTimeout(()=>{document.querySelector("section").attachShadow({mode:"open"}).innerHTML=\'<form><input id="username" autocomplete="username"><input id="password" type="password" autocomplete="current-password"></form>\'},200)</script>' }))
    accounts.push({ id: 'account/shadow', rev: '1-shadow', groupId: 'group/test', title: 'Shadow 登录', username: 'shadow@example.com', link: 'https://shadow.example.test/', groupPath: ['测试分组'] })
    const shadowPage = await context.newPage()
    await shadowPage.goto('https://shadow.example.test/')
    await shadowPage.locator('#password').waitFor()
    await shadowPage.waitForFunction(() => document.querySelector('section').shadowRoot.querySelector('#password').value === 'secret-value')
    assert.equal(await shadowPage.locator('#username').inputValue(), 'shadow@example.com')

    await context.route('https://registration.example.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<form><input id="old" type="password" autocomplete="current-password"><input id="new" type="password" autocomplete="new-password"><input id="repeat" type="password" autocomplete="new-password"></form>' }))
    const registrationPage = await context.newPage()
    await registrationPage.goto('https://registration.example.test/')
    await registrationPage.locator('#new').focus()
    await updatePreferences({ generator: { length: 24, uppercase: false, lowercase: false, numbers: true, symbols: false, excludeAmbiguous: true } })
    const generated = await browserAction('GENERATE_ON_PAGE')
    assert.equal(generated.ok, true, JSON.stringify(generated))
    assert.match(await registrationPage.locator('#new').inputValue(), /^[2-9]{24}$/)
    assert.equal(await registrationPage.locator('#new').inputValue(), await registrationPage.locator('#repeat').inputValue())
    assert.equal(await registrationPage.locator('#old').inputValue(), '')
    const registrationTab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), registrationPage.url())
    const sendGenerated = payload => popup.evaluate(async request => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GENERATE_ON_PAGE', payload: request }), payload)
    const displayedPassword = 'Fictional9!Provided'
    assert.equal((await sendGenerated({ password: displayedPassword, tabId: registrationTab.id, pageUrl: registrationPage.url() })).ok, true)
    assert.equal(await registrationPage.locator('#new').inputValue(), displayedPassword, '必须填入生成器当前展示的密码')
    assert.equal((await sendGenerated({ password: 'Different9!Provided', tabId: registrationTab.id, pageUrl: registrationPage.url() + '?stale=1' })).ok, false)
    assert.equal(await registrationPage.locator('#new').inputValue(), displayedPassword, '旧网页地址不得授权生成器填充')

    await context.route('https://outer.example.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<iframe src="https://frame.example.test/login"></iframe>' }))
    await context.route('https://frame.example.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: autoForm }))
    accounts.push({ id: 'account/outer', rev: '1-outer', groupId: 'group/test', title: '外层站点', username: 'outer@example.com', link: 'https://outer.example.test/', groupPath: ['测试分组'] })
    const outerPage = await context.newPage()
    await outerPage.goto('https://outer.example.test/')
    await outerPage.frameLocator('iframe').locator('#password').waitFor()
    await outerPage.waitForTimeout(400)
    const outerTab = await popup.evaluate(async url => (await chrome.tabs.query({})).find(tab => tab.url === url), outerPage.url())
    const frameFill = await requestFill({ tabId: outerTab.id, pageUrl: outerPage.url(), accountId: 'account/outer' })
    assert.equal(frameFill.result.requiresConfirmation, true, '父页匹配时也不得把密码直接填入不同来源的 iframe')
    assert.equal(frameFill.result.frameUrl, 'https://frame.example.test/login')
    assert.equal(await outerPage.frameLocator('iframe').locator('#password').inputValue(), '')

    if (process.env.CHECK_LIVE_GEMAI === '1') {
      const gemaiUrl = 'https://api.gemai.cc/sign-in'
      accounts.push({
        id: 'account/gemai', rev: '1-gemai', groupId: 'group/test', title: 'GemAI 临时测试账号',
        username: 'codex-test@example.invalid', link: gemaiUrl, remark: '', favorite: false, groupPath: ['测试分组']
      })
      const livePage = await context.newPage()
      await livePage.goto(gemaiUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await livePage.waitForFunction(() => [...document.querySelectorAll('input[type="password"]')].some(input => input.value === 'codex-test-only-password'), null, { timeout: 20000 })
      assert.equal(await livePage.locator('input[name="username"]').inputValue(), 'codex-test@example.invalid')
      await livePage.waitForFunction(() => {
        const password = document.querySelector('input[type="password"]')?.getBoundingClientRect()
        const picker = document.querySelector('[data-utpm-inline]')?.getBoundingClientRect()
        return password && picker && picker.left >= password.right + 2 &&
          Math.abs(picker.top + picker.height / 2 - password.top - password.height / 2) < 12
      }, null, { timeout: 10000 })
      await livePage.waitForTimeout(1000)
      await livePage.locator('input[type="password"]').focus()
      await livePage.waitForTimeout(250)
      const placement = await livePage.evaluate(() => {
        const compact = rect => ({ x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) })
        return {
          password: compact(document.querySelector('input[type="password"]').getBoundingClientRect()),
          picker: compact(document.querySelector('[data-utpm-inline]').getBoundingClientRect())
        }
      })
      assert.ok(placement.picker.x >= placement.password.x + placement.password.width + 2 &&
        Math.abs(placement.picker.y + placement.picker.height / 2 - placement.password.y - placement.password.height / 2) < 12,
      '网页内账号入口应紧贴 GemAI 密码框')
      const livePicker = await livePage.locator('[data-utpm-inline]').boundingBox()
      const loginButton = await livePage.locator('form button[type="submit"]').boundingBox()
      assert.ok(livePicker.x + livePicker.width <= loginButton.x || livePicker.x >= loginButton.x + loginButton.width ||
        livePicker.y + livePicker.height <= loginButton.y || livePicker.y >= loginButton.y + loginButton.height,
      '网页内账号入口不得遮住 GemAI 登录按钮')
      await livePage.screenshot({ path: path.join(artifacts, 'gemai-live-autofilled.png'), fullPage: false })
      await livePage.close()
      accounts.pop()
      console.log('GemAI 真实登录页使用临时假账号自动填充通过，未提交表单')
    }

    const sidepanelLauncher = await context.newPage()
    await sidepanelLauncher.setViewportSize({ width: 380, height: 700 })
    await sidepanelLauncher.goto(`chrome-extension://${extensionId}/popup.html`)
    await sidepanelLauncher.getByRole('button', { name: '选择密码库打开方式' }).click()
    const sidepanelLauncherClosed = sidepanelLauncher.waitForEvent('close', { timeout: 10000 })
    await sidepanelLauncher.getByRole('menuitem', { name: '在侧边栏打开' }).click()
    await sidepanelLauncherClosed

    await popup.evaluate(async () => chrome.runtime.sendMessage({
      source: 'utpm-ui', type: 'SAVE_PREFERENCES', payload: { autoLockMode: 'immediately' }
    }))
    const windowLauncher = await context.newPage()
    await windowLauncher.setViewportSize({ width: 380, height: 700 })
    await windowLauncher.goto(`chrome-extension://${extensionId}/popup.html`)
    await windowLauncher.getByRole('button', { name: '选择密码库打开方式' }).click()
    await windowLauncher.getByRole('menuitem', { name: '在侧边栏打开' }).waitFor()
    await windowLauncher.screenshot({ path: path.join(artifacts, 'vault-open-menu.png'), animations: 'disabled' })
    const independentWindowPromise = context.waitForEvent('page', page => page.url().startsWith(`chrome-extension://${extensionId}/sidepanel.html`))
    await windowLauncher.getByRole('menuitem', { name: '在独立窗口打开' }).click()
    const independentWindow = await independentWindowPromise
    await independentWindow.getByRole('navigation', { name: '分组筛选' }).waitFor()
    assert.equal(await independentWindow.title(), '墨匣')
    const openedWindowSize = await independentWindow.evaluate(() => ({ width: outerWidth, height: outerHeight }))
    assert.ok(openedWindowSize.width >= 760 && openedWindowSize.height >= 620, '独立密码库窗口没有按可用屏幕大小打开')
    await independentWindow.screenshot({ path: path.join(artifacts, 'independent-window.png'), fullPage: true })
    await independentWindow.close()
    await popup.waitForFunction(async () => {
      const response = await chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'GET_STATE', payload: {} })
      return response.ok && response.result.connection === 'locked'
    })
    console.log(`Chromium 扩展 E2E 通过，扩展 ID：${extensionId}`)
  } finally {
    await context.close()
    fs.rmSync(userDataDir, { recursive: true, force: true })
    await bridge.stop()
    await close(fixtureServer)
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
