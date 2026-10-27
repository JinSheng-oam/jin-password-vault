import React from 'react'
import { Button, Input } from 'antd'
import { EnterOutlined } from '@ant-design/icons'

export default class Door extends React.Component {
  state = {
    fail: false,
    passwordValue: '',
    isCapsLock: false,
    isComposition: false
  }

  handleEnter = () => {
    if (this.state.fail) return
    this.props.onVerify(this.state.passwordValue, () => {
      this.setState({ fail: true })
      this.failResetTimer = setTimeout(() => {
        this.setState({ fail: false })
      }, 1000)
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
    const { fail, passwordValue, isCapsLock, isComposition } = this.state
    return (
      <div className={'door-body' + (fail ? ' door-fail' : '')}>
        <div>
          <div className={'door-input' + (fail ? ' door-swing' : '')}>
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
              <Button type='text' aria-label='解锁密码库' title='解锁密码库' icon={<EnterOutlined />} onClick={this.handleEnter} />
            </div>
            <div className='door-tooltip'>
              {isCapsLock && <div>键盘大写锁定已打开</div>}
              {isComposition && <div>请切换到英文输入法</div>}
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
