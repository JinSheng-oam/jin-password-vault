const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { transformFileSync } = require('@babel/core')
const { JSDOM } = require('jsdom')
const nodeCrypto = require('node:crypto')
const nodeBridge = require('../public/edge-bridge.js')

const root = path.resolve(__dirname, '..')

const loadSourceModule = relativePath => {
  const filename = path.join(root, relativePath)
  const transformed = transformFileSync(filename, {
    presets: [['@babel/preset-env', { targets: { node: '22' }, modules: 'commonjs' }], '@babel/preset-react']
  }).code
  const module = { exports: {} }
  const localRequire = request => request.startsWith('.')
    ? require(path.resolve(path.dirname(filename), request))
    : require(request)
  new Function('module', 'exports', 'require', '__filename', '__dirname', transformed)(module, module.exports, localRequire, filename, path.dirname(filename))
  return module.exports
}

const withDom = (html, callback) => {
  const dom = new JSDOM(html, { url: 'https://login.example.com/' })
  const previous = {
    document: global.document,
    HTMLInputElement: global.HTMLInputElement,
    Node: global.Node,
    Event: global.Event
  }
  global.document = dom.window.document
  global.HTMLInputElement = dom.window.HTMLInputElement
  global.Node = dom.window.Node
  global.Event = dom.window.Event
  try {
    return callback(dom.window.document)
  } finally {
    global.document = previous.document
    global.HTMLInputElement = previous.HTMLInputElement
    global.Node = previous.Node
    global.Event = previous.Event
    dom.window.close()
  }
}

test('credential copy fetches on demand, rejects locked access, and releases password after clipboard failure', async t => {
  const previousChrome = global.chrome
  const previousNavigator = Object.getOwnPropertyDescriptor(global, 'navigator')
  let locked = false
  let clipboardFails = false
  let copied = ''
  let requested = 0
  let marked = 0
  let record
  global.chrome = { runtime: { sendMessage: async message => {
    requested++
    if (message.payload.method === 'accounts.markUsed') {
      marked++
      return { ok: true, result: {} }
    }
    assert.equal(message.payload.method, 'accounts.get')
    if (locked) return { ok: false, error: { message: '密码库已锁定' } }
    const includePassword = message.payload.params.includePassword !== false
    record = includePassword ? { id: 'test', rev: '1', username: 'test-user', password: 'test-secret' } : { id: 'test', rev: '1', username: 'test-user' }
    return { ok: true, result: record }
  } } }
  Object.defineProperty(global, 'navigator', { configurable: true, value: { clipboard: { writeText: async value => {
    if (clipboardFails) throw new Error('剪贴板不可用')
    copied = value
  } } } })
  try {
    const { copyAccountField, cancelScheduledClipboardClear } = loadSourceModule('edge-extension/src/ui-api.js')
    t.after(cancelScheduledClipboardClear)
    assert.equal(requested, 0)
    await copyAccountField('test', 'password')
    assert.equal(copied, 'test-secret')
    assert.equal(record.password, '')
    assert.equal(marked, 1)
    await copyAccountField('test', 'username')
    assert.equal(copied, 'test-user')
    assert.equal(record.password, undefined)
    assert.equal(marked, 2)
    clipboardFails = true
    await assert.rejects(copyAccountField('test', 'password'), /剪贴板不可用/)
    assert.equal(record.password, '')
    assert.equal(marked, 2)
    locked = true
    await assert.rejects(copyAccountField('test', 'password'), /密码库已锁定/)
    assert.equal(copied, 'test-user')
    assert.equal(marked, 2)
    await assert.rejects(copyAccountField('test', 'remark'), /不支持/)
  } finally {
    if (previousChrome === undefined) delete global.chrome
    else global.chrome = previousChrome
    if (previousNavigator) Object.defineProperty(global, 'navigator', previousNavigator)
    else delete global.navigator
  }
})

