// Keep confirmation controls in an isolated, closed shadow tree. Page scripts
// cannot press these controls; synthetic events never authorize a vault write.
export const createSavePrompt = request => {
  let host = null
  let currentSignature = ''
  let busy = false

  const hide = () => {
    if (host) host.remove()
    host = null
    currentSignature = ''
  }

  const show = pending => {
    if (!pending) return hide()
    const signature = JSON.stringify([pending.captureId, pending.connection, pending.mode, pending.groups])
    if (busy || (host?.isConnected && currentSignature === signature)) return
    hide()
    currentSignature = signature
    host = document.createElement('div')
    host.setAttribute('data-utpm-save-prompt', '')
    host.style.cssText = 'all:initial!important;position:fixed!important;top:16px!important;right:16px!important;width:min(360px,calc(100vw - 32px))!important;z-index:2147483647!important;display:block!important;'
    const shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `
      :host { all:initial; color-scheme:light dark; font:14px/1.5 system-ui,"Segoe UI","Microsoft YaHei",sans-serif; color:#172033; }
      * { box-sizing:border-box; }
      section { font:14px/1.5 system-ui,"Segoe UI","Microsoft YaHei",sans-serif; color:#172033; color-scheme:light dark; padding:18px; border-radius:12px; background:#fff; box-shadow:0 8px 32px #0f172a30; max-height:calc(100dvh - 32px); overflow:auto; }
      h2 { margin:0 0 12px; font-size:17px; line-height:1.5; font-weight:650; }
      p { margin:0; overflow-wrap:anywhere; }
      .site { color:#64748b; font-size:12px; margin-bottom:4px; }
      .user { font-size:14px; font-weight:600; }
      label { display:block; font-size:12px; margin:14px 0 4px; color:#64748b; }
      select { width:100%; min-height:36px; padding:6px; border:1px solid #dbe3ed; border-radius:6px; font:inherit; color:inherit; background:#fff; }
      .status { margin-top:12px; font-size:12px; color:#64748b; }
      .error { color:#b91c1c; }
      .actions { display:flex; gap:8px; justify-content:flex-end; margin-top:16px; }
      button { min-height:36px; padding:6px 14px; border:1px solid #dbe3ed; border-radius:6px; font:inherit; color:inherit; background:#fff; cursor:pointer; }
      button:hover { background:#eef3f8; }
      button.primary { background:#1e3a5f; border-color:#1e3a5f; color:#fff; }
      button.primary:hover { background:#294f7c; }
      button:disabled { opacity:.55; cursor:default; }
      :focus-visible { outline:2px solid #2563eb; outline-offset:2px; }
      @media (prefers-color-scheme:dark) {
        :host { color:#e2e8f0; }
        section { color:#e2e8f0; }
        section,select,button { background:#172033; }
        select,button { border-color:#475569; }
        .site,label,.status { color:#b6c3d4; }
        button:hover { background:#29405d; }
        button.primary { background:#294f7c; border-color:#294f7c; }
        .error { color:#fca5a5; }
      }
    `
    const card = document.createElement('section')
    card.setAttribute('role', 'dialog')
    card.setAttribute('aria-label', '保存登录信息')
    const title = document.createElement('h2')
    title.textContent = pending.mode === 'update' ? '更新已保存的密码？' : '保存登录信息？'
    const site = document.createElement('p')
    site.className = 'site'
    site.textContent = pending.origin
    const user = document.createElement('p')
    user.className = 'user'
    user.textContent = pending.username || '未识别用户名'
    card.append(title, site, user)
    const select = document.createElement('select')
    if (pending.mode !== 'update' && pending.connection === 'unlocked' && pending.groups.length) {
      const label = document.createElement('label')
      label.htmlFor = 'utpm-save-group'
      label.textContent = '保存到分组'
      select.id = label.htmlFor
      for (const group of pending.groups) {
        const option = document.createElement('option')
        option.value = group.id
        option.textContent = group.name
        select.append(option)
      }
      card.append(label, select)
    }
    const status = document.createElement('p')
    status.className = 'status'
    status.setAttribute('role', 'status')
    status.textContent = pending.connection !== 'unlocked'
      ? '请先在扩展中连接并解锁密码库，再确认保存。'
      : pending.mode !== 'update' && !pending.groups.length
        ? '请先在扩展中新建分组，再确认保存。'
        : '确认后才会写入密码库。'
    const actions = document.createElement('div')
    actions.className = 'actions'
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.textContent = '暂不保存'
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'primary'
    save.textContent = pending.mode === 'update' ? '更新密码' : '保存密码'
    save.disabled = pending.connection !== 'unlocked' || (pending.mode !== 'update' && !pending.groups.length)
    const act = async (event, type) => {
      if (!event.isTrusted || busy) return
      busy = true
      dismiss.disabled = true
      save.disabled = true
      select.disabled = true
      const id = pending.captureId
      try {
        await request(type, { captureId: id, groupId: select.value })
        hide()
      } catch (error) {
        status.className = 'status error'
        status.textContent = error.message || '操作失败，请重试'
        dismiss.disabled = false
        save.disabled = pending.connection !== 'unlocked' || (pending.mode !== 'update' && !pending.groups.length)
        select.disabled = false
      } finally {
        busy = false
      }
    }
    dismiss.addEventListener('click', event => act(event, 'DISMISS_CAPTURE_PROMPT'))
    save.addEventListener('click', event => act(event, 'SAVE_CAPTURE_PROMPT'))
    actions.append(dismiss, save)
    card.append(status, actions)
    shadow.append(style, card)
    document.documentElement.append(host)
  }

  return { show, hide }
}
