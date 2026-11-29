import React from 'react'
import { Alert, Button, Checkbox, Input, Modal, Switch } from 'antd'
import { LockOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import zxcvbn from 'zxcvbn'
import { SelfhostDialog } from './SelfhostDialog'

export default class Setting extends React.Component {
  state = {
    score: 0,
    password: '',
    confirmPassword: '',
    confirmPasswordVerifyFail: false,
    connectOpen: false,
    selfhostOpen: false,
    url: '',
    username: '',
    davPassword: '',
    allowHttp: false,
    cloudMasterPassword: '',
    connectBusy: false,
    connectError: ''
  }

  scoreWords = ['密码太简单', '密码太简单', '密码强度一般', '密码强度较高', '密码强度极高']

  enterAction = (e) => {
    if (this.state.connectOpen || this.state.selfhostOpen) return
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault()
      this.handleOkClick()
    }
  }

  componentDidMount () {
    window.addEventListener('keydown', this.enterAction, true)
  }

  componentWillUnmount () {
    window.removeEventListener('keydown', this.enterAction, true)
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

  handleOkClick = () => {
    const { score, password, confirmPassword } = this.state
    if (!password || !confirmPassword || score < 2) return
    if (password !== confirmPassword) return this.setState({ confirmPasswordVerifyFail: true })
    this.props.onSet(password)
  }

  handleConnectExisting = async () => {
    const { url, username, davPassword, allowHttp, cloudMasterPassword, connectBusy } = this.state
    if (connectBusy || !url.trim() || !cloudMasterPassword) return
    this.setState({ connectBusy: true, connectError: '' })
    try {
      await window.services.mobileSync.connectExisting({
        url: url.trim(),
        username,
        password: davPassword,
        allowHttp,
        masterPassword: cloudMasterPassword,
        confirmed: true
      })
      window.localStorage.setItem('mobile-sync-url', url.trim())
      this.setState({ connectOpen: false, davPassword: '', cloudMasterPassword: '', connectBusy: false })
      if (this.props.onConnectedExisting) this.props.onConnectedExisting()
    } catch (error) {
      this.setState({ connectBusy: false, connectError: error.message || '接入已有同步库失败' })
    }
  }

  render () {
    const {
      score,
      password,
      confirmPassword,
      confirmPasswordVerifyFail,
      connectOpen,
      url,
      username,
      davPassword,
      allowHttp,
      cloudMasterPassword,
      connectBusy,
      connectError
    } = this.state
    return (
      <div className='setting-body setting-init-body'>
        <div className='setting-init-card'>
          <div className='setting-init-icon-wrapper'>
            <SafetyCertificateOutlined className='setting-init-icon' />
          </div>
          <h2 className='setting-init-title'>请先设置开门密码</h2>
          <p className='setting-init-subtitle'>开门密码用于加密本地数据并验证进入，忘记无法找回</p>
        <div className='setting-container'>
            <div>
              <Input.Password
                autoFocus
                prefix={<LockOutlined className='setting-input-prefix-icon' />}
                status={password && score < 2 ? 'error' : ''}
                placeholder='开门密码'
                value={password}
                onChange={this.handlePasswordChange}
                size='large'
              />
              <div className={password ? 'setting-strength score-' + score : 'setting-strength'}>
                <span className='setting-strength-bars' aria-hidden='true'>
                  {[1, 2, 3, 4].map(level => <i key={level} className={password && (score >= level || (score === 0 && level === 1)) ? 'is-active' : ''} />)}
                </span>
                <span className='setting-strength-text'>{password ? this.scoreWords[score] : ''}</span>
              </div>
            </div>
          <div>
            <Input.Password
              prefix={<LockOutlined className='setting-input-prefix-icon' />}
              status={confirmPasswordVerifyFail ? 'error' : ''}
              placeholder='确认开门密码'
              value={confirmPassword}
              onChange={this.handleConfirmPasswordChange}
              size='large'
            />
            <div className='setting-field-help'>{confirmPasswordVerifyFail ? '密码不一致' : ''}</div>
          </div>
          <div>
            <Button onClick={this.handleOkClick} disabled={!password || !confirmPassword || score < 2 || confirmPasswordVerifyFail} block type='primary' size='large'>确认</Button>
            {window.services?.mobileSync?.connectExisting && (
              <Button
                type='link'
                block
                style={{ marginTop: 6 }}
                onClick={() => this.setState({ connectOpen: true, connectError: '' })}
              >
                从 WebDAV 接入已有同步库
              </Button>
            )}
            {window.services?.mobileSync?.configureSelfhost && <Button type='link' block onClick={() => this.setState({ selfhostOpen: true })}>使用自建服务器</Button>}
            {this.props.errorMessage && <div className='setting-field-help setting-field-error'>{this.props.errorMessage}</div>}
          </div>
        </div>
        </div>
        {this.state.selfhostOpen && <SelfhostDialog setup joinOnly onClose={() => this.setState({ selfhostOpen: false })} onSubmit={async params => {
          await window.services.mobileSync.connectExisting({ ...params, confirmed: true })
          this.props.onConnectedExisting?.()
        }} />}
        <Modal
          title='从 WebDAV 接入已有同步库'
          open={connectOpen}
          okText='验证并接入'
          cancelText='取消'
          confirmLoading={connectBusy}
          closable={!connectBusy}
          maskClosable={!connectBusy}
          okButtonProps={{ disabled: !url.trim() || !cloudMasterPassword }}
          onOk={this.handleConnectExisting}
          onCancel={() => !connectBusy && this.setState({ connectOpen: false, davPassword: '', cloudMasterPassword: '', connectError: '' })}
          destroyOnHidden
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Input
              value={url}
              onChange={e => this.setState({ url: e.target.value, connectError: '' })}
              placeholder='WebDAV 目录（如 https://nas.example.com/dav/passwords/）'
              autoComplete='off'
            />
            <Input
              value={username}
              onChange={e => this.setState({ username: e.target.value, connectError: '' })}
              placeholder='WebDAV 用户名'
              autoComplete='off'
            />
            <Input.Password
              value={davPassword}
              onChange={e => this.setState({ davPassword: e.target.value, connectError: '' })}
              placeholder='WebDAV 密码'
              autoComplete='new-password'
            />
            <Input.Password
              value={cloudMasterPassword}
              onChange={e => this.setState({ cloudMasterPassword: e.target.value, connectError: '' })}
              onPressEnter={this.handleConnectExisting}
              placeholder='云端密码库主密码'
              autoComplete='current-password'
            />
            <Checkbox checked={allowHttp} disabled={connectBusy} onChange={e => this.setState({ allowHttp: e.target.checked })}>
              允许局域网 HTTP
            </Checkbox>
            {connectError && <Alert type='error' showIcon message={connectError} />}
          </div>
        </Modal>
      </div>)
  }
}
