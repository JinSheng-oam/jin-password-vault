import { callBridge as callLocalBridge, hasStoredPairing as hasLocalPairing } from '../bridge-client'
import { createStandaloneVault } from '../standalone-vault'
import { normalizePreferences } from '../preferences'
import { createVaultStorage } from './vault-storage'

const vaultStorage = createVaultStorage(chrome.storage.local)
export const standalone = createStandaloneVault(vaultStorage, chrome.storage.session)
export const hasStandaloneVault = () => vaultStorage.exists()

export const getVaultMode = async () => {
  const { vaultMode } = await chrome.storage.local.get('vaultMode')
  if (vaultMode === 'standalone') return 'standalone'
  if (vaultMode === 'utools') return 'utools'
  return (await hasLocalPairing()) ? 'utools' : 'standalone'
}

export const callBridge = async (method, params = {}) =>
  (await getVaultMode()) === 'standalone' ? standalone.call(method, params) : callLocalBridge(method, params)

export const hasStoredPairing = async () =>
  (await getVaultMode()) === 'standalone'
    ? hasStandaloneVault()
    : hasLocalPairing()

export const getPreferences = async () =>
  normalizePreferences((await chrome.storage.local.get('extensionPreferences')).extensionPreferences)

export const startupRecovery = (async () => {
  const preferences = await getPreferences()
  const saved = (await chrome.storage.local.get('extensionPreferences')).extensionPreferences
  if (saved?.autoLockAction === 'logout') {
    try { await chrome.storage.local.set({ extensionPreferences: { ...saved, autoLockAction: 'lock' } }) } catch (_) { /* Normalization still enforces lock for this session. */ }
  }
  await standalone.setAutoLockPolicy(preferences.autoLockMode, preferences.autoLockMinutes, preferences.autoLockAction)
  const mode = await getVaultMode()
  const resumed = mode === 'standalone' ? await standalone.restoreSession() : { unlocked: false }
  if (resumed.unlocked) return
  const { standaloneSessionActive } = await chrome.storage.local.get('standaloneSessionActive')
  if (!standaloneSessionActive) return
  await chrome.storage.local.remove('standaloneSessionActive')
})()

export const setTrustedStorage = async () => {
  try {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
  } catch (error) {}
}
