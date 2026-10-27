export const isCliMode = mode => ['cli_agy', 'cli_codex'].includes(mode)

export function readModelCache (raw, source) {
  try {
    const cache = JSON.parse(raw || '{}')
    if (isCliMode(source) ? cache.source !== source : isCliMode(cache.source)) return { models: [], updatedAt: '' }
    return { models: Array.isArray(cache.models) ? [...new Set(cache.models.filter(model => typeof model === 'string' && model.trim()))] : [], updatedAt: typeof cache.updatedAt === 'string' ? cache.updatedAt : '' }
  } catch (_) { return { models: [], updatedAt: '' } }
}
