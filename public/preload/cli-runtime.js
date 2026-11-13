'use strict'

const fs = require('fs')
const path = require('path')
const { spawn, spawnSync } = require('child_process')

const cliName = type => type === 'codex' ? 'Codex CLI' : 'agy CLI'
const failure = (message, code = 'UTPM_CLI_FAILED') => Object.assign(new Error(message), { code })
const launchError = (type, error) => {
  if (String(error?.code || '').startsWith('UTPM_CLI_')) return error
  const name = cliName(type)
  if (error?.code === 'ENOENT') return failure(`未找到 ${name}；请确认 CLI 安装完整，或设置 UTPM_${type.toUpperCase()}_PATH 后重启应用。`, 'UTPM_CLI_NOT_FOUND')
  if (['EACCES', 'EPERM'].includes(error?.code)) return failure(`${name} 被系统拒绝启动，请检查文件权限或安全软件。`, 'UTPM_CLI_ACCESS')
  return failure(`${name} 启动失败，请检查安装是否完整、程序架构是否与系统兼容。`, 'UTPM_CLI_START')
}

function createCliResolver ({ env = process.env, platform = process.platform, arch = process.arch, files = fs, registryPaths } = {}) {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const value = key => String(env[Object.keys(env).find(name => name.toLowerCase() === key.toLowerCase())] || '')
  const expand = text => String(text || '').replace(/%([^%]+)%/g, (match, key) => value(key) || match).replace(/^"|"$/g, '')
  const isFile = file => {
    try {
      const stat = files.statSync(file)
      return stat.isFile() && (stat.size === undefined || stat.size > 0)
    } catch (_) { return false }
  }
  const uniqueDirs = items => [...new Map(items.map(expand).map(item => item.trim()).filter(item => paths.isAbsolute(item))
    .map(item => [platform === 'win32' ? item.toLowerCase() : item, item])).values()]
  const compareVersionsDesc = (a, b) => {
    const parts = name => (String(name).match(/\d+/g) || []).map(Number)
    const pa = parts(a); const pb = parts(b)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pb[i] || 0) - (pa[i] || 0)
      if (diff !== 0) return diff
    }
    return b.localeCompare(a)
  }
  const unwrapCodexPackage = dir => {
    const root = paths.join(dir, 'node_modules/@openai/codex')
    const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc'
    for (const vendor of [paths.join(root, 'vendor'), paths.join(root, `node_modules/@openai/codex-win32-${arch}/vendor`), paths.join(dir, `node_modules/@openai/codex-win32-${arch}/vendor`)]) {
      const native = paths.join(vendor, triple, 'bin/codex.exe')
      if (isFile(native)) return { command: native, kind: 'native' }
    }
    const script = paths.join(root, 'bin/codex.js')
    const node = paths.join(dir, 'node.exe')
    if (isFile(script) && isFile(node)) return { command: node, prefix: [script], kind: 'node' }
    return null
  }
  const nvmDirs = () => {
    if (platform !== 'win32' || typeof files.readdirSync !== 'function') return []
    const nvmHome = expand(value('NVM_HOME'))
    if (!paths.isAbsolute(nvmHome)) return []
    try {
      return files.readdirSync(nvmHome)
        .filter(name => /^v?\d+\.\d+/i.test(name))
        .sort(compareVersionsDesc)
        .map(name => paths.join(nvmHome, name))
    } catch (_) { return [] }
  }
  const storeCodexDirs = () => {
    if (platform !== 'win32' || typeof files.readdirSync !== 'function') return []
    const found = []
    for (const root of uniqueDirs([value('ProgramW6432'), value('ProgramFiles'), 'C:\\Program Files'])) {
      const apps = paths.join(root, 'WindowsApps')
      try {
        for (const entry of files.readdirSync(apps).filter(name => /^OpenAI\.Codex_/i.test(name)).sort(compareVersionsDesc)) {
          found.push(paths.join(apps, entry, 'app/resources'))
        }
      } catch (_) {}
    }
    return found
  }
  const commonDirs = () => {
    const home = value('USERPROFILE') || value('HOME')
    if (platform !== 'win32') return [paths.join(home, '.local/bin'), paths.join(home, '.npm-global/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']
    return [
      value('npm_config_prefix'), value('NVM_SYMLINK'),
      value('APPDATA') && paths.join(value('APPDATA'), 'npm'),
      value('LOCALAPPDATA') && paths.join(value('LOCALAPPDATA'), 'agy/bin'),
      value('LOCALAPPDATA') && paths.join(value('LOCALAPPDATA'), 'Programs/agy/bin'),
      home && paths.join(home, '.local/bin'), home && paths.join(home, '.bun/bin'),
      home && paths.join(home, '.volta/bin'), home && paths.join(home, 'scoop/shims'),
      value('ProgramFiles') && paths.join(value('ProgramFiles'), 'nodejs')
    ]
  }
  const registeredDirs = () => {
    if (registryPaths) return registryPaths()
    if (platform !== 'win32') return []
    const reg = paths.join(value('SystemRoot') || 'C:\\Windows', 'System32/reg.exe')
    return ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'].flatMap(key => {
      try {
        const result = spawnSync(reg, ['query', key, '/v', 'Path'], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 1500, maxBuffer: 128 * 1024 })
        const match = String(result.stdout || '').match(/\bREG_(?:EXPAND_)?SZ\s+(.+)/i)
        return match ? expand(match[1].trim()).split(';') : []
      } catch (_) { return [] }
    })
  }
  const powershell = dirs => [
    ...dirs.map(dir => paths.join(dir, 'pwsh.exe')),
    paths.join(value('ProgramFiles') || 'C:\\Program Files', 'PowerShell/7/pwsh.exe'),
    value('LOCALAPPDATA') && paths.join(value('LOCALAPPDATA'), 'Microsoft/PowerShell/7/pwsh.exe')
  ].filter(Boolean).find(isFile)
  const inspect = (type, file) => {
    if (!isFile(file)) return null
    if (platform !== 'win32' || /\.exe$/i.test(file)) return { command: file, kind: 'native' }
    if (!/\.(?:cmd|ps1)$/i.test(file)) return null
    // Only unwrap standard npm launchers. Custom shims may prepare a provider
    // or account environment and must retain their own startup behavior.
    let standardNpm = false
    try {
      const content = files.readFileSync(file, 'utf8')
      standardNpm = /node_modules[\\/]@openai[\\/]codex[\\/]bin[\\/]codex\.js/.test(content) &&
        !/opencodex|OCX_|OPENCODEX_/i.test(content) && /(?:GOTO start|\$basedir\s*=)/i.test(content)
    } catch (_) {}
    if (type === 'codex' && standardNpm) {
      const unwrapped = unwrapCodexPackage(paths.dirname(file))
      if (unwrapped) return unwrapped
    }
    return { command: file, kind: 'powershell' }
  }
  return type => {
    if (!['agy', 'codex'].includes(type)) throw failure('未知 CLI 类型')
    const override = value(`UTPM_${type.toUpperCase()}_PATH`)
    const inherited = uniqueDirs(value('PATH').split(platform === 'win32' ? ';' : ':'))
    let dirs = uniqueDirs([...inherited, ...commonDirs()])
    let found
    const search = candidates => {
      for (const dir of candidates) {
        for (const name of platform === 'win32' ? [`${type}.exe`, `${type}.ps1`, `${type}.cmd`] : [type]) {
          const result = inspect(type, paths.join(dir, name))
          if (result) return result
        }
      }
    }
    if (override) {
      const file = expand(override)
      if (!paths.isAbsolute(file) || !(found = inspect(type, file))) throw failure(`UTPM_${type.toUpperCase()}_PATH 未指向有效的 ${cliName(type)} 程序。`, 'UTPM_CLI_PATH')
    } else {
      found = search(dirs)
      if (!found && platform === 'win32') {
        dirs = uniqueDirs([...dirs, ...registeredDirs(), ...nvmDirs()])
        found = search(dirs)
      }
      if (!found && type === 'codex') {
        found = search(storeCodexDirs())
      }
      if (!found && type === 'codex') {
        for (const dir of dirs) {
          const unwrapped = unwrapCodexPackage(dir)
          if (unwrapped) { found = unwrapped; break }
        }
      }
    }
    if (!found) throw launchError(type, { code: 'ENOENT' })
    if (found.kind === 'powershell') {
      const shell = powershell(dirs) || powershell(uniqueDirs([...dirs, ...registeredDirs()]))
      if (!shell) throw failure(`${cliName(type)} 使用脚本启动器，但未找到 PowerShell 7；请安装 PowerShell 7，或将 UTPM_${type.toUpperCase()}_PATH 指向 CLI 原生程序。`, 'UTPM_CLI_SHELL')
      found.shell = shell
    }
    return found
  }
}

