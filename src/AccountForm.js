import React from 'react'
import { Button, Input, Modal, Popover, Switch, Tooltip } from 'antd'
import {
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  KeyOutlined,
  LinkOutlined,
  ProfileOutlined,
  ReloadOutlined,
  LoginOutlined,
  SendOutlined,
  SettingOutlined,
  UserOutlined
} from '@ant-design/icons'
import RandomPassword from './RandomPassword'

export default class AccountForm extends React.Component {
  isMacOs = window.utools.isMacOs()

  state = {
    titleValue: '',
    usernameValue: '',
    passwordValue: '',
    remarkValue: '',
    linkValue: '',
    passwordEye: false,
    randomPasswordOpen: false,
    passwordHistoryOpen: false,
    autofillSettingOpen: false,
    autofillCopyPassword: window.localStorage.getItem('autofill.copyPasswordAfter') !== '0',
    autofillError: '',
    dataError: ''
  }

  keydownAction = (e) => {
    if ((e.code === 'KeyU' || e.code === 'KeyP') && (this.isMacOs ? e.metaKey : e.ctrlKey)) {
      e.preventDefault()
      e.stopPropagation()
      window.utools.hideMainWindow()
      this.handleCopy(e.code === 'KeyU' ? 'usernameValue' : 'passwordValue')()
    }
    if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && (e.keyCode === 229 || e.target.nodeName === 'TEXTAREA')) {
      e.stopPropagation()
    }
  }

  readAccountState = (data, keyIV) => {
    const stateValue = {}
    let decryptFailed = false
    ;['title', 'username', 'password', 'remark', 'link'].forEach(f => {
      if (data[f]) {
        try {
          stateValue[f + 'Value'] = window.services.decryptValue(keyIV, data[f])
        } catch (e) {
          stateValue[f + 'Value'] = ''
          decryptFailed = true
        }
      } else {
        stateValue[f + 'Value'] = ''
      }
    })
    stateValue.dataError = decryptFailed ? '部分账号数据无法解密，已隐藏原始密文以避免误用' : ''
    return stateValue
  }

  componentDidMount () {
    this.setState(this.readAccountState(this.props.data, this.props.keyIV))
    window.addEventListener('keydown', this.keydownAction, true)
  }

  componentWillUnmount () {
    this.flushPendingChanges()
    if (this.passwordBlurTimer) clearTimeout(this.passwordBlurTimer)
    if (this.randomPasswordTimer) clearTimeout(this.randomPasswordTimer)
    window.removeEventListener('keydown', this.keydownAction, true)
  }

  UNSAFE_componentWillReceiveProps (nextProps) { // eslint-disable-line
    if (nextProps.data._id !== this.props.data._id) this.flushPendingChanges()
    this.setState(this.readAccountState(nextProps.data, nextProps.keyIV))
  }

  handleInputChang = field => e => {
    const value = e.target.value
    if (field === 'password' && this.passwordEditingOriginalValue === undefined) {
      this.passwordEditingOriginalValue = this.state.passwordValue
      this.passwordHistoryRecorded = false
    }
    if (field === 'title' || field === 'username') {
      this.props.decryptAccountDic[this.props.data._id][field] = value
      const listField = document.getElementById(this.props.data._id + '_' + field)
      if (listField) listField.innerText = value
    }
    const stateValue = {}
    stateValue[field + 'Value'] = value
    this.setState(stateValue)
    this.pendingFieldValues = { ...(this.pendingFieldValues || {}), [field]: value }
    this.pendingDoc = this.props.data
    this.pendingKeyIV = this.props.keyIV
    if (this.inputDelayTimer) clearTimeout(this.inputDelayTimer)
    this.inputDelayTimer = setTimeout(() => {
      this.flushPendingChanges()
    }, 300)
  }

  flushPendingChanges = () => {
    if (this.inputDelayTimer) {
      clearTimeout(this.inputDelayTimer)
      this.inputDelayTimer = null
    }
    const changes = this.pendingFieldValues
    const doc = this.pendingDoc
    const keyIV = this.pendingKeyIV
    if (!changes || !doc || !keyIV) return
    if (Object.prototype.hasOwnProperty.call(changes, 'password')) {
      this.appendPasswordHistory(doc, changes.password)
    }
    Object.keys(changes).forEach(field => {
      const value = changes[field]
      if (value) {
        doc[field] = window.services.encryptValue(keyIV, value)
      } else {
        delete doc[field]
      }
    })
    // 记录修改时间，供帐号列表按修改时间排序
    doc.updateAt = Date.now()
    this.pendingFieldValues = null
    this.pendingDoc = null
    this.pendingKeyIV = null
    this.props.onUpdate(doc)
  }

  appendPasswordHistory = (doc, nextPasswordValue) => {
    if (this.passwordHistoryRecorded) return
    if (this.passwordEditingOriginalValue === undefined) {
      this.passwordEditingOriginalValue = this.state.passwordValue
    }
    const previousValue = this.passwordEditingOriginalValue || ''
    if (!previousValue || previousValue === nextPasswordValue) return
    const lastHistory = doc.passwordHistory && doc.passwordHistory[doc.passwordHistory.length - 1]
    if (lastHistory && lastHistory.value) {
      try {
        if (window.services.decryptValue(this.props.keyIV, lastHistory.value) === previousValue) {
          this.passwordHistoryRecorded = true
          return
        }
      } catch (error) {}
    }
    const historyItem = {
      value: window.services.encryptValue(this.props.keyIV, previousValue),
      updateAt: Date.now()
    }
    doc.passwordHistory = Array.isArray(doc.passwordHistory) ? [...doc.passwordHistory, historyItem] : [historyItem]
    this.passwordHistoryRecorded = true
  }

  handlePasswordFocus = () => {
    this.passwordEditingOriginalValue = this.state.passwordValue
    this.passwordHistoryRecorded = false
  }

  handlePasswordBlur = () => {
    this.passwordBlurTimer = setTimeout(() => {
      this.passwordEditingOriginalValue = undefined
      this.passwordHistoryRecorded = false
    }, 500)
  }

  handleCopy = (target) => () => {
    const targetValue = this.state[target]
    window.utools.copyText(targetValue)
  }

  handleAutofill = async () => {
    const { usernameValue, passwordValue } = this.state
    if (!usernameValue && !passwordValue) return
    const startedAt = window.performance && window.performance.now ? window.performance.now() : Date.now()
    console.info('[密码管理][自动填充点击]', {
      hasUsername: !!usernameValue,
      hasPassword: !!passwordValue
    })
    try {
      const result = await window.services.autofillCredential({
        username: usernameValue,
        password: passwordValue,
        copyPasswordAfter: this.state.autofillCopyPassword
      })
      const finishedAt = window.performance && window.performance.now ? window.performance.now() : Date.now()
      if (result && Array.isArray(result.timings)) {
        console.info('[密码管理][自动填充分段]', result.timings.map(item => item.label + '=' + item.ms + 'ms').join(' | '))
        console.table(result.timings)
      }
      console.info('[密码管理][自动填充完成]', {
        uiTotalMs: Math.round(finishedAt - startedAt),
        service: result
      })
      this.setState({ autofillError: '' })
    } catch (error) {
      const failedAt = window.performance && window.performance.now ? window.performance.now() : Date.now()
      console.warn('[密码管理][自动填充失败]', {
        uiTotalMs: Math.round(failedAt - startedAt),
        message: error.message || 'unknown'
      })
      this.setState({ autofillError: error.message || '自动填充失败，请手动复制用户名和密码' })
    }
  }

  handleAutofillSettingOpenChange = (autofillSettingOpen) => {
    this.setState({ autofillSettingOpen })
  }

  handleAutofillCopyPasswordChange = (autofillCopyPassword) => {
    window.localStorage.setItem('autofill.copyPasswordAfter', autofillCopyPassword ? '1' : '0')
    this.setState({ autofillCopyPassword })
  }

  handlePasswordVisible = () => {
    this.setState({ passwordEye: !this.state.passwordEye })
  }

  handleOpenPasswordHistory = () => {
    this.setState({ passwordHistoryOpen: true })
  }

  handleClosePasswordHistory = () => {
    this.setState({ passwordHistoryOpen: false })
  }

  handleShowRandomPassword = () => {
    this.setState({ randomPasswordOpen: true })
    this.randomPasswordTimer = setTimeout(() => {
      this.randomPasswordRef.generateRandom()
    })
  }

  handleCloseRandomPassword = () => {
    this.setState({ randomPasswordOpen: false })
  }

  handleOpenLink = () => {
    if (!this.state.linkValue) return
    try {
      const url = new URL(this.state.linkValue)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported protocol')
      window.utools.hideMainWindow(false)
      window.utools.shellOpenExternal(url.toString())
      this.setState({ autofillError: '' })
    } catch (error) {
      this.setState({ autofillError: '登录地址必须是有效的 HTTP 或 HTTPS 链接' })
    }
  }

  handleOkRandomPassword = () => {
    if (this.passwordEditingOriginalValue === undefined) {
      this.passwordEditingOriginalValue = this.state.passwordValue
      this.passwordHistoryRecorded = false
    }
    const newPasswordValue = this.randomPasswordRef.getPasswordValue()
    this.handleInputChang('password')({ target: { value: newPasswordValue } })
    this.setState({ randomPasswordOpen: false })
  }

  getPasswordHistory = () => {
    const history = Array.isArray(this.props.data.passwordHistory) ? this.props.data.passwordHistory : []
    return history
      .map((item, rawIndex) => {
        try {
          return {
            rawIndex,
            value: window.services.decryptValue(this.props.keyIV, item.value),
            updateAt: item.updateAt || item.createAt || 0
          }
        } catch (error) {
          return null
        }
      })
      .filter(Boolean)
      .reverse()
  }

  handleDeletePasswordHistory = (rawIndex) => {
    const doc = this.props.data
    if (!Array.isArray(doc.passwordHistory)) return
    doc.passwordHistory = doc.passwordHistory.filter((item, index) => index !== rawIndex)
    this.props.onUpdate(doc)
    this.forceUpdate()
  }

  renderPasswordHistory () {
    const history = this.getPasswordHistory()
    return (
      <Modal
        open={this.state.passwordHistoryOpen}
        title='历史密码'
        width={520}
        onCancel={this.handleClosePasswordHistory}
        footer={<Button onClick={this.handleClosePasswordHistory}>关闭</Button>}
      >
        <div className='password-history-list'>
          {history.length > 0 ? history.map((item, index) => (
            <div className='password-history-item' key={index}>
              <div>
                <div className='password-history-value'>{item.value}</div>
                <div className='password-history-time'>{item.updateAt ? new Date(item.updateAt).toLocaleString('zh-CN') : '未知时间'}</div>
              </div>
              <div className='password-history-actions'>
                <Tooltip title='复制历史密码'>
                  <Button type='text' icon={<CopyOutlined />} onClick={() => window.utools.copyText(item.value)} />
                </Tooltip>
                <Tooltip title='删除这条历史'>
                  <Button type='text' danger icon={<DeleteOutlined />} onClick={() => this.handleDeletePasswordHistory(item.rawIndex)} />
                </Tooltip>
              </div>
            </div>
          )) : <div className='password-history-empty'>暂无历史密码</div>}
        </div>
      </Modal>
    )
  }

  renderField (label, input, fieldClassName = '') {
    return (
      <div className={fieldClassName}>
        <div className='account-form-field-label'>{label}</div>
        {input}
      </div>
    )
  }

  render () {
    const { titleValue, usernameValue, passwordValue, linkValue, remarkValue, passwordEye, randomPasswordOpen, autofillSettingOpen, autofillCopyPassword, autofillError, dataError } = this.state
    const passwordHistoryCount = Array.isArray(this.props.data.passwordHistory) ? this.props.data.passwordHistory.length : 0
    return (
      <div className='account-form'>
        {autofillError && <div className='account-form-error'>{autofillError}</div>}
        {dataError && <div className='account-form-error'>{dataError}</div>}
        {this.renderField('标题', (
          <Input
            id='accountFormTitle'
            prefix={<ProfileOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('title')}
            value={titleValue}
            suffix={(
              <Popover
                open={autofillSettingOpen}
                onOpenChange={this.handleAutofillSettingOpenChange}
                placement='bottomRight'
                trigger='click'
                content={(
                  <div className='autofill-setting-popover'>
                    <div className='autofill-setting-title'>自动填充设置</div>
                    <div className='autofill-setting-row'>
                      <span>填充后复制密码</span>
                      <Switch size='small' checked={autofillCopyPassword} onChange={this.handleAutofillCopyPasswordChange} />
                    </div>
                    <div className='autofill-setting-desc'>关闭后会在填充完成后清空剪贴板，减少密码残留。</div>
                  </div>
                )}
              >
                <Tooltip title='自动填充设置'>
                  <Button type='text' icon={<SettingOutlined />} onMouseDown={(e) => e.preventDefault()} />
                </Tooltip>
              </Popover>
            )}
          />
        ))}
        {this.renderField('用户名', (
          <Input
            prefix={<UserOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('username')}
            value={usernameValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title={'复制用户名，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+U'}>
                  <Button type='text' icon={<CopyOutlined />} onClick={this.handleCopy('usernameValue')} />
                </Tooltip>
                <Tooltip title='自动填充用户名和密码'>
                  <Button type='text' icon={<LoginOutlined />} disabled={!usernameValue && !passwordValue} onClick={this.handleAutofill} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('密码', (
          <Input
            type={passwordEye ? 'text' : 'password'}
            prefix={<KeyOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('password')}
            onFocus={this.handlePasswordFocus}
            onBlur={this.handlePasswordBlur}
            value={passwordValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title={'历史密码' + (passwordHistoryCount ? '（' + passwordHistoryCount + '）' : '')}>
                  <Button type='text' icon={<ClockCircleOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleOpenPasswordHistory} />
                </Tooltip>
                <Tooltip title={passwordEye ? '关闭明文' : '明文显示'}>
                  <Button type='text' icon={passwordEye ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={this.handlePasswordVisible} />
                </Tooltip>
                <Popover
                  open={randomPasswordOpen}
                  onOpenChange={(open) => { if (!open) this.handleCloseRandomPassword() }}
                  placement='bottomRight'
                  content={(
                    <div className='random-password-popover'>
                      <RandomPassword from='accountform' ref={c => { this.randomPasswordRef = c }} />
                      <div className='random-password-popover-footer'>
                        <Button type='primary' icon={<SendOutlined />} onClick={this.handleOkRandomPassword}>使用该密码</Button>
                      </div>
                    </div>
                  )}
                  trigger='click'
                >
                  <Tooltip title='生成随机密码'>
                    <Button type='text' icon={<ReloadOutlined />} onClick={this.handleShowRandomPassword} />
                  </Tooltip>
                </Popover>
                <Tooltip title={'复制密码，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+P'}>
                  <Button type='text' icon={<CopyOutlined />} onClick={this.handleCopy('passwordValue')} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('链接', (
          <Input
            prefix={<LinkOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('link')}
            value={linkValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title='浏览器中打开'>
                  <Button type='text' icon={<SendOutlined />} onClick={this.handleOpenLink} />
                </Tooltip>
                <Tooltip title='复制链接'>
                  <Button type='text' icon={<CopyOutlined />} onClick={this.handleCopy('linkValue')} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('说明', (
          <Input.TextArea
            rows={5}
            value={remarkValue}
            onChange={this.handleInputChang('remark')}
            className='account-form-remark'
          />
        ), 'account-form-remark-wrap')}
        {this.renderPasswordHistory()}
      </div>
    )
  }
}
