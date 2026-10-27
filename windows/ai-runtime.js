const { spawnCodex, listCodexModels } = require('../public/codex-models')

const { runStructuredCli } = require('../public/preload/cli-ai')
const { checkLocalCli } = require('../public/preload/local-cli')
const cliModelsCache = new Map()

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
  if (!prompt || prompt.length > 256 * 1024) throw new Error('CLI 请求内容为空或超过 256 KB')
  return prompt
}

async function runLocalAiCli (type, { model, instructions, schema, messages, timeoutMs = 120000, start, helpText } = {}) {
  const selectedModel = String(model || '').trim()
  const name = type === 'agy' ? 'agy CLI' : 'Codex CLI'
  if (!selectedModel || selectedModel.length > 200) throw new Error(`请在应用设置中选择 ${name} 模型`)
  const output = await runStructuredCli(type, { model: selectedModel, schema, prompt: buildCodexPrompt({ instructions, schema, messages }), timeoutMs, start, helpText })
  const result = extractJsonObjectText(output)
  if (!result) throw new Error(`${name} 没有返回结构化结果`)
  return result
}

const runCodexCli = (options = {}) => runLocalAiCli('codex', { start: spawnCodex, ...options })
const runAgyCli = (options = {}) => runLocalAiCli('agy', options)

async function requestAi ({ apiKey, baseUrl, apiMode, model, instructions, schema, messages }) {
  if (apiMode === 'cli_codex') return runCodexCli({ model, instructions, schema, messages })
  if (apiMode === 'cli_agy') return runAgyCli({ model, instructions, schema, messages })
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
  if (['cli_codex', 'cli_agy'].includes(apiMode)) {
    if (cliModelsCache.has(apiMode) && !refresh) return cliModelsCache.get(apiMode)
    const result = apiMode === 'cli_codex' ? await listCodexModels() : await checkLocalCli({ cliType: 'agy' })
    if (!result.ok) throw new Error(result.error || '读取本地 CLI 模型失败')
    const value = { ...result, defaultModel: result.defaultModel || result.models?.[0] || '' }
    if (value.models?.length) cliModelsCache.set(apiMode, value)
    return value
  }
  if (!apiKey) throw new Error('请先输入 API Key，或先保存密钥')
  const response = await requestJson(normalizeApiBaseUrl(baseUrl) + '/models', { headers: { Authorization: 'Bearer ' + apiKey } })
  if (!Array.isArray(response?.data)) throw new Error('模型列表返回格式异常')
  const models = [...new Set(response.data.map(item => item?.id).filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))].sort((a, b) => a.localeCompare(b))
  if (!models.length) throw new Error('服务没有返回可用模型')
  return { ok: true, models, defaultModel: models[0] }
}

module.exports = { requestAi, listAiModels, normalizeApiBaseUrl, runCodexCli, runAgyCli }
