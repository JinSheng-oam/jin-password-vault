const USERNAME_AUTOCOMPLETE = new Set(['username', 'email'])

export const collectLoginRoots = (root = document) => {
  const roots = [root]
  const seen = new Set(roots)
  for (let index = 0; index < roots.length; index += 1) {
    const scope = roots[index]
    if (scope.nodeType === Node.ELEMENT_NODE && scope.shadowRoot && !seen.has(scope.shadowRoot)) {
      seen.add(scope.shadowRoot)
      roots.push(scope.shadowRoot)
    }
    for (const element of scope.querySelectorAll('*')) {
      if (element.shadowRoot && !seen.has(element.shadowRoot)) {
        seen.add(element.shadowRoot)
        roots.push(element.shadowRoot)
      }
    }
  }
  return roots
}

const usableInput = input => {
  if (!(input instanceof HTMLInputElement) || input.disabled || input.readOnly || ['hidden', 'search', 'submit', 'button'].includes(input.type)) return false
  let element = input
  while (element) {
    if (element.hidden || element.getAttribute('aria-hidden') === 'true' || element.hasAttribute('inert')) return false
    const style = element.ownerDocument.defaultView.getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
    element = element.parentElement || element.getRootNode().host
  }
  return true
}

export const activeLoginElement = (root = document) => {
  let active = (root.ownerDocument || root).activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active
}

const TOTP_FIELD_PATTERN = /(\botp\b|totp|2fa|mfa|passcode|auth[-_ ]?code|verif(?:ication)?[-_ ]?code|two[-_ ]?factor|动态口令|动态码|验证码|安全码)/i
const CAPTCHA_PATTERN = /(captcha|图形|滑动|pin码图片|图片验证码)/i

export const isTotpInput = (input) => {
  if (!input || !['text', 'tel', 'number'].includes(input.type)) return false
  if (input.autocomplete === 'one-time-code') return true
  const hints = [input.id, input.name, input.placeholder, input.getAttribute?.('aria-label')].filter(Boolean).join(' ')
  return TOTP_FIELD_PATTERN.test(hints) && !CAPTCHA_PATTERN.test(hints)
}

export const findLoginFields = (root = document, preferred = activeLoginElement(root), indexedInputs = null) => {
  const rawInputs = indexedInputs
    ? [...indexedInputs].filter(input => input.isConnected && (
      root.nodeType === Node.DOCUMENT_NODE || root === input.getRootNode() || root.contains(input)
    ))
    : collectLoginRoots(root).flatMap(scope => [...scope.querySelectorAll('input')])
  const inputs = rawInputs.filter(usableInput)
  const active = preferred
  const passwordInputs = inputs.filter(input => input.type === 'password')
  const password = passwordInputs.find(input => input === active) ||
    passwordInputs.find(input => active?.form && input.form === active.form) ||
    passwordInputs.find(input => input.autocomplete === 'current-password') ||
    passwordInputs.find(input => input.autocomplete === 'new-password') ||
    passwordInputs[0] || null
  if (!password) {
    const totpCandidates = inputs.filter(isTotpInput)
    const activeTotp = totpCandidates.find(input => input === active)
    if (activeTotp || totpCandidates.length) {
      return {
        username: null,
        password: null,
        totp: activeTotp || totpCandidates[0] || null,
        passwordCount: 0,
        usernameOnly: false,
        totpOnly: true
      }
    }
    const candidates = inputs.filter(input => ['text', 'email', 'tel'].includes(input.type) &&
      !rawInputs.some(other => other.type === 'password' && (input.form ? other.form === input.form : !other.form && other.getRootNode() === input.getRootNode())) && (
      input.autocomplete === 'username' ||
      /user|login|email|account/i.test([input.id, input.name].join(' ')) && /登录|登入|sign\s*in|log\s*in|继续|next|continue/i.test(input.form?.textContent || input.getRootNode().textContent || input.ownerDocument.body?.textContent || '')
    ))
    const username = candidates.find(input => input === active) || candidates.find(input => input.autocomplete === 'username') || candidates[0] || null
    return { username, password: null, totp: null, passwordCount: 0, usernameOnly: Boolean(username), totpOnly: false }
  }
  const formInputs = inputs.filter(input => password.form ? input.form === password.form : !input.form && input.getRootNode() === password.getRootNode())
  const passwordIndex = formInputs.indexOf(password)
  const username = formInputs.find(input => USERNAME_AUTOCOMPLETE.has(input.autocomplete)) ||
    [...formInputs].slice(0, passwordIndex < 0 ? formInputs.length : passwordIndex).reverse().find(input => ['text', 'email', 'tel'].includes(input.type)) ||
    formInputs.find(input => ['text', 'email', 'tel'].includes(input.type)) || null
  return { username, password, totp: null, passwordCount: formInputs.filter(input => input.type === 'password').length, usernameOnly: false, totpOnly: false }
}

