import { rankAccountForUrl, sortAccountsForUrl } from '../matching'
import { generatePassword } from '../ui-api'
import { callBridge, getPreferences, startupRecovery } from './runtime'
import { activeTab, findTargetFrame, assertCurrentFillTab } from './tabs'
import { fillAccount } from './fill'

export const openVault = async () => {
  try {
    await chrome.action.openPopup()
  } catch (_) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') })
  }
  return { requiresUnlock: true }
}

export const runBrowserAction = async (action, context = {}) => {
  if (action === 'open-vault') return openVault()
  if (action === 'lock-vault') {
    await callBridge('session.lock')
    await chrome.storage.session.remove(['loginStages', 'shortcutCycle'])
    const tabs = await chrome.tabs.query({})
    await Promise.allSettled(
      tabs.flatMap((tab) => [
        chrome.action.setBadgeText({ tabId: tab.id, text: '' }),
        chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'RECHECK_FORM_STATE' })
      ])
    )
    return { locked: true }
  }
  const tab = await activeTab()
  if (!tab || !/^https?:\/\//i.test(tab.url || '')) throw new Error('请在网站登录页使用此操作')
  const target = Number.isInteger(context.frameId)
    ? { frameId: context.frameId, url: context.frameUrl || tab.url }
    : await findTargetFrame(tab)
  const form = await chrome.tabs.sendMessage(
    tab.id,
    { source: 'utpm-service', type: 'DESCRIBE_FORM' },
    { frameId: target.frameId }
  )
  if (!form?.ok || form.result.url !== target.url || !form.result.formToken)
    throw new Error('未识别到登录输入框，请先点击目标输入框')
  if (action === 'generate-password') {
    const preferences = await getPreferences()
    if (context.password !== undefined) {
      await assertCurrentFillTab({ tabId: context.tabId, pageUrl: context.pageUrl })
      if (typeof context.password !== 'string' || context.password.length < 8 || context.password.length > 128)
        throw new Error('生成密码长度必须为 8–128 字符')
    }
    const password = context.password === undefined ? generatePassword(preferences.generator) : context.password
    const response = await chrome.tabs.sendMessage(
      tab.id,
      {
        source: 'utpm-service',
        type: 'FILL_GENERATED_PASSWORD',
        payload: { password, expectedFrameUrl: target.url, formToken: form.result.formToken }
      },
      { frameId: target.frameId }
    )
    if (!response?.ok) throw new Error(response?.error || '当前页面无法生成密码')
    return { generated: true }
  }
  if (!(await callBridge('session.status').catch(() => ({ unlocked: false }))).unlocked) return openVault()
  const preferences = await getPreferences()
  const accounts = await callBridge('accounts.search', { query: '' })
  const candidates = sortAccountsForUrl(accounts, target.url, preferences.matchDetection)
    .filter(
      (account) =>
        rankAccountForUrl(account, target.url) === 3 &&
        rankAccountForUrl(account, tab.url) === 3 &&
        /^https:\/\//i.test(target.url)
    )
    .sort((a, b) => Number(b.lastUsedAt || 0) - Number(a.lastUsedAt || 0) || a.id.localeCompare(b.id))
  if (!candidates.length) throw new Error('没有可直接填充的同源 HTTPS 账号，请打开扩展核对网站地址')
  const previous = (await chrome.storage.session.get('shortcutCycle')).shortcutCycle
  const ids = candidates.map((account) => account.id)
  const continuing =
    previous &&
    previous.tabId === tab.id &&
    previous.pageUrl === tab.url &&
    previous.frameId === target.frameId &&
    previous.frameUrl === target.url &&
    Date.now() - previous.createdAt < 15000 &&
    previous.ids.length === ids.length &&
    previous.ids.every((id) => ids.includes(id))
  const orderedIds = continuing ? previous.ids : ids
  const index = continuing ? (previous.index + 1) % orderedIds.length : 0
  const result = await fillAccount({ tabId: tab.id, pageUrl: tab.url, accountId: orderedIds[index] }, target)
  if (result.requiresConfirmation) throw new Error('网站地址已变化，请在扩展中重新核对')
  await chrome.storage.session.set({
    shortcutCycle: {
      tabId: tab.id,
      pageUrl: tab.url,
      frameId: target.frameId,
      frameUrl: target.url,
      ids: orderedIds,
      index,
      createdAt: Date.now()
    }
  })
  return { filled: true, index: index + 1, total: orderedIds.length }
}

export let menuTail = Promise.resolve()

// 等待创建真正完成并读取 lastError：既保证下一轮 removeAll 不会与未完成的创建交错，
// 也避免 service worker 重启时重复 id 产生 “Unchecked runtime.lastError”。
const createMenu = properties =>
  new Promise(resolve => {
    chrome.contextMenus.create(properties, () => {
      void chrome.runtime.lastError
      resolve()
    })
  })

export const configureContextMenus = () => {
  const task = menuTail.then(async () => {
    await chrome.contextMenus.removeAll()
    if (!(await getPreferences()).contextMenu) return
    await createMenu({ id: 'utpm-root', title: '密码助手', contexts: ['editable', 'action'] })
    for (const [id, title] of [
      ['fill-login', '填充登录账号（再次使用切换账号）'],
      ['generate-password', '生成并填入新密码'],
      ['open-vault', '打开密码库'],
      ['lock-vault', '锁定密码库']
    ]) {
      await createMenu({ id, parentId: 'utpm-root', title, contexts: ['editable', 'action'] })
    }
  })
  menuTail = task.catch(() => {})
  return task
}

export const performBrowserAction = async (action, context) => {
  try {
    await startupRecovery
    const result = await runBrowserAction(action, context)
    const tab = await activeTab()
    const text = result.generated
      ? '已填入新生成的密码，提交登录后可确认保存。'
      : result.filled
      ? `已填充匹配账号 ${result.index}/${result.total}，再次使用可切换账号。`
      : result.locked
      ? '密码库已锁定。'
      : ''
    if (tab && text)
      await chrome.tabs.sendMessage(tab.id, { source: 'utpm-service', type: 'AUTOFILL_STATUS', text }).catch(() => {})
  } catch (error) {
    const tab = await activeTab()
    if (tab)
      await chrome.tabs
        .sendMessage(tab.id, {
          source: 'utpm-service',
          type: 'AUTOFILL_STATUS',
          text: error.message || '操作失败，请打开扩展重试'
        })
        .catch(() => {})
  }
}
