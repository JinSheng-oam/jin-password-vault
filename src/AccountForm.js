import { entryTags, normalizeTags } from '../public/entry-tags'
import { entryType, isLoginEntry, normalizeTotpConfig, typeLabel } from '../public/entry-policy'
import React from 'react'
import { Button, Checkbox, Input, InputNumber, Modal, Popconfirm, Popover, Select, Switch } from 'antd'
import {
  BankOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  CreditCardOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  ExportOutlined,
  FileTextOutlined,
  HomeOutlined,
  IdcardOutlined,
  KeyOutlined,
  LinkOutlined,
  LoginOutlined,
  MailOutlined,
  PhoneOutlined,
  PictureOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  ScissorOutlined,
  SendOutlined,
  SettingOutlined,
  StarFilled,
  StarOutlined,
  TagsOutlined,
  UserOutlined
} from '@ant-design/icons'
import RandomPassword from './RandomPassword'
import { readTotpImage } from './totpImage'
import { getAccountServiceIcon } from './AccountItem'
import {
  ENTRY_TYPE_OPTIONS,
  MATCH_MODE_OPTIONS,
  PASSKEY_ALGORITHM_LABELS,
  TEXT_INPUT_FIELDS,
  TOTP_ALGORITHM_OPTIONS,
  applyAccountDocChanges,
  buildEntrySubtitle,
  canSwitchEntryType,
  collectVaultTags,
  formatCardLast4,
  readAccountFormData
} from './accountEntryFields'

const DEFAULT_TOTP_CONFIG = { algorithm: 'SHA1', digits: 6, period: 30 }
const ENTRY_TYPE_ICONS = {
  login: <LoginOutlined />,
  card: <CreditCardOutlined />,
  note: <FileTextOutlined />,
  identity: <IdcardOutlined />
}

export default class AccountForm extends React.Component {
  isMacOs = window.utools.isMacOs()

  constructor (props) {
    super(props)
    const initialFields = {}
    TEXT_INPUT_FIELDS.forEach((field) => { initialFields[field + 'Value'] = '' })
    this.state = {
      ...initialFields,
      templateType: 'login',
      passwordEye: false,
      cardNumberEye: false,
      cvvEye: false,
      pinEye: false,
      idNumberEye: false,
      revealedCustomFields: {},
      randomPasswordOpen: false,
      passwordHistoryOpen: false,
      autofillSettingOpen: false,
      autofillCopyPassword: window.localStorage.getItem('autofill.copyPasswordAfter') !== '0',
      autofillError: '',
      totpSecret: '',
      totpConfig: { ...DEFAULT_TOTP_CONFIG },
      totpCode: '',
      totpRemaining: 0,
      totpError: '',
      totpOpen: false,
      totpInput: '',
      totpDraftConfig: { ...DEFAULT_TOTP_CONFIG },
      totpImageBusy: false,
      totpImageResult: '',
      uris: [],
      customFields: [],
      tags: [],
      passkeys: [],
      dataError: ''
    }
  }

  keydownAction = (e) => {
    if ((e.code === 'KeyU' || e.code === 'KeyP') && (this.isMacOs ? e.metaKey : e.ctrlKey)) {
      if (!isLoginEntry(this.props.data)) return
      const target = e.code === 'KeyU' ? 'usernameValue' : 'passwordValue'
      if (!this.state[target]) return
      e.preventDefault()
      e.stopPropagation()
      window.utools.hideMainWindow()
      this.handleCopy(target)()
    }
    if ((e.code === 'ArrowUp' || e.code === 'ArrowDown') && (e.keyCode === 229 || e.target.nodeName === 'TEXTAREA')) {
      e.stopPropagation()
    }
  }

