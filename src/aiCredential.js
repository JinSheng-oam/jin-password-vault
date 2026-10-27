// Failed secure migration preserves the old value in preload; never fall back to reading it here.
export function readAiCredential () {
  try { return window.services.getSecureSetting('aiApiKey') || '' } catch (_) { return '' }
}
