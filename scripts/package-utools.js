'use strict'

const fs = require('node:fs')
const path = require('node:path')
const {ZipArchive} = require('archiver')

async function main () {
  const root = path.resolve(__dirname, '..')
  const dist = path.join(root, 'dist')
  const artifactRoot = path.join(root, 'artifacts')
  const artifacts = path.resolve(process.env.UTPM_ARTIFACTS_DIR || artifactRoot)
  const relativeArtifacts = path.relative(artifactRoot, artifacts)
  if (relativeArtifacts === '..' || relativeArtifacts.startsWith('..' + path.sep) || path.isAbsolute(relativeArtifacts)) {
    throw new Error(`安装包输出目录必须在 artifacts 下：${artifacts}`)
  }
  if (!fs.existsSync(path.join(dist, 'plugin.json'))) throw new Error(`uTools 构建目录不存在，请先构建：${dist}`)

  const packageMetadata = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const outputPath = path.join(artifacts, `utools-password-manager-v${packageMetadata.version}.zip`)
  fs.mkdirSync(artifacts, {recursive: true})
  if (fs.existsSync(outputPath)) throw new Error(`uTools 安装包已存在，为保护现有文件拒绝覆盖：${outputPath}`)

  const output = fs.createWriteStream(outputPath, {flags: 'wx'})
  const archive = new ZipArchive({zlib: {level: 9}})
  const closed = new Promise((resolve, reject) => {
    output.once('close', resolve)
    output.once('error', reject)
    archive.once('error', reject)
    archive.on('warning', error => { if (error.code !== 'ENOENT') reject(error) })
  })
  archive.pipe(output)
  archive.directory(dist, false)
  const finalized = archive.finalize()
  if (finalized && typeof finalized.catch === 'function') finalized.catch(error => archive.emit('error', error))
  await closed
  const size = fs.statSync(outputPath).size
  if (size < 1) throw new Error(`uTools 安装包为空：${outputPath}`)
  console.log(`uTools 安装包已生成：${outputPath} (${size} bytes)`)
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
