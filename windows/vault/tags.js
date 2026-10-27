import { entryTags } from '../../public/entry-tags'
export function extractTags(value = '') {
  return entryTags(typeof value === 'object' ? value : { remark: value })
}

export function getPureRemark(remark = '') {
  if (remark && typeof remark === 'object') {
    if (Array.isArray(remark.tags) && remark.tagsVersion !== 0) return remark.remark || ''
    remark = remark.remark
  }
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
