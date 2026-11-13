import { planBrowserImport } from '../public/browser-import-plan'
import { isLoginEntry } from '../public/entry-policy'

export const normalizeMatchText = (value) => String(value || '').trim().toLocaleLowerCase()

// Passwords stay in the renderer and are resolved only for accounts with the same username.
export const findDuplicateAccount = (account, existingAccounts, passwordCache) => {
  const title = normalizeMatchText(account.title)
  const username = normalizeMatchText(account.username)
  const link = normalizeMatchText(account.link)
  const password = String(account.password || '')
  if (!username && !title && !link) return null
  let metadataMatch = null
  for (const existing of existingAccounts || []) {
    const existingTitle = normalizeMatchText(existing.title)
    const existingUsername = normalizeMatchText(existing.username)
    const existingLink = normalizeMatchText(existing.link)
    if (username && password && username === existingUsername) {
      let existingPassword = passwordCache.get(existing.id)
      if (existingPassword === undefined) {
        try {
          existingPassword = typeof existing.getPassword === 'function'
            ? String(existing.getPassword() || '')
            : String(existing.password || '')
        } catch (_) {
          existingPassword = ''
        }
        passwordCache.set(existing.id, existingPassword)
      }
      if (password === existingPassword) return { account: existing, reason: '用户名和密码相同' }
    }
    if (title && username && title === existingTitle && username === existingUsername) {
      metadataMatch = metadataMatch || { account: existing, reason: '标题和用户名相同' }
    }
    if (link && username && link === existingLink && username === existingUsername) {
      metadataMatch = metadataMatch || { account: existing, reason: '登录地址和用户名相同' }
    }
  }
  return metadataMatch
}

export const mergeBrowserCredentials = (result, sourceType, browserCredentials = []) => {
  if (sourceType !== 'browser_password' || !result || !Array.isArray(result.accounts)) return result
  const credentialMap = new Map((browserCredentials || []).map(item => [item.source_id, item]))
  const seen = new Set()
  if (result.accounts.length !== browserCredentials.length) {
    throw new Error('AI 返回的浏览器记录数量不一致，请重新分析或使用本地规则解析')
  }
  return {
    ...result,
    accounts: result.accounts.map(account => {
      const local = credentialMap.get(account.source_id)
      if (!local || seen.has(account.source_id)) {
        throw new Error('AI 返回未知或重复的浏览器记录标识，请重新分析')
      }
      seen.add(account.source_id)
      return { ...account, username: local.username, link: local.link, password: local.password }
    })
  }
}

export const classifyBrowserLocally = (accounts, existingAccounts = []) =>
  planBrowserImport(
    accounts,
    (existingAccounts || [])
      .filter(isLoginEntry)
      .map(existing => ({ ...existing, password: existing.getPassword ? existing.getPassword() : existing.password }))
  )

export const browserDecisionsFromRows = (rows) => {
  const reasons = {
    duplicate: '相同网站、用户名和密码',
    review: '相同网站和用户名，密码不同；可勾选另存一条',
    invalid: '缺少密码'
  }
  return rows.map(({ action }) => ({
    selected: action === 'create',
    action: action === 'create' ? 'create' : 'skip',
    browserAction: action,
    targetId: '',
    duplicateReason: reasons[action] || ''
  }))
}

export const buildImportDraftSync = (result, { sourceType = 'text', existingAccounts = [] } = {}) => {
  const logins = (existingAccounts || []).filter(isLoginEntry)
  const passwordCache = new Map()
  const draftGroups = ((result && result.groups) || []).map(group => ({
    path: Array.isArray(group.path) ? group.path.filter(Boolean) : [],
    reason: group.reason || ''
  }))
  const draftAccounts = ((result && result.accounts) || []).map(account => ({
    title: account.title || '',
    username: account.username || '',
    password: account.password || '',
    link: account.link || '',
    remark: account.remark || '',
    group_path: Array.isArray(account.group_path) ? account.group_path.filter(Boolean) : []
  }))

  if (sourceType === 'browser_password') {
    const rows = classifyBrowserLocally(draftAccounts, logins).rows
    return {
      draftGroups: [],
      draftAccounts,
      accountDecisions: browserDecisionsFromRows(rows)
    }
  }

  const seenCredentials = new Map()
  const accountDecisions = draftAccounts.map((account, index) => {
    const username = normalizeMatchText(account.username)
    const password = String(account.password || '')
    const credentialKey = username && password ? JSON.stringify([username, password]) : ''
    if (credentialKey && seenCredentials.has(credentialKey)) {
      const firstIndex = seenCredentials.get(credentialKey)
      return {
        selected: false,
        action: 'skip',
        targetId: '',
        targetTitle: '',
        duplicateReason: `与本次导入第 ${firstIndex + 1} 条记录的用户名和密码相同`
      }
    }
    if (credentialKey) seenCredentials.set(credentialKey, index)
    const duplicate = findDuplicateAccount(account, logins, passwordCache)
    return {
      selected: true,
      action: duplicate ? 'update' : 'create',
      targetId: duplicate ? duplicate.account.id : '',
      targetTitle: duplicate ? duplicate.account.title : '',
      duplicateReason: duplicate ? duplicate.reason : ''
    }
  })

  return { draftGroups, draftAccounts, accountDecisions }
}

export const buildImportDraft = async (result, { sourceType = 'text', existingAccounts = [], classifyBrowserImport } = {}) => {
  const draft = buildImportDraftSync(result, { sourceType, existingAccounts })
  if (sourceType === 'browser_password' && typeof classifyBrowserImport === 'function') {
    const rows = await classifyBrowserImport(draft.draftAccounts)
    draft.accountDecisions = browserDecisionsFromRows(rows)
  }
  return draft
}
