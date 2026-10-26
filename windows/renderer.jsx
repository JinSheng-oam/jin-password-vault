import React from 'react'
import { render } from 'react-dom'
import { Alert, Button } from 'antd'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import 'antd/dist/reset.css'
import './renderer.less'
import './ai-vault.less'
import { GateShell } from './ui/GateShell'
import { App } from './VaultWorkspace'

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[密码助手] 界面渲染未捕获异常:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <GateShell>
          <div className="gate-panel" style={{ maxWidth: 520 }}>
            <div className="gate-mark" style={{ background: '#d46859' }}>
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

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  document.getElementById('root')
)
