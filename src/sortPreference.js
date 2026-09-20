// 列表排序偏好的通用读写：模式 + 方向，保存在 localStorage
export function normalizeSortOrder (order) {
  return order === 'desc' ? 'desc' : 'asc'
}

export function createSortPreference ({ modes, fallbackMode, modeKey, orderKey }) {
  const normalizeMode = mode => (modes.includes(mode) ? mode : fallbackMode)
  const defaults = () => ({ mode: fallbackMode, order: 'asc' })
  return {
    normalizeMode,
    read (storage) {
      const target = storage || (typeof window !== 'undefined' ? window.localStorage : null)
      if (!target) return defaults()
      try {
        return {
          mode: normalizeMode(target.getItem(modeKey)),
          order: normalizeSortOrder(target.getItem(orderKey))
        }
      } catch (error) {
        return defaults()
      }
    },
    save ({ mode, order }, storage) {
      const target = storage || (typeof window !== 'undefined' ? window.localStorage : null)
      if (!target) return false
      try {
        target.setItem(modeKey, normalizeMode(mode))
        target.setItem(orderKey, normalizeSortOrder(order))
        return true
      } catch (error) {
        return false
      }
    }
  }
}
