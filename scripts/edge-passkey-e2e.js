const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { chromium, expect } = require('@playwright/test')

const root = path.resolve(__dirname, '..')
const extensionPath = path.join(root, 'dist-edge')

const resolveBrowserExecutable = () => {
  if (process.env.UTPM_TEST_BROWSER_EXECUTABLE) return process.env.UTPM_TEST_BROWSER_EXECUTABLE
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ]
  return candidates.find((candidate) => {
    try {
      return Boolean(candidate && fs.existsSync(candidate))
    } catch (_) {
      return false
    }
  })
}

const clickPasskeyControl = async (page, name, role) => {
  const roles = Array.isArray(role) ? role : [role]
  const cdp = await page.context().newCDPSession(page)
  try {
    let target
    let lastNodes = []
    try {
      await expect.poll(async () => {
        const { nodes } = await cdp.send('Accessibility.getFullAXTree')
        lastNodes = nodes
        const dialog = nodes.find((node) => node.role?.value === 'dialog' && node.name?.value === '墨匣通行密钥')
        if (!dialog) return false
        const byId = new Map(nodes.map((node) => [node.nodeId, node]))
        const inside = (node) => {
          for (let parent = byId.get(node.parentId); parent; parent = byId.get(parent.parentId)) {
            if (parent === dialog) return true
          }
          return false
        }
        target = nodes.find((node) => !node.ignored && roles.includes(node.role?.value) && node.name?.value === name && inside(node))
        return Boolean(target?.backendDOMNodeId)
      }, { timeout: 8000 }).toBe(true)
    } catch (err) {
      const summary = lastNodes
        .filter((n) => !n.ignored && (n.role?.value === 'dialog' || n.name?.value || roles.includes(n.role?.value)))
        .map((n) => `${n.role?.value}:${n.name?.value}`)
      throw new Error(`${err.message}\nAX summary: ${JSON.stringify(summary)}`)
    }
    const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: target.backendDOMNodeId })
    await page.mouse.click((model.content[0] + model.content[4]) / 2, (model.content[1] + model.content[5]) / 2)
  } finally {
    await cdp.detach()
  }
}

const fillPasskeyInput = async (page, name, value) => {
  await clickPasskeyControl(page, name, 'textbox')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(value)
}

