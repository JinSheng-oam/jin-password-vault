import { isInsecurePage, rankAccountForUrl, sortAccountsForUrl } from '../matching'
import { hasStoredPairing, callBridge, getPreferences, getVaultMode } from './runtime'
import { activeTab, sanitizeTab } from './tabs'
import { getSessionMaps, captureIsFresh } from './state'

export const getSnapshotCurrent = async () => {
  const paired = await hasStoredPairing()
  const tab = await activeTab()
  if (!paired)
    return {
      connection: 'unpaired',
      tab: sanitizeTab(tab),
      groups: [],
      accounts: [],
      matchedAccounts: [],
      pending: null
    }
  let session = null
  try {
    session = await callBridge('session.status')
  } catch (error) {
    return {
      connection: 'offline',
      error: error.message,
      tab: sanitizeTab(tab),
      groups: [],
      accounts: [],
      matchedAccounts: [],
      pending: null
    }
  }
  if (!session.unlocked) {
    return {
      connection: 'locked',
      session,
      tab: sanitizeTab(tab),
      groups: [],
      accounts: [],
      matchedAccounts: [],
      pending: null
    }
  }
  const [groups, accounts, maps, preferences] = await Promise.all([
    callBridge('groups.list'),
    callBridge('accounts.search', { query: '' }),
    getSessionMaps(),
    getPreferences()
  ])
  const rawPending = tab && maps.pendingLogins[String(tab.id)]
  let pending = null
  if (captureIsFresh(rawPending)) {
    const existing = accounts.find(
      (account) => account.username === rawPending.username && rankAccountForUrl(account, rawPending.url) > 0
    )
    pending = {
      captureId: rawPending.captureId,
      title: rawPending.title,
      username: rawPending.username,
      url: rawPending.url,
      createdAt: rawPending.createdAt,
      mode: existing ? 'update' : 'create',
      existingAccountId: existing ? existing.id : ''
    }
  }
  return {
    connection: 'unlocked',
    session,
    tab: sanitizeTab(tab),
    groups,
    accounts,
    matchedAccounts: tab ? sortAccountsForUrl(accounts, tab.url, preferences.matchDetection) : [],
    insecurePage: Boolean(tab && isInsecurePage(tab.url)),
    pending
  }
}

export const getSnapshot = async () => ({
  ...(await getSnapshotCurrent()),
  preferences: await getPreferences(),
  shortcuts: await chrome.commands.getAll(),
  vaultMode: await getVaultMode(),
  standaloneExists: Boolean((await chrome.storage.local.get('standaloneVault')).standaloneVault)
})
