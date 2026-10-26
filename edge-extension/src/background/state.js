export const registerSurfaceHandoff = async (url) =>
  chrome.storage.session.set({
    extensionUiHandoff: { url: String(url || ''), expiresAt: Date.now() + 10000 }
  })

export const clearSurfaceHandoff = async (url) => {
  const { extensionUiHandoff } = await chrome.storage.session.get('extensionUiHandoff')
  if (extensionUiHandoff && extensionUiHandoff.url === String(url || ''))
    await chrome.storage.session.remove('extensionUiHandoff')
}

export const getSessionMaps = async () => {
  const data = await chrome.storage.session.get(['formFrames', 'pendingLogins'])
  return {
    formFrames: data.formFrames || {},
    pendingLogins: data.pendingLogins || {}
  }
}

export let sessionMutationTail = Promise.resolve()

export const withSessionMutation = (operation) => {
  const task = sessionMutationTail.then(operation)
  sessionMutationTail = task.catch(() => {})
  return task
}

export const CAPTURE_LIFETIME = 10 * 60 * 1000

export const captureIsFresh = (pending) => pending && Date.now() - pending.createdAt < CAPTURE_LIFETIME

export const notifyCaptureChanged = (tabId) =>
  chrome.tabs.sendMessage(tabId, { source: 'utpm-service', type: 'CAPTURE_CHANGED' }).catch(() => {})

export const expirePendingLogins = () =>
  withSessionMutation(async () => {
    const maps = await getSessionMaps()
    const expired = Object.keys(maps.pendingLogins).filter((key) => !captureIsFresh(maps.pendingLogins[key]))
    if (!expired.length) return
    for (const key of expired) {
      maps.pendingLogins[key].password = ''
      delete maps.pendingLogins[key]
    }
    await chrome.storage.session.set({ pendingLogins: maps.pendingLogins })
    await Promise.all(
      expired.map(async (key) => {
        await setPendingBadge(Number(key), false).catch(() => {})
        await notifyCaptureChanged(Number(key))
      })
    )
  })

export const setPendingBadge = async (tabId, hasPending) => {
  await chrome.action.setBadgeBackgroundColor({ color: '#047857', tabId })
  await chrome.action.setBadgeText({ text: hasPending ? '!' : '', tabId })
}
