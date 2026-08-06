import React from 'react'
import RandomPassword from './RandomPassword'
import { Button } from 'antd'
import { SendOutlined } from '@ant-design/icons'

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
    return (
      <div className='random-body'>
        <RandomPassword from='random' ref={c => { this.randomPasswordRef = c }} />
        <div>
          <Button onClick={this.handleCopy} type='primary' icon={<SendOutlined />}>复制密码 ({window.utools.isMacOs() ? '⌘' : 'Ctrl'}+C)</Button>
        </div>
      </div>)
  }
}
