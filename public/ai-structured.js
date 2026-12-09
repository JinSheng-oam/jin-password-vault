'use strict'

// Inspect complete objects, not arbitrary slices of an unfinished operation.
function parseStructuredObject (input, accepts) {
  const text = String(input || '').trim()
  let direct
  try { direct = JSON.parse(text) } catch (_) {}
  if (direct && !Array.isArray(direct) && accepts(direct)) return direct
  const candidates = Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi), match => match[1])
  let start = -1
  let depth = 0
  let quoted = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (!depth) {
      if (ch === '{') { start = i; depth = 1 }
      continue
    }
    if (quoted) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) candidates.push(text.slice(start, i + 1))
  }
  for (const candidate of candidates) {
    let value
    try { value = JSON.parse(candidate) } catch (_) { continue }
    if (value && !Array.isArray(value) && accepts(value)) return value
  }
  throw new Error('AI 未返回有效 JSON，请重试或更换模型')
}

async function requestStructuredObject (request, parse, isCurrent = () => true) {
  const first = await request(false)
  if (!isCurrent()) throw new Error('会话已关闭或分析范围已变化')
  try { return parse(first) } catch (_) {}
  const second = await request(true)
  if (!isCurrent()) throw new Error('会话已关闭或分析范围已变化')
  return parse(second)
}

const JSON_RETRY_INSTRUCTION = '上一次输出格式无效。请从原始输入重新生成，只返回一个符合约定的完整 JSON 对象，不要输出 Markdown 或解释。'

module.exports = { parseStructuredObject, requestStructuredObject, JSON_RETRY_INSTRUCTION }
