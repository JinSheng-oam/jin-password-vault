const fs = require('node:fs')
const path = require('node:path')
const { ZipArchive } = require('archiver')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist-edge')
const artifactRoot = path.join(root, 'artifacts')
const artifacts = path.resolve(process.env.UTPM_ARTIFACTS_DIR || artifactRoot)
const relativeArtifacts = path.relative(artifactRoot, artifacts)
if (relativeArtifacts === '..' || relativeArtifacts.startsWith('..' + path.sep) || path.isAbsolute(relativeArtifacts)) {
  throw new Error(`安装包输出目录必须在 artifacts 下：${artifacts}`)
}
const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8'))
const outputPath = path.join(artifacts, `utools-password-manager-edge-v${manifest.version}.zip`)

fs.mkdirSync(artifacts, { recursive: true })
if (fs.existsSync(outputPath)) {
  throw new Error(`Edge 安装包已存在，为保护现有文件拒绝覆盖：${outputPath}`)
}

const output = fs.createWriteStream(outputPath)
const archive = new ZipArchive({ zlib: { level: 9 } })

output.on('close', () => console.log(`Edge 安装包已生成：${outputPath} (${archive.pointer()} bytes)`))
archive.on('warning', error => {
  if (error.code !== 'ENOENT') throw error
})
archive.on('error', error => { throw error })
archive.pipe(output)
archive.directory(dist, false)
archive.finalize()
