import { rankAccountForUrl, sortAccountsForUrl } from '../matching'
import { isExcludedSite } from '../preferences'
import { hasStoredPairing, callBridge, getPreferences } from './runtime'
import { getSessionMaps, captureIsFresh, setPendingBadge, notifyCaptureChanged, withSessionMutation } from './state'

export const isUnchangedSavedLogin = async (url, username, password) => {
  if (!username) return false
  try {
    if (!(await hasStoredPairing())) return false
    const accounts = await callBridge('accounts.search', { query: '' })
    const matching = sortAccountsForUrl(accounts, url)
      .filter((account) => account.matchRank === 3 && account.username === username)
      .slice(0, 5)
    for (const account of matching) {
      const saved = await callBridge('accounts.get', { id: account.id })
      try {
        if (saved.password === password) return true
      } finally {
        saved.password = ''
      }
    }
  } catch (error) {}
  return false
}

export const savePendingLogin = async (payload) => {
  const maps = await getSessionMaps()
  const key = String(payload.tabId)
  const pending = maps.pendingLogins[key]
  if (!captureIsFresh(pending)) throw new Error('待保存登录信息已过期，请重新登录')
  if (!payload.captureId || pending.captureId !== payload.captureId)
    throw new Error('登录信息已更新，请核对最新记录后再保存')
  const fields = {}
  for (const [field, label, maxLength] of [['title', '标题', 4096], ['username', '用户名', 4096], ['remark', '备注', 20000]]) {
    if (payload[field] === undefined) continue
    if (typeof payload[field] !== 'string' || payload[field].length > maxLength) throw new Error(label + '格式无效或过长')
    fields[field] = field === 'remark' ? payload[field] : payload[field].trim()
  }
  if (fields.title === '') throw new Error('请输入标题')
  let result = null
  if (payload.mode === 'update' && payload.accountId) {
    const account = await callBridge('accounts.get', { id: payload.accountId })
    try {
      if (account.username !== pending.username || rankAccountForUrl(account, pending.url) === 0) {
        throw new Error('匹配账号已变化，请刷新后重新核对')
      }
      result = await callBridge('accounts.update', {
        ...account,
        ...fields,
        id: account.id,
        expectedRev: account.rev,
        password: pending.password
      })
    } finally {
      account.password = ''
    }
  } else {
    let targetGroupId = payload.groupId === '__NEW__' ? '' : payload.groupId
    const trimmedNewGroup = typeof payload.newGroupName === 'string' ? payload.newGroupName.trim() : ''
    if (trimmedNewGroup) {
      const created = await callBridge('groups.create', { name: trimmedNewGroup, parentId: '' })
      targetGroupId = created.id
    }
    if (!targetGroupId) {
      throw new Error('请选择有效的保存分组或输入新分组名称')
    }
    result = await callBridge('accounts.create', {
      groupId: targetGroupId,
      title: pending.title || new URL(pending.url).hostname,
      username: pending.username,
      password: pending.password,
      link: pending.url,
      remark: '',
      ...fields
    })
  }
  pending.password = ''
  delete maps.pendingLogins[key]
  await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
  await setPendingBadge(payload.tabId, false)
  await notifyCaptureChanged(payload.tabId)
  return { saved: true, mode: payload.mode, account: result }
}

export const dismissPendingLogin = async (payload) => {
  const maps = await getSessionMaps()
  const key = String(payload.tabId)
  const pending = maps.pendingLogins[key]
  if (!pending || !payload.captureId || pending.captureId !== payload.captureId) {
    throw new Error('登录信息已更新，请核对最新记录后再忽略')
  }
  pending.password = ''
  delete maps.pendingLogins[key]
  await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
  await setPendingBadge(payload.tabId, false)
  await notifyCaptureChanged(payload.tabId)
  return { dismissed: true }
}

export const contentCapture = async (sender, captureId) => {
  if (sender.tab.incognito) return null
  const maps = await getSessionMaps()
  const pending = maps.pendingLogins[String(sender.tab.id)]
  if (!captureIsFresh(pending)) return null
  if (pending.frameId !== sender.frameId || new URL(sender.url).origin !== new URL(pending.url).origin) return null
  if (captureId && pending.captureId !== captureId) throw new Error('登录信息已更新，请核对最新记录后再保存')
  return pending
}

export const getCapturePrompt = async (sender) => {
  const preferences = await getPreferences()
  if (!preferences.promptToSave || isExcludedSite(preferences, sender.url)) return null
  const pending = await contentCapture(sender)
  if (!pending) return null
  let connection = 'locked'
  let groups = []
  let existing = null
  try {
    if ((await hasStoredPairing()) && (await callBridge('session.status')).unlocked) {
      const [vaultGroups, accounts] = await Promise.all([
        callBridge('groups.list'),
        callBridge('accounts.search', { query: '' })
      ])
      groups = vaultGroups.map((group) => ({ id: group.id, name: group.name }))
      existing = accounts.find(
        (account) => account.username === pending.username && rankAccountForUrl(account, pending.url) === 3
      )
      connection = 'unlocked'
    }
  } catch (_) {}
  return {
    captureId: pending.captureId,
    username: pending.username,
    title: existing?.title || pending.title || new URL(pending.url).hostname,
    remark: existing?.remark || '',
    origin: new URL(pending.url).origin,
    mode: existing ? 'update' : 'create',
    existingAccountId: existing?.id || '',
    groups,
    connection,
    themeStyle: preferences.themeStyle || 'extension'
  }
}

export const handleCapturePrompt = (message, sender) =>
  withSessionMutation(async () => {
    const payload = message.payload || {}
    const pending = await contentCapture(sender, payload.captureId)
    if (!pending || !payload.captureId) throw new Error('待保存登录信息已过期，请重新登录')
    const tab = await chrome.tabs.get(sender.tab.id)
    if (!tab.active || tab.url !== sender.tab.url) throw new Error('当前页面已变化，请重新核对')
    if (message.type === 'DISMISS_CAPTURE_PROMPT')
      return dismissPendingLogin({ tabId: tab.id, captureId: pending.captureId })
    const prompt = await getCapturePrompt(sender)
    if (!prompt || prompt.connection !== 'unlocked') throw new Error('请先在扩展中解锁密码库，再确认保存')
    if (payload.mode !== prompt.mode || (prompt.mode === 'update' && payload.accountId !== prompt.existingAccountId))
      throw new Error('匹配账号已变化，请重新核对')
    const trimmedNewGroup = typeof payload.newGroupName === 'string' ? payload.newGroupName.trim() : ''
    const hasValidGroup =
      payload.groupId &&
      payload.groupId !== '__NEW__' &&
      prompt.groups.some((group) => group.id === payload.groupId)
    if (prompt.mode === 'create' && !hasValidGroup && !trimmedNewGroup)
      throw new Error('请选择有效的保存分组或输入新分组名称')
    await savePendingLogin({
      tabId: tab.id,
      captureId: pending.captureId,
      mode: prompt.mode,
      accountId: prompt.existingAccountId,
      groupId: hasValidGroup ? payload.groupId : '',
      newGroupName: hasValidGroup ? '' : trimmedNewGroup,
      title: payload.title,
      username: payload.username,
      remark: payload.remark
    })
    // Never return an account response (which may contain a password) to a page.
    return { saved: true, mode: prompt.mode }
  })
