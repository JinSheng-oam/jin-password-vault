import { entryTags } from '../../public/entry-tags'

export function extractTags(value = '') {
  return typeof value === 'object' && value ? entryTags(value) : []
}

export function getPureRemark(remark = '') {
  if (remark && typeof remark === 'object') {
    return String(remark.remark || '')
  }
  return String(remark || '')
}
