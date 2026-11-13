const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { EventEmitter } = require('node:events')
const { PassThrough } = require('node:stream')
const { createCliResolver, readCli, spawnCli, cliExitError } = require('../public/preload/cli-runtime')
const { readCliHelp, runStructuredCli } = require('../public/preload/cli-ai')
const { checkLocalCli, parseAgyModels } = require('../public/preload/local-cli')

const resolver = (entries, env, registryPaths = () => []) => createCliResolver({
  platform: 'win32', arch: 'x64', env, registryPaths,
  files: { statSync: file => { if (!(file in entries)) throw new Error('missing'); return { isFile: () => true } }, readFileSync: file => entries[file] }
})

test('Windows native and npm CLI installs work without PowerShell, including quoted Chinese paths', () => {
  const native = 'D:\\应用 程序\\codex.exe'
  assert.equal(resolver({ [native]: '' }, { Path: '"D:\\应用 程序"' })('codex').command, native)
  const npm = 'C:\\用户\\npm'
  const binary = npm + '\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'
  const resolve = resolver({ [npm + '\\codex.ps1']: '$basedir = $PSScriptRoot\n& "$basedir/node_modules/@openai/codex/bin/codex.js"', [binary]: '' }, { PATH: npm })
  assert.deepEqual(resolve('codex'), { command: binary, kind: 'native' })
  let call
  spawnCli('codex', ['exec', '引号\'和 $() 空格'], {}, (...args) => { call = args }, resolve)
  assert.deepEqual(call.slice(0, 2), [binary, ['exec', '引号\'和 $() 空格']])
  assert.equal(call[2].shell, false)
})

test('GUI stale PATH recovers registered CLI paths and common per-user installs', () => {
  const agy = 'D:\\新安装\\agy.exe'
  assert.equal(resolver({ [agy]: '' }, { PATH: 'C:\\Old', USERPROFILE: 'C:\\User' }, () => ['D:\\新安装'])('agy').command, agy)
  const npm = 'C:\\User\\AppData\\Roaming\\npm\\codex.exe'
  assert.equal(resolver({ [npm]: '' }, { APPDATA: 'C:\\User\\AppData\\Roaming' })('codex').command, npm)
})

test('custom shims are preserved and missing shell is distinguished from a missing CLI', () => {
  const script = 'D:\\Custom\\codex.ps1'
  const pwsh = 'E:\\PS7\\pwsh.exe'
  const entries = { [script]: '# opencodex custom provider bootstrap', [pwsh]: '' }
  assert.deepEqual(resolver(entries, { PATH: 'D:\\Custom' }, () => ['E:\\PS7'])('codex'), { command: script, kind: 'powershell', shell: pwsh })
  assert.throws(() => resolver({ [script]: entries[script] }, { PATH: 'D:\\Custom' })('codex'), error => error.code === 'UTPM_CLI_SHELL')
  assert.throws(() => resolver({}, { UTPM_CODEX_PATH: 'C:\\Missing\\codex.exe' })('codex'), error => error.code === 'UTPM_CLI_PATH')
  assert.throws(() => resolver({ 'codex.exe': '' }, { PATH: '.' })('codex'), error => error.code === 'UTPM_CLI_NOT_FOUND')
})

test('older agy omits unsupported flags, preserves prompts, and does not bypass permissions', async () => {
  let directory
  const output = await runStructuredCli('agy', { model: 'fixture-model', prompt: '虚构账号，仅作测试', helpText: '--print --model --output-format', run: async (type, args, options) => {
    directory = options.cwd
    assert.ok(fs.existsSync(directory))
    assert.ok(args.includes('--print=虚构账号，仅作测试'))
    assert.equal(args.some(arg => /disable-slash|dangerously/.test(arg)), false)
    return { code: 0, stdout: '{"ok":true}', stderr: '' }
  } })
  assert.equal(output, '{"ok":true}')
  assert.equal(fs.existsSync(directory), false)
})

test('newer agy streams long Unicode input on stdin and reads the final structured result', async () => {
  const prompt = '虚构测试内容'.repeat(6000)
  const output = await runStructuredCli('agy', { prompt, helpText: '--print --input-format stream-json --output-format --disable-slash-commands --mode plan --sandbox', run: async (type, args, options) => {
    assert.ok(args.includes('--disable-slash-commands'))
    assert.ok(args.includes('--sandbox'))
    assert.equal(args.includes(prompt), false)
    assert.equal(JSON.parse(options.input).message.content, prompt)
    return { code: 0, stderr: '', stdout: '{"event":"step_update","step_update":{"text_delta":"partial"}}\n{"event":"result","result":{"status":"SUCCESS","structured_output":{"ok":true}}}\n' }
  } })
  assert.equal(output, '{"ok":true}')
  await assert.rejects(runStructuredCli('agy', { prompt, helpText: '--print' }), /长文本/)
})

