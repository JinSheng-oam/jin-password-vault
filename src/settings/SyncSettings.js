import React from 'react'
import { Button, Input } from 'antd'
import { ApiOutlined } from '@ant-design/icons'
import MobileSyncPanel from '../MobileSyncPanel'

export default class SyncSettings extends React.Component {
  state = {
    edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
    edgePairingCode: '',
    edgeDoing: false,
    edgeMessage: '',
    edgeError: ''
  }
  componentDidMount() {
    this.edgeStatusTimer = setInterval(
      () => this.setState({ edgeBridgeStatus: window.services.getEdgeBridgeStatus() }),
      2000
    )
  }
  componentWillUnmount() {
    clearInterval(this.edgeStatusTimer)
  }
  isDialogOpen = () => false
  handleGenerateEdgePairing = async () => {
    this.setState({ edgeDoing: true, edgeError: '', edgeMessage: '' })
    try {
      const result = await window.services.generateEdgePairingInfo()
      this.setState({
        edgeDoing: false,
        edgePairingCode: result.code,
        edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
        edgeMessage: '新的配对信息已生成，旧扩展连接已失效。'
      })
    } catch (error) {
      this.setState({ edgeDoing: false, edgeError: error.message || '生成 Edge 配对信息失败' })
    }
  }

  handleCopyEdgePairing = () => {
    if (!this.state.edgePairingCode) return
    window.utools.copyText(this.state.edgePairingCode)
    this.setState({ edgeMessage: '配对信息已复制，请粘贴到浏览器扩展。', edgeError: '' })
  }

  handleRevokeEdgePairing = () => {
    window.services.revokeEdgePairing()
    this.setState({
      edgePairingCode: '',
      edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
      edgeMessage: '浏览器扩展连接已撤销。',
      edgeError: ''
    })
  }

  render() {
    const {
      edgeBridgeStatus,
      edgePairingCode,
      edgeDoing,
      edgeMessage,
      edgeError
    } = this.state

    return (
      <>
        {this.props.active && (
          <div className="setting-columns setting-sync-columns">
            <div style={{ gridColumn: '1 / -1' }}>
              <MobileSyncPanel keyIV={this.props.keyIV} />
            </div>

            <div className="setting-panel setting-edge-zone">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-edge" aria-hidden="true">
                  <ApiOutlined />
                </span>
                <div className="setting-panel-title">连接墨匣（浏览器助手）</div>
                <div
                  className={
                    'setting-edge-status ' +
                    (edgeBridgeStatus.paired ? 'is-paired' : edgeBridgeStatus.running ? 'is-running' : 'is-offline')
                  }
                >
                  <span className="setting-status-dot" aria-hidden="true" />
                  {edgeBridgeStatus.paired ? '已连接' : edgeBridgeStatus.running ? '等待配对' : '服务未启动'}
                </div>
              </div>
              <div className="setting-edge-description">
                仅限本机浏览器扩展配对，请勿转发配对信息。
              </div>
              {edgePairingCode && (
                <div className="setting-field setting-edge-code-field">
                  <div className="setting-field-label">配对信息</div>
                  <Input.Password readOnly value={edgePairingCode} visibilityToggle />
                </div>
              )}
              <div className="setting-edge-actions">
                <Button type="primary" loading={edgeDoing} onClick={this.handleGenerateEdgePairing}>
                  {edgeBridgeStatus.configured ? '重新生成配对' : '生成配对信息'}
                </Button>
                <Button disabled={!edgePairingCode} onClick={this.handleCopyEdgePairing}>
                  复制配对信息
                </Button>
                <Button danger disabled={!edgeBridgeStatus.configured} onClick={this.handleRevokeEdgePairing}>
                  撤销连接
                </Button>
              </div>
              <div className={'setting-field-help' + (edgeError ? ' setting-field-error' : '')}>
                {edgeError ||
                  edgeMessage ||
                  (edgeBridgeStatus.running
                    ? '本地桥接端口：' + edgeBridgeStatus.port
                    : '请保持 uTools 墨匣插件在后台运行。')}
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
