import React from 'react'
import { Alert, AutoComplete, Button, Input, InputNumber, Modal, Segmented, Select, Spin, Switch, Tag, Tooltip } from 'antd'
import {
  ApiOutlined,
  ArrowLeftOutlined,
  ClockCircleOutlined,
  CloudSyncOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  FileSearchOutlined,
  LockOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  SkinOutlined,
  ThunderboltOutlined,
  UploadOutlined
} from '@ant-design/icons'
import zxcvbn from 'zxcvbn'
import MobileSyncPanel from './MobileSyncPanel'
import { THEME_STYLES, readThemeStyle } from './themeStyle'

const getSecureValue = (key) => {
  try {
    return window.services.getSecureSetting(key) || ''
  } catch (error) {
    return ''
  }
}

const getAutoLockValue = () => {
  try {
    return window.services.getAutoLockMinutes()
  } catch (error) {
    return 5
  }
}

const AI_PRESETS = [
  {
    key: 'openai',
    name: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    apiMode: 'responses',
    model: 'gpt-5',
    models: ['gpt-5', 'gpt-4o', 'gpt-4o-mini', 'o1', 'o3-mini']
  },
  {
    key: 'deepseek',
    name: 'DeepSeek 深度求索',
    baseUrl: 'https://api.deepseek.com/v1',
    apiMode: 'chat_completions',
    model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner']
  },
  {
    key: 'moonshot',
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiMode: 'chat_completions',
    model: 'moonshot-v1-8k',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k']
  },
  {
    key: 'qwen',
    name: '通义千问 (Qwen)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiMode: 'chat_completions',
    model: 'qwen-plus',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max']
  },
  {
    key: 'ollama',
    name: 'Ollama 本地私有',
    baseUrl: 'http://localhost:11434/v1',
    apiMode: 'chat_completions',
    model: 'qwen2.5',
    models: ['qwen2.5', 'llama3.2', 'deepseek-r1']
  },
  {
    key: 'cli_agy',
    name: 'Antigravity CLI (本地 agy)',
    baseUrl: 'cli://agy',
    apiMode: 'cli_agy',
    model: 'gemini-3.8-flash-high',
    models: [
      'gemini-3.8-flash-high',
      'gemini-3.8-flash-medium',
      'gemini-3.8-flash-low',
      'claude-sonnet-4-6',
      'claude-opus-4-6-thinking',
      'gpt-oss-120b-medium'
    ],
    isCli: true
  },
  {
    key: 'cli_codex',
    name: 'Codex CLI (本地 codex)',
    baseUrl: 'cli://codex',
    apiMode: 'cli_codex',
    model: '',
    models: [],
    isCli: true
  },
  {
    key: 'custom',
    name: '自定义服务商',
    baseUrl: '',
    apiMode: 'chat_completions',
    model: '',
    models: []
  }
]

export default class Reset extends React.Component {
  state = {
    themeStyle: readThemeStyle(),
    activeTab: this.props.initialTab || 'security',
    score: 0,
    oldPassword: '',
    oldPasswordVerifyFail: false,
    password: '',
    confirmPassword: '',
    confirmPasswordVerifyFail: false,
    clearPassword: '',
    clearPasswordVerifyFail: false,
    clearConfirmOpen: false,
    webdavUrl: window.localStorage.getItem('webdavBackup.url') || '',
    webdavUsername: getSecureValue('webdavUsername'),
    webdavPassword: getSecureValue('webdavPassword'),
    webdavAutoSync: window.localStorage.getItem('webdavBackup.autoSync') === '1',
    webdavIntervalMinutes: parseInt(window.localStorage.getItem('webdavBackup.intervalMinutes') || '30', 10),
    webdavRetentionCount: parseInt(window.localStorage.getItem('webdavBackup.retentionCount') || '10', 10),
    webdavLastSyncAt: window.localStorage.getItem('webdavBackup.lastSyncAt') || '',
    webdavDoing: false,
    webdavMessage: '',
    webdavError: '',
    restorePreview: null,
    restoreConfirmOpen: false,
    restoreFileUrl: '',
    historyOpen: false,
    historyLoading: false,
    historyList: [],
    historyError: '',
    historyLoadedAt: '',
    diagnosticOpen: false,
    diagnosticText: '',
    dangerousNoPasswordEnabled: getSecureValue('dangerousEnabled') === '1',
    dangerousNoPasswordOpen: false,
    dangerousNoPasswordPassword: '',
    dangerousNoPasswordVerifyFail: false,
    edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
    edgePairingCode: '',
    edgeDoing: false,
    edgeMessage: '',
    edgeError: '',
    autoLockMinutes: getAutoLockValue(),
    doing: false,
    resetError: '',
    clearError: '',
    aiApiKey: window.localStorage.getItem('aiImport.apiKey') || '',
    aiBaseUrl: window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
    aiApiMode: window.localStorage.getItem('aiImport.apiMode') || 'responses',
    aiModel: window.localStorage.getItem('aiImport.model') || 'gpt-5',
    aiModels: (() => {
      try {
        const c = JSON.parse(window.localStorage.getItem('aiImport.modelsCache') || '{}')
        if (window.localStorage.getItem('aiImport.apiMode') === 'cli_codex' && c.source !== 'cli_codex') return []
        if (window.localStorage.getItem('aiImport.apiMode') !== 'cli_codex' && c.source === 'cli_codex') return []
        return Array.isArray(c.models) && c.models.length > 0 ? c.models : ['gpt-5', 'gpt-4o', 'gpt-4o-mini', 'deepseek-chat', 'qwen-plus']
      } catch (e) {
        if (window.localStorage.getItem('aiImport.apiMode') === 'cli_codex') return []
        return ['gpt-5', 'gpt-4o', 'gpt-4o-mini', 'deepseek-chat', 'qwen-plus']
      }
    })(),
    aiModelLoading: false,
    aiTesting: false,
    aiTestResult: null,
    aiSaveMessage: ''
  }

  scoreWords = ['密码太简单', '密码太简单', '密码强度一般', '密码强度较高', '密码强度极高']

  componentDidMount () {
    this.edgeStatusTimer = setInterval(() => {
      this.setState({ edgeBridgeStatus: window.services.getEdgeBridgeStatus() })
    }, 2000)
    window.addEventListener('keydown', this.handleGlobalKeyDown, true)
    if (this.state.aiApiMode === 'cli_codex' && !this.state.aiModels.length) this.handleFetchModelsOnly()
  }

  componentDidUpdate (prevProps) {
    if (this.props.initialTab && this.props.initialTab !== prevProps.initialTab && this.props.initialTab !== this.state.activeTab) {
      this.setState({ activeTab: this.props.initialTab })
    }
  }

  componentWillUnmount () {
    if (this.edgeStatusTimer) clearInterval(this.edgeStatusTimer)
    window.removeEventListener('keydown', this.handleGlobalKeyDown, true)
  }

