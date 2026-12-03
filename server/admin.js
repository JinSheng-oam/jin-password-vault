'use strict'

const $ = id => document.getElementById(id)
const localTime = date => new Date(date).toLocaleString('zh-CN')
const deviceButtons = new Map()
let csrf = ''
let busy = false
let deviceOwner = null
const messages = {
  INVALID_CREDENTIALS: '管理员账号或密码不正确。', LOGIN_REQUIRED: '登录已过期，请重新登录。',
  USERNAME_TAKEN: '账号已存在。', INVALID_USERNAME: '请输入 2–64 位字母、数字、点、下划线或连字符。',
  UPDATE_UNAVAILABLE: '无法读取 GitHub 发布版本，请检查服务器网络后重试。',
  RATE_LIMIT: '操作过于频繁，请稍后重试。', NOT_FOUND: '记录已不存在，请刷新后重试。'
}

function show (message = '') {
  $('message').textContent = message
  $('message').hidden = !message
  if (message) $('message').scrollIntoView({ block: 'nearest' })
}

function showPassword (password = '', username = '') {
  $('temporary-password').value = password
  $('temporary-detail').textContent = password ? `${username} 首次使用此密码登录时需要改密。` : ''
  $('copy-password').textContent = '复制'
  $('copy-status').textContent = ''
  $('temporary').hidden = !password
}

async function api (path, method = 'GET', data) {
  const headers = csrf && method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}
  if (data) headers['Content-Type'] = 'application/json'
  const response = await fetch('/api/v1/admin' + path, { method, headers, body: data && JSON.stringify(data), cache: 'no-store' })
  if (response.status === 204) return undefined
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && path !== '/login') loginOnly()
    throw new Error(messages[body.code] || (response.status === 404 ? messages.NOT_FOUND : '操作失败，请稍后重试。'))
  }
  return body
}

function loginOnly () {
  csrf = ''
  showPassword()
  closeDevices()
  deviceButtons.clear()
  $('users').replaceChildren()
  $('admin-name').textContent = ''
  $('update-version').textContent = ''
  $('update-result').hidden = true
  $('update-release').hidden = true
  $('update-release').removeAttribute('href')
  $('session').hidden = true
  $('panel').hidden = true
  $('login').hidden = false
}

async function run (action, button) {
  if (busy) return
  busy = true
  if (button) button.setAttribute('aria-disabled', 'true')
  show()
  try { await action() } catch (failure) { show(failure.message) } finally {
    if (button) button.removeAttribute('aria-disabled')
    busy = false
  }
}

function text (tag, value, className) {
  const element = document.createElement(tag)
  element.textContent = value
  element.className = className
  return element
}

function button (label, action, className = '') {
  const element = text('button', label, className)
  element.type = 'button'
  element.addEventListener('click', () => run(action, element))
  return element
}

function confirmAction (title, detail, label) {
  const dialog = $('confirm-action')
  $('confirm-title').textContent = title
  $('confirm-detail').textContent = detail
  $('confirm-submit').textContent = label
  dialog.returnValue = ''
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true })
    dialog.showModal()
  })
}

function markDevices (control, open) {
  if (!control) return
  control.setAttribute('aria-expanded', String(open))
  control.closest('.user').toggleAttribute('data-selected', open)
}

function closeDevices (restoreFocus = false) {
  const previous = deviceButtons.get(deviceOwner?.id)
  markDevices(previous, false)
  deviceOwner = null
  $('devices').hidden = true
  $('device-list').replaceChildren()
  if (restoreFocus) previous?.focus()
}

async function loadDevices (user, focus = false) {
  const root = '/users/' + user.id + '/devices'
  const devices = await api(root)
  markDevices(deviceButtons.get(deviceOwner?.id), false)
  deviceOwner = user
  markDevices(deviceButtons.get(user.id), true)
  $('device-title').textContent = user.username + ' 的设备会话'
  $('device-list').replaceChildren(...devices.map(device => {
    const item = document.createElement('li')
    item.className = 'device'
    const info = text('div', device.name, 'device-name')
    const expiry = text('time', '到期 ' + localTime(device.expires_at), 'device-time')
    expiry.dateTime = new Date(device.expires_at).toISOString()
    info.append(expiry)
    item.append(info, button('撤销', async () => {
      if (!await confirmAction('撤销设备会话', `${device.name} 需要重新登录才能继续同步。`, '撤销会话')) return
      await api(root + '/' + device.id, 'DELETE')
      await loadDevices(user, true)
    }, 'danger'))
    return item
  }))
  $('empty-devices').hidden = devices.length > 0
  $('devices').hidden = false
  if (focus) $('device-title').focus()
}

