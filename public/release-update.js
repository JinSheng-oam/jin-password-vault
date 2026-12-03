'use strict'

const repository = 'JinSheng-oam/jin-password-vault'
const releases = 'https://github.com/' + repository + '/releases'
const releaseApi = 'https://api.github.com/repos/' + repository + '/releases/latest'
const stable = /^\d{1,8}\.\d{1,8}\.\d{1,8}$/
const assetName = {
  windows: version => `password-vault-windows-v${version}-x64.exe`,
  android: version => `password-vault-android-v${version}-arm64-v8a.apk`,
  extension: version => `utools-password-manager-edge-v${version}.zip`
}
const maxUpdateBytes = 512 * 1024 * 1024

function compareVersions (left, right) {
  const rightParts = right.split('.').map(Number)
  const difference = left.split('.').map((part, index) => Number(part) - rightParts[index])
  return difference.find(value => value !== 0) || 0
}

function selectUpdate (release, current, platform) {
  if (!stable.test(current)) return { current, status: 'unsupported' }
  const version = typeof release?.tag_name === 'string' && release.tag_name.startsWith('v') && release.tag_name.slice(1)
  if (!version || !stable.test(version) || release.draft || release.prerelease) throw new Error('发布版本格式异常')
  if (compareVersions(version, current) <= 0) return { current, status: 'current' }
  const page = releases + '/tag/v' + version
  if (platform === 'server') return { current, status: 'available', version, page }
  const name = assetName[platform](version)
  const item = release.assets?.find(asset => asset.name === name && asset.state === 'uploaded')
  const url = releases + '/download/v' + version + '/' + name
  if (!item || item.browser_download_url !== url) return { current, status: 'missing', version, page }
  if (platform === 'extension') return { current, status: 'available', version, page, url }
  const sha256 = /^sha256:([a-f0-9]{64})$/i.exec(item.digest || '')?.[1]?.toLowerCase()
  if (!sha256 || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > maxUpdateBytes) {
    return { current, status: 'missing', version, page }
  }
  return { current, status: 'available', version, page, url, size: item.size, sha256 }
}

async function checkRelease (current, platform, request = fetch) {
  if (!stable.test(current)) return { current, status: 'unsupported' }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await request(releaseApi, {
      credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: { Accept: 'application/vnd.github+json' }
    })
    if (response.status === 403 || response.status === 429) throw new Error('GitHub 暂时限制了查询频率，请稍后重试')
    if (!response.ok) throw new Error('读取 GitHub 发布版本失败（HTTP ' + response.status + '）')
    return selectUpdate(await response.json(), current, platform)
  } catch (failure) {
    if (controller.signal.aborted) throw new Error('检查更新超时，请稍后重试')
    if (failure instanceof TypeError) throw new Error('无法连接 GitHub，请检查网络后重试')
    throw failure
  } finally {
    clearTimeout(timeout)
  }
}

module.exports = { checkRelease, selectUpdate, maxUpdateBytes }