  // 弹层打开时把 Esc 让给弹层，否则回到密码库主界面
  handleGlobalKeyDown = (event) => {
    if (event.key !== 'Escape') return
    const { clearConfirmOpen, dangerousNoPasswordOpen, diagnosticOpen, restoreConfirmOpen } = this.state
    if (clearConfirmOpen || dangerousNoPasswordOpen || diagnosticOpen || restoreConfirmOpen) return
    event.preventDefault()
    this.handleBack()
  }

  handleBack = () => {
    if (this.props.onCancel) return this.props.onCancel()
    if (this.props.onOut) return this.props.onOut()
  }

  handleThemeStyleChange = (themeStyle) => {
    if (!THEME_STYLES.includes(themeStyle)) return
    this.setState({ themeStyle })
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('vault.themeStyle', themeStyle)
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
    if (this.props.onThemeChange) {
      this.props.onThemeChange(themeStyle)
    }
    window.dispatchEvent(new CustomEvent('vault-theme-style-change', { detail: { themeStyle } }))
  }

  // 清空修改密码表单的输入，不离开设置页
  handleResetForm = () => {
    this.setState({
      oldPassword: '',
      oldPasswordVerifyFail: false,
      password: '',
      confirmPassword: '',
      confirmPasswordVerifyFail: false,
      score: 0,
      resetError: ''
    })
  }

  handleSelectAiPreset = (preset) => {
    const isOllama = preset.key === 'ollama'
    const isCli = preset.isCli || preset.key?.startsWith('cli_')
    this.setState({
      aiBaseUrl: preset.baseUrl,
      aiApiMode: preset.apiMode,
      aiModel: preset.key === 'cli_codex' ? '' : (preset.model || this.state.aiModel),
      aiApiKey: isCli ? '' : (isOllama && !this.state.aiApiKey ? 'ollama' : this.state.aiApiKey),
      aiModels: preset.key === 'cli_codex' ? [] : (preset.models && preset.models.length > 0 ? preset.models : this.state.aiModels),
      aiTestResult: null,
      aiSaveMessage: ''
    }, () => { if (preset.key === 'cli_codex') this.handleFetchModelsOnly() })
  }

  acceptCliModels = (res, source) => {
    if (!res.ok) throw new Error(res.error || '获取本地 CLI 模型列表失败')
    if (!Array.isArray(res.models) || !res.models.length) throw new Error('本地 CLI 未返回可用模型')
    const models = res.models
    const model = models.includes(this.state.aiModel.trim()) ? this.state.aiModel.trim() : (res.defaultModel || models[0])
    window.localStorage.setItem('aiImport.modelsCache', JSON.stringify({ models, source, updatedAt: new Date().toLocaleString() }))
    if (window.localStorage.getItem('aiImport.apiMode') === source) window.localStorage.setItem('aiImport.model', model)
    this.setState({ aiModels: models, aiModel: model })
    return { models, model }
  }

  handleAiApiModeChange = (aiApiMode) => {
    const resetModels = aiApiMode === 'cli_codex' || this.state.aiApiMode === 'cli_codex'
    this.setState({ aiApiMode, aiSaveMessage: '', aiTestResult: null, ...(resetModels ? { aiModels: [], aiModel: '' } : {}) }, () => {
      if (aiApiMode === 'cli_codex') this.handleFetchModelsOnly()
    })
  }

  handleSaveAiSettings = () => {
    const { aiApiKey, aiBaseUrl, aiApiMode, aiModel } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    window.localStorage.setItem('aiImport.apiKey', aiApiKey.trim())
    window.localStorage.setItem('aiImport.baseUrl', isCli ? aiBaseUrl.trim() : (aiBaseUrl.trim() || 'https://api.openai.com/v1'))
    window.localStorage.setItem('aiImport.apiMode', aiApiMode)
    window.localStorage.setItem('aiImport.model', aiModel.trim() || (isCli ? 'default' : 'gpt-5'))
    this.setState({ aiSaveMessage: isCli ? 'CLI 本地配置已保存，在 AI 智能导入与管理中即时生效' : 'AI 配置已保存，在 AI 智能导入与管理中即时生效' })
    setTimeout(() => {
      if (this.state.aiSaveMessage) this.setState({ aiSaveMessage: '' })
    }, 4000)
  }

  handleClearAiApiKey = () => {
    window.localStorage.removeItem('aiImport.apiKey')
    this.setState({ aiApiKey: '', aiSaveMessage: 'API Key 已从本机清除', aiTestResult: null })
  }

  handleTestAiConnection = async () => {
    const { aiApiKey, aiBaseUrl, aiApiMode, aiModel, aiModels } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    if (!isCli && !aiApiKey.trim()) {
      return this.setState({ aiTestResult: { success: false, message: '请先填写 API Key（Ollama 本地可填任意字符）' } })
    }
    this.setState({ aiTesting: true, aiTestResult: null, aiSaveMessage: '' })
    try {
      if (isCli) {
        const cliType = aiApiMode === 'cli_agy' ? 'agy' : 'codex'
        const res = await window.services.checkLocalCli({ cliType })
        if (this.state.aiApiMode !== aiApiMode) return
        if (!res.ok) {
          return this.setState({
            aiTesting: false,
            aiTestResult: { success: false, message: res.error || '未检测到本地 CLI 命令' }
          })
        }
        const { models: uniqueModels, model } = this.acceptCliModels(res, aiApiMode)
        window.localStorage.setItem('aiImport.baseUrl', aiBaseUrl.trim())
        window.localStorage.setItem('aiImport.apiMode', aiApiMode)
        window.localStorage.setItem('aiImport.model', model)

        this.setState({
          aiTesting: false,
          aiModels: uniqueModels,
          aiModel: model,
          aiTestResult: {
            success: true,
            message: `本地 ${cliType} CLI 连接正常！版本：${res.version}，已加载 ${uniqueModels.length} 个可用模型，配置已自动同步。`
          }
        })
        return
      }

      const models = await window.services.listOpenAIModels({
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim() || 'https://api.openai.com/v1'
      })
      if (this.state.aiApiMode !== aiApiMode) return
      const uniqueModels = Array.isArray(models) && models.length > 0 ? models : aiModels
      window.localStorage.setItem('aiImport.modelsCache', JSON.stringify({
        models: uniqueModels,
        updatedAt: new Date().toLocaleString()
      }))
      window.localStorage.setItem('aiImport.apiKey', aiApiKey.trim())
      window.localStorage.setItem('aiImport.baseUrl', aiBaseUrl.trim() || 'https://api.openai.com/v1')
      window.localStorage.setItem('aiImport.apiMode', aiApiMode)
      window.localStorage.setItem('aiImport.model', aiModel.trim() || uniqueModels[0] || 'gpt-5')

      this.setState({
        aiTesting: false,
        aiModels: uniqueModels,
        aiModel: aiModel || uniqueModels[0] || 'gpt-5',
        aiTestResult: { success: true, message: '连接成功！已验证服务并拉取 ' + uniqueModels.length + ' 个可用模型' }
      })
    } catch (error) {
      this.setState({
        aiTesting: false,
        aiTestResult: { success: false, message: error.message || '连接失败，请检查网络或 API Key' }
      })
    } finally {
      this.setState({ aiTesting: false })
    }
  }

