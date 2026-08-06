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
      keyIV: getDangerousNoPasswordKeyIV()
    }
  }

  handleVerify = (passText, errorCallback) => {
    try {
      const keyIV = window.services.verifyPassword(passText)
      if (keyIV) {
        window.services.migrateLegacyEncryption(keyIV)
        return this.setState({ keyIV })
      }
    } catch (error) {
      console.error('[密码管理][解锁失败]', error)
    }
    errorCallback()
  }

  handleOut = () => {
    if (this.state.keyIV) {
      this.setState({ keyIV: '' })
      window.utools.removeSubInput()
    }
  }

  handleSetBcryptPass = (passText) => {
    const isOk = window.services.setBcryptPass(passText)
    if (!isOk) return
    // 插入基本数据
    const newGroup = window.utools.db.put({ _id: 'group/' + Date.now(), name: '默认分组', parentId: '' })
    if (newGroup.ok) {
      const keyiv = window.services.verifyPassword(passText)
      const newAccount = {
        _id: 'account/' + Date.now(),
        title: window.services.encryptValue(keyiv, '默认标题'),
        username: window.services.encryptValue(keyiv, '默认用户名'),
        groupId: newGroup.id,
        createAt: Date.now(),
        sort: 0
      }
      window.utools.db.put(newAccount)
    }
    this.setState({ hadKey: true, keyIV: '' })
  }

  handleClearData = () => {
    window.services.clearAllPasswordData()
    clearDangerousNoPassword()
    window.utools.removeSubInput()
    this.setState({ hadKey: false, keyIV: '' })
  }

  handleRestoreData = () => {
    clearDangerousNoPassword()
    window.utools.removeSubInput()
    this.setState({ hadKey: Boolean(window.utools.db.get('bcryptpass')), keyIV: '' })
  }

  render () {
    const { hadKey, keyIV } = this.state
    if (!hadKey) return <Setting onSet={this.handleSetBcryptPass} />
    if (!keyIV) return <Door onVerify={this.handleVerify} />
    return <Home keyIV={keyIV} onOut={this.handleOut} onClearData={this.handleClearData} onRestoreData={this.handleRestoreData} />
  }
}
