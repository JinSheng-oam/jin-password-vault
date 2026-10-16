const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')
const { spawnCodex, listCodexModels } = require('../public/codex-models')

const MAX_CODEX_OUTPUT = 1024 * 1024
let codexModelsCache = null

const normalizeApiBaseUrl = value => {
  let base = String(value || '').trim() || 'https://api.openai.com/v1'
  if (!/^https?:\/\//i.test(base)) base = 'https://' + base
  return base.replace(/\/+$/, '').replace(/\/(responses|models)$/i, '').replace(/\/chat\/completions$/i, '')
}

const requestJson = async (url, options = {}) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    const length = Number(response.headers.get('content-length') || 0)
    if (length > 5 * 1024 * 1024) throw new Error('AI 响应超过 5 MB')
    const text = await response.text()
    if (text.length > 5 * 1024 * 1024) throw new Error('AI 响应超过 5 MB')
    let data
    try { data = text ? JSON.parse(text) : {} } catch (_) { throw new Error(`AI 响应不是合法 JSON（${response.status}）`) }
    if (!response.ok) throw new Error((data?.error?.message || 'AI 请求失败') + `（${response.status}）`)
    return data
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('AI 请求超时，请检查网络或服务地址')
    throw error
  } finally { clearTimeout(timer) }
}

const extractResponseText = data => {
  const outputs = Array.isArray(data?.output) ? data.output : []
  return outputs.flatMap(item => Array.isArray(item?.content) ? item.content : [])
    .filter(item => item?.type === 'output_text' && typeof item.text === 'string')
    .map(item => item.text).join('\n').trim()
}

const extractChatText = data => {
  const content = data?.choices?.[0]?.message?.content
  if (typeof content === 'string') return content.trim()
  if (Array.isArray(content)) return content.map(item => item?.text || item?.content || '').join('\n').trim()
  return ''
}

const extractJsonObjectText = value => {
  const raw = String(value || '').trim()
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : raw
  if (candidate.startsWith('{') && candidate.endsWith('}')) return candidate
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  return start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate
}

const buildCodexPrompt = ({ instructions, schema, messages }) => {
  const parts = []
  if (instructions) parts.push('系统指令：\n' + instructions)
  if (schema) parts.push('输出契约：必须输出且仅输出符合以下 JSON Schema 的纯 JSON 对象，严禁 Markdown、解释、注释或任何多余文字：\n' + JSON.stringify(schema))
  if (Array.isArray(messages)) {
    messages.forEach(message => {
      const role = message.role === 'user' ? '用户' : (message.role === 'assistant' ? '助手' : '系统')
      parts.push(role + '：\n' + message.content)
    })
  }
  const prompt = parts.join('\n\n---\n\n')
  if (!prompt || prompt.length > 256 * 1024) throw new Error('Codex CLI 请求内容为空或超过 256 KB')
  return prompt
}

const killCodexProcessTree = child => new Promise(resolve => {
  if (process.platform !== 'win32' || !child?.pid) {
    try { child?.kill() } catch (_) {}
    resolve()
    return
  }
  let killer
  try {
    killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' })
  } catch (_) {
    try { child.kill() } catch (_) {}
    resolve()
    return
  }
  killer.once('error', () => { try { child.kill() } catch (_) {}; resolve() })
  killer.once('close', () => resolve())
})

