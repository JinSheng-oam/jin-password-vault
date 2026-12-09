const { requestAi } = require('../ai-runtime')
const { AI_IMPORT_SCHEMA, buildAiImportInstructions, runAiImportPipeline } = require('../../public/preload/ai-import')

async function analyzeDesktopImport (settings, input, request = requestAi, onProgress) {
  if (!input || !['text', 'file', 'browser_password'].includes(input.sourceType) || typeof input.content !== 'string' || input.content.length > 512 * 1024) {
    throw new Error('导入内容为空、格式无效或超过 512 KB')
  }
  return runAiImportPipeline({
    sourceType: input.sourceType,
    fileName: input.fileName || '',
    content: input.content,
    groupingHint: input.groupingHint,
    apiMode: settings.apiMode,
    requestAnalysis: userText => request({
      ...settings,
      instructions: buildAiImportInstructions(),
      schema: AI_IMPORT_SCHEMA,
      messages: [{ role: 'user', content: userText }]
    })
  }, onProgress)
}

module.exports = { analyzeDesktopImport }
