// 帐号列表排序：手动顺序由拖动维护，其余模式只影响显示顺序，不写回数据库
import { createSortPreference, normalizeSortOrder } from './sortPreference'

export const SORT_MODES = ['manual', 'title', 'username', 'created', 'updated', 'recent', 'favorite']

export const SORT_MODE_LABELS = {
  manual: '手动排序',
  title: '按标题',
  username: '按用户名',
  created: '按创建时间',
  updated: '按修改时间',
  recent: '按最近使用',
  favorite: '收藏优先'
}

export const SORT_STORAGE_KEYS = {
  mode: 'accountList.sortMode',
  order: 'accountList.sortOrder'
}

const preference = createSortPreference({
  modes: SORT_MODES,
  fallbackMode: 'manual',
  modeKey: SORT_STORAGE_KEYS.mode,
  orderKey: SORT_STORAGE_KEYS.order
})

export const normalizeSortMode = mode => preference.normalizeMode(mode)
export const readSortPreference = storage => preference.read(storage)
export const saveSortPreference = (value, storage) => preference.save(value, storage)
export { normalizeSortOrder }

export function getSortLabel (mode, order) {
  const normalizedMode = normalizeSortMode(mode)
  if (normalizedMode === 'manual') return SORT_MODE_LABELS.manual + '（拖动）'
  if (normalizedMode === 'favorite') return SORT_MODE_LABELS.favorite + '（收藏在前，再按标题）'
  return SORT_MODE_LABELS[normalizedMode] + (normalizeSortOrder(order) === 'desc' ? ' · 降序' : ' · 升序')
}

const readListText = (decryptAccountDic, account, field) => {
  const item = decryptAccountDic && decryptAccountDic[account._id]
  const value = item ? item[field] : ''
  return typeof value === 'string' ? value.trim() : ''
}

const readAccountTime = (account, mode) => {
  let value = account.createAt
  if (mode === 'updated') value = account.updateAt || account.createAt
  if (mode === 'recent') value = account.lastUsedAt || account.updateAt || account.createAt
  return Number(value) || 0
}

const buildSortKey = (account, mode, decryptAccountDic) => {
  if (mode === 'favorite') {
    return {
      empty: false,
      group: account.favorite ? 0 : 1,
      text: readListText(decryptAccountDic, account, 'title')
    }
  }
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
  const indexed = accounts
    .map((account, index) => ({ account, index, key: buildSortKey(account, normalizedMode, decryptAccountDic) }))
  // 收藏优先只调整标题的升降序，收藏本身始终排在前面的位置
  if (normalizedMode === 'favorite') {
    return indexed
      .sort((left, right) => {
        if (left.key.group !== right.key.group) return left.key.group - right.key.group
        if (!left.key.text && !right.key.text) return left.index - right.index
        if (!left.key.text) return 1
        if (!right.key.text) return -1
        const result = left.key.text.localeCompare(right.key.text, 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })
        if (result === 0) return left.index - right.index
        return result * direction
      })
      .map(item => item.account)
  }
  return indexed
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
