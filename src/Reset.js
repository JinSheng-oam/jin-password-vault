import React from 'react'
import { Button, Input, InputNumber, Modal, Spin, Switch, Tooltip } from 'antd'
import { ExclamationCircleOutlined } from '@ant-design/icons'
import zxcvbn from 'zxcvbn'

const getSecureValue = (key) => {
  try {
    return window.services.getSecureSetting(key) || ''
  } catch (error) {
    return ''
  }
}

export default class Reset extends React.Component {
  state = {
    score: 0,
    oldPassword: '',
    oldPasswordVerifyFail: false,
    password: '',
    confirmPassword: '',
    confirmPasswordVerifyFail: false,
    clearPassword: '',
    clearPasswordVerifyFail: false,
    clearConfirmOpen: false,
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
    dangerousNoPasswordEnabled: getSecureValue('dangerousEnabled') === '1',
    dangerousNoPasswordOpen: false,
    dangerousNoPasswordPassword: '',
    dangerousNoPasswordVerifyFail: false,
    doing: false,
    resetError: '',
    clearError: ''
  }

  scoreWords = ['密码太简单', '密码太简单', '密码强度一般', '密码强度较高', '密码强度极高']

  formatBackupAt = (backupAt) => {
    if (!backupAt) return '未知'
    const date = new Date(backupAt)
    if (Number.isNaN(date.getTime())) return '未知'
    return date.toLocaleString('zh-CN')
  }

  handleOldPasswordChange = (e) => {
    const oldPassword = e.target.value
    this.setState({ oldPassword, oldPasswordVerifyFail: false })
  }

  handlePasswordChange = (e) => {
    const password = e.target.value
    const score = password ? zxcvbn(password).score : 0
    this.setState({ password, score })
  }

  handleConfirmPasswordChange = (e) => {
    const confirmPassword = e.target.value
    this.setState({ confirmPassword, confirmPasswordVerifyFail: false })
  }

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

