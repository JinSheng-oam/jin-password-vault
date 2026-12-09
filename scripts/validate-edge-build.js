const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const dist = path.join(root, 'dist-edge')
const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.json'), 'utf8'))

assert.equal(manifest.manifest_version, 3, 'Edge 扩展必须使用 Manifest V3')
assert.equal(manifest.background.service_worker, 'service-worker.js', '缺少 MV3 service worker')
assert.equal(manifest.side_panel.default_path, 'sidepanel.html', '缺少 Edge 侧边栏入口')
assert.deepEqual(manifest.permissions.sort(), ['alarms', 'clipboardWrite', 'contextMenus', 'idle', 'scripting', 'sidePanel', 'storage', 'tabs', 'unlimitedStorage'].sort(), '扩展权限与计划不一致')
assert.equal(manifest.commands['fill-login'].suggested_key.default, 'Ctrl+Shift+L', '缺少快捷填充入口')
assert.deepEqual(manifest.host_permissions.sort(), ['http://*/*', 'http://127.0.0.1/*', 'https://*/*'].sort(), '扩展站点权限与计划不一致')
assert.equal(manifest.content_scripts[0].all_frames, true, '内容脚本必须覆盖登录 iframe')

for (const file of ['service-worker.js', 'content-script.js', 'passkey-main.js', 'popup.html', 'popup.js', 'sidepanel.html', 'sidepanel.js', 'vault-ui.js', 'logo.png']) {
  assert.ok(fs.existsSync(path.join(dist, file)), `Edge 构建产物缺少 ${file}`)
}

const serviceWorker = fs.readFileSync(path.join(dist, 'service-worker.js'), 'utf8')
const contentScript = fs.readFileSync(path.join(dist, 'content-script.js'), 'utf8')
assert.doesNotMatch(serviceWorker, /eval\s*\(/, 'service worker 不得使用 eval')
assert.doesNotMatch(contentScript, /eval\s*\(/, 'content script 不得使用 eval')
assert.match(serviceWorker, /TRUSTED_CONTEXTS/, '敏感扩展存储必须限制为可信上下文')
assert.match(contentScript, /FILL_CREDENTIAL/, '内容脚本缺少手动填充消息')
assert.match(contentScript, /LOGIN_CAPTURE/, '内容脚本缺少登录草稿捕获')

console.log('Edge 扩展构建产物校验通过')
