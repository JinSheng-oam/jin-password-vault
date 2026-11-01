'use strict'

// One scheduling policy for desktop, extension and mobile. No vault data lives here.
const syncError = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra })
function classifyError (error) {
  const code = String(error?.code || '')
  const text = String(error?.message || '')
  if (/DEVICE_RETIRED/.test(code)) return { kind: 'attention', retry: false, action: '请在另一台活动设备上重新启用此设备后再同步' }
  if (/AUTH_FAILED|INTEGRITY/.test(code) || /认证失败/.test(text)) return { kind: 'attention', retry: false, action: '请保留本机数据并核对备份，勿覆盖异常云端文件' }
  if (/^SYNC_AUTH$|401/.test(code) || /主密码错误|凭据.*无效/.test(text)) return { kind: 'authentication', retry: false, action: '请重新验证密码和 WebDAV 凭据' }
  if (/GENERATION|PROTOCOL|VERSION/.test(code) || /代次|密钥配置已变化|重新连接|不支持的同步协议|更新客户端/.test(text)) return { kind: 'reconnect', retry: false, action: '请核对密码库与客户端版本后重新连接' }
  if (/TLS|CERT/.test(code) || /证书/.test(text) && !/网络/.test(text)) return { kind: 'certificate', retry: false, action: '请检查服务器证书，不要关闭证书验证' }
  if (/FORBIDDEN|MISSING|QUOTA|FORMAT|SIZE|LOCAL_STORAGE|SECURITY_STORE/.test(code) || /不存在|已删除|格式异常|过大|权限/.test(text)) return { kind: 'attention', retry: false, action: '请核对服务器、备份及本机剩余空间' }
  if (/BUSY|RATE/.test(code) || /其他设备|锁.*占用|稍后重试/.test(text)) return { kind: 'busy', retry: true, action: '正在等待其他设备或服务器' }
  if (/LOCKED|CANCEL/.test(code) || /已锁定|已取消/.test(text)) return { kind: 'locked', retry: false, action: '解锁后继续同步' }
  return { kind: 'network', retry: true, action: '网络恢复后自动重试，也可手动同步' }
}
function createConflictRetry ({ deadlineMs = 30000, now = Date.now, random = Math.random, sleep = delay => new Promise(resolve => setTimeout(resolve, delay)) } = {}) {
  const deadline = now() + deadlineMs
  let attempt = 0
  let nextRetryAt = 0
  return {
    deadline,
    nextRetryAt: () => nextRetryAt,
    async wait () {
      const remaining = deadline - now()
      if (remaining <= 0) return false
      const base = Math.min(2000, 250 * (2 ** Math.min(attempt++, 3)))
      const delay = Math.min(remaining, Math.max(100, Math.round(base * (0.8 + random() * 0.4))))
      nextRetryAt = now() + delay
      await sleep(delay)
      return now() < deadline
    }
  }
}
function createSyncRuntime ({ run, enabled, onChange = () => {}, intervalMs = 30000, now = Date.now, random = Math.random, timers = { setTimeout: (...args) => globalThis.setTimeout(...args), clearTimeout: (...args) => globalThis.clearTimeout(...args) } }) {
  let timer = null
  let active = false
  let running = false
  let attempts = 0
  let dirty = false
  let manuallyPaused = false
  let minimumRetryAt = 0
  let generation = 0
  let state = { phase: 'paused', errorKind: '', action: '', retryAt: 0, lastCheck: 0, nextCheck: 0 }
  const emit = () => { try { onChange({ ...state }) } catch (_) {} }
  const clear = () => { if (timer !== null) timers.clearTimeout(timer); timer = null; state.nextCheck = 0 }
  const arm = (delay, retry = false) => {
    clear()
    if (!active || !enabled()) return
    const revision = generation
    state.nextCheck = now() + delay
    state.retryAt = retry ? state.nextCheck : 0
    timer = timers.setTimeout(() => {
      timer = null
      if (revision !== generation || !active || !enabled()) return
      trigger().catch(() => {})
    }, delay)
    timer?.unref?.()
    emit()
  }
  const begin = () => { clear(); active = enabled(); running = true; dirty = false; state = { ...state, phase: 'syncing', retryAt: 0 }; emit() }
  const progress = (phase, action) => { if (!running) return; state = { ...state, phase, action, retryAt: 0 }; emit() }
  const success = () => {
    running = false; attempts = 0
    minimumRetryAt = 0
    active = enabled() && !manuallyPaused
    state = { ...state, phase: manuallyPaused ? 'paused' : 'ready', errorKind: manuallyPaused ? 'paused' : '', action: manuallyPaused ? '同步已暂停' : '', retryAt: 0, lastCheck: now() }
    arm(dirty ? 1000 : intervalMs); dirty = false; emit()
  }
  const failure = error => {
    running = false
    const result = classifyError(error)
    state = { ...state, phase: manuallyPaused || result.kind === 'locked' ? 'paused' : result.retry ? 'retrying' : 'attention', errorKind: manuallyPaused ? 'paused' : result.kind, action: manuallyPaused ? '同步已暂停' : result.action, retryAt: 0 }
    clear()
    if (result.retry && !manuallyPaused) {
      minimumRetryAt = now() + (Number(error?.retryAfterMs) || 0)
      const delay = Math.min(300000, 5000 * 2 ** Math.min(attempts++, 6))
      arm(Math.max(Math.round(delay * (0.8 + random() * 0.4)), Number(error?.retryAfterMs) || 0), true)
    }
    emit()
  }
  const trigger = async () => {
    if (manuallyPaused || !enabled() || running) return
    const revision = generation
    try { return await run() } finally {
      // A coalesced/too-recent request may return without begin/success. Keep
      // periodic checks alive rather than consuming the only scheduled timer.
      if (revision === generation && active && enabled() && timer === null && !running && state.phase !== 'attention') arm(Math.max(intervalMs, state.retryAt - now()), state.retryAt > now())
    }
  }
  return {
    begin, progress, success, failure,
    waiting (retryAt = now() + 250) { state = { ...state, phase: 'retrying', errorKind: 'busy', action: '其他设备正在同步，已重新读取并合并', retryAt }; emit() },
    trigger,
    start () { if (manuallyPaused || active) return; active = true; state.phase = 'waiting'; arm(1000) },
    schedule () { if (manuallyPaused) return; active = true; if (running) dirty = true; else if (state.phase !== 'attention') arm(Math.max(1000, state.retryAt - now()), state.retryAt > now()) },
    wake () {
      if (manuallyPaused || !enabled() || state.phase === 'attention') return Promise.resolve()
      active = true
      if (minimumRetryAt > now()) { arm(minimumRetryAt - now(), true); return Promise.resolve() }
      state.retryAt = 0
      clear()
      return trigger().catch(() => {})
    },
    pause () { manuallyPaused = true; active = false; dirty = false; clear(); state = { ...state, phase: 'paused', errorKind: 'paused', action: '同步已暂停', retryAt: 0 }; emit() },
    resume () { if (!manuallyPaused) return; manuallyPaused = false; active = enabled(); state = { ...state, phase: active ? 'waiting' : 'paused', errorKind: '', action: '', retryAt: 0 }; if (active) arm(1000); else emit() },
    stop () { generation++; active = false; running = false; minimumRetryAt = 0; clear(); state = { ...state, phase: 'paused', retryAt: 0 }; emit() },
    status: () => ({ ...state })
  }
}
module.exports = { createSyncRuntime, createConflictRetry, classifyError, syncError }
