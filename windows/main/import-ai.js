const { requestAi } = require('../ai-runtime')
const { AI_IMPORT_SCHEMA, buildAiImportInstructions, buildAiImportUserText, normalizeAiImportResult } = require('../../public/preload/ai-import')

async function analyzeDesktopImport (settings, input, request = requestAi) {
  if (!input || !['text', 'file', 'browser_password'].includes(input.sourceType) || typeof input.content !== 'string' || input.content.length > 512 * 1024) throw new Error('导入内容为空、格式无效或超过 512 KB')
  const { clipped, userText } = buildAiImportUserText(input)
  const text = await request({ ...settings, instructions: buildAiImportInstructions(input.sourceType), schema: AI_IMPORT_SCHEMA, messages: [{ role: 'user', content: userText }] })
  let result
  try { result = JSON.parse(text) } catch (_) { throw new Error('AI 返回结果不是有效 JSON') }
  return normalizeAiImportResult(result, { sourceType: input.sourceType, fileName: input.fileName || '', truncated: clipped.truncated, apiMode: settings.apiMode })
}

module.exports = { analyzeDesktopImport }
