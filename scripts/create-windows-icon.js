const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const target = path.resolve(__dirname, '../windows/icon.ico')
const trayTarget = path.resolve(__dirname, '../windows/assets/tray-icon.png')
const generator = path.resolve(__dirname, 'create-windows-icon.ps1')
const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
const generated = spawnSync(pwsh, ['-NoLogo', '-NoProfile', '-File', generator], { stdio: 'inherit', shell: false, windowsHide: true })
if (generated.error) throw new Error(`无法启动 PowerShell 7 生成 Windows 图标：${generated.error.message}`)
if (generated.status !== 0) throw new Error(`Windows 图标生成失败（退出码 ${generated.status}）`)

const icon = fs.readFileSync(target)
const expectedSizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
if (icon.length < 6 || icon.readUInt16LE(0) !== 0 || icon.readUInt16LE(2) !== 1 || icon.readUInt16LE(4) !== expectedSizes.length) {
  throw new Error('windows/icon.ico 图标目录无效')
}
for (let i = 0; i < expectedSizes.length; i++) {
  const entry = 6 + i * 16
  const size = icon[entry] || 256
  const bytes = icon.readUInt32LE(entry + 8)
  const offset = icon.readUInt32LE(entry + 12)
  const frame = icon.subarray(offset, offset + bytes)
  const expectedSize = expectedSizes[i]
  if (size !== expectedSize || icon[entry + 1] !== (expectedSize === 256 ? 0 : expectedSize) ||
      icon.readUInt16LE(entry + 4) !== 1 || icon.readUInt16LE(entry + 6) !== 32 ||
      frame.length !== bytes || frame.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      frame.readUInt32BE(16) !== expectedSize || frame.readUInt32BE(20) !== expectedSize) {
    throw new Error(`windows/icon.ico 中的 ${expectedSize}px 图标帧无效`)
  }
}
const trayIcon = fs.readFileSync(trayTarget)
if (trayIcon.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    trayIcon.readUInt32BE(16) !== 256 || trayIcon.readUInt32BE(20) !== 256) {
  throw new Error('windows/assets/tray-icon.png 不是有效的 256px 品牌图标')
}
console.log(`Windows 品牌图标已生成并验证（${expectedSizes.join(', ')}px；托盘 256px）`)