async function loadUsers () {
  const users = await api('/users')
  deviceButtons.clear()
  $('users').replaceChildren(...users.map(user => {
    const row = document.createElement('li')
    row.className = 'user user-grid'
    const title = text('span', user.username, 'user-name')
    const state = !user.enabled ? 'inactive' : user.must_change ? 'waiting' : 'active'
    const status = text('span', { inactive: '已停用', waiting: '待修改登录密码', active: '已启用' }[state], 'status ' + state)
    const actions = document.createElement('div')
    actions.className = 'actions'
    const path = '/users/' + user.id
    const devices = button('设备', () => loadDevices(user, true), 'quiet')
    devices.setAttribute('aria-controls', 'devices')
    deviceButtons.set(user.id, devices)

    const reset = button('重置登录密码', async () => {
      if (!await confirmAction('重置登录密码', `${user.username} 的所有设备会话将被撤销，用户下次登录时需要使用新的临时密码。`, '重置密码')) return
      showPassword((await api(path + '/reset-password', 'POST')).temporaryPassword, user.username)
      if (deviceOwner?.id === user.id) closeDevices()
      await loadUsers()
      $('copy-password').focus()
    }, 'quiet')
    const toggle = button(user.enabled ? '停用' : '恢复', async () => {
      if (user.enabled && !await confirmAction('停用用户', `${user.username} 的所有设备会话将被撤销，恢复账号后才可重新登录。`, '停用用户')) return
      await api(path + (user.enabled ? '/disable' : '/enable'), 'POST')
      if (deviceOwner?.id === user.id) closeDevices()
      await loadUsers()
      deviceButtons.get(user.id)?.focus()
    }, user.enabled ? 'quiet danger' : 'quiet')
    actions.append(devices, reset, toggle)
    row.append(title, status, actions)
    markDevices(devices, deviceOwner?.id === user.id)
    return row
  }))
  $('user-count').textContent = users.length + ' 个用户'
  $('directory-head').hidden = !users.length
  $('empty-users').hidden = users.length > 0
}

async function enter () {
  const session = await api('/session')
  csrf = session.csrf
  await loadUsers()
  $('admin-name').textContent = session.username
  $('update-version').textContent = '当前版本 v' + session.version
  $('login').hidden = true
  $('panel').hidden = false
  $('session').hidden = false
}

$('check-update').addEventListener('click', () => run(async () => {
  const status = $('update-result')
  const link = $('update-release')
  link.hidden = true
  status.hidden = false
  status.textContent = '正在检查…'
  try {
    const update = await api('/update')
    status.textContent = update.status === 'available'
      ? `发现 v${update.version}。请在部署主机备份数据库，再更新到该版本并重建容器。`
      : update.status === 'current' ? '已是最新稳定版。' : '当前构建不在稳定更新通道。'
    if (update.status === 'available') {
      link.href = update.page
      link.hidden = false
    }
  } catch (failure) {
    status.textContent = failure.message
  }
}, $('check-update')))

$('login').addEventListener('submit', event => {
  event.preventDefault()
  const form = event.currentTarget
  const data = Object.fromEntries(new FormData(form))
  run(async () => {
    form.elements.password.value = ''
    await api('/login', 'POST', data)
    form.reset()
    await enter()
    $('users-title').focus()
  }, event.submitter)
})
$('new-user').addEventListener('submit', event => {
  event.preventDefault()
  const form = event.currentTarget
  const data = Object.fromEntries(new FormData(form))
  run(async () => {
    const created = await api('/users', 'POST', data)
    showPassword(created.temporaryPassword, created.username)
    form.reset()
    await loadUsers()
    $('copy-password').focus()
  }, event.submitter)
})
$('logout').addEventListener('click', event => run(async () => {
  await api('/logout', 'POST')
  loginOnly()
  $('login').elements.username.focus()
}, event.currentTarget))
$('copy-password').addEventListener('click', event => run(async () => {
  const field = $('temporary-password')
  try {
    await navigator.clipboard.writeText(field.value)
    $('copy-password').textContent = '已复制'
    $('copy-status').textContent = '一次性登录密码已复制'
  } catch (_) {
    field.select()
    show('无法自动复制。密码已选中，可手动复制。')
  }
}, event.currentTarget))
$('hide-password').addEventListener('click', () => {
  showPassword()
  $('new-user').elements.username.focus()
})
$('hide-devices').addEventListener('click', () => closeDevices(true))
enter().catch(() => loginOnly())
