import React from 'react'
import { Button, Checkbox, Input, Slider, Tooltip } from 'antd'
import { FontSizeOutlined, KeyOutlined, ReloadOutlined, VerticalAlignMiddleOutlined } from '@ant-design/icons'

export default class RandomPassword extends React.Component {
  defaultSpecialCharacters = '!@#$%^&*()_+-=,.<>?/\\|[]{}:;"\'`~'

  constructor (props) {
    super(props)
    const specialCharacters = window.localStorage.getItem('specialCharacters@' + this.props.from) || this.defaultSpecialCharacters
    let charTypes = window.localStorage.getItem('charTypes@' + this.props.from)
    if (charTypes) {
      try {
        charTypes = JSON.parse(charTypes)
        if (!Array.isArray(charTypes) || charTypes.length === 0) throw new Error('invalid char types')
      } catch (e) {
        charTypes = ['0-9', 'a-z', 'A-Z', '*']
      }
    } else {
      charTypes = ['0-9', 'a-z', 'A-Z', '*']
    }
    const lengthValue = parseInt(window.localStorage.getItem('lengthValue@' + this.props.from) || 12, 10) || 12
    this.state = {
      specialCharacters,
      charTypes,
      lengthValue,
      passwordValue: ''
    }
  }

  handleKeyDownSpecialCharacters = (e) => {
    if ([8, 37, 39, 46].includes(e.keyCode)) return // 删除 左右方向键 向后删除不处理
    if (!this.defaultSpecialCharacters.includes(e.key) || this.state.specialCharacters.includes(e.key)) {
      e.preventDefault()
    }
  }

  handleChangeSpecialCharacters = (e) => {
    const value = e.target.value
    for (let i = 0; i < value.length; i++) {
      if (value.charCodeAt(i) > 128) return
    }
    this.setState({ specialCharacters: value })
    window.localStorage.setItem('specialCharacters@' + this.props.from, value)
    setTimeout(() => { this.generateRandom() }, 50)
  }

  handleCharChange = (e) => {
    const key = e.target.value
    if (e.target.checked) {
      if (this.state.charTypes.includes(key)) return
      this.state.charTypes.push(key)
    } else {
      if (this.state.charTypes.length === 1) return
      const index = this.state.charTypes.indexOf(key)
      if (index === -1) return
      this.state.charTypes.splice(index, 1)
    }
    this.setState({ charTypes: this.state.charTypes })
    window.localStorage.setItem('charTypes@' + this.props.from, JSON.stringify(this.state.charTypes))
    setTimeout(() => { this.generateRandom() }, 50)
  }

  handleLengthChange = (event, value) => {
    value = value || parseInt(event.target.value)
    if (value > 256) value = 256
    if (value < 1) value = 1
    this.setState({ lengthValue: value })
    window.localStorage.setItem('lengthValue@' + this.props.from, value)
    if (this.lengthChangeTimeout) {
      clearTimeout(this.lengthChangeTimeout)
    }
    this.lengthChangeTimeout = setTimeout(() => {
      this.lengthChangeTimeout = null
      this.generateRandom()
    }, 50)
  }

  generateRandom = () => {
    const charTypes = this.state.charTypes
    const sources = [
      charTypes.includes('A-Z') ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '',
      charTypes.includes('a-z') ? 'abcdefghijklmnopqrstuvwxyz' : '',
      charTypes.includes('0-9') ? '0123456789' : '',
      charTypes.includes('*') ? this.state.specialCharacters : ''
    ].filter(Boolean)
    if (sources.length === 0) return this.setState({ passwordValue: '' })
    const sourceStr = sources.join('')
    const passwordChars = sources
      .slice(0, this.state.lengthValue)
      .map(source => source[this.secureRandomIndex(source.length)])
    while (passwordChars.length < this.state.lengthValue) {
      passwordChars.push(sourceStr[this.secureRandomIndex(sourceStr.length)])
    }
    for (let i = passwordChars.length - 1; i > 0; i--) {
      const targetIndex = this.secureRandomIndex(i + 1)
      const current = passwordChars[i]
      passwordChars[i] = passwordChars[targetIndex]
      passwordChars[targetIndex] = current
    }
    this.setState({ passwordValue: passwordChars.join('') })
  }

  secureRandomIndex = (length) => {
    if (length <= 1) return 0
    const range = 0x100000000
    const limit = range - (range % length)
    const values = new Uint32Array(1)
    do {
      window.crypto.getRandomValues(values)
    } while (values[0] >= limit)
    return values[0] % length
  }

  handleReplay = () => {
    this.generateRandom()
  }

  handlePasswordChange = (e) => {
    const value = e.target.value
    if (!value) {
      return this.generateRandom()
    }
    this.setState({ passwordValue: value, lengthValue: value.length })
  }

  getPasswordValue = () => {
    return this.state.passwordValue
  }

  render () {
    const { specialCharacters, charTypes, lengthValue, passwordValue } = this.state
    return (
      <div className='random-password'>
        <div>
          <div className='random-password-label'><FontSizeOutlined /><span>包含字符</span></div>
          <div className='random-password-checks'>
            <Checkbox checked={charTypes.includes('0-9')} onChange={this.handleCharChange} value='0-9'>0-9</Checkbox>
            <Checkbox checked={charTypes.includes('a-z')} onChange={this.handleCharChange} value='a-z'>a-z</Checkbox>
            <Checkbox checked={charTypes.includes('A-Z')} onChange={this.handleCharChange} value='A-Z'>A-Z</Checkbox>
            <div className='random-password-special'>
              <Checkbox checked={charTypes.includes('*')} onChange={this.handleCharChange} value='*'>特殊字符</Checkbox>
              <Input value={specialCharacters} disabled={!charTypes.includes('*')} onKeyDown={this.handleKeyDownSpecialCharacters} onChange={this.handleChangeSpecialCharacters} />
            </div>
          </div>
        </div>
        <div>
          <div className='random-password-label'><VerticalAlignMiddleOutlined /><span>密码长度</span></div>
          <div className='random-password-length-box'>
            <div>
              <Slider min={1} max={256} tooltip={{ open: true }} value={lengthValue} onChange={this.handleLengthChange} />
            </div>
            <div>
              <Input type='number' value={lengthValue} onChange={this.handleLengthChange} />
            </div>
          </div>
        </div>
        <div>
          <div className='random-password-label'><KeyOutlined /><span>生成的随机密码</span></div>
          <div>
            <Input
              onChange={this.handlePasswordChange}
              value={passwordValue}
              suffix={(
                <Tooltip title='重新生成'>
                  <Button type='text' icon={<ReloadOutlined />} onClick={this.handleReplay} />
                </Tooltip>
              )}
            />
          </div>
        </div>
      </div>)
  }
}
