// Closed shadow DOM prompt for WebAuthn passkey registration, selection, and inline unlock.
export const createPasskeyPrompt = (handlers) => {
  let host = null
  let currentRequestId = ''
  let busy = false

  const hide = () => {
    if (host) host.remove()
    host = null
    currentRequestId = ''
    busy = false
  }

  const show = (prompt) => {
    if (!prompt) return hide()
    if (busy && currentRequestId === prompt.requestId) return
    hide()
    currentRequestId = prompt.requestId
    const themeStyle = ['extension', 'windows', 'classic'].includes(prompt.themeStyle) ? prompt.themeStyle : 'extension'

    host = document.createElement('div')
    host.setAttribute('data-utpm-passkey-prompt', '')
    host.dataset.themeStyle = themeStyle
    host.style.cssText = 'all:initial!important;position:fixed!important;top:16px!important;right:16px!important;width:min(380px,calc(100vw - 32px))!important;z-index:2147483647!important;display:block!important;'
    const shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `
      :host { all:initial; color-scheme:light; font:14px/1.5 system-ui,"Segoe UI","Microsoft YaHei",sans-serif; --surface:#ffffff; --surface-soft:#edf3f9; --text:#0f172a; --muted:#475569; --line:#cbd5e1; --primary:#2563eb; --primary-hover:#1d4ed8; --focus:#2563eb; --shadow:0 8px 32px #0f172a30; color:var(--text); }
      :host([data-theme-style="windows"]) { color-scheme:light; font-family:"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif; --surface:#faf7ef; --surface-soft:#f3ede1; --text:#23201a; --muted:#625b50; --line:#dfd6c4; --primary:#9e3a34; --primary-hover:#832b26; --focus:#9e3a34; --shadow:0 8px 32px #38261f24; }
      :host([data-theme-style="classic"]) { color-scheme:light; --surface:#ffffff; --surface-soft:#f4f4f6; --text:#18181b; --muted:#71717a; --line:#e4e4e7; --primary:#18181b; --primary-hover:#3f3f46; --focus:#18181b; --shadow:0 4px 16px #0002; }
      * { box-sizing:border-box; }
      [hidden] { display:none!important; }
      section { font:inherit; color:var(--text); padding:18px 20px; border-radius:12px; background:var(--surface); border:1px solid var(--line); box-shadow:var(--shadow); max-height:calc(100dvh - 32px); overflow:auto; }
      h2 { margin:0 0 8px; font-size:17px; line-height:1.4; font-weight:700; }
      p { margin:0; overflow-wrap:anywhere; }
      .site { color:var(--muted); font-size:12px; margin-bottom:10px; }
      .meta { padding:10px 12px; border-radius:8px; background:var(--surface-soft); margin-bottom:10px; font-size:13px; }
      .meta strong { display:block; font-size:14px; }
      label { display:block; font-size:12px; font-weight:600; margin:10px 0 4px; color:var(--muted); }
      input, select { width:100%; min-height:36px; padding:6px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; color:inherit; background:var(--surface); }
      .list { display:grid; gap:6px; margin-top:8px; max-height:200px; overflow:auto; }
      .option { display:flex; flex-direction:column; align-items:flex-start; gap:2px; width:100%; padding:10px 12px; border:1px solid var(--line); border-radius:8px; text-align:left; background:var(--surface); }
      .option[aria-pressed="true"] { border-color:var(--primary); background:var(--surface-soft); }
      .option-title { font-weight:600; font-size:13px; }
      .option-sub { font-size:12px; color:var(--muted); }
      .status { margin-top:10px; font-size:12px; color:var(--muted); }
      .status.error { color:#b91c1c; }
      .actions { display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; margin-top:14px; }
      button { min-height:34px; padding:6px 12px; border:1px solid var(--line); border-radius:8px; font:inherit; font-weight:500; color:inherit; background:var(--surface); cursor:pointer; }
      button:hover { background:var(--surface-soft); }
      button.primary { background:var(--primary); border-color:var(--primary); color:#fff; font-weight:600; }
      button.primary:hover { background:var(--primary-hover); }
      button:disabled { opacity:.55; cursor:default; }
      :focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
      @media (prefers-color-scheme:dark) {
        :host([data-theme-style="extension"]) { color-scheme:dark; --surface:#111827; --surface-soft:#1e293b; --text:#e2e8f0; --muted:#94a3b8; --line:#334155; --primary:#2563eb; --primary-hover:#1d4ed8; --focus:#60a5fa; --shadow:0 8px 32px #0008; }
        :host([data-theme-style="extension"]) .status.error { color:#fca5a5; }
      }
    `

    const card = document.createElement('section')
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-label', '墨匣通行密钥')

    const heading = document.createElement('h2')
    const site = document.createElement('p')
    site.className = 'site'
    site.textContent = prompt.rpId || prompt.origin
    const status = document.createElement('p')
    status.className = 'status'

    const actions = document.createElement('div')
    actions.className = 'actions'
    const cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.textContent = '取消'
    const fallbackBtn = document.createElement('button')
    fallbackBtn.type = 'button'
    fallbackBtn.textContent = '改用系统设备'
    const primaryBtn = document.createElement('button')
    primaryBtn.type = 'button'
    primaryBtn.className = 'primary'

    const allButtons = [cancelBtn, fallbackBtn, primaryBtn]
    const setBusy = (nextBusy, text = '', isError = false) => {
      busy = nextBusy
      allButtons.forEach((btn) => { btn.disabled = nextBusy })
      status.textContent = text
      status.className = 'status' + (isError ? ' error' : '')
    }

    cancelBtn.addEventListener('click', (event) => {
      if (!event.isTrusted || busy) return
      const reqId = currentRequestId
      hide()
      handlers.onCancel(reqId)
    })

    fallbackBtn.addEventListener('click', (event) => {
      if (!event.isTrusted || busy) return
      const reqId = currentRequestId
      hide()
      handlers.onFallback(reqId)
    })

    if (prompt.state === 'locked') {
      heading.textContent = prompt.action === 'create' ? '解锁墨匣以保存通行密钥' : '解锁墨匣以使用通行密钥'
      card.append(heading, site)
      const label = document.createElement('label')
      label.htmlFor = 'utpm-pk-password'
      label.textContent = '主密码'
      const passwordInput = document.createElement('input')
      passwordInput.id = 'utpm-pk-password'
      passwordInput.type = 'password'
      passwordInput.placeholder = '输入密码库主密码'
      passwordInput.autocomplete = 'current-password'
      primaryBtn.textContent = '解锁并继续'
      const submitUnlock = async () => {
        const password = passwordInput.value
        if (!password) {
          setBusy(false, '请输入主密码', true)
          return
        }
        setBusy(true, '正在解锁...')
        try {
          const nextPrompt = await handlers.onUnlock(currentRequestId, password)
          busy = false
          if (nextPrompt?.fallback) {
            const reqId = currentRequestId
            hide()
            handlers.onFallback(reqId)
            return
          }
          if (nextPrompt) show(nextPrompt)
        } catch (error) {
          setBusy(false, error.message || '解锁失败', true)
        }
      }
      primaryBtn.addEventListener('click', (event) => {
        if (!event.isTrusted || busy) return
        submitUnlock()
      })
      passwordInput.addEventListener('keydown', (event) => {
        if (event.isTrusted && event.key === 'Enter' && !busy) {
          event.preventDefault()
          submitUnlock()
        }
      })
      card.append(label, passwordInput, status, actions)
      actions.append(cancelBtn, fallbackBtn, primaryBtn)
      shadow.append(style, card)
      document.documentElement.append(host)
      passwordInput.focus()
      return
    }

    if (prompt.action === 'create') {
      heading.textContent = '保存通行密钥到墨匣？'
      const meta = document.createElement('div')
      meta.className = 'meta'
      const nameEl = document.createElement('strong')
      nameEl.textContent = prompt.userDisplayName || prompt.userName || prompt.rpName || prompt.rpId
      const userSub = document.createElement('span')
      userSub.textContent = [prompt.rpName || prompt.rpId, prompt.userName].filter(Boolean).join(' · ')
      meta.append(nameEl, userSub)
      card.append(heading, site, meta)

      const existing = Array.isArray(prompt.existingAccounts) ? prompt.existingAccounts : []
      const groups = Array.isArray(prompt.groups) ? prompt.groups : []
      let targetAccountId = existing[0]?.id || '__NEW__'
      let groupId = groups[0]?.id || ''

      const targetSelect = document.createElement('select')
      targetSelect.id = 'utpm-pk-target'
      const newOpt = document.createElement('option')
      newOpt.value = '__NEW__'
      newOpt.textContent = '新建登录账号'
      targetSelect.append(newOpt)
      existing.forEach((acc) => {
        const opt = document.createElement('option')
        opt.value = acc.id
        opt.textContent = `关联到已有账号：${acc.title}${acc.username ? ` (${acc.username})` : ''}`
        targetSelect.append(opt)
      })
      targetSelect.value = targetAccountId

      const targetLabel = document.createElement('label')
      targetLabel.htmlFor = targetSelect.id
      targetLabel.textContent = '保存位置'

      const groupLabel = document.createElement('label')
      groupLabel.htmlFor = 'utpm-pk-group'
      groupLabel.textContent = '保存到分组'
      const groupSelect = document.createElement('select')
      groupSelect.id = 'utpm-pk-group'
      groups.forEach((group) => {
        const opt = document.createElement('option')
        opt.value = group.id
        opt.textContent = group.name
        groupSelect.append(opt)
      })
      if (groupId) groupSelect.value = groupId

      const titleLabel = document.createElement('label')
      titleLabel.htmlFor = 'utpm-pk-title'
      titleLabel.textContent = '账号名称'
      const titleInput = document.createElement('input')
      titleInput.id = 'utpm-pk-title'
      titleInput.value = prompt.rpName || prompt.rpId

      const syncTargetVisibility = () => {
        const creating = targetSelect.value === '__NEW__'
        groupLabel.hidden = !creating || groups.length === 0
        groupSelect.hidden = !creating || groups.length === 0
        titleLabel.hidden = !creating
        titleInput.hidden = !creating
      }
      syncTargetVisibility()
      targetSelect.addEventListener('change', () => {
        targetAccountId = targetSelect.value
        syncTargetVisibility()
      })
      groupSelect.addEventListener('change', () => {
        groupId = groupSelect.value
      })

      primaryBtn.textContent = '保存通行密钥'
      primaryBtn.addEventListener('click', async (event) => {
        if (!event.isTrusted || busy) return
        setBusy(true, '正在生成并加密保存...')
        try {
          await handlers.onConfirm(currentRequestId, {
            accountId: targetAccountId === '__NEW__' ? '' : targetAccountId,
            groupId: groupId || groups[0]?.id || '',
            title: titleInput.value.trim() || prompt.rpName || prompt.rpId
          })
          hide()
        } catch (error) {
          setBusy(false, error.message || '保存通行密钥失败', true)
        }
      })

      card.append(targetLabel, targetSelect, groupLabel, groupSelect, titleLabel, titleInput, status, actions)
      actions.append(cancelBtn, fallbackBtn, primaryBtn)
      shadow.append(style, card)
      document.documentElement.append(host)
      primaryBtn.focus()
      return
    }

    // action === 'get'
    heading.textContent = '选择要使用的通行密钥'
    card.append(heading, site)
    const matches = Array.isArray(prompt.matches) ? prompt.matches : []
    let selected = matches[0] || null
    const list = document.createElement('div')
    list.className = 'list'
    const optionButtons = []
    matches.forEach((item, index) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'option'
      btn.setAttribute('aria-pressed', String(index === 0))
      const titleSpan = document.createElement('span')
      titleSpan.className = 'option-title'
      titleSpan.textContent = item.title || item.passkey.rpName || item.passkey.rpId
      const subSpan = document.createElement('span')
      subSpan.className = 'option-sub'
      subSpan.textContent = item.passkey.userName || item.username || item.passkey.rpId
      btn.append(titleSpan, subSpan)
      btn.addEventListener('click', (event) => {
        if (!event.isTrusted || busy) return
        selected = item
        optionButtons.forEach((other, idx) => other.setAttribute('aria-pressed', String(idx === index)))
      })
      optionButtons.push(btn)
      list.append(btn)
    })

    primaryBtn.textContent = '确认登录'
    primaryBtn.addEventListener('click', async (event) => {
      if (!event.isTrusted || busy || !selected) return
      setBusy(true, '正在签名验证...')
      try {
        await handlers.onConfirm(currentRequestId, {
          accountId: selected.accountId,
          passkeyId: selected.passkey.id
        })
        hide()
      } catch (error) {
        setBusy(false, error.message || '通行密钥验证失败', true)
      }
    })

    card.append(list, status, actions)
    actions.append(cancelBtn, fallbackBtn, primaryBtn)
    shadow.append(style, card)
    document.documentElement.append(host)
    primaryBtn.focus()
  }

  return { show, hide }
}
