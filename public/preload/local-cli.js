'use strict'

const { listCodexModels } = require('../codex-models.js')
const { resolveCliLaunch, readCli, cliExitError } = require('./cli-runtime')
const { runStructuredCli, readCliHelp } = require('./cli-ai')
const { extractJsonObjectText, sanitizeJsonText } = require('./ai-import')

const normalizeType = type => {
  const normalized = String(type || '').replace(/^cli_/, '')
  if (!['agy', 'codex'].includes(normalized)) throw new Error('未知 CLI 类型')
  return normalized
}
const resolveCliPath = type => resolveCliLaunch(normalizeType(type)).command

const parseAgyModels = value => {
  const text = String(value || '').replace(/\x1b\[[0-9;]*m/g, '').trim()
  let entries
  try {
    const data = JSON.parse(text)
    entries = Array.isArray(data) ? data : data.models || data.data
  } catch (_) {}
  if (!Array.isArray(entries)) entries = text.split(/\r?\n/).map(line => line.trim().split(/\s+/)[0])
  return [...new Set(entries.map(item => typeof item === 'string' ? item : item?.id || item?.model)
    .filter(model => typeof model === 'string' && /^[a-z0-9][a-z0-9_./:@+-]*$/i.test(model) && !/^(model|models|id|available)$/i.test(model))) ]
}

const checkLocalCli = async ({ cliType }, { run = readCli } = {}) => {
  const type = normalizeType(cliType)
  try {
    if (type === 'codex') return await listCodexModels()
    const versionResult = await run('agy', ['--version'])
    let version = (versionResult.stdout || versionResult.stderr).trim().split(/\r?\n/)[0]
    if (versionResult.code !== 0) {
      await readCliHelp('agy', { run })
      version = '版本未提供'
    }
    const result = await run('agy', ['models'])
    const models = result.code === 0 ? parseAgyModels(result.stdout) : []
    return { ok: true, version: version || '已就绪', models,
      ...(models.length ? {} : { warning: '该 agy 版本未返回模型列表，可手动填写模型名称或更新 CLI。' }) }
  } catch (error) { return { ok: false, error: error.message } }
}

const callLocalCli = async ({ cliType, model, instructions, schema, messages, timeoutMs = 120000 }) => {
  const type = normalizeType(cliType)
  const parts = []
  if (instructions) parts.push('系统指令：\n' + instructions)
  if (schema) parts.push('输出契约：必须输出符合以下 JSON Schema 的纯 JSON 对象，不要 Markdown 或解释：\n' + JSON.stringify(schema))
  if (Array.isArray(messages)) messages.forEach(message => {
    const role = message.role === 'user' ? '用户' : message.role === 'assistant' ? '助手' : '系统'
    parts.push(role + '：\n' + message.content)
  })
  const output = await runStructuredCli(type, { model, schema, prompt: parts.join('\n\n---\n\n'), timeoutMs })
  const text = sanitizeJsonText(extractJsonObjectText(output))
  if (!text) throw cliExitError(type, { code: 0 })
  return text
}

module.exports = { resolveCliPath, parseAgyModels, checkLocalCli, callLocalCli }