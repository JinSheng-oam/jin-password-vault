import { isInsecurePage, rankAccountForUrl, sortAccountsForUrl } from '../matching'
import { hasStoredPairing, callBridge, getPreferences, getVaultMode } from './runtime'
import { activeTab, sanitizeTab } from './tabs'
import { getSessionMaps, captureIsFresh } from './state'

export const getSnapshotCurrent = async (preferencesRequest = null) => {
  const [paired, tab] = await Promise.all([hasStoredPairing(), activeTab()])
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
    preferencesRequest || getPreferences()
  ])
  const rawPending = tab && maps.pendingLogins[String(tab.id)]
  let pending = null
  if (captureIsFresh(rawPending)) {
    const existing = accounts.find(
      (account) => account.username === rawPending.username && rankAccountForUrl(account, rawPending.url) > 0
    )
    pending = {
      captureId: rawPending.captureId,
      title: existing?.title || rawPending.title || new URL(rawPending.url).hostname,
      remark: existing?.remark || '',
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

export const getSnapshot = async () => {
  const preferencesRequest = getPreferences()
  const [snapshot, preferences, shortcuts, vaultMode, local] = await Promise.all([
    getSnapshotCurrent(preferencesRequest),
    preferencesRequest,
    chrome.commands.getAll(),
    getVaultMode(),
    chrome.storage.local.get('standaloneVault')
  ])
  return {
    ...snapshot,
    preferences,
    shortcuts,
    vaultMode,
    standaloneExists: Boolean(local.standaloneVault)
  }
}
