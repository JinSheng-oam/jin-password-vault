import React from 'react'
import { Alert, Button, Input, Modal, Select, Spin, Switch, Tag } from 'antd'
import { ClockCircleOutlined, SafetyCertificateOutlined, UnlockOutlined } from '@ant-design/icons'
import zxcvbn from 'zxcvbn'
import { getSecureValue, getAutoLockValue } from './settingsDefaults'
import { selectTextFile } from '../ClientBackupActions'

export default class SecuritySettings extends React.Component {
  state = {
    score: 0,
    oldPassword: '',
    oldPasswordVerifyFail: false,
    password: '',
    confirmPassword: '',
    confirmPasswordVerifyFail: false,
    webdavError: '',
    dangerousNoPasswordEnabled: getSecureValue('dangerousEnabled') === '1',
    dangerousNoPasswordOpen: false,
    dangerousNoPasswordPassword: '',
    dangerousNoPasswordVerifyFail: false,
    autoLockMinutes: getAutoLockValue(),
    doing: false,
    resetError: ''
  }

  isDialogOpen = () => Boolean(this.state.dangerousNoPasswordOpen)
  scoreWords = ['密码太简单', '密码太简单', '密码强度一般', '密码强度较高', '密码强度极高']

  handleResetForm = () => {
    this.setState({
      oldPassword: '',
      oldPasswordVerifyFail: false,
      password: '',
      confirmPassword: '',
      confirmPasswordVerifyFail: false,
      score: 0,
      resetError: ''
    })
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

  handleAutoLockChange = (value) => {
    try {
      const autoLockMinutes = window.services.setAutoLockMinutes(value)
      this.setState({ autoLockMinutes })
    } catch (error) {
      this.setState({ webdavError: error.message || '自动锁定设置保存失败' })
    }
  }

  handleReset = async () => {
    const { score, oldPassword, password, confirmPassword } = this.state
    if (!oldPassword || !password || !confirmPassword || score < 2) return
    if (password !== confirmPassword) return this.setState({ confirmPasswordVerifyFail: true })
    const oldKeyIV = window.services.verifyPassword(oldPassword)
    if (!oldKeyIV) return this.setState({ oldPasswordVerifyFail: true })
    this.setState({ doing: true, resetError: '' })
      try {
        let syncBackup
        if (window.services.mobileSync?.getStatus?.()?.hasHistory) {
          const content = await selectTextFile()
          if (!content) { this.setState({ doing: false }); return }
          syncBackup = JSON.parse(content)
        }
        await new Promise(resolve => setTimeout(resolve, 50))
        window.services.changeMasterPassword({ oldPassword, newPassword: password, syncBackup })
        if (this.props.onPasswordChanged) {
          this.props.onPasswordChanged()
        } else {
          this.props.onOut()
        }
      } catch (error) {
        this.setState({ doing: false, resetError: error.message || '修改密码失败' })
      }
  }
  render() {
    const {
      score,
      oldPassword,
      oldPasswordVerifyFail,
      password,
      confirmPassword,
      confirmPasswordVerifyFail,
      dangerousNoPasswordEnabled,
      dangerousNoPasswordOpen,
      dangerousNoPasswordPassword,
      dangerousNoPasswordVerifyFail,
      autoLockMinutes,
      resetError
    } = this.state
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
            <div className="setting-panel setting-password-panel">
              {window.services.mobileSync?.getStatus?.()?.hasHistory && <Alert type='warning' showIcon message='先完成同步、处理冲突并导出最新同步加密备份，再暂停同步。修改时需选择该备份；维护后使用新空目录并重新连接其他设备。' />}
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-security" aria-hidden="true">
                  <SafetyCertificateOutlined />
                </span>
                <div className="setting-panel-title">修改开门密码</div>
              </div>
              <div className="setting-field">
                <div className="setting-field-label">当前密码</div>
                <Input.Password
                  autoFocus
                  status={oldPasswordVerifyFail ? 'error' : ''}
                  placeholder="输入旧的开门密码"
                  value={oldPassword}
                  onChange={this.handleOldPasswordChange}
                  size="large"
                />
                <div className="setting-field-help">{oldPasswordVerifyFail ? '密码错误' : ''}</div>
              </div>
              <div className="setting-field">
                <div className="setting-field-label">新密码</div>
                <Input.Password
                  status={password && score < 2 ? 'error' : ''}
                  placeholder="输入新的开门密码"
                  value={password}
                  onChange={this.handlePasswordChange}
                  size="large"
                />
                <div className={password ? 'setting-strength score-' + score : 'setting-strength'}>
                  <span className="setting-strength-bars" aria-hidden="true">
                    {[1, 2, 3, 4].map((level) => (
                      <i
                        key={level}
                        className={password && (score >= level || (score === 0 && level === 1)) ? 'is-active' : ''}
                      />
                    ))}
                  </span>
                  <span className="setting-strength-text">{password ? this.scoreWords[score] : ''}</span>
                </div>
              </div>
              <div className="setting-field">
                <div className="setting-field-label">确认密码</div>
                <Input.Password
                  status={confirmPasswordVerifyFail ? 'error' : ''}
                  placeholder="再次输入新的开门密码"
                  value={confirmPassword}
                  onChange={this.handleConfirmPasswordChange}
                  size="large"
                />
                <div className="setting-field-help">{confirmPasswordVerifyFail ? '密码不一致' : ''}</div>
              </div>
              <div className="reset-btns">
                <Button onClick={this.handleResetForm}>清空输入</Button>
                <Button
                  onClick={this.handleReset}
                  disabled={
                    !oldPassword ||
                    !password ||
                    !confirmPassword ||
                    score < 2 ||
                    confirmPasswordVerifyFail ||
                    oldPasswordVerifyFail
                  }
                  type="primary"
                  size="large"
                >
                  修改密码
                </Button>
              </div>
              {resetError && <div className="setting-remark setting-field-error">{resetError}</div>}
            </div>

            <div className="setting-panel setting-security-card">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-clock" aria-hidden="true">
                  <ClockCircleOutlined />
                </span>
                <div className="setting-panel-title">安全与进入控制</div>
              </div>

              <div className="setting-security-rows">
                <div className="setting-security-row">
                  <div className="setting-security-row-info">
                    <div className="setting-security-row-title">自动锁定时间</div>
                    <div className="setting-security-row-desc">闲置超时后自动锁定密码库，同时作用于 Edge 扩展</div>
                  </div>
                  <Select
                    value={autoLockMinutes}
                    onChange={this.handleAutoLockChange}
                    className="setting-auto-lock-select"
                    popupMatchSelectWidth={false}
                    options={[
                      { value: 1, label: '1 分钟' },
                      { value: 5, label: '5 分钟' },
                      { value: 15, label: '15 分钟' },
                      { value: 30, label: '30 分钟' },
                      { value: 60, label: '1 小时' },
                      { value: 120, label: '2 小时' },
                      { value: 240, label: '4 小时' }
                    ]}
                  />
                </div>

                <div className="setting-security-feature-card">
                  <div className="setting-security-feature-icon is-blue">
                    <SafetyCertificateOutlined />
                  </div>
                  <div className="setting-security-feature-info">
                    <div className="setting-security-feature-title">密码健康度检测</div>
                    <div className="setting-security-feature-desc">分析弱密码、重复使用凭证与缺少双重认证 (TOTP) 的账号</div>
                  </div>
                  <Button
                    type="primary"
                    className="setting-security-feature-btn"
                    onClick={this.props.onOpenHealthCheck}
                  >
                    运行健康检查
                  </Button>
                </div>

                <div className={'setting-security-feature-card' + (dangerousNoPasswordEnabled ? ' is-warning' : '')}>
                  <div className={'setting-security-feature-icon ' + (dangerousNoPasswordEnabled ? 'is-danger' : 'is-gray')}>
                    <UnlockOutlined />
                  </div>
                  <div className="setting-security-feature-info">
                    <div className="setting-security-feature-title">
                      免密快速进入模式
                      {dangerousNoPasswordEnabled && (
                        <Tag color="error" style={{ marginLeft: 8 }}>
                          已开启
                        </Tag>
                      )}
                    </div>
                    <div className="setting-security-feature-desc">
                      {dangerousNoPasswordEnabled
                        ? '已开启免密。在个人独享设备上进入无需输入主密码'
                        : '开启后进入无需输入开门密码（仅适合个人独享的高安全设备）'}
                    </div>
                  </div>
                  <Button
                    danger={dangerousNoPasswordEnabled}
                    onClick={this.handleOpenDangerousNoPassword}
                  >
                    {dangerousNoPasswordEnabled ? '管理 / 关闭' : '配置免密'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
        <Modal
          open={dangerousNoPasswordOpen}
          title="无密码危险模式"
          okText={dangerousNoPasswordEnabled ? '我知道了' : '确认开启'}
          cancelText="取消"
          okButtonProps={{ danger: !dangerousNoPasswordEnabled }}
          onCancel={this.handleCloseDangerousNoPassword}
          onOk={dangerousNoPasswordEnabled ? this.handleCloseDangerousNoPassword : this.handleEnableDangerousNoPassword}
        >
          <div className="setting-danger-mode">
            <div className="setting-danger-mode-warning">
              开启后，本机进入插件将不再要求输入开门密码。任何能使用这台电脑和当前 uTools
              数据的人，都可能直接查看密码记录。
            </div>
            <div className="setting-danger-mode-row">
              <span>当前状态</span>
              <Switch
                checked={dangerousNoPasswordEnabled}
                onChange={(checked) => {
                  if (!checked) this.handleDisableDangerousNoPassword()
                }}
              />
            </div>
            {!dangerousNoPasswordEnabled && (
              <div className="setting-field">
                <div className="setting-field-label">输入当前开门密码确认开启</div>
                <Input.Password
                  autoFocus
                  status={dangerousNoPasswordVerifyFail ? 'error' : ''}
                  placeholder="当前开门密码"
                  value={dangerousNoPasswordPassword}
                  onChange={this.handleDangerousNoPasswordChange}
                  onPressEnter={this.handleEnableDangerousNoPassword}
                />
                <div className="setting-field-help">
                  {dangerousNoPasswordVerifyFail ? '密码错误，无法开启危险模式' : '开启后会在本机保存免密解密密钥。'}
                </div>
              </div>
            )}
            {dangerousNoPasswordEnabled && (
              <Button danger block onClick={this.handleDisableDangerousNoPassword}>
                关闭无密码危险模式
              </Button>
            )}
          </div>
        </Modal>
      </>
    )
  }
}