  handleFetchModelsOnly = async () => {
    const { aiApiKey, aiBaseUrl, aiApiMode } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    if (!isCli && !aiApiKey.trim()) return
    this.setState({ aiModelLoading: true })
    try {
      if (isCli) {
        const cliType = aiApiMode === 'cli_agy' ? 'agy' : 'codex'
        const res = await window.services.checkLocalCli({ cliType })
        if (this.state.aiApiMode !== aiApiMode) return
        this.acceptCliModels(res, aiApiMode)
        return
      }
      const models = await window.services.listOpenAIModels({
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim() || 'https://api.openai.com/v1'
      })
      if (this.state.aiApiMode !== aiApiMode) return
      if (Array.isArray(models) && models.length > 0) {
        window.localStorage.setItem('aiImport.modelsCache', JSON.stringify({
          models,
          updatedAt: new Date().toLocaleString()
        }))
        this.setState({ aiModels: models })
      }
    } catch (error) {
      this.setState({ aiTestResult: { success: false, message: error.message || '获取模型列表失败' } })
    } finally {
      this.setState({ aiModelLoading: false, aiTesting: false })
    }
  }

  handleGenerateEdgePairing = async () => {
    this.setState({ edgeDoing: true, edgeError: '', edgeMessage: '' })
    try {
      const result = await window.services.generateEdgePairingInfo()
      this.setState({
        edgeDoing: false,
        edgePairingCode: result.code,
        edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
        edgeMessage: '新的配对信息已生成，旧扩展连接已失效。'
      })
    } catch (error) {
      this.setState({ edgeDoing: false, edgeError: error.message || '生成 Edge 配对信息失败' })
    }
  }

  handleCopyEdgePairing = () => {
    if (!this.state.edgePairingCode) return
    window.utools.copyText(this.state.edgePairingCode)
    this.setState({ edgeMessage: '配对信息已复制，请粘贴到 Edge 扩展。', edgeError: '' })
  }

  handleRevokeEdgePairing = () => {
    window.services.revokeEdgePairing()
    this.setState({
      edgePairingCode: '',
      edgeBridgeStatus: window.services.getEdgeBridgeStatus(),
      edgeMessage: 'Edge 扩展连接已撤销。',
      edgeError: ''
    })
  }

  formatBackupAt = (backupAt) => {
    if (!backupAt) return '未知'
    const date = new Date(backupAt)
    if (Number.isNaN(date.getTime())) return '未知'
    return date.toLocaleString('zh-CN')
  }

  handleOldPasswordChange = (e) => {
    const oldPassword = e.target.value
    this.setState({ oldPassword, oldPasswordVerifyFail: false })
  }

  handlePasswordChange = (e) => {
    const password = e.target.value
    const score = password ? zxcvbn(password).score : 0
    this.setState({ password, score })
  }

  handleConfirmPasswordChange = (e) => {
    const confirmPassword = e.target.value
    this.setState({ confirmPassword, confirmPasswordVerifyFail: false })
  }

  handleClearPasswordChange = (e) => {
    this.setState({ clearPassword: e.target.value, clearPasswordVerifyFail: false, clearError: '' })
  }

  handleShowClearConfirm = () => {
    const keyIV = window.services.verifyPassword(this.state.clearPassword)
    if (!keyIV) return this.setState({ clearPasswordVerifyFail: true })
    this.setState({ clearConfirmOpen: true })
  }

  handleCloseClearConfirm = () => {
    this.setState({ clearConfirmOpen: false })
  }

  handleClearData = () => {
    this.setState({ clearConfirmOpen: false, doing: true })
    setTimeout(() => {
      const cleared = this.props.onClearData()
      if (cleared === false) {
        this.setState({ doing: false, clearError: '清空数据失败，本地数据已自动恢复，请重试' })
      }
    }, 50)
  }

