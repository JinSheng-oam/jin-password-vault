export const DEFAULT_PREFERENCES = {
  autoFillOnLoad: true,
  showInlineMenu: true,
  promptToSave: true,
  showMatchCount: true,
  contextMenu: true,
  matchDetection: 'domain',
  excludedOrigins: [],
  generator: { length: 20, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeAmbiguous: false }
}

export const normalizePreferences = (value = {}) => {
  const next = { ...DEFAULT_PREFERENCES }
  for (const field of ['autoFillOnLoad', 'showInlineMenu', 'promptToSave', 'showMatchCount', 'contextMenu']) {
    if (typeof value[field] === 'boolean') next[field] = value[field]
  }
  if (['domain', 'host', 'origin', 'exact'].includes(value.matchDetection)) next.matchDetection = value.matchDetection
  next.excludedOrigins = [...new Set((Array.isArray(value.excludedOrigins) ? value.excludedOrigins : []).slice(0, 200).map(site => {
    try {
      const url = new URL(String(site))
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.origin : ''
    } catch (_) { return '' }
  }).filter(Boolean))]
  const generator = value.generator || {}
  next.generator = { ...DEFAULT_PREFERENCES.generator }
  for (const field of ['uppercase', 'lowercase', 'numbers', 'symbols', 'excludeAmbiguous']) {
    if (typeof generator[field] === 'boolean') next.generator[field] = generator[field]
  }
  const length = Number(generator.length)
  if (Number.isFinite(length)) next.generator.length = Math.max(8, Math.min(128, Math.trunc(length)))
  if (!['uppercase', 'lowercase', 'numbers', 'symbols'].some(field => next.generator[field])) throw new Error('至少选择一种密码字符类型')
  return next
}

export const isExcludedSite = (preferences, url) => {
  try { return preferences.excludedOrigins.includes(new URL(url).origin) } catch (_) { return true }
}
