export function extractTags(remark = '') {
  if (!remark) return []
  const matches = String(remark).match(/#([\w\u4e00-\u9fa5_-]+)/g) || []
  return Array.from(new Set(matches.map((m) => m.slice(1))))
}

export function getPureRemark(remark = '') {
  if (!remark) return ''
  return String(remark)
    .replace(/(?:^|\s)#[\w\u4e00-\u9fa5_-]+/g, '')
    .trim()
}

export function combineRemarkAndTags(pureRemark = '', tags = []) {
  const cleanTags = Array.from(
    new Set(
      (tags || [])
        .map((t) =>
          String(t || '')
            .trim()
            .replace(/^#/, '')
        )
        .filter(Boolean)
    )
  )
  const tagStr = cleanTags.map((t) => `#${t}`).join(' ')
  const cleanPure = (pureRemark || '').trim()
  if (!tagStr) return cleanPure
  if (!cleanPure) return tagStr
  return `${cleanPure}\n\n${tagStr}`
}
