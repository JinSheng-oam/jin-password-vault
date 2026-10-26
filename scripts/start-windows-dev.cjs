const { spawn } = require('child_process')
const path = require('path')
const webpack = require('webpack')

const root = path.resolve(__dirname, '..')
const electronBinary = require('electron')
const restartExitCode = 87
const compiler = webpack(require('../webpack.windows.config'))

let watching = null
let electronProcess = null
let initialBuildReady = false
let lastMainBuildTime = null
let stopping = false

const closeWatcher = exitCode => {
  if (watching) {
    const current = watching
    watching = null
    current.close(() => { process.exitCode = exitCode })
  } else {
    process.exitCode = exitCode
  }
}

const stop = exitCode => {
  if (stopping) return
  stopping = true
  if (electronProcess && !electronProcess.killed) electronProcess.kill()
  closeWatcher(exitCode)
}

const launchElectron = () => {
  if (stopping || electronProcess) return
  console.log('Webpack 主进程与渲染进程均已构建，正在启动 Windows 客户端...')
  electronProcess = spawn(electronBinary, ['.'], {
    cwd: root,
    env: { ...process.env, PASSWORD_VAULT_DEV_WATCH: '1' },
    stdio: 'inherit',
    shell: false,
    windowsHide: false
  })
  electronProcess.on('error', error => {
    console.error('启动 Electron 失败：', error.message)
    stop(1)
  })
  electronProcess.on('exit', (code, signal) => {
    electronProcess = null
    if (code === restartExitCode && !stopping) {
      console.log('Electron 主进程已更新，正在启动新版本...')
      setTimeout(launchElectron, 250)
      return
    }
    console.log(`客户端已关闭（code: ${code ?? signal ?? 'unknown'}）`)
    stop(code || 0)
  })
}

const onBuild = (error, stats) => {
  if (error) {
    console.error('Webpack 监听失败：', error.message)
    if (!initialBuildReady) stop(1)
    return
  }

  const children = stats?.stats || []
  const mainStats = children.find(child => child.compilation?.name === 'windows-main')
  const rendererStats = children.find(child => child.compilation?.name === 'windows-renderer')
  if (!mainStats || !rendererStats) {
    console.error('Webpack 未返回完整的 Windows 主进程与渲染进程构建结果。')
    if (!initialBuildReady) stop(1)
    return
  }
  if (stats.hasErrors()) {
    console.error(stats.toString({ all: false, errors: true }))
    return
  }

  const mainBuildTime = mainStats.endTime ?? mainStats.compilation.endTime
  if (!initialBuildReady) {
    initialBuildReady = true
    lastMainBuildTime = mainBuildTime
    launchElectron()
    return
  }
  if (mainBuildTime !== lastMainBuildTime) {
    lastMainBuildTime = mainBuildTime
    console.log('主进程更新完成，客户端将自动重启并重新注册 IPC 通道。')
  }
}

console.log('正在启动 Windows 主进程与渲染进程的 Webpack 增量监听...')
watching = compiler.watch({ aggregateTimeout: 250 }, onBuild)

process.once('SIGINT', () => stop(0))
process.once('SIGTERM', () => stop(0))
