import React from 'react'
import { Button, Input, Modal, Spin } from 'antd'
import { DeleteOutlined, FileSearchOutlined } from '@ant-design/icons'

export default class SystemSettings extends React.Component {
  state = {
    clearPassword: '',
    clearPasswordVerifyFail: false,
    clearConfirmOpen: false,
    webdavError: '',
    diagnosticOpen: false,
    diagnosticText: '',
    doing: false,
    clearError: ''
  }

  isDialogOpen = () => Boolean(this.state.clearConfirmOpen || this.state.diagnosticOpen)
  handleClearPasswordChange = (e) => {
    this.setState({ clearPassword: e.target.value, clearPasswordVerifyFail: false, clearError: '' })
  }

  handleShowClearConfirm = () => {
    const keyIV = window.services.verifyPassword(this.state.clearPassword)
    if (!keyIV) return this.setState({ clearPasswordVerifyFail: true })
    this.setState({ clearConfirmOpen: true })
  }

  handleCloseClearConfirm = () => {
    this.setState({ clearConfirmOpen: false })
  }

  handleClearData = () => {
    this.setState({ clearConfirmOpen: false, doing: true })
    setTimeout(() => {
      const cleared = this.props.onClearData()
      if (cleared === false) {
        this.setState({ doing: false, clearError: '清空数据失败，本地数据已自动恢复，请重试' })
      }
    }, 50)
  }

  readDiagnosticText = () => {
    try {
      const text = window.services.getDiagnosticText()
      return text || '暂无诊断记录。'
    } catch (error) {
      return '诊断日志不可用：' + (error.message || '未知错误')
    }
  }

  handleOpenDiagnostics = () => {
    this.setState({ diagnosticOpen: true, diagnosticText: this.readDiagnosticText() })
  }

  handleCloseDiagnostics = () => {
    this.setState({ diagnosticOpen: false })
  }

  handleRefreshDiagnostics = () => {
    this.setState({ diagnosticText: this.readDiagnosticText() })
  }

  handleCopyDiagnostics = () => {
    const diagnosticText = this.readDiagnosticText()
    this.setState({ diagnosticText })
    try {
      window.utools.copyText(diagnosticText)
    } catch (error) {
      this.setState({ webdavError: '复制诊断日志失败，请手动选择文本复制' })
    }
  }

  handleClearDiagnostics = () => {
    try {
      window.services.clearDiagnostics()
    } catch (error) {}
    this.setState({ diagnosticText: '暂无诊断记录。' })
  }
  render() {
    const { clearPassword, clearPasswordVerifyFail, clearConfirmOpen, diagnosticOpen, diagnosticText, clearError } =
      this.state
    if (this.state.doing)
      return (
        <div className="reset-doing">
          <Spin size="large" />
          <div className="reset-doing-text">修改中...</div>
        </div>
      )
    return (
      <>
        {this.props.active && (
          <div className="setting-columns">
            <div className="setting-panel setting-diagnostic-zone">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-log" aria-hidden="true">
                  <FileSearchOutlined />
                </span>
                <div className="setting-panel-title">诊断日志</div>
              </div>
              <div className="setting-edge-description">
                日志只记录操作阶段、数量、耗时和错误摘要，不会保存开门密码、帐号密码或 WebDAV
                凭据。出现白屏、同步失败或自动填充异常时可以复制日志排查。
              </div>
              <div className="setting-edge-actions">
                <Button onClick={this.handleOpenDiagnostics}>查看诊断日志</Button>
                <Button onClick={this.handleCopyDiagnostics}>复制日志</Button>
              </div>
            </div>

            <div className="setting-panel setting-danger-zone">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-danger" aria-hidden="true">
                  <DeleteOutlined />
                </span>
                <div className="setting-danger-title">清空数据</div>
              </div>
              <div className="setting-edge-description">
                清空后会彻底删除所有本地分组、帐号和开门密码，此操作不可撤销。
              </div>
              <div className="setting-field">
                <div className="setting-field-label">输入当前开门密码确认</div>
                <Input.Password
                  status={clearPasswordVerifyFail ? 'error' : ''}
                  placeholder="再次输入当前开门密码"
                  value={clearPassword}
                  onChange={this.handleClearPasswordChange}
                />
                <div
                  className={
                    'setting-field-help' + (clearPasswordVerifyFail || clearError ? ' setting-field-error' : '')
                  }
                >
                  {clearPasswordVerifyFail ? '密码错误，无法清空数据' : clearError || ''}
                </div>
              </div>
              <div className="setting-edge-actions">
                <Button
                  danger
                  block
                  disabled={!clearPassword || clearPasswordVerifyFail}
                  onClick={this.handleShowClearConfirm}
                >
                  清空所有数据
                </Button>
              </div>
            </div>
          </div>
        )}
        <Modal
          open={clearConfirmOpen}
          title="确认清空所有数据?"
          okText="确认清空"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onCancel={this.handleCloseClearConfirm}
          onOk={this.handleClearData}
        >
          <div>此操作会删除所有分组、帐号、历史密码和开门密码，无法恢复。</div>
        </Modal>
        <Modal
          open={diagnosticOpen}
          title="诊断日志"
          width={720}
          footer={[
            <Button key="clear" onClick={this.handleClearDiagnostics}>
              清空日志
            </Button>,
            <Button key="refresh" onClick={this.handleRefreshDiagnostics}>
              刷新
            </Button>,
            <Button key="copy" type="primary" onClick={this.handleCopyDiagnostics}>
              复制
            </Button>,
            <Button key="close" onClick={this.handleCloseDiagnostics}>
              关闭
            </Button>
          ]}
          onCancel={this.handleCloseDiagnostics}
        >
          <pre className="setting-diagnostic-log">{diagnosticText}</pre>
        </Modal>
      </>
    )
  }
}
