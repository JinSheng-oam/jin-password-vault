const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist-edge')
const artifactRoot = path.join(root, 'artifacts')
const artifacts = path.resolve(process.env.UTPM_ARTIFACTS_DIR || artifactRoot)
const relativeArtifacts = path.relative(artifactRoot, artifacts)
if (relativeArtifacts === '..' || relativeArtifacts.startsWith('..' + path.sep) || path.isAbsolute(relativeArtifacts)) {
  throw new Error(`安装包输出目录必须在 artifacts 下：${artifacts}`)
}
const temporary = path.join(root, 'tmp')
const manifestPath = path.join(dist, 'manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const outputPath = path.join(artifacts, `utools-password-manager-edge-v${manifest.version}.crx`)
const signingRoot = process.env.EDGE_CRX_KEY_DIR || path.join(process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(), '墨闸', 'edge-signing')
const keyPath = path.join(signingRoot, 'edge-extension-pkcs8.pem')

const browserCandidates = [
  process.env.EDGE_BROWSER_PATH,
  path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft Edge', 'Application', 'msedge.exe'),
  path.join(process.env.ProgramFiles || '', 'Microsoft Edge', 'Application', 'msedge.exe'),
  path.join(process.env.ProgramFiles || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe')
].filter(Boolean)

const findBrowser = () => browserCandidates.find(candidate => fs.existsSync(candidate))

const ensureSigningKey = () => {
  fs.mkdirSync(signingRoot, { recursive: true })
  if (fs.existsSync(keyPath)) return false
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicExponent: 0x10001
  })
  fs.writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { encoding: 'ascii', mode: 0o600, flag: 'wx' })
  return true
}

if (!fs.existsSync(dist)) throw new Error(`扩展构建目录不存在，请先执行 npm run build:edge：${dist}`)
if (fs.existsSync(outputPath)) throw new Error(`CRX 安装包已存在，为保护现有文件拒绝覆盖：${outputPath}`)
const browser = findBrowser()
if (!browser) throw new Error('未找到 Microsoft Edge 或 Google Chrome，请设置 EDGE_BROWSER_PATH 后重试')

const createdKey = ensureSigningKey()
fs.mkdirSync(temporary, { recursive: true })
const staging = fs.mkdtempSync(path.join(temporary, 'edge-crx-extension-'))
const browserProfile = fs.mkdtempSync(path.join(temporary, 'edge-crx-profile-'))
for (const entry of fs.readdirSync(dist)) {
  fs.cpSync(path.join(dist, entry), path.join(staging, entry), { recursive: true })
}

const result = spawnSync(browser, [
  `--pack-extension=${staging}`,
  `--pack-extension-key=${keyPath}`,
  `--user-data-dir=${browserProfile}`,
  '--no-first-run',
  '--no-default-browser-check'
], { stdio: 'inherit', windowsHide: true })
if (result.error) throw result.error
if (result.status !== 0) throw new Error(`浏览器 CRX 打包失败，退出码：${result.status}`)

const generatedPath = `${staging}.crx`
if (!fs.existsSync(generatedPath)) throw new Error(`浏览器未生成 CRX 文件：${generatedPath}`)
fs.mkdirSync(artifacts, { recursive: true })
const crxHeader = fs.readFileSync(generatedPath)
if (crxHeader.length < 12 || crxHeader.subarray(0, 4).toString('ascii') !== 'Cr24' || crxHeader.readUInt32LE(4) !== 3) {
  throw new Error(`生成的文件不是有效 CRX3 包：${outputPath}`)
}
fs.copyFileSync(generatedPath, outputPath)
console.log(`Edge CRX 安装包已生成：${outputPath} (${fs.statSync(outputPath).size} bytes)`)
console.log(`签名私钥位于仓库外：${signingRoot}`)
if (createdKey) console.log('首次运行已创建新的 CRX3 签名私钥；请备份该目录以保持扩展 ID 不变。')
console.log(`临时打包目录已保留：${staging}`)
