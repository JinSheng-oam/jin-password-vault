import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { render } from 'react-dom'
import { Alert, Button, ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import 'antd/dist/reset.css'
import './renderer.less'
import { GateShell } from './ui/GateShell'
import { QuickFloatingWindow } from './ui/QuickPicker'
import { desk } from './ui/desktop'
import { App } from './VaultWorkspace'
import { FONT_OPTIONS, normalizeTypography } from './appearance'

const VALID_THEMES = ['windows', 'classic', 'extension']
const getInitialTheme = () => {
  if (typeof window === 'undefined') return 'windows'
  const param = new URLSearchParams(window.location.search).get('theme')
  return VALID_THEMES.includes(param) ? param : 'windows'
}

const getAntdPalette = (themeStyle, isDark) => {
  if (themeStyle === 'extension' && isDark) {
    return {
      colorPrimary: '#60a5fa',
      colorBgContainer: '#111827',
      colorBgElevated: '#1e293b',
      colorText: '#e2e8f0',
      colorBorder: '#334155'
    }
  }
  if (themeStyle === 'extension') {
    return {
      colorPrimary: '#2563eb',
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorText: '#0f172a',
      colorBorder: '#cbd5e1'
    }
  }
  if (themeStyle === 'classic') {
    return {
      colorPrimary: '#18181b',
      colorBgContainer: '#ffffff',
      colorBgElevated: '#ffffff',
      colorText: '#18181b',
      colorBorder: '#e4e4e7'
    }
  }
  return {
    colorPrimary: '#9e3a34',
    colorBgContainer: '#faf6ee',
    colorBgElevated: '#ffffff',
    colorText: '#23201a',
    colorBorder: '#dfd6c4'
  }
}

function Typography({ children }) {
  const [typography, setTypography] = useState(normalizeTypography)
  const [themeStyle, setThemeStyle] = useState(getInitialTheme)
  const [prefersDark, setPrefersDark] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  )
  const { fontSize, fontFamily } = typography
  const family = FONT_OPTIONS.find((option) => option.value === fontFamily)?.family
  const isDark = themeStyle === 'extension' && prefersDark
  const theme = useMemo(
    () => ({
      algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        fontSize,
        ...(family && { fontFamily: family }),
        ...getAntdPalette(themeStyle, isDark)
      }
    }),
    [fontSize, family, themeStyle, isDark]
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event) => setPrefersDark(event.matches)
    setPrefersDark(media.matches)
    media.addEventListener?.('change', onChange)
    return () => media.removeEventListener?.('change', onChange)
  }, [])

  useEffect(() => {
    let active = true
    let typoChanged = false
    let themeChanged = false
    const unsubscribe = desk.onEvent((event, payload) => {
      if (event === 'typography-changed') {
        typoChanged = true
        setTypography(normalizeTypography(payload))
      } else if (event === 'theme-changed' && VALID_THEMES.includes(payload)) {
        themeChanged = true
        setThemeStyle(payload)
      }
    })
    desk
      .getPreferences()
      .then((prefs) => {
        if (!active) return
        if (!typoChanged) setTypography(normalizeTypography(prefs))
        if (!themeChanged && VALID_THEMES.includes(prefs?.themeStyle)) setThemeStyle(prefs.themeStyle)
      })
      .catch(() => {})
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.fontSize = `${(fontSize / 14) * 16}px`
    if (family) root.style.setProperty('--desktop-font-family', family)
    else root.style.removeProperty('--desktop-font-family')
  }, [fontSize, family])

  useLayoutEffect(() => {
    document.documentElement.dataset.themeStyle = themeStyle
    document.body.dataset.themeStyle = themeStyle
    document.documentElement.dataset.themeMode = isDark ? 'dark' : 'light'
    document.body.dataset.themeMode = isDark ? 'dark' : 'light'
  }, [themeStyle, isDark])

  useLayoutEffect(() => {
    ConfigProvider.config({
      holderRender: (content) => (
        <ConfigProvider locale={zhCN} theme={theme}>
          {content}
        </ConfigProvider>
      )
    })
  }, [theme])

  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      {children}
    </ConfigProvider>
  )
}

function QuickRoot() {
  const [themeStyle, setThemeStyle] = useState(getInitialTheme)
  useEffect(() => {
    desk
      .getPreferences()
      .then((prefs) => {
        if (VALID_THEMES.includes(prefs?.themeStyle)) setThemeStyle(prefs.themeStyle)
      })
      .catch(() => {})
    return desk.onEvent((event, payload) => {
      if (event === 'theme-changed' && VALID_THEMES.includes(payload)) setThemeStyle(payload)
    })
  }, [])
  return <QuickFloatingWindow themeStyle={themeStyle} />
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[墨匣] 界面渲染未捕获异常:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <GateShell>
          <div className="gate-panel" style={{ maxWidth: 520 }}>
            <div className="gate-mark gate-mark-error">
              <SafetyCertificateOutlined />
            </div>
            <h1>界面渲染异常</h1>
            <p className="gate-lead">遇到意外的渲染错误，您可以尝试刷新页面恢复：</p>
            <Alert
              type="error"
              showIcon
              message={this.state.error?.message || '未知错误'}
              description={
                this.state.error?.stack ? (
                  <pre style={{ maxHeight: 140, overflow: 'auto', fontSize: 11, margin: '8px 0 0' }}>
                    {this.state.error.stack}
                  </pre>
                ) : null
              }
            />
            <div style={{ marginTop: 20, display: 'flex', gap: 12 }}>
              <Button type="primary" block onClick={() => window.location.reload()}>
                刷新页面 (F5)
              </Button>
              <Button block onClick={() => this.setState({ error: null })}>
                尝试重试
              </Button>
            </div>
          </div>
        </GateShell>
      )
    }
    return this.props.children
  }
}

const isQuickWindow =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'quick'

render(
  <Typography>
    <ErrorBoundary>
      {isQuickWindow ? <QuickRoot /> : <App />}
    </ErrorBoundary>
  </Typography>,
  document.getElementById('root')
)