test('site matching respects origins and public suffix boundaries', () => {
  const { rankAccountForUrl, sortAccountsForUrl } = loadSourceModule('edge-extension/src/matching.js')
  assert.equal(rankAccountForUrl({ link: 'https://login.example.com/path' }, 'https://login.example.com/auth'), 3)
  assert.equal(rankAccountForUrl({ link: 'https://login.example.com' }, 'https://www.example.com'), 1)
  assert.equal(rankAccountForUrl({ link: 'https://alice.github.io' }, 'https://bob.github.io'), 0)
  assert.equal(rankAccountForUrl({ link: 'https://shop.example.co.uk' }, 'https://id.example.co.uk'), 1)
  for (const templateType of ['card', 'note', 'future', '', null]) {
    assert.equal(rankAccountForUrl({ templateType, link: 'https://login.example.com' }, 'https://login.example.com'), 0)
    assert.deepEqual(sortAccountsForUrl([{ templateType, title: 'sensitive', link: 'https://login.example.com' }], 'https://login.example.com'), [])
  }
  assert.deepEqual(sortAccountsForUrl([
    { id: 'domain', title: 'B', link: 'https://www.example.com' },
    { id: 'origin', title: 'A', link: 'https://login.example.com' }
  ], 'https://login.example.com/signin').map(item => item.id), ['origin', 'domain'])
})

test('browser and uTools bridge envelopes are interoperable', async () => {
  if (!global.crypto) global.crypto = nodeCrypto.webcrypto
  const browserBridge = loadSourceModule('edge-extension/src/bridge-client.js')
  const secret = '3'.repeat(64)
  const browserEnvelope = await browserBridge.sealEnvelope(secret, { method: 'session.status', params: {} }, 'browser-request')
  assert.deepEqual(nodeBridge.openEnvelope(secret, browserEnvelope), { method: 'session.status', params: {} })

  const nodeEnvelope = nodeBridge.sealEnvelope(secret, { ok: true, result: { unlocked: true } }, { requestId: 'node-response' })
  assert.deepEqual(await browserBridge.openEnvelope(secret, nodeEnvelope), { ok: true, result: { unlocked: true } })
})

test('content core detects, fills, and captures standard login forms', () => {
  const core = loadSourceModule('edge-extension/src/content-core.js')
  withDom('<form><input id="user" autocomplete="username"><input id="pass" type="password" autocomplete="current-password"></form>', document => {
    const fields = core.findLoginFields(document)
    assert.equal(fields.username.id, 'user')
    assert.equal(fields.password.id, 'pass')
    let inputEvents = 0
    fields.password.addEventListener('input', () => inputEvents++)
    const result = core.fillCredential({ username: 'person@example.com', password: 'secret-value' }, document)
    assert.equal(result.usernameFilled, true)
    assert.equal(fields.username.value, 'person@example.com')
    assert.equal(fields.password.value, 'secret-value')
    assert.equal(inputEvents, 1)
    assert.deepEqual(core.extractCaptureDraft(document), { username: 'person@example.com', password: 'secret-value' })
  })
})

test('content core handles dynamic fields and refuses ambiguous password forms', () => {
  const core = loadSourceModule('edge-extension/src/content-core.js')
  withDom('<main id="root"></main>', document => {
    assert.equal(core.findLoginFields(document).password, null)
    document.getElementById('root').innerHTML = '<form><input type="email"><input type="password"><input type="password"></form>'
    const fields = core.findLoginFields(document)
    fields.username.value = 'dynamic@example.com'
    fields.password.value = 'ambiguous'
    assert.equal(core.extractCaptureDraft(document), null)
    fields.password.autocomplete = 'new-password'
    assert.deepEqual(core.extractCaptureDraft(document), { username: 'dynamic@example.com', password: 'ambiguous' })
  })
})

