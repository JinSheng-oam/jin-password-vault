import { getSessionMaps } from './state'

export const activeTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  return tabs[0] || null
}

export const safeWindowDimension = (value, fallback, minimum, maximum) => {
  const dimension = Number(value)
  return Math.max(minimum, Math.min(maximum, Number.isFinite(dimension) ? Math.round(dimension) : fallback))
}

export const sanitizeTab = (tab) =>
  tab ? { id: tab.id, windowId: tab.windowId, url: tab.url || '', title: tab.title || '' } : null

export const assertUiSender = (sender) => {
  const expectedPrefix = 'chrome-extension://' + chrome.runtime.id + '/'
  if (!sender || sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(expectedPrefix)) {
    throw new Error('不允许的扩展消息来源')
  }
}

export const findTargetFrame = async (tab) => {
  const { formFrames } = await getSessionMaps()
  const frames = Object.values(formFrames)
    .filter(
      (item) =>
        item.tabId === tab.id &&
        (item.hasPassword || item.hasUsername) &&
        (item.frameId !== 0 || item.url === tab.url) &&
        Date.now() - item.updatedAt < 10 * 60 * 1000
    )
    .sort(
      (a, b) =>
        Number(a.frameId !== 0) - Number(b.frameId !== 0) ||
        Number(b.hasPassword) - Number(a.hasPassword) ||
        b.updatedAt - a.updatedAt
    )
  return frames[0] || { frameId: 0, url: tab.url }
}

export const assertCurrentFillTab = async (payload) => {
  const active = await activeTab()
  if (!active || active.id !== payload.tabId || !/^https?:\/\//i.test(active.url || '')) {
    throw new Error('当前标签页已变化，请在目标网页重试')
  }
  if (!payload.pageUrl || active.url !== payload.pageUrl) {
    throw new Error('页面地址已变化，请核对后重试')
  }
  return active
}

export const currentContentTab = async (sender, pageUrl, automatic) => {
  if (!pageUrl || pageUrl !== sender.url || !/^https:\/\//i.test(pageUrl)) {
    throw new Error('登录页面已变化，请重新核对')
  }
  const tab = automatic
    ? await assertCurrentFillTab({ tabId: sender.tab.id, pageUrl: sender.tab.url })
    : await chrome.tabs.get(sender.tab.id)
  if (!tab.active || tab.url !== sender.tab.url || (tab.incognito && automatic)) {
    throw new Error('当前标签页已变化，请在目标网页重试')
  }
  if (automatic && sender.frameId !== 0) throw new Error('嵌入式登录框需要手动选择账号')
  return tab
}
