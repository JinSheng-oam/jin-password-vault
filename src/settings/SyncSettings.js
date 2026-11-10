import React from 'react'
import { Button, Input, InputNumber, Modal, Switch } from 'antd'
import { ApiOutlined, CloudSyncOutlined } from '@ant-design/icons'
import MobileSyncPanel from '../MobileSyncPanel'
import { getSecureValue } from './settingsDefaults'

export default class SyncSettings extends React.Component {
  state = {
    webdavUrl: window.localStorage.getItem('webdavBackup.url') || '',
    webdavUsername: getSecureValue('webdavUsername'),
    webdavPassword: getSecureValue('webdavPassword'),
    webdavAutoSync: window.localStorage.getItem('webdavBackup.autoSync') === '1',
    webdavIntervalMinutes: parseInt(window.localStorage.getItem('webdavBackup.intervalMinutes') || '30', 10),
    webdavRetentionCount: parseInt(window.localStorage.getItem('webdavBackup.retentionCount') || '10', 10),
    webdavLastSyncAt: window.localStorage.getItem('webdavBackup.lastSyncAt') || '',
    webdavDoing: false,
    webdavMessage: '',
    webdavError: '',
    restorePreview: null,
    restoreConfirmOpen: false,
    restoreFileUrl: '',
    historyOpen: false,
    historyLoading: false,
    historyList: [],
    historyError: '',
    historyLoadedAt: '',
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
  isDialogOpen = () => Boolean(this.state.restoreConfirmOpen)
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
    this.setState({ edgeMessage: '配对信息已复制，请粘贴到 Edge 扩展。', edgeError: '' })
  }

  handleRevokeEdgePairing = () => {
    window.services.revokeEdgePairing()
    this.setState({
      edgePairingCode: '',
      edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
      edgeMessage: 'Edge 扩展连接已撤销。',
      edgeError: ''
    })
  }

  formatBackupAt = (backupAt) => {
    if (!backupAt) return '未知'
    const date = new Date(backupAt)
    if (Number.isNaN(date.getTime())) return '未知'
    return date.toLocaleString('zh-CN')
  }

  handleWebdavUrlChange = (e) => {
    const webdavUrl = e.target.value
    window.localStorage.setItem('webdavBackup.url', webdavUrl)
    this.setState({ webdavUrl, webdavError: '', webdavMessage: '' })
  }

  handleWebdavUsernameChange = (e) => {
    const webdavUsername = e.target.value
    window.services.setSecureSetting('webdavUsername', webdavUsername)
    this.setState({ webdavUsername, webdavError: '', webdavMessage: '' })
  }

  handleWebdavPasswordChange = (e) => {
    const webdavPassword = e.target.value
    window.services.setSecureSetting('webdavPassword', webdavPassword)
    this.setState({ webdavPassword, webdavError: '', webdavMessage: '' })
  }

  handleWebdavAutoSyncChange = (checked) => {
    window.localStorage.setItem('webdavBackup.autoSync', checked ? '1' : '0')
    this.setState({ webdavAutoSync: checked, webdavError: '', webdavMessage: '' })
  }

  handleWebdavIntervalChange = (value) => {
    const parsedValue = parseInt(value || 30, 10)
    const webdavIntervalMinutes = Number.isNaN(parsedValue) ? 30 : Math.max(5, parsedValue)
    window.localStorage.setItem('webdavBackup.intervalMinutes', String(webdavIntervalMinutes))
    this.setState({ webdavIntervalMinutes, webdavError: '', webdavMessage: '' })
  }

  handleWebdavRetentionChange = (value) => {
    const parsedValue = parseInt(value || 10, 10)
    const webdavRetentionCount = Number.isNaN(parsedValue) ? 10 : Math.max(1, Math.min(100, parsedValue))
    window.localStorage.setItem('webdavBackup.retentionCount', String(webdavRetentionCount))
    this.setState({ webdavRetentionCount, webdavError: '', webdavMessage: '' })
  }

  markWebdavSynced = () => {
    const webdavLastSyncAt = new Date().toLocaleString('zh-CN')
    window.localStorage.setItem('webdavBackup.lastSyncAt', webdavLastSyncAt)
    window.localStorage.setItem('webdavBackup.lastStatus', 'success')
    window.localStorage.removeItem('webdavBackup.lastError')
    this.setState({ webdavLastSyncAt })
    if (this.props.onWebdavSyncSuccess) this.props.onWebdavSyncSuccess()
  }

  handleWebdavBackup = async () => {
    const { webdavUrl, webdavUsername, webdavPassword, webdavRetentionCount } = this.state
    if (!webdavUrl) return this.setState({ webdavError: '请输入 WebDAV 地址' })
    this.setState({ webdavDoing: true, webdavError: '', webdavMessage: '' })
    try {
      const result = await window.services.backupToWebdav({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword,
        retentionCount: webdavRetentionCount
      })
      this.markWebdavSynced()
      const cleanupMessage = result && result.cleanup && result.cleanup.error ? '，历史版本清理失败' : ''
      this.setState({ webdavDoing: false, webdavMessage: '云备份完成，已保留历史版本' + cleanupMessage })
    } catch (error) {
      window.localStorage.setItem('webdavBackup.lastStatus', 'error')
      window.localStorage.setItem('webdavBackup.lastError', error.message || '云备份失败')
      if (this.props.onWebdavSyncError) this.props.onWebdavSyncError(error)
      this.setState({ webdavDoing: false, webdavError: error.message || '云备份失败' })
    }
  }