test('save prompt isolates controls, treats site text as text, and rejects synthetic confirmation', () => {
  const { createSavePrompt } = loadSourceModule('edge-extension/src/save-prompt.js')
  withDom('<main>Login</main>', document => {
    let shadow
    let requests = 0
    const originalAttach = document.defaultView.Element.prototype.attachShadow
    document.defaultView.Element.prototype.attachShadow = function (options) {
      shadow = originalAttach.call(this, options)
      return shadow
    }
    const prompt = createSavePrompt(() => { requests++ })
    const pending = {
      captureId: 'capture-test', origin: 'https://login.example.com',
      username: '<img src=x onerror=alert(1)>', mode: 'create', connection: 'unlocked',
      groups: [{ id: 'group/test', name: '个人账号' }]
    }
    prompt.show(pending)
    const host = document.querySelector('[data-utpm-save-prompt]')
    assert.equal(host.shadowRoot, null, '网页不得访问保存控件所在的 shadow tree')
    assert.equal(shadow.querySelector('img'), null, '账号信息必须按纯文本呈现')
    assert.equal(shadow.querySelector('#utpm-save-username').value, pending.username)
    assert.equal(shadow.querySelector('select'), null)
    const groupTrigger = shadow.querySelector('#utpm-save-group')
    groupTrigger.click()
    assert.equal(groupTrigger.getAttribute('aria-expanded'), 'true')
    shadow.querySelector('.group-options button:last-child').click()
    assert.equal(groupTrigger.getAttribute('aria-expanded'), 'false')
    assert.equal(shadow.querySelector('#utpm-new-group-name').hidden, false)
    shadow.querySelector('button.primary').click()
    shadow.querySelector('.actions button:first-child').click()
    assert.equal(requests, 0, '网页合成事件不得授权保存或忽略')
    prompt.show({ ...pending, connection: 'locked', groups: [] })
    assert.equal(shadow.querySelector('button.primary').disabled, true)
    assert.match(shadow.querySelector('.status').textContent, /解锁/)
    prompt.show({ ...pending, groups: [] })
    assert.equal(shadow.querySelector('button.primary').disabled, true)
    assert.match(shadow.querySelector('label[for="utpm-new-group-name"]').textContent, /新建分组/)
    const emptyGroupInput = shadow.querySelector('#utpm-new-group-name')
    assert.ok(emptyGroupInput, '无已有分组时应直接提供新分组输入框')
    emptyGroupInput.value = '新创建的分组'
    emptyGroupInput.dispatchEvent(new document.defaultView.Event('input'))
    assert.equal(shadow.querySelector('button.primary').disabled, false, '录入新分组名称后应允许保存')
    prompt.hide()
    assert.equal(document.querySelector('[data-utpm-save-prompt]'), null)
  })
})

test('autofill detects split logins, open shadow roots, hidden decoys, and separate forms', () => {
  const core = loadSourceModule('edge-extension/src/content-core.js')
  withDom('<form><input id="username" autocomplete="username"><button>下一步</button></form>', document => {
    const result = core.fillCredential({ username: 'split@example.com' })
    assert.equal(result.usernameOnly, true)
    assert.equal(result.passwordFilled, false)
    assert.equal(document.querySelector('#username').value, 'split@example.com')
  })
  withDom('<input type="password" style="display:none"><section id="component"></section><form><input id="other" type="password"></form>', document => {
    const shadow = document.querySelector('#component').attachShadow({ mode: 'open' })
    shadow.innerHTML = '<form><input id="user" autocomplete="username"><input id="password" type="password" autocomplete="current-password"></form>'
    const fields = core.findLoginFields(document)
    assert.equal(fields.password, shadow.querySelector('#password'))
    assert.equal(fields.passwordCount, 1, '不同表单的密码框不应相加导致登录表单被判为改密表单')
    core.fillCredential({ username: 'shadow@example.com', password: 'fictional-shadow-secret' })
    assert.equal(shadow.querySelector('#password').value, 'fictional-shadow-secret')
    assert.equal(document.querySelector('#other').value, '')
  })
  withDom('<form><input id="old" type="password" autocomplete="current-password"><input id="new" type="password" autocomplete="new-password"><input id="repeat" type="password" autocomplete="new-password"></form>', document => {
    document.querySelector('#new').focus()
    core.fillGeneratedPassword('fictional-generated-secret')
    assert.equal(document.querySelector('#old').value, '', '生成密码不得覆盖旧密码框')
    assert.equal(document.querySelector('#new').value, 'fictional-generated-secret')
    assert.equal(document.querySelector('#repeat').value, 'fictional-generated-secret')
    assert.equal(core.extractCaptureDraft(document).password, 'fictional-generated-secret', '改密表单必须捕获新密码')
    document.querySelector('#repeat').value = 'different-fictional-secret'
    assert.equal(core.extractCaptureDraft(document), null, '两次新密码不一致时不得提示保存错误密码')
  })
})

