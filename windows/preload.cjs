const { contextBridge, ipcRenderer } = require('electron')

const listeners = new Set()
let nextAiProgressId = 0
const invokeAi = async (channel, params, onProgress) => {
  if (typeof onProgress !== 'function') return ipcRenderer.invoke(channel, params || {})
  const progressId = ++nextAiProgressId
  const forward = (_, message) => {
    if (message.progressId === progressId) {
      try { onProgress(message.progress) } catch (_) {}
    }
  }
  ipcRenderer.on('desktop:ai-progress', forward)
  try { return await ipcRenderer.invoke(channel, { ...params, progressId }) } finally {
    ipcRenderer.removeListener('desktop:ai-progress', forward)
  }
}
ipcRenderer.on('desktop:event', (_, message) => {
  for (const listener of listeners) {
    try { listener(message.event, message.payload) } catch (_) {}
  }
})

contextBridge.exposeInMainWorld('passwordDesk', Object.freeze({
  status: () => ipcRenderer.invoke('desktop:status'),
  checkUpdate: () => ipcRenderer.invoke('desktop:update-check'),
  downloadUpdate: version => ipcRenderer.invoke('desktop:update-download', String(version || '')),
  installUpdate: version => ipcRenderer.invoke('desktop:update-install', String(version || '')),
  onUpdateProgress: listener => {
    const forward = (_, percent) => listener(percent)
    ipcRenderer.on('desktop:update-progress', forward)
    return () => ipcRenderer.removeListener('desktop:update-progress', forward)
  },
  heartbeat: () => ipcRenderer.invoke('desktop:heartbeat'),
  createLocal: password => ipcRenderer.invoke('desktop:create-local', String(password || '')),
  connect: options => ipcRenderer.invoke('desktop:connect', options),
  unlock: password => ipcRenderer.invoke('desktop:unlock', String(password || '')),
  quickUnlockStatus: () => ipcRenderer.invoke('desktop:quick-unlock-status'),
  quickUnlockEnable: options => ipcRenderer.invoke('desktop:quick-unlock-enable', options || {}),
  quickUnlockDisable: () => ipcRenderer.invoke('desktop:quick-unlock-disable'),
  unlockWithQuickUnlock: options => ipcRenderer.invoke('desktop:quick-unlock-unlock', options || {}),
  lock: () => ipcRenderer.invoke('desktop:lock'),
  resetVault: () => ipcRenderer.invoke('desktop:reset-vault'),
  call: (method, params) => ipcRenderer.invoke('desktop:rpc', method, params || {}),
  importUtools: password => ipcRenderer.invoke('desktop:import-utools', String(password || '')),
  detectUtools: () => ipcRenderer.invoke('desktop:detect-utools'),
  pickUtoolsFile: () => ipcRenderer.invoke('desktop:pick-utools-file'),
  initFromUtools: options => ipcRenderer.invoke('desktop:init-from-utools', options || {}),
  importEncrypted: () => ipcRenderer.invoke('desktop:import-encrypted'),
  exportEncrypted: masterPassword => ipcRenderer.invoke('desktop:export-encrypted', masterPassword === undefined ? undefined : String(masterPassword || '')),
  copyText: text => ipcRenderer.invoke('desktop:copy', String(text || '')),
  copyAccountField: (accountId, field) => ipcRenderer.invoke('desktop:copy-account-field', String(accountId || ''), field),
  getPreferences: () => ipcRenderer.invoke('desktop:get-preferences'),
  cliDiagnostics: params => ipcRenderer.invoke('desktop:cli-diagnostics', params || {}),
  savePreferences: prefs => ipcRenderer.invoke('desktop:save-preferences', prefs || {}),
  setAutoLock: policy => ipcRenderer.invoke('desktop:set-auto-lock', policy || {}),
  setStartup: enabled => ipcRenderer.invoke('desktop:set-startup', Boolean(enabled)),
  setShortcut: accelerator => ipcRenderer.invoke('desktop:set-shortcut', String(accelerator || '')),
  show: () => ipcRenderer.invoke('desktop:show'),
  requestQuickPicker: () => ipcRenderer.invoke('desktop:request-quick-picker'),
  hideQuickPicker: () => ipcRenderer.invoke('desktop:hide-quick-picker'),
  openExternal: url => ipcRenderer.invoke('desktop:open-external', String(url || '')),
  minimize: () => ipcRenderer.invoke('desktop:window-minimize'),
  maximize: () => ipcRenderer.invoke('desktop:window-maximize'),
  isMaximized: () => ipcRenderer.invoke('desktop:window-is-maximized'),
  closeWindow: () => ipcRenderer.invoke('desktop:window-close'),
  ai: Object.freeze({
    analyzeImport: (input, onProgress) => invokeAi('desktop:ai-import', input, onProgress),
    getSettings: () => ipcRenderer.invoke('desktop:ai-settings'),
    saveSettings: settings => ipcRenderer.invoke('desktop:ai-save-settings', settings || {}),
    listModels: options => ipcRenderer.invoke('desktop:ai-list-models', options || {}),
    context: options => ipcRenderer.invoke('desktop:ai-context', options || {}),
    analyze: (options, onProgress) => invokeAi('desktop:ai-analyze', options, onProgress),
    validate: options => ipcRenderer.invoke('desktop:ai-validate', options || {}),
    apply: options => ipcRenderer.invoke('desktop:ai-apply', options || {}),
    undoLast: () => ipcRenderer.invoke('desktop:ai-undo'),
    recover: () => ipcRenderer.invoke('desktop:ai-recover'),
    canUndo: () => ipcRenderer.invoke('desktop:ai-can-undo'),
    randomPassword: () => ipcRenderer.invoke('desktop:ai-random-password'),
    listConversations: () => ipcRenderer.invoke('desktop:ai-list-conversations'),
    saveConversation: value => ipcRenderer.invoke('desktop:ai-save-conversation', value || {}),
    deleteConversation: id => ipcRenderer.invoke('desktop:ai-delete-conversation', String(id || '')),
    clearConversations: () => ipcRenderer.invoke('desktop:ai-clear-conversations'),
    close: () => ipcRenderer.invoke('desktop:ai-close')
  }),
  onEvent: listener => {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
}))
