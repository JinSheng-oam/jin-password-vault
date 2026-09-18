// 帐号列表排序：手动顺序由拖动维护，其余模式只影响显示顺序，不写回数据库
export const SORT_MODES = ['manual', 'title', 'username', 'created', 'updated']

export const SORT_MODE_LABELS = {
  manual: '手动排序',
  title: '按标题',
  username: '按用户名',
  created: '按创建时间',
  updated: '按修改时间'
}

export const SORT_STORAGE_KEYS = {
  mode: 'accountList.sortMode',
  order: 'accountList.sortOrder'
}

export function normalizeSortMode (mode) {
  return SORT_MODES.includes(mode) ? mode : 'manual'
}

export function normalizeSortOrder (order) {
  return order === 'desc' ? 'desc' : 'asc'
}

export function readSortPreference (storage) {
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : null)
  if (!target) return { mode: 'manual', order: 'asc' }
  try {
    return {
      mode: normalizeSortMode(target.getItem(SORT_STORAGE_KEYS.mode)),
      order: normalizeSortOrder(target.getItem(SORT_STORAGE_KEYS.order))
    }
  } catch (error) {
    return { mode: 'manual', order: 'asc' }
  }
}

export function saveSortPreference ({ mode, order }, storage) {
  const target = storage || (typeof window !== 'undefined' ? window.localStorage : null)
  if (!target) return false
  try {
    target.setItem(SORT_STORAGE_KEYS.mode, normalizeSortMode(mode))
    target.setItem(SORT_STORAGE_KEYS.order, normalizeSortOrder(order))
    return true
  } catch (error) {
    return false
  }
}

export function getSortLabel (mode, order) {
  const normalizedMode = normalizeSortMode(mode)
  if (normalizedMode === 'manual') return SORT_MODE_LABELS.manual + '（拖动）'
  return SORT_MODE_LABELS[normalizedMode] + (normalizeSortOrder(order) === 'desc' ? ' · 降序' : ' · 升序')
}

const readListText = (decryptAccountDic, account, field) => {
  const item = decryptAccountDic && decryptAccountDic[account._id]
  const value = item ? item[field] : ''
  return typeof value === 'string' ? value.trim() : ''
}

const readAccountTime = (account, mode) => {
  const value = mode === 'updated' ? (account.updateAt || account.createAt) : account.createAt
  return Number(value) || 0
}

const buildSortKey = (account, mode, decryptAccountDic) => {
  if (mode === 'title' || mode === 'username') {
    const text = readListText(decryptAccountDic, account, mode)
    return { empty: !text, text }
  }
  const time = readAccountTime(account, mode)
  return { empty: !time, time }
}

export function sortAccounts (accounts, mode, order, decryptAccountDic) {
  if (!Array.isArray(accounts)) return []
  const normalizedMode = normalizeSortMode(mode)
  if (normalizedMode === 'manual') return accounts
  const direction = normalizeSortOrder(order) === 'desc' ? -1 : 1
  return accounts
    .map((account, index) => ({ account, index, key: buildSortKey(account, normalizedMode, decryptAccountDic) }))
    .sort((left, right) => {
      // 缺少信息的帐号固定排在最后，不随升降序翻转
      if (left.key.empty !== right.key.empty) return left.key.empty ? 1 : -1
      let result
      if (normalizedMode === 'title' || normalizedMode === 'username') {
        result = left.key.text.localeCompare(right.key.text, 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })
      } else {
        result = left.key.time === right.key.time ? 0 : (left.key.time < right.key.time ? -1 : 1)
      }
      if (result === 0) return left.index - right.index
      return result * direction
    })
    .map(item => item.account)
}
