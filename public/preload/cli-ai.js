'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { readCli, hasFlag, cliExitError } = require('./cli-runtime')

async function readCliHelp (type, { run = readCli, start } = {}) {
  // A help subcommand avoids activating third-party exec startup hooks merely
  // to inspect supported flags, while retaining the selected CLI installation.
  const result = await run(type, type === 'codex' ? ['help', 'exec'] : ['--help'], { start })
  if (result.code !== 0) throw cliExitError(type, result)
  const text = result.stdout + '\n' + result.stderr
  if (!hasFlag(text, type === 'codex' ? '--sandbox' : '--print')) throw new Error(`${type === 'codex' ? 'Codex' : 'agy'} CLI 版本不支持所需的非交互模式，请更新 CLI。`)
  return text
}

function agyResponse (stdout, streaming) {
  if (!streaming) return stdout
  let result
  for (const line of stdout.split(/\r?\n/)) {
    try { const event = JSON.parse(line); if (event.event === 'result') result = event.result } catch (_) {}
  }
  if (!result || result.status !== 'SUCCESS') throw new Error('agy CLI 未完成本次分析，请检查 CLI 登录、模型和权限设置。')
  return result.structured_output ? JSON.stringify(result.structured_output) : result.response
}

async function runStructuredCli (type, { model, prompt, schema, timeoutMs = 120000, start, run = readCli, helpText } = {}) {
  if (typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt, 'utf8') > 512 * 1024) throw new Error('CLI 请求内容为空或超过 512 KB，请缩小导入范围。')
  const selected = String(model || '').trim()
  if (selected.length > 200 || /[\r\n\0]/.test(selected)) throw new Error('CLI 模型名称无效')
  const help = helpText === undefined ? await readCliHelp(type, { run, start }) : helpText
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'password-vault-cli-'))
  const schemaFile = path.join(directory, 'schema.json')
  const outputFile = path.join(directory, 'result.json')
  try {
    const args = []
    let input
    let streaming = false
    if (type === 'codex') {
      // Compatibility must never silently remove the read-only or ephemeral guarantees.
      for (const flag of ['--sandbox', '--ephemeral', '--output-last-message', '--skip-git-repo-check']) {
        if (!hasFlag(help, flag)) throw new Error(`当前 Codex CLI 不支持 ${flag}，请更新 CLI 后重试。`)
      }
      args.push('exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--output-last-message', outputFile)
      if (hasFlag(help, '--cd')) args.push('--cd', directory)
      if (schema && hasFlag(help, '--output-schema')) {
        fs.writeFileSync(schemaFile, JSON.stringify(schema), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
        args.push('--output-schema', schemaFile)
      }
      if (selected && selected !== 'default') args.push('--model', selected)
      args.push('-')
      input = prompt + '\n'
    } else {
      streaming = hasFlag(help, '--input-format') && hasFlag(help, '--output-format') && /stream-json/.test(help)
      if (streaming) {
        args.push('--input-format', 'stream-json', '--output-format', 'stream-json')
        input = JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n'
      } else {
        // Older agy accepts a prompt argument only. Do not truncate it at the Windows command-line limit.
        if (prompt.length > 20000) throw new Error('当前 agy CLI 不支持长文本流式输入，请更新 agy，或分批导入较少内容。')
        args.push('--print=' + prompt)
        if (hasFlag(help, '--output-format')) args.push('--output-format', 'text')
      }
      if (hasFlag(help, '--disable-slash-commands')) args.push('--disable-slash-commands')
      if (hasFlag(help, '--mode') && /\bplan\b/.test(help)) args.push('--mode', 'plan')
      if (hasFlag(help, '--sandbox')) args.push('--sandbox')
      if (selected && selected !== 'default') {
        if (!hasFlag(help, '--model')) throw new Error('当前 agy CLI 不支持指定模型，请更新 CLI。')
        args.push('--model', selected)
      }
    }
    const result = await run(type, args, { start, input, timeoutMs, cwd: directory, maxOutput: 4 * 1024 * 1024 })
    if (result.code !== 0) throw cliExitError(type, result)
    let text
    if (type === 'codex') {
      try {
        if (fs.statSync(outputFile).size > 1024 * 1024) throw new Error('oversized')
        text = fs.readFileSync(outputFile, 'utf8')
      } catch (_) { throw new Error('Codex CLI 未返回有效的结构化结果，请检查模型配置。') }
    } else text = agyResponse(result.stdout, streaming)
    if (typeof text !== 'string' || !text.trim()) throw new Error(`${type === 'codex' ? 'Codex' : 'agy'} CLI 未返回分析结果。`)
    return text
  } finally {
    // Only files created by this invocation are removed; cwd never points at the user's project or vault.
    try { fs.rmSync(directory, { recursive: true, force: true }) } catch (_) {}
  }
}

module.exports = { readCliHelp, runStructuredCli }
