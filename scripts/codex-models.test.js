const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { PassThrough, Writable } = require('node:stream')
const vm = require('node:vm')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const { listCodexModels } = require('../public/codex-models')
const { spawnCli } = require('../public/preload/cli-runtime')
const { runCodexCli } = require('../windows/ai-runtime')

function fakeCli (handle) {
  const calls = []
  const proc = new EventEmitter()
  proc.stdout = new PassThrough()
  proc.stderr = new PassThrough()
  proc.kill = () => proc.emit('close', 0)
  proc.stdin = new Writable({ write (chunk, encoding, callback) {
    const request = JSON.parse(chunk.toString())
    calls.push(request)
    queueMicrotask(() => handle(request, (result, error) => {
      const data = JSON.stringify({ id: request.id, ...(error ? { error } : { result }) }) + '\n'
      proc.stdout.write(data.slice(0, 8)); proc.stdout.write(data.slice(8))
    }, proc))
    callback()
  } })
  proc.stdin.on('finish', () => queueMicrotask(() => proc.emit('close', 0)))
  return { calls, start: args => { assert.deepEqual(args, ['app-server']); return proc } }
}

test('Codex discovery initializes RPC, paginates and uses executable model IDs', async () => {
  const cli = fakeCli((request, reply, proc) => {
    if (request.method === 'initialize') return reply({ userAgent: 'fixture-cli' })
    if (request.method === 'initialized') return
    assert.equal(request.method, 'model/list')
    assert.equal(request.params.includeHidden, false)
    proc.stdout.write('startup text\n{"method":"notice"}\n')
    if (!request.params.cursor) return reply({ data: [{ id: 'display-id', model: 'fixture-a' }, { model: 'hidden', hidden: true }], nextCursor: 'page-2' })
    assert.equal(request.params.cursor, 'page-2')
    reply({ data: [{ model: 'fixture-a' }, { model: 'fixture/b', isDefault: true }], nextCursor: null })
  })
  const result = await listCodexModels({ start: cli.start })
  assert.deepEqual(result, { ok: true, version: 'fixture-cli', models: ['fixture-a', 'fixture/b'], defaultModel: 'fixture/b' })
  assert.deepEqual(cli.calls.map(c => c.method), ['initialize', 'initialized', 'model/list', 'model/list'])
})

test('Codex failures never fabricate models or leak server error text', async () => {
  for (const kind of ['error', 'empty', 'bad-shape', 'cycle', 'exit', 'spawn']) {
    const cli = fakeCli((request, reply, proc) => {
      if (kind === 'spawn') return proc.emit('error', new Error('sensitive-server-detail'))
      if (request.method === 'initialize') return reply({})
      if (request.method === 'initialized') return
      if (kind === 'exit') return proc.emit('close', 1)
      if (kind === 'error') return reply(null, { message: 'sensitive-server-detail' })
      if (kind === 'empty') return reply({ data: [] })
      if (kind === 'bad-shape') return reply({ data: 'not-a-list' })
      reply({ data: [], nextCursor: 'same-page' })
    })
    await assert.rejects(listCodexModels({ start: cli.start }), error => {
      assert.ok(!error.message.includes('sensitive-server-detail'))
      return /Codex CLI/.test(error.message)
    }, kind)
  }
})

test('Codex discovery has a bounded timeout', async () => {
  const cli = fakeCli(() => {})
  await assert.rejects(listCodexModels({ start: cli.start, timeoutMs: 10 }), /超时/)
})

test('Codex model results settle with browser-style numeric timers', async t => {
  const timers = new Map()
  const module = { exports: {} }
  let serial = 0
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/codex-models'), 'utf8'), {
    require: createRequire(require.resolve('../public/codex-models')), module, process, Buffer,
    setTimeout: (callback, ms) => { const id = ++serial; timers.set(id, setTimeout(callback, ms)); return id },
    clearTimeout: id => { clearTimeout(timers.get(id)); timers.delete(id) }
  })
  t.after(() => { for (const timer of timers.values()) clearTimeout(timer) })
  const proc = new EventEmitter()
  proc.stdout = new PassThrough(); proc.stderr = new PassThrough(); proc.stdin = new PassThrough()
  proc.kill = () => {}
  const pending = module.exports.listCodexModels({ start: () => proc })
  proc.stdout.write('{"id":1,"result":{"userAgent":"fixture"}}\n')
  assert.doesNotThrow(() => proc.stdout.write('{"id":2,"result":{"data":[{"model":"fixture-model"}]}}\n'))
  assert.equal((await pending).models[0], 'fixture-model')
})

