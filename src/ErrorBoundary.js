import React from 'react'

// 界面兜底：渲染异常时给出可恢复的提示，避免整页白屏且看不到任何信息
export default class ErrorBoundary extends React.Component {
  state = { error: null, componentStack: '' }

  static getDerivedStateFromError (error) {
    return { error }
  }

  componentDidCatch (error, info) {
    const componentStack = (info && info.componentStack) || ''
    this.setState({ componentStack })
    try {
      window.services.logDiagnostic('error', 'ui', '界面渲染异常：' + ((error && error.message) || '未知错误'), {
        stack: componentStack.split('\n').filter(Boolean).slice(0, 4).join(' <- ')
      })
    } catch (logError) {
      console.error('[密码管理][界面异常]', error, componentStack)
    }
  }

  buildErrorText = () => {
    const { error, componentStack } = this.state
    return [
      '时间：' + new Date().toLocaleString('zh-CN'),
      '错误：' + ((error && error.message) || String(error || '未知错误')),
      componentStack ? '组件栈：' + componentStack.trim() : ''
    ].filter(Boolean).join('\n')
  }

  handleCopy = async () => {
    const text = this.buildErrorText()
    try {
      if (await window.utools.copyText(text) === false) throw new Error('复制失败')
    } catch (error) {
      try {
        const area = document.createElement('textarea')
        area.value = text
        document.body.appendChild(area)
        area.select()
        try {
          if (!document.execCommand('copy')) throw new Error('复制失败')
        } finally {
          area.remove()
        }
      } catch {
        this.setState({ copied: false, copyFailed: true })
        return
      }
    }
    this.setState({ copied: true, copyFailed: false })
  }

  handleRetry = () => {
    this.setState({ error: null, componentStack: '', copied: false, copyFailed: false })
  }

  handleReload = () => {
    window.location.reload()
  }

  render () {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className='app-crash'>
        <div className='app-crash-card'>
          <div className='app-crash-title'>界面出错了</div>
          <div className='app-crash-desc'>
            分组、帐号和开门密码都保存在本机数据库中，界面报错不会删除数据。可以先重试，或重新加载界面。
          </div>
          <pre className='app-crash-detail'>{this.buildErrorText()}</pre>
          <div className='app-crash-actions'>
            <button type='button' className='app-crash-button app-crash-button-primary' onClick={this.handleRetry}>重试</button>
            <button type='button' className='app-crash-button' onClick={this.handleReload}>重新加载界面</button>
            <button type='button' className='app-crash-button' onClick={this.handleCopy}>{this.state.copied ? '已复制' : '复制错误详情'}</button>
          </div>
          {this.state.copyFailed && <div role='alert'>复制失败，请手动选择上方错误详情并复制。</div>}
          <div className='app-crash-hint'>若重试后仍然出错，可以在「设置 → 诊断日志」里复制日志反馈问题。</div>
        </div>
      </div>
    )
  }
}