const setNativeValue = (input, value) => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  if (!descriptor || !descriptor.set) throw new Error('当前网页输入框不支持自动填充')
  descriptor.set.call(input, String(value || ''))
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
}

export const fillCredential = (credential, root = document, preferred, indexedInputs = null) => {
  const fields = findLoginFields(root, preferred, indexedInputs)
  if (!fields.password && !fields.usernameOnly) throw new Error('当前页面未识别到登录输入框')
  if (fields.username && credential.username) setNativeValue(fields.username, credential.username)
  if (fields.usernameOnly) {
    fields.username.focus()
    return { usernameFilled: Boolean(credential.username), passwordFilled: false, usernameOnly: true }
  }
  if (!fields.password.isConnected) throw new Error('登录表单已变化，请重试填充')
  setNativeValue(fields.password, credential.password)
  fields.password.focus()
  return { usernameFilled: Boolean(fields.username && credential.username), passwordFilled: true }
}

export const fillGeneratedPassword = (password, root = document, preferred, indexedInputs = null) => {
  const fields = findLoginFields(root, preferred, indexedInputs)
  if (!fields.password) throw new Error('请先点击要生成密码的输入框')
  const inputs = collectLoginRoots(fields.password.form || fields.password.getRootNode()).flatMap(scope => [...scope.querySelectorAll('input')]).filter(usableInput)
  const newFields = inputs.filter(input => input.type === 'password' && input.autocomplete === 'new-password')
  const targets = fields.password.autocomplete === 'current-password' ? [fields.password] : newFields.length ? newFields : [fields.password]
  for (const target of targets) setNativeValue(target, password)
  targets[0].focus()
  return { passwordFilled: true, count: targets.length }
}

export const fillTotpCode = (code, root = document, preferred, indexedInputs = null) => {
  const fields = findLoginFields(root, preferred, indexedInputs)
  if (!fields.totp || !fields.totp.isConnected) throw new Error('当前页面未识别到动态验证码输入框')
  setNativeValue(fields.totp, code)
  fields.totp.focus()
  return { totpFilled: true }
}

export const extractCaptureDraft = (formOrRoot = document) => {
  const fields = findLoginFields(formOrRoot)
  if (!fields.password) return null
  const inputs = collectLoginRoots(fields.password.form || fields.password.getRootNode()).flatMap(root => [...root.querySelectorAll('input')]).filter(usableInput)
  const newPasswords = inputs.filter(input => input.type === 'password' && input.autocomplete === 'new-password')
  if (newPasswords.length) {
    if (!newPasswords[0].value || newPasswords.some(input => input.value !== newPasswords[0].value)) return null
    return { username: fields.username ? fields.username.value : '', password: newPasswords[0].value }
  }
  if (!fields.password.value) return null
  if (fields.passwordCount > 1 && fields.password.autocomplete !== 'current-password' && fields.password.autocomplete !== 'new-password') return null
  return {
    username: fields.username ? fields.username.value : '',
    password: fields.password.value
  }
}
