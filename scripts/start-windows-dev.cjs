const { spawn } = require('child_process')
const path = require('path')

const isWin = process.platform === 'win32'
const npxCmd = isWin ? 'npx.cmd' : 'npx'

console.log('正在启动 Webpack 增量监听...')

const webpackProc = spawn(npxCmd, ['webpack', '--config', 'webpack.windows.config.js', '--watch', '--mode', 'development'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: true
})

let electronStarted = false
let fallbackTimer = null

function launchElectron() {
  if (electronStarted) return
  electronStarted = true
  if (fallbackTimer) clearTimeout(fallbackTimer)
  console.log('Webpack 初次构建完成，正在拉起 Windows 桌面客户端 (热重载模式)...')
  console.log('提示：修改 windows/ 源码后保存即可触发热更新；按 F12 可切换控制台，按 F5 可强制刷新。')

  const electronProc = spawn(npxCmd, ['electron', '.'], {
    stdio: 'inherit',
    shell: true
  })

  electronProc.on('exit', code => {
    console.log(`客户端已关闭 (code: ${code})`)
    webpackProc.kill()
    process.exit(code || 0)
  })
}

fallbackTimer = setTimeout(() => {
  launchElectron()
}, 3000)

webpackProc.stdout.on('data', chunk => {
  const text = chunk.toString()
  process.stdout.write(text)
  if (text.includes('compiled successfully') || text.includes('windows-renderer')) {
    launchElectron()
  }
})

webpackProc.stderr.on('data', chunk => {
  process.stderr.write(chunk.toString())
})

webpackProc.on('exit', code => {
  if (code !== 0) {
    console.error('Webpack watch 异常退出:', code)
  }
})