  handleShowRestoreConfirm = async () => {
    if (!this.state.webdavUrl) return this.setState({ webdavError: '请输入 WebDAV 地址' })
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    this.setState({ webdavDoing: true, restorePreview: null, webdavError: '', webdavMessage: '' })
    try {
      const restorePreview = await window.services.previewWebdavBackup({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({ webdavDoing: false, restorePreview, restoreFileUrl: '', restoreConfirmOpen: true })
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '备份预览失败' })
    }
  }

  handlePreviewHistoryBackup = async (item) => {
    if (!item || !item.fileUrl) return
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    this.setState({ webdavDoing: true, restorePreview: null, webdavError: '', webdavMessage: '' })
    try {
      const restorePreview = await window.services.previewWebdavBackup({
        url: webdavUrl,
        fileUrl: item.fileUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({ webdavDoing: false, restorePreview, restoreFileUrl: item.fileUrl, restoreConfirmOpen: true })
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '历史版本预览失败' })
    }
  }

  handleToggleHistory = () => {
    if (this.state.historyOpen) return this.setState({ historyOpen: false })
    return this.handleLoadHistory()
  }

  handleLoadHistory = async () => {
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    if (!webdavUrl) return this.setState({ historyError: '请输入 WebDAV 地址' })
    this.setState({ historyOpen: true, historyLoading: true, historyError: '', webdavError: '', webdavMessage: '' })
    try {
      const result = await window.services.listWebdavBackups({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({
        historyLoading: false,
        historyList: Array.isArray(result.history) ? result.history : [],
        historyLoadedAt: new Date().toLocaleString('zh-CN')
      })
    } catch (error) {
      this.setState({ historyLoading: false, historyList: [], historyError: error.message || '读取历史版本失败' })
    }
  }

  handleCloseRestoreConfirm = () => {
    this.setState({ restoreConfirmOpen: false, restorePreview: null })
  }

  handleWebdavRestore = async () => {
    const { webdavUrl, webdavUsername, webdavPassword, restoreFileUrl } = this.state
    const previewToken = this.state.restorePreview && this.state.restorePreview.previewToken
    this.setState({
      restoreConfirmOpen: false,
      restorePreview: null,
      restoreFileUrl: '',
      webdavDoing: true,
      webdavError: '',
      webdavMessage: ''
    })
    try {
      const count = await window.services.restoreFromWebdav({
        url: webdavUrl,
        fileUrl: restoreFileUrl,
        username: webdavUsername,
        password: webdavPassword,
        previewToken
      })
      this.setState({
        webdavDoing: false,
        historyList: [],
        historyOpen: false,
        webdavMessage: '云恢复完成，共恢复 ' + count + ' 条数据'
      })
      setTimeout(() => {
        this.props.onRestoreData()
      }, 600)
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '云恢复失败' })
    }
  }
  render() {
    const {
      webdavUrl,
      webdavUsername,
      webdavPassword,
      webdavAutoSync,
      webdavIntervalMinutes,
      webdavRetentionCount,
      webdavLastSyncAt,
      webdavDoing,
      webdavMessage,
      webdavError,
      restorePreview,
      restoreConfirmOpen,
      restoreFileUrl,
      historyOpen,
      historyLoading,
      historyList,
      historyError,
      historyLoadedAt,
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
            <div className="setting-panel setting-cloud-zone">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-cloud" aria-hidden="true">
                  <CloudSyncOutlined />
                </span>
                <div className="setting-panel-title">加密备份 / 恢复</div>
              </div>
              <div className="setting-edge-description">
                整库快照用于备份与恢复，不参与设备间自动合并。
              </div>
              <div className="setting-field">
                <div className="setting-field-label">WebDAV 地址</div>
                <Input
                  placeholder="可填目录或文件，例如 https://example.com/dav/"
                  value={webdavUrl}
                  onChange={this.handleWebdavUrlChange}
                />
              </div>
              <div className="setting-cloud-row">
                <div className="setting-field">
                  <div className="setting-field-label">用户名</div>
                  <Input
                    placeholder="WebDAV 用户名"
                    value={webdavUsername}
                    onChange={this.handleWebdavUsernameChange}
                  />
                </div>
                <div className="setting-field">
                  <div className="setting-field-label">密码</div>
                  <Input.Password
                    placeholder="WebDAV 密码"
                    value={webdavPassword}
                    onChange={this.handleWebdavPasswordChange}
                  />
                </div>
              </div>
              <div className="setting-sync-card">
                <div>
                  <div className="setting-sync-title">自动备份</div>
                  <div className="setting-sync-desc">定时上传加密备份，不自动恢复本地数据。</div>
                </div>
                <Switch checked={webdavAutoSync} onChange={this.handleWebdavAutoSyncChange} />
              </div>
              <div className="setting-sync-interval">
                <span>备份间隔</span>
                <InputNumber
                  min={5}
                  max={1440}
                  value={webdavIntervalMinutes}
                  onChange={this.handleWebdavIntervalChange}
                  addonAfter="分钟"
                />
              </div>
              <div className="setting-sync-interval">
                <span>历史版本保留</span>
                <InputNumber
                  min={1}
                  max={100}
                  value={webdavRetentionCount}
                  onChange={this.handleWebdavRetentionChange}
                  addonAfter="个"
                />
              </div>
              <div className="setting-cloud-actions">
                <Button loading={webdavDoing} disabled={webdavDoing || !webdavUrl} onClick={this.handleWebdavBackup}>
                  立即备份
                </Button>
                <Button
                  loading={webdavDoing}
                  disabled={webdavDoing || !webdavUrl}
                  danger
                  onClick={this.handleShowRestoreConfirm}
                >
                  从云端恢复
                </Button>
              </div>
              {(webdavError || webdavMessage || webdavLastSyncAt) && <div className={'setting-field-help' + (webdavError ? ' setting-field-error' : '')}>
                {webdavError ||
                  webdavMessage ||
                  (webdavLastSyncAt
                    ? '上次同步：' + webdavLastSyncAt
                    : '')}
              </div>}
              <div className="setting-history">
                <div className="setting-history-head">
                  <span>云端历史版本</span>
                  <div>
                    {historyOpen && (
                      <Button size="small" disabled={historyLoading || webdavDoing} onClick={this.handleLoadHistory}>
                        刷新
                      </Button>
                    )}
                    <Button
                      size="small"
                      disabled={!webdavUrl}
                      loading={historyLoading}
                      onClick={this.handleToggleHistory}
                    >
                      {historyOpen ? '收起' : '查看'}
                    </Button>
                  </div>
                </div>
                {historyOpen && (
                  <div className="setting-history-body">
                    {historyLoading && <div className="setting-history-empty">正在读取云端目录…</div>}
                    {!historyLoading && historyError && (
                      <div className="setting-history-empty setting-field-error">{historyError}</div>
                    )}
                    {!historyLoading && !historyError && historyList.length === 0 && (
                      <div className="setting-history-empty">云端还没有历史版本，完成一次备份后会出现。</div>
                    )}
                    {!historyLoading &&
                      !historyError &&
                      historyList.map((item) => (
                        <div key={item.fileUrl} className="setting-history-item">
                          <div className="setting-history-item-main">
                            <strong>{this.formatBackupAt(item.backupAt)}</strong>
                            <span>{item.fileName}</span>
                          </div>
                          <Button
                            size="small"
                            disabled={webdavDoing}
                            onClick={() => this.handlePreviewHistoryBackup(item)}
                          >
                            恢复此版本
                          </Button>
                        </div>
                      ))}
                    {!historyLoading && historyLoadedAt && (
                      <div className="setting-history-foot">
                        读取时间：{historyLoadedAt}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="setting-panel setting-edge-zone">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-edge" aria-hidden="true">
                  <ApiOutlined />
                </span>
                <div className="setting-panel-title">连接墨闸（Edge 助手）</div>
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
                这是 Edge 扩展访问本机 uTools 密码库的连接，不传输到其他设备。配对信息请勿转发。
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
                    : '请保持 uTools 密码管理插件在后台运行。')}
              </div>
            </div>
          </div>
        )}
        <Modal
          open={restoreConfirmOpen}
          title="确认从云端恢复?"
          okText="确认恢复"
          cancelText="取消"
          okButtonProps={{ danger: true }}
          onCancel={this.handleCloseRestoreConfirm}
          onOk={this.handleWebdavRestore}
        >
          <div className="setting-restore-preview">
            <div>恢复将用这份备份替换本机密码库。请先备份本机未上传的修改；其他设备不会因这次操作立即恢复。</div>
            {restoreFileUrl && (
              <div className="setting-restore-source">来源文件：{restoreFileUrl.split('/').filter(Boolean).pop()}</div>
            )}
            {restorePreview && (
              <div className="setting-restore-stats">
                <div>
                  <span>备份时间</span>
                  <strong>{this.formatBackupAt(restorePreview.backupAt)}</strong>
                </div>
                <div>
                  <span>文档数量</span>
                  <strong>{restorePreview.docCount}</strong>
                </div>
                <div>
                  <span>分组数量</span>
                  <strong>{restorePreview.groupCount}</strong>
                </div>
                <div>
                  <span>账号数量</span>
                  <strong>{restorePreview.accountCount}</strong>
                </div>
              </div>
            )}
          </div>
        </Modal>
      </>
    )
  }
}
