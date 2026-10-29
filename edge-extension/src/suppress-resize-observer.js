// 抑制由浏览器布局引擎及 Ant Design 等组件产生的良性 ResizeObserver 通知循环警告与未投递通知事件
// 在 Chromium/Edge 扩展中，此类事件若未经处理会被扩展运行环境记为未捕获异常并在 edge://extensions 显示红字错误
const isResizeObserverError = (msg) => {
  return (
    typeof msg === 'string' &&
    (msg.includes('ResizeObserver loop completed with undelivered notifications') ||
      msg.includes('ResizeObserver loop limit exceeded') ||
      msg.includes('ResizeObserver'))
  )
}

export const setupResizeObserverErrorHandler = () => {
  if (typeof window === 'undefined') return

  // 1. 优先捕获并拦截 ErrorEvent
  window.addEventListener(
    'error',
    (event) => {
      const msg = event?.message || event?.error?.message || ''
      if (isResizeObserverError(msg)) {
        event.stopImmediatePropagation()
        event.stopPropagation()
        event.preventDefault()
        return true
      }
    },
    true
  )

  // 2. 覆盖 window.onerror（返回 true 告知宿主该错误已处理，阻止写入扩展宿主错误日志）
  const originalOnError = window.onerror
  window.onerror = function (message, source, lineno, colno, error) {
    const msg = message || error?.message || ''
    if (isResizeObserverError(msg)) {
      return true
    }
    if (typeof originalOnError === 'function') {
      return originalOnError.apply(this, arguments)
    }
    return false
  }

  // 3. 拦截未捕获的 Promise rejection
  window.addEventListener(
    'unhandledrejection',
    (event) => {
      const reasonMsg = event?.reason?.message || (typeof event?.reason === 'string' ? event.reason : '')
      if (isResizeObserverError(reasonMsg)) {
        event.stopImmediatePropagation()
        event.preventDefault()
      }
    },
    true
  )
}

setupResizeObserverErrorHandler()