test('Codex AI uses an ephemeral read-only temp workspace and returns structured output', async () => {
  let args
  let prompt = ''
  let workingDirectory = ''
  const start = (commandArgs, options) => {
    args = commandArgs
    workingDirectory = options.cwd
    assert.equal(options.cwd, workingDirectory)
    assert.deepEqual(options.stdio, ['pipe', 'pipe', 'pipe'])
    const proc = new EventEmitter()
    proc.stdin = new Writable({ write (chunk, encoding, callback) { prompt += chunk.toString(); callback() } })
    proc.stdin.on('finish', () => {
      const outputPath = commandArgs[commandArgs.indexOf('--output-last-message') + 1]
      fs.writeFileSync(outputPath, '{"ok":true}', 'utf8')
      queueMicrotask(() => proc.emit('close', 0))
    })
    proc.kill = () => proc.emit('close', 1)
    return proc
  }
  const result = await runCodexCli({
    model: 'fixture-model',
    instructions: 'return structured data',
    schema: { type: 'object' },
    messages: [{ role: 'user', content: 'organize metadata' }],
    start,
    helpText: '--sandbox --cd --ephemeral --output-schema --output-last-message --skip-git-repo-check --model'
  })
  assert.equal(result, '{"ok":true}')
  assert.ok(args.includes('--sandbox') && args[args.indexOf('--sandbox') + 1] === 'read-only')
  assert.ok(args.includes('--ephemeral'))
  assert.equal(args.at(-1), '-')
  assert.equal(args.includes('organize metadata'), false)
  assert.match(prompt, /return structured data/)
  assert.match(prompt, /organize metadata/)
  assert.equal(fs.existsSync(workingDirectory), false)
})

test('custom CLI scripts use PowerShell 7 and safely quote arguments', () => {
  let call
  const model = "fixture'; Write-Output unexpected; '"
  spawnCli('codex', ['exec', '-m', model], {}, (...args) => { call = args }, () => ({ kind: 'powershell', command: 'C:\\Custom CLI\\codex.ps1', shell: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' }))
  assert.match(call[0], /PowerShell[\\/]7[\\/]pwsh\.exe$/)
  assert.equal(call[2].shell, false)
  assert.equal(call[2].windowsHide, true)
  const script = Buffer.from(call[1].at(-1), 'base64').toString('utf16le')
  assert.equal(script, "$ErrorActionPreference='Stop'; & 'C:\\Custom CLI\\codex.ps1' 'exec' '-m' 'fixture''; Write-Output unexpected; '''; exit $LASTEXITCODE")
})

test('Windows routes both CLI providers without API keys and isolates their model caches', async () => {
  const filename = require.resolve('../windows/ai-runtime')
  const originalRequire = createRequire(filename)
  const calls = []; const counts = { codex: 0, agy: 0 }
  const fixture = { exports: {} }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { module: fixture, Buffer, require: name => {
    if (name === '../public/codex-models') return { spawnCodex: () => {}, listCodexModels: async () => { counts.codex++; return { ok: true, models: ['fixture-codex'], defaultModel: 'fixture-codex' } } }
    if (name === '../public/preload/local-cli') return { checkLocalCli: async () => { counts.agy++; return { ok: true, models: ['fixture-agy'] } } }
    if (name === '../public/preload/cli-ai') return { runStructuredCli: async type => { calls.push(type); return '{"ok":true}' } }
    return originalRequire(name)
  } })
  for (const apiMode of ['cli_codex', 'cli_agy']) {
    assert.equal(await fixture.exports.requestAi({ apiMode, model: 'fixture-model', messages: [{ role: 'user', content: 'fictional input' }] }), '{"ok":true}')
    const result = await fixture.exports.listAiModels({ apiMode })
    assert.equal(result.models[0], apiMode === 'cli_agy' ? 'fixture-agy' : 'fixture-codex')
    await fixture.exports.listAiModels({ apiMode })
  }
  assert.deepEqual(calls, ['codex', 'agy'])
  assert.deepEqual(counts, { codex: 1, agy: 1 })
  await fixture.exports.listAiModels({ apiMode: 'cli_agy', refresh: true })
  assert.deepEqual(counts, { codex: 1, agy: 2 })
})

test('Windows saves agy and Codex settings without requiring an API key or restoring a cleared model', () => {
  const filename = require.resolve('../windows/main/ai-session')
  const originalRequire = createRequire(filename)
  const fixture = { exports: {} }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { module: fixture, Buffer, require: name => {
    if (name === 'electron') return { safeStorage: {} }
    if (name === './files') return { secureAvailable: () => false }
    if (name === '../../public/ai-vault') return { createAiVault: () => ({}) }
    return originalRequire(name)
  } })
  const session = fixture.exports.createAiSession({ getVault: () => null, storage: {}, dataPath: name => name, AI_SETTINGS_FILE: 'fixture.dat', emit: () => {} })
  for (const apiMode of ['cli_agy', 'cli_codex']) {
    const result = session.saveAiSettings({ apiMode, model: 'fixture-model' })
    assert.equal(result.apiMode, apiMode)
    assert.equal(result.configured, true)
    assert.equal(result.keyConfigured, false)
    assert.equal(session.readAiSettings().apiMode, apiMode)
  }
  assert.throws(() => session.saveAiSettings({ apiMode: 'cli_agy', model: '' }), /CLI 模型/)
})
