'use strict'

const DIAGNOSTIC_LIMIT = 300

const DIAGNOSTIC_TEXT_LIMIT = 240

const diagnosticEntries = []

const scrubDiagnosticText = (value) => {
  let text = String(value === undefined || value === null ? '' : value)
  // URL 内嵌凭据
  text = text.replace(/:\/\/[^/@\s]+@/g, '://***@')
  // key=value 形式的敏感字段
  text = text.replace(
    /((?:password|passwd|pwd|secret|token|apikey|api[_-]?key|authorization|bearer)\s*[:=]\s*)([^\s,;"']+)/gi,
    '$1***'
  )
  // 长随机串（密钥、密文、token 的常见形态）
  text = text.replace(/[A-Za-z0-9+/_-]{24,}/g, '***')
  return text.length > DIAGNOSTIC_TEXT_LIMIT ? text.slice(0, DIAGNOSTIC_TEXT_LIMIT) + '…' : text
}

const scrubDiagnosticDetail = (detail) => {
  if (detail === null || detail === undefined) return undefined
  if (typeof detail === 'number') return Number.isFinite(detail) ? detail : undefined
  if (typeof detail === 'boolean') return detail
  if (typeof detail === 'string') return scrubDiagnosticText(detail)
  if (Array.isArray(detail)) return detail.slice(0, 20).map(scrubDiagnosticDetail)
  if (typeof detail === 'object') {
    const result = {}
    Object.keys(detail)
      .slice(0, 30)
      .forEach((key) => {
        const normalizedKey = String(key)
        // 字段名本身像凭据的一律只记长度，避免把值带进日志
        if (/password|passwd|pwd|secret|token|apikey|api[_-]?key|authorization|value|content/i.test(normalizedKey)) {
          const raw = detail[key]
          result[normalizedKey] =
            typeof raw === 'string'
              ? '[长度 ' + raw.length + ']'
              : typeof raw === 'number'
              ? raw
              : typeof raw === 'boolean'
              ? raw
              : '[已省略]'
          return
        }
        result[normalizedKey] = scrubDiagnosticDetail(detail[key])
      })
    return result
  }
  return undefined
}

const pushDiagnostic = (level, scope, message, detail) => {
  const entry = {
    at: Date.now(),
    level: ['info', 'warn', 'error'].includes(level) ? level : 'info',
    scope: scrubDiagnosticText(scope),
    message: scrubDiagnosticText(message)
  }
  const normalizedDetail = scrubDiagnosticDetail(detail)
  if (normalizedDetail !== undefined) entry.detail = normalizedDetail
  diagnosticEntries.push(entry)
  if (diagnosticEntries.length > DIAGNOSTIC_LIMIT) {
    diagnosticEntries.splice(0, diagnosticEntries.length - DIAGNOSTIC_LIMIT)
  }
  return entry
}

const describeError = (error) => (error && error.message ? error.message : String(error || '未知错误'))

const getDiagnosticText = () =>
  diagnosticEntries
    .map((entry) => {
      const time = new Date(entry.at).toLocaleString('zh-CN')
      const detail = entry.detail === undefined ? '' : ' | ' + JSON.stringify(entry.detail)
      return '[' + time + '][' + entry.level.toUpperCase() + '][' + entry.scope + '] ' + entry.message + detail
    })
    .join('\n')

module.exports = {
  DIAGNOSTIC_LIMIT,
  DIAGNOSTIC_TEXT_LIMIT,
  diagnosticEntries,
  scrubDiagnosticText,
  scrubDiagnosticDetail,
  pushDiagnostic,
  describeError,
  getDiagnosticText
}