const resolveCliLaunch = createCliResolver()
function spawnCli (type, args, options = {}, start = spawn, resolve = resolveCliLaunch) {
  const launch = resolve(type)
  let command = launch.command
  let argv = [...(launch.prefix || []), ...args]
  if (launch.kind === 'powershell') {
    const quote = value => "'" + String(value).replace(/'/g, "''") + "'"
    const script = `$ErrorActionPreference='Stop'; & ${quote(command)} ${args.map(quote).join(' ')}; exit $LASTEXITCODE`
    command = launch.shell
    argv = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]
  }
  return start(command, argv, { ...options, shell: false, windowsHide: true })
}

const stopCli = child => new Promise(resolve => {
  if (!child?.pid || process.platform !== 'win32') { try { child?.kill() } catch (_) {}; resolve(); return }
  let killer
  const timer = setTimeout(() => { try { child.kill() } catch (_) {}; resolve() }, 2000)
  const done = () => { clearTimeout(timer); resolve() }
  try {
    killer = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' })
    killer.once('error', () => { try { child.kill() } catch (_) {}; done() })
    killer.once('close', done)
  } catch (_) { try { child.kill() } catch (_) {}; done() }
})

function readCli (type, args, { start = (argv, options) => spawnCli(type, argv, options), input, timeoutMs = 10000, maxOutput = 1024 * 1024, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try { child = start(args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] }) } catch (error) { reject(launchError(type, error)); return }
    let stdout = ''; let stderr = ''; let size = 0; let done = false; let stopping = false
    const finish = (error, result) => { if (done) return; done = true; clearTimeout(timer); if (error) reject(error); else resolve(result) }
    const stop = error => { if (stopping || done) return; stopping = true; void stopCli(child).finally(() => finish(error)) }
    const timer = setTimeout(() => stop(failure(`${cliName(type)} 执行超时，请检查 CLI 登录和网络状态。`, 'UTPM_CLI_TIMEOUT')), timeoutMs)
    for (const [name, stream] of [['stdout', child.stdout], ['stderr', child.stderr]]) {
      stream?.setEncoding('utf8')
      stream?.on('data', chunk => {
        size += Buffer.byteLength(chunk, 'utf8')
        if (size > maxOutput) return stop(failure(`${cliName(type)} 响应过大。`, 'UTPM_CLI_OUTPUT'))
        if (name === 'stdout') stdout += chunk; else stderr += chunk
      })
    }
    child.once('error', error => finish(launchError(type, error)))
    child.once('close', code => { if (!stopping) finish(null, { code, stdout, stderr }) })
    child.stdin?.on('error', () => { /* close/error reports the real process outcome, including early CLI exits. */ })
    child.stdin?.end(input)
  })
}

const hasFlag = (help, flag) => new RegExp('(?:^|[\\s,])' + flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\s,=]|$)', 'm').test(help)
const cliExitError = (type, result) => {
  const text = result.stderr || result.stdout || ''
  const unknown = text.match(/(?:flag[^\r\n]*not defined:|unexpected argument|unknown (?:option|flag))\s*['"]?(--?[a-z][\w-]*)/i)
  if (unknown) return failure(`${cliName(type)} 不支持参数 ${unknown[1]}，请更新 CLI 后重试。`, 'UTPM_CLI_OPTION')
  if (/not (?:logged|signed) in|unauthenticated|authentication|unauthorized|login required|请.*登录|未登录|401/i.test(text)) return failure(`${cliName(type)} 登录已失效，请在终端重新登录后重试。`, 'UTPM_CLI_AUTH')
  return failure(`${cliName(type)} 执行失败（退出码 ${result.code}），请在终端检查 CLI 登录、模型和网络配置。`)
}

module.exports = { createCliResolver, resolveCliLaunch, spawnCli, readCli, stopCli, launchError, hasFlag, cliExitError }