test('Codex optional schema flag is compatible, while sandbox and ephemeral remain required', async () => {
  const helpText = '--sandbox --ephemeral --output-last-message --skip-git-repo-check --model'
  const output = await runStructuredCli('codex', { prompt: 'fictional input', schema: { type: 'object' }, helpText, run: async (type, args, options) => {
    assert.equal(args.includes('--output-schema'), false)
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
    assert.equal(args.includes('--ephemeral'), true)
    assert.equal(options.input, 'fictional input\n')
    fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], '{"ok":true}')
    return { code: 0, stdout: '', stderr: '' }
  } })
  assert.equal(output, '{"ok":true}')
  await assert.rejects(runStructuredCli('codex', { prompt: 'fixture', helpText: '--sandbox' }), /--ephemeral/)
})

test('Codex capability inspection uses help without running exec startup hooks', async () => {
  const help = await readCliHelp('codex', { run: async (type, args) => {
    assert.deepEqual(args, ['help', 'exec'])
    return { code: 0, stdout: '--sandbox read-only', stderr: '' }
  } })
  assert.match(help, /--sandbox/)
})

test('agy discovery uses real model IDs and tolerates older versions with manual model entry', async () => {
  assert.deepEqual(parseAgyModels('model-x\t模型 X\nmodel-y\t模型 Y\nmodel-x\t模型 X'), ['model-x', 'model-y'])
  const run = async (type, args) => args[0] === '--version'
    ? { code: 0, stdout: '1.0.0', stderr: '' }
    : { code: 0, stdout: 'fixture-a\tFixture A\nfixture-b\tFixture B', stderr: '' }
  assert.deepEqual((await checkLocalCli({ cliType: 'agy' }, { run })).models, ['fixture-a', 'fixture-b'])
  const legacy = await checkLocalCli({ cliType: 'agy' }, { run: async (type, args) => args[0] === '--version' ? run(type, args) : { code: 2, stdout: '', stderr: 'unknown command models' } })
  assert.equal(legacy.ok, true)
  assert.deepEqual(legacy.models, [])
  assert.match(legacy.warning, /手动填写/)
})

test('CLI spawn failures, stalled processes, and oversized output settle without leaking input', async () => {
  await assert.rejects(readCli('codex', [], { start: () => { throw Object.assign(new Error('private-input'), { code: 'ENOENT' }) } }), error => error.code === 'UTPM_CLI_NOT_FOUND' && !error.message.includes('private-input'))
  for (const oversized of [false, true]) {
    let killed = false
    const start = () => {
      const child = new EventEmitter()
      child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough()
      child.kill = () => { killed = true; child.emit('close', 1) }
      if (oversized) queueMicrotask(() => child.stdout.write('x'.repeat(100)))
      return child
    }
    await assert.rejects(readCli('agy', [], { start, timeoutMs: 10, maxOutput: 50 }), error => error.code === (oversized ? 'UTPM_CLI_OUTPUT' : 'UTPM_CLI_TIMEOUT'))
    assert.equal(killed, true)
  }
  assert.equal(cliExitError('agy', { code: 2, stderr: 'flags provided but not defined: -disable-slash-commands\nprivate-input' }).message.includes('private-input'), false)
})

test('Codex resolver falls back to WindowsApps Store app, NVM versions, and shimless npm installs while skipping 0-byte stubs', async () => {
  const { diagnoseCli } = require('../public/preload/cli-diagnostics')
  const zeroStub = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1106.1_x64__tag\\app\\resources\\codex.exe'
  const workingApp = 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1103.1_x64__tag\\app\\resources\\codex.exe'
  const storeResolver = createCliResolver({
    platform: 'win32',
    arch: 'x64',
    env: { ProgramW6432: 'C:\\Program Files' },
    registryPaths: () => [],
    files: {
      readdirSync: dir => dir === 'C:\\Program Files\\WindowsApps'
        ? ['OpenAI.Codex_26.1103.1_x64__tag', 'OpenAI.Codex_26.1106.1_x64__tag']
        : [],
      statSync: file => {
        if (file === zeroStub) return { isFile: () => true, size: 0 }
        if (file === workingApp) return { isFile: () => true, size: 1234 }
        throw new Error('missing')
      },
      readFileSync: () => ''
    }
  })
  assert.deepEqual(storeResolver('codex'), { command: workingApp, kind: 'native' })

  const shimlessBinary = 'C:\\nvm\\v22.23.0\\node_modules\\@openai\\codex\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe'
  const nvmResolver = createCliResolver({
    platform: 'win32',
    arch: 'x64',
    env: { NVM_HOME: 'C:\\nvm' },
    registryPaths: () => [],
    files: {
      readdirSync: dir => dir === 'C:\\nvm' ? ['v22.23.0'] : [],
      statSync: file => {
        if (file === shimlessBinary) return { isFile: () => true, size: 1234 }
        throw new Error('missing')
      },
      readFileSync: () => ''
    }
  })
  assert.deepEqual(nvmResolver('codex'), { command: shimlessBinary, kind: 'native' })

  const broken = await diagnoseCli(
    { cliType: 'codex' },
    {
      resolve: () => ({ command: workingApp, kind: 'native' }),
      help: async () => { throw new Error('Codex CLI 启动失败，请检查安装是否完整') }
    }
  )
  assert.equal(broken.ok, false)
  assert.equal(broken.location, workingApp)
  assert.equal(broken.launcher, 'native')
  assert.match(broken.error, /启动失败/)
})
