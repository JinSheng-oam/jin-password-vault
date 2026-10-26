import React from 'react'
import { render } from 'react-dom'
import 'antd/dist/reset.css'
import './index.less'
import App from './App'
import ErrorBoundary from './ErrorBoundary'
import { readThemeStyle } from './themeStyle'

const root = document.getElementById('root')

try {
  const themeStyle = readThemeStyle()
  document.documentElement.dataset.themeStyle = themeStyle
  document.body.dataset.themeStyle = themeStyle
} catch (error) {
  document.documentElement.dataset.themeStyle = 'classic'
  document.body.dataset.themeStyle = 'classic'
}

const recordGlobalError = (message, detail) => {
  try {
    window.services.logDiagnostic('error', 'ui', message, detail)
  } catch (error) {
    console.error('[密码管理]', message, detail || '')
  }
}

// 资源加载失败和未捕获异常也写进诊断日志，便于定位“突然白屏”这类问题
window.addEventListener('error', event => {
  const target = event && event.target
  if (target && target !== window && target.tagName) {
    recordGlobalError('资源加载失败：' + target.tagName, { source: String(target.src || target.href || '') })
    return
  }
  recordGlobalError('未捕获异常：' + ((event && event.message) || '未知错误'), {
    source: String((event && event.filename) || '') + ':' + String((event && event.lineno) || 0)
  })
}, true)

window.addEventListener('unhandledrejection', event => {
  const reason = event && event.reason
  recordGlobalError('未处理的 Promise 异常：' + ((reason && reason.message) || String(reason || '未知错误')))
})

if (!window.utools) {
  // 直接打开 dist/index.html 时给出明确提示，避免用户只看到白屏
  root.innerHTML = '<div class="app-crash"><div class="app-crash-card"><div class="app-crash-title">请在 uTools 中打开</div>'
    + '<div class="app-crash-desc">本插件依赖 uTools 的本地数据库与 API，直接双击打开页面无法运行。</div>'
    + '<div class="app-crash-hint">请在 uTools 开发者工具中加载 <code>dist/plugin.json</code>，或从 uTools 搜索框进入「密码管理」。</div></div></div>'
} else {
  render(<ErrorBoundary><App /></ErrorBoundary>, root)
}
