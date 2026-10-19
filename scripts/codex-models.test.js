const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { PassThrough, Writable } = require('node:stream')
const vm = require('node:vm')
const fs = require('node:fs')
const { listCodexModels, spawnCodex } = require('../public/codex-models')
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
    require, module, process, Buffer,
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
    workingDirectory = commandArgs[commandArgs.indexOf('--cd') + 1]
    assert.equal(options.cwd, workingDirectory)
    assert.deepEqual(options.stdio, ['pipe', 'ignore', 'ignore'])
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
    start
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

test('Windows Codex launcher uses PowerShell 7 and safely quotes arguments', { skip: process.platform !== 'win32' }, () => {
  let call
  const model = "fixture'; Write-Output unexpected; '"
  spawnCodex(['exec', '-m', model], {}, (...args) => { call = args })
  assert.match(call[0], /PowerShell[\\/]7[\\/]pwsh\.exe$/)
  assert.equal(call[2].shell, false)
  assert.equal(call[2].windowsHide, true)
  const script = Buffer.from(call[1].at(-1), 'base64').toString('utf16le')
  assert.equal(script, "& codex 'exec' '-m' 'fixture''; Write-Output unexpected; '''; exit $LASTEXITCODE")
})