async function runCodexCli ({ model, instructions, schema, messages, timeoutMs = 120000, start = spawnCodex } = {}) {
  const selectedModel = String(model || '').trim()
  if (!selectedModel || selectedModel.length > 200) throw new Error('请在应用设置中选择 Codex CLI 模型')
  const prompt = buildCodexPrompt({ instructions, schema, messages })
  const workingDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'password-vault-codex-'))
  const schemaPath = path.join(workingDirectory, 'output-schema.json')
  const outputPath = path.join(workingDirectory, 'last-message.json')
  try {
    fs.writeFileSync(schemaPath, JSON.stringify(schema), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    return await new Promise((resolve, reject) => {
      let settled = false
      let timer = null
      let child = null
      const finish = (error, result) => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        if (error) reject(error); else resolve(result)
      }
      const args = [
        'exec', '--sandbox', 'read-only', '--cd', workingDirectory,
        '--skip-git-repo-check', '--ephemeral', '--output-schema', schemaPath,
        '--output-last-message', outputPath, '--model', selectedModel, '-'
      ]
      try { child = start(args, { cwd: workingDirectory, stdio: ['pipe', 'ignore', 'ignore'] }) } catch (_) {
        return finish(new Error('无法启动 Codex CLI；请确认已安装并登录 Codex，且 codex 与 PowerShell 7 可用'))
      }
      child.stdin.on('error', () => finish(new Error('Codex CLI 输入通道已关闭')))
      child.on('error', () => finish(new Error('无法启动 Codex CLI；请确认已安装并登录 Codex，且 codex 与 PowerShell 7 可用')))
      child.on('close', code => {
        if (settled) return
        if (code !== 0) return finish(new Error(`Codex CLI 执行失败（退出码 ${code}），请检查登录状态和模型配置`))
        let output
        try {
          const size = fs.statSync(outputPath).size
          if (size > MAX_CODEX_OUTPUT) return finish(new Error('Codex CLI 响应超过 1 MB'))
          output = fs.readFileSync(outputPath, 'utf8')
        } catch (_) { return finish(new Error('Codex CLI 没有返回结构化结果')) }
        const result = extractJsonObjectText(output)
        if (!result) return finish(new Error('Codex CLI 没有返回结构化结果'))
        finish(null, result)
      })
      timer = setTimeout(() => {
        void killCodexProcessTree(child).finally(() => finish(new Error('Codex CLI 执行超时')))
      }, timeoutMs)
      child.stdin.end(prompt + '\n')
    })
  } finally {
    try { fs.rmSync(workingDirectory, { recursive: true, force: true }) } catch (_) {}
  }
}

async function requestAi ({ apiKey, baseUrl, apiMode, model, instructions, schema, messages }) {
  if (apiMode === 'cli_codex') return runCodexCli({ model, instructions, schema, messages })
  if (!apiKey || !model) throw new Error('请在应用设置中填写 AI API Key 并选择模型')
  const chat = apiMode === 'chat_completions'
  if (!chat && apiMode !== 'responses') throw new Error('AI 接口模式无效，请在应用设置中重新选择')
  const format = { name: 'vault_adjustments', schema, strict: true }
  const body = chat
    ? { model, messages: [{ role: 'system', content: instructions }, ...messages], response_format: { type: 'json_schema', json_schema: format } }
    : { model, store: false, instructions, input: messages.map(item => ({ role: item.role, content: item.content })), text: { format: { type: 'json_schema', ...format } } }
  const data = await requestJson(normalizeApiBaseUrl(baseUrl) + (chat ? '/chat/completions' : '/responses'), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey }, body: JSON.stringify(body)
  })
  const result = chat ? extractChatText(data) : extractResponseText(data)
  if (!result) throw new Error('AI 没有返回调整草案，请检查模型是否支持结构化输出')
  return result
}

async function listAiModels ({ apiKey, baseUrl, apiMode, refresh = false }) {
  if (apiMode === 'cli_codex') {
    if (codexModelsCache && !refresh) return codexModelsCache
    codexModelsCache = await listCodexModels()
    return codexModelsCache
  }
  if (!apiKey) throw new Error('请先输入 API Key，或先保存密钥')
  const response = await requestJson(normalizeApiBaseUrl(baseUrl) + '/models', { headers: { Authorization: 'Bearer ' + apiKey } })
  if (!Array.isArray(response?.data)) throw new Error('模型列表返回格式异常')
  const models = [...new Set(response.data.map(item => item?.id).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))].sort((a, b) => a.localeCompare(b))
  if (!models.length) throw new Error('服务没有返回可用模型')
  return { ok: true, models, defaultModel: models[0] }
}

module.exports = { requestAi, listAiModels, normalizeApiBaseUrl, runCodexCli }
