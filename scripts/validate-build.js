const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const publicDir = path.join(root, 'public')
const distDir = path.join(root, 'dist')

const readJson = filePath => JSON.parse(fs.readFileSync(filePath, 'utf8'))
const sha256 = filePath => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')

const sourcePlugin = readJson(path.join(publicDir, 'plugin.json'))
const builtPlugin = readJson(path.join(distDir, 'plugin.json'))

assert.deepEqual(builtPlugin, sourcePlugin, 'dist/plugin.json 与 public/plugin.json 不一致')

for (const field of ['main', 'logo', 'preload']) {
  assert.equal(typeof builtPlugin[field], 'string', `plugin.json 缺少 ${field}`)
  assert.ok(fs.existsSync(path.join(distDir, builtPlugin[field])), `构建产物缺少 ${builtPlugin[field]}`)
}

assert.ok(Array.isArray(builtPlugin.features) && builtPlugin.features.length > 0, 'plugin.json 缺少功能入口')
assert.equal(sha256(path.join(publicDir, 'preload.js')), sha256(path.join(distDir, 'preload.js')), 'preload.js 在构建时被改写')
assert.equal(sha256(path.join(publicDir, 'edge-bridge.js')), sha256(path.join(distDir, 'edge-bridge.js')), 'edge-bridge.js 在构建时被改写')
assert.equal(sha256(path.join(publicDir, 'ai-vault.js')), sha256(path.join(distDir, 'ai-vault.js')), 'ai-vault.js 在构建时被改写')
for (const file of ['browser-import-plan.js', 'codex-models.js', 'mobile-sync.js', 'mobile-sync-core.js', 'mobile-sync-transport.js', 'mobile-sync-runtime.js', 'mobile-sync-maintenance.js', 'mobile-sync-outbox.js', 'mobile-sync-coordinator.js', 'mobile-sync-journal.js', 'mobile-pairing.js']) {
  assert.equal(sha256(path.join(publicDir, file)), sha256(path.join(distDir, file)), file + ' 在构建时被改写或缺失')
}

const builtPreload = fs.readFileSync(path.join(distDir, 'preload.js'), 'utf8')
assert.match(builtPreload, /window\.services\s*=/, '构建后的 preload.js 缺少服务桥接')
// Validate the actual runtime modules instead of assuming a monolithic entry size.
for (const file of fs.readdirSync(path.join(publicDir, 'preload')).filter(file => file.endsWith('.js'))) {
  assert.equal(sha256(path.join(publicDir, 'preload', file)), sha256(path.join(distDir, 'preload', file)), `preload/${file} 在构建时被改写或缺失`)
  const source = fs.readFileSync(path.join(distDir, 'preload', file), 'utf8')
  assert.match(source, /module\.exports\s*=/, `preload/${file} 缺少 CommonJS 导出`)
}

const builtEdgeBridge = fs.readFileSync(path.join(distDir, 'edge-bridge.js'), 'utf8')
assert.match(builtEdgeBridge, /module\.exports\s*=/, '构建后的 edge-bridge.js 缺少 CommonJS 导出')
assert.ok(builtEdgeBridge.split(/\r?\n/).length > 200, '构建后的 edge-bridge.js 疑似被压缩或混淆')

console.log('插件构建产物校验通过')
