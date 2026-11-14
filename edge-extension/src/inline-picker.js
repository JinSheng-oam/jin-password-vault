export const createInlinePicker = (onSelect, onOpenVault = async () => {}, onRetry = () => {}) => {
  let host = null
  let trigger = null
  let menu = null
  let field = null
  let matches = []
  let formToken = ''
  let listeners = null
  let positionFrame = null
  let positionObserver = null
  let shadow = null
  let matchSignature = ''
  let dismissedField = null
  let suppressOpenUntil = 0

  const hide = () => {
    if (listeners) listeners.abort()
    if (positionFrame !== null) cancelAnimationFrame(positionFrame)
    positionObserver?.disconnect()
    if (host) host.remove()
    host = null
    shadow = null
    trigger = null
    menu = null
    field = null
    listeners = null
    positionFrame = null
    positionObserver = null
  }

  const position = () => {
    if (!host || !field || !field.isConnected) return hide()
    const rect = field.getBoundingClientRect()
    const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth
    host.style.setProperty('display', visible ? 'block' : 'none', 'important')
    if (!visible) return
    const sideLeft = rect.right + 6
    const sideTop = Math.max(8, Math.min(window.innerHeight - 36, rect.top + (rect.height - 30) / 2))
    const underSide = sideLeft + 52 < window.innerWidth - 8
      ? document.elementFromPoint(sideLeft + 26, sideTop + 15)
      : null
    const sideBlocked = underSide && underSide !== host && Boolean(underSide.closest('button, a, input, select, textarea, [role="button"]'))
    if (underSide && !sideBlocked) {
      host.style.setProperty('left', `${sideLeft}px`, 'important')
      host.style.setProperty('top', `${sideTop}px`, 'important')
    } else {
      host.style.setProperty('left', `${Math.max(8, Math.min(window.innerWidth - 68, rect.right - 60))}px`, 'important')
      host.style.setProperty('top', `${Math.max(8, Math.min(window.innerHeight - 36, rect.bottom + 4))}px`, 'important')
    }
    const width = Math.min(300, window.innerWidth - 16)
    menu.style.width = `${width}px`
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rect.left))}px`
    const height = menu.hidden ? 220 : menu.getBoundingClientRect().height
    const below = rect.bottom + 6
    menu.style.top = `${below + height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - height - 6)}px`
  }

  const schedulePosition = () => {
    if (positionFrame !== null) return
    positionFrame = requestAnimationFrame(() => {
      positionFrame = null
      position()
    })
  }

  const select = async account => {
    const activeTrigger = trigger
    const activeMenu = menu
    activeTrigger.disabled = true
    menu.hidden = true
    dismissedField = field
    suppressOpenUntil = Date.now() + 600
    try {
      await onSelect(account, formToken)
      if (trigger === activeTrigger) activeTrigger.title = '账号已填入登录表单'
    } catch (error) {
      if (menu === activeMenu) {
        activeMenu.hidden = false
        activeMenu.querySelector('.status').textContent = error.message || '填充失败，请重试'
      }
    } finally {
      activeTrigger.disabled = false
    }
  }

  const create = () => {
    document.querySelectorAll('[data-utpm-inline]').forEach(element => element.remove())
    host = document.createElement('div')
    host.setAttribute('data-utpm-inline', '')
    host.style.cssText = 'all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;'
    shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `
      :host { all: initial; color-scheme: light; font-family: system-ui, "Microsoft YaHei", sans-serif; --surface:#ffffff; --surface-soft:#edf3f9; --text:#0f172a; --muted:#475569; --line:#cbd5e1; --primary:#2563eb; --primary-soft:#eff6ff; --shadow:0 8px 24px #0f172a30; }
      :host([data-theme-style="windows"]) { color-scheme:light; font-family:"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Microsoft YaHei", serif; --surface:#faf7ef; --surface-soft:#f3ede1; --text:#23201a; --muted:#625b50; --line:#dfd6c4; --primary:#9e3a34; --primary-soft:#efe4d6; --shadow:0 8px 24px #38261f24; }
      :host([data-theme-style="classic"]) { color-scheme:light; --surface:#ffffff; --surface-soft:#f4f4f6; --text:#18181b; --muted:#71717a; --line:#e4e4e7; --primary:#18181b; --primary-soft:#f4f4f5; --shadow:0 4px 16px #0002; }
      * { box-sizing: border-box; }
      button { font-family: inherit; font-size: 13px; line-height: 1.5; cursor: pointer; }
      .trigger { min-width: 48px; height: 30px; padding: 0 8px; border: 1px solid var(--line); border-radius: 15px; color: var(--primary); background: var(--surface-soft); box-shadow: 0 2px 8px #0002; font-size: 12px; }
      .trigger:hover, .trigger:focus-visible { border-color: var(--primary); outline: 2px solid var(--primary); outline-offset: 1px; }
      .trigger:disabled { opacity: .65; cursor: wait; }
      .menu { position: fixed; width: 300px; max-height: min(260px, calc(100vh - 16px)); overflow: auto; padding: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow); color: var(--text); font: inherit; font-size: 13px; line-height: 1.5; }
      .menu[hidden] { display: none; }
      .menu-title { padding: 4px 7px 7px; font-size: 12px; color: var(--muted); }
      .item { display: block; width: 100%; padding: 8px; border: 0; border-radius: 8px; background: transparent; text-align: left; color: inherit; }
      .item:hover { background: var(--primary-soft); outline: none; }
      .item:focus-visible { background: var(--primary-soft); outline: 2px solid var(--primary); outline-offset: -2px; }
      .item strong, .item span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .item strong { font-size: 13px; font-weight: 600; }
      .item span { margin-top: 2px; font-size: 12px; color: var(--muted); }
      .status { padding: 4px 7px; font-size: 12px; color: #b91c1c; }
      .status:empty { display: none; }
      .empty { padding: 8px; color: var(--muted); overflow-wrap: anywhere; }
      .empty p { margin: 0 0 8px; }
      .empty .origin { font-size: 12px; }
      .empty button { width: 100%; padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-soft); color: var(--text); }
      .empty button + button { margin-top: 6px; }
      @media (prefers-color-scheme: dark) {
        :host([data-theme-style="extension"]) { color-scheme:dark; --surface:#111827; --surface-soft:#0f172a; --text:#e2e8f0; --muted:#94a3b8; --line:#334155; --primary:#60a5fa; --primary-soft:#1e3a5f; --shadow:0 8px 24px #0008; }
        :host([data-theme-style="extension"]) .status { color: #fca5a5; }
      }
    `
    trigger = document.createElement('button')
    trigger.className = 'trigger'
    trigger.type = 'button'
    menu = document.createElement('div')
    menu.className = 'menu'
    menu.hidden = true
    menu.setAttribute('role', 'region')
    menu.setAttribute('aria-label', '此网站的账号选择')
    positionObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(schedulePosition) : null
    for (const target of [document.documentElement, document.body, menu]) {
      if (target) positionObserver?.observe(target)
    }
    trigger.addEventListener('click', event => {
      if (!event.isTrusted) return
      menu.hidden = !menu.hidden
      dismissedField = menu.hidden ? field : null
      trigger.setAttribute('aria-expanded', String(!menu.hidden))
      position()
      if (!menu.hidden) menu.querySelector('.item, .empty button')?.focus()
    })
    shadow.append(style, trigger, menu)
    document.documentElement.appendChild(host)
    listeners = new AbortController()
    window.addEventListener('scroll', schedulePosition, { capture: true, passive: true, signal: listeners.signal })
    window.addEventListener('resize', schedulePosition, { signal: listeners.signal })
    document.addEventListener('keydown', event => {
      if (!event.isTrusted) return
      if (event.key === 'Escape') { menu.hidden = true; dismissedField = field; trigger.setAttribute('aria-expanded', 'false') }
      if (event.key === 'ArrowDown' && event.composedPath()[0] === field) {
        event.preventDefault()
        menu.hidden = false
        trigger.setAttribute('aria-expanded', 'true')
        position()
        menu.querySelector('.item, .empty button')?.focus()
      }
    }, { signal: listeners.signal })
    shadow.addEventListener('keydown', event => {
      if (!event.isTrusted) return
      if (event.key === 'Escape') { menu.hidden = true; dismissedField = field; trigger.setAttribute('aria-expanded', 'false'); field?.focus() }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const items = [...menu.querySelectorAll('.item')]
      if (!items.length || menu.hidden) return
      event.preventDefault()
      const index = items.indexOf(shadow.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
      items[next].focus()
    })
    document.addEventListener('pointerdown', event => {
      if (event.composedPath()[0] === field) { dismissedField = null; suppressOpenUntil = 0; onRetry(); return }
      if (!event.composedPath().includes(host) && event.composedPath()[0] !== field) {
        menu.hidden = true
        dismissedField = field
        trigger.setAttribute('aria-expanded', 'false')
      }
    }, { signal: listeners.signal })
  }

  const show = (nextMatches, nextField, nextFormToken, state = null, openOnFocus = false, themeStyle = 'extension') => {
    if ((!nextMatches.length && !state) || !nextField || !nextField.isConnected) return hide()
    const activeTheme = ['extension', 'windows', 'classic'].includes(themeStyle) ? themeStyle : 'extension'
    const signature = JSON.stringify([nextMatches, state, activeTheme])
    const shouldOpen = openOnFocus && dismissedField !== nextField && Date.now() >= suppressOpenUntil
    if (host?.isConnected && field === nextField && formToken === nextFormToken && matchSignature === signature) {
      if (shouldOpen) { menu.hidden = false; trigger.setAttribute('aria-expanded', 'true') }
      return position()
    }
    if (host && !host.isConnected) hide()
    if (!host) create()
    const previousField = field
    host.dataset.themeStyle = activeTheme
    matches = nextMatches
    field = nextField
    if (previousField !== field) {
      if (previousField) positionObserver?.unobserve(previousField)
      positionObserver?.observe(field)
    }
    formToken = nextFormToken
    matchSignature = signature
    const isTotpPrompt = Boolean(state?.totpOnly)
    trigger.textContent = matches.length ? (isTotpPrompt ? `${matches.length} 验证码` : `${matches.length} 账号`) : state?.state === 'locked' ? '解锁' : isTotpPrompt ? '验证码' : '账号'
    trigger.setAttribute('aria-label', matches.length ? (isTotpPrompt ? `选择填充动态验证码，${matches.length} 个` : `选择匹配账号，${matches.length} 个`) : '打开账号选择')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.title = matches.length ? (isTotpPrompt ? '点击填入动态验证码' : '点击选择此网站账号') : state?.message || '点击查看账号选择'
    menu.replaceChildren()
    const heading = document.createElement('div')
    heading.className = 'menu-title'
    heading.textContent = isTotpPrompt ? '选择要填入的动态验证码' : '此网站的账号'
    menu.appendChild(heading)
    for (const account of matches) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'item'
      const title = document.createElement('strong')
      title.textContent = account.title || account.username || '未命名账号'
      const username = document.createElement('span')
      username.textContent = account.username || '无用户名'
      item.append(title, username)
      item.addEventListener('click', event => { if (event.isTrusted) select(account) })
      menu.appendChild(item)
    }
    if (!matches.length) {
      const empty = document.createElement('div')
      empty.className = 'empty'
      const message = document.createElement('p')
      message.textContent = state?.message || '没有此网站的匹配账号。'
      const origin = document.createElement('p')
      origin.className = 'origin'
      origin.textContent = state?.origin || ''
      const open = document.createElement('button')
      open.type = 'button'
      open.textContent = state?.state === 'locked' ? '打开密码库解锁' : '打开密码库'
      open.addEventListener('click', async event => {
        if (!event.isTrusted) return
        open.disabled = true
        try { await onOpenVault(); menu.hidden = true } catch (error) { message.textContent = error.message || '打开失败，请点击扩展工具栏重试' } finally { open.disabled = false }
      })
      empty.append(message, origin, open)
      if (state?.state === 'unavailable') {
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.textContent = '重新检测'
        retry.addEventListener('click', event => { if (event.isTrusted) onRetry() })
        empty.append(retry)
      }
      menu.append(empty)
    }
    const status = document.createElement('div')
    status.className = 'status'
    status.setAttribute('role', 'status')
    menu.appendChild(status)
    menu.hidden = !shouldOpen
    trigger.setAttribute('aria-expanded', String(shouldOpen))
    position()
  }

  return {
    show,
    hide,
    reposition: schedulePosition,
    hasField: () => Boolean(host && field)
  }
}
