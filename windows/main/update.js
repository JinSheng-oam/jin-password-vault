const { createHash } = require('node:crypto')
const { createReadStream, createWriteStream } = require('node:fs')
const { mkdir, rename, rm } = require('node:fs/promises')
const { join } = require('node:path')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { checkRelease } = require('../../public/release-update')

const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'])

async function requestInstaller (url, signal, request) {
  for (let hop = 0; hop < 5; hop++) {
    const target = new URL(url)
    if (target.protocol !== 'https:' || target.port || target.username || target.password || !downloadHosts.has(target.hostname)) {
      throw new Error('更新下载地址异常')
    }
    const response = await request(target.href, { signal, redirect: 'manual' })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (!location) throw new Error('更新下载地址异常')
    url = new URL(location, target).href
  }
  throw new Error('更新下载重定向过多')
}

async function downloadInstaller (update, folder, onProgress, request = fetch) {
  await mkdir(folder, { recursive: true })
  const partial = join(folder, 'installer.part')
  const installer = join(folder, 'installer.exe')
  const signal = AbortSignal.timeout(10 * 60 * 1000)
  const hash = createHash('sha256')
  let bytes = 0
  let lastProgress = -1
  const measure = new Transform({
    transform (chunk, encoding, callback) {
      bytes += chunk.length
      if (bytes > update.size) return callback(new Error('下载文件超出预期大小'))
      hash.update(chunk)
      const progress = Math.floor(bytes * 100 / update.size)
      if (progress !== lastProgress) {
        lastProgress = progress
        onProgress(progress)
      }
      callback(null, chunk)
    }
  })
  try {
    const response = await requestInstaller(update.url, signal, request)
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error('下载更新失败（HTTP ' + response.status + '）')
    }
    await pipeline(Readable.fromWeb(response.body), measure, createWriteStream(partial), { signal })
    if (bytes !== update.size || hash.digest('hex') !== update.sha256) throw new Error('安装包校验失败，请重新检查更新')
    await rename(partial, installer)
    return installer
  } catch (failure) {
    if (signal.aborted) throw new Error('下载更新超时，请稍后重试')
    if (failure instanceof TypeError) throw new Error('下载连接中断，请检查网络后重试')
    throw failure
  } finally {
    await rm(partial, { force: true }).catch(() => {})
  }
}

function registerUpdates ({ handle, app, shell, folder }) {
  let candidate
  let downloaded
  let busy = false
  let checking = false
  handle('desktop:update-check', async () => {
    if (busy) throw new Error('正在下载更新')
    if (checking) throw new Error('正在检查更新')
    const current = app.getVersion()
    if (!app.isPackaged || process.arch !== 'x64') return { current, status: 'unsupported' }
    candidate = null
    downloaded = null
    checking = true
    try {
      const update = await checkRelease(current, 'windows')
      if (update.status === 'available') candidate = update
      return update
    } finally { checking = false }
  })
  handle('desktop:update-download', async (event, version) => {
    if (busy) throw new Error('正在下载更新')
    if (!candidate || candidate.version !== version) throw new Error('请重新检查更新')
    busy = true
    try {
      downloaded = null
      const installer = await downloadInstaller(candidate, folder(), percent => {
        if (!event.sender.isDestroyed()) event.sender.send('desktop:update-progress', percent)
      })
      downloaded = { installer, ...candidate }
      return true
    } finally { busy = false }
  })
  handle('desktop:update-install', async (_, version) => {
    if (busy) throw new Error('正在处理更新')
    if (!downloaded || downloaded.version !== version) throw new Error('请先下载安装包')
    busy = true
    const { installer, size, sha256 } = downloaded
    try {
      const hash = createHash('sha256')
      let bytes = 0
      for await (const chunk of createReadStream(installer)) {
        bytes += chunk.length
        if (bytes > size) break
        hash.update(chunk)
      }
      if (bytes !== size || hash.digest('hex') !== sha256) throw new Error('安装包校验失败，请重新下载')
      const failure = await shell.openPath(installer)
      if (failure) throw new Error('无法启动安装程序，请重试')
      setImmediate(() => app.quit())
      return true
    } finally { busy = false }
  })
}

module.exports = { registerUpdates, downloadInstaller }
