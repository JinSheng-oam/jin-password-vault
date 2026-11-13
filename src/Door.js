import React from 'react'
import { Button, Input } from 'antd'
import {
  ArrowRightOutlined,
  EnterOutlined,
  InfoCircleOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  WarningOutlined
} from '@ant-design/icons'

export default class Door extends React.Component {
  state = {
    fail: false,
    failMessage: '',
    passwordValue: '',
    isCapsLock: false,
    isComposition: false
  }

  handleEnter = () => {
    if (this.state.fail || !this.state.passwordValue) return
    this.props.onVerify(this.state.passwordValue, (message = '') => {
      this.setState({ fail: true, failMessage: message, passwordValue: '' })
      this.failResetTimer = setTimeout(() => {
        this.setState({ fail: false, failMessage: '' })
      }, message ? 2500 : 1000)
    })
  }

  handleInputChange = (event) => {
    if (this.state.isComposition) return
    this.setState({ passwordValue: event.target.value })
  }

  handleInputKeydown = (event) => {
    if (event.getModifierState('CapsLock')) {
      if (!this.state.isCapsLock) this.setState({ isCapsLock: true })
    } else {
      if (this.state.isCapsLock) this.setState({ isCapsLock: false })
    }
    if (event.keyCode === 229) {
      if (!this.state.isComposition) this.setState({ isComposition: true })
      event.target.blur()
      const input = event.target
      this.compositionFocusTimer = setTimeout(() => { input.focus() }, 300)
      return
    }
    if (this.state.isComposition) this.setState({ isComposition: false })
    if (event.keyCode !== 13) return
    event.preventDefault()
    this.handleEnter()
  }

  render () {
    const { fail, failMessage, passwordValue, isCapsLock, isComposition } = this.state
    return (
      <div className={'door-body' + (fail ? ' door-fail' : '')}>
        <div className='door-container'>
          <div className='door-card'>
            <div className='door-brand-badge' aria-hidden='true'>
              <SafetyCertificateOutlined className='door-brand-icon' />
            </div>
            <h1 className='door-title'>解锁密码库</h1>
            <p className='door-subtitle'>请输入开门密码以访问本地安全凭据</p>

            <div className={'door-input' + (fail ? ' door-swing' : '')}>
              <span className='door-input-prefix' aria-hidden='true'>
                <LockOutlined />
              </span>
              <Input.Password
                autoFocus
                aria-label='开门密码'
                bordered={false}
                visibilityToggle={false}
                placeholder='开门密码'
                value={passwordValue}
                onKeyDown={this.handleInputKeydown}
                onChange={this.handleInputChange}
              />
              <div className='door-input-enter'>
                <Button
                  type='text'
                  aria-label='解锁密码库'
                  title='解锁密码库 (Enter)'
                  disabled={!passwordValue}
                  icon={passwordValue ? <ArrowRightOutlined /> : <EnterOutlined />}
                  onClick={this.handleEnter}
                />
              </div>
            </div>

            <div className='door-tooltip'>
              {isCapsLock && (
                <div className='door-indicator-tag door-indicator-warn'>
                  <WarningOutlined />
                  <span>键盘大写锁定已打开</span>
                </div>
              )}
              {isComposition && (
                <div className='door-indicator-tag door-indicator-info'>
                  <InfoCircleOutlined />
                  <span>请切换到英文输入法</span>
                </div>
              )}
              {fail && (
                <div className='door-indicator-tag door-indicator-error'>
                  <span>{failMessage || '开门密码错误，请重试'}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  componentWillUnmount () {
    if (this.failResetTimer) clearTimeout(this.failResetTimer)
    if (this.compositionFocusTimer) clearTimeout(this.compositionFocusTimer)
  }
}