  handleOpenDangerousNoPassword = () => {
    this.setState({
      dangerousNoPasswordOpen: true,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleCloseDangerousNoPassword = () => {
    this.setState({
      dangerousNoPasswordOpen: false,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleDangerousNoPasswordChange = (e) => {
    this.setState({
      dangerousNoPasswordPassword: e.target.value,
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleDisableDangerousNoPassword = () => {
    window.services.removeSecureSetting('dangerousEnabled')
    window.services.removeSecureSetting('dangerousKeyIV')
    this.setState({ dangerousNoPasswordEnabled: false })
  }

  handleEnableDangerousNoPassword = () => {
    const keyIV = window.services.verifyPassword(this.state.dangerousNoPasswordPassword)
    if (!keyIV) return this.setState({ dangerousNoPasswordVerifyFail: true })
    window.services.setSecureSetting('dangerousEnabled', '1')
    window.services.setSecureSetting('dangerousKeyIV', JSON.stringify(keyIV))
    this.setState({
      dangerousNoPasswordEnabled: true,
      dangerousNoPasswordOpen: false,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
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
      this.setState({ webdavDoing: false, restorePreview, restoreConfirmOpen: true })
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '备份预览失败' })
    }
  }

  handleCloseRestoreConfirm = () => {
    this.setState({ restoreConfirmOpen: false, restorePreview: null })
  }

  handleWebdavRestore = async () => {
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    this.setState({ restoreConfirmOpen: false, restorePreview: null, webdavDoing: true, webdavError: '', webdavMessage: '' })
    try {
      const count = await window.services.restoreFromWebdav({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword,
        previewToken: this.state.restorePreview && this.state.restorePreview.previewToken
      })
      this.setState({ webdavDoing: false, webdavMessage: '云恢复完成，共恢复 ' + count + ' 条数据' })
      setTimeout(() => {
        this.props.onRestoreData()
      }, 600)
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '云恢复失败' })
    }
  }

  handleReset = () => {
    const { score, oldPassword, password, confirmPassword } = this.state
    if (!oldPassword || !password || !confirmPassword || score < 2) return
    if (password !== confirmPassword) return this.setState({ confirmPasswordVerifyFail: true })
    const oldKeyIV = window.services.verifyPassword(oldPassword)
    if (!oldKeyIV) return this.setState({ oldPasswordVerifyFail: true })
    this.setState({ doing: true, resetError: '' })
    setTimeout(() => {
      try {
        window.services.changeMasterPassword({ oldPassword, newPassword: password })
        if (this.props.onPasswordChanged) {
          this.props.onPasswordChanged()
        } else {
          this.props.onOut()
        }
      } catch (error) {
        this.setState({ doing: false, resetError: error.message || '修改密码失败' })
      }
    }, 50)
  }

  render () {
    const { doing, oldPassword, oldPasswordVerifyFail, score, password, confirmPassword, confirmPasswordVerifyFail, clearPassword, clearPasswordVerifyFail, clearConfirmOpen, webdavUrl, webdavUsername, webdavPassword, webdavAutoSync, webdavIntervalMinutes, webdavRetentionCount, webdavLastSyncAt, webdavDoing, webdavMessage, webdavError, restorePreview, restoreConfirmOpen, dangerousNoPasswordEnabled, dangerousNoPasswordOpen, dangerousNoPasswordPassword, dangerousNoPasswordVerifyFail, resetError, clearError } = this.state
    if (doing) {
      return (
        <div className='reset-doing'>
          <Spin size='large' />
          <div className='reset-doing-text'>修改中...</div>
        </div>)
    }
    return (
      <div className='setting-body'>
        <div className='setting-container setting-container-wide'>
          <div className='setting-panel setting-password-panel'>
            <div className='setting-panel-header'>
              <div className='setting-panel-title'>修改开门密码</div>
              <Tooltip title='无密码危险模式'>
                <Button
                  type='text'
                  danger={dangerousNoPasswordEnabled}
                  icon={<ExclamationCircleOutlined />}
                  onClick={this.handleOpenDangerousNoPassword}
                />
              </Tooltip>
            </div>
            <div className='setting-field'>
              <div className='setting-field-label'>当前密码</div>
              <Input.Password
                autoFocus
                status={oldPasswordVerifyFail ? 'error' : ''}
                placeholder='输入旧的开门密码'
                value={oldPassword}
                onChange={this.handleOldPasswordChange}
                size='large'
              />
              <div className='setting-field-help'>{oldPasswordVerifyFail ? '密码错误' : ''}</div>
            </div>
            <div className='setting-field'>
              <div className='setting-field-label'>新密码</div>
              <Input.Password
                status={password && score < 2 ? 'error' : ''}
                placeholder='输入新的开门密码'
                value={password}
                onChange={this.handlePasswordChange}
                size='large'
              />
              <div className='setting-field-help'>{password ? this.scoreWords[score] : ''}</div>
            </div>
            <div className='setting-field'>
              <div className='setting-field-label'>确认密码</div>
              <Input.Password
                status={confirmPasswordVerifyFail ? 'error' : ''}
                placeholder='再次输入新的开门密码'
                value={confirmPassword}
                onChange={this.handleConfirmPasswordChange}
                size='large'
              />
              <div className='setting-field-help'>{confirmPasswordVerifyFail ? '密码不一致' : ''}</div>
            </div>
            <div className='reset-btns'>
              <Button onClick={this.props.onCancel || this.props.onOut}>取消</Button>
              <Button
                onClick={this.handleReset}
                disabled={!oldPassword || !password || !confirmPassword || score < 2 || confirmPasswordVerifyFail || oldPasswordVerifyFail}
                type='primary'
                size='large'
              >
                修改密码
              </Button>
            </div>
            <div className={'setting-remark' + (resetError ? ' setting-field-error' : '')}>{resetError || '修改时会先验证全部帐号数据，并在失败时自动回滚。'}</div>
          </div>
          <div className='setting-panel setting-cloud-zone'>
            <div className='setting-panel-title'>云备份 / 云恢复</div>
            <div className='setting-field'>
              <div className='setting-field-label'>WebDAV 地址</div>
              <Input
                placeholder='可填目录或文件，例如 https://example.com/dav/'
                value={webdavUrl}
                onChange={this.handleWebdavUrlChange}
              />
            </div>
            <div className='setting-cloud-row'>
              <div className='setting-field'>
                <div className='setting-field-label'>用户名</div>
                <Input
                  placeholder='WebDAV 用户名'
                  value={webdavUsername}
                  onChange={this.handleWebdavUsernameChange}
                />
              </div>
              <div className='setting-field'>
                <div className='setting-field-label'>密码</div>
                <Input.Password
                  placeholder='WebDAV 密码'
                  value={webdavPassword}
                  onChange={this.handleWebdavPasswordChange}
                />
              </div>
            </div>
            <div className='setting-sync-card'>
              <div>
                <div className='setting-sync-title'>自动同步</div>
                <div className='setting-sync-desc'>登录后按间隔自动上传加密快照，不会自动覆盖本地数据。</div>
              </div>
              <Switch checked={webdavAutoSync} onChange={this.handleWebdavAutoSyncChange} />
            </div>
            <div className='setting-sync-interval'>
              <span>同步间隔</span>
              <InputNumber
                min={5}
                max={1440}
                value={webdavIntervalMinutes}
                onChange={this.handleWebdavIntervalChange}
                addonAfter='分钟'
              />
            </div>
            <div className='setting-sync-interval'>
              <span>历史版本保留</span>
              <InputNumber
                min={1}
                max={100}
                value={webdavRetentionCount}
                onChange={this.handleWebdavRetentionChange}
                addonAfter='个'
              />
            </div>
            <div className='setting-cloud-actions'>
              <Button loading={webdavDoing} disabled={webdavDoing || !webdavUrl} onClick={this.handleWebdavBackup}>立即备份</Button>
              <Button loading={webdavDoing} disabled={webdavDoing || !webdavUrl} danger onClick={this.handleShowRestoreConfirm}>从云端恢复</Button>
              <Button onClick={this.props.onCancel || this.props.onOut}>返回</Button>
            </div>
            <div className={'setting-field-help' + (webdavError ? ' setting-field-error' : '')}>
              {webdavError || webdavMessage || (webdavLastSyncAt ? ('上次同步：' + webdavLastSyncAt) : '目录地址会自动使用 utools-password-manager-backup.json 作为备份文件。')}
            </div>
          </div>
          <div className='setting-panel setting-danger-zone'>
            <div className='setting-danger-title'>清空数据</div>
            <Input.Password
              status={clearPasswordVerifyFail ? 'error' : ''}
              placeholder='再次输入当前开门密码'
              value={clearPassword}
              onChange={this.handleClearPasswordChange}
            />
            <div className={'setting-field-help' + ((clearPasswordVerifyFail || clearError) ? ' setting-field-error' : '')}>{clearPasswordVerifyFail ? '密码错误，无法清空数据' : (clearError || '清空后会删除所有分组、帐号和开门密码')}</div>
            <Button danger block disabled={!clearPassword || clearPasswordVerifyFail} onClick={this.handleShowClearConfirm}>清空所有数据</Button>
          </div>
          <Modal
            open={clearConfirmOpen}
            title='确认清空所有数据?'
            okText='确认清空'
            cancelText='取消'
            okButtonProps={{ danger: true }}
            onCancel={this.handleCloseClearConfirm}
            onOk={this.handleClearData}
          >
            <div>此操作会删除所有分组、帐号、历史密码和开门密码，无法恢复。</div>
          </Modal>
          <Modal
            open={dangerousNoPasswordOpen}
            title='无密码危险模式'
            okText={dangerousNoPasswordEnabled ? '我知道了' : '确认开启'}
            cancelText='取消'
            okButtonProps={{ danger: !dangerousNoPasswordEnabled }}
            onCancel={this.handleCloseDangerousNoPassword}
            onOk={dangerousNoPasswordEnabled ? this.handleCloseDangerousNoPassword : this.handleEnableDangerousNoPassword}
          >
            <div className='setting-danger-mode'>
              <div className='setting-danger-mode-warning'>
                开启后，本机进入插件将不再要求输入开门密码。任何能使用这台电脑和当前 uTools 数据的人，都可能直接查看密码记录。
              </div>
              <div className='setting-danger-mode-row'>
                <span>当前状态</span>
                <Switch checked={dangerousNoPasswordEnabled} onChange={(checked) => { if (!checked) this.handleDisableDangerousNoPassword() }} />
              </div>
              {!dangerousNoPasswordEnabled && (
                <div className='setting-field'>
                  <div className='setting-field-label'>输入当前开门密码确认开启</div>
                  <Input.Password
                    autoFocus
                    status={dangerousNoPasswordVerifyFail ? 'error' : ''}
                    placeholder='当前开门密码'
                    value={dangerousNoPasswordPassword}
                    onChange={this.handleDangerousNoPasswordChange}
                  />
                  <div className='setting-field-help'>{dangerousNoPasswordVerifyFail ? '密码错误，无法开启危险模式' : '开启后会在本机保存免密解密密钥。'}</div>
                </div>
              )}
              {dangerousNoPasswordEnabled && (
                <Button danger block onClick={this.handleDisableDangerousNoPassword}>关闭无密码危险模式</Button>
              )}
            </div>
          </Modal>
          <Modal
            open={restoreConfirmOpen}
            title='确认从云端恢复?'
            okText='确认恢复'
            cancelText='取消'
            okButtonProps={{ danger: true }}
            onCancel={this.handleCloseRestoreConfirm}
            onOk={this.handleWebdavRestore}
          >
            <div className='setting-restore-preview'>
              <div>云恢复会用 WebDAV 备份文件覆盖当前本地数据，当前本地数据将被替换。</div>
              {restorePreview && (
                <div className='setting-restore-stats'>
                  <div><span>备份时间</span><strong>{this.formatBackupAt(restorePreview.backupAt)}</strong></div>
                  <div><span>文档数量</span><strong>{restorePreview.docCount}</strong></div>
                  <div><span>分组数量</span><strong>{restorePreview.groupCount}</strong></div>
                  <div><span>账号数量</span><strong>{restorePreview.accountCount}</strong></div>
                </div>
              )}
            </div>
          </Modal>
        </div>
      </div>)
  }
}
