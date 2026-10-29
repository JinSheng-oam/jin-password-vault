import { collectLoginRoots, extractCaptureDraft, fillCredential, fillGeneratedPassword, findLoginFields } from './content-core'
import { createInlinePicker } from './inline-picker'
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
  let lastFocusedField = null
  const loginFields = () => findLoginFields(document, lastFocusedField?.isConnected ? lastFocusedField : undefined)
  const anchorFor = fields => fields.password || fields.username
  const pickerField = fields => lastFocusedField === fields.username ? fields.username : anchorFor(fields)
  const observedRoots = new WeakSet()
  let promptSerial = 0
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
    if (!response?.ok) throw new Error(response?.error?.message || '请点击工具栏中的墨闸打开密码库')
  }, () => scheduleFormStateReport(true))

  const reportFormState = async (force = false) => {
    if (!isExtensionContextValid()) return
    const fields = loginFields()
    const anchor = anchorFor(fields)
    const formToken = tokenFor(anchor)
    for (const root of collectLoginRoots()) {
      if (!observedRoots.has(root)) {
        observedRoots.add(root)
        observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['type', 'autocomplete', 'disabled', 'readonly', 'hidden', 'style', 'class'] })
      }
    }
    const pageUrl = location.href
    const signature = [formToken, tokenFor(fields.username), tokenFor(pickerField(fields)), fields.passwordCount, pageUrl].join('|')
    if (!force && signature === lastFormSignature) return picker.reposition()
    lastFormSignature = signature
    const serial = ++reportSerial
    const loginForm = Boolean(isVisibleField(anchor) && (fields.usernameOnly || fields.passwordCount === 1 && fields.password.autocomplete !== 'new-password'))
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
          passwordCount: fields.passwordCount,
          loginForm,
          autoFillEligible: Boolean(loginForm && !anchor.value && !autoAttemptedFields.has(anchor))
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
      return fillCredential(credential, document, anchor)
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
        sendResponse({ ok: true, result: { url: location.href, formToken: tokenFor(anchorFor(fields)), hasPassword: Boolean(fields.password), hasUsername: Boolean(fields.username), usernameOnly: fields.usernameOnly } })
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
      if (!['FILL_CREDENTIAL', 'FILL_GENERATED_PASSWORD'].includes(message.type)) return false
      try {
        if (!message.payload || message.payload.expectedFrameUrl !== location.href) {
          throw new Error('登录页面已变化，请刷新扩展后重试')
        }
        if (message.payload.formToken && tokenFor(anchorFor(loginFields())) !== message.payload.formToken) {
          throw new Error('登录表单已变化，请重试')
        }
        const result = message.type === 'FILL_GENERATED_PASSWORD'
          ? fillGeneratedPassword(message.payload.password, document, anchorFor(loginFields()))
          : message.payload.automatic
          ? automaticFill(message.payload, message.payload.formToken)
          : fillCredential(message.payload, document, anchorFor(loginFields()))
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

  const observer = new MutationObserver(mutations => {
    if (!isExtensionContextValid()) {
      observer.disconnect()
      return
    }
    const hasRelevantNode = mutations.some(mutation => mutation.type === 'attributes'
      ? mutation.target.matches('input') || Boolean(mutation.target.querySelector('input'))
      : [...mutation.addedNodes, ...mutation.removedNodes].some(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return false
        return node.matches('input, form') || Boolean(node.querySelector('input, form')) || Boolean(node.shadowRoot)
      }))
    if (hasRelevantNode) scheduleFormStateReport()
  })
  document.addEventListener('focusin', event => {
    const field = event.composedPath()[0]
    if (field instanceof HTMLInputElement && ['text', 'email', 'tel', 'password'].includes(field.type)) {
      lastFocusedField = field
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
  for (const delay of [500, 1500, 4000]) setTimeout(() => scheduleFormStateReport(), delay)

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