test('preferences and generators validate character classes, URL origins, and matching modes', () => {
  const { normalizePreferences, isExcludedSite } = loadSourceModule('edge-extension/src/preferences.js')
  const { generatePassword } = loadSourceModule('edge-extension/src/ui-api.js')
  const { matchesDetection } = loadSourceModule('edge-extension/src/matching.js')
  const preferences = normalizePreferences({ excludedOrigins: ['https://example.com/path', 'https://example.com/', 'javascript:alert(1)', 'https://user:pass@example.test/'], generator: { length: 24, uppercase: false, lowercase: false, symbols: false, excludeAmbiguous: true } })
  assert.deepEqual(preferences.excludedOrigins, ['https://example.com'])
  assert.equal(isExcludedSite(preferences, 'https://example.com/login'), true)
  assert.equal(isExcludedSite(preferences, 'https://child.example.com/login'), false)
  const password = generatePassword(preferences.generator)
  assert.match(password, /^[2-9]{24}$/)
  assert.throws(() => generatePassword({ uppercase: false, lowercase: false, numbers: false, symbols: false }), /至少选择/)
  assert.throws(() => normalizePreferences({ generator: { uppercase: false, lowercase: false, numbers: false, symbols: false } }), /至少选择/)
  assert.equal(generatePassword(20).length, 20)
  const account = { link: 'https://login.example.com/signin' }
  assert.equal(matchesDetection(account, 'https://other.example.com/', 'domain'), true)
  assert.equal(matchesDetection(account, 'http://login.example.com/', 'host'), true)
  assert.equal(matchesDetection(account, 'http://login.example.com/', 'origin'), false)
  assert.equal(matchesDetection(account, 'https://login.example.com/different', 'exact'), false)
  const multi = {
    uris: [
      { uri: 'https://ignored.example.com/login', match: 'never' },
      { uri: '^https://app\\.example\\.com/v\\d+/auth$', match: 'regex' },
      { uri: 'https://sso.example.org/callback', match: 'host' }
    ]
  }
  assert.equal(matchesDetection(multi, 'https://ignored.example.com/login'), false)
  assert.equal(matchesDetection(multi, 'https://app.example.com/v2/auth'), true)
  assert.equal(matchesDetection(multi, 'https://app.example.com/other'), false)
  assert.equal(matchesDetection(multi, 'https://sso.example.org/other'), true)
})

test('inline choice opens on focus and explains missing matches without hiding the entry', () => {
  const { createInlinePicker } = loadSourceModule('edge-extension/src/inline-picker.js')
  withDom('<input id="login">', document => {
    const previousWindow = global.window
    const previousAbort = global.AbortController
    global.window = document.defaultView
    global.AbortController = document.defaultView.AbortController
    const attach = document.defaultView.Element.prototype.attachShadow
    let shadow
    document.defaultView.Element.prototype.attachShadow = function (options) { shadow = attach.call(this, options); return shadow }
    document.elementFromPoint = () => document.body
    const field = document.querySelector('input')
    field.getBoundingClientRect = () => ({ left: 8, right: 248, top: 80, bottom: 112, width: 240, height: 32 })
    let selected = 0
    const picker = createInlinePicker(() => { selected++ })
    try {
      picker.show([{ id: 'fixture', title: '虚构账号', username: 'fixture@example.invalid' }], field, 'form', { state: 'ready' }, true)
      assert.equal(shadow.querySelector('.menu').hidden, false)
      assert.equal(document.querySelector('[data-utpm-inline]').style.getPropertyPriority('left'), 'important')
      shadow.querySelector('.item').click()
      assert.equal(selected, 0, '网页合成点击不得触发账号填充')
      picker.show([], field, 'form', { state: 'no-match', message: '请核对登录地址', origin: 'https://login.example.com' }, true)
      assert.ok(document.querySelector('[data-utpm-inline]'), '零匹配也应保留可解释的入口')
      assert.match(shadow.querySelector('.empty').textContent, /核对登录地址/)
    } finally {
      picker.hide()
      global.window = previousWindow
      global.AbortController = previousAbort
    }
  })
})

