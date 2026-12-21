import { readAiCredential } from './aiCredential'
import { buildImportDraft, classifyBrowserLocally, mergeBrowserCredentials, normalizeMatchText } from './aiImportDraft'
import React from 'react'
import MarkdownMessage from './MarkdownMessage'
import { Alert, AutoComplete, Button, Checkbox, Empty, Input, Modal, Segmented, Select, Spin, Tag, Tooltip } from 'antd'
import {
  BranchesOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FolderOutlined,
  HistoryOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SendOutlined,
  SettingOutlined,
  TagOutlined,
  ThunderboltOutlined,
  UndoOutlined,
  UploadOutlined,
  UserOutlined
} from '@ant-design/icons'

const PROMPT_SUGGESTIONS = [
  { icon: <FolderOutlined />, label: '整理未分组', prompt: '按用途整理分组，把未分组的账号归类到对应分组中' },
  { icon: <TagOutlined />, label: '批量打标签', prompt: '根据账号标题、域名和说明为账号批量添加简洁分类标签' },
  { icon: <EditOutlined />, label: '完善说明网址', prompt: '检查账号列表，补充常见账号说明、网址格式并标记常用收藏' },
  { icon: <BranchesOutlined />, label: '查重与层级', prompt: '检查重复或相似的账号，并帮我规划合理的分组层级' }
]

const LABELS = {
  create_group: '创建分组',
  rename_group: '重命名分组',
  move_group: '移动分组',
  move_account: '移动账号',
  update_account: '修改资料',
  replace_password: '修改密码',
  delete_account: '删除账号',
  delete_group: '删除分组'
}

const FIELDS = {
  title: '标题',
  username: '用户名',
  link: '网址',
  remark: '说明',
  tags: '标签',
  favorite: '收藏'
}

const isWideViewport = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 960px)').matches

