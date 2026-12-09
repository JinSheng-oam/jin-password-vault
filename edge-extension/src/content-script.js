import { collectLoginRoots, extractCaptureDraft, fillCredential, fillGeneratedPassword, fillTotpCode, findLoginFields } from './content-core'
import { createInlinePicker } from './inline-picker'
import { createPasskeyPrompt } from './passkey-prompt'
import { createSavePrompt } from './save-prompt'

const isExtensionContextValid = () => {
  try {
    return Boolean(typeof chrome !== 'undefined' && chrome?.runtime?.id && chrome?.runtime?.onMessage?.addListener)
  } catch (_) {
    return false
  }
}

const sendRuntimeMessage = async message => {
  if (!isExtensionContextValid()) return null
  try {
    return await chrome.runtime.sendMessage(message)
  } catch (error) {
    if (error?.message?.includes('Extension context invalidated')) {
      return null
    }
    throw error
  }
}

const installContent = () => {
  if (!isExtensionContextValid()) return
  let reportTimer = null
  let lastFormSignature = ''
  let reportForce = false
  let reportSerial = 0
  let nextFieldToken = 0
  const fieldTokens = new WeakMap()
  const autoAttemptedFields = new WeakSet()
  const loginInputs = new Set()
  let lastFocusedField = null
  const loginFields = () => findLoginFields(document, lastFocusedField?.isConnected ? lastFocusedField : undefined, loginInputs)
  const anchorFor = fields => fields.password || fields.username || fields.totp
  const pickerField = fields => fields.totpOnly ? fields.totp : (lastFocusedField === fields.username ? fields.username : anchorFor(fields))
  const observedRoots = new Set()
  let structureObserver = null
  let fieldObserver = null
  let promptSerial = 0
  const passkeySessions = new Map()
  const postToPasskeyMain = (requestId, payload) => {
    window.postMessage(
      { channel: 'utpm-passkey-bridge', direction: 'to-page', requestId, ...payload },
      '*'
    )
  }
  const passkeyPrompt = createPasskeyPrompt({
    onUnlock: async (bgRequestId, password) => {
      const response = await sendRuntimeMessage({
        source: 'utpm-content',
        type: 'PASSKEY_UNLOCK',
        payload: { requestId: bgRequestId, password }
      })
      if (!response?.ok) throw new Error(response?.error?.message || '解锁失败，请重试')
      return response.result
    },
    onConfirm: async (bgRequestId, extra) => {
      const pageRequestId = passkeySessions.get(bgRequestId)
      const response = await sendRuntimeMessage({
        source: 'utpm-content',
        type: 'PASSKEY_CONFIRM',
        payload: { requestId: bgRequestId, ...extra }
      })
      if (!response?.ok) throw new Error(response?.error?.message || '通行密钥验证失败')
      passkeySessions.delete(bgRequestId)
      if (pageRequestId) postToPasskeyMain(pageRequestId, { credential: response.result.credential })
    },
    onCancel: (bgRequestId) => {
      const pageRequestId = passkeySessions.get(bgRequestId)
      passkeySessions.delete(bgRequestId)
      sendRuntimeMessage({ source: 'utpm-content', type: 'PASSKEY_CANCEL', payload: { requestId: bgRequestId } }).catch(() => {})
      if (pageRequestId) postToPasskeyMain(pageRequestId, { error: { name: 'NotAllowedError', message: '用户已取消通行密钥操作' } })
    },
    onFallback: (bgRequestId) => {
      const pageRequestId = passkeySessions.get(bgRequestId)
      passkeySessions.delete(bgRequestId)
      sendRuntimeMessage({ source: 'utpm-content', type: 'PASSKEY_CANCEL', payload: { requestId: bgRequestId } }).catch(() => {})
      if (pageRequestId) postToPasskeyMain(pageRequestId, { fallback: true })
    }
  })
  window.addEventListener('message', async (event) => {
    if (event.source !== window || !isExtensionContextValid()) return
    const data = event.data
    if (!data || data.channel !== 'utpm-passkey-bridge' || data.direction !== 'to-content' || !data.requestId) return
    const pageRequestId = String(data.requestId)
    if (data.action === 'abort') {
      for (const [bgId, mappedPageId] of passkeySessions.entries()) {
        if (mappedPageId === pageRequestId) {
          passkeySessions.delete(bgId)
          passkeyPrompt.hide()
          sendRuntimeMessage({ source: 'utpm-content', type: 'PASSKEY_CANCEL', payload: { requestId: bgId } }).catch(() => {})
        }
      }
      return
    }
    if (data.action === 'capability') {
      try {
        const response = await sendRuntimeMessage({ source: 'utpm-content', type: 'PASSKEY_CAPABILITY' })
        postToPasskeyMain(pageRequestId, { enabled: Boolean(response?.ok && response.result?.enabled) })
      } catch (_) {
        postToPasskeyMain(pageRequestId, { enabled: false })
      }
      return
    }
    if (data.action === 'create' || data.action === 'get') {
      try {
        const response = await sendRuntimeMessage({
          source: 'utpm-content',
          type: 'PASSKEY_BEGIN',
          payload: { action: data.action, options: data.payload || {} }
        })
        if (!response) {
          postToPasskeyMain(pageRequestId, { fallback: true })
          return
        }
        if (!response.ok) {
          postToPasskeyMain(pageRequestId, { error: response.error })
          return
        }
        if (response.result?.fallback) {
          postToPasskeyMain(pageRequestId, { fallback: true })
          return
        }
        const prompt = response.result?.prompt
        if (!prompt?.requestId) {
          postToPasskeyMain(pageRequestId, { fallback: true })
          return
        }
        passkeySessions.set(prompt.requestId, pageRequestId)
        passkeyPrompt.show(prompt)
      } catch (_) {
        postToPasskeyMain(pageRequestId, { fallback: true })
      }
    }
  })
  const savePrompt = createSavePrompt(async (type, payload) => {
    try {
      const response = await sendRuntimeMessage({ source: 'utpm-content', type, payload })
      if (!response?.ok) throw new Error(response?.error?.message || '保存失败，请重试')
    } finally {
      setTimeout(refreshCapturePrompt, 0)
    }
  })
  const refreshCapturePrompt = async () => {
    if (!isExtensionContextValid()) return
    const serial = ++promptSerial
    const pageUrl = location.href
    try {
      const response = await sendRuntimeMessage({ source: 'utpm-content', type: 'GET_CAPTURE_PROMPT' })
      if (serial === promptSerial && pageUrl === location.href) savePrompt.show(response?.ok ? response.result : null)
    } catch (_) {
      if (serial === promptSerial) savePrompt.hide()
    }
  }

  const isVisibleField = field => {
    if (!field || !field.isConnected || field.closest('[hidden], [aria-hidden="true"]')) return false
    const style = getComputedStyle(field)
    const rect = field.getBoundingClientRect()
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0
  }

  const tokenFor = field => {
    if (!field) return ''
    if (!fieldTokens.has(field)) fieldTokens.set(field, String(++nextFieldToken))
    return fieldTokens.get(field)
  }

  const picker = createInlinePicker(async (account, formToken) => {
    const response = await sendRuntimeMessage({
      source: 'utpm-content',
      type: 'INLINE_FILL',
      payload: { accountId: account.id, pageUrl: location.href, formToken }
    })
    if (!response || !response.ok) throw new Error(response && response.error && response.error.message || '填充失败，请重试')
  }, async () => {
    const response = await sendRuntimeMessage({ source: 'utpm-content', type: 'OPEN_INLINE_VAULT', payload: { pageUrl: location.href } })
    if (!response?.ok) throw new Error(response?.error?.message || '请点击工具栏中的墨匣打开密码库')
  }, () => scheduleFormStateReport(true))
  let pickerRepositionTimer = null
  const schedulePickerReposition = () => {
    if (!picker.hasField() || document.visibilityState === 'hidden' || pickerRepositionTimer) return
    pickerRepositionTimer = setTimeout(() => {
      pickerRepositionTimer = null
      picker.reposition()
    }, 400)
  }

  const reportFormState = async (force = false) => {
    if (!isExtensionContextValid()) return
    const fields = loginFields()
    const anchor = anchorFor(fields)
    const formToken = tokenFor(anchor)
    const pageUrl = location.href
    const signature = [formToken, tokenFor(fields.username), tokenFor(pickerField(fields)), fields.passwordCount, pageUrl].join('|')
    if (!force && signature === lastFormSignature) return picker.reposition()
    lastFormSignature = signature
    const serial = ++reportSerial
    const loginForm = Boolean(isVisibleField(anchor) && (fields.totpOnly || fields.usernameOnly || fields.passwordCount === 1 && fields.password.autocomplete !== 'new-password'))
    try {
      const response = await sendRuntimeMessage({
        source: 'utpm-content',
        type: 'FORM_STATE',
        payload: {
          url: pageUrl,
          formToken,
          hasPassword: Boolean(fields.password),
          hasUsername: Boolean(fields.username),
          usernameOnly: fields.usernameOnly,
          totpOnly: Boolean(fields.totpOnly),
          passwordCount: fields.passwordCount,
          loginForm,
          autoFillEligible: Boolean(loginForm && !fields.totpOnly && !anchor.value && !autoAttemptedFields.has(anchor))
        }
      })
      if (!isExtensionContextValid() || serial !== reportSerial || pageUrl !== location.href || tokenFor(anchorFor(loginFields())) !== formToken) return
      const result = response?.ok ? response.result : null
      if (!result || result.inline?.state === 'unavailable') lastFormSignature = ''
      picker.show(result?.matches || [], pickerField(fields), formToken, result?.inline, document.activeElement === pickerField(fields) && !result?.autoFilled, result?.themeStyle || 'extension')
    } catch (error) {
      if (serial === reportSerial) {
        lastFormSignature = ''
        picker.show([], pickerField(fields), formToken, { state: 'unavailable', message: '连接扩展失败，请刷新网页后重试。', origin: location.origin })
      }
    }
  }

  const scheduleFormStateReport = (force = false) => {
    reportForce = reportForce || force
    if (reportTimer) clearTimeout(reportTimer)
    reportTimer = setTimeout(() => {
      const shouldForce = reportForce
      reportForce = false
      reportFormState(shouldForce)
    }, 180)
  }

  const isElement = node => node?.nodeType === Node.ELEMENT_NODE
  const scopeHasLoginControl = scope =>
    scope instanceof HTMLInputElement || scope instanceof HTMLFormElement || Boolean(scope.querySelector?.('input, form'))
  const addScopeInputs = scope => {
    let changed = false
    if (scope instanceof HTMLInputElement && !loginInputs.has(scope)) {
      loginInputs.add(scope)
      changed = true
    }
    for (const input of scope.querySelectorAll('input')) {
      if (loginInputs.has(input)) continue
      loginInputs.add(input)
      changed = true
    }
    return changed
  }
  const observeRoot = root => {
    if (!structureObserver || observedRoots.has(root)) return
    if (root.nodeType !== Node.DOCUMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return
    observedRoots.add(root)
    structureObserver.observe(root, { childList: true, subtree: true })
  }
  const refreshFieldObservation = () => {
    if (!fieldObserver) return
    fieldObserver.disconnect()
    const targets = new Set()
    for (const input of loginInputs) {
      if (!input.isConnected) continue
      let current = input
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        targets.add(current)
        current = current.parentElement || current.getRootNode().host || null
      }
    }
    for (const target of targets) {
      fieldObserver.observe(target, {
        attributes: true,
        attributeFilter: ['type', 'autocomplete', 'disabled', 'readonly', 'hidden', 'inert', 'aria-hidden', 'style', 'class']
      })
    }
  }
  const registerRoots = roots => {
    let inputsChanged = false
    for (const root of roots) {
      observeRoot(root)
      inputsChanged = addScopeInputs(root) || inputsChanged
    }
    if (inputsChanged) refreshFieldObservation()
    return inputsChanged
  }
  const discoverPageRoots = () => registerRoots(collectLoginRoots(document))
  const discoverRoot = root => registerRoots(collectLoginRoots(root))
  const removeSubtree = node => {
    if (!isElement(node)) return { relevant: false, inputsChanged: false, removedRoot: false }
    let relevant = false
    let inputsChanged = false
    let removedRoot = false
    for (const scope of collectLoginRoots(node)) {
      relevant = scopeHasLoginControl(scope) || relevant
      if (scope instanceof HTMLInputElement && loginInputs.delete(scope)) inputsChanged = true
      for (const input of scope.querySelectorAll('input')) {
        if (loginInputs.delete(input)) inputsChanged = true
      }
      if (scope.nodeType === Node.DOCUMENT_FRAGMENT_NODE && scope.host) {
        observedRoots.delete(scope)
        removedRoot = true
      }
    }
    return { relevant, inputsChanged, removedRoot }
  }
  const addSubtree = node => {
    if (!isElement(node)) return { relevant: false, inputsChanged: false }
    let relevant = false
    let inputsChanged = false
    for (const scope of collectLoginRoots(node)) {
      relevant = scopeHasLoginControl(scope) || relevant
      inputsChanged = addScopeInputs(scope) || inputsChanged
      if (scope.nodeType === Node.DOCUMENT_FRAGMENT_NODE) observeRoot(scope)
    }
    return { relevant, inputsChanged }
  }
  structureObserver = new MutationObserver(mutations => {
    if (!isExtensionContextValid()) {
      structureObserver.disconnect()
      fieldObserver?.disconnect()
      return
    }
    if (mutations.length) schedulePickerReposition()
    let relevant = false
    let inputsChanged = false
    let removedRoot = false
    for (const mutation of mutations) {
      if (mutation.target instanceof HTMLFormElement) relevant = true
      const targetRoot = mutation.target.getRootNode()
      if (targetRoot.nodeType === Node.DOCUMENT_FRAGMENT_NODE && targetRoot.host && !observedRoots.has(targetRoot)) {
        registerRoots(collectLoginRoots(targetRoot))
      } else if (mutation.target instanceof Element && mutation.target.shadowRoot && !observedRoots.has(mutation.target.shadowRoot)) {
        registerRoots(collectLoginRoots(mutation.target.shadowRoot))
      }
      for (const node of mutation.removedNodes) {
        const result = removeSubtree(node)
        relevant = result.relevant || relevant
        inputsChanged = result.inputsChanged || inputsChanged
        removedRoot = result.removedRoot || removedRoot
      }
      for (const node of mutation.addedNodes) {
        const result = addSubtree(node)
        relevant = result.relevant || relevant
        inputsChanged = result.inputsChanged || inputsChanged
      }
    }
    if (removedRoot) {
      structureObserver.disconnect()
      for (const root of observedRoots) {
        if (root.nodeType === Node.DOCUMENT_NODE || root.host?.isConnected) {
          structureObserver.observe(root, { childList: true, subtree: true })
        } else {
          observedRoots.delete(root)
        }
      }
    }
    if (inputsChanged) refreshFieldObservation()
    if (relevant) scheduleFormStateReport()
  })
  fieldObserver = new MutationObserver(() => scheduleFormStateReport())
  discoverPageRoots()

  const automaticFill = (credential, formToken) => {
    const fields = loginFields()
    const anchor = anchorFor(fields)
    if (!anchor || tokenFor(anchor) !== formToken) throw new Error('登录表单已变化，请重试')
    if (document.visibilityState === 'hidden' || !isVisibleField(anchor) ||
      !fields.usernameOnly && (fields.passwordCount !== 1 || fields.password.autocomplete === 'new-password') ||
      anchor.value || autoAttemptedFields.has(anchor) ||
      fields.username && (fields.username.value && fields.username.value !== credential.username || !isVisibleField(fields.username))) {
      return { skipped: true, passwordFilled: false }
    }
    autoAttemptedFields.add(anchor)
    try {
      return fillCredential(credential, document, anchor, loginInputs)
    } catch (error) {
      autoAttemptedFields.delete(anchor)
      throw error
    }
  }

  if (chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || message.source !== 'utpm-service') return false
      if (message.type === 'DESCRIBE_FORM') {
        const fields = loginFields()
        sendResponse({ ok: true, result: { url: location.href, formToken: tokenFor(anchorFor(fields)), hasPassword: Boolean(fields.password), hasUsername: Boolean(fields.username), usernameOnly: fields.usernameOnly, totpOnly: Boolean(fields.totpOnly) } })
        return false
      }
      if (message.type === 'AUTOFILL_STATUS') {
        showAutofillStatus(message.text)
        sendResponse({ ok: true })
        return false
      }
      if (message.type === 'CAPTURE_CHANGED') {
        refreshCapturePrompt()
        sendResponse({ ok: true })
        return false
      }
      if (message.type === 'RECHECK_FORM_STATE') {
        scheduleFormStateReport(true)
        refreshCapturePrompt()
        sendResponse({ ok: true })
        return false
      }
      if (!['FILL_CREDENTIAL', 'FILL_GENERATED_PASSWORD', 'FILL_TOTP'].includes(message.type)) return false
      try {
        if (!message.payload || message.payload.expectedFrameUrl !== location.href) {
          throw new Error('登录页面已变化，请刷新扩展后重试')
        }
        if (message.payload.formToken && tokenFor(anchorFor(loginFields())) !== message.payload.formToken) {
          throw new Error('登录表单已变化，请重试')
        }
        const result = message.type === 'FILL_GENERATED_PASSWORD'
          ? fillGeneratedPassword(message.payload.password, document, anchorFor(loginFields()), loginInputs)
          : message.type === 'FILL_TOTP'
          ? fillTotpCode(message.payload.code, document, anchorFor(loginFields()), loginInputs)
          : message.payload.automatic
          ? automaticFill(message.payload, message.payload.formToken)
          : fillCredential(message.payload, document, anchorFor(loginFields()), loginInputs)
        sendResponse({ ok: true, result })
      } catch (error) {
        sendResponse({ ok: false, error: error.message || '自动填充失败' })
      }
      return true
    })
  }

  const captureLogin = root => {
    if (!isExtensionContextValid()) return
    const draft = extractCaptureDraft(root)
    if (!draft) {
      const fields = findLoginFields(root)
      if (fields.usernameOnly && fields.username.value) {
        sendRuntimeMessage({ source: 'utpm-content', type: 'LOGIN_USERNAME', payload: { username: fields.username.value } }).catch(() => {})
      }
      return
    }
    sendRuntimeMessage({
      source: 'utpm-content',
      type: 'LOGIN_CAPTURE',
      payload: {
        ...draft,
        title: document.title,
        url: location.href,
        origin: location.origin
      }
    }).then(refreshCapturePrompt).catch(() => {})
  }

  document.addEventListener('submit', event => {
    if (event.isTrusted) captureLogin(event.target)
  }, true)

  // Some SPA login screens use a plain button instead of a submitting form.
  document.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return
    const button = event.target.closest('button, input[type="submit"], [role="button"]')
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') return
    if (button.form && button.type !== 'button') return
    if (!/^(登录|登\s*录|登入|sign\s*in|log\s*in)(?:\s|$)/i.test((button.textContent || button.value || '').trim())) return
    captureLogin(button.closest('form') || document)
  }, true)

  document.addEventListener('keydown', event => {
    if (event.isTrusted && event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement && event.target.type === 'password' && !event.target.form) captureLogin(document)
  }, true)

  document.addEventListener('focusin', event => {
    const field = event.composedPath()[0]
    if (field instanceof HTMLInputElement && ['text', 'email', 'tel', 'number', 'password'].includes(field.type)) {
      lastFocusedField = field
      const root = field.getRootNode()
      if (root.nodeType === Node.DOCUMENT_FRAGMENT_NODE && root.host) discoverRoot(root)
      else if (!loginInputs.has(field)) {
        loginInputs.add(field)
        refreshFieldObservation()
      }
      scheduleFormStateReport(true)
    }
  })
  document.addEventListener('contextmenu', event => {
    const field = event.composedPath()[0]
    if (field instanceof HTMLInputElement) lastFocusedField = field
  }, true)
  const refreshPage = () => {
    if (!isExtensionContextValid()) return
    scheduleFormStateReport(true)
    refreshCapturePrompt()
  }
  window.addEventListener('focus', refreshPage)
  window.addEventListener('pageshow', () => {
    refreshPage()
    setTimeout(refreshCapturePrompt, 1200)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshPage()
  })
  reportFormState()
  refreshCapturePrompt()
  // Existing custom elements can attach a shadow tree without mutating the light
  // DOM. Bounded startup rescans cover asynchronous component initialization.
  for (const delay of [1500, 4000]) setTimeout(() => {
    discoverPageRoots()
    scheduleFormStateReport()
  }, delay)

  let statusHost = null
  let statusTimer = null
  const showAutofillStatus = text => {
    if (statusHost) statusHost.remove()
    clearTimeout(statusTimer)
    statusHost = document.createElement('div')
    statusHost.style.cssText = 'all:initial!important;position:fixed!important;bottom:16px!important;right:16px!important;width:min(360px,calc(100vw - 32px))!important;z-index:2147483647!important;'
    const shadow = statusHost.attachShadow({ mode: 'closed' })
    const body = document.createElement('div')
    body.setAttribute('role', 'status')
    body.textContent = String(text || '').slice(0, 300)
    body.style.cssText = 'padding:12px 16px;border-radius:10px;background:#1e3a5f;color:#fff;font:14px/1.5 system-ui,sans-serif;box-shadow:0 4px 16px #0003;'
    shadow.append(body)
    document.documentElement.append(statusHost)
    statusTimer = setTimeout(() => { statusHost?.remove(); statusHost = null }, 5000)
  }
}

// Installation/update injection and manifest content scripts can race. Only one
// instance may own the picker, observers, and listeners in an isolated world.
if (!globalThis.__utpmContentInstalled) {
  if (isExtensionContextValid()) {
    globalThis.__utpmContentInstalled = true
    try {
      installContent()
    } catch (error) {
      globalThis.__utpmContentInstalled = false
      if (isExtensionContextValid()) throw error
    }
  }
}
