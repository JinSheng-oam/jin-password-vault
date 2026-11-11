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
    const signature = JSON.stringify([pending.captureId, pending.connection, pending.mode, pending.existingAccountId, pending.groups, themeStyle])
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
      [hidden] { display:none!important; }
      section { font:inherit; color:var(--text); color-scheme:inherit; padding:18px 20px; border-radius:12px; background:var(--surface); border:1px solid var(--line); box-shadow:var(--shadow); max-height:calc(100dvh - 32px); overflow:auto; }
      h2 { margin:0 0 12px; font-size:17px; line-height:1.4; font-weight:700; letter-spacing:-0.01em; }
      p { margin:0; overflow-wrap:anywhere; }
      .site { color:var(--muted); font-size:12px; font-weight:500; margin-bottom:4px; }
      label { display:block; font-size:12px; font-weight:600; margin:10px 0 4px; color:var(--muted); }
      input, textarea, button.group-trigger { width:100%; min-height:36px; padding:6px 10px; border:1px solid var(--line); border-radius:8px; font:inherit; color:inherit; background:var(--surface); }
      textarea { display:block; min-height:56px; resize:vertical; }
      input.new-group-input:not(:first-child) { margin-top:6px; }
      button.group-trigger { display:flex; gap:10px; align-items:center; justify-content:space-between; text-align:left; }
      .group-trigger span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .group-trigger::after { content:""; flex:none; width:7px; height:7px; border:solid var(--muted); border-width:0 1.5px 1.5px 0; transform:rotate(45deg) translateY(-2px); }
      .group-trigger[aria-expanded="true"]::after { transform:rotate(225deg) translateY(-1px); }
      .group-options { display:grid; gap:2px; max-height:144px; overflow:auto; margin-top:4px; padding:4px; background:var(--surface); border:1px solid var(--line); border-radius:8px; }
      .group-options button { border:0; border-radius:5px; min-width:0; text-align:left; overflow-wrap:anywhere; padding:5px 8px; }
      .group-options button[aria-pressed="true"] { background:var(--surface-soft); font-weight:650; }
      .status { margin-top:12px; font-size:12px; color:var(--muted); }
      .status:empty { margin:0; }
      .error { color:#b91c1c; }
      .actions { display:flex; gap:8px; justify-content:flex-end; margin-top:16px; }
      button { min-height:34px; padding:6px 14px; border:1px solid var(--line); border-radius:8px; font:inherit; font-weight:500; color:inherit; background:var(--surface); cursor:pointer; transition:all 0.15s ease; }
      button:hover { background:var(--surface-soft); }
      button.primary { background:var(--primary); border-color:var(--primary); color:#fff; font-weight:600; }
      button.primary:hover { background:var(--primary-hover); }
      button:disabled { opacity:.55; cursor:default; }
      :focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
      @media (prefers-color-scheme:dark) {
        :host([data-theme-style="extension"]) { color-scheme:dark; --surface:#111827; --surface-soft:#1e293b; --text:#e2e8f0; --muted:#94a3b8; --line:#334155; --primary:#2563eb; --primary-hover:#1d4ed8; --focus:#60a5fa; --shadow:0 8px 32px #0008; }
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
    card.append(title, site)
    const unlocked = pending.connection === 'unlocked'
    const creating = pending.mode !== 'update'
    const initialFields = { title: pending.title || pending.origin, username: pending.username || '', remark: pending.remark || '' }
    const fields = new Map()
    if (unlocked) {
      for (const [key, labelText, maxLength] of [['title', '标题', 4096], ['username', '用户名', 4096], ['remark', '备注', 20000]]) {
        const label = document.createElement('label')
        const input = document.createElement(key === 'remark' ? 'textarea' : 'input')
        input.id = 'utpm-save-' + key
        input.value = initialFields[key]
        input.maxLength = maxLength
        input.autocomplete = 'off'
        if (key === 'title') input.required = true
        if (key === 'remark') input.rows = 2
        label.htmlFor = input.id
        label.textContent = labelText
        fields.set(key, input)
        card.append(label, input)
      }
    }
    const groupTrigger = document.createElement('button')
    const groupValue = document.createElement('span')
    const groupOptions = document.createElement('div')
    const groupPicker = document.createElement('div')
    const options = []
    const groups = Array.isArray(pending.groups) ? pending.groups : []
    let groupId = groups[0]?.id || ''
    const setGroupExpanded = (open, focusTrigger = false) => {
      groupOptions.hidden = !open
      groupTrigger.setAttribute('aria-expanded', String(open))
      if (focusTrigger) groupTrigger.focus()
    }
    const newGroupInput = document.createElement('input')
    newGroupInput.type = 'text'
    newGroupInput.className = 'new-group-input'
    newGroupInput.id = 'utpm-new-group-name'
    newGroupInput.placeholder = '输入新分组名称'
    newGroupInput.setAttribute('aria-label', '新分组名称')
    newGroupInput.maxLength = 50

    if (creating && unlocked) {
      const label = document.createElement('label')
      label.htmlFor = groups.length ? 'utpm-save-group' : 'utpm-new-group-name'
      label.id = 'utpm-save-group-label'
      label.textContent = groups.length ? '保存到分组' : '新建分组并保存'
      card.append(label)

      if (groups.length) {
        groupTrigger.type = 'button'
        groupTrigger.id = 'utpm-save-group'
        groupTrigger.className = 'group-trigger'
        groupTrigger.setAttribute('aria-controls', 'utpm-save-group-options')
        groupTrigger.setAttribute('aria-labelledby', 'utpm-save-group-label utpm-save-group-value')
        groupValue.id = 'utpm-save-group-value'
        groupValue.textContent = groups[0].name
        groupTrigger.append(groupValue)
        groupOptions.id = 'utpm-save-group-options'
        groupOptions.className = 'group-options'
        groupOptions.setAttribute('role', 'group')
        groupOptions.setAttribute('aria-labelledby', label.id)
        for (const group of [...groups, { id: '', name: '新建分组…' }]) {
          const option = document.createElement('button')
          option.type = 'button'
          option.textContent = group.name
          option.setAttribute('aria-pressed', String(group.id === groupId))
          option.addEventListener('click', () => {
            groupId = group.id
            groupValue.textContent = group.name
            for (const item of options) item.setAttribute('aria-pressed', String(item === option))
            newGroupInput.hidden = Boolean(groupId)
            setGroupExpanded(false, Boolean(groupId))
            if (!groupId) newGroupInput.focus()
            updateControlsState()
          })
          options.push(option)
          groupOptions.append(option)
        }
        groupTrigger.addEventListener('click', () => {
          const open = groupOptions.hidden
          setGroupExpanded(open)
          if (open) options.find(option => option.getAttribute('aria-pressed') === 'true')?.focus()
        })
        groupOptions.addEventListener('keydown', event => {
          const index = options.indexOf(event.target)
          const target = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: options.length - 1 }[event.key]
          if (target === undefined) return
          event.preventDefault()
          options[Math.min(options.length - 1, Math.max(0, target))]?.focus()
        })
        groupPicker.addEventListener('focusout', event => {
          if (!groupPicker.contains(event.relatedTarget)) setGroupExpanded(false)
        })
        setGroupExpanded(false)
        newGroupInput.hidden = true
        groupPicker.append(groupTrigger, groupOptions, newGroupInput)
        card.append(groupPicker)
      } else {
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
      status.className = 'status'
      status.textContent = ''
      if (!unlocked) {
        status.textContent = '请先在扩展中连接并解锁密码库，再确认保存。'
        save.disabled = true
        return
      }
      save.disabled = !fields.get('title').value.trim() || (creating && !groupId && !newGroupInput.value.trim())
    }

    for (const input of [...fields.values(), newGroupInput]) input.addEventListener('input', updateControlsState)

    const act = async (event, type) => {
      if (!event.isTrusted || busy || (type === 'SAVE_CAPTURE_PROMPT' && save.disabled)) return
      busy = true
      dismiss.disabled = true
      save.disabled = true
      setGroupExpanded(false)
      const inputs = [groupTrigger, newGroupInput, ...fields.values()]
      for (const input of inputs) input.disabled = true
      const id = pending.captureId
      try {
        const edits = Object.fromEntries([...fields].filter(([key, input]) => input.value !== initialFields[key]).map(([key, input]) => [key, input.value]))
        const newGroupName = creating && !groupId ? newGroupInput.value.trim() : ''
        await request(type, type === 'DISMISS_CAPTURE_PROMPT' ? { captureId: id } : {
          captureId: id, mode: pending.mode, accountId: pending.existingAccountId, groupId, newGroupName, ...edits
        })
        hide()
      } catch (error) {
        dismiss.disabled = false
        for (const input of inputs) input.disabled = false
        updateControlsState()
        status.className = 'status error'
        status.textContent = error.message || '操作失败，请重试'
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
      if (event.key !== 'Escape' || !event.isTrusted) return
      event.stopPropagation()
      if (!groupOptions.hidden && groups.length && creating && unlocked) setGroupExpanded(false, true)
      else act(event, 'DISMISS_CAPTURE_PROMPT')
    })
    actions.append(dismiss, save)
    card.append(status, actions)
    shadow.append(style, card)
    document.documentElement.append(host)
  }

  return { show, hide }
}
