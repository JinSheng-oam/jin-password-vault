import React from 'react'
import { Button, Input, Modal, Select, Spin, Switch, Tooltip } from 'antd'
import { ClockCircleOutlined, ExclamationCircleOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import zxcvbn from 'zxcvbn'
import { getSecureValue, getAutoLockValue } from './settingsDefaults'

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

  handleEnableDangerousNoPassword = () => {
    try {
      window.services.retirePasswordFree(this.state.dangerousNoPasswordPassword)
      this.setState({ dangerousNoPasswordEnabled: false, dangerousNoPasswordOpen: false, dangerousNoPasswordPassword: '', dangerousNoPasswordVerifyFail: false })
    } catch (_) { this.setState({ dangerousNoPasswordVerifyFail: true }) }
  }

  handleAutoLockChange = (value) => {
    try {
      const autoLockMinutes = window.services.setAutoLockMinutes(value)
      this.setState({ autoLockMinutes })
    } catch (error) {
      this.setState({ webdavError: error.message || '自动锁定设置保存失败' })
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
              <div className="setting-field">
                <div className="setting-sync-interval">
                  <span>自动锁定时间</span>
                  <Select
                    value={autoLockMinutes}
                    onChange={this.handleAutoLockChange}
                    className="setting-auto-lock-select"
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
                <div className="setting-field-help">
                  同时作用于 uTools 和配套 Edge 扩展。
                </div>
              </div>

              <div className="setting-field" style={{ marginTop: 16 }}>
                <div className="setting-field-label">密码健康度检测</div>
                <div className="setting-edge-actions">
                  <Button type="primary" ghost onClick={this.props.onOpenHealthCheck}>
                    运行健康检查
                  </Button>
                </div>
              </div>

              {dangerousNoPasswordEnabled && <div className="setting-field"><Button danger onClick={this.handleOpenDangerousNoPassword}>验证主密码并退役免密模式</Button></div>}
            </div>
          </div>
        )}
        <Modal
          open={dangerousNoPasswordOpen}
          title="迁移到主密码解锁"
          okText="验证并退役免密模式"
          cancelText="取消"
          okButtonProps={{ danger: !dangerousNoPasswordEnabled }}
          onCancel={this.handleCloseDangerousNoPassword}
          onOk={this.handleEnableDangerousNoPassword}
        >
          <div className="setting-danger-mode">
            <div className="setting-danger-mode-warning">
              当前免密模式会让本机使用者直接访问密码库。验证主密码后可退役此模式；验证失败时保留原解锁方式。
            </div>
            <div className="setting-field"><div className="setting-field-label">验证当前主密码后关闭免密，不改写账号</div><Input.Password autoFocus status={dangerousNoPasswordVerifyFail ? 'error' : ''} placeholder="当前开门密码" value={dangerousNoPasswordPassword} onChange={this.handleDangerousNoPasswordChange} /><div className="setting-field-help">{dangerousNoPasswordVerifyFail ? '主密码验证或安全存储操作失败，原解锁方式已保留' : ''}</div></div>
          </div>
        </Modal>
      </>
    )
  }
}
