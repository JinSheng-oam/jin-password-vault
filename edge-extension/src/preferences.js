export const THEME_STYLES = ['extension', 'windows', 'classic']

export const DEFAULT_PREFERENCES = {
  themeStyle: 'extension',
  autoLockMode: 'time',
  autoLockMinutes: 5,
  autoLockAction: 'lock',
  autoFillOnLoad: true,
  showInlineMenu: true,
  promptToSave: true,
  showMatchCount: true,
  contextMenu: true,
  matchDetection: 'domain',
  excludedOrigins: [],
  generator: { length: 20, uppercase: true, lowercase: true, numbers: true, symbols: true, excludeAmbiguous: false }
}

export const AUTO_LOCK_MODES = ['immediately', 'time', 'system-lock', 'browser-restart', 'never']
export const AUTO_LOCK_MINUTES = [1, 5, 10, 15, 30, 60, 240, 480, 720, 1440]

export const normalizePreferences = (value = {}) => {
  const next = { ...DEFAULT_PREFERENCES }
  if (THEME_STYLES.includes(value.themeStyle)) next.themeStyle = value.themeStyle
  for (const field of ['autoFillOnLoad', 'showInlineMenu', 'promptToSave', 'showMatchCount', 'contextMenu']) {
    if (typeof value[field] === 'boolean') next[field] = value[field]
  }
  if (AUTO_LOCK_MODES.includes(value.autoLockMode)) next.autoLockMode = value.autoLockMode
  if (['lock', 'logout'].includes(value.autoLockAction)) next.autoLockAction = value.autoLockAction
  const autoLockMinutes = Number(value.autoLockMinutes ?? DEFAULT_PREFERENCES.autoLockMinutes)
  if (!Number.isInteger(autoLockMinutes) || autoLockMinutes < 1 || autoLockMinutes > 1440) throw new Error('自动锁定时间必须为 1 分钟到 24 小时')
  next.autoLockMinutes = autoLockMinutes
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
