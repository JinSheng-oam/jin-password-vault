import React from 'react'
import RandomPassword from './RandomPassword'
import { Button } from 'antd'
import { KeyOutlined, SendOutlined } from '@ant-design/icons'

export default class Random extends React.Component {
  handleCopy = () => {
    const passwordValue = this.randomPasswordRef.getPasswordValue()
    window.utools.copyText(passwordValue)
    window.utools.hideMainWindow()
  }

  componentDidMount () {
    this.randomPasswordRef.generateRandom()
    window.addEventListener('copy', this.handleCopy)
  }

  componentWillUnmount () {
    window.removeEventListener('copy', this.handleCopy)
  }

  render () {
    const isMac = window.utools.isMacOs()
    return (
      <div className='random-body'>
        <div className='random-container'>
          <div className='random-card'>
            <div className='random-header'>
              <div className='random-brand'>
                <KeyOutlined className='random-brand-icon' />
                <span className='random-title'>随机密码生成器</span>
              </div>
              <span className='random-shortcut-badge'>{isMac ? '⌘' : 'Ctrl'}+C 复制并关闭</span>
            </div>
            <div className='random-content'>
              <RandomPassword from='random' ref={c => { this.randomPasswordRef = c }} />
            </div>
            <div className='random-footer'>
              <Button onClick={this.handleCopy} type='primary' size='large' block icon={<SendOutlined />}>
                复制密码并退出 ({isMac ? '⌘' : 'Ctrl'}+C)
              </Button>
            </div>
          </div>
        </div>
      </div>
    )
  }
}
