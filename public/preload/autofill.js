'use strict'

const getNow = () => (window.performance && window.performance.now ? window.performance.now() : Date.now())

const waitForAutofill = (ms) => {
  const startedAt = getNow()
  while (getNow() - startedAt < ms) {}
}

const AUTOFILL_DELAY = {
  restoreWindow: 80,
  beforePaste: 60,
  afterPaste: 120,
  afterTab: 120,
  afterSubmit: 60
}

const recordAutofillTiming = (timings, label, startedAt) => {
  timings.push({
    label,
    ms: Math.round(getNow() - startedAt)
  })
}

const pasteTextToActiveWindow = async (text, isMacOs, timings, label) => {
  if (window.utools.paste) {
    const pasteStartedAt = getNow()
    window.utools.paste(String(text || ''))
    recordAutofillTiming(timings, label + ':utools.paste:call', pasteStartedAt)
    const sleepStartedAt = getNow()
    waitForAutofill(15)
    recordAutofillTiming(timings, label + ':utools.paste:sleep', sleepStartedAt)
    return
  }
  const copyStartedAt = getNow()
  window.utools.copyText(String(text || ''))
  recordAutofillTiming(timings, label + ':copyText', copyStartedAt)
  const copySleepStartedAt = getNow()
  waitForAutofill(AUTOFILL_DELAY.beforePaste)
  recordAutofillTiming(timings, label + ':copySleep', copySleepStartedAt)
  const hotkeyStartedAt = getNow()
  window.utools.simulateKeyboardTap('v', isMacOs ? 'command' : 'ctrl')
  recordAutofillTiming(timings, label + ':simulateKeyboardTap:v', hotkeyStartedAt)
  const hotkeySleepStartedAt = getNow()
  waitForAutofill(AUTOFILL_DELAY.afterPaste)
  recordAutofillTiming(timings, label + ':hotkeySleep', hotkeySleepStartedAt)
}

module.exports = { getNow, waitForAutofill, AUTOFILL_DELAY, recordAutofillTiming, pasteTextToActiveWindow }
