import React from 'react'
import Door from './Door'
import Setting from './Setting'
import Home from './Home'

const getDangerousNoPasswordKeyIV = () => {
  try {
    if (window.services.getSecureSetting('dangerousEnabled') !== '1') return ''
    const keyIV = JSON.parse(window.services.getSecureSetting('dangerousKeyIV') || '')
    if (keyIV && keyIV.key && keyIV.iv && keyIV.keyV2) return keyIV
  } catch (error) {}
  clearDangerousNoPassword()
  return ''
}

const clearDangerousNoPassword = () => {
  try {
    window.services.removeSecureSetting('dangerousEnabled')
    window.services.removeSecureSetting('dangerousKeyIV')
  } catch (error) {}
}

export default class Passwords extends React.Component {
  constructor (props) {
    super(props)
    try {
      window.services.recoverInterruptedOperations()
    } catch (error) {
      console.error('[密码管理][安全恢复失败]', error)
    }
    this.state = {
      hadKey: Boolean(window.utools.db.get('bcryptpass')),
      keyIV: window.services.getVaultSessionKeyIV() || getDangerousNoPasswordKeyIV(),
      initializationError: ''
    }
  }

  handleVerify = (passText, errorCallback) => {
    let failureMessage = ''
    try {
      const keyIV = window.services.unlockVaultSession(passText)
      if (keyIV) {
        return this.setState({ keyIV })
      }
    } catch (error) {
      console.error('[密码管理][解锁失败]', error)
      if (error?.message && error.message !== '开门密码错误') failureMessage = error.message
    }
    errorCallback(failureMessage)
  }

  handleOut = () => {
    if (this.state.keyIV) {
      window.services.lockVaultSession()
      this.setState({ keyIV: '' })
      window.utools.removeSubInput()
    }
  }

  handleSetBcryptPass = (passText) => {
    try {
      window.services.lockVaultSession()
      window.services.initializeVault(passText)
      this.setState({ hadKey: true, keyIV: '', initializationError: '' })
    } catch (error) {
      console.error('[密码管理][初始化失败]', error)
      this.setState({ initializationError: error.message || '初始化密码库失败' })
    }
  }

  handleClearData = () => {
    try {
      window.services.lockVaultSession()
      window.services.clearAllPasswordData()
      clearDangerousNoPassword()
      window.utools.removeSubInput()
      this.setState({ hadKey: false, keyIV: '', initializationError: '' })
      return true
    } catch (error) {
      console.error('[密码管理][清空失败]', error)
      return false
    }
  }

  handleRestoreData = () => {
    window.services.lockVaultSession()
    clearDangerousNoPassword()
    window.utools.removeSubInput()
    this.setState({ hadKey: Boolean(window.utools.db.get('bcryptpass')), keyIV: '' })
  }

  render () {
    const { hadKey, keyIV, initializationError } = this.state
    if (!hadKey) return <Setting onSet={this.handleSetBcryptPass} onConnectedExisting={() => this.setState({ hadKey: Boolean(window.utools.db.get('bcryptpass')), keyIV: '' })} errorMessage={initializationError} />
    if (!keyIV) return <Door onVerify={this.handleVerify} />
    return <Home keyIV={keyIV} onOut={this.handleOut} onClearData={this.handleClearData} onRestoreData={this.handleRestoreData} />
  }
}
