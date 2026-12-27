const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { X509Certificate, scryptSync } = require('node:crypto')
const { once } = require('node:events')
const { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { chromium, _electron } = require('@playwright/test')
const { resolveBrowserExecutable } = require('./fixtures/ui-test-helpers')
const { createVaultServer } = require('../server/http.cjs')
const { createDesktopSync } = require('../public/mobile-sync')

function createCertificate (directory) {
  const key = join(directory, 'tls.key')
  const cert = join(directory, 'tls.crt')
  const args = ['req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert]
  let executable = 'openssl'
  if (process.platform === 'win32') {
    const git = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
    const bundled = resolve(git, '../../../usr/bin/openssl.exe')
    if (existsSync(bundled)) executable = bundled
  }
  execFileSync(executable, args, { stdio: 'ignore' })
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

async function checkVaultStorageUpgrade (page) {
  const source = readFileSync(resolve(__dirname, '../edge-extension/src/background/vault-storage.js'), 'utf8')
    .replace('export function', 'function')
  await page.evaluate(`(async () => {
    ${source}
    const legacy = { ciphertext: 'fixture-legacy-vault' }
    const values = { standaloneVault: legacy }
    const local = {
      get: async key => ({ [key]: values[key] }),
      remove: async key => { delete values[key] }
    }
    const storage = createVaultStorage(local)
    if (!(await storage.exists()) || (await storage.get('standaloneVault')).standaloneVault.ciphertext !== legacy.ciphertext) throw new Error('Legacy vault was not migrated')
    if (values.standaloneVault) throw new Error('Legacy copy was not removed after commit')
    const large = { ciphertext: 'x'.repeat(11 * 1024 * 1024) }
    await storage.set({ standaloneVault: large })
    const restarted = createVaultStorage(local)
    if ((await restarted.get('standaloneVault')).standaloneVault.ciphertext !== large.ciphertext) throw new Error('Large vault did not survive reopening')
    await restarted.remove('standaloneVault')
    values.standaloneVault = legacy
    if (await createVaultStorage(local).exists()) throw new Error('A deleted vault must not be restored from a legacy copy')
  })()`)
}

async function listen (server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

async function checkWindows (directory, origin, password, master) {
  const appData = join(directory, 'electron-appdata')
  const bootstrap = join(directory, 'electron-test.cjs')
  const certificate = join(directory, 'tls.crt')
  const main = resolve(__dirname, '../windows-build/main.cjs')
  mkdirSync(appData)
  writeFileSync(bootstrap, `const {app} = require('electron'); app.setPath('appData', ${JSON.stringify(appData)}); require(${JSON.stringify(main)});`)
  const executablePath = process.env.MOXIA_TEST_ELECTRON_PATH || require('electron')
  const app = await _electron.launch({ executablePath, args: [bootstrap], env: { ...process.env, LOCALAPPDATA: appData, NODE_EXTRA_CA_CERTS: certificate } })
  try {
    const window = await app.firstWindow()
    await window.getByRole('button', { name: '使用自建服务器' }).click()
    const form = window.getByRole('dialog', { name: '自建服务器' })
    await form.getByLabel('服务器地址', { exact: true }).fill(origin)
    await form.getByLabel('服务器账号', { exact: true }).fill('fixture-user')
    await form.getByLabel('服务器登录密码', { exact: true }).fill(password)
    await form.getByLabel('密码库主密码', { exact: true }).fill(master)
    await form.getByRole('button', { name: /确认连接/ }).click()
    await window.getByText('自建端到端测试条目', { exact: true }).first().waitFor()
    const secretStore = JSON.parse(readFileSync(join(appData, '墨匣-dev', 'vault.dat'), 'utf8'))
    assert.equal(secretStore.osEncrypted, true)
    assert.equal(secretStore.credentialsBundled, true)
    assert.equal(typeof secretStore.data, 'string')
    assert.ok(!existsSync(join(appData, '墨匣-dev', 'webdav-credentials.dat')))
  } finally { await app.close() }
}

async function run () {
  const directory = mkdtempSync(join(tmpdir(), 'moxia-browser-test-'))
  const contexts = []
  let proxy; let server; let desktop
  try {
    const tls = createCertificate(directory)
    const spki = require('node:crypto').createHash('sha256').update(new X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
    let port
    proxy = https.createServer(tls, (req, res) => {
      const upstream = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers }, response => {
        res.writeHead(response.statusCode, response.headers); response.pipe(res)
      })
      upstream.on('error', () => { res.statusCode = 502; res.end() })
      req.pipe(upstream)
    })
    const origin = `https://127.0.0.1:${await listen(proxy)}`
    const service = createVaultServer({ filename: ':memory:', origin })
    server = service.server
    port = await listen(server)
    const adminPassword = 'synthetic-admin-passphrase'
    const userPassword = 'synthetic-server-passphrase'
    const master = 'synthetic-vault-passphrase'
    await service.store.createAccount('fixture-admin', 'admin', adminPassword, { onlyFirst: true })
    const extension = resolve(__dirname, '../dist-edge')
    const profile = join(directory, 'chrome')
    mkdirSync(profile)
    const executablePath = resolveBrowserExecutable()
    const browserOptions = {
      headless: true,
      ...(executablePath ? { executablePath } : { channel: 'chromium' }),
      args: [`--ignore-certificate-errors-spki-list=${spki}`]
    }
    const adminContext = await chromium.launchPersistentContext(join(directory, 'admin-chrome'), browserOptions)
    contexts.push(adminContext)
    const context = await chromium.launchPersistentContext(profile, {
      ...browserOptions,
      args: [...browserOptions.args, `--load-extension=${extension}`, `--disable-extensions-except=${extension}`]
    })
    contexts.push(context)
    const admin = await adminContext.newPage()
    await admin.goto(origin + '/admin')
    await checkVaultStorageUpgrade(admin)
    await admin.getByLabel('管理员账号').fill('fixture-admin')
    await admin.getByLabel('登录密码', { exact: true }).fill(adminPassword)
    await admin.getByRole('button', { name: '登录', exact: true }).click()
    await admin.getByLabel('用户账号').fill('fixture-user')
    await admin.getByRole('button', { name: '创建用户' }).click()
    const passwordBox = admin.getByRole('textbox', { name: '一次性登录密码' })
    await passwordBox.waitFor({ state: 'visible' })
    const temporary = await passwordBox.inputValue()
    assert.ok(temporary)

    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
    const page = await context.newPage()
    await page.setViewportSize({ width: 390, height: 820 })
    await page.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel.html`)
    await page.getByRole('button', { name: '多端同步中心', exact: true }).click()
    await page.getByRole('button', { name: '使用自建服务器' }).click()
    const settings = page.getByRole('dialog', { name: '自建服务器', exact: true })
    await settings.getByText('在服务器创建新库', { exact: true }).click()
    assert.ok(await settings.getByRole('radio', { name: '在服务器创建新库' }).isChecked())
    await settings.getByLabel('服务器地址', { exact: true }).fill(origin)
    await settings.getByLabel('服务器账号', { exact: true }).fill('fixture-user')
    await settings.getByLabel('服务器登录密码', { exact: true }).fill(temporary)
    await settings.getByLabel('密码库主密码', { exact: true }).fill(master)
    await settings.getByLabel('确认主密码', { exact: true }).fill(master)
    await settings.getByRole('button', { name: '创建密码库', exact: true }).click()
    await settings.getByLabel('新登录密码', { exact: true }).fill(userPassword)
    await settings.getByRole('button', { name: '创建密码库', exact: true }).click()
    await settings.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '新增账号' }).click()
    await page.getByLabel('标题', { exact: true }).fill('自建端到端测试条目')
    await page.getByLabel('密码', { exact: true }).fill('synthetic-entry-password')
    await page.getByRole('button', { name: '创建条目' }).click()
    await page.getByText(/^已保存到本机/).waitFor()
    await page.getByRole('button', { name: '多端同步中心', exact: true }).click()
    const sync = page.getByRole('dialog', { name: '多端同步中心' })
    const syncResponse = page.getByText(/^(本机同步完成|本机修改已同步到)/)
    await sync.getByRole('button', { name: '立即同步' }).click()
    await syncResponse.waitFor()

    // Use the same CA only in this test process for the actual uTools HTTPS adapter.
    https.globalAgent.options.ca = tls.cert
    const docs = new Map(); const saved = new Map(); let key; let config; let hash
    const db = {
      get: id => docs.get(id), allDocs: () => [...docs.values()],
      put: doc => { docs.set(doc._id, doc); return { ok: true } },
      remove: doc => { docs.delete(doc._id); return { ok: true } }
    }
    desktop = createDesktopSync({ db, settings: { getItem: name => saved.get(name), setItem: (name, value) => saved.set(name, value) },
      getKey: () => key, getConfig: () => config, getHash: () => hash,
      adoptCredentials: next => { key = next.keyIV; config = { salt: next.salt }; hash = next.passwordHash } })
    await desktop.connectExisting({ provider: 'selfhost', url: origin, username: 'fixture-user', password: userPassword, masterPassword: master, confirmed: true })
    const entry = db.allDocs().find(doc => doc._id.startsWith('account/'))
    assert.ok(entry)
    assert.match(entry.password, /^v2:/)
    assert.equal(key.keyV2, scryptSync(master, Buffer.from(config.salt, 'hex'), 32).toString('hex'))
    assert.equal(desktop.db.put({ _id: 'group/fixture-utools', name: 'uTools 跨端同步分组', parentId: '' }).ok, true)
    assert.ok(desktop.getStatus().pending > 0)
    const pushed = await desktop.sync()
    assert.equal(pushed.pending, 0)
    const pulled = await page.evaluate(async () => {
      const call = method => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'VAULT_RPC', payload: { method } })
      return { sync: await call('sync.run'), groups: await call('groups.list') }
    })
    assert.equal(pulled.sync.ok, true, pulled.sync.error?.message)
    assert.ok(pulled.groups.result.some(group => group.id === 'group/fixture-utools'))

    await admin.reload()
    await admin.getByRole('button', { name: '设备', exact: true }).click()
    await admin.getByRole('heading', { name: 'fixture-user 的设备会话' }).waitFor()
    assert.equal(await admin.getByRole('button', { name: '撤销', exact: true }).count(), 2)
    assert.ok(service.store.hasManifest(service.store.findAccount('fixture-user', 'user').id))
    desktop.stop()
    const pulledRemote = await page.evaluate(async () => {
      const call = (method, params) => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'VAULT_RPC', payload: { method, params } })
      await call('groups.create', { name: '自建端后增分组' })
      return call('sync.run')
    })
    assert.equal(pulledRemote.ok, true, pulledRemote.error?.message)
    const recoveredDocs = new Map([...docs.entries(), ['group/selfhost-local-only', { _id: 'group/selfhost-local-only', name: '自建断线前本地新增分组', parentId: '' }]])
    const recoveredDb = {
      get: id => recoveredDocs.get(id), allDocs: () => [...recoveredDocs.values()],
      put: doc => { recoveredDocs.set(doc._id, doc); return { ok: true } },
      remove: doc => { recoveredDocs.delete(doc._id); return { ok: true } }
    }
    const recoveredSaved = new Map()
    const desktopRecovered = createDesktopSync({ db: recoveredDb, settings: { getItem: name => recoveredSaved.get(name), setItem: (name, value) => recoveredSaved.set(name, value) },
      getKey: () => key, getConfig: () => config, getHash: () => hash })
    try {
      await desktopRecovered.configureSelfhost({ provider: 'selfhost', url: origin, username: 'fixture-user', password: userPassword, masterPassword: master, create: false, seed: false })
      assert.ok(recoveredDb.allDocs().some(doc => doc.name === '自建端后增分组'))
      assert.ok(recoveredDb.get('group/selfhost-local-only'))
      await desktopRecovered.sync()
      const syncedBack = await page.evaluate(async () => {
        const call = method => chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'VAULT_RPC', payload: { method } })
        await call('sync.run')
        return call('groups.list')
      })
      assert.ok(syncedBack.result.some(group => group.id === 'group/selfhost-local-only'))
    } finally { desktopRecovered.stop() }
    if (process.platform === 'win32' && process.env.MOXIA_TEST_WINDOWS === '1') await checkWindows(directory, origin, userPassword, master)

    await admin.setViewportSize({ width: 360, height: 780 })
    assert.equal(await admin.evaluate(() => document.documentElement.scrollWidth), 360)
    await admin.getByRole('button', { name: '停用', exact: true }).click()
    const confirmation = admin.getByRole('dialog', { name: '停用用户' })
    await confirmation.waitFor()
    await admin.keyboard.press('Escape')
    await confirmation.waitFor({ state: 'hidden' })
    await admin.getByText('已启用', { exact: true }).waitFor()
    await admin.getByRole('button', { name: '停用', exact: true }).click()
    await confirmation.getByRole('button', { name: '停用用户' }).click()
    await admin.getByText('已停用', { exact: true }).waitFor()
    await admin.getByRole('button', { name: '恢复', exact: true }).click()
    await admin.getByText('已启用', { exact: true }).waitFor()
    await admin.getByRole('button', { name: '设备', exact: true }).click()
    await admin.getByText('暂无活动会话', { exact: true }).waitFor()
    console.log('Self-hosted browser acceptance passed (admin, Chromium extension, uTools HTTPS sync).')
  } finally {
    desktop?.stop()
    for (const context of contexts) await context.close()
    if (proxy?.listening) await new Promise(resolve => proxy.close(resolve))
    if (server?.listening) await new Promise(resolve => server.close(resolve))
    rmSync(directory, { recursive: true, force: true })
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
