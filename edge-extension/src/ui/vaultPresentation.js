import { normalizeTotpConfig } from '../../../public/entry-policy'

export const emptyAccount = (groupId = '', templateType = 'login') => ({
  id: '',
  rev: '',
  groupId,
  templateType,
  title: '',
  username: '',
  password: '',
  link: '',
  uris: [],
  totp: '',
  totpConfig: normalizeTotpConfig(),
  cardholder: '',
  number: '',
  expMonth: '',
  expYear: '',
  cvv: '',
  pin: '',
  content: '',
  fullName: '',
  idNumber: '',
  phone: '',
  email: '',
  address: '',
  remark: '',
  tags: [],
  customFields: [],
  passkeys: []
})

export const ACCOUNT_SORT_STORAGE_KEY = 'vault.accountSort'

export const EDGE_THEME_TOKENS = {
  extension: {
    light: {
      colorPrimary: '#2563eb',
      colorBgBase: '#edf3f9',
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorText: '#0f172a',
      colorTextSecondary: '#475569',
      colorBorder: '#cbd5e1',
      borderRadius: 8
    },
    dark: {
      colorPrimary: '#60a5fa',
      colorBgBase: '#0f172a',
      colorBgContainer: '#111827',
      colorBgElevated: '#1e293b',
      colorText: '#e2e8f0',
      colorTextSecondary: '#94a3b8',
      colorBorder: '#334155',
      borderRadius: 8
    }
  },
  windows: {
    light: {
      colorPrimary: '#9e3a34',
      colorBgBase: '#f3ede1',
      colorBgContainer: '#faf7ef',
      colorBgElevated: '#faf7ef',
      colorText: '#23201a',
      colorTextSecondary: '#625b50',
      colorBorder: '#dfd6c4',
      borderRadius: 3
    }
  },
  classic: {
    light: {
      colorPrimary: '#18181b',
      colorBgBase: '#f4f4f6',
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorText: '#18181b',
      colorTextSecondary: '#71717a',
      colorBorder: '#e4e4e7',
      borderRadius: 6
    }
  }
}

export const ACCOUNT_SORT_OPTIONS = [
  { value: 'default', label: '默认顺序' },
  { value: 'title', label: '按标题' },
  { value: 'recent', label: '按最近使用' },
  { value: 'favorite', label: '收藏优先' },
  { value: 'group', label: '按分组' }
]

const zhCollator = typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
  ? new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'accent' })
  : null

export const compareText = (left, right) => {
  const a = String(left || '')
  const b = String(right || '')
  if (a === b) return 0
  return zhCollator
    ? zhCollator.compare(a, b)
    : a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })
}

export const sortAccountList = (accounts, mode) => {
  const list = Array.isArray(accounts) ? accounts.slice() : []
  if (list.length <= 1) return list
  if (mode === 'title') return list.sort((left, right) => compareText(left.title, right.title))
  if (mode === 'recent') {
    const timeKey = (item) => Number(item.lastUsedAt || item.updateAt || item.createAt || 0)
    return list.sort((left, right) => {
      const leftTime = timeKey(left)
      const rightTime = timeKey(right)
      if (leftTime === rightTime) return compareText(left.title, right.title)
      return rightTime - leftTime
    })
  }
  if (mode === 'favorite') {
    return list.sort((left, right) => {
      if (Boolean(left.favorite) !== Boolean(right.favorite)) return left.favorite ? -1 : 1
      return compareText(left.title, right.title)
    })
  }
  if (mode === 'group') {
    const groupLabels = new Map()
    for (const item of list) {
      groupLabels.set(item, Array.isArray(item.groupPath) && item.groupPath.length ? item.groupPath.join(' / ') : '')
    }
    return list.sort((left, right) => {
      const groupCompare = compareText(groupLabels.get(left), groupLabels.get(right))
      if (groupCompare !== 0) return groupCompare
      return compareText(left.title, right.title)
    })
  }
  return list
}
