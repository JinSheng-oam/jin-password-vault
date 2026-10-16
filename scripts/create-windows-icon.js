const fs = require('fs')
const path = require('path')

const target = path.resolve(__dirname, '../windows/icon.ico')
const icon = fs.readFileSync(target)
if (icon.length < 22 || icon.readUInt16LE(0) !== 0 || icon.readUInt16LE(2) !== 1 || icon.readUInt16LE(4) < 1) {
  throw new Error('windows/icon.ico 不是有效的 Windows 图标')
}
console.log('Windows 图标已就绪')