  handleOpenDangerousNoPassword = () => {
    this.setState({
      dangerousNoPasswordOpen: true,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleCloseDangerousNoPassword = () => {
    this.setState({
      dangerousNoPasswordOpen: false,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleDangerousNoPasswordChange = (e) => {
    this.setState({
      dangerousNoPasswordPassword: e.target.value,
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleDisableDangerousNoPassword = () => {
    window.services.removeSecureSetting('dangerousEnabled')
    window.services.removeSecureSetting('dangerousKeyIV')
    this.setState({ dangerousNoPasswordEnabled: false })
  }

  handleEnableDangerousNoPassword = () => {
    const keyIV = window.services.verifyPassword(this.state.dangerousNoPasswordPassword)
    if (!keyIV) return this.setState({ dangerousNoPasswordVerifyFail: true })
    window.services.setSecureSetting('dangerousEnabled', '1')
    window.services.setSecureSetting('dangerousKeyIV', JSON.stringify(keyIV))
    this.setState({
      dangerousNoPasswordEnabled: true,
      dangerousNoPasswordOpen: false,
      dangerousNoPasswordPassword: '',
      dangerousNoPasswordVerifyFail: false
    })
  }

  handleWebdavUrlChange = (e) => {
    const webdavUrl = e.target.value
    window.localStorage.setItem('webdavBackup.url', webdavUrl)
    this.setState({ webdavUrl, webdavError: '', webdavMessage: '' })
  }

  handleWebdavUsernameChange = (e) => {
    const webdavUsername = e.target.value
    window.services.setSecureSetting('webdavUsername', webdavUsername)
    this.setState({ webdavUsername, webdavError: '', webdavMessage: '' })
  }

  handleWebdavPasswordChange = (e) => {
    const webdavPassword = e.target.value
    window.services.setSecureSetting('webdavPassword', webdavPassword)
    this.setState({ webdavPassword, webdavError: '', webdavMessage: '' })
  }

  handleWebdavAutoSyncChange = (checked) => {
    window.localStorage.setItem('webdavBackup.autoSync', checked ? '1' : '0')
    this.setState({ webdavAutoSync: checked, webdavError: '', webdavMessage: '' })
  }

  handleWebdavIntervalChange = (value) => {
    const parsedValue = parseInt(value || 30, 10)
    const webdavIntervalMinutes = Number.isNaN(parsedValue) ? 30 : Math.max(5, parsedValue)
    window.localStorage.setItem('webdavBackup.intervalMinutes', String(webdavIntervalMinutes))
    this.setState({ webdavIntervalMinutes, webdavError: '', webdavMessage: '' })
  }

  handleWebdavRetentionChange = (value) => {
    const parsedValue = parseInt(value || 10, 10)
    const webdavRetentionCount = Number.isNaN(parsedValue) ? 10 : Math.max(1, Math.min(100, parsedValue))
    window.localStorage.setItem('webdavBackup.retentionCount', String(webdavRetentionCount))
    this.setState({ webdavRetentionCount, webdavError: '', webdavMessage: '' })
  }

  markWebdavSynced = () => {
    const webdavLastSyncAt = new Date().toLocaleString('zh-CN')
    window.localStorage.setItem('webdavBackup.lastSyncAt', webdavLastSyncAt)
    window.localStorage.setItem('webdavBackup.lastStatus', 'success')
    window.localStorage.removeItem('webdavBackup.lastError')
    this.setState({ webdavLastSyncAt })
    if (this.props.onWebdavSyncSuccess) this.props.onWebdavSyncSuccess()
  }

  handleWebdavBackup = async () => {
    const { webdavUrl, webdavUsername, webdavPassword, webdavRetentionCount } = this.state
    if (!webdavUrl) return this.setState({ webdavError: '请输入 WebDAV 地址' })
    this.setState({ webdavDoing: true, webdavError: '', webdavMessage: '' })
    try {
      const result = await window.services.backupToWebdav({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword,
        retentionCount: webdavRetentionCount
      })
      this.markWebdavSynced()
      const cleanupMessage = result && result.cleanup && result.cleanup.error ? '，历史版本清理失败' : ''
      this.setState({ webdavDoing: false, webdavMessage: '云备份完成，已保留历史版本' + cleanupMessage })
    } catch (error) {
      window.localStorage.setItem('webdavBackup.lastStatus', 'error')
      window.localStorage.setItem('webdavBackup.lastError', error.message || '云备份失败')
      if (this.props.onWebdavSyncError) this.props.onWebdavSyncError(error)
      this.setState({ webdavDoing: false, webdavError: error.message || '云备份失败' })
    }
  }

  handleShowRestoreConfirm = async () => {
    if (!this.state.webdavUrl) return this.setState({ webdavError: '请输入 WebDAV 地址' })
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    this.setState({ webdavDoing: true, restorePreview: null, webdavError: '', webdavMessage: '' })
    try {
      const restorePreview = await window.services.previewWebdavBackup({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({ webdavDoing: false, restorePreview, restoreFileUrl: '', restoreConfirmOpen: true })
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '备份预览失败' })
    }
  }

  handlePreviewHistoryBackup = async (item) => {
    if (!item || !item.fileUrl) return
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    this.setState({ webdavDoing: true, restorePreview: null, webdavError: '', webdavMessage: '' })
    try {
      const restorePreview = await window.services.previewWebdavBackup({
        url: webdavUrl,
        fileUrl: item.fileUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({ webdavDoing: false, restorePreview, restoreFileUrl: item.fileUrl, restoreConfirmOpen: true })
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '历史版本预览失败' })
    }
  }

  handleToggleHistory = () => {
    if (this.state.historyOpen) return this.setState({ historyOpen: false })
    return this.handleLoadHistory()
  }

  handleLoadHistory = async () => {
    const { webdavUrl, webdavUsername, webdavPassword } = this.state
    if (!webdavUrl) return this.setState({ historyError: '请输入 WebDAV 地址' })
    this.setState({ historyOpen: true, historyLoading: true, historyError: '', webdavError: '', webdavMessage: '' })
    try {
      const result = await window.services.listWebdavBackups({
        url: webdavUrl,
        username: webdavUsername,
        password: webdavPassword
      })
      this.setState({
        historyLoading: false,
        historyList: Array.isArray(result.history) ? result.history : [],
        historyLoadedAt: new Date().toLocaleString('zh-CN')
      })
    } catch (error) {
      this.setState({ historyLoading: false, historyList: [], historyError: error.message || '读取历史版本失败' })
    }
  }

  handleCloseRestoreConfirm = () => {
    this.setState({ restoreConfirmOpen: false, restorePreview: null })
  }

  handleWebdavRestore = async () => {
    const { webdavUrl, webdavUsername, webdavPassword, restoreFileUrl } = this.state
    const previewToken = this.state.restorePreview && this.state.restorePreview.previewToken
    this.setState({ restoreConfirmOpen: false, restorePreview: null, restoreFileUrl: '', webdavDoing: true, webdavError: '', webdavMessage: '' })
    try {
      const count = await window.services.restoreFromWebdav({
        url: webdavUrl,
        fileUrl: restoreFileUrl,
        username: webdavUsername,
        password: webdavPassword,
        previewToken
      })
      this.setState({ webdavDoing: false, historyList: [], historyOpen: false, webdavMessage: '云恢复完成，共恢复 ' + count + ' 条数据' })
      setTimeout(() => {
        this.props.onRestoreData()
      }, 600)
    } catch (error) {
      this.setState({ webdavDoing: false, webdavError: error.message || '云恢复失败' })
    }
  }

  readDiagnosticText = () => {
    try {
      const text = window.services.getDiagnosticText()
      return text || '暂无诊断记录。'
    } catch (error) {
      return '诊断日志不可用：' + (error.message || '未知错误')
    }
  }

  handleAutoLockChange = (value) => {
    try {
      const autoLockMinutes = window.services.setAutoLockMinutes(value)
      this.setState({ autoLockMinutes })
    } catch (error) {
      this.setState({ webdavError: error.message || '自动锁定设置保存失败' })
    }
  }

  handleOpenDiagnostics = () => {
    this.setState({ diagnosticOpen: true, diagnosticText: this.readDiagnosticText() })
  }

  handleCloseDiagnostics = () => {
    this.setState({ diagnosticOpen: false })
  }

  handleRefreshDiagnostics = () => {
    this.setState({ diagnosticText: this.readDiagnosticText() })
  }

  handleCopyDiagnostics = () => {
    const diagnosticText = this.readDiagnosticText()
    this.setState({ diagnosticText })
    try {
      window.utools.copyText(diagnosticText)
    } catch (error) {
      this.setState({ webdavError: '复制诊断日志失败，请手动选择文本复制' })
    }
  }

  handleClearDiagnostics = () => {
    try {
      window.services.clearDiagnostics()
    } catch (error) {}
    this.setState({ diagnosticText: '暂无诊断记录。' })
  }

  handleReset = () => {
    const { score, oldPassword, password, confirmPassword } = this.state
    if (!oldPassword || !password || !confirmPassword || score < 2) return
    if (password !== confirmPassword) return this.setState({ confirmPasswordVerifyFail: true })
    const oldKeyIV = window.services.verifyPassword(oldPassword)
    if (!oldKeyIV) return this.setState({ oldPasswordVerifyFail: true })
    this.setState({ doing: true, resetError: '' })
    setTimeout(() => {
      try {
        window.services.changeMasterPassword({ oldPassword, newPassword: password })
        if (this.props.onPasswordChanged) {
          this.props.onPasswordChanged()
        } else {
          this.props.onOut()
        }
      } catch (error) {
        this.setState({ doing: false, resetError: error.message || '修改密码失败' })
      }
    }, 50)
  }

  render () {
    const {
      activeTab,
      doing, oldPassword, oldPasswordVerifyFail, score, password, confirmPassword, confirmPasswordVerifyFail,
      clearPassword, clearPasswordVerifyFail, clearConfirmOpen, webdavUrl, webdavUsername, webdavPassword,
      webdavAutoSync, webdavIntervalMinutes, webdavRetentionCount, webdavLastSyncAt, webdavDoing, webdavMessage,
      webdavError, restorePreview, restoreConfirmOpen, restoreFileUrl, historyOpen, historyLoading, historyList,
      historyError, historyLoadedAt, diagnosticOpen, diagnosticText, autoLockMinutes, dangerousNoPasswordEnabled,
      dangerousNoPasswordOpen, dangerousNoPasswordPassword, dangerousNoPasswordVerifyFail, edgeBridgeStatus,
      edgePairingCode, edgeDoing, edgeMessage, edgeError, resetError, clearError,
      aiApiKey, aiBaseUrl, aiApiMode, aiModel, aiModels, aiModelLoading, aiTesting, aiTestResult, aiSaveMessage
    } = this.state
    if (doing) {
      return (
        <div className='reset-doing'>
          <Spin size='large' />
          <div className='reset-doing-text'>修改中...</div>
        </div>)
    }
    return (
      <div className='setting-body'>
        <header className='setting-page-header'>
          <Button className='setting-back' icon={<ArrowLeftOutlined />} onClick={this.handleBack}>返回主页</Button>
          <span className='setting-page-divider' aria-hidden='true' />
          <h2 className='setting-page-title'>设置</h2>
          <div className='setting-header-nav'>
            <Segmented
              value={activeTab}
              onChange={tab => this.setState({ activeTab: tab })}
              options={[
                { value: 'security', label: <span><SafetyCertificateOutlined />安全与密码</span> },
                { value: 'sync', label: <span><CloudSyncOutlined />多端同步</span> },
                { value: 'ai', label: <span><RobotOutlined />AI 设置</span> },
                { value: 'appearance', label: <span><SkinOutlined />外观与主题</span> },
                { value: 'system', label: <span><FileSearchOutlined />系统与高级</span> }
              ]}
              className='setting-segmented-tabs'
            />
          </div>
          <span className='setting-page-lock'><LockOutlined aria-hidden='true' />数据只保存在本机</span>
        </header>
        <div className='setting-container setting-container-wide setting-body-wide'>
          {activeTab === 'security' && (
            <div className='setting-columns'>
              <div className='setting-panel setting-password-panel'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-security' aria-hidden='true'><SafetyCertificateOutlined /></span>
                  <div className='setting-panel-title'>修改开门密码</div>
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>当前密码</div>
                  <Input.Password
                    autoFocus
                    status={oldPasswordVerifyFail ? 'error' : ''}
                    placeholder='输入旧的开门密码'
                    value={oldPassword}
                    onChange={this.handleOldPasswordChange}
                    size='large'
                  />
                  <div className='setting-field-help'>{oldPasswordVerifyFail ? '密码错误' : ''}</div>
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>新密码</div>
                  <Input.Password
                    status={password && score < 2 ? 'error' : ''}
                    placeholder='输入新的开门密码'
                    value={password}
                    onChange={this.handlePasswordChange}
                    size='large'
                  />
                  <div className={password ? 'setting-strength score-' + score : 'setting-strength'}>
                    <span className='setting-strength-bars' aria-hidden='true'>
                      {[1, 2, 3, 4].map(level => <i key={level} className={password && (score >= level || (score === 0 && level === 1)) ? 'is-active' : ''} />)}
                    </span>
                    <span className='setting-strength-text'>{password ? this.scoreWords[score] : ''}</span>
                  </div>
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>确认密码</div>
                  <Input.Password
                    status={confirmPasswordVerifyFail ? 'error' : ''}
                    placeholder='再次输入新的开门密码'
                    value={confirmPassword}
                    onChange={this.handleConfirmPasswordChange}
                    size='large'
                  />
                  <div className='setting-field-help'>{confirmPasswordVerifyFail ? '密码不一致' : ''}</div>
                </div>
                <div className='reset-btns'>
                  <Button onClick={this.handleResetForm}>清空输入</Button>
                  <Button
                    onClick={this.handleReset}
                    disabled={!oldPassword || !password || !confirmPassword || score < 2 || confirmPasswordVerifyFail || oldPasswordVerifyFail}
                    type='primary'
                    size='large'
                  >
                    修改密码
                  </Button>
                </div>
                <div className={'setting-remark' + (resetError ? ' setting-field-error' : '')}>{resetError || '修改时会先验证全部帐号数据，并在失败时自动回滚。'}</div>
              </div>

              <div className='setting-panel setting-security-card'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-clock' aria-hidden='true'><ClockCircleOutlined /></span>
                  <div className='setting-panel-title'>安全与进入控制</div>
                  <Tooltip title='无密码危险模式'>
                    <Button
                      className='setting-panel-action'
                      type='text'
                      danger={dangerousNoPasswordEnabled}
                      icon={<ExclamationCircleOutlined />}
                      onClick={this.handleOpenDangerousNoPassword}
                    />
                  </Tooltip>
                </div>
                <div className='setting-field'>
                  <div className='setting-sync-interval'>
                    <span>自动锁定时间</span>
                    <Select
                      value={autoLockMinutes}
                      onChange={this.handleAutoLockChange}
                      className='setting-auto-lock-select'
                      options={[
                        { value: 1, label: '1 分钟' },
                        { value: 5, label: '5 分钟' },
                        { value: 15, label: '15 分钟' },
                        { value: 30, label: '30 分钟' },
                        { value: 60, label: '1 小时' },
                        { value: 120, label: '2 小时' },
                        { value: 240, label: '4 小时' }
                      ]}
                    />
                  </div>
                  <div className='setting-field-help'>超过设定时间没有操作密码库会自动锁定，主程序和 Edge 助手同时生效。</div>
                </div>

                <div className='setting-field' style={{ marginTop: 16 }}>
                  <div className='setting-field-label'>密码健康度检测</div>
                  <div className='setting-edge-actions'>
                    <Button type='primary' ghost onClick={this.props.onOpenHealthCheck}>运行健康检查</Button>
                  </div>
                  <div className='setting-field-help'>分析本地弱密码、重复使用凭证与缺少双重认证 (TOTP) 的账号。</div>
                </div>

                <div className='setting-field' style={{ marginTop: 16 }}>
                  <div className='setting-field-label'>免密快速进入模式</div>
                  <div className='setting-edge-actions'>
                    <Button danger={dangerousNoPasswordEnabled} onClick={this.handleOpenDangerousNoPassword}>
                      {dangerousNoPasswordEnabled ? '无密码危险模式（已开启）' : '配置无密码进入'}
                    </Button>
                  </div>
                  <div className='setting-field-help'>开启后进入无需输入开门密码（仅适合个人独享的高安全设备）。</div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'sync' && (
            <div className='setting-columns'>
              <div style={{ gridColumn: '1 / -1' }}>
                <MobileSyncPanel keyIV={this.props.keyIV} />
              </div>
              <div className='setting-panel setting-cloud-zone'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-cloud' aria-hidden='true'><CloudSyncOutlined /></span>
                  <div className='setting-panel-title'>云备份 / 云恢复</div>
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>WebDAV 地址</div>
                  <Input
                    placeholder='可填目录或文件，例如 https://example.com/dav/'
                    value={webdavUrl}
                    onChange={this.handleWebdavUrlChange}
                  />
                </div>
                <div className='setting-cloud-row'>
                  <div className='setting-field'>
                    <div className='setting-field-label'>用户名</div>
                    <Input
                      placeholder='WebDAV 用户名'
                      value={webdavUsername}
                      onChange={this.handleWebdavUsernameChange}
                    />
                  </div>
                  <div className='setting-field'>
                    <div className='setting-field-label'>密码</div>
                    <Input.Password
                      placeholder='WebDAV 密码'
                      value={webdavPassword}
                      onChange={this.handleWebdavPasswordChange}
                    />
                  </div>
                </div>
                <div className='setting-sync-card'>
                  <div>
                    <div className='setting-sync-title'>自动同步</div>
                    <div className='setting-sync-desc'>登录后按间隔自动上传加密快照，不会自动覆盖本地数据。</div>
                  </div>
                  <Switch checked={webdavAutoSync} onChange={this.handleWebdavAutoSyncChange} />
                </div>
                <div className='setting-sync-interval'>
                  <span>同步间隔</span>
                  <InputNumber
                    min={5}
                    max={1440}
                    value={webdavIntervalMinutes}
                    onChange={this.handleWebdavIntervalChange}
                    addonAfter='分钟'
                  />
                </div>
                <div className='setting-sync-interval'>
                  <span>历史版本保留</span>
                  <InputNumber
                    min={1}
                    max={100}
                    value={webdavRetentionCount}
                    onChange={this.handleWebdavRetentionChange}
                    addonAfter='个'
                  />
                </div>
                <div className='setting-cloud-actions'>
                  <Button loading={webdavDoing} disabled={webdavDoing || !webdavUrl} onClick={this.handleWebdavBackup}>立即备份</Button>
                  <Button loading={webdavDoing} disabled={webdavDoing || !webdavUrl} danger onClick={this.handleShowRestoreConfirm}>从云端恢复</Button>
                </div>
                <div className={'setting-field-help' + (webdavError ? ' setting-field-error' : '')}>
                  {webdavError || webdavMessage || (webdavLastSyncAt ? ('上次同步：' + webdavLastSyncAt) : '目录地址会自动使用 utools-password-manager-backup.json 作为备份文件。')}
                </div>
                <div className='setting-history'>
                  <div className='setting-history-head'>
                    <span>云端历史版本</span>
                    <div>
                      {historyOpen && <Button size='small' disabled={historyLoading || webdavDoing} onClick={this.handleLoadHistory}>刷新</Button>}
                      <Button size='small' disabled={!webdavUrl} loading={historyLoading} onClick={this.handleToggleHistory}>{historyOpen ? '收起' : '查看'}</Button>
                    </div>
                  </div>
                  {historyOpen && (
                    <div className='setting-history-body'>
                      {historyLoading && <div className='setting-history-empty'>正在读取云端目录…</div>}
                      {!historyLoading && historyError && <div className='setting-history-empty setting-field-error'>{historyError}</div>}
                      {!historyLoading && !historyError && historyList.length === 0 && <div className='setting-history-empty'>云端还没有历史版本，完成一次备份后会出现。</div>}
                      {!historyLoading && !historyError && historyList.map(item => (
                        <div key={item.fileUrl} className='setting-history-item'>
                          <div className='setting-history-item-main'>
                            <strong>{this.formatBackupAt(item.backupAt)}</strong>
                            <span>{item.fileName}</span>
                          </div>
                          <Button size='small' disabled={webdavDoing} onClick={() => this.handlePreviewHistoryBackup(item)}>恢复此版本</Button>
                        </div>
                      ))}
                      {!historyLoading && historyLoadedAt && <div className='setting-history-foot'>读取时间：{historyLoadedAt}，仅列出目录中的历史备份文件。</div>}
                    </div>
                  )}
                </div>
              </div>

              <div className='setting-panel setting-edge-zone'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-edge' aria-hidden='true'><ApiOutlined /></span>
                  <div className='setting-panel-title'>连接 Edge 密码助手</div>
                  <div className={'setting-edge-status ' + (edgeBridgeStatus.paired ? 'is-paired' : (edgeBridgeStatus.running ? 'is-running' : 'is-offline'))}>
                    <span className='setting-status-dot' aria-hidden='true' />
                    {edgeBridgeStatus.paired ? '已连接' : (edgeBridgeStatus.running ? '等待配对' : '服务未启动')}
                  </div>
                </div>
                <div className='setting-edge-description'>
                  扩展只通过本机加密桥接访问当前密码库。配对信息等同于本机访问凭证，请勿发送给他人。
                </div>
                {edgePairingCode && (
                  <div className='setting-field setting-edge-code-field'>
                    <div className='setting-field-label'>配对信息</div>
                    <Input.Password readOnly value={edgePairingCode} visibilityToggle />
                  </div>
                )}
                <div className='setting-edge-actions'>
                  <Button type='primary' loading={edgeDoing} onClick={this.handleGenerateEdgePairing}>{edgeBridgeStatus.configured ? '重新生成配对' : '生成配对信息'}</Button>
                  <Button disabled={!edgePairingCode} onClick={this.handleCopyEdgePairing}>复制配对信息</Button>
                  <Button danger disabled={!edgeBridgeStatus.configured} onClick={this.handleRevokeEdgePairing}>撤销连接</Button>
                </div>
                <div className={'setting-field-help' + (edgeError ? ' setting-field-error' : '')}>
                  {edgeError || edgeMessage || (edgeBridgeStatus.running ? ('本地桥接端口：' + edgeBridgeStatus.port) : '请保持 uTools 密码管理插件在后台运行。')}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'ai' && (
            <div className='setting-columns'>
              <div className='setting-panel setting-ai-config-panel'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-ai' aria-hidden='true'><RobotOutlined /></span>
                  <div className='setting-panel-title'>AI 服务商与接口配置</div>
                  {aiSaveMessage && <Tag color='success' className='setting-ai-save-tag'>{aiSaveMessage}</Tag>}
                </div>

                <div className='setting-field'>
                  <div className='setting-field-label'>快速选择服务商预设</div>
                  <div className='setting-ai-presets'>
                    {AI_PRESETS.map(preset => {
                      const isMatch = aiBaseUrl === preset.baseUrl && aiApiMode === preset.apiMode
                      return (
                        <Button
                          key={preset.key}
                          size='small'
                          className={'setting-ai-preset-chip' + (isMatch ? ' is-active' : '')}
                          onClick={() => this.handleSelectAiPreset(preset)}
                        >
                          {preset.name}
                        </Button>
                      )
                    })}
                  </div>
                </div>

                {aiApiMode.startsWith('cli_') && (
                  <Alert
                    type='info'
                    showIcon
                    style={{ marginBottom: 16 }}
                    message='本地命令行免密模式'
                    description='当前模式直接调用本机已登录或已配置的 CLI（如 agy / codex）进行结构化分析，无需在本插件填写第三方 API Key，元数据通过本地进程通道安全交互。'
                  />
                )}

                <div className='setting-field'>
                  <div className='setting-field-label'>
                    API 地址 (Base URL)
                    {aiApiMode.startsWith('cli_') && <Tag color='processing' style={{ marginLeft: 8 }}>CLI 通道</Tag>}
                  </div>
                  <Input
                    disabled={aiApiMode.startsWith('cli_')}
                    placeholder={aiApiMode.startsWith('cli_') ? '本地命令行执行通道 (无需填写 HTTP 地址)' : '例如：https://api.openai.com/v1 或 http://localhost:11434/v1'}
                    value={aiBaseUrl}
                    onChange={e => this.setState({ aiBaseUrl: e.target.value, aiSaveMessage: '', aiTestResult: null })}
                  />
                </div>

                <div className='setting-field'>
                  <div className='setting-field-label'>
                    API Key (接口密钥)
                    {aiApiMode.startsWith('cli_') && <Tag color='success' style={{ marginLeft: 8 }}>CLI 免密模式</Tag>}
                  </div>
                  <Input.Password
                    disabled={aiApiMode.startsWith('cli_')}
                    placeholder={aiApiMode.startsWith('cli_') ? '本地 CLI 自动使用已认证会话，无需配置 API Key' : '填入 API Key（Ollama 本地私有模型可填任意字符）'}
                    value={aiApiMode.startsWith('cli_') ? '' : aiApiKey}
                    onChange={e => this.setState({ aiApiKey: e.target.value, aiSaveMessage: '', aiTestResult: null })}
                  />
                  <div className='setting-field-help'>
                    {aiApiMode.startsWith('cli_')
                      ? '直接通过本机命令行进程调用，使用本地 CLI 已认证会话，免输入第三方 API Key，密码绝不出境。'
                      : '保存后保存在本地存储中，在“AI 智能导入”的导入和管理功能中自动生效。'}
                  </div>
                </div>

                <div className='setting-cloud-row'>
                  <div className='setting-field'>
                    <div className='setting-field-label'>接口协议类型</div>
                    <Select
                      value={aiApiMode}
                      onChange={this.handleAiApiModeChange}
                      options={[
                        { value: 'responses', label: 'Responses 结构化 (OpenAI 推荐)' },
                        { value: 'chat_completions', label: 'Chat Completions 标准 (DeepSeek/Qwen/Kimi/Ollama)' },
                        { value: 'cli_agy', label: 'Antigravity CLI (本地 agy 免密)' },
                        { value: 'cli_codex', label: 'Codex CLI (本地 codex 免密)' }
                      ]}
                    />
                  </div>
                  <div className='setting-field'>
                    <div className='setting-field-label'>默认 AI 模型</div>
                    <div className='setting-ai-model-box'>
                      <AutoComplete
                        value={aiModel}
                        options={aiModels.map(m => ({ value: m }))}
                        filterOption={(input, option) => (option?.value || '').toLowerCase().includes(input.toLowerCase())}
                        onChange={v => this.setState({ aiModel: v, aiSaveMessage: '', aiTestResult: null })}
                        placeholder='输入或选择模型'
                      />
                      <Button loading={aiModelLoading} onClick={this.handleFetchModelsOnly} title={aiApiMode.startsWith('cli_') ? '检测本地 CLI 模型' : '从服务器拉取模型列表'}>
                        刷新
                      </Button>
                    </div>
                  </div>
                </div>

                {aiTestResult && (
                  <Alert
                    type={aiTestResult.success ? 'success' : 'error'}
                    showIcon
                    className='setting-ai-alert'
                    message={aiTestResult.message}
                  />
                )}

                <div className='setting-ai-actions'>
                  <Button type='primary' icon={<SaveOutlined />} onClick={this.handleSaveAiSettings}>保存 AI 配置</Button>
                  <Button loading={aiTesting} icon={<ThunderboltOutlined />} onClick={this.handleTestAiConnection}>
                    {aiApiMode.startsWith('cli_') ? '测试本地 CLI 状态与同步模型' : '测试连通性并拉取模型'}
                  </Button>
                  <Button disabled={aiApiMode.startsWith('cli_') || !aiApiKey} onClick={this.handleClearAiApiKey}>清除 Key</Button>
                </div>
              </div>

              <div className='setting-panel setting-ai-info-panel'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-security' aria-hidden='true'><SafetyCertificateOutlined /></span>
                  <div className='setting-panel-title'>隐私脱敏守则与快捷直达</div>
                </div>

                <div className='setting-ai-security-box'>
                  <div className='setting-ai-sec-item'>
                    <div className='setting-ai-sec-icon is-green'><SafetyCertificateOutlined /></div>
                    <div className='setting-ai-sec-text'>
                      <strong>零密码出境承诺</strong>
                      <p>密码库中的主密码、账号密码、支付卡信息与 TOTP 双重认证密钥永远保留在本地设备，绝不包含在发往 AI 的请求中。</p>
                    </div>
                  </div>
                  <div className='setting-ai-sec-item'>
                    <div className='setting-ai-sec-icon is-blue'><RobotOutlined /></div>
                    <div className='setting-ai-sec-text'>
                      <strong>仅元数据脱敏分析</strong>
                      <p>仅在您明确勾选授权后，将所选账号的标题、网址、用户名和分组目录发送给您配置的大模型，用于整理分类和补充说明。</p>
                    </div>
                  </div>
                  <div className='setting-ai-sec-item'>
                    <div className='setting-ai-sec-icon is-purple'><ReloadOutlined /></div>
                    <div className='setting-ai-sec-text'>
                      <strong>本地生成执行与即时撤销</strong>
                      <p>所有建议变更均先以草案形式生成，经检查比对后由您点击应用。每次批量变更均支持在主界面随时“撤销最近一批”。</p>
                    </div>
                  </div>
                </div>

                <div className='setting-ai-shortcuts'>
                  <div className='setting-field-label'>快速进入 AI 功能</div>
                  <div className='setting-ai-shortcut-buttons'>
                    <Button block size='large' icon={<UploadOutlined />} onClick={() => { if (this.props.onCancel) this.props.onCancel(); if (this.props.onOpenAiImport) this.props.onOpenAiImport() }}>
                      打开 AI 智能导入与管理
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className='setting-columns'>
              <div className='setting-panel setting-appearance-panel'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-theme' aria-hidden='true'><SkinOutlined /></span>
                  <div className='setting-panel-title'>界面外观与主题风格</div>
                </div>
                <div className='setting-edge-description'>
                  设置应用界面的排印字体、色彩氛围与排版形态。设置将立即在本机生效。
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>选择风格预设</div>
                  <Select
                    style={{ width: '100%' }}
                    value={this.state.themeStyle || 'classic'}
                    onChange={this.handleThemeStyleChange}
                    options={[
                      { value: 'classic', label: '极简灰白（uTools 原生默认风格）' },
                      { value: 'windows', label: '纸本文册（Windows 经典 · 古典账册）' },
                      { value: 'extension', label: '题名检阅（扩展风格 · 现代卡片双栏）' }
                    ]}
                  />
                </div>
                <div className='setting-field' style={{ marginTop: 16 }}>
                  <div className='setting-field-label'>风格说明</div>
                  <div className='setting-field-help'>
                    {this.state.themeStyle === 'windows' && '古典中文宋体排印，温润宣纸暖底色与朱砂红印章色，细密账册质感。'}
                    {this.state.themeStyle === 'extension' && '现代系统无衬线排印，双栏卡片式题名检阅目录与圆润按键标签。'}
                    {(!this.state.themeStyle || this.state.themeStyle === 'classic') && '经典灰白背景，Ant Design 原生色彩与多级树形目录排版。'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'system' && (
            <div className='setting-columns'>
              <div className='setting-panel setting-diagnostic-zone'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-log' aria-hidden='true'><FileSearchOutlined /></span>
                  <div className='setting-panel-title'>诊断日志</div>
                </div>
                <div className='setting-edge-description'>
                  日志只记录操作阶段、数量、耗时和错误摘要，不会保存开门密码、帐号密码或 WebDAV 凭据。出现白屏、同步失败或自动填充异常时可以复制日志排查。
                </div>
                <div className='setting-edge-actions'>
                  <Button onClick={this.handleOpenDiagnostics}>查看诊断日志</Button>
                  <Button onClick={this.handleCopyDiagnostics}>复制日志</Button>
                </div>
              </div>

              <div className='setting-panel setting-danger-zone'>
                <div className='setting-panel-header'>
                  <span className='setting-panel-icon setting-panel-icon-danger' aria-hidden='true'><DeleteOutlined /></span>
                  <div className='setting-danger-title'>清空数据</div>
                </div>
                <div className='setting-edge-description'>
                  清空后会彻底删除所有本地分组、帐号和开门密码，此操作不可撤销。
                </div>
                <div className='setting-field'>
                  <div className='setting-field-label'>输入当前开门密码确认</div>
                  <Input.Password
                    status={clearPasswordVerifyFail ? 'error' : ''}
                    placeholder='再次输入当前开门密码'
                    value={clearPassword}
                    onChange={this.handleClearPasswordChange}
                  />
                  <div className={'setting-field-help' + ((clearPasswordVerifyFail || clearError) ? ' setting-field-error' : '')}>
                    {clearPasswordVerifyFail ? '密码错误，无法清空数据' : (clearError || '')}
                  </div>
                </div>
                <div className='setting-edge-actions'>
                  <Button danger block disabled={!clearPassword || clearPasswordVerifyFail} onClick={this.handleShowClearConfirm}>清空所有数据</Button>
                </div>
              </div>
            </div>
          )}
        </div>
          <Modal
            open={clearConfirmOpen}
            title='确认清空所有数据?'
            okText='确认清空'
            cancelText='取消'
            okButtonProps={{ danger: true }}
            onCancel={this.handleCloseClearConfirm}
            onOk={this.handleClearData}
          >
            <div>此操作会删除所有分组、帐号、历史密码和开门密码，无法恢复。</div>
          </Modal>
          <Modal
            open={dangerousNoPasswordOpen}
            title='无密码危险模式'
            okText={dangerousNoPasswordEnabled ? '我知道了' : '确认开启'}
            cancelText='取消'
            okButtonProps={{ danger: !dangerousNoPasswordEnabled }}
            onCancel={this.handleCloseDangerousNoPassword}
            onOk={dangerousNoPasswordEnabled ? this.handleCloseDangerousNoPassword : this.handleEnableDangerousNoPassword}
          >
            <div className='setting-danger-mode'>
              <div className='setting-danger-mode-warning'>
                开启后，本机进入插件将不再要求输入开门密码。任何能使用这台电脑和当前 uTools 数据的人，都可能直接查看密码记录。
              </div>
              <div className='setting-danger-mode-row'>
                <span>当前状态</span>
                <Switch checked={dangerousNoPasswordEnabled} onChange={(checked) => { if (!checked) this.handleDisableDangerousNoPassword() }} />
              </div>
              {!dangerousNoPasswordEnabled && (
                <div className='setting-field'>
                  <div className='setting-field-label'>输入当前开门密码确认开启</div>
                  <Input.Password
                    autoFocus
                    status={dangerousNoPasswordVerifyFail ? 'error' : ''}
                    placeholder='当前开门密码'
                    value={dangerousNoPasswordPassword}
                    onChange={this.handleDangerousNoPasswordChange}
                  />
                  <div className='setting-field-help'>{dangerousNoPasswordVerifyFail ? '密码错误，无法开启危险模式' : '开启后会在本机保存免密解密密钥。'}</div>
                </div>
              )}
              {dangerousNoPasswordEnabled && (
                <Button danger block onClick={this.handleDisableDangerousNoPassword}>关闭无密码危险模式</Button>
              )}
            </div>
          </Modal>
          <Modal
            open={diagnosticOpen}
            title='诊断日志'
            width={720}
            footer={[
              <Button key='clear' onClick={this.handleClearDiagnostics}>清空日志</Button>,
              <Button key='refresh' onClick={this.handleRefreshDiagnostics}>刷新</Button>,
              <Button key='copy' type='primary' onClick={this.handleCopyDiagnostics}>复制</Button>,
              <Button key='close' onClick={this.handleCloseDiagnostics}>关闭</Button>
            ]}
            onCancel={this.handleCloseDiagnostics}
          >
            <pre className='setting-diagnostic-log'>{diagnosticText}</pre>
          </Modal>
          <Modal
            open={restoreConfirmOpen}
            title='确认从云端恢复?'
            okText='确认恢复'
            cancelText='取消'
            okButtonProps={{ danger: true }}
            onCancel={this.handleCloseRestoreConfirm}
            onOk={this.handleWebdavRestore}
          >
            <div className='setting-restore-preview'>
              <div>云恢复会用 WebDAV 备份文件覆盖当前本地数据，当前本地数据将被替换。</div>
              {restoreFileUrl && <div className='setting-restore-source'>来源文件：{restoreFileUrl.split('/').filter(Boolean).pop()}</div>}
              {restorePreview && (
                <div className='setting-restore-stats'>
                  <div><span>备份时间</span><strong>{this.formatBackupAt(restorePreview.backupAt)}</strong></div>
                  <div><span>文档数量</span><strong>{restorePreview.docCount}</strong></div>
                  <div><span>分组数量</span><strong>{restorePreview.groupCount}</strong></div>
                  <div><span>账号数量</span><strong>{restorePreview.accountCount}</strong></div>
                </div>
              )}
            </div>
          </Modal>
        </div>)
  }
}
