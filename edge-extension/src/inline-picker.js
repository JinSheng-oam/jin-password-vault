export const createInlinePicker = onSelect => {
  let host = null
  let trigger = null
  let menu = null
  let field = null
  let matches = []
  let formToken = ''
  let listeners = null
  let positionTimer = null
  let shadow = null
  let matchSignature = ''

  const hide = () => {
    if (listeners) listeners.abort()
    if (positionTimer) clearInterval(positionTimer)
    if (host) host.remove()
    host = null
    shadow = null
    trigger = null
    menu = null
    field = null
    listeners = null
    positionTimer = null
  }

  const position = () => {
    if (!host || !field || !field.isConnected) return hide()
    const rect = field.getBoundingClientRect()
    const visible = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight
    host.style.display = visible ? 'block' : 'none'
    if (!visible) return
    const sideLeft = rect.right + 6
    const sideTop = Math.max(8, Math.min(window.innerHeight - 36, rect.top + (rect.height - 30) / 2))
    const underSide = sideLeft + 52 < window.innerWidth - 8
      ? document.elementFromPoint(sideLeft + 26, sideTop + 15)
      : null
    const sideBlocked = underSide && underSide !== host && Boolean(underSide.closest('button, a, input, select, textarea, [role="button"]'))
    if (underSide && !sideBlocked) {
      host.style.left = `${sideLeft}px`
      host.style.top = `${sideTop}px`
    } else {
      host.style.left = `${Math.max(8, Math.min(window.innerWidth - 60, rect.right - 52))}px`
      host.style.top = `${Math.max(8, Math.min(window.innerHeight - 36, rect.bottom + 4))}px`
    }
    menu.classList.toggle('above', rect.bottom > window.innerHeight - 220)
  }

  const select = async account => {
    trigger.disabled = true
    menu.hidden = true
    try {
      await onSelect(account, formToken)
      trigger.title = '账号已填入登录表单'
    } catch (error) {
      menu.hidden = false
      const status = menu.querySelector('.status')
      status.textContent = error.message || '填充失败，请重试'
    } finally {
      trigger.disabled = false
    }
  }

  const create = () => {
    host = document.createElement('div')
    host.setAttribute('data-utpm-inline', '')
    host.style.cssText = 'position:fixed!important;z-index:2147483647!important;display:block;'
    shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `
      :host { all: initial; font-family: system-ui, "Microsoft YaHei", sans-serif; }
      button { font: inherit; cursor: pointer; }
      .trigger { min-width: 48px; height: 30px; padding: 0 8px; border: 1px solid #a7f3d0; border-radius: 15px; color: #064e3b; background: #ecfdf5; box-shadow: 0 2px 8px #0002; font-size: 12px; }
      .trigger:hover, .trigger:focus-visible { border-color: #059669; outline: 2px solid #34d399; outline-offset: 1px; }
      .trigger:disabled { opacity: .65; cursor: wait; }
      .menu { position: absolute; top: 35px; right: 0; width: 240px; max-height: 220px; overflow: auto; padding: 6px; border: 1px solid #d1d5db; border-radius: 10px; background: #fff; box-shadow: 0 8px 24px #0003; color: #111827; }
      .menu.above { top: auto; bottom: 35px; }
      .menu[hidden] { display: none; }
      .menu-title { padding: 4px 7px 7px; font-size: 12px; color: #6b7280; }
      .item { display: block; width: 100%; padding: 8px; border: 0; border-radius: 6px; background: transparent; text-align: left; color: inherit; }
      .item:hover, .item:focus-visible { background: #ecfdf5; outline: none; }
      .item strong, .item span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .item strong { font-size: 13px; font-weight: 600; }
      .item span { margin-top: 2px; font-size: 12px; color: #6b7280; }
      .status { padding: 4px 7px; font-size: 12px; color: #b91c1c; }
      @media (prefers-color-scheme: dark) {
        .trigger { border-color: #047857; color: #d1fae5; background: #064e3b; }
        .menu { border-color: #475569; background: #1e293b; color: #f1f5f9; }
        .item:hover, .item:focus-visible { background: #064e3b; }
        .menu-title, .item span { color: #cbd5e1; }
        .status { color: #fca5a5; }
      }
    `
    trigger = document.createElement('button')
    trigger.className = 'trigger'
    trigger.type = 'button'
    menu = document.createElement('div')
    menu.className = 'menu'
    menu.hidden = true
    trigger.addEventListener('click', event => {
      if (!event.isTrusted) return
      if (matches.length === 1) select(matches[0])
      else {
        menu.hidden = !menu.hidden
        trigger.setAttribute('aria-expanded', String(!menu.hidden))
      }
    })
    shadow.append(style, trigger, menu)
    document.documentElement.appendChild(host)
    listeners = new AbortController()
    window.addEventListener('scroll', position, { capture: true, passive: true, signal: listeners.signal })
    window.addEventListener('resize', position, { signal: listeners.signal })
    positionTimer = setInterval(position, 400)
    document.addEventListener('keydown', event => {
      if (!event.isTrusted) return
      if (event.key === 'Escape') menu.hidden = true
      if (event.key === 'ArrowDown' && event.composedPath()[0] === field) {
        event.preventDefault()
        menu.hidden = false
        trigger.setAttribute('aria-expanded', 'true')
        menu.querySelector('.item')?.focus()
      }
    }, { signal: listeners.signal })
    shadow.addEventListener('keydown', event => {
      if (!event.isTrusted) return
      if (event.key === 'Escape') { menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); field?.focus() }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const items = [...menu.querySelectorAll('.item')]
      if (!items.length || menu.hidden) return
      event.preventDefault()
      const index = items.indexOf(shadow.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
      items[next].focus()
    })
    document.addEventListener('pointerdown', event => {
      if (!event.composedPath().includes(host) && event.composedPath()[0] !== field) {
        menu.hidden = true
        trigger.setAttribute('aria-expanded', 'false')
      }
    }, { signal: listeners.signal })
  }

  const show = (nextMatches, nextField, nextFormToken) => {
    if (!nextMatches.length || !nextField || !nextField.isConnected) return hide()
    const signature = JSON.stringify(nextMatches)
    if (host?.isConnected && field === nextField && formToken === nextFormToken && matchSignature === signature) return position()
    if (host && !host.isConnected) hide()
    if (!host) create()
    matches = nextMatches
    field = nextField
    formToken = nextFormToken
    matchSignature = signature
    trigger.textContent = `${matches.length} 账号`
    trigger.setAttribute('aria-label', matches.length === 1 ? `填充匹配账号：${matches[0].title}` : `选择匹配账号，${matches.length} 个`)
    trigger.setAttribute('aria-expanded', 'false')
    trigger.title = matches.length === 1 ? '点击填充此网站账号' : '点击选择此网站账号'
    menu.replaceChildren()
    const heading = document.createElement('div')
    heading.className = 'menu-title'
    heading.textContent = '此网站的账号'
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
    const status = document.createElement('div')
    status.className = 'status'
    status.setAttribute('role', 'status')
    menu.appendChild(status)
    menu.hidden = true
    position()
  }

  return { show, hide, reposition: position }
}
