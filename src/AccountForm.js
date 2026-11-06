import { entryTags } from '../public/entry-tags'
import { typeLabel } from '../public/entry-policy'
import { isLoginEntry } from '../public/entry-policy'
import React from 'react'
import { Button, Input, Modal, Popover, Switch, Tooltip } from 'antd'
import {
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  ExportOutlined,
  KeyOutlined,
  LinkOutlined,
  ProfileOutlined,
  ReloadOutlined,
  LoginOutlined,
  SendOutlined,
  StarFilled,
  StarOutlined,
  SettingOutlined,
  ScissorOutlined,
  PictureOutlined,
  UserOutlined
} from '@ant-design/icons'
import RandomPassword from './RandomPassword'
import { readTotpImage } from './totpImage'
import { getAccountServiceIcon } from './AccountItem'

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
    totpSecret: '',
    totpCode: '',
    totpRemaining: 0,
    totpError: '',
    totpOpen: false,
    totpInput: '',
    totpImageBusy: false,
    totpImageResult: '',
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

  readAccountState = (data, keyIV, decryptAccountDic = this.props.decryptAccountDic) => {
    const stateValue = {}
    let decryptFailed = false
    const cached = decryptAccountDic && decryptAccountDic[data._id]
    ;['title', 'username', 'password', 'remark', 'link'].forEach(f => {
      if (['title', 'username', 'link'].includes(f) && cached && typeof cached[f] === 'string') {
        stateValue[f + 'Value'] = cached[f]
      } else if (data[f]) {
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
    decryptFailed = decryptFailed || Boolean(cached && cached.decryptError)
    if (data.totp) {
      try {
        stateValue.totpSecret = window.services.decryptValue(keyIV, data.totp)
      } catch (e) {
        stateValue.totpSecret = ''
        decryptFailed = true
      }
    } else {
      stateValue.totpSecret = ''
    }
    // 密钥没变时保留已生成的验证码，避免父组件刷新时显示闪一下
    const previousSecret = this.state ? this.state.totpSecret : ''
    if (!stateValue.totpSecret || stateValue.totpSecret !== previousSecret) {
      stateValue.totpCode = ''
      stateValue.totpRemaining = 0
    }
    // 还有未落库的输入时保留界面上的值，避免父组件刷新把正在输入的内容顶回旧值
    if (this.pendingFieldValues) {
      Object.keys(this.pendingFieldValues).forEach(field => {
        const stateKey = field + 'Value'
        if (this.state && Object.prototype.hasOwnProperty.call(stateValue, stateKey)) {
          stateValue[stateKey] = this.state[stateKey]
        }
      })
    }
    stateValue.dataError = decryptFailed ? '部分账号数据无法解密，已隐藏原始密文以避免误用' : ''
    return stateValue
  }

  componentDidMount () {
    // 状态落地后再启动验证码计时，否则首次读取到的还是空的密钥
    this.setState(this.readAccountState(this.props.data, this.props.keyIV), this.startTotpTimer)
    window.addEventListener('keydown', this.keydownAction, true)
  }

  componentWillUnmount () {
    this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.flushPendingChanges()
    if (this.passwordBlurTimer) clearTimeout(this.passwordBlurTimer)
    if (this.randomPasswordTimer) clearTimeout(this.randomPasswordTimer)
    this.stopTotpTimer()
    window.removeEventListener('keydown', this.keydownAction, true)
  }

  startTotpTimer = () => {
    if (this.totpTimer) return
    this.totpTimer = setInterval(this.refreshTotpCode, 1000)
    this.refreshTotpCode()
  }

  stopTotpTimer = () => {
    if (this.totpTimer) clearInterval(this.totpTimer)
    this.totpTimer = null
  }

  // 每秒重算一次动态验证码，只有内容变化时才更新界面
  refreshTotpCode = () => {
    const totpSecret = this.state.totpSecret
    if (!totpSecret) {
      if (this.state.totpCode) this.setState({ totpCode: '', totpRemaining: 0 })
      return
    }
    try {
      const result = window.services.generateTotpCode({ secret: totpSecret })
      if (result.code === this.state.totpCode && result.remainingSeconds === this.state.totpRemaining) return
      this.setState({ totpCode: result.code, totpRemaining: result.remainingSeconds, totpError: '' })
    } catch (error) {
      if (this.state.totpCode) this.setState({ totpCode: '', totpRemaining: 0 })
      if (error.message !== this.state.totpError) this.setState({ totpError: error.message || '动态验证码生成失败' })
    }
  }

  UNSAFE_componentWillReceiveProps (nextProps) { // eslint-disable-line
    if (nextProps.data._id !== this.props.data._id) {
      this.flushPendingChanges()
      this.pendingFieldValues = null
      this.pendingDoc = null
      this.pendingKeyIV = null
      this.pendingBaseDoc = null
      this.handleCloseTotpEditor()
      this.stopTotpTimer()
      this.passwordEditingOriginalValue = undefined
      this.passwordHistoryRecorded = false
      this.setState({
        ...this.readAccountState(nextProps.data, nextProps.keyIV, nextProps.decryptAccountDic),
        passwordEye: false,
        randomPasswordOpen: false,
        passwordHistoryOpen: false,
        autofillSettingOpen: false,
        autofillError: ''
      }, this.startTotpTimer)
      return
    }
    this.setState(this.readAccountState(nextProps.data, nextProps.keyIV, nextProps.decryptAccountDic))
  }

  handleInputChang = field => e => {
    const value = e.target.value
    if (!this.pendingFieldValues) this.pendingBaseDoc = JSON.parse(JSON.stringify(this.props.data))
    if (field === 'password' && this.passwordEditingOriginalValue === undefined) {
      this.passwordEditingOriginalValue = this.state.passwordValue
      this.passwordHistoryRecorded = false
    }
    if (field === 'title' || field === 'username') {
      this.props.decryptAccountDic[this.props.data._id][field] = value
      const listField = document.getElementById(this.props.data._id + '_' + field)
      if (listField) {
        listField.innerText = value
        listField.title = value
      }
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
    if (!Array.isArray(doc.tags)) { doc.tags = entryTags({ ...doc, remark: doc.remark ? window.services.decryptValue(keyIV, doc.remark) : '' }); doc.tagsVersion = 1 }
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
    if (this.props.onUpdate(doc, this.pendingBaseDoc)) {
      this.pendingFieldValues = null
      this.pendingDoc = null
      this.pendingKeyIV = null
      this.pendingBaseDoc = null
      this.setState({ dataError: '' })
      return true
    } else {
      this.setState({ dataError: '修改尚未保存，请处理提示后重新编辑重试' })
      return false
    }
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
    this.markAccountUsed()
  }

  // 收藏：直接写回当前帐号文档，和编辑字段走同一套冲突重试逻辑
  handleToggleFavorite = () => {
    if (this.pendingFieldValues && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const nextFavorite = !doc.favorite
    if (nextFavorite) doc.favorite = true
    else delete doc.favorite
    if (this.props.onUpdate(doc, baseDoc)) {
      this.setState({ dataError: '' })
      return
    }
    if (nextFavorite) delete doc.favorite
    else doc.favorite = true
    this.setState({ dataError: '收藏状态保存失败' })
  }

  markAccountUsed = () => {
    if (this.pendingFieldValues && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc || !doc._id) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    doc.lastUsedAt = Date.now()
    if (!this.props.onUpdate(doc, baseDoc)) {
      if (Object.prototype.hasOwnProperty.call(baseDoc, 'lastUsedAt')) doc.lastUsedAt = baseDoc.lastUsedAt
      else delete doc.lastUsedAt
    }
  }

  handleAutofill = async (submit = false) => {
    if (!isLoginEntry(this.props.data)) return this.setState({ dataError: '仅登录账号可用于登录填充' })
    const { usernameValue, passwordValue } = this.state
    if (!usernameValue && !passwordValue) return
    const startedAt = window.performance && window.performance.now ? window.performance.now() : Date.now()
    console.info('[密码管理][自动填充点击]', {
      hasUsername: !!usernameValue,
      hasPassword: !!passwordValue
    })
    try {
      const result = await window.services.autofillCredential({
        accountId: this.props.data._id,
        submit: submit === true && this.state.advancedSubmit === true,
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
      this.markAccountUsed()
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
    if (this.pendingFieldValues && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!Array.isArray(doc.passwordHistory)) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    doc.passwordHistory = doc.passwordHistory.filter((item, index) => index !== rawIndex)
    if (!this.props.onUpdate(doc, baseDoc)) doc.passwordHistory = baseDoc.passwordHistory
    this.forceUpdate()
  }

  handleOpenTotpEditor = () => {
    this.setState({ totpOpen: true, totpInput: '', totpError: '', totpImageResult: '', totpImageBusy: false })
  }

  handleCloseTotpEditor = () => {
    this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.setState({ totpOpen: false, totpInput: '', totpError: '', totpImageResult: '', totpImageBusy: false })
  }

  handleTotpInputChange = (e) => {
    this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.setState({ totpInput: e.target.value, totpError: '', totpImageResult: '', totpImageBusy: false })
  }

  handleTotpImage = async (source) => {
    const request = this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.setState({ totpImageBusy: true, totpError: '', totpImageResult: '' })
    try {
      const input = await readTotpImage(source)
      const parsed = window.services.parseTotpInput(input)
      const algorithm = new URL(input).searchParams.get('algorithm') || 'SHA1'
      if (algorithm.toUpperCase() !== 'SHA1' || parsed.period !== 30 || parsed.digits !== 6) {
        throw new Error('此二维码使用特殊验证码参数，目前仅支持 SHA1、6 位、30 秒的验证码')
      }
      if (request !== this.totpImageRequest || !this.state.totpOpen) return
      this.setState({ totpInput: input, totpImageResult: [parsed.issuer, parsed.account].filter(Boolean).join(' · ') || '已识别验证码密钥，请点击保存' })
    } catch (error) {
      if (request === this.totpImageRequest && this.state.totpOpen) this.setState({ totpError: error.message || '二维码识别失败' })
    } finally {
      if (request === this.totpImageRequest && this.state.totpOpen) this.setState({ totpImageBusy: false })
    }
  }

  handleTotpImageFile = (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (file) this.handleTotpImage(file)
  }

  handleTotpImagePaste = (event) => {
    const items = Array.from(event.clipboardData?.items || [])
    const image = items.find(item => item.type.startsWith('image/'))
    if (!image) return
    const file = image.getAsFile()
    if (!file) return
    event.preventDefault()
    this.handleTotpImage(file)
  }

  handleTotpScreenshot = () => {
    if (typeof window.utools.screenCapture !== 'function') {
      this.setState({ totpError: '当前 uTools 不支持截图，请选择或粘贴图片' })
      return
    }
    const request = this.totpImageRequest = (this.totpImageRequest || 0) + 1
    try {
      window.utools.hideMainWindow()
      window.utools.screenCapture(image => {
        if (request !== this.totpImageRequest) return
        window.utools.showMainWindow()
        if (image && this.state.totpOpen) this.handleTotpImage(image)
      })
    } catch (error) {
      window.utools.showMainWindow()
      this.setState({ totpError: error.message || '截图失败，请选择或粘贴图片' })
    }
  }

  handleSaveTotp = () => {
    if (this.pendingFieldValues && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc) return
    let parsed = null
    try {
      parsed = window.services.parseTotpInput(this.state.totpInput)
    } catch (error) {
      return this.setState({ totpError: error.message || '动态验证码格式不正确' })
    }
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const previous = doc.totp
    doc.totp = window.services.encryptValue(this.props.keyIV, parsed.secret)
    if (!this.props.onUpdate(doc, baseDoc)) {
      if (previous) doc.totp = previous
      else delete doc.totp
      return this.setState({ totpError: '动态验证码保存失败' })
    }
    this.setState({ totpSecret: parsed.secret, totpOpen: false, totpInput: '', totpError: '', dataError: '' })
    // 立即刷新一次，避免要等一秒才看到验证码
    setTimeout(this.refreshTotpCode, 0)
  }

  handleClearTotp = () => {
    if (this.pendingFieldValues && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc || !doc.totp) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const previous = doc.totp
    delete doc.totp
    if (!this.props.onUpdate(doc, baseDoc)) {
      doc.totp = previous
      this.setState({ dataError: '清除动态验证码失败' })
      return
    }
    this.setState({ totpSecret: '', totpCode: '', totpRemaining: 0, totpError: '', dataError: '' })
  }

  handleCopyTotp = () => {
    if (!this.state.totpCode) return
    window.utools.copyText(this.state.totpCode)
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
                  <Button type='text' aria-label='复制历史密码' icon={<CopyOutlined />} onClick={() => window.utools.copyText(item.value)} />
                </Tooltip>
                <Tooltip title='删除这条历史'>
                  <Button type='text' danger aria-label='删除这条历史' icon={<DeleteOutlined />} onClick={() => this.handleDeletePasswordHistory(item.rawIndex)} />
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
    const { titleValue, usernameValue, passwordValue, linkValue, remarkValue, passwordEye, randomPasswordOpen, autofillSettingOpen, autofillCopyPassword, autofillError, dataError, totpSecret, totpCode, totpRemaining, totpError, totpOpen, totpInput } = this.state
    const passwordHistoryCount = Array.isArray(this.props.data.passwordHistory) ? this.props.data.passwordHistory.length : 0
    return (
      <div className='account-form'>
        {autofillError && <div className='account-form-error'>{autofillError}</div>}
        <div className='account-form-meta-bar'>
          <span className='account-form-meta-type'>{typeLabel(this.props.data)}</span>
          {entryTags({ ...this.props.data, remark: this.state.remarkValue }).map(tag => (
            <span key={tag} className='account-form-meta-tag'>#{tag}</span>
          ))}
        </div>
        {dataError && <div className='account-form-error'>{dataError}</div>}
        {this.renderField('标题', (
          <Input
            id='accountFormTitle'
            aria-label='标题'
            prefix={React.cloneElement(getAccountServiceIcon(titleValue), { className: 'account-form-prev-icon' })}
            onChange={this.handleInputChang('title')}
            value={titleValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title={this.props.data.favorite ? '取消收藏' : '收藏该帐号'}>
                  <Button
                    type='text'
                    aria-label={this.props.data.favorite ? '取消收藏' : '收藏该帐号'}
                    className={'account-form-favorite' + (this.props.data.favorite ? ' is-active' : '')}
                    icon={this.props.data.favorite ? <StarFilled /> : <StarOutlined />}
                    onClick={this.handleToggleFavorite}
                    onMouseDown={(e) => e.preventDefault()}
                  />
                </Tooltip>
                <span className='account-form-action-divider' />
                <Popover
                  open={autofillSettingOpen}
                  onOpenChange={this.handleAutofillSettingOpenChange}
                  placement='bottomRight'
                  trigger='click'
                  content={(
                    <div className='autofill-setting-popover'>
                      <div className='autofill-setting-title'>自动填充高级设置</div>
                      <div className='autofill-setting-row'><span>本次会话允许模拟回车提交</span><Switch checked={this.state.advancedSubmit === true} onChange={advancedSubmit => this.setState({ advancedSubmit })} /></div>
                      <div className='autofill-setting-row'>
                        <span>填充后复制密码</span>
                        <Switch size='small' checked={autofillCopyPassword} onChange={this.handleAutofillCopyPasswordChange} />
                      </div>
                      <div className='autofill-setting-desc'>关闭后会在填充完成后清空剪贴板，减少密码残留。</div>
                    </div>
                  )}
                >
                  <Tooltip title='自动填充设置'>
                    <Button type='text' aria-label='自动填充设置' icon={<SettingOutlined />} onMouseDown={(e) => e.preventDefault()} />
                  </Tooltip>
                </Popover>
              </span>
            )}
          />
        ))}
        {this.renderField('用户名', (
          <Input
            aria-label='用户名'
            prefix={<UserOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('username')}
            value={usernameValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title={'复制用户名，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+U'}>
                  <Button type='text' aria-label='复制用户名' icon={<CopyOutlined />} onClick={this.handleCopy('usernameValue')} />
                </Tooltip>
                <Tooltip title='自动填充用户名和密码'>
                  <Button type='text' aria-label='自动填充用户名和密码' icon={<LoginOutlined />} disabled={!usernameValue && !passwordValue} onClick={this.handleAutofill} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('密码', (
          <Input
            type={passwordEye ? 'text' : 'password'}
            aria-label='密码'
            prefix={<KeyOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('password')}
            onFocus={this.handlePasswordFocus}
            onBlur={this.handlePasswordBlur}
            value={passwordValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Tooltip title={'历史密码' + (passwordHistoryCount ? '（' + passwordHistoryCount + '）' : '')}>
                  <Button type='text' aria-label='历史密码' icon={<ClockCircleOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleOpenPasswordHistory} />
                </Tooltip>
                <Tooltip title={passwordEye ? '关闭明文' : '明文显示'}>
                  <Button type='text' aria-label={passwordEye ? '关闭明文' : '明文显示'} icon={passwordEye ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={this.handlePasswordVisible} />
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
                    <Button type='text' aria-label='生成随机密码' icon={<ReloadOutlined />} onClick={this.handleShowRandomPassword} />
                  </Tooltip>
                </Popover>
                <Tooltip title={'复制密码，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+P'}>
                  <Button type='text' aria-label='复制密码' icon={<CopyOutlined />} onClick={this.handleCopy('passwordValue')} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('动态验证码', (
          totpSecret
            ? (
              <div className='account-form-totp'>
                <span className='account-form-totp-code'>{totpCode ? totpCode.replace(/(.{3})(?=.)/g, '$1 ') : '——— ———'}</span>
                <span className='account-form-totp-timer' title='剩余有效时间'>{totpRemaining}s</span>
                <span className='account-form-suffix-actions'>
                  <Tooltip title='复制验证码'>
                    <Button type='text' aria-label='复制验证码' icon={<CopyOutlined />} disabled={!totpCode} onClick={this.handleCopyTotp} />
                  </Tooltip>
                  <Tooltip title='更换密钥'>
                    <Button type='text' aria-label='更换密钥' icon={<SettingOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleOpenTotpEditor} />
                  </Tooltip>
                  <Tooltip title='清除动态验证码'>
                    <Button type='text' danger aria-label='清除动态验证码' icon={<DeleteOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleClearTotp} />
                  </Tooltip>
                </span>
              </div>
              )
            : (
              <Button block icon={<KeyOutlined />} onClick={this.handleOpenTotpEditor} className='account-form-totp-add'>添加动态验证码</Button>
              )
        ))}
        {totpError && !totpOpen && <div className='account-form-error'>{totpError}</div>}
        {this.renderField('链接', (
          <Input
            aria-label='链接'
            prefix={<LinkOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('link')}
            value={linkValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                {this.state.advancedSubmit === true && <Tooltip title='填充后模拟回车提交'><Button type='text' aria-label='填充后模拟回车提交' icon={<SendOutlined />} onClick={() => this.handleAutofill(true)} /></Tooltip>}
                <Tooltip title='复制链接'>
                  <Button type='text' aria-label='复制链接' icon={<CopyOutlined />} onClick={this.handleCopy('linkValue')} />
                </Tooltip>
                <Tooltip title='在默认浏览器中打开'>
                  <Button type='text' aria-label='在默认浏览器中打开' icon={<ExportOutlined />} onClick={this.handleOpenLink} />
                </Tooltip>
              </span>
            )}
          />
        ))}
        {this.renderField('说明', (
          <Input.TextArea
            aria-label='说明'
            rows={5}
            value={remarkValue}
            onChange={this.handleInputChang('remark')}
            className='account-form-remark'
          />
        ), 'account-form-remark-wrap')}
        {this.renderPasswordHistory()}
        <Modal
          open={totpOpen}
          title={totpSecret ? '更换动态验证码密钥' : '添加动态验证码'}
          okText='保存'
          cancelText='取消'
          width={440}
          centered
          okButtonProps={{ disabled: this.state.totpImageBusy || !totpInput.trim() }}
          onCancel={this.handleCloseTotpEditor}
          onOk={this.handleSaveTotp}
        >
          <div className='account-form-totp-editor' onPaste={this.handleTotpImagePaste}>
            <div>截取或选择网站的两步验证二维码，也可在此粘贴图片、密钥或 otpauth:// 链接。图片仅在本机识别。</div>
            <div className='account-form-totp-image-actions'>
              <Button icon={<ScissorOutlined />} disabled={this.state.totpImageBusy} onClick={this.handleTotpScreenshot}>截图识别</Button>
              <Button icon={<PictureOutlined />} loading={this.state.totpImageBusy} onClick={() => this.totpImageFileInput.click()}>选择图片</Button>
              <input ref={node => { this.totpImageFileInput = node }} type='file' accept='image/png,image/jpeg,image/webp,image/bmp' hidden onChange={this.handleTotpImageFile} />
            </div>
            <Input.Password
              autoFocus
              aria-label='动态验证码密钥'
              value={totpInput}
              onChange={this.handleTotpInputChange}
              placeholder='例如 JBSWY3DPEHPK3PXP 或 otpauth://totp/...'
            />
            {this.state.totpImageResult && <div role='status'>已识别：{this.state.totpImageResult}</div>}
            {totpError && <div className='account-form-error'>{totpError}</div>}
          </div>
        </Modal>
      </div>
    )
  }
}
