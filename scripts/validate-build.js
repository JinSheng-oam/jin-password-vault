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

const builtPreload = fs.readFileSync(path.join(distDir, 'preload.js'), 'utf8')
assert.match(builtPreload, /window\.services\s*=/, '构建后的 preload.js 缺少服务桥接')
assert.ok(builtPreload.split(/\r?\n/).length > 500, '构建后的 preload.js 疑似被压缩或混淆')

console.log('插件构建产物校验通过')