const run = async () => {
  const html = `<!doctype html><html><body>
    <button id="reg" type="button">注册通行密钥</button>
    <button id="auth" type="button">登录通行密钥</button>
    <pre id="out"></pre>
    <script>
      const b64u = (buf) => {
        const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        let bin = '';
        bytes.forEach((b) => { bin += String.fromCharCode(b); });
        return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
      };
      const challenge = new Uint8Array([1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]);
      document.getElementById('reg').onclick = async () => {
        try {
          const cred = await navigator.credentials.create({
            publicKey: {
              rp: { id: location.hostname, name: 'Fixture RP' },
              user: { id: new Uint8Array([10, 20, 30, 40]), name: 'passkey-user@example.com', displayName: 'Passkey User' },
              challenge,
              pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              extensions: { credProps: true }
            }
          });
          window.__regResult = {
            isInstance: cred instanceof PublicKeyCredential,
            id: cred.id,
            rawId: b64u(cred.rawId),
            publicKey: b64u(cred.response.getPublicKey()),
            alg: cred.response.getPublicKeyAlgorithm(),
            transports: cred.response.getTransports(),
            ext: cred.getClientExtensionResults(),
            clientDataJSON: b64u(cred.response.clientDataJSON)
          };
          document.getElementById('out').textContent = 'REG_OK:' + cred.id;
        } catch (e) {
          document.getElementById('out').textContent = 'REG_ERR:' + e.name + ':' + e.message;
        }
      };
      document.getElementById('auth').onclick = async () => {
        try {
          const assertion = await navigator.credentials.get({
            publicKey: {
              rpId: location.hostname,
              challenge,
              allowCredentials: window.__regResult ? [{ type: 'public-key', id: Uint8Array.from(atob(window.__regResult.rawId.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) }] : []
            }
          });
          window.__authResult = {
            isInstance: assertion instanceof PublicKeyCredential,
            id: assertion.id,
            clientDataJSON: b64u(assertion.response.clientDataJSON),
            authenticatorData: b64u(assertion.response.authenticatorData),
            signature: b64u(assertion.response.signature),
            userHandle: assertion.response.userHandle ? b64u(assertion.response.userHandle) : null
          };
          document.getElementById('out').textContent = 'AUTH_OK:' + assertion.id;
        } catch (e) {
          document.getElementById('out').textContent = 'AUTH_ERR:' + e.name + ':' + e.message;
        }
      };
    </script>
  </body></html>`

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(html)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const testUrl = `http://127.0.0.1:${port}/passkey`

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'utpm-passkey-e2e-'))
  const executablePath = resolveBrowserExecutable()
  const launchOptions = {
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`]
  }
  if (executablePath) launchOptions.executablePath = executablePath
  else launchOptions.channel = 'chromium'

  const context = await chromium.launchPersistentContext(userDataDir, launchOptions)
  try {
    let [sw] = context.serviceWorkers()
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 10000 })
    const extensionId = new URL(sw.url()).host

    const panel = await context.newPage()
    await panel.setViewportSize({ width: 960, height: 820 })
    await panel.goto(`chrome-extension://${extensionId}/sidepanel.html`)
    await panel.getByRole('button', { name: '多端同步中心', exact: true }).click()
    const dialog = panel.getByRole('dialog', { name: '多端同步中心' })
    await dialog.getByRole('radio', { name: '创建新密码库' }).check()
    await dialog.getByLabel('密码库主密码', { exact: true }).fill('fixture-passkey-e2e')
    await dialog.getByLabel('再次输入主密码', { exact: true }).fill('fixture-passkey-e2e')
    await dialog.getByRole('button', { name: '创建本地离线密码库' }).click()
    await dialog.waitFor({ state: 'hidden', timeout: 10000 })
    await panel.getByRole('button', { name: '新增账号' }).waitFor()

    const page = await context.newPage()
    await page.goto(testUrl)
    await page.waitForTimeout(300)

    const uvpaa = await page.evaluate(() => PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    assert.equal(uvpaa, true, '扩展启用时平台认证器可用性应返回 true')

    await page.locator('#reg').click()
    await clickPasskeyControl(page, '保存通行密钥', 'button')
    await page.waitForFunction(() => document.getElementById('out').textContent.startsWith('REG_OK:'), null, { timeout: 10000 })
    const reg = await page.evaluate(() => window.__regResult)
    assert.equal(reg.isInstance, true, '返回值应为 PublicKeyCredential 实例')
    assert.equal(reg.alg, -7)
    assert.deepEqual(reg.ext, { credProps: { rk: true } })

    // Verify account & passkey appear in sidepanel
    await panel.bringToFront()
    await panel.reload()
    await panel.getByRole('button', { name: 'Fixture RP passkey-user@example.com' }).click()
    await panel.getByText('通行密钥 (1)').waitFor()

    // Lock vault, then authenticate via passkey prompt (unlock inline + confirm)
    await panel.getByRole('button', { name: '锁定密码库' }).click()
    await panel.getByRole('heading', { name: '解锁密码库' }).waitFor()

    await page.bringToFront()
    await page.locator('#auth').click()
    await fillPasskeyInput(page, '主密码', 'fixture-passkey-e2e')
    await clickPasskeyControl(page, '解锁并继续', 'button')
    await clickPasskeyControl(page, '确认登录', 'button')
    await page.waitForFunction(() => document.getElementById('out').textContent.startsWith('AUTH_OK:'), null, { timeout: 10000 })
    const auth = await page.evaluate(() => window.__authResult)
    assert.equal(auth.isInstance, true)
    assert.equal(auth.id, reg.id)

    const authData = Buffer.from(auth.authenticatorData, 'base64url')
    const clientDataHash = crypto.createHash('sha256').update(Buffer.from(auth.clientDataJSON, 'base64url')).digest()
    const spkiKey = crypto.createPublicKey({ key: Buffer.from(reg.publicKey, 'base64url'), format: 'der', type: 'spki' })
    const verified = crypto.verify('sha256', Buffer.concat([authData, clientDataHash]), spkiKey, Buffer.from(auth.signature, 'base64url'))
    assert.equal(verified, true, 'Chromium WebAuthn 真实断言签名必须验签通过')

    console.log(`Chromium Passkey E2E 通过，扩展 ID：${extensionId}`)
  } finally {
    await context.close()
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
