'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtemp, readFile, rm, rmdir, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { selectUpdate, checkRelease } = require('../public/release-update')
const { downloadInstaller, registerUpdates } = require('../windows/main/update')

const base = 'https://github.com/JinSheng-oam/jin-password-vault/releases'
const version = '2.10.0'
const name = 'password-vault-windows-v' + version + '-x64.exe'
const bytes = Buffer.from('test update bytes')
const sha256 = createHash('sha256').update(bytes).digest('hex')
const artifact = {
  name, state: 'uploaded', size: bytes.length, digest: 'sha256:' + sha256,
  browser_download_url: base + '/download/v' + version + '/' + name
}
const release = { tag_name: 'v' + version, assets: [artifact] }

test('selects only newer stable downloads from the official release with exact artifact and SHA-256', async () => {
  const result = selectUpdate(release, '2.9.1', 'windows')
  assert.equal(result.status, 'available')
  assert.equal(result.version, version)
  assert.equal(result.sha256, sha256)
  assert.equal(selectUpdate(release, '2.10.1', 'windows').status, 'current')
  assert.equal(selectUpdate(release, '2.4.3-preview', 'windows').status, 'unsupported')
  assert.equal(selectUpdate(release, '2.9.1', 'android').status, 'missing')
  assert.equal(selectUpdate({...release, assets: [{...artifact, digest: null}]}, '2.9.1', 'windows').status, 'missing')
  assert.equal(selectUpdate({...release, assets: [{...artifact, browser_download_url: 'https://sample.invalid/installer.exe'}]}, '2.9.1', 'windows').status, 'missing')
  assert.throws(() => selectUpdate({...release, prerelease: true}, '2.9.1', 'windows'))
  assert.equal(selectUpdate(release, '2.9.1', 'server').page, base + '/tag/v' + version)
  await assert.rejects(checkRelease('2.9.1', 'windows', async () => new Response('', {status: 429})), /限制了查询频率/)
})

test('Windows rejects changed or truncated downloads and only promotes a verified installer', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'moxia-update-test-'))
  t.after(async () => {
    await rm(join(folder, 'installer.exe'), { force: true })
    await rm(join(folder, 'installer.part'), { force: true })
    await rmdir(folder)
  })
  const update = selectUpdate(release, '2.9.1', 'windows')
  const request = body => async () => new Response(body)
  let progress
  const file = await downloadInstaller(update, folder, percent => { progress = percent }, request(bytes))
  assert.equal(progress, 100)
  assert.deepEqual(await readFile(file), bytes)
  await assert.rejects(downloadInstaller(update, folder, () => {}, request(bytes.subarray(1))), /安装包校验失败/)
  const tampered = Buffer.from(bytes)
  tampered[0] ^= 1
  await assert.rejects(downloadInstaller(update, folder, () => {}, request(tampered)), /安装包校验失败/)
  assert.deepEqual(await readFile(file), bytes)
  let hops = 0
  await assert.rejects(downloadInstaller(update, folder, () => {}, async () => {
    hops++
    return Response.redirect('https://sample.invalid/installer.exe')
  }), /更新下载地址异常/)
  assert.equal(hops, 1)
  await assert.rejects(readFile(join(folder, 'installer.part')), { code: 'ENOENT' })
})

test('Windows download leaves the app running until explicit install and rechecks the saved file', {skip: process.arch !== 'x64'}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'moxia-update-install-'))
  const file = join(folder, 'installer.exe')
  t.after(async () => { await rm(file, {force: true}); await rmdir(folder) })
  t.mock.method(globalThis, 'fetch', async url => url.startsWith('https://api.github.com/')
    ? Response.json(release)
    : new Response(bytes))
  const handlers = new Map()
  const event = {sender: {isDestroyed: () => false, send: () => {}}}
  const opened = []
  let quitting = false
  registerUpdates({
    handle: (name, callback) => handlers.set(name, callback),
    app: {isPackaged: true, getVersion: () => '2.9.1', quit: () => { quitting = true }},
    shell: {openPath: async target => { opened.push(target); return '' }},
    folder: () => folder
  })

  await handlers.get('desktop:update-check')()
  await assert.rejects(handlers.get('desktop:update-download')(event, '2.9.1'), /重新检查/)
  await handlers.get('desktop:update-download')(event, version)
  assert.deepEqual(opened, [])
  assert.equal(quitting, false)
  await writeFile(file, Buffer.alloc(bytes.length))
  await assert.rejects(handlers.get('desktop:update-install')(event, version), /校验失败/)
  assert.deepEqual(opened, [])
  await handlers.get('desktop:update-download')(event, version)
  await handlers.get('desktop:update-install')(event, version)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(opened, [file])
  assert.equal(quitting, true)
})