const parseTagTokens = (value) =>
  String(value || '')
    .split(/[,，、;；\s/]+/)
    .map(item => item.trim().replace(/^#/, ''))
    .filter(Boolean)

const getOperationCategory = (op) => {
  if (!op || !op.type) return 'account'
  if (op.type.startsWith('delete_')) return 'delete'
  if (op.type === 'replace_password') return 'password'
  if (op.type === 'create_group' || op.type === 'rename_group' || op.type === 'move_group' || op.type === 'move_account') return 'group'
  return 'account'
}

const initial = (props = {}) => {
  const desktopAi = Boolean(props.desktopAi)
  const aiSettings = props.aiSettings || {}
  const accountIds = props.accountIds || []
  const initialGroupId = props.groupId || ''
  let defaultScope = 'all'
  if (initialGroupId) {
    defaultScope = 'group'
  } else if (accountIds.length > 0) {
    defaultScope = 'selected'
  }
  return {
    scope: defaultScope,
    selectedGroupId: initialGroupId,
    tab: 'chat',
    context: null,
    messages: [],
    input: '',
    operations: [],
    selected: [],
    passwords: {},
    preview: null,
    opCategoryFilter: 'all',
    previewKind: 'vault',
    pendingFile: null,
    browserStrategy: 'local',
    fileStrategy: 'ai',
    importDraft: null,
    importFilter: 'all',
    importSearch: '',
    batchGroupInput: '',
    dragActive: false,
    externalModalOpen: false,
    externalPromptText: '',
    externalResultText: '',
    statusMessage: '',
    conversationId: '',
    history: [],
    historyOpen: false,
    busy: false,
    batchProgress: null,
    error: '',
    canUndo: false,
    isWide: isWideViewport(),
    configured: desktopAi ? Boolean(aiSettings.configured) : false,
    apiKey: desktopAi ? '' : (aiSettings.apiKey ?? readAiCredential()),
    baseUrl: aiSettings.baseUrl ?? (desktopAi ? 'https://api.openai.com/v1' : window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1'),
    apiMode: aiSettings.apiMode ?? (desktopAi ? 'responses' : window.localStorage.getItem('aiImport.apiMode') || 'responses'),
    model: aiSettings.model ?? (desktopAi ? 'gpt-5' : window.localStorage.getItem('aiImport.model') || 'gpt-5')
  }
}

export default class AIVaultDialog extends React.Component {
  state = initial(this.props)
  alive = true
  requestId = 0
  retryAction = null

  getAiService = () => this.props.aiService || window.services.aiVault
  getImportServices = () => this.props.importServices || window.services

  isDialogOpen = () => this.props.open !== false

  isConfigured = () => this.props.desktopAi
    ? this.state.configured
    : Boolean(this.state.apiKey || this.state.apiMode?.startsWith('cli_'))

  componentDidMount () {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.wideQuery = window.matchMedia('(min-width: 960px)')
      this.handleMediaChange = e => {
        if (this.alive) this.setState({ isWide: Boolean(e.matches) })
      }
      if (this.wideQuery.addEventListener) this.wideQuery.addEventListener('change', this.handleMediaChange)
      else if (this.wideQuery.addListener) this.wideQuery.addListener(this.handleMediaChange)
    }
    if (this.isDialogOpen()) this.initializeSession()
  }

  initializeSession = () => {
    this.refreshContext()
    this.loadHistory()
    Promise.resolve(this.getAiService().canUndo()).then(canUndo => {
      if (this.alive) this.setState({ canUndo })
    }).catch(error => { if (this.alive) this.setState({ error: error.message }) })
  }

  componentDidUpdate (prevProps, prevState) {
    if (prevState.busy !== this.state.busy) this.props.onBusyChange?.(this.state.busy)
    if (prevProps.open === false && this.props.open !== false) {
      this.requestId++
      this.setState(initial(this.props), () => this.initializeSession())
      return
    }
    if (prevProps.open !== false && this.props.open === false) {
      this.requestId++
      if (this.confirmDialog) this.confirmDialog.destroy()
      Promise.resolve(this.getAiService().close()).catch(() => {})
      this.setState({ pendingFile: null, dragActive: false, busy: false, error: '', statusMessage: '' })
      return
    }
    if (!this.props.desktopAi && this.props.aiSettings && ['apiKey', 'baseUrl', 'apiMode', 'model'].some(key => prevProps.aiSettings?.[key] !== this.props.aiSettings[key])) {
      const { apiKey, baseUrl, apiMode, model } = this.props.aiSettings
      this.setState({ apiKey, baseUrl, apiMode, model })
    }
    if (this.props.desktopAi && prevProps.aiSettings !== this.props.aiSettings) {
      const next = this.props.aiSettings || {}
      this.setState({
        configured: Boolean(next.configured),
        baseUrl: next.baseUrl || this.state.baseUrl,
        apiMode: next.apiMode || this.state.apiMode,
        model: next.model || this.state.model
      })
    }
  }

  componentWillUnmount () {
    this.alive = false
    this.requestId++
    if (this.wideQuery) {
      if (this.wideQuery.removeEventListener) this.wideQuery.removeEventListener('change', this.handleMediaChange)
      else if (this.wideQuery.removeListener) this.wideQuery.removeListener(this.handleMediaChange)
    }
    if (this.confirmDialog) this.confirmDialog.destroy()
    Promise.resolve(this.getAiService().close()).catch(() => {})
  }

  loadHistory = async () => {
    try {
      const history = await this.getAiService().listConversations()
      if (this.alive) this.setState({ history })
    } catch (error) {
      if (this.alive) this.setState({ error: error.message })
    }
  }

  getAvailableGroups = () => {
    if (this.props.groups && this.props.groups.length > 0) {
      return this.props.groups.map(g => ({ id: g._id || g.id, name: g.name }))
    }
    if (this.state.context?.destinations && this.state.context.destinations.length > 0) {
      return this.state.context.destinations
    }
    if (!this.props.desktopAi && window.utools?.db?.allDocs) {
      try {
        const docs = window.utools.db.allDocs('group/')
        if (Array.isArray(docs)) {
          return docs.map(g => ({ id: g._id, name: g.name }))
        }
      } catch (e) {}
    }
    return []
  }

  getGroupPathOptions = () => {
    if (Array.isArray(this.props.groupPaths) && this.props.groupPaths.length > 0) {
      return this.props.groupPaths.map(path => ({ value: path }))
    }
    const destinations = this.state.context?.destinations || []
    if (!destinations.length) return []
    const byId = new Map(destinations.map(g => [g.id, g]))
    const paths = []
    for (const group of destinations) {
      const parts = []
      const seen = new Set()
      let current = group
      while (current && !seen.has(current.id)) {
        seen.add(current.id)
        parts.unshift(current.name)
        current = current.parentId ? byId.get(current.parentId) : null
      }
      if (parts.length) paths.push({ value: parts.join(' / ') })
    }
    return paths
  }

  refreshContext = async (nextScope = this.state.scope, nextGroupId = this.state.selectedGroupId, { preserveOperations = false } = {}) => {
    const requestId = ++this.requestId
    this.retryAction = null
    try {
      const scope = nextScope
      const groupId = nextGroupId || ''
      const accountIds = this.props.accountIds || []
      this.setState({ scope, selectedGroupId: groupId, context: null, busy: true, error: '' })
      const context = await this.getAiService().context({ scope, groupId, accountIds })
      if (!this.alive || requestId !== this.requestId) return null
      this.setState({
        scope,
        selectedGroupId: groupId,
        context,
        ...(preserveOperations ? {} : { operations: [], selected: [], preview: null, passwords: {}, opCategoryFilter: 'all' }),
        busy: false
      })
      return context
    } catch (error) {
      if (!this.alive || requestId !== this.requestId) return null
      this.setState({
        scope: nextScope,
        selectedGroupId: nextGroupId,
        context: null,
        operations: [],
        selected: [],
        preview: null,
        passwords: {},
        error: error.message,
        busy: false
      })
      return null
    }
  }

  saveHistory = async (messages, operations, result = '') => {
    const conversationId = await this.getAiService().saveConversation({ id: this.state.conversationId, messages, operations, result })
    if (this.alive) this.setState({ conversationId })
    await this.loadHistory()
  }

  ensureContext = async (requestId) => {
    const { scope, selectedGroupId } = this.state
    const groupId = selectedGroupId || this.props.groupId || ''
    const accountIds = this.props.accountIds || []
    try {
      const context = await this.getAiService().context({ scope, groupId, accountIds })
      if (!this.alive || requestId !== this.requestId) return null
      this.setState({ context })
      return context
    } catch (error) {
      if (this.alive && requestId === this.requestId) this.setState({ context: null, error: error.message })
      return null
    }
  }

  trackBatchProgress = requestId => batchProgress => {
    if (this.alive && requestId === this.requestId) this.setState({ batchProgress })
  }

  send = async () => {
    const { input, messages, apiKey, baseUrl, apiMode, model, busy } = this.state
    if (busy || this.state.pendingFile || !input.trim()) return
    if (!this.isConfigured()) {
      return this.setState({ error: this.props.desktopAi ? '请先在应用设置中配置 AI API 或选择本地 CLI' : '请先在系统设置中配置 AI API Key 或本地 CLI' })
    }
    if (messages.length > 98) return this.setState({ error: '每个对话最多 100 条消息，请新建对话' })

    const nextMessages = [...messages, { role: 'user', content: input.trim() }]
    const requestId = ++this.requestId
    this.retryAction = this.send
    this.setState({ busy: true, batchProgress: null, error: '', statusMessage: '' })
    try {
      const context = await this.ensureContext(requestId)
      if (!context?.contextToken) return
      const request = {
        contextToken: context.contextToken,
        scope: this.state.scope,
        groupId: this.state.selectedGroupId || this.props.groupId || '',
        accountIds: this.props.accountIds || [],
        messages: nextMessages,
        previousOperations: this.state.operations
      }
      if (!this.props.desktopAi) Object.assign(request, { apiKey, baseUrl, apiMode, model })
      const result = await this.getAiService().analyze(request, this.trackBatchProgress(requestId))
      if (!this.alive || requestId !== this.requestId) return
      const complete = [...nextMessages, { role: 'assistant', content: result.reply }]
      this.setState({
        messages: complete,
        input: '',
        operations: result.operations,
        selected: result.operations.map((_, i) => i),
        preview: result.preview,
        passwords: {},
        opCategoryFilter: 'all',
        previewKind: 'vault',
        importDraft: null
      }, () => {
        this.saveHistory(complete, result.operations).catch(error => {
          if (this.alive) this.setState({ error: '草案已生成，但对话保存失败：' + error.message })
        })
      })
    } catch (error) {
      if (this.alive && requestId === this.requestId) this.setState({ error: error.message || 'AI 请求失败，请检查连接设置' })
    } finally {
      if (this.alive && requestId === this.requestId) this.setState({ busy: false, batchProgress: null })
    }
  }

  handleSelectFile = () => {
    if (this.fileInputRef) {
      this.fileInputRef.value = ''
      this.fileInputRef.click()
    }
  }

  processIncomingFile = async (file) => {
    if (!file) return
    const importServices = this.getImportServices()
    try {
      const rawContent = await file.text()
      if (!String(rawContent || '').trim()) {
        this.setState({ error: '所选文件内容为空' })
        return
      }
      const lowerName = String(file.name || '').toLowerCase()
      if (lowerName.endsWith('.csv') && importServices?.prepareBrowserPasswordImport) {
        try {
          const prepared = await importServices.prepareBrowserPasswordImport({ fileName: file.name, content: rawContent })
          this.setState({
            pendingFile: {
              fileName: prepared.fileName || file.name,
              rawContent,
              sourceType: 'browser_password',
              content: prepared.content,
              count: prepared.count,
              credentials: prepared.credentials || []
            },
            browserStrategy: 'local',
            error: '',
            statusMessage: ''
          })
          return
        } catch (error) {
          this.setState({ pendingFile: null, error: error.message || '无法识别密码 CSV，请检查表头和文件格式' })
          return
        }
      }
      this.setState({
        pendingFile: {
          fileName: file.name,
          rawContent,
          sourceType: 'file',
          content: rawContent,
          count: 0,
          credentials: []
        },
        fileStrategy: this.isConfigured() ? 'ai' : 'local',
        error: '',
        statusMessage: ''
      })
    } catch (error) {
      this.setState({ error: error.message || '文件读取失败，请确认编码为 UTF-8' })
    }
  }

  handleFileChange = async (e) => {
    const file = e.target.files && e.target.files[0]
    await this.processIncomingFile(file)
  }

  handleDragOver = (e) => {
    if (this.state.busy || this.state.historyOpen) return
    e.preventDefault()
    e.stopPropagation()
    if (!this.state.dragActive) this.setState({ dragActive: true })
  }

  handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      if (this.state.dragActive) this.setState({ dragActive: false })
    }
  }

  handleDrop = async (e) => {
    e.preventDefault()
    e.stopPropagation()
    this.setState({ dragActive: false })
    if (this.state.busy || this.state.historyOpen) return
    const file = e.dataTransfer?.files?.[0]
    if (file) await this.processIncomingFile(file)
  }

  clearPendingFile = () => this.setState({ pendingFile: null, error: '' })

  getActiveImportSource = () => {
    const { pendingFile, input } = this.state
    if (pendingFile) {
      return {
        sourceType: pendingFile.sourceType,
        fileName: pendingFile.fileName,
        content: pendingFile.content,
        credentials: pendingFile.credentials || [],
        isFile: true
      }
    }
    return {
      sourceType: 'text',
      fileName: '',
      content: input.trim(),
      credentials: [],
      isFile: false
    }
  }

  applyParsedImportResult = async (rawResult, sourceType, credentials, userLabel) => {
    const merged = mergeBrowserCredentials(rawResult, sourceType, credentials)
    const draft = await buildImportDraft(merged, {
      sourceType,
      existingAccounts: this.props.existingAccounts || [],
      classifyBrowserImport: this.props.classifyBrowserImport
    })
    const summaryText = merged.summary || `已识别 ${draft.draftAccounts.length} 条可导入账号`
    const appendedMessages = userLabel
      ? [
          ...this.state.messages,
          { role: 'user', content: userLabel },
          { role: 'assistant', content: `${summaryText}。请检查调整预览并确认导入。` }
        ]
      : this.state.messages
    if (!this.alive) return
    this.setState({
      messages: appendedMessages,
      importDraft: { result: merged, ...draft },
      previewKind: 'import',
      tab: 'preview',
      importFilter: 'all',
      importSearch: '',
      batchGroupInput: '',
      pendingFile: null,
      input: '',
      error: '',
      statusMessage: ''
    })
  }

  analyzeImport = async () => {
    const { busy, browserStrategy, fileStrategy, apiKey, baseUrl, apiMode, model, input } = this.state
    if (busy) return
    this.retryAction = this.analyzeImport
    const source = this.getActiveImportSource()
    if (!source.content) {
      return this.setState({ error: '请先选择文件或输入要识别的账号文本' })
    }
    const importServices = this.getImportServices()
    if (!importServices) return this.setState({ error: '当前环境暂不支持导入分析' })

    const useLocalBrowser = source.sourceType === 'browser_password' && browserStrategy === 'local'
    const useLocalText = source.sourceType !== 'browser_password' && (fileStrategy === 'local' || !this.isConfigured())

    if (!useLocalBrowser && !useLocalText) {
      const isCli = apiMode?.startsWith('cli_')
      if (!this.props.desktopAi && !apiKey && !isCli) {
        return this.setState({ error: '请先在设置中配置 AI API Key，或切换为本地规则解析' })
      }
      if (!this.props.desktopAi && isCli && !model.trim()) {
        return this.setState({ error: '请先选择或填写 CLI 模型名称' })
      }
    }

    const requestId = ++this.requestId
    this.setState({ busy: true, batchProgress: null, error: '', statusMessage: '' })
    try {
      let result = null
      if (useLocalBrowser && importServices.parseBrowserCsvHeuristically) {
        result = importServices.parseBrowserCsvHeuristically({ fileName: source.fileName, content: source.content })
      } else if (useLocalText && importServices.parseHeuristicAccounts) {
        result = importServices.parseHeuristicAccounts({ sourceType: source.sourceType, fileName: source.fileName, content: source.content })
        if (!result || !result.accounts?.length) {
          throw new Error(this.isConfigured()
            ? '本地规则未识别到明确账号字段，建议改用“AI 智能提取”'
            : '本地规则未识别到明确账号字段；可在设置中配置 AI，或使用“外部 AI”辅助解析')
        }
      } else {
        const aiPayload = {
          sourceType: source.sourceType,
          fileName: source.fileName,
          content: source.sourceType === 'browser_password' ? this.state.pendingFile.rawContent : source.content,
          groupingHint: source.isFile ? input.trim() : ''
        }
        if (!this.props.desktopAi) Object.assign(aiPayload, { apiKey, baseUrl, apiMode, model })
        result = await importServices.analyzeImportWithAI(aiPayload, this.trackBatchProgress(requestId))
      }

      if (!this.alive || requestId !== this.requestId) return
      const userLabel = source.isFile
        ? `解析导入文件：${source.fileName}`
        : `提取文本导入账号（${source.content.length} 字符）`
      await this.applyParsedImportResult(result, source.sourceType, source.credentials, userLabel)
    } catch (error) {
      if (this.alive && requestId === this.requestId) {
        this.setState({ error: error.message || '导入分析失败' })
      }
    } finally {
      if (this.alive && requestId === this.requestId) this.setState({ busy: false, batchProgress: null })
    }
  }

  handleGenerateExternalPrompt = () => {
    const source = this.getActiveImportSource()
    const importServices = this.getImportServices()
    try {
      const promptText = importServices.buildAiImportPrompt({
        sourceType: source.sourceType,
        fileName: source.fileName,
        content: source.sourceType === 'browser_password' ? this.state.pendingFile.rawContent : source.content,
        groupingHint: source.isFile ? this.state.input.trim() : ''
      })
      this.setState({ externalPromptText: promptText, error: '' })
    } catch (error) {
      this.setState({ error: error.message || '生成提示词失败' })
    }
  }

  handleParseExternalResult = async () => {
    const { externalResultText } = this.state
    const source = this.getActiveImportSource()
    const importServices = this.getImportServices()
    if (!externalResultText.trim()) return this.setState({ error: '请先粘贴外部 AI 返回的 JSON 结果' })
    try {
      const parsed = importServices.parseExternalAiImportResult({
        text: externalResultText,
        sourceType: source.sourceType,
        fileName: source.fileName,
        content: this.state.externalPromptText ? (source.sourceType === 'browser_password' ? this.state.pendingFile.rawContent : source.content) : ''
      })
      await this.applyParsedImportResult(parsed, source.sourceType, source.credentials, '导入外部 AI 返回结果')
      if (this.alive) this.setState({ externalModalOpen: false, externalResultText: '' })
    } catch (error) {
      this.setState({ error: error.message || '外部结果解析失败' })
    }
  }

  handleDraftAccountChange = (index, field, value) => {
    this.setState(prev => {
      if (!prev.importDraft) return null
      const draftAccounts = prev.importDraft.draftAccounts.slice()
      draftAccounts[index] = { ...draftAccounts[index], [field]: value }
      return { importDraft: { ...prev.importDraft, draftAccounts }, error: '' }
    })
  }

  handleDraftGroupPathChange = (index, value) => {
    const groupPath = String(value || '')
      .split('/')
      .map(item => item.trim())
      .filter(Boolean)
      .slice(0, 3)
    this.handleDraftAccountChange(index, 'group_path', groupPath)
  }

  handleDecisionChange = (index, value) => {
    this.setState(prev => {
      if (!prev.importDraft) return null
      const accountDecisions = prev.importDraft.accountDecisions.slice()
      accountDecisions[index] = { ...accountDecisions[index], action: value, selected: value !== 'skip' }
      return { importDraft: { ...prev.importDraft, accountDecisions }, error: '' }
    })
  }

  handleDecisionSelect = (index, checked) => {
    this.setState(prev => {
      if (!prev.importDraft) return null
      const accountDecisions = prev.importDraft.accountDecisions.slice()
      const current = accountDecisions[index]
      accountDecisions[index] = {
        ...current,
        selected: checked,
        ...(checked && current.action === 'skip' ? { action: 'create' } : {})
      }
      return { importDraft: { ...prev.importDraft, accountDecisions }, error: '' }
    })
  }

  handleRemoveDraftAccount = (index) => {
    this.setState(prev => {
      if (!prev.importDraft) return null
      return {
        importDraft: {
          ...prev.importDraft,
          draftAccounts: prev.importDraft.draftAccounts.filter((_, idx) => idx !== index),
          accountDecisions: prev.importDraft.accountDecisions.filter((_, idx) => idx !== index)
        }
      }
    })
  }

  handleSelectAllDraft = () => {
    this.setState(prev => {
      if (!prev.importDraft) return null
      const isBrowser = prev.importDraft.result?.meta?.sourceType === 'browser_password'
      const selectable = prev.importDraft.accountDecisions.filter(item =>
        isBrowser ? !['duplicate', 'invalid'].includes(item.browserAction) : item.action !== 'skip'
      )
      const allSelected = selectable.length > 0 && selectable.every(item => item.selected)
      return {
        importDraft: {
          ...prev.importDraft,
          accountDecisions: prev.importDraft.accountDecisions.map(item => {
            if (isBrowser && ['duplicate', 'invalid'].includes(item.browserAction)) return { ...item, selected: false }
            if (!isBrowser && item.action === 'skip') return { ...item, selected: false }
            return { ...item, selected: !allSelected }
          })
        }
      }
    })
  }

  handleApplyBatchImportGroup = () => {
    const rawPath = this.state.batchGroupInput
    const groupPath = String(rawPath || '').split('/').map(s => s.trim()).filter(Boolean).slice(0, 3)
    if (!groupPath.length) return this.setState({ error: '请输入目标分组路径' })
    this.setState(prev => {
      if (!prev.importDraft) return null
      const nextAccounts = prev.importDraft.draftAccounts.map((acc, idx) =>
        prev.importDraft.accountDecisions[idx]?.selected ? { ...acc, group_path: groupPath } : acc
      )
      const nextGroupsMap = new Map((prev.importDraft.draftGroups || []).map(g => [g.path.join('/'), g]))
      if (!nextGroupsMap.has(groupPath.join('/'))) {
        nextGroupsMap.set(groupPath.join('/'), { path: groupPath, reason: '批量调整目标分组' })
      }
      return {
        importDraft: {
          ...prev.importDraft,
          draftAccounts: nextAccounts,
          draftGroups: Array.from(nextGroupsMap.values())
        },
        batchGroupInput: '',
        error: ''
      }
    })
  }

  clearImportDraft = () => {
    this.setState({ importDraft: null, previewKind: 'vault', importFilter: 'all', importSearch: '', batchGroupInput: '', error: '' })
  }

  commitImport = async () => {
    const { importDraft, busy } = this.state
    if (!importDraft || busy || typeof this.props.onImport !== 'function') return
    const { result, draftGroups, draftAccounts, accountDecisions } = importDraft
    const browser = result?.meta?.sourceType === 'browser_password'
    const selectedIndexes = accountDecisions
      .map((decision, index) => (decision.selected && decision.action !== 'skip' ? index : -1))
      .filter(index => index !== -1)
    if (draftGroups.length === 0 && selectedIndexes.length === 0) {
      return this.setState({ error: '请至少保留一条要导入的账号记录' })
    }
    this.setState({ busy: true, error: '', statusMessage: '' })
    try {
      if (browser) {
        const selected = selectedIndexes.map(index => draftAccounts[index])
        const rows = this.props.classifyBrowserImport
          ? await this.props.classifyBrowserImport(selected)
          : classifyBrowserLocally(selected, this.props.existingAccounts || []).rows
        if (rows.some(row => row.action === 'duplicate' || row.action === 'invalid')) {
          throw new Error('所选记录含重复账号或空密码，请重新检查预览')
        }
        if (rows.some((row, index) => row.action === 'review' && accountDecisions[selectedIndexes[index]].browserAction !== 'review')) {
          throw new Error('网站或账号有变化，请重新分析并确认密码不同的记录')
        }
      }
      await this.props.onImport({
        source: browser ? 'browser_password' : undefined,
        summary: result.summary,
        confidence: result.confidence,
        warnings: result.warnings,
        meta: result.meta,
        groups: draftGroups,
        accounts: selectedIndexes.map(index => ({
          ...draftAccounts[index],
          action: accountDecisions[index].action,
          ...(browser ? { reviewed: accountDecisions[index].browserAction === 'review' } : {}),
          targetId: accountDecisions[index].targetId
        }))
      })
      if (!this.alive) return
      const doneText = `已成功导入 ${selectedIndexes.length} 条账号到密码库`
      this.setState(prev => ({
        busy: false,
        importDraft: null,
        previewKind: 'vault',
        statusMessage: doneText,
        messages: [...prev.messages, { role: 'assistant', content: doneText }]
      }))
      if (this.props.onApplied) await this.props.onApplied()
      await this.refreshContext()
    } catch (error) {
      if (this.alive) this.setState({ busy: false, error: error.message || '导入失败' })
    }
  }

  editOperation = (index, field, value) => {
    const operations = this.state.operations.map((op, i) => i === index ? { ...op, [field]: value } : op)
    this.setState({ operations, preview: null, error: '' })
  }

  selectOperation = (index, checked) => {
    this.setState({
      selected: checked ? [...new Set([...this.state.selected, index])] : this.state.selected.filter(i => i !== index),
      preview: null,
      error: ''
    })
  }

  fillAllPasswords = async () => {
    const replaceOps = this.state.operations.filter(op => op.type === 'replace_password')
    if (!replaceOps.length) return
    try {
      const nextPasswords = { ...this.state.passwords }
      for (const op of replaceOps) {
        if (!nextPasswords[op.id]) {
          nextPasswords[op.id] = await this.getAiService().randomPassword()
        }
      }
      if (this.alive) this.setState({ passwords: nextPasswords, error: '' })
    } catch (error) {
      if (this.alive) this.setState({ error: error.message })
    }
  }

  validate = async () => {
    try {
      const operations = this.state.operations.filter((_, i) => this.state.selected.includes(i))
      const preview = await this.getAiService().validate({
        contextToken: this.state.context?.contextToken,
        scope: this.state.scope,
        groupId: this.state.selectedGroupId || this.props.groupId || '',
        accountIds: this.props.accountIds || [],
        operations
      })
      if (this.alive) this.setState({ preview, error: '' })
      return preview
    } catch (error) {
      if (this.alive) this.setState({ preview: null, error: error.message })
      return null
    }
  }

  apply = async () => {
    const preview = await this.validate()
    if (!preview || !preview.rows.length) return
    const execute = async () => {
      try {
        const result = await this.getAiService().apply({
          previewToken: preview.previewToken,
          passwords: this.state.passwords,
          confirmedDeletes: preview.deleteCount > 0
        })
        this.setState({
          canUndo: true,
          operations: [],
          selected: [],
          preview: null,
          passwords: {},
          opCategoryFilter: 'all',
          statusMessage: `已应用 ${result.count} 条记录调整`
        })
        await this.props.onApplied()
        await this.refreshContext()
        try {
          await this.saveHistory(this.state.messages, [], '已应用 ' + result.count + ' 条记录调整')
        } catch (error) {
          this.setState({ error: '调整已完成，但结果保存失败：' + error.message })
        }
      } catch (error) {
        if (error.code === 'AI_RECOVERY_REQUIRED') { await this.props.onRecoveryRequired(); return }
        if (error.message.includes('已自动恢复原数据')) { await this.props.onApplied(); await this.refreshContext() }
        this.setState({ error: error.message, preview: null, passwords: {} })
      }
    }
    if (preview.deleteCount) {
      this.confirmDialog = Modal.confirm({
        title: '确认删除记录？',
        content: '本次将删除 ' + preview.deleteCount + ' 条账号或空分组。请核对调整预览。',
        okText: '确认删除并应用',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: async () => { if (this.alive) await execute() }
      })
    } else {
      execute()
    }
  }

  undo = async () => {
    try {
      await this.getAiService().undoLast()
      this.setState({ canUndo: false, statusMessage: '已撤销最近一批调整' })
      await this.props.onApplied()
      await this.refreshContext()
      try {
        await this.saveHistory(this.state.messages, [], '最近一批调整已撤销')
      } catch (error) {
        this.setState({ error: '撤销已完成，但结果保存失败：' + error.message })
      }
    } catch (error) {
      if (error.code === 'AI_RECOVERY_REQUIRED') { await this.props.onRecoveryRequired(); return }
      this.setState({ error: error.message })
    }
  }

  newConversation = () => {
    this.requestId++
    this.retryAction = null
    this.setState({
      messages: [],
      input: '',
      conversationId: '',
      operations: [],
      passwords: {},
      preview: null,
      selected: [],
      opCategoryFilter: 'all',
      pendingFile: null,
      importDraft: null,
      previewKind: 'vault',
      statusMessage: '',
      error: ''
    }, () => this.refreshContext())
  }

  openConversation = (conversation) => {
    const savedOps = Array.isArray(conversation.operations) ? conversation.operations : []
    this.setState({
      messages: conversation.messages || [],
      conversationId: conversation.id,
      operations: savedOps,
      selected: savedOps.map((_, idx) => idx),
      passwords: {},
      preview: null,
      opCategoryFilter: 'all',
      previewKind: 'vault',
      importDraft: null,
      pendingFile: null,
      historyOpen: false,
      tab: 'chat',
      input: '',
      statusMessage: '',
      error: ''
    }, async () => {
      await this.refreshContext(this.state.scope, this.state.selectedGroupId, { preserveOperations: savedOps.length > 0 })
      if (this.alive && savedOps.length > 0) await this.validate()
    })
  }

  deleteHistory = async (id) => {
    try {
      await this.getAiService().deleteConversation(id)
      if (this.state.conversationId === id) this.newConversation()
      await this.loadHistory()
    } catch (error) {
      this.setState({ error: error.message })
    }
  }

  renderImportPreview () {
    const { importDraft, importFilter, importSearch, batchGroupInput } = this.state
    if (!importDraft) return null
    const { result, draftGroups, draftAccounts, accountDecisions } = importDraft
    const browser = result?.meta?.sourceType === 'browser_password'
    const warnings = Array.isArray(result.warnings) ? result.warnings : []
    const groupPathOptions = this.getGroupPathOptions()
    const selectedCount = accountDecisions.filter(item => item.selected).length
    const createCount = accountDecisions.filter(item => item.action === 'create').length
    const updateCount = accountDecisions.filter(item => item.action === 'update').length
    const skipCount = accountDecisions.filter(item => item.action === 'skip').length
    const searchLower = normalizeMatchText(importSearch)

    const indexedEntries = draftAccounts
      .map((account, index) => ({ account, decision: accountDecisions[index] || { selected: true, action: 'create', targetId: '' }, index }))
      .filter(({ decision }) => importFilter === 'all' || decision.action === importFilter)
      .filter(({ account }) => {
        if (!searchLower) return true
        return [account.title, account.username, account.link, ...(account.group_path || [])]
          .join('\n')
          .toLocaleLowerCase()
          .includes(searchLower)
      })

    return (
      <div className='ai-vault-preview ai-vault-import-preview'>
        <div className='ai-vault-import-banner'>
          <div className='ai-vault-import-banner-main'>
            <CheckCircleOutlined className='ai-vault-import-banner-icon' />
            <div className='ai-vault-import-banner-text'>
              <div className='ai-vault-import-banner-title'>
                <span>{result.meta?.fileName || '提取导入预览'}</span>
                <Tag color='cyan'>{draftAccounts.length} 条记录</Tag>
                {result.meta?.localRule && <Tag color='green'>本地规则</Tag>}
                {result.meta?.fallback && <Tag color='orange'>自动降级</Tag>}
                {result.meta?.external && <Tag color='purple'>外部 AI</Tag>}
              </div>
              {result.summary && <div className='ai-vault-import-banner-desc'>{result.summary}</div>}
            </div>
          </div>
          <Button size='small' onClick={this.clearImportDraft}>清空预览</Button>
        </div>

        {warnings.length > 0 && <Alert type='warning' message={warnings.join('；')} showIcon />}

        {draftGroups.length > 0 && (
          <div className='ai-vault-import-groups'>
            <span className='ai-vault-preview-sublabel'>目标分组：</span>
            {draftGroups.map((group, idx) => (
              <Tag key={idx}>{group.path.join(' / ') || 'AI 导入'}</Tag>
            ))}
          </div>
        )}

        <div className='ai-vault-preview-toolbar'>
          <Segmented
            size='small'
            value={importFilter}
            onChange={value => this.setState({ importFilter: value })}
            options={[
              { label: `全部 (${draftAccounts.length})`, value: 'all' },
              { label: `新建 (${createCount})`, value: 'create' },
              ...(!browser && updateCount > 0 ? [{ label: `更新 (${updateCount})`, value: 'update' }] : []),
              ...(skipCount > 0 ? [{ label: `跳过 (${skipCount})`, value: 'skip' }] : [])
            ]}
          />
          <div className='ai-vault-preview-toolbar-actions'>
            <Input
              size='small'
              allowClear
              className='ai-vault-preview-search'
              prefix={<SearchOutlined />}
              placeholder='筛选标题/账号/分组'
              value={importSearch}
              onChange={e => this.setState({ importSearch: e.target.value })}
            />
            {draftAccounts.length > 0 && (
              <Button size='small' onClick={this.handleSelectAllDraft}>全选 / 反选</Button>
            )}
          </div>
        </div>

        {selectedCount > 0 && (
          <div className='ai-vault-batch-group-bar'>
            <AutoComplete
              size='small'
              className='ai-vault-batch-group-input'
              value={batchGroupInput}
              options={groupPathOptions}
              placeholder='为已选条目批量指定分组，如 工作 / 邮箱'
              onChange={value => this.setState({ batchGroupInput: value })}
            />
            <Button size='small' onClick={this.handleApplyBatchImportGroup} disabled={!batchGroupInput.trim()}>
              批量设分组 ({selectedCount})
            </Button>
          </div>
        )}

        {indexedEntries.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='当前筛选条件下没有导入条目' />
        ) : (
          indexedEntries.map(({ account, decision, index }) => (
            <div key={index} className={'ai-vault-operation ai-vault-import-card' + (decision.selected ? '' : ' is-skipped')}>
              <div className='ai-vault-operation-head'>
                <Checkbox
                  aria-label={`导入 ${account.title || '未命名账号'}`}
                  disabled={browser && ['duplicate', 'invalid'].includes(decision.browserAction)}
                  checked={decision.selected}
                  onChange={e => this.handleDecisionSelect(index, e.target.checked)}
                >
                  <Tag color={decision.action === 'update' ? 'blue' : decision.action === 'skip' ? 'default' : 'green'} className='ai-vault-op-tag'>
                    {decision.action === 'update' ? '更新' : decision.action === 'skip' ? '跳过' : '新建'}
                  </Tag>
                </Checkbox>
                <strong className='ai-vault-operation-target'>{account.title || account.username || '未命名账号'}</strong>
                <div className='ai-vault-import-card-actions'>
                  {!browser && (
                    <Segmented
                      size='small'
                      value={decision.action}
                      onChange={value => this.handleDecisionChange(index, value)}
                      options={[{ label: '新建', value: 'create' }, { label: '更新', value: 'update' }, { label: '跳过', value: 'skip' }]}
                    />
                  )}
                  <Tooltip title='移除'>
                    <Button size='small' type='text' aria-label='移除' icon={<DeleteOutlined />} onClick={() => this.handleRemoveDraftAccount(index)} />
                  </Tooltip>
                </div>
              </div>
              <div className='ai-vault-import-fields'>
                <Input size='small' value={account.title} placeholder='标题' onChange={e => this.handleDraftAccountChange(index, 'title', e.target.value)} />
                <Input size='small' value={account.username} placeholder='用户名' onChange={e => this.handleDraftAccountChange(index, 'username', e.target.value)} />
                <Input.Password size='small' value={account.password} placeholder='密码' onChange={e => this.handleDraftAccountChange(index, 'password', e.target.value)} />
                <AutoComplete
                  size='small'
                  value={(account.group_path || []).join(' / ')}
                  options={groupPathOptions}
                  placeholder='分组，如 工作 / 邮箱'
                  onChange={value => this.handleDraftGroupPathChange(index, value)}
                />
                <Input size='small' value={account.link} placeholder='登录地址' onChange={e => this.handleDraftAccountChange(index, 'link', e.target.value)} />
                <Input size='small' value={account.remark} placeholder='备注' onChange={e => this.handleDraftAccountChange(index, 'remark', e.target.value)} />
              </div>
              {decision.action === 'update' && decision.targetId && (
                <div className='ai-vault-import-note'>将更新已有账号「{decision.targetTitle || '未命名'}」（{decision.duplicateReason}）</div>
              )}
              {decision.action === 'update' && !decision.targetId && (
                <div className='ai-vault-import-note is-warn'>本地无匹配账号，将按新建保存</div>
              )}
              {decision.action === 'skip' && decision.duplicateReason && (
                <div className='ai-vault-import-note'>{decision.duplicateReason}</div>
              )}
            </div>
          ))
        )}
      </div>
    )
  }

  renderPreview () {
    if (this.state.previewKind === 'import' && this.state.importDraft) {
      return this.renderImportPreview()
    }
    const { operations, selected, passwords, context, opCategoryFilter } = this.state
    const targets = [
      { value: '', label: '顶层' },
      ...(context?.destinations || []).map(g => ({ value: g.id, label: g.name + ' · ' + g.id })),
      ...operations.filter(o => o.type === 'create_group').map(o => ({ value: o.id, label: o.value || '新分组' }))
    ]
    const opColors = {
      create_group: 'green',
      rename_group: 'blue',
      move_group: 'purple',
      move_account: 'purple',
      update_account: 'cyan',
      replace_password: 'gold',
      delete_account: 'error',
      delete_group: 'error'
    }

    const counts = {
      group: operations.filter(op => getOperationCategory(op) === 'group').length,
      account: operations.filter(op => getOperationCategory(op) === 'account').length,
      password: operations.filter(op => getOperationCategory(op) === 'password').length,
      delete: operations.filter(op => getOperationCategory(op) === 'delete').length
    }
    const filterOptions = [
      { label: `全部 (${operations.length})`, value: 'all' },
      ...(counts.group > 0 ? [{ label: `分组 (${counts.group})`, value: 'group' }] : []),
      ...(counts.account > 0 ? [{ label: `资料 (${counts.account})`, value: 'account' }] : []),
      ...(counts.password > 0 ? [{ label: `改密码 (${counts.password})`, value: 'password' }] : []),
      ...(counts.delete > 0 ? [{ label: `删除 (${counts.delete})`, value: 'delete' }] : [])
    ]
    const visibleOperations = operations
      .map((op, index) => ({ op, index }))
      .filter(({ op }) => opCategoryFilter === 'all' || getOperationCategory(op) === opCategoryFilter)
    const allSelected = operations.length > 0 && selected.length === operations.length

    return (
      <div className='ai-vault-preview'>
        {operations.some(op => op.type === 'replace_password') && (
          <Alert type='info' showIcon message='修改密码仅更新本地记录，不会同步修改网站密码。' />
        )}
        {!operations.length && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description='还没有待审核调整；可在左侧提问整理密码库，或拖入 CSV / 文本提取导入'
          />
        )}
        {operations.length > 0 && (
          <div className='ai-vault-preview-toolbar'>
            {filterOptions.length > 2 ? (
              <Segmented
                size='small'
                value={opCategoryFilter}
                onChange={value => this.setState({ opCategoryFilter: value })}
                options={filterOptions}
              />
            ) : (
              <span className='ai-vault-preview-sublabel'>已选 {selected.length} / {operations.length} 项</span>
            )}
            <div className='ai-vault-preview-toolbar-actions'>
              <Button
                size='small'
                onClick={() => this.setState({
                  selected: allSelected ? [] : operations.map((_, idx) => idx),
                  preview: null
                })}
              >
                {allSelected ? '全不选' : '全选'}
              </Button>
              {counts.delete > 0 && (
                <Button
                  size='small'
                  onClick={() => this.setState({
                    selected: selected.filter(idx => !operations[idx]?.type?.startsWith('delete_')),
                    preview: null
                  })}
                >
                  不含删除
                </Button>
              )}
              {counts.password >= 2 && (
                <Button size='small' onClick={this.fillAllPasswords}>
                  填充全部随机密码
                </Button>
              )}
            </div>
          </div>
        )}
        {visibleOperations.map(({ op, index }) => {
          const account = context?.accounts.find(a => a.id === op.id)
          const group = context?.destinations.find(g => g.id === op.id)
          const label = account?.title || account?.username || group?.name || op.id
          let before = label
          if (op.type === 'update_account') {
            if (op.field === 'tags') before = (account?.tags || []).join(', ')
            else if (op.field === 'favorite') before = account?.favorite ? '已收藏' : '未收藏'
            else before = account?.[op.field]
          } else if (op.type === 'rename_group') {
            before = group?.name
          } else if (['move_account', 'move_group'].includes(op.type)) {
            before = targets.find(t => t.value === (account?.groupId || group?.parentId || ''))?.label
          } else if (op.type === 'create_group') {
            before = '未创建'
          }
          const isDanger = op.type.startsWith('delete_')
          return (
            <div key={index} className={'ai-vault-operation' + (isDanger ? ' ai-vault-operation-danger' : '')}>
              <div className='ai-vault-operation-head'>
                <Checkbox checked={selected.includes(index)} onChange={e => this.selectOperation(index, e.target.checked)}>
                  <Tag color={opColors[op.type] || 'default'} className='ai-vault-op-tag'>
                    {LABELS[op.type]}{op.field ? ' · ' + FIELDS[op.field] : ''}
                  </Tag>
                </Checkbox>
                <strong className='ai-vault-operation-target'>{label}</strong>
                {op.reason && <small className='ai-vault-reason'>{op.reason}</small>}
              </div>
              <div className='ai-vault-diff-box'>
                <div className='ai-vault-before'>
                  <span className='ai-vault-diff-label'>原：</span>
                  <span className='ai-vault-diff-val'>{op.type === 'replace_password' ? '当前密码（加密隐藏）' : before || '空'}</span>
                </div>
                {['create_group', 'rename_group', 'update_account'].includes(op.type) && (
                  <div className='ai-vault-diff-after'>
                    <span className='ai-vault-diff-label'>新：</span>
                    {op.type === 'update_account' && op.field === 'favorite' ? (
                      <Select
                        size='small'
                        aria-label='收藏状态'
                        value={String(op.value).toLowerCase() === 'false' || op.value === '0' ? 'false' : 'true'}
                        options={[{ value: 'true', label: '已收藏' }, { value: 'false', label: '未收藏' }]}
                        onChange={value => this.editOperation(index, 'value', value)}
                      />
                    ) : (
                      <div className='ai-vault-diff-after-input'>
                        <Input.TextArea
                          aria-label='调整后的内容'
                          autoSize={{ minRows: 1, maxRows: 4 }}
                          value={op.value}
                          onChange={e => this.editOperation(index, 'value', e.target.value)}
                        />
                        {op.type === 'update_account' && op.field === 'tags' && parseTagTokens(op.value).length > 0 && (
                          <div className='ai-vault-tag-chips'>
                            {parseTagTokens(op.value).map((tag, tagIdx) => <Tag key={tagIdx}>{tag}</Tag>)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {['create_group', 'move_group', 'move_account'].includes(op.type) && (
                  <div className='ai-vault-diff-after'>
                    <span className='ai-vault-diff-label'>目标：</span>
                    <Select
                      aria-label='目标分组'
                      showSearch
                      optionFilterProp='label'
                      value={op.targetId}
                      options={op.type === 'move_account' ? targets.filter(t => t.value) : targets}
                      onChange={value => this.editOperation(index, 'targetId', value)}
                    />
                  </div>
                )}
                {op.type === 'replace_password' && (
                  <div className='ai-vault-password'>
                    <Input.Password
                      aria-label='本机新密码'
                      placeholder='仅在本机输入新密码'
                      value={passwords[op.id] || ''}
                      onChange={e => this.setState({ passwords: { ...passwords, [op.id]: e.target.value } })}
                    />
                    <Button onClick={async () => {
                      try {
                        const value = await this.getAiService().randomPassword()
                        this.setState({ passwords: { ...passwords, [op.id]: value } })
                      } catch (error) { this.setState({ error: error.message }) }
                    }}>生成</Button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  renderChatPane () {
    const s = this.state
    const hasFile = Boolean(s.pendingFile)
    const isBrowserFile = s.pendingFile?.sourceType === 'browser_password'
    const usesAiGrouping = this.isConfigured() && (isBrowserFile ? s.browserStrategy : s.fileStrategy) === 'ai'
    return (
      <div
        className={'ai-vault-chat-pane' + (s.dragActive ? ' is-drag-active' : '')}
        onDragOver={this.handleDragOver}
        onDragLeave={this.handleDragLeave}
        onDrop={this.handleDrop}
      >
        <div className='ai-vault-scroll'>
          <div className='ai-vault-messages'>
            {!s.messages.length && (
              <div className='ai-vault-empty-guide'>
                <div className='ai-vault-prompt-suggestions'>
                  <span className='ai-vault-prompt-hint'>快捷指令：</span>
                  {PROMPT_SUGGESTIONS.map((item, pIdx) => (
                    <Tooltip key={pIdx} title={item.prompt} mouseEnterDelay={0.4}>
                      <Button
                        size='small'
                        icon={item.icon}
                        className='ai-vault-prompt-chip'
                        onClick={() => this.setState({ input: item.prompt })}
                      >
                        {item.label}
                      </Button>
                    </Tooltip>
                  ))}
                </div>
              </div>
            )}
            {s.messages.map((m, i) => (
              <div key={i} className={'ai-vault-message ai-vault-message-' + m.role}>
                <div className='ai-vault-message-header'>
                  {m.role === 'user' ? <UserOutlined className='ai-vault-msg-icon' /> : <RobotOutlined className='ai-vault-msg-icon' />}
                  <strong>{m.role === 'user' ? '你' : 'AI'}</strong>
                </div>
                <div className='ai-vault-message-body'>
                  {m.role === 'assistant' ? <MarkdownMessage content={m.content} /> : m.content}
                </div>
              </div>
            ))}
            {s.busy && !s.batchProgress && (
              <div role='status' className='ai-vault-status-indicator'>
                <Spin size='small' />
                <span>正在处理请求…</span>
              </div>
            )}
          </div>
        </div>

        <input
          ref={c => { this.fileInputRef = c }}
          type='file'
          accept='.csv,.txt,.md,.json,.log,.ini,.conf,.yaml,.yml,.env'
          hidden
          onChange={this.handleFileChange}
        />

        <div className='ai-vault-compose-box'>
          {s.busy && s.batchProgress && (
            <div role='status' className='ai-vault-status-indicator'>
              <Spin size='small' />
              <span>正在处理第 {s.batchProgress.batch}/{s.batchProgress.total} 批，已处理 {s.batchProgress.processed}/{s.batchProgress.accountCount} 个账号</span>
            </div>
          )}
          {hasFile && (
            <div className='ai-vault-attachment-bar'>
              <div className='ai-vault-attachment-meta'>
                <FileTextOutlined className='ai-vault-attachment-icon' />
                <span className='ai-vault-attachment-name'>{s.pendingFile.fileName}</span>
                {isBrowserFile ? (
                  <Tag color='success'>已识别 {s.pendingFile.count} 条 · 密码本机隔离</Tag>
                ) : (
                  <Tag color='processing'>文本文件</Tag>
                )}
              </div>
              <div className='ai-vault-attachment-tools'>
                {isBrowserFile ? (
                  <Segmented
                    size='small'
                    value={s.browserStrategy}
                    onChange={value => this.setState({ browserStrategy: value, error: '' })}
                    options={[{ label: '本地规则（推荐）', value: 'local' }, { label: 'AI 归类', value: 'ai' }]}
                  />
                ) : (
                  <Segmented
                    size='small'
                    value={s.fileStrategy}
                    onChange={value => this.setState({ fileStrategy: value, error: '' })}
                    options={[{ label: 'AI 归类', value: 'ai' }, { label: '本地规则', value: 'local' }]}
                  />
                )}
                <Button size='small' type='text' aria-label='移除附件' icon={<CloseOutlined />} onClick={this.clearPendingFile} />
              </div>
            </div>
          )}

          <Input.TextArea
            aria-label='管理指令'
            bordered={false}
            className='ai-vault-compose-textarea'
            placeholder={hasFile
              ? usesAiGrouping ? '可选：补充归类要求，不要填写密码或密钥' : '本地规则按原分组或网址归类'
              : '输入管理指令，或粘贴账号文本 / 拖入 CSV 文件导入'}
            value={s.input}
            readOnly={s.busy}
            maxLength={32000}
            autoSize={{ minRows: 2, maxRows: 4 }}
            onChange={e => this.setState({ input: e.target.value })}
            onKeyDown={e => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                if (hasFile) this.analyzeImport()
                else this.send()
              }
            }}
          />

          <div className='ai-vault-compose-bar'>
            <div className='ai-vault-compose-actions-left'>
              <Tooltip title='导入浏览器 / 密码管理器 CSV 或文本文件' mouseEnterDelay={0.5}>
                <Button size='small' type='text' icon={<UploadOutlined />} disabled={s.busy} onClick={this.handleSelectFile}>
                  导入文件
                </Button>
              </Tooltip>
              {this.getImportServices()?.buildAiImportPrompt && (
                <Button size='small' type='text' icon={<FileSearchOutlined />} disabled={s.busy} onClick={() => this.setState({ externalModalOpen: true, externalPromptText: '' })}>
                  外部 AI
                </Button>
              )}
              <Tooltip title='密码字段在本机处理；请勿把密码或密钥写入对话和归类要求'>
                <span className='ai-vault-compose-tip'>
                  <SafetyCertificateOutlined className='ai-vault-compose-tip-icon' />
                  <span className='ai-vault-compose-tip-text'>密码不发送</span>
                </span>
              </Tooltip>
            </div>
            <div className='ai-vault-compose-actions-right'>
              <div className='ai-vault-compose-vault-actions'>
                {this.renderActionButtons({ size: 'small', variant: 'compose' })}
              </div>
              <div className='ai-vault-compose-send-actions'>
                {hasFile ? (
                  <Button
                    type='primary'
                    size='small'
                    className='ai-vault-send-btn'
                    icon={s.browserStrategy === 'local' && isBrowserFile ? <ThunderboltOutlined /> : <RobotOutlined />}
                    loading={s.busy}
                    onClick={this.analyzeImport}
                  >
                    解析导入
                  </Button>
                ) : (
                  <>
                    {s.input.trim() && (
                      <Button
                        size='small'
                        type='text'
                        className='ai-vault-extract-btn'
                        icon={<DownloadOutlined />}
                        disabled={s.busy}
                        onClick={this.analyzeImport}
                      >
                        提取导入
                      </Button>
                    )}
                    <Tooltip title={!this.isConfigured() ? '请在设置中配置 AI' : !s.input.trim() ? '请输入管理指令' : ''}>
                      <span>
                        <Button
                          type='primary'
                          size='small'
                          className='ai-vault-send-btn'
                          icon={<SendOutlined />}
                          loading={s.busy}
                          disabled={!s.input.trim() || !this.isConfigured()}
                          onClick={this.send}
                        >
                          发送
                        </Button>
                      </span>
                    </Tooltip>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {s.dragActive && (
          <div className='ai-vault-drop-overlay'>
            <UploadOutlined />
            <span>松开鼠标读取 CSV / 文本文件</span>
          </div>
        )}
      </div>
    )
  }

  renderActionButtons ({ size = 'small', variant = 'preview' } = {}) {
    const s = this.state
    const isCompose = variant === 'compose'
    const secondaryType = isCompose ? 'text' : 'default'
    const onPreviewSurface = s.isWide || s.tab === 'preview'
    if (s.previewKind === 'import' && s.importDraft && onPreviewSurface && !s.historyOpen) {
      const pendingImportCount = s.importDraft.accountDecisions.filter(item => item.selected && item.action !== 'skip').length
      return [
        <Button key='clear-import' size={size} type={secondaryType} disabled={s.busy} onClick={this.clearImportDraft}>清空导入预览</Button>,
        <Button
          key='commit-import'
          size={size}
          type={pendingImportCount > 0 || !isCompose ? 'primary' : 'text'}
          icon={<DownloadOutlined />}
          loading={s.busy}
          disabled={!pendingImportCount}
          onClick={this.commitImport}
        >
          {pendingImportCount > 0 ? `导入 ${pendingImportCount} 条到密码库` : '导入到密码库'}
        </Button>
      ]
    }
    const canApply = s.selected.length > 0 && !s.busy && onPreviewSurface && !s.historyOpen && s.previewKind !== 'import'
    return [
      <Button
        key='undo'
        size={size}
        type={secondaryType}
        icon={<UndoOutlined />}
        disabled={!s.canUndo || s.busy}
        className={s.canUndo ? 'ai-vault-btn-undo' : ''}
        onClick={this.undo}
      >
        撤销最近一批
      </Button>,
      <Button key='validate' size={size} type={secondaryType} disabled={!s.selected.length || s.busy || s.previewKind === 'import'} onClick={this.validate}>检查调整</Button>,
      <Button
        key='apply'
        size={size}
        type={canApply ? 'primary' : secondaryType}
        disabled={!canApply}
        onClick={this.apply}
      >
        应用所选调整（{s.selected.length}）
      </Button>
    ]
  }

  render () {
    const s = this.state
    if (!this.isDialogOpen()) return null
    const previewCount = s.previewKind === 'import' && s.importDraft
      ? s.importDraft.draftAccounts.length
      : s.operations.length
    const renderFrame = this.props.renderFrame || (({ content, footer }) => (
      <Modal
        open
        title={<span className='ai-vault-modal-title'><RobotOutlined className='ai-vault-modal-title-icon' />AI 管理密码库</span>}
        centered
        width='calc(100vw - 24px)'
        className='ai-vault-modal'
        onCancel={s.busy ? undefined : this.props.onClose}
        closable={!s.busy}
        keyboard={!s.busy}
        footer={footer}
      >
        {content}
      </Modal>
    ))

    return renderFrame({
      footer: null,
      content: (
        <div className='ai-vault-shell' onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}>
          <div className='ai-vault-controls'>
            <div className='ai-vault-scope-group'>
              <Select
                aria-label='分析范围'
                value={s.scope}
                onChange={scope => this.refreshContext(scope)}
                disabled={s.busy}
                options={[
                  { value: 'all', label: '整个密码库' },
                  { value: 'group', label: '当前分组及子分组' },
                  { value: 'selected', label: `已选账号${(this.props.accountIds || []).length ? ` (${this.props.accountIds.length})` : ' (0)'}` }
                ]}
              />
              {s.scope === 'group' && (
                <Select
                  aria-label='选择具体分组'
                  placeholder='选择分组'
                  className='ai-vault-group-select'
                  value={s.selectedGroupId || undefined}
                  onChange={groupId => this.refreshContext('group', groupId)}
                  disabled={s.busy}
                  showSearch
                  optionFilterProp='label'
                  options={this.getAvailableGroups().map(g => ({ value: g.id || g._id, label: g.name }))}
                />
              )}
              <span className='ai-vault-scope-count'>{s.context?.accounts.length || 0} 个账号</span>
              {s.model && (
                <Tag className='ai-vault-model-tag'>
                  {s.apiMode?.startsWith('cli_') ? `${s.apiMode === 'cli_agy' ? 'agy' : 'codex'}: ${s.model}` : s.model}
                </Tag>
              )}
            </div>
            <div className='ai-vault-control-actions'>
              <Button size='small' icon={<ReloadOutlined />} disabled={s.busy} onClick={() => this.refreshContext()}>刷新范围</Button>
              <Button size='small' disabled={s.busy} icon={<PlusOutlined />} onClick={this.newConversation}>新对话</Button>
              <Button size='small' disabled={s.busy} type={s.historyOpen ? 'primary' : 'default'} icon={<HistoryOutlined />} onClick={() => this.setState({ historyOpen: !s.historyOpen })}>历史</Button>
              {this.props.onOpenSettings && (
                <Button size='small' disabled={s.busy} icon={<SettingOutlined />} onClick={() => { this.props.onClose?.(); this.props.onOpenSettings('ai') }}>设置</Button>
              )}
            </div>
          </div>

          {!this.isConfigured() && !s.pendingFile && (
            <Alert
              type='warning'
              showIcon
              message={
                <span>
                  未配置 AI 服务，仅本地规则解析可用；前往 {this.props.onOpenSettings
                    ? <Button type='link' size='small' style={{ padding: 0 }} onClick={() => { this.props.onClose?.(); this.props.onOpenSettings('ai') }}>{this.props.desktopAi ? '应用设置' : '系统 AI 设置'}</Button>
                    : '设置'} 配置 API Key 或本地 CLI 可启用完整 AI 对话与提取
                </span>
              }
            />
          )}

          {s.statusMessage && (
            <Alert type='success' showIcon closable message={s.statusMessage} onClose={() => this.setState({ statusMessage: '' })} />
          )}

          {s.error && (
            <Alert
              type='error'
              showIcon
              message={s.error}
              action={this.retryAction && (s.input.trim() || s.pendingFile) && !s.busy ? <Button type='link' size='small' onClick={this.retryAction}>重试</Button> : null}
            />
          )}

          {s.historyOpen ? (
            <div className='ai-vault-scroll ai-vault-history-container'>
              <div className='ai-vault-history-toolbar'>
                <span className='ai-vault-history-heading'>历史对话记录</span>
                <Button danger size='small' disabled={!s.history.length} onClick={() => {
                  this.confirmDialog = Modal.confirm({
                    title: '清空 AI 对话历史？',
                    content: '清空后历史对话将无法找回。',
                    okText: '清空',
                    cancelText: '取消',
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      if (!this.alive) return
                      try { await this.getAiService().clearConversations(); this.newConversation(); await this.loadHistory() } catch (error) { this.setState({ error: error.message }) }
                    }
                  })
                }}>清空历史</Button>
              </div>
              {!s.history.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无对话历史' />}
              {s.history.map(c => (
                <div className='ai-vault-history' key={c.id}>
                  <Button type='text' className='ai-vault-history-item-btn' onClick={() => this.openConversation(c)}>
                    <div className='ai-vault-history-main-text'>
                      {c.title}
                      {Array.isArray(c.operations) && c.operations.length > 0 && (
                        <Tag style={{ marginLeft: 6 }} color='processing'>{c.operations.length} 项待审</Tag>
                      )}
                    </div>
                    <small>{new Date(c.updatedAt).toLocaleString()} {c.result}</small>
                  </Button>
                  <Button type='text' danger aria-label='删除对话' icon={<DeleteOutlined />} onClick={() => this.deleteHistory(c.id)} />
                </div>
              ))}
            </div>
          ) : s.isWide ? (
            <div className='ai-vault-split'>
              <div className='ai-vault-split-left'>
                {this.renderChatPane()}
              </div>
              <div className='ai-vault-split-right'>
                <div className='ai-vault-split-pane-head'>
                  <span>{s.previewKind === 'import' && s.importDraft ? `导入预览（${previewCount}）` : `调整预览（${previewCount}）`}</span>
                  {s.previewKind === 'import' && s.operations.length > 0 && (
                    <Button size='small' type='link' onClick={() => this.setState({ previewKind: 'vault' })}>
                      查看管理草案 ({s.operations.length})
                    </Button>
                  )}
                  {s.previewKind === 'vault' && s.importDraft && (
                    <Button size='small' type='link' onClick={() => this.setState({ previewKind: 'import' })}>
                      查看导入草稿 ({s.importDraft.draftAccounts.length})
                    </Button>
                  )}
                </div>
                <div className='ai-vault-scroll'>
                  {this.renderPreview()}
                </div>
                {s.preview && s.previewKind === 'vault' && (
                  <div role='status' className='ai-vault-preview-status'>
                    已通过检查：{s.preview.rows.length} 项调整，{s.preview.deleteCount} 项删除
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <Segmented
                block
                value={s.tab}
                options={[{ value: 'chat', label: '对话与导入' }, { value: 'preview', label: '调整预览（' + previewCount + '）' }]}
                onChange={tab => this.setState({ tab })}
              />
              {s.tab === 'preview' ? (
                <div className='ai-vault-scroll'>
                  {this.renderPreview()}
                </div>
              ) : this.renderChatPane()}
              {s.preview && s.tab === 'preview' && s.previewKind === 'vault' && (
                <div role='status' className='ai-vault-preview-status'>
                  已通过检查：{s.preview.rows.length} 项调整，{s.preview.deleteCount} 项删除
                </div>
              )}
              {s.tab === 'preview' && (
                <div className='ai-vault-preview-actions'>
                  {this.renderActionButtons({ size: 'small' })}
                </div>
              )}
            </>
          )}

          <Modal
            open={s.externalModalOpen}
            title='外部 AI 辅助解析'
            width={680}
            onCancel={() => this.setState({ externalModalOpen: false })}
            footer={[
              <Button key='close' onClick={() => this.setState({ externalModalOpen: false })}>关闭</Button>,
              <Button key='parse' type='primary' onClick={this.handleParseExternalResult}>解析 JSON 结果并导入预览</Button>
            ]}
          >
            <div className='ai-vault-external-modal'>
              <div className='ai-vault-external-actions'>
                <Button icon={<FileSearchOutlined />} onClick={this.handleGenerateExternalPrompt}>基于当前输入/文件生成提示词</Button>
                <Button icon={<CopyOutlined />} disabled={!s.externalPromptText} onClick={() => (this.getImportServices()?.copyText || window.utools?.copyText)?.(s.externalPromptText)}>复制提示词</Button>
              </div>
              {s.externalPromptText && (
                <Input.TextArea rows={6} value={s.externalPromptText} readOnly />
              )}
              <Input.TextArea
                rows={5}
                value={s.externalResultText}
                onChange={e => this.setState({ externalResultText: e.target.value })}
                placeholder='将其他 AI 返回的 JSON 结果粘贴到这里，然后点击下方解析按钮'
              />
            </div>
          </Modal>
        </div>
      )
    })
  }
}
