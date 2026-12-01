import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { render } from 'react-dom'
import { Alert, Button, ConfigProvider } from 'antd'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import 'antd/dist/reset.css'
import './renderer.less'
import './ai-vault.less'
import { GateShell } from './ui/GateShell'
import { QuickFloatingWindow } from './ui/QuickPicker'
import { desk } from './ui/desktop'
import { App } from './VaultWorkspace'
import { FONT_OPTIONS, normalizeTypography } from './appearance'

function Typography({ children }) {
  const [typography, setTypography] = useState(normalizeTypography)
  const { fontSize, fontFamily } = typography
  const family = FONT_OPTIONS.find((option) => option.value === fontFamily)?.family
  const theme = useMemo(() => ({ token: { fontSize, ...(family && { fontFamily: family }) } }), [fontSize, family])

  useEffect(() => {
    let active = true
    let changed = false
    const unsubscribe = desk.onEvent((event, payload) => {
      if (event === 'typography-changed') {
        changed = true
        setTypography(normalizeTypography(payload))
      }
    })
    desk.getPreferences().then((prefs) => {
      if (active && !changed) setTypography(normalizeTypography(prefs))
    }).catch(() => {})
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.fontSize = `${fontSize / 14 * 16}px`
    if (family) root.style.setProperty('--desktop-font-family', family)
    else root.style.removeProperty('--desktop-font-family')
  }, [fontSize, family])

  useLayoutEffect(() => {
    ConfigProvider.config({ holderRender: (content) => <ConfigProvider theme={theme}>{content}</ConfigProvider> })
  }, [theme])

  return <ConfigProvider theme={theme}>{children}</ConfigProvider>
}

function QuickRoot() {
  const [themeStyle, setThemeStyle] = useState('windows')
  useEffect(() => {
    desk.getPreferences().then((prefs) => {
      if (prefs?.themeStyle) setThemeStyle(prefs.themeStyle)
    }).catch(() => {})
    return desk.onEvent((event, payload) => {
      if (event === 'theme-changed' && payload) setThemeStyle(payload)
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