test('sortAccountList uses numeric zh-Hans-CN collator and preserves original array', () => {
  const { sortAccountList } = loadSourceModule('edge-extension/src/ui/vaultPresentation.js')
  const items = [
    { id: '1', title: 'Server 10', favorite: false, lastUsedAt: 100, groupPath: ['运维', '生产'] },
    { id: '2', title: 'Server 2', favorite: true, lastUsedAt: 300, groupPath: ['工作', '常用'] },
    { id: '3', title: 'Beta', favorite: true, lastUsedAt: 200, groupPath: ['工作', '办公'] }
  ]
  assert.deepEqual(sortAccountList(items, 'title').map((x) => x.id), ['3', '2', '1'])
  assert.deepEqual(sortAccountList(items, 'recent').map((x) => x.id), ['2', '3', '1'])
  assert.deepEqual(sortAccountList(items, 'favorite').map((x) => x.id), ['3', '2', '1'])
  assert.deepEqual(sortAccountList(items, 'group').map((x) => x.id), ['3', '2', '1'])
  assert.deepEqual(items.map((x) => x.id), ['1', '2', '3'], '排序不得原地修改输入数组')
})

test('content script recognizes standalone 2FA TOTP fields and fills verification code', () => {
  const { findLoginFields, fillTotpCode } = loadSourceModule('edge-extension/src/content-core.js')
  withDom('<form><input id="totp_code" name="totp" autocomplete="one-time-code" inputmode="numeric"><button type="submit">Verify</button></form>', document => {
    const input = document.querySelector('#totp_code')
    const fields = findLoginFields(document, input)
    assert.equal(fields.totpOnly, true)
    assert.equal(fields.totp, input)
    assert.equal(fields.password, null)
    const result = fillTotpCode('654321', document, input)
    assert.equal(result.totpFilled, true)
    assert.equal(input.value, '654321')
  })
  withDom('<form><input id="img-captcha" name="captcha_code" type="text"></form>', document => {
    const fields = findLoginFields(document)
    assert.equal(fields.totpOnly, false)
  })
})

test('extension clipboard auto-clear removes only untouched copied secret', async t => {
  const { copySensitiveText, clearClipboardIfMatchesDigest, cancelScheduledClipboardClear } = loadSourceModule('edge-extension/src/ui-api.js')
  t.after(cancelScheduledClipboardClear)
  let board = ''
  const clipboardApi = {
    writeText: async (text) => { board = text },
    readText: async () => board
  }
  const { delayMs } = await copySensitiveText('fictional-ext-secret-88', 50, {
    clipboardApi,
    scheduleNotify: null
  })
  assert.equal(board, 'fictional-ext-secret-88')
  assert.equal(delayMs, 50)
  await new Promise((resolve) => setTimeout(resolve, 90))
  assert.equal(board, '', '定时清理应在未被覆盖时清空剪贴板')

  await copySensitiveText('fictional-ext-secret-99', 60000, { clipboardApi, scheduleNotify: null })
  const crypto = require('node:crypto')
  const digest = crypto.createHash('sha256').update('fictional-ext-secret-99').digest('hex')
  board = 'user-copied-other-text'
  const wiped = await clearClipboardIfMatchesDigest(digest, clipboardApi)
  assert.equal(wiped, false)
  assert.equal(board, 'user-copied-other-text', '用户覆盖剪贴板后不得误删内容')
})
