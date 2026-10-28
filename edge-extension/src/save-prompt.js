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
    const themeStyle = ['extension', 'windows', 'classic'].includes(pending.themeStyle) ? pending.themeStyle : 'extension'
    const signature = JSON.stringify([pending.captureId, pending.connection, pending.mode, pending.groups, themeStyle])
    if (busy || (host?.isConnected && currentSignature === signature)) return
    hide()
    currentSignature = signature
    host = document.createElement('div')
    host.setAttribute('data-utpm-save-prompt', '')
    host.dataset.themeStyle = themeStyle
    host.style.cssText = 'all:initial!important;position:fixed!important;top:16px!important;right:16px!important;width:min(360px,calc(100vw - 32px))!important;z-index:2147483647!important;display:block!important;'
    const shadow = host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = `
      :host { all:initial; color-scheme:light; font:14px/1.5 system-ui,"Segoe UI","Microsoft YaHei",sans-serif; --surface:#ffffff; --surface-soft:#edf3f9; --text:#0f172a; --muted:#475569; --line:#cbd5e1; --primary:#2563eb; --primary-hover:#1d4ed8; --focus:#2563eb; --shadow:0 8px 32px #0f172a30; color:var(--text); }
      :host([data-theme-style="windows"]) { color-scheme:light; font-family:"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif; --surface:#faf7ef; --surface-soft:#f3ede1; --text:#23201a; --muted:#625b50; --line:#dfd6c4; --primary:#9e3a34; --primary-hover:#832b26; --focus:#9e3a34; --shadow:0 8px 32px #38261f24; }
      :host([data-theme-style="classic"]) { color-scheme:light; --surface:#ffffff; --surface-soft:#f4f4f6; --text:#18181b; --muted:#71717a; --line:#e4e4e7; --primary:#18181b; --primary-hover:#3f3f46; --focus:#18181b; --shadow:0 4px 16px #0002; }
      * { box-sizing:border-box; }
      section { font:inherit; color:var(--text); color-scheme:inherit; padding:18px 20px; border-radius:12px; background:var(--surface); border:1px solid var(--line); box-shadow:var(--shadow); max-height:calc(100dvh - 32px); overflow:auto; }
      h2 { margin:0 0 12px; font-size:17px; line-height:1.4; font-weight:700; letter-spacing:-0.01em; }
      p { margin:0; overflow-wrap:anywhere; }
      .site { color:var(--muted); font-size:12px; font-weight:500; margin-bottom:4px; }
      .user { font-size:14px; font-weight:650; line-height:1.4; }
      label { display:block; font-size:12px; font-weight:600; margin:14px 0 4px; color:var(--muted); }
      select { width:100%; min-height:36px; padding:6px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; color:inherit; background:var(--surface); }
      input.new-group-input { width:100%; min-height:36px; padding:6px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; color:inherit; background:var(--surface); margin-top:8px; }
      .status { margin-top:12px; font-size:12px; color:var(--muted); }
      .error { color:#b91c1c; }
      .actions { display:flex; gap:8px; justify-content:flex-end; margin-top:16px; }
      button { min-height:34px; padding:6px 14px; border:1px solid var(--line); border-radius:8px; font:inherit; font-weight:500; color:inherit; background:var(--surface); cursor:pointer; transition:all 0.15s ease; }
      button:hover { background:var(--surface-soft); }
      button.primary { background:var(--primary); border-color:var(--primary); color:#fff; font-weight:600; }
      button.primary:hover { background:var(--primary-hover); }
      button:disabled { opacity:.55; cursor:default; }
      :focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
      @media (prefers-color-scheme:dark) {
        :host([data-theme-style="extension"]) { color-scheme:dark; --surface:#111827; --surface-soft:#1e293b; --text:#e2e8f0; --muted:#94a3b8; --line:#334155; --primary:#60a5fa; --primary-hover:#3b82f6; --focus:#60a5fa; --shadow:0 8px 32px #0008; }
        :host([data-theme-style="extension"]) .error { color:#fca5a5; }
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
    const newGroupInput = document.createElement('input')
    newGroupInput.type = 'text'
    newGroupInput.className = 'new-group-input'
    newGroupInput.id = 'utpm-new-group-name'
    newGroupInput.placeholder = '输入新分组名称'
    newGroupInput.setAttribute('aria-label', '新分组名称')

    const hasExistingGroups = Array.isArray(pending.groups) && pending.groups.length > 0
    if (pending.mode !== 'update' && pending.connection === 'unlocked') {
      const label = document.createElement('label')
      label.htmlFor = hasExistingGroups ? 'utpm-save-group' : 'utpm-new-group-name'
      label.textContent = hasExistingGroups ? '保存到分组' : '新建分组并保存'
      card.append(label)

      if (hasExistingGroups) {
        select.id = 'utpm-save-group'
        for (const group of pending.groups) {
          const option = document.createElement('option')
          option.value = group.id
          option.textContent = group.name
          select.append(option)
        }
        const newOption = document.createElement('option')
        newOption.value = '__NEW__'
        newOption.textContent = '+ 新建分组...'
        select.append(newOption)
        card.append(select)

        newGroupInput.style.display = 'none'
        card.append(newGroupInput)
      } else {
        newGroupInput.style.display = 'block'
        card.append(newGroupInput)
      }
    }
    const status = document.createElement('p')
    status.className = 'status'
    status.setAttribute('role', 'status')

    const actions = document.createElement('div')
    actions.className = 'actions'
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.textContent = '暂不保存'
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'primary'
    save.textContent = pending.mode === 'update' ? '更新密码' : '保存密码'

    const updateControlsState = () => {
      if (pending.connection !== 'unlocked') {
        status.textContent = '请先在扩展中连接并解锁密码库，再确认保存。'
        save.disabled = true
        return
      }
      if (pending.mode === 'update') {
        status.textContent = '确认后才会写入密码库。'
        save.disabled = false
        return
      }
      if (!hasExistingGroups) {
        const hasText = Boolean(newGroupInput.value.trim())
        status.textContent = hasText
          ? '确认后将新建该分组并保存账号。'
          : '请输入新分组名称，确认后将自动新建分组并保存。'
        save.disabled = !hasText
        return
      }
      if (select.value === '__NEW__') {
        const hasText = Boolean(newGroupInput.value.trim())
        status.textContent = hasText
          ? '确认后将新建该分组并保存账号。'
          : '请输入新分组名称，确认后将自动新建分组并保存。'
        save.disabled = !hasText
        return
      }
      status.textContent = '确认后才会写入密码库。'
      save.disabled = false
    }

    if (hasExistingGroups) {
      select.addEventListener('change', () => {
        if (select.value === '__NEW__') {
          newGroupInput.style.display = 'block'
          newGroupInput.focus()
        } else {
          newGroupInput.style.display = 'none'
        }
        updateControlsState()
      })
    }

    newGroupInput.addEventListener('input', () => {
      updateControlsState()
    })

    const act = async (event, type) => {
      if (!event.isTrusted || busy) return
      busy = true
      dismiss.disabled = true
      save.disabled = true
      select.disabled = true
      newGroupInput.disabled = true
      const id = pending.captureId
      try {
        const isNew = pending.mode !== 'update' && (!hasExistingGroups || select.value === '__NEW__')
        const newGroupName = isNew ? newGroupInput.value.trim() : ''
        const groupId = isNew ? '' : select.value
        await request(type, { captureId: id, groupId, newGroupName })
        hide()
      } catch (error) {
        status.className = 'status error'
        status.textContent = error.message || '操作失败，请重试'
        dismiss.disabled = false
        select.disabled = false
        newGroupInput.disabled = false
        updateControlsState()
      } finally {
        busy = false
      }
    }
    newGroupInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !save.disabled) act(event, 'SAVE_CAPTURE_PROMPT')
    })
    updateControlsState()
    dismiss.addEventListener('click', event => act(event, 'DISMISS_CAPTURE_PROMPT'))
    save.addEventListener('click', event => act(event, 'SAVE_CAPTURE_PROMPT'))
    shadow.addEventListener('keydown', event => {
      if (event.key === 'Escape') act(event, 'DISMISS_CAPTURE_PROMPT')
    })
    actions.append(dismiss, save)
    card.append(status, actions)
    shadow.append(style, card)
    document.documentElement.append(host)
  }

  return { show, hide }
}
