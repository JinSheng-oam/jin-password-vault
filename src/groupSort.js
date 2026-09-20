// 分组排序：手动顺序由 sort 字段记录（拖动同级调整），其余模式只影响显示顺序
import { createSortPreference, normalizeSortOrder } from './sortPreference'

export const GROUP_SORT_MODES = ['manual', 'name', 'count']

export const GROUP_SORT_MODE_LABELS = {
  manual: '手动排序',
  name: '按名称',
  count: '按帐号数量'
}

export const GROUP_SORT_STORAGE_KEYS = {
  mode: 'groupTree.sortMode',
  order: 'groupTree.sortOrder'
}

const preference = createSortPreference({
  modes: GROUP_SORT_MODES,
  fallbackMode: 'name',
  modeKey: GROUP_SORT_STORAGE_KEYS.mode,
  orderKey: GROUP_SORT_STORAGE_KEYS.order
})

export const normalizeGroupSortMode = mode => preference.normalizeMode(mode)
export const readGroupSortPreference = storage => preference.read(storage)
export const saveGroupSortPreference = (value, storage) => preference.save(value, storage)
export { normalizeSortOrder }

export function getGroupSortLabel (mode, order) {
  const normalized = normalizeGroupSortMode(mode)
  if (normalized === 'manual') return GROUP_SORT_MODE_LABELS.manual + '（拖动同级）'
  return GROUP_SORT_MODE_LABELS[normalized] + (normalizeSortOrder(order) === 'desc' ? ' · 降序' : ' · 升序')
}

// 手动顺序保存在分组文档的 sort 字段，缺失时排在最后
export function getGroupSortValue (node) {
  if (!node) return null
  const value = Number(node.sort)
  return Number.isFinite(value) ? value : null
}

export function getGroupAccountCount (node, group2Accounts) {
  if (!node || !group2Accounts) return 0
  const accounts = group2Accounts[node._id]
  return Array.isArray(accounts) ? accounts.length : 0
}

const compareGroupName = (left, right) => (left || '').localeCompare(right || '', 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })

export function sortGroupNodes (nodes, mode, order, group2Accounts) {
  if (!Array.isArray(nodes)) return []
  const normalizedMode = normalizeGroupSortMode(mode)
  const indexed = nodes.map((node, index) => ({ node, index }))
  if (normalizedMode === 'manual') {
    return indexed
      .sort((left, right) => {
        const leftSort = getGroupSortValue(left.node)
        const rightSort = getGroupSortValue(right.node)
        if (leftSort === null && rightSort === null) return left.index - right.index
        if (leftSort === null) return 1
        if (rightSort === null) return -1
        if (leftSort !== rightSort) return leftSort - rightSort
        return left.index - right.index
      })
      .map(item => item.node)
  }
  const direction = normalizeSortOrder(order) === 'desc' ? -1 : 1
  return indexed
    .sort((left, right) => {
      let result
      if (normalizedMode === 'count') {
        const leftCount = getGroupAccountCount(left.node, group2Accounts)
        const rightCount = getGroupAccountCount(right.node, group2Accounts)
        result = leftCount === rightCount ? 0 : (leftCount < rightCount ? -1 : 1)
      } else {
        result = compareGroupName(left.node.name, right.node.name)
      }
      if (result === 0) return left.index - right.index
      return result * direction
    })
    .map(item => item.node)
}
