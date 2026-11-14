import { setTrustedStorage, startupRecovery, getVaultMode, standalone } from './background/runtime'
import { expirePendingLogins, withSessionMutation, getSessionMaps } from './background/state'
import { handleContentMessage, handleUiMessage } from './background/routes'
import { performBrowserAction, configureContextMenus } from './background/actions'

setTrustedStorage()

chrome.runtime.onInstalled.addListener(setTrustedStorage)

chrome.alarms.create('standalone-webdav-sync', { periodInMinutes: 1 })
const wakeSync = async () => {
  await startupRecovery
  if ((await getVaultMode()) === 'standalone') await standalone.wake()
}
self.addEventListener('online', () => wakeSync().catch(() => {}))
chrome.windows.onFocusChanged.addListener(windowId => { if (windowId !== chrome.windows.WINDOW_ID_NONE) wakeSync().catch(() => {}) })

chrome.idle.setDetectionInterval(15)

chrome.idle.onStateChanged.addListener(async (state) => {
  await startupRecovery
  if (state === 'locked' && (await getVaultMode()) === 'standalone') await standalone.lockOnSystemLock()
})

chrome.runtime.onStartup.addListener(async () => {
  await startupRecovery
})

chrome.alarms.onAlarm.addListener(async (alarm) => {
  await startupRecovery
  if (alarm.name === 'clear-clipboard') {
    const { pendingClipboardClear } = await chrome.storage.session.get('pendingClipboardClear')
    if (pendingClipboardClear?.digest) {
      await chrome.runtime
        .sendMessage({
          source: 'utpm-service',
          type: 'CLEAR_CLIPBOARD_IF_MATCH',
          payload: { digest: pendingClipboardClear.digest }
        })
        .then(async () => {
          await chrome.storage.session.remove('pendingClipboardClear')
        })
        .catch(() => {})
    }
    return
  }
  if (alarm.name !== 'standalone-webdav-sync') return
  await expirePendingLogins()
  if ((await getVaultMode()) !== 'standalone') return
  if ((await standalone.call('session.status')).unlocked) {
    try {
      await standalone.call('sync.wake')
    } catch (_) {}
  }
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const task =
    message && message.source === 'utpm-content'
      ? handleContentMessage(message, sender)
      : handleUiMessage(message || {}, sender)
  task
    .then((result) => sendResponse({ ok: true, result }))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: { code: error.code || 'EXTENSION_ERROR', message: error.message || '扩展操作失败' }
      })
    })
  return true
})

chrome.tabs.onRemoved.addListener((tabId) => {
  withSessionMutation(async () => {
    const maps = await getSessionMaps()
    if (maps.pendingLogins[String(tabId)]) maps.pendingLogins[String(tabId)].password = ''
    delete maps.pendingLogins[String(tabId)]
    Object.keys(maps.formFrames).forEach((key) => {
      if (maps.formFrames[key].tabId === tabId) delete maps.formFrames[key]
    })
    await chrome.storage.session.set(maps)
    const stages = (await chrome.storage.session.get('loginStages')).loginStages || {}
    Object.keys(stages)
      .filter((key) => key.startsWith(`${tabId}:`))
      .forEach((key) => {
        delete stages[key]
      })
    await chrome.storage.session.set({ loginStages: stages })
  }).catch(() => {})
})

chrome.commands.onCommand.addListener((command) => performBrowserAction(command))

chrome.contextMenus.onClicked.addListener((info) =>
  performBrowserAction(String(info.menuItemId), { frameId: info.frameId, frameUrl: info.frameUrl || info.pageUrl })
)

chrome.runtime.onInstalled.addListener(() => configureContextMenus().catch(() => {}))

chrome.runtime.onInstalled.addListener(async () => {
  const tabs = await chrome.tabs.query({})
  await Promise.allSettled(
    tabs
      .filter((tab) => /^https?:\/\//i.test(tab.url || ''))
      .map((tab) =>
        chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content-script.js'] })
      )
  )
})

configureContextMenus().catch(() => {})