  readAccountState = (data, keyIV, decryptAccountDic = this.props.decryptAccountDic, preserveEmptyDrafts = false) => {
    const read = readAccountFormData(data, keyIV, decryptAccountDic)
    const stateValue = {
      ...read,
      templateType: entryType(data) || 'login',
      dataError: read.decryptFailed ? '部分账号数据无法解密，已隐藏原始密文以避免误用' : ''
    }
    delete stateValue.decryptFailed

    // 密钥与参数没变时保留已生成的验证码，避免父组件刷新时显示闪一下
    const previousSecret = this.state ? this.state.totpSecret : ''
    const previousConfig = this.state ? this.state.totpConfig : null
    const sameTotpConfig =
      previousConfig &&
      previousConfig.algorithm === read.totpConfig.algorithm &&
      previousConfig.digits === read.totpConfig.digits &&
      previousConfig.period === read.totpConfig.period
    if (!read.totpSecret || read.totpSecret !== previousSecret || !sameTotpConfig) {
      stateValue.totpCode = ''
      stateValue.totpRemaining = 0
    }

    // 还有未落库的输入时保留界面上的值，避免父组件刷新把正在输入的内容顶回旧值
    if (this.pendingFieldValues) {
      Object.keys(this.pendingFieldValues).forEach((field) => {
        const stateKey = field + 'Value'
        if (this.state && Object.prototype.hasOwnProperty.call(stateValue, stateKey)) {
          stateValue[stateKey] = this.state[stateKey]
        }
      })
    }
    if (this.pendingStructChanges) {
      ;['templateType', 'uris', 'customFields', 'tags'].forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(this.pendingStructChanges, key) && this.state) {
          stateValue[key] = this.state[key]
        }
      })
    } else if (preserveEmptyDrafts && this.state) {
      const draftUris = (this.state.uris || []).filter((item) => !String(item?.uri || '').trim())
      if (draftUris.length > 0) stateValue.uris = [...stateValue.uris, ...draftUris]
      const draftCustomFields = (this.state.customFields || []).filter((item) => !String(item?.name || '').trim() && !String(item?.value || ''))
      if (draftCustomFields.length > 0) stateValue.customFields = [...stateValue.customFields, ...draftCustomFields]
    }
    return stateValue
  }

  componentDidMount () {
    // 状态落地后再启动验证码计时，否则首次读取到的还是空的密钥
    this.renderedDocRef = this.props.data
    this.renderedDocRev = this.props.data?._rev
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

  // 每秒仅更新剩余秒数，周期变化或密钥变更时才调用原生/服务重算动态码
  refreshTotpCode = () => {
    const { totpSecret, totpConfig } = this.state
    if (!totpSecret || !isLoginEntry(this.props.data)) {
      this._totpCacheKey = ''
      this._totpCacheSlot = -1
      if (this.state.totpCode) this.setState({ totpCode: '', totpRemaining: 0 })
      return
    }
    try {
      const cfg = normalizeTotpConfig(totpConfig)
      const period = cfg.period || 30
      const nowSec = Math.floor(Date.now() / 1000)
      const slot = Math.floor(nowSec / period)
      const remaining = period - (nowSec % period)
      const cacheKey = `${totpSecret}|${cfg.algorithm}|${cfg.digits}|${period}`
      if (this._totpCacheKey === cacheKey && this._totpCacheSlot === slot && this.state.totpCode) {
        if (this.state.totpRemaining !== remaining) this.setState({ totpRemaining: remaining })
        return
      }
      const result = window.services.generateTotpCode({
        secret: totpSecret,
        algorithm: cfg.algorithm,
        digits: cfg.digits,
        period
      })
      this._totpCacheKey = cacheKey
      this._totpCacheSlot = slot
      if (result.code === this.state.totpCode && result.remainingSeconds === this.state.totpRemaining) return
      this.setState({ totpCode: result.code, totpRemaining: result.remainingSeconds, totpError: '' })
    } catch (error) {
      this._totpCacheKey = ''
      this._totpCacheSlot = -1
      if (this.state.totpCode) this.setState({ totpCode: '', totpRemaining: 0 })
      if (error.message !== this.state.totpError) this.setState({ totpError: error.message || '动态验证码生成失败' })
    }
  }

  UNSAFE_componentWillReceiveProps (nextProps) { // eslint-disable-line
    if (nextProps.data._id !== this.props.data._id) {
      this.flushPendingChanges()
      this.pendingFieldValues = null
      this.pendingStructChanges = null
      this.pendingDoc = null
      this.pendingKeyIV = null
      this.pendingBaseDoc = null
      this.renderedDocRef = nextProps.data
      this.renderedDocRev = nextProps.data._rev
      this.handleCloseTotpEditor()
      this.stopTotpTimer()
      this.passwordEditingOriginalValue = undefined
      this.passwordHistoryRecorded = false
      this.setState({
        ...this.readAccountState(nextProps.data, nextProps.keyIV, nextProps.decryptAccountDic),
        passwordEye: false,
        cardNumberEye: false,
        cvvEye: false,
        pinEye: false,
        idNumberEye: false,
        revealedCustomFields: {},
        randomPasswordOpen: false,
        passwordHistoryOpen: false,
        autofillSettingOpen: false,
        autofillError: ''
      }, this.startTotpTimer)
      return
    }
    if (this.renderedDocRef === nextProps.data && this.renderedDocRev === nextProps.data._rev && !this.pendingFieldValues && !this.pendingStructChanges) {
      return
    }
    this.renderedDocRef = nextProps.data
    this.renderedDocRev = nextProps.data._rev
    this.setState(this.readAccountState(nextProps.data, nextProps.keyIV, nextProps.decryptAccountDic, true))
  }

  updateListSummaryPreview = (field, value) => {
    const id = this.props.data?._id
    const cached = id && this.props.decryptAccountDic?.[id]
    if (!cached) return
    if (field === 'title') {
      cached.title = value
      const titleNode = document.getElementById(id + '_title')
      if (titleNode) {
        titleNode.innerText = value
        titleNode.title = value
      }
      return
    }
    if (field === 'number') {
      cached.cardLast4 = formatCardLast4(value)
    } else if (['username', 'link', 'cardholder', 'fullName', 'phone', 'email'].includes(field)) {
      cached[field] = value
    } else {
      return
    }
    const subtitle = buildEntrySubtitle({
      templateType: entryType(this.props.data),
      username: cached.username,
      cardholder: cached.cardholder,
      cardLast4: cached.cardLast4,
      fullName: cached.fullName,
      phone: cached.phone,
      email: cached.email
    })
    cached.subtitle = subtitle
    const listField = document.getElementById(id + '_username')
    if (listField) {
      listField.innerText = subtitle
      listField.title = subtitle
    }
  }

  ensurePendingContext = () => {
    if (!this.pendingFieldValues && !this.pendingStructChanges) {
      this.pendingBaseDoc = JSON.parse(JSON.stringify(this.props.data))
    }
    this.pendingDoc = this.props.data
    this.pendingKeyIV = this.props.keyIV
  }

  schedulePendingFlush = () => {
    if (this.inputDelayTimer) clearTimeout(this.inputDelayTimer)
    this.inputDelayTimer = setTimeout(() => {
      this.flushPendingChanges()
    }, 300)
  }

  handleInputChang = field => e => {
    const value = e.target.value
    this.ensurePendingContext()
    if (field === 'password' && this.passwordEditingOriginalValue === undefined) {
      this.passwordEditingOriginalValue = this.state.passwordValue
      this.passwordHistoryRecorded = false
    }
    this.updateListSummaryPreview(field, value)
    const stateValue = {}
    stateValue[field + 'Value'] = value
    this.pendingFieldValues = { ...(this.pendingFieldValues || {}), [field]: value }
    this.setState(stateValue)
    this.schedulePendingFlush()
  }

  queueStructChange = (key, value, immediate = false, deferFlush = false) => {
    this.ensurePendingContext()
    this.pendingStructChanges = { ...(this.pendingStructChanges || {}), [key]: value }
    this.setState({ [key]: value }, () => {
      if (deferFlush && !this.pendingFieldValues) return
      if (immediate) this.flushPendingChanges()
      else this.schedulePendingFlush()
    })
  }

  flushPendingChanges = () => {
    if (this.inputDelayTimer) {
      clearTimeout(this.inputDelayTimer)
      this.inputDelayTimer = null
    }
    const fieldChanges = this.pendingFieldValues
    const structChanges = this.pendingStructChanges
    const doc = this.pendingDoc
    const keyIV = this.pendingKeyIV
    if ((!fieldChanges && !structChanges) || !doc || !keyIV) return
    if (fieldChanges && Object.prototype.hasOwnProperty.call(fieldChanges, 'password')) {
      this.appendPasswordHistory(doc, fieldChanges.password)
    }
    try {
      applyAccountDocChanges(
        doc,
        { fieldChanges, structChanges },
        keyIV,
        window.services.encryptValue
      )
    } catch (error) {
      this.setState({ dataError: error.message || '字段内容格式无效，未保存' })
      return false
    }
    if (this.props.onUpdate(doc, this.pendingBaseDoc, { notifyOnSuccess: false })) {
      this.pendingFieldValues = null
      this.pendingStructChanges = null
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

  handleCopyText = (text) => () => {
    if (!text) return
    window.utools.copyText(text)
    this.markAccountUsed()
  }

  handleTemplateTypeChange = (nextType) => {
    const doc = this.props.data
    if (!doc) return
    const activeType = this.state.templateType || entryType(doc) || 'login'
    if (activeType === nextType) return
    if (!canSwitchEntryType(doc, this.pendingFieldValues, this.pendingStructChanges)) {
      this.setState({ dataError: '已有特定字段内容的条目不支持切换类型' })
      return
    }
    // 仅在草稿间切换条目类型时不立刻写库，避免同步快照/落盘造成切换卡顿；输入内容或切走时统一落盘
    this.queueStructChange('templateType', nextType, false, true)
  }

  // 收藏：直接写回当前帐号文档，和编辑字段走同一套冲突重试逻辑
  handleToggleFavorite = () => {
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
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
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc || !doc._id) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    doc.lastUsedAt = Date.now()
    if (!this.props.onUpdate(doc, baseDoc, { notifyOnSuccess: false })) {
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
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!Array.isArray(doc.passwordHistory)) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    doc.passwordHistory = doc.passwordHistory.filter((item, index) => index !== rawIndex)
    if (!this.props.onUpdate(doc, baseDoc)) doc.passwordHistory = baseDoc.passwordHistory
    this.forceUpdate()
  }

  handleOpenTotpEditor = () => {
    this.setState({
      totpOpen: true,
      totpInput: '',
      totpDraftConfig: normalizeTotpConfig(this.state.totpConfig),
      totpError: '',
      totpImageResult: '',
      totpImageBusy: false
    })
  }

  handleCloseTotpEditor = () => {
    this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.setState({ totpOpen: false, totpInput: '', totpError: '', totpImageResult: '', totpImageBusy: false })
  }

  handleTotpInputChange = (e) => {
    const nextInput = e.target.value
    this.totpImageRequest = (this.totpImageRequest || 0) + 1
    const patch = { totpInput: nextInput, totpError: '', totpImageResult: '', totpImageBusy: false }
    if (/^otpauth:\/\//i.test(nextInput.trim())) {
      try {
        const parsed = window.services.parseTotpInput(nextInput)
        patch.totpDraftConfig = normalizeTotpConfig(parsed)
      } catch (error) {}
    }
    this.setState(patch)
  }

  handleTotpImage = async (source) => {
    const request = this.totpImageRequest = (this.totpImageRequest || 0) + 1
    this.setState({ totpImageBusy: true, totpError: '', totpImageResult: '' })
    try {
      const input = await readTotpImage(source)
      const parsed = window.services.parseTotpInput(input)
      if (request !== this.totpImageRequest || !this.state.totpOpen) return
      this.setState({
        totpInput: input,
        totpDraftConfig: normalizeTotpConfig(parsed),
        totpImageResult: [parsed.issuer, parsed.account].filter(Boolean).join(' · ') || '已识别验证码密钥，请点击保存'
      })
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
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc) return
    let parsed = null
    try {
      parsed = window.services.parseTotpInput(this.state.totpInput)
    } catch (error) {
      return this.setState({ totpError: error.message || '动态验证码格式不正确' })
    }
    const nextConfig = normalizeTotpConfig(this.state.totpDraftConfig)
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const previousTotp = doc.totp
    const previousConfig = doc.totpConfig
    doc.totp = window.services.encryptValue(this.props.keyIV, parsed.secret)
    doc.totpConfig = nextConfig
    doc.updateAt = Date.now()
    if (!this.props.onUpdate(doc, baseDoc)) {
      if (previousTotp) doc.totp = previousTotp
      else delete doc.totp
      if (previousConfig) doc.totpConfig = previousConfig
      else delete doc.totpConfig
      return this.setState({ totpError: '动态验证码保存失败' })
    }
    this.setState({ totpSecret: parsed.secret, totpConfig: nextConfig, totpOpen: false, totpInput: '', totpError: '', dataError: '' })
    setTimeout(this.refreshTotpCode, 0)
  }

  handleClearTotp = () => {
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc || !doc.totp) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const previous = doc.totp
    const previousConfig = doc.totpConfig
    delete doc.totp
    delete doc.totpConfig
    doc.updateAt = Date.now()
    if (!this.props.onUpdate(doc, baseDoc)) {
      doc.totp = previous
      if (previousConfig) doc.totpConfig = previousConfig
      this.setState({ dataError: '清除动态验证码失败' })
      return
    }
    this.setState({ totpSecret: '', totpConfig: { ...DEFAULT_TOTP_CONFIG }, totpCode: '', totpRemaining: 0, totpError: '', dataError: '' })
  }

  handleCopyTotp = () => {
    if (!this.state.totpCode) return
    window.utools.copyText(this.state.totpCode)
  }

  handleAddUri = () => {
    const next = [...this.state.uris, { uri: '', match: 'domain' }]
    this.setState({ uris: next })
  }

  handleUpdateUri = (index, patch, immediate = false) => {
    const next = this.state.uris.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    const hasContent = next.some((row) => String(row?.uri || '').trim())
    const rowHasContent = Boolean(String(next[index]?.uri || '').trim())
    this.queueStructChange('uris', next, immediate && rowHasContent, !(immediate && hasContent) && !rowHasContent)
  }

  clearPendingStructKey = (key) => {
    if (!this.pendingStructChanges || !Object.prototype.hasOwnProperty.call(this.pendingStructChanges, key)) return
    const rest = { ...this.pendingStructChanges }
    delete rest[key]
    this.pendingStructChanges = Object.keys(rest).length > 0 ? rest : null
    if (!this.pendingFieldValues && !this.pendingStructChanges) {
      this.pendingDoc = null
      this.pendingKeyIV = null
      this.pendingBaseDoc = null
    }
  }

  handleRemoveUri = (index) => {
    const next = this.state.uris.filter((_, idx) => idx !== index)
    const hadPersisted = Array.isArray(this.props.data?.uris) && this.props.data.uris.length > 0
    if (!hadPersisted && !next.some((row) => String(row?.uri || '').trim())) {
      this.clearPendingStructKey('uris')
      this.setState({ uris: next })
      return
    }
    this.queueStructChange('uris', next, true)
  }

  handleAddCustomField = () => {
    const next = [...this.state.customFields, { name: '', value: '', hidden: false }]
    this.setState({ customFields: next })
  }

  handleUpdateCustomField = (index, patch, immediate = false) => {
    const next = this.state.customFields.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    const row = next[index] || {}
    const rowHasContent = Boolean(String(row.name || '').trim() || String(row.value || ''))
    const hasContent = next.some((item) => String(item?.name || '').trim() || String(item?.value || ''))
    this.queueStructChange('customFields', next, immediate && rowHasContent, !(immediate && hasContent) && !rowHasContent)
  }

  handleRemoveCustomField = (index) => {
    const next = this.state.customFields.filter((_, idx) => idx !== index)
    const hadPersisted = Array.isArray(this.props.data?.customFields) && this.props.data.customFields.length > 0
    if (!hadPersisted && !next.some((row) => String(row?.name || '').trim() || String(row?.value || ''))) {
      this.clearPendingStructKey('customFields')
      this.setState({ customFields: next })
      return
    }
    this.queueStructChange('customFields', next, true)
  }

  handleToggleCustomFieldEye = (index) => {
    this.setState((prev) => ({
      revealedCustomFields: {
        ...prev.revealedCustomFields,
        [index]: !prev.revealedCustomFields[index]
      }
    }))
  }

  handleTagsChange = (nextTags) => {
    this.queueStructChange('tags', normalizeTags(nextTags), true)
  }

  handleDeletePasskey = (passkeyId) => {
    if ((this.pendingFieldValues || this.pendingStructChanges) && this.flushPendingChanges() === false) return
    const doc = this.props.data
    if (!doc || !Array.isArray(doc.passkeys)) return
    const baseDoc = JSON.parse(JSON.stringify(doc))
    const previousPasskeys = doc.passkeys
    const remaining = doc.passkeys.filter((item) => item.id !== passkeyId)
    if (remaining.length > 0) doc.passkeys = remaining
    else delete doc.passkeys
    doc.updateAt = Date.now()
    if (!this.props.onUpdate(doc, baseDoc)) {
      doc.passkeys = previousPasskeys
      this.setState({ dataError: '删除通行密钥失败' })
      return
    }
    this.setState((prev) => ({
      passkeys: prev.passkeys.filter((item) => item.id !== passkeyId),
      dataError: ''
    }))
  }

  getVaultTagOptions = () => {
    const dic = this.props.decryptAccountDic
    if (this.cachedTagsDic !== dic) {
      this.cachedTagsDic = dic
      this.cachedTagOptions = collectVaultTags(dic).map((tag) => ({ value: tag, label: '#' + tag }))
    }
    return this.cachedTagOptions || []
  }

  renderPasswordHistory () {
    if (!this.state.passwordHistoryOpen) return null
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
                <Button type='text' aria-label='复制历史密码' title='复制历史密码' icon={<CopyOutlined />} onClick={() => window.utools.copyText(item.value)} />
                <Button type='text' danger aria-label='删除这条历史' title='删除这条历史' icon={<DeleteOutlined />} onClick={() => this.handleDeletePasswordHistory(item.rawIndex)} />
              </div>
            </div>
          )) : <div className='password-history-empty'>暂无历史密码</div>}
        </div>
      </Modal>
    )
  }

  renderField (label, input, fieldClassName = '', extraAction = null) {
    return (
      <div className={fieldClassName}>
        <div className='account-form-label-row'>
          <div className='account-form-field-label'>{label}</div>
          {extraAction}
        </div>
        {input}
      </div>
    )
  }

  renderCopySuffix (field, label) {
    return (
      <span className='account-form-suffix-actions'>
        <Button type='text' aria-label={'复制' + label} title={'复制' + label} icon={<CopyOutlined />} onClick={this.handleCopy(field + 'Value')} />
      </span>
    )
  }

  renderSecretInput ({ field, label, eyeKey, icon, placeholder }) {
    const visible = this.state[eyeKey]
    return this.renderField(label, (
      <Input
        type={visible ? 'text' : 'password'}
        aria-label={label}
        prefix={icon ? React.cloneElement(icon, { className: 'account-form-prev-icon' }) : null}
        placeholder={placeholder}
        onChange={this.handleInputChang(field)}
        value={this.state[field + 'Value']}
        suffix={(
          <span className='account-form-suffix-actions'>
            <Button
              type='text'
              aria-label={(visible ? '隐藏' : '显示') + label}
              title={visible ? '隐藏内容' : '显示明文'}
              icon={visible ? <EyeInvisibleOutlined /> : <EyeOutlined />}
              onClick={() => this.setState({ [eyeKey]: !visible })}
            />
            <Button type='text' aria-label={'复制' + label} title={'复制' + label} icon={<CopyOutlined />} onClick={this.handleCopy(field + 'Value')} />
          </span>
        )}
      />
    ))
  }

  renderLoginFields () {
    const {
      usernameValue,
      passwordValue,
      linkValue,
      passwordEye,
      randomPasswordOpen,
      totpSecret,
      totpConfig,
      totpCode,
      totpRemaining,
      totpError,
      totpOpen,
      uris,
      passkeys
    } = this.state
    const passwordHistoryCount = Array.isArray(this.props.data.passwordHistory) ? this.props.data.passwordHistory.length : 0
    const normalizedTotpCfg = normalizeTotpConfig(totpConfig)
    const nonDefaultTotp =
      normalizedTotpCfg.algorithm !== 'SHA1' ||
      normalizedTotpCfg.digits !== 6 ||
      normalizedTotpCfg.period !== 30

    return (
      <>
        {this.renderField('用户名', (
          <Input
            aria-label='用户名'
            prefix={<UserOutlined className='account-form-prev-icon' />}
            onChange={this.handleInputChang('username')}
            value={usernameValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Button type='text' aria-label='复制用户名' title={'复制用户名，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+U'} icon={<CopyOutlined />} onClick={this.handleCopy('usernameValue')} />
                <Button type='text' aria-label='自动填充用户名和密码' title='自动填充用户名和密码' icon={<LoginOutlined />} disabled={!usernameValue && !passwordValue} onClick={this.handleAutofill} />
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
                <Button type='text' aria-label='历史密码' title={'历史密码' + (passwordHistoryCount ? '（' + passwordHistoryCount + '）' : '')} icon={<ClockCircleOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleOpenPasswordHistory} />
                <Button type='text' aria-label={passwordEye ? '关闭明文' : '明文显示'} title={passwordEye ? '关闭明文' : '明文显示'} icon={passwordEye ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={this.handlePasswordVisible} />
                <Popover
                  open={randomPasswordOpen}
                  onOpenChange={(open) => { if (!open) this.handleCloseRandomPassword() }}
                  placement='bottomRight'
                  content={randomPasswordOpen ? (
                    <div className='random-password-popover'>
                      <RandomPassword from='accountform' ref={c => { this.randomPasswordRef = c }} />
                      <div className='random-password-popover-footer'>
                        <Button type='primary' icon={<SendOutlined />} onClick={this.handleOkRandomPassword}>使用该密码</Button>
                      </div>
                    </div>
                  ) : null}
                  trigger='click'
                >
                  <Button type='text' aria-label='生成随机密码' title='生成随机密码' icon={<ReloadOutlined />} onClick={this.handleShowRandomPassword} />
                </Popover>
                <Button type='text' aria-label='复制密码' title={'复制密码，快捷键 ' + (this.isMacOs ? 'Command' : 'Ctrl') + '+P'} icon={<CopyOutlined />} onClick={this.handleCopy('passwordValue')} />
              </span>
            )}
          />
        ))}
        {this.renderField('动态验证码', (
          totpSecret
            ? (
              <div className='account-form-totp'>
                <span className='account-form-totp-code'>{totpCode ? totpCode.replace(/(.{3})(?=.)/g, '$1 ') : '——— ———'}</span>
                {nonDefaultTotp && (
                  <span className='account-form-totp-badge'>{normalizedTotpCfg.algorithm} · {normalizedTotpCfg.digits}位 · {normalizedTotpCfg.period}s</span>
                )}
                <span className='account-form-totp-timer' title='剩余有效时间'>{totpRemaining}s</span>
                <span className='account-form-suffix-actions'>
                  <Button type='text' aria-label='复制验证码' title='复制验证码' icon={<CopyOutlined />} disabled={!totpCode} onClick={this.handleCopyTotp} />
                  <Button type='text' aria-label='更换密钥或参数' title='更换密钥或参数' icon={<SettingOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleOpenTotpEditor} />
                  <Button type='text' danger aria-label='清除动态验证码' title='清除动态验证码' icon={<DeleteOutlined />} onMouseDown={(e) => e.preventDefault()} onClick={this.handleClearTotp} />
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
                {this.state.advancedSubmit === true && <Button type='text' aria-label='填充后模拟回车提交' title='填充后模拟回车提交' icon={<SendOutlined />} onClick={() => this.handleAutofill(true)} />}
                <Button type='text' aria-label='复制链接' title='复制链接' icon={<CopyOutlined />} onClick={this.handleCopy('linkValue')} />
                <Button type='text' aria-label='在默认浏览器中打开' title='在默认浏览器中打开' icon={<ExportOutlined />} onClick={this.handleOpenLink} />
              </span>
            )}
          />
        ))}
        {this.renderField('附加网址规则', (
          <div className='account-form-list'>
            {uris.map((item, index) => (
              <div key={index} className='account-form-list-row'>
                <Input
                  aria-label={'附加网址 ' + (index + 1)}
                  value={item.uri || ''}
                  placeholder='https://example.com'
                  onChange={(event) => this.handleUpdateUri(index, { uri: event.target.value })}
                />
                <Select
                  aria-label={'网址匹配规则 ' + (index + 1)}
                  value={item.match || 'domain'}
                  className='account-form-match-select'
                  options={MATCH_MODE_OPTIONS}
                  onChange={(match) => this.handleUpdateUri(index, { match }, true)}
                />
                <Button type='text' danger aria-label={'删除附加网址 ' + (index + 1)} title='删除该网址规则' icon={<DeleteOutlined />} onClick={() => this.handleRemoveUri(index)} />
              </div>
            ))}
            <Button block size='small' icon={<PlusOutlined />} className='account-form-add-row' onClick={this.handleAddUri}>
              添加网址规则
            </Button>
          </div>
        ))}
        {passkeys.length > 0 && this.renderField(`通行密钥（${passkeys.length}）`, (
          <div className='account-form-list'>
            {passkeys.map((item) => {
              const titleText = item.rpName || item.rpId || '未命名通行密钥'
              const algLabel = PASSKEY_ALGORITHM_LABELS[String(item.algorithm)] || 'FIDO2'
              const timeText = item.lastUsedAt
                ? '上次使用 ' + new Date(item.lastUsedAt).toLocaleString('zh-CN')
                : (item.createdAt ? '创建于 ' + new Date(item.createdAt).toLocaleString('zh-CN') : '')
              return (
                <div key={item.id} className='account-form-passkey-card'>
                  <div className='account-form-passkey-main'>
                    <div className='account-form-passkey-title'>
                      <SafetyCertificateOutlined className='account-form-prev-icon' />
                      <span>{titleText}</span>
                      {item.rpName && item.rpId && item.rpName !== item.rpId && (
                        <span className='account-form-passkey-rpid'>{item.rpId}</span>
                      )}
                    </div>
                    <div className='account-form-passkey-sub'>
                      {[item.userName || item.userDisplayName || item.rpId, algLabel, `使用 ${item.signCount || 0} 次`, timeText].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <Popconfirm
                    title='确认删除这条通行密钥？删除后将无法再用它登录对应网站。'
                    okText='删除'
                    cancelText='取消'
                    okButtonProps={{ danger: true }}
                    onConfirm={() => this.handleDeletePasskey(item.id)}
                  >
                    <Button type='text' danger aria-label={'删除通行密钥 ' + titleText} icon={<DeleteOutlined />} />
                  </Popconfirm>
                </div>
              )
            })}
          </div>
        ))}
      </>
    )
  }

  renderCardFields () {
    const { cardholderValue, expMonthValue, expYearValue } = this.state
    const expiryCombined = [expMonthValue, expYearValue].filter(Boolean).join('/')
    return (
      <>
        {this.renderField('持卡人', (
          <Input
            aria-label='持卡人'
            prefix={<BankOutlined className='account-form-prev-icon' />}
            placeholder='持卡人姓名'
            onChange={this.handleInputChang('cardholder')}
            value={cardholderValue}
            suffix={this.renderCopySuffix('cardholder', '持卡人')}
          />
        ))}
        {this.renderSecretInput({
          field: 'number',
          label: '卡号',
          eyeKey: 'cardNumberEye',
          icon: <CreditCardOutlined />,
          placeholder: '银行卡或信用卡号'
        })}
        {this.renderField('有效期', (
          <div className='account-form-row-2'>
            <Input
              aria-label='有效期月份'
              prefix={<CalendarOutlined className='account-form-prev-icon' />}
              placeholder='月 (MM)'
              onChange={this.handleInputChang('expMonth')}
              value={expMonthValue}
            />
            <Input
              aria-label='有效期年份'
              placeholder='年 (YYYY)'
              onChange={this.handleInputChang('expYear')}
              value={expYearValue}
              suffix={(
                <span className='account-form-suffix-actions'>
                  <Button type='text' aria-label='复制有效期' title='复制有效期' icon={<CopyOutlined />} disabled={!expiryCombined} onClick={this.handleCopyText(expiryCombined)} />
                </span>
              )}
            />
          </div>
        ))}
        <div className='account-form-row-2'>
          {this.renderSecretInput({
            field: 'cvv',
            label: '安全码 (CVV)',
            eyeKey: 'cvvEye',
            icon: <KeyOutlined />,
            placeholder: 'CVV'
          })}
          {this.renderSecretInput({
            field: 'pin',
            label: '交易密码 / PIN',
            eyeKey: 'pinEye',
            icon: <KeyOutlined />,
            placeholder: 'PIN'
          })}
        </div>
      </>
    )
  }

  renderNoteFields () {
    const { contentValue } = this.state
    return this.renderField(
      '笔记正文',
      (
        <Input.TextArea
          aria-label='笔记正文'
          rows={7}
          placeholder='填写恢复短语、软件序列号或其他保密文本'
          value={contentValue}
          onChange={this.handleInputChang('content')}
          className='account-form-note-area'
        />
      ),
      '',
      (
        <Button type='text' size='small' icon={<CopyOutlined />} disabled={!contentValue} onClick={this.handleCopy('contentValue')}>
          复制正文
        </Button>
      )
    )
  }

  renderIdentityFields () {
    const { fullNameValue, phoneValue, emailValue, addressValue } = this.state
    return (
      <>
        {this.renderField('姓名', (
          <Input
            aria-label='姓名'
            prefix={<UserOutlined className='account-form-prev-icon' />}
            placeholder='真实姓名'
            onChange={this.handleInputChang('fullName')}
            value={fullNameValue}
            suffix={this.renderCopySuffix('fullName', '姓名')}
          />
        ))}
        {this.renderSecretInput({
          field: 'idNumber',
          label: '证件号',
          eyeKey: 'idNumberEye',
          icon: <IdcardOutlined />,
          placeholder: '身份证、护照或其他证件号码'
        })}
        <div className='account-form-row-2'>
          {this.renderField('电话', (
            <Input
              aria-label='电话'
              prefix={<PhoneOutlined className='account-form-prev-icon' />}
              placeholder='联系电话'
              onChange={this.handleInputChang('phone')}
              value={phoneValue}
              suffix={this.renderCopySuffix('phone', '电话')}
            />
          ))}
          {this.renderField('邮箱', (
            <Input
              aria-label='邮箱'
              prefix={<MailOutlined className='account-form-prev-icon' />}
              placeholder='联系邮箱'
              onChange={this.handleInputChang('email')}
              value={emailValue}
              suffix={this.renderCopySuffix('email', '邮箱')}
            />
          ))}
        </div>
        {this.renderField('地址', (
          <Input
            aria-label='地址'
            prefix={<HomeOutlined className='account-form-prev-icon' />}
            placeholder='常用地址'
            onChange={this.handleInputChang('address')}
            value={addressValue}
            suffix={this.renderCopySuffix('address', '地址')}
          />
        ))}
      </>
    )
  }

  renderCustomFieldsSection () {
    const { customFields, revealedCustomFields } = this.state
    return this.renderField('自定义字段', (
      <div className='account-form-list'>
        {customFields.map((field, index) => {
          const isHidden = Boolean(field.hidden)
          const revealed = Boolean(revealedCustomFields[index])
          return (
            <div key={index} className='account-form-list-row account-form-custom-row'>
              <Input
                aria-label={'自定义字段名 ' + (index + 1)}
                value={field.name || ''}
                placeholder='字段名'
                className='account-form-custom-name'
                onChange={(event) => this.handleUpdateCustomField(index, { name: event.target.value })}
              />
              <Input
                type={isHidden && !revealed ? 'password' : 'text'}
                aria-label={'自定义字段值 ' + (index + 1)}
                value={field.value || ''}
                placeholder='字段值'
                className='account-form-custom-value'
                onChange={(event) => this.handleUpdateCustomField(index, { value: event.target.value })}
                suffix={(
                  <span className='account-form-suffix-actions'>
                    {isHidden && (
                      <Button
                        type='text'
                        aria-label={(revealed ? '隐藏' : '显示') + '自定义字段值 ' + (index + 1)}
                        title={revealed ? '隐藏字段值' : '显示明文'}
                        icon={revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                        onClick={() => this.handleToggleCustomFieldEye(index)}
                      />
                    )}
                    <Button
                      type='text'
                      aria-label={'复制自定义字段值 ' + (index + 1)}
                      title='复制字段值'
                      icon={<CopyOutlined />}
                      disabled={!field.value}
                      onClick={this.handleCopyText(field.value)}
                    />
                  </span>
                )}
              />
              <Checkbox
                checked={isHidden}
                className='account-form-custom-hidden'
                onChange={(event) => this.handleUpdateCustomField(index, { hidden: event.target.checked }, true)}
              >
                隐藏
              </Checkbox>
              <Button type='text' danger aria-label={'删除自定义字段 ' + (index + 1)} title='删除字段' icon={<DeleteOutlined />} onClick={() => this.handleRemoveCustomField(index)} />
            </div>
          )
        })}
        <Button block size='small' icon={<PlusOutlined />} className='account-form-add-row' onClick={this.handleAddCustomField}>
          添加自定义字段
        </Button>
      </div>
    ))
  }

  renderTagsSection () {
    const { tags } = this.state
    return this.renderField('标签', (
      <Select
        mode='tags'
        aria-label='标签'
        value={tags}
        options={this.getVaultTagOptions()}
        onChange={this.handleTagsChange}
        placeholder='输入或选择标签，回车添加'
        prefix={<TagsOutlined className='account-form-prev-icon' />}
        className='account-form-tags-select'
        tokenSeparators={[',']}
      />
    ))
  }

  render () {
    const {
      titleValue,
      remarkValue,
      autofillSettingOpen,
      autofillCopyPassword,
      autofillError,
      dataError,
      totpSecret,
      totpOpen,
      totpInput,
      totpDraftConfig,
      totpError
    } = this.state
    const currentType = this.state.templateType || entryType(this.props.data) || 'login'
    const allowTypeSwitch = canSwitchEntryType(this.props.data, this.pendingFieldValues, this.pendingStructChanges)
    const displayTags = this.pendingStructChanges && Object.prototype.hasOwnProperty.call(this.pendingStructChanges, 'tags')
      ? this.state.tags
      : entryTags(this.props.data)
    const tagChipIcon = currentType === 'card'
      ? <CreditCardOutlined />
      : (currentType === 'note'
        ? <FileTextOutlined />
        : (currentType === 'identity' ? <IdcardOutlined /> : getAccountServiceIcon(titleValue, currentType)))

    return (
      <div className='account-form'>
        {autofillError && <div className='account-form-error'>{autofillError}</div>}
        <div className='account-form-meta-bar'>
          {allowTypeSwitch
            ? (
              <div className='account-form-type-tabs' role='tablist' aria-label='条目类型'>
                {ENTRY_TYPE_OPTIONS.map((option) => {
                  const active = currentType === option.value
                  return (
                    <button
                      key={option.value}
                      type='button'
                      role='tab'
                      aria-selected={active}
                      className={'account-form-type-tab' + (active ? ' is-active' : '')}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => this.handleTemplateTypeChange(option.value)}
                    >
                      {ENTRY_TYPE_ICONS[option.value]}
                      <span>{option.label}</span>
                    </button>
                  )
                })}
              </div>
              )
            : <span className='account-form-meta-type'>{typeLabel(this.props.data)}</span>}
          {displayTags.map(tag => (
            <span key={tag} className='account-form-meta-tag'>#{tag}</span>
          ))}
        </div>
        {dataError && <div className='account-form-error'>{dataError}</div>}
        {this.renderField('标题', (
          <Input
            id='accountFormTitle'
            aria-label='标题'
            prefix={React.cloneElement(tagChipIcon, { className: 'account-form-prev-icon' })}
            onChange={this.handleInputChang('title')}
            value={titleValue}
            suffix={(
              <span className='account-form-suffix-actions'>
                <Button
                  type='text'
                  aria-label={this.props.data.favorite ? '取消收藏' : '收藏该帐号'}
                  title={this.props.data.favorite ? '取消收藏' : '收藏该帐号'}
                  className={'account-form-favorite' + (this.props.data.favorite ? ' is-active' : '')}
                  icon={this.props.data.favorite ? <StarFilled /> : <StarOutlined />}
                  onClick={this.handleToggleFavorite}
                  onMouseDown={(e) => e.preventDefault()}
                />
                {currentType === 'login' && (
                  <>
                    <span className='account-form-action-divider' />
                    <Popover
                      open={autofillSettingOpen}
                      onOpenChange={this.handleAutofillSettingOpenChange}
                      placement='bottomRight'
                      trigger='click'
                      content={autofillSettingOpen ? (
                        <div className='autofill-setting-popover'>
                          <div className='autofill-setting-title'>自动填充高级设置</div>
                          <div className='autofill-setting-row'><span>本次会话允许模拟回车提交</span><Switch checked={this.state.advancedSubmit === true} onChange={advancedSubmit => this.setState({ advancedSubmit })} /></div>
                          <div className='autofill-setting-row'>
                            <span>填充后复制密码</span>
                            <Switch size='small' checked={autofillCopyPassword} onChange={this.handleAutofillCopyPasswordChange} />
                          </div>
                          <div className='autofill-setting-desc'>关闭后会在填充完成后清空剪贴板，减少密码残留。</div>
                        </div>
                      ) : null}
                    >
                      <Button type='text' aria-label='自动填充设置' title='自动填充设置' icon={<SettingOutlined />} onMouseDown={(e) => e.preventDefault()} />
                    </Popover>
                  </>
                )}
              </span>
            )}
          />
        ))}
        {currentType === 'login' && this.renderLoginFields()}
        {currentType === 'card' && this.renderCardFields()}
        {currentType === 'note' && this.renderNoteFields()}
        {currentType === 'identity' && this.renderIdentityFields()}
        {this.renderCustomFieldsSection()}
        {this.renderTagsSection()}
        {this.renderField('说明', (
          <Input.TextArea
            aria-label='说明'
            rows={currentType === 'note' ? 3 : 5}
            value={remarkValue}
            onChange={this.handleInputChang('remark')}
            className='account-form-remark'
          />
        ), 'account-form-remark-wrap')}
        {this.renderPasswordHistory()}
        {totpOpen && (
          <Modal
            open
            className='account-form-totp-modal'
            title={totpSecret ? '更换动态验证码密钥' : '添加动态验证码'}
            okText='保存'
            cancelText='取消'
            width={460}
            centered
            okButtonProps={{ disabled: this.state.totpImageBusy || !totpInput.trim() }}
            onCancel={this.handleCloseTotpEditor}
            onOk={this.handleSaveTotp}
          >
            <div className='account-form-totp-editor' onPaste={this.handleTotpImagePaste}>
              <div className='account-form-totp-hint'>支持截图、选择或粘贴二维码（仅本机识别），也可直接输入密钥或 otpauth:// 链接。</div>
              <div className='account-form-totp-image-actions'>
                <Button block icon={<ScissorOutlined />} disabled={this.state.totpImageBusy} onClick={this.handleTotpScreenshot}>截图识别</Button>
                <Button block icon={<PictureOutlined />} loading={this.state.totpImageBusy} onClick={() => this.totpImageFileInput.click()}>选择图片</Button>
                <input ref={node => { this.totpImageFileInput = node }} type='file' accept='image/png,image/jpeg,image/webp,image/bmp' hidden onChange={this.handleTotpImageFile} />
              </div>
              <div className='account-form-totp-group'>
                <label className='account-form-totp-label' htmlFor='accountFormTotpSecret'>密钥或链接</label>
                <Input.Password
                  id='accountFormTotpSecret'
                  autoFocus
                  aria-label='动态验证码密钥'
                  value={totpInput}
                  onChange={this.handleTotpInputChange}
                  placeholder='例如 JBSWY3DPEHPK3PXP 或 otpauth://totp/...'
                />
              </div>
              <div className='account-form-totp-group'>
                <div className='account-form-totp-label'>生成参数</div>
                <div className='account-form-totp-config-row'>
                  <Select
                    aria-label='TOTP 算法'
                    value={totpDraftConfig.algorithm}
                    options={TOTP_ALGORITHM_OPTIONS}
                    onChange={(algorithm) => this.setState({ totpDraftConfig: { ...totpDraftConfig, algorithm } })}
                  />
                  <Select
                    aria-label='TOTP 位数'
                    value={totpDraftConfig.digits}
                    options={[{ value: 6, label: '6 位' }, { value: 8, label: '8 位' }]}
                    onChange={(digits) => this.setState({ totpDraftConfig: { ...totpDraftConfig, digits } })}
                  />
                  <InputNumber
                    aria-label='TOTP 周期秒数'
                    min={10}
                    max={300}
                    value={totpDraftConfig.period}
                    onChange={(period) => this.setState({ totpDraftConfig: { ...totpDraftConfig, period: Number(period || 30) } })}
                    addonAfter='秒'
                  />
                </div>
              </div>
              {this.state.totpImageResult && (
                <div className='account-form-totp-status' role='status'>
                  <CheckCircleOutlined />
                  <span>已识别：{this.state.totpImageResult}</span>
                </div>
              )}
              {totpError && (
                <div className='account-form-totp-error' role='alert'>
                  <ExclamationCircleOutlined />
                  <span>{totpError}</span>
                </div>
              )}
            </div>
          </Modal>
        )}
      </div>
    )
  }
}
