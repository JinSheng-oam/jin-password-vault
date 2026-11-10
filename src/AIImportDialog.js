import { readAiCredential } from './aiCredential'
import { planBrowserImport } from '../public/browser-import-plan'
import { isLoginEntry } from '../public/entry-policy'
import { isCliMode, readModelCache } from './aiModelCache'
import React from 'react'
import AIVaultDialog from './AIVaultDialog'
import { Alert, AutoComplete, Button, Checkbox, Divider, Input, Modal, Segmented, Select, Spin, Tag, Tooltip } from 'antd'
import {
  CheckCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  GlobalOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  UploadOutlined
} from '@ant-design/icons'

const normalizeMatchText = (value) => String(value || '').trim().toLocaleLowerCase()

// Passwords stay in the renderer and are resolved only for accounts with the same username.
const findDuplicateAccount = (account, existingAccounts, passwordCache) => {
  const title = normalizeMatchText(account.title)
  const username = normalizeMatchText(account.username)
  const link = normalizeMatchText(account.link)
  const password = String(account.password || '')
  if (!username && !title && !link) return null
  let metadataMatch = null
  for (const existing of existingAccounts || []) {
    const existingTitle = normalizeMatchText(existing.title)
    const existingUsername = normalizeMatchText(existing.username)
    const existingLink = normalizeMatchText(existing.link)
    if (username && password && username === existingUsername) {
      let existingPassword = passwordCache.get(existing.id)
      if (existingPassword === undefined) {
        try {
          existingPassword = typeof existing.getPassword === 'function'
            ? String(existing.getPassword() || '')
            : String(existing.password || '')
        } catch (_) {
          existingPassword = ''
        }
        passwordCache.set(existing.id, existingPassword)
      }
      if (password === existingPassword) return { account: existing, reason: '用户名和密码相同' }
    }
    if (title && username && title === existingTitle && username === existingUsername) {
      metadataMatch = metadataMatch || { account: existing, reason: '标题和用户名相同' }
    }
    if (link && username && link === existingLink && username === existingUsername) {
      metadataMatch = metadataMatch || { account: existing, reason: '登录地址和用户名相同' }
    }
  }
  return metadataMatch
}

export default class AIImportDialog extends React.Component {
  get services () { return this.props.services || window.services }
  modelCacheKey = 'aiImport.modelsCache'
  modelRequest = null

  state = {
    workspaceMode: 'import',
    managerVisited: false,
    managerBusy: false,
    apiKey: this.props.desktopAi ? '' : readAiCredential(),
    baseUrl: this.props.aiSettings?.baseUrl || window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
    apiMode: this.props.aiSettings?.apiMode || window.localStorage.getItem('aiImport.apiMode') || 'responses',
    model: this.props.aiSettings?.model || window.localStorage.getItem('aiImport.model') || (isCliMode(this.props.aiSettings?.apiMode || window.localStorage.getItem('aiImport.apiMode')) ? '' : 'gpt-5'),
    modelOptions: [],
    modelListLoading: false,
    modelListLoadedAt: '',
    autoLoadedModels: false,
    analyzeMode: 'builtin',
    sourceType: 'text',
    browserStrategy: 'local',
    sourceText: '',
    fileName: '',
    fileContent: '',
    browserPasswordCount: 0,
    browserCredentials: [],
    privacyAccepted: false,
    externalPromptOpen: false,
    externalPromptText: '',
    externalResultText: '',
    doing: false,
    result: null,
    draftGroups: [],
    draftAccounts: [],
    accountDecisions: [],
    errorMessage: ''
  }

  componentDidUpdate (prevProps) {
    if (!prevProps.open && this.props.open) {
      this.cancelModelRefresh()
      const apiMode = window.localStorage.getItem('aiImport.apiMode') || 'responses'
      const cachedModels = this.readCachedModels(apiMode)
      const savedApiKey = readAiCredential()
      this.setState({
        workspaceMode: 'import',
        managerVisited: false,
        managerBusy: false,
        apiKey: savedApiKey,
        baseUrl: this.props.aiSettings?.baseUrl || window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
        apiMode,
        model: this.props.aiSettings?.model || window.localStorage.getItem('aiImport.model') || 'gpt-5',
        doing: false,
        modelListLoading: false,
        errorMessage: '',
        modelOptions: cachedModels.models,
        modelListLoadedAt: cachedModels.updatedAt,
        autoLoadedModels: cachedModels.models.length > 0,
        privacyAccepted: false,
        ...this.getResultResetState()
      }, () => {
        if ((savedApiKey || apiMode.startsWith('cli_')) && cachedModels.models.length === 0) this.scheduleAutoLoadModels(savedApiKey)
      })
    }
    if (prevProps.open && !this.props.open) {
      this.cancelModelRefresh()
      this.setState({
        modelListLoading: false,
        managerVisited: false,
        managerBusy: false,
        apiKey: this.props.desktopAi ? '' : readAiCredential(),
        sourceText: '',
        fileName: '',
        fileContent: '',
        browserPasswordCount: 0,
        browserCredentials: [],
        privacyAccepted: false,
        externalPromptText: '',
        externalResultText: ''
      })
    }
  }

  componentWillUnmount () {
    this.cancelModelRefresh()
  }

  cancelModelRefresh = () => {
    if (this.autoLoadTimer) {
      clearTimeout(this.autoLoadTimer)
      this.autoLoadTimer = null
    }
    const pending = this.modelRequest
    this.modelRequest = null
    pending?.cancel()
  }

  handleWorkspaceModeChange = (workspaceMode) => {
    if (this.state.doing || this.state.managerBusy) return
    this.setState({ workspaceMode, ...(workspaceMode === 'manage' ? { managerVisited: true } : {}) })
  }

  handleManagerBusyChange = (managerBusy) => this.setState({ managerBusy })

  renderManagerFrame = ({ content, footer }) => (
    <div className='ai-workspace-manager'>
      {content}
      <div className='ant-modal-footer'>{footer}</div>
    </div>
  )

  readCachedModels = (source = this.state.apiMode) => {
    return readModelCache(window.localStorage.getItem(this.modelCacheKey), source)
  }

  getResultResetState = () => ({
    result: null,
    draftGroups: [],
    draftAccounts: [],
    accountDecisions: []
  })

  writeCachedModels = (models) => {
    const updatedAt = new Date().toLocaleString('zh-CN')
    window.localStorage.setItem(this.modelCacheKey, JSON.stringify({ models, updatedAt, source: this.state.apiMode }))
    this.setState({ modelOptions: models, modelListLoadedAt: updatedAt, autoLoadedModels: true })
  }

  scheduleAutoLoadModels = (apiKey) => {
    if ((!apiKey && !this.state.apiMode.startsWith('cli_')) || this.state.autoLoadedModels || this.state.modelListLoading) return
    if (this.autoLoadTimer) clearTimeout(this.autoLoadTimer)
    this.autoLoadTimer = setTimeout(() => {
      this.autoLoadTimer = null
      this.handleFetchModels(true)
    }, 700)
  }

  handleApiKeyChange = (e) => {
    this.cancelModelRefresh()
    const apiKey = e.target.value
    this.setState({ apiKey, modelListLoading: false, errorMessage: '' })
    if (this.props.open) this.scheduleAutoLoadModels(apiKey)
  }

  handleBaseUrlChange = (e) => {
    this.cancelModelRefresh()
    const baseUrl = e.target.value
    window.localStorage.setItem('aiImport.baseUrl', baseUrl)
    this.setState({ baseUrl, modelListLoading: false, errorMessage: '', autoLoadedModels: false, privacyAccepted: false })
  }

  handleApiModeChange = (value) => {
    this.cancelModelRefresh()
    window.localStorage.setItem('aiImport.apiMode', value)
    const cache = this.readCachedModels(value)
    this.setState({ apiMode: value, ...(isCliMode(value) || isCliMode(this.state.apiMode) ? { model: '' } : {}), privacyAccepted: false, modelListLoading: false, modelOptions: cache.models, modelListLoadedAt: cache.updatedAt, autoLoadedModels: cache.models.length > 0, errorMessage: '' }, () => {
      if (this.props.open && !cache.models.length) this.scheduleAutoLoadModels(this.state.apiKey)
    })
  }

  handleModelChange = (value) => {
    const model = value || ''
    window.localStorage.setItem('aiImport.model', model)
    this.setState({ model, errorMessage: '' })
  }

  handleFetchModels = async (silent = false) => {
    if (this.modelRequest) return
    const { apiKey, baseUrl, apiMode } = this.state
    const isCli = apiMode?.startsWith('cli_')
    if (!apiKey && !isCli && !this.props.desktopAi) {
      if (!silent) this.setState({ errorMessage: '请先输入 OpenAI API Key' })
      return
    }
    this.setState({ modelListLoading: true })
    if (!silent) this.setState({ errorMessage: '' })
    const request = {}
    let timer
    const deadline = new Promise((resolve, reject) => {
      request.cancel = () => reject(new Error('模型刷新已取消'))
      timer = setTimeout(() => reject(new Error('获取模型列表超时，请检查 CLI 或接口配置后重试')), 25000)
    })
    this.modelRequest = request
    let loaded = false
    try {
      if (isCli) {
        const cliType = apiMode === 'cli_agy' ? 'agy' : 'codex'
        const res = await Promise.race([this.services.checkLocalCli({ cliType }), deadline])
        if (this.modelRequest !== request) return
        if (res.ok && Array.isArray(res.models)) {
          this.writeCachedModels(res.models)
          if (cliType === 'agy' && !res.models.length) this.setState({ errorMessage: res.warning || '此 agy 版本不能列出模型，请手动填写模型名称' })
          loaded = true
          if (!res.models.includes(this.state.model) && res.models.length > 0) {
            const model = res.defaultModel || res.models[0]
            window.localStorage.setItem('aiImport.model', model)
            this.setState({ model })
          }
        } else {
          this.setState({ errorMessage: res.error || '获取本地 CLI 模型列表失败' })
        }
      } else {
        const models = await Promise.race([this.services.listOpenAIModels({ apiKey, baseUrl }), deadline])
        if (this.modelRequest !== request) return
        this.writeCachedModels(models)
        loaded = true
        if (!this.state.model && models.length > 0) {
          window.localStorage.setItem('aiImport.model', models[0])
          this.setState({ model: models[0] })
        }
      }
    } catch (error) {
      if (this.modelRequest === request) {
        this.setState({ errorMessage: error.message || '获取模型列表失败' })
      }
    } finally {
      clearTimeout(timer)
      if (this.modelRequest === request) {
        this.modelRequest = null
        this.setState({ modelListLoading: false, autoLoadedModels: loaded })
      }
    }
  }

  handleSourceTypeChange = (value) => {
    this.setState({
      sourceType: value,
      fileName: '',
      fileContent: '',
      browserPasswordCount: 0,
      browserCredentials: [],
      privacyAccepted: false,
      errorMessage: '',
      ...this.getResultResetState()
    })
  }

  handleAnalyzeModeChange = (value) => {
    this.setState({ analyzeMode: value, errorMessage: '', ...this.getResultResetState() })
  }

  handleSourceTextChange = (e) => {
    this.setState({ sourceText: e.target.value, errorMessage: '', privacyAccepted: false, ...this.getResultResetState() })
  }

  handleSelectFile = () => {
    if (this.fileInputRef) this.fileInputRef.click()
  }

  handleFileChange = async (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    try {
      const rawContent = await file.text()
      if (this.state.sourceType === 'browser_password') {
        const prepared = await this.services.prepareBrowserPasswordImport({
          fileName: file.name,
          content: rawContent
        })
        this.setState({
          fileName: prepared.fileName,
          fileContent: prepared.content,
          browserPasswordCount: prepared.count,
          browserCredentials: prepared.credentials || [],
          privacyAccepted: false,
          errorMessage: '',
          ...this.getResultResetState()
        })
        return
      }
      this.setState({
        fileName: file.name,
        fileContent: rawContent,
        browserPasswordCount: 0,
        browserCredentials: [],
        privacyAccepted: false,
        errorMessage: '',
        ...this.getResultResetState()
      })
    } catch (error) {
      this.setState({ errorMessage: error.message || '文件读取失败，请换成 UTF-8 文本文件重试' })
    }
  }

  handleAnalyze = async () => {
    const { apiKey, baseUrl, apiMode, model, sourceType, browserStrategy, sourceText, fileName, fileContent, privacyAccepted } = this.state
    const isFileSource = sourceType === 'file' || sourceType === 'browser_password'
    const content = isFileSource ? fileContent : sourceText
    if (!content.trim()) {
      return this.setState({ errorMessage: isFileSource ? '请先选择要分析的文件' : '请先输入要分析的文字' })
    }

    // 针对浏览器密码 CSV：若选择本地极速规则解析，直接秒级完成，零网络消耗零超时
    if (sourceType === 'browser_password' && browserStrategy === 'local') {
      this.setState({ doing: true, errorMessage: '' })
      try {
        const result = this.services.parseBrowserCsvHeuristically
          ? this.services.parseBrowserCsvHeuristically({ fileName, content })
          : await this.services.analyzeImportWithAI({ apiKey, baseUrl, apiMode, model, sourceType, fileName, content })
        await this.applyResult(this.mergeBrowserCredentials(result))
        this.setState({ doing: false })
      } catch (err) {
        this.setState({ doing: false, errorMessage: err.message || '本地规则解析失败' })
      }
      return
    }

    const isCli = apiMode?.startsWith('cli_')
    if (!apiKey && !isCli && !this.props.desktopAi) return this.setState({ errorMessage: '请先输入 OpenAI API Key' })
    if (isCli && !model.trim()) return this.setState({ errorMessage: '请先选择或填写 CLI 模型名称' })
    if (!privacyAccepted) return this.setState({ errorMessage: '请先确认数据发送范围' })

    this.setState({ doing: true, errorMessage: '' })
    try {
      const result = await this.services.analyzeImportWithAI({
        apiKey,
        baseUrl,
        apiMode,
        model,
        sourceType,
        fileName,
        content
      })
      await this.applyResult(this.mergeBrowserCredentials(result))
      this.setState({ doing: false })
    } catch (error) {
      // 容错降级：若大 CSV 导致 CLI/API 超时或报错，自动使用本地智能规则恢复全部数据，防止流程阻塞
      if (sourceType === 'browser_password' && this.services.parseBrowserCsvHeuristically) {
        try {
          const fallback = this.services.parseBrowserCsvHeuristically({ fileName, content })
          fallback.warnings = [
            `AI 执行未完成（${error.message || '执行超时'}），已自动启用本地智能规则解析全部 ${fallback.accounts.length} 条账号`
          ]
          fallback.summary = `已使用本地智能规则成功解析 ${fallback.accounts.length} 条账号（AI 异常或超时已自动降级）`
          await this.applyResult(this.mergeBrowserCredentials(fallback))
          this.setState({ doing: false })
          return
        } catch (_) {}
      }
      this.setState({ doing: false, errorMessage: error.message || 'AI 分析失败' })
    }
  }

  getSourceContent = () => {
    return this.state.sourceType === 'file' || this.state.sourceType === 'browser_password' ? this.state.fileContent : this.state.sourceText
  }

  mergeBrowserCredentials = (result) => {
    if (this.state.sourceType !== 'browser_password' || !result || !Array.isArray(result.accounts)) return result
    const credentials = this.state.browserCredentials || []
    const credentialMap = new Map(credentials.map(item => [item.source_id, item]))
    const seen = new Set()
    if (result.accounts.length !== credentials.length) throw new Error('AI 返回的浏览器记录数量不一致，请重新分析或使用 CSV 直接导入')
    return {
      ...result,
      accounts: result.accounts.map(account => {
        const local = credentialMap.get(account.source_id)
        if (!local || seen.has(account.source_id)) throw new Error('AI 返回未知或重复的浏览器记录标识，请重新分析')
        seen.add(account.source_id)
        return { ...account, username: local.username, link: local.link, password: local.password }
      })
    }
  }

  buildDraft = (result) => {
    const existingAccounts = (this.props.existingAccounts || []).filter(isLoginEntry)
    const passwordCache = new Map()
    const groups = ((result && result.groups) || []).map(group => ({
      path: Array.isArray(group.path) ? group.path.filter(Boolean) : [],
      reason: group.reason || ''
    }))
    const accounts = ((result && result.accounts) || []).map(account => ({
      title: account.title || '',
      username: account.username || '',
      password: account.password || '',
      link: account.link || '',
      remark: account.remark || '',
      group_path: Array.isArray(account.group_path) ? account.group_path.filter(Boolean) : []
    }))
    if (this.state.sourceType === 'browser_password') {
      const rows = this.props.classifyBrowserImport ? [] : this.classifyBrowserLocally(accounts).rows
      return { draftGroups: [], draftAccounts: accounts, accountDecisions: this.browserDecisions(rows) }
    }
    const seenCredentials = new Map()
    const accountDecisions = accounts.map((account, index) => {
      const username = normalizeMatchText(account.username)
      const password = String(account.password || '')
      const credentialKey = username && password ? JSON.stringify([username, password]) : ''
      if (credentialKey && seenCredentials.has(credentialKey)) {
        const firstIndex = seenCredentials.get(credentialKey)
        return {
          selected: false,
          action: 'skip',
          targetId: '',
          targetTitle: '',
          duplicateReason: `与本次导入第 ${firstIndex + 1} 条记录的用户名和密码相同`
        }
      }
      if (credentialKey) seenCredentials.set(credentialKey, index)
      const duplicate = findDuplicateAccount(account, existingAccounts, passwordCache)
      return {
        selected: true,
        action: duplicate ? 'update' : 'create',
        targetId: duplicate ? duplicate.account.id : '',
        targetTitle: duplicate ? duplicate.account.title : '',
        duplicateReason: duplicate ? duplicate.reason : ''
      }
    })
    // 返回 state 里实际使用的字段名，否则草稿列表不会出现在预览里
    return { draftGroups: groups, draftAccounts: accounts, accountDecisions }
  }

  classifyBrowserLocally = accounts => planBrowserImport(accounts, (this.props.existingAccounts || [])
    .filter(isLoginEntry).map(existing => ({ ...existing, password: existing.getPassword ? existing.getPassword() : existing.password })))

  browserDecisions = rows => {
    const reasons = { duplicate: '相同网站、用户名和密码', review: '相同网站和用户名，密码不同；可另存一条', invalid: '缺少密码' }
    return rows.map(({ action }) => ({
      selected: action === 'create',
      action: action === 'create' ? 'create' : 'skip',
      browserAction: action,
      targetId: '',
      duplicateReason: reasons[action] || ''
    }))
  }

  applyResult = async (result) => {
    const draft = this.buildDraft(result)
    if (this.state.sourceType === 'browser_password' && this.props.classifyBrowserImport) {
      const rows = await this.props.classifyBrowserImport(draft.draftAccounts)
      draft.accountDecisions = this.browserDecisions(rows)
    }
    this.setState({ result, ...draft, errorMessage: '' })
  }

  handleDraftAccountChange = (index, field, value) => {
    const draftAccounts = this.state.draftAccounts.slice()
    draftAccounts[index] = { ...draftAccounts[index], [field]: value }
    this.setState({ draftAccounts })
  }

  handleDraftGroupPathChange = (index, value) => {
    const groupPath = String(value || '')
      .split('/')
      .map(item => item.trim())
      .filter(Boolean)
    this.handleDraftAccountChange(index, 'group_path', groupPath)
  }

  handleDecisionChange = (index, value) => {
    const accountDecisions = this.state.accountDecisions.slice()
    accountDecisions[index] = { ...accountDecisions[index], action: value, selected: value !== 'skip' }
    this.setState({ accountDecisions })
  }

  handleDecisionSelect = (index, checked) => {
    const accountDecisions = this.state.accountDecisions.slice()
    const decision = accountDecisions[index]
    accountDecisions[index] = {
      ...decision,
      selected: checked,
      ...(checked && decision.action === 'skip' ? { action: 'create' } : {})
    }
    this.setState({ accountDecisions })
  }

  handleRemoveDraftAccount = (index) => {
    this.setState({
      draftAccounts: this.state.draftAccounts.filter((item, itemIndex) => itemIndex !== index),
      accountDecisions: this.state.accountDecisions.filter((item, itemIndex) => itemIndex !== index)
    })
  }

  handleSelectAllDraft = () => {
    const selectable = this.state.accountDecisions.filter(item => item.action !== 'skip')
    const allSelected = selectable.length > 0 && selectable.every(item => item.selected)
    this.setState({
      accountDecisions: this.state.accountDecisions.map(item => ({
        ...item,
        selected: item.action === 'skip' ? false : !allSelected
      }))
    })
  }

  handlePrivacyAcceptedChange = (e) => {
    this.setState({ privacyAccepted: e.target.checked, errorMessage: '' })
  }

  handleGenerateExternalPrompt = () => {
    const { sourceType, fileName } = this.state
    const content = this.getSourceContent()
    try {
      const externalPromptText = this.services.buildAiImportPrompt({
        sourceType,
        fileName,
        content
      })
      this.setState({
        externalPromptOpen: true,
        externalPromptText,
        errorMessage: ''
      })
    } catch (error) {
      this.setState({ errorMessage: error.message || '生成提示词失败' })
    }
  }

  handleCloseExternalPrompt = () => {
    this.setState({ externalPromptOpen: false })
  }

  handleCopyExternalPrompt = () => {
    this.props.copyText ? this.props.copyText(this.state.externalPromptText) : window.utools.copyText(this.state.externalPromptText)
  }

  handleExternalResultChange = (e) => {
    this.setState({ externalResultText: e.target.value, errorMessage: '', ...this.getResultResetState() })
  }

  handleParseExternalResult = async () => {
    const { externalResultText, sourceType, fileName } = this.state
    if (!externalResultText.trim()) {
      return this.setState({ errorMessage: '请先粘贴外部 AI 返回的 JSON 结果' })
    }
    try {
      const result = this.services.parseExternalAiImportResult({
        text: externalResultText,
        sourceType,
        fileName
      })
      await this.applyResult(this.mergeBrowserCredentials(result))
    } catch (error) {
      this.setState({ errorMessage: error.message || '外部分析结果解析失败' })
    }
  }

  handleImport = async () => {
    const { result, draftGroups, draftAccounts, accountDecisions } = this.state
    if (!result) return
    const browser = this.state.sourceType === 'browser_password'
    if (this.state.doing) return
    const selectedIndexes = accountDecisions
      .map((decision, index) => (decision.selected && decision.action !== 'skip' ? index : -1))
      .filter(index => index !== -1)
    if (draftGroups.length === 0 && selectedIndexes.length === 0) {
      return this.setState({ errorMessage: '请至少保留一条要导入的帐号记录' })
    }
    this.setState({ doing: true, errorMessage: '' })
    try {
      if (browser) {
        const selected = selectedIndexes.map(index => draftAccounts[index])
        const rows = this.props.classifyBrowserImport
          ? await this.props.classifyBrowserImport(selected)
          : this.classifyBrowserLocally(selected).rows
        if (rows.some(row => row.action === 'duplicate' || row.action === 'invalid')) throw new Error('所选记录含重复账号或空密码，请重新生成导入预览。')
        if (rows.some((row, index) => row.action === 'review' && accountDecisions[selectedIndexes[index]].browserAction !== 'review')) {
          throw new Error('网站或账号有变化，请重新分析并确认密码不同的记录。')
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
      this.setState({
        doing: false,
        sourceText: '',
        fileName: '',
        fileContent: '',
        browserPasswordCount: 0,
        browserCredentials: [],
        privacyAccepted: false,
        externalResultText: '',
        errorMessage: '',
        ...this.getResultResetState()
      })
      this.props.onClose()
    } catch (error) {
      this.setState({ doing: false, errorMessage: error.message || '导入失败' })
    }
  }

  renderResult () {
    const { result, draftGroups, draftAccounts, accountDecisions } = this.state
    if (!result) return null
    const browser = this.state.sourceType === 'browser_password'
    const warnings = Array.isArray(result.warnings) ? result.warnings : []
    const groupPathOptions = (this.props.groupPaths || []).map(path => ({ value: path }))
    const selectedCount = accountDecisions.filter(item => item.selected).length
    const createCount = accountDecisions.filter(item => item.selected && item.action === 'create').length
    const updateCount = accountDecisions.filter(item => item.selected && item.action === 'update').length
    return (
      <div className='ai-import-preview'>
        <Divider />
        <div className='ai-import-preview-summary'>
          <div>AI 摘要：{result.summary}</div>
          <div>置信度：{result.confidence}</div>
          {result.meta && result.meta.truncated && <div>提示：输入内容过长，AI 只分析了前一部分内容。</div>}
          {result.meta && result.meta.fallback && <div>当前结果使用了本地规则兜底解析。</div>}
          {result.meta && result.meta.external && <div>当前结果来自外部 AI 粘贴解析。</div>}
        </div>
        {warnings.length > 0 && <Alert type='warning' message={warnings.join('；')} showIcon className='ai-import-preview-alert' />}
        {draftGroups.length > 0 && (
          <div className='ai-import-preview-section'>
            <div className='ai-import-preview-title'>将创建的分组（{draftGroups.length}）</div>
            <div className='ai-import-chip-list'>
              {draftGroups.map((group, index) => (
                <Tag key={index} className='ai-import-chip'>{group.path.join(' / ') || 'AI 导入'}</Tag>
              ))}
            </div>
          </div>
        )}
        <div className='ai-import-preview-section'>
          <div className='ai-import-preview-head'>
            <div className='ai-import-preview-title'>待导入帐号（已选 {selectedCount} / {draftAccounts.length}）</div>
            <div className='ai-import-preview-tools'>
              <span className='ai-import-preview-count'>新建 {createCount} · {browser
                ? `重复 ${accountDecisions.filter(item => item.browserAction === 'duplicate').length} · 待确认 ${accountDecisions.filter(item => item.browserAction === 'review' && !item.selected).length} · 无效 ${accountDecisions.filter(item => item.browserAction === 'invalid').length}`
                : `更新 ${updateCount}`}</span>
              {draftAccounts.length > 0 && <Button size='small' type='link' onClick={this.handleSelectAllDraft}>全选 / 全不选</Button>}
            </div>
          </div>
          <div className='ai-import-preview-list'>
            {draftAccounts.length === 0
              ? <div className='ai-import-preview-empty'>未识别到可导入的帐号记录。</div>
              : draftAccounts.map((account, index) => {
                const decision = accountDecisions[index] || { selected: true, action: 'create', targetId: '' }
                return (
                  <div key={index} className={'ai-import-row' + (decision.selected ? '' : ' is-skipped')}>
                    <Checkbox aria-label={`导入 ${account.title || '未命名账号'}`} disabled={['duplicate', 'invalid'].includes(decision.browserAction)} checked={decision.selected} onChange={event => this.handleDecisionSelect(index, event.target.checked)} />
                    <div className='ai-import-row-body'>
                      <div className='ai-import-row-fields'>
                        <Input size='small' value={account.title} placeholder='标题' onChange={event => this.handleDraftAccountChange(index, 'title', event.target.value)} />
                        <Input size='small' value={account.username} placeholder='用户名' onChange={event => this.handleDraftAccountChange(index, 'username', event.target.value)} />
                        <Input.Password size='small' value={account.password} placeholder='密码' onChange={event => this.handleDraftAccountChange(index, 'password', event.target.value)} />
                      </div>
                      <div className='ai-import-row-fields'>
                        <AutoComplete
                          size='small'
                          value={account.group_path.join(' / ')}
                          options={groupPathOptions}
                          placeholder='分组，例如 工作 / 邮箱'
                          onChange={value => this.handleDraftGroupPathChange(index, value)}
                        />
                        <Input size='small' value={account.link} placeholder='登录地址' onChange={event => this.handleDraftAccountChange(index, 'link', event.target.value)} />
                      </div>
                      {decision.action === 'update' && decision.targetId && (
                        <div className='ai-import-row-note'>将更新已有帐号「{decision.targetTitle || '未命名'}」（{decision.duplicateReason}）</div>
                      )}
                      {decision.action === 'update' && !decision.targetId && (
                        <div className='ai-import-row-note is-warn'>本地没有匹配的帐号，这条会按新建处理。</div>
                      )}
                      {decision.action === 'skip' && decision.duplicateReason && (
                        <div className='ai-import-row-note'>{decision.duplicateReason}，默认跳过。</div>
                      )}
                    </div>
                    <div className='ai-import-row-side'>
                      {!browser && <Segmented
                        size='small'
                        value={decision.action}
                        onChange={value => this.handleDecisionChange(index, value)}
                        options={[{ label: '新建', value: 'create' }, { label: '更新', value: 'update' }, { label: '跳过', value: 'skip' }]}
                      />}
                      <Tooltip title='移除这条记录'>
                        <Button size='small' type='text' aria-label='移除这条记录' icon={<DeleteOutlined />} onClick={() => this.handleRemoveDraftAccount(index)} />
                      </Tooltip>
                    </div>
                  </div>
                )
              })}
          </div>
        </div>
        {draftAccounts.length > 0 && (
          <div className='ai-import-preview-hint'>{browser ? '仅导入所选账号。确认密码不同的记录后会另存，不会覆盖已有账号。' : '重复账号默认更新，可改为新建或跳过。'}</div>
        )}
      </div>
    )
  }

  render () {
    const { open, onClose } = this.props
    const { apiKey, baseUrl, apiMode, model, modelOptions, modelListLoading, analyzeMode, sourceType, browserStrategy, sourceText, fileName, browserPasswordCount, doing, errorMessage, result, accountDecisions, externalPromptOpen, externalPromptText, externalResultText, privacyAccepted } = this.state
    const pendingImportCount = result ? accountDecisions.filter(item => item.selected).length : 0
    const managing = this.state.workspaceMode === 'manage'
    const isBrowser = sourceType === 'browser_password'
    const isLocalBrowser = isBrowser && browserStrategy === 'local'
    const isCli = apiMode?.startsWith('cli_')

    return (
      <Modal
        open={open}
        onCancel={doing ? undefined : onClose}
        title={
          <div className='ai-workspace-title'>
            <span><RobotOutlined /> AI 智能导入</span>
            <Segmented
              size='small'
              aria-label='AI 功能'
              value={this.state.workspaceMode}
              disabled={doing || this.state.managerBusy}
              onChange={this.handleWorkspaceModeChange}
              options={[
                { label: '导入账号', value: 'import' },
                { label: '管理密码库', value: 'manage' }
              ]}
            />
          </div>
        }
        width='calc(100vw - 24px)'
        centered
        className='ai-import-modal ai-vault-modal ai-workspace-modal'
        footer={managing ? null : [
          <Button key='close' onClick={onClose} disabled={doing}>关闭</Button>,
          result && (
            <Button
              key='reset'
              onClick={() => this.setState(this.getResultResetState())}
              disabled={doing}
            >
              重新配置
            </Button>
          ),
          !result && analyzeMode === 'builtin' && (
            <Button
              key='analyze'
              type='primary'
              icon={doing ? <Spin size='small' /> : (isLocalBrowser ? <ThunderboltOutlined /> : <RobotOutlined />)}
              onClick={this.handleAnalyze}
              disabled={doing}
            >
              {doing ? '解析中…' : (isLocalBrowser ? '极速智能解析 (推荐)' : '开始分析')}
            </Button>
          ),
          <Button
            key='import'
            type='primary'
            icon={<DownloadOutlined />}
            onClick={this.handleImport}
            disabled={doing || !result}
          >
            {pendingImportCount > 0 ? ('导入 ' + pendingImportCount + ' 条到密码库') : '导入到密码库'}
          </Button>
        ]}
      >
        <div className='ai-workspace-pane ai-workspace-import' hidden={managing}>
          <div className='ai-import-dialog'>
            {result ? (
              // 结果预览阶段：上方折叠为轻量摘要 Banner，让出全部可视空间给列表
              <div className='ai-import-banner'>
                <div className='ai-import-banner-left'>
                  <CheckCircleOutlined className='ai-import-banner-icon' />
                  <div className='ai-import-banner-info'>
                    <div className='ai-import-banner-title'>
                      <span>{fileName || (sourceType === 'text' ? '粘贴文本' : '导入文件')}</span>
                      <Tag color='cyan'>{this.state.draftAccounts.length} 条识别账号</Tag>
                      {result.meta?.localRule && <Tag color='green'>本地智能规则</Tag>}
                      {result.meta?.fallback && <Tag color='orange'>自动降级兜底</Tag>}
                    </div>
                    <div className='ai-import-banner-desc'>{result.summary}</div>
                  </div>
                </div>
                <Button size='small' onClick={() => this.setState(this.getResultResetState())}>
                  更换文件 / 重新配置
                </Button>
              </div>
            ) : (
              // 输入与分析配置阶段：紧凑、清晰、一屏之内直接操作
              <div className='ai-import-config-container'>
                {/* 1. 输入内容区域 */}
                <div className='ai-import-section ai-import-source-section'>
                  <div className='ai-import-section-head'>
                    <div className='ai-import-section-title'>数据来源</div>
                    <Segmented
                      size='small'
                      value={sourceType}
                      onChange={this.handleSourceTypeChange}
                      options={[
                        { value: 'browser_password', label: '浏览器密码 CSV' },
                        { value: 'file', label: '文本文件' },
                        { value: 'text', label: '粘贴文本' }
                      ]}
                    />
                  </div>

                  {sourceType === 'text' ? (
                    <Input.TextArea
                      rows={5}
                      value={sourceText}
                      onChange={this.handleSourceTextChange}
                      placeholder='粘贴登录信息、服务器配置、账号资料、邮件内容、备忘等文本'
                      className='ai-import-source'
                    />
                  ) : (
                    <div className='ai-import-file-box'>
                      <input
                        ref={c => { this.fileInputRef = c }}
                        type='file'
                        accept={sourceType === 'browser_password' ? '.csv' : '.txt,.md,.csv,.json,.log,.ini,.conf,.yaml,.yml,.env'}
                        hidden
                        onChange={this.handleFileChange}
                      />
                      {!fileName ? (
                        <div className='ai-import-dropzone' onClick={this.handleSelectFile}>
                          <UploadOutlined className='ai-import-dropzone-icon' />
                          <div className='ai-import-dropzone-text'>
                            {sourceType === 'browser_password' ? '点击选择 Edge / Google Chrome 导出的密码 CSV' : '点击选择文本文件'}
                          </div>
                          <div className='ai-import-dropzone-sub'>
                            {sourceType === 'browser_password'
                              ? '密码列仅在本机安全隔离，不会发送到任何云端或 AI'
                              : '支持 txt, md, csv, json, log, yaml 等 UTF-8 文件'}
                          </div>
                        </div>
                      ) : (
                        <div className='ai-import-file-ready'>
                          <div className='ai-import-file-info'>
                            <FileTextOutlined className='ai-import-file-ready-icon' />
                            <div className='ai-import-file-meta'>
                              <div className='ai-import-file-name'>{fileName}</div>
                              <div className='ai-import-file-tags'>
                                {sourceType === 'browser_password' && browserPasswordCount > 0 && (
                                  <Tag color='success'>已识别 {browserPasswordCount} 条密码</Tag>
                                )}
                                <Tag color='processing'>密码列仅在本机安全隔离</Tag>
                              </div>
                            </div>
                          </div>
                          <Button size='small' onClick={this.handleSelectFile}>更换文件</Button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 浏览器专属策略切换 */}
                  {isBrowser && (
                    <div className='ai-import-browser-strategy'>
                      <span className='ai-import-strategy-label'>解析方式：</span>
                      <Segmented
                        size='small'
                        value={browserStrategy}
                        onChange={value => this.setState({ browserStrategy: value, errorMessage: '' })}
                        options={[
                          { label: '⚡ 本地智能规则 (推荐 · 零超时 · 毫秒完成)', value: 'local' },
                          { label: '🤖 AI 深度分析 (结合大模型细化)', value: 'ai' }
                        ]}
                      />
                    </div>
                  )}
                </div>

                {/* 2. 分析方式卡片 */}
                {(!isBrowser || browserStrategy === 'ai') && (
                  <div className='ai-import-section'>
                    <div className='ai-import-section-head'>
                      <div className='ai-import-section-title'>分析通道</div>
                      <Segmented
                        size='small'
                        value={analyzeMode}
                        onChange={this.handleAnalyzeModeChange}
                        options={[
                          { label: '内置 API / CLI', value: 'builtin' },
                          { label: '外部 AI 粘贴', value: 'external' }
                        ]}
                      />
                    </div>

                    {analyzeMode === 'builtin' ? (
                      <div className='ai-import-card'>
                        {this.props.desktopAi ? (
                          <Alert type='info' message={`使用设置中的 ${apiMode} / ${model}`} />
                        ) : (
                          <>
                            {isCli ? (
                              // CLI 模式：优雅紧凑的一行，彻底去除无效的灰色 disabled 占位框！
                              <div className='ai-import-cli-row'>
                                <div className='ai-import-cli-tag-box'>
                                  <span className='ai-import-cli-dot' />
                                  <Select
                                    size='small'
                                    value={apiMode}
                                    onChange={this.handleApiModeChange}
                                    options={[
                                      { value: 'cli_codex', label: 'Codex CLI (本地)' },
                                      { value: 'cli_agy', label: 'Antigravity CLI (本地)' },
                                      { value: 'responses', label: '切换到 API Key 模式' }
                                    ]}
                                    className='ai-import-cli-select'
                                  />
                                </div>
                                <div className='ai-import-cli-model-box'>
                                  <AutoComplete
                                    size='small'
                                    aria-label='AI 模型'
                                    value={model}
                                    onChange={this.handleModelChange}
                                    options={modelOptions.map(item => ({ value: item }))}
                                    placeholder='模型名称，如 default / gpt-5'
                                    style={{ flex: 1 }}
                                    filterOption={(inputValue, option) => option.value.toLowerCase().includes(inputValue.toLowerCase())}
                                  />
                                  <Button
                                    size='small'
                                    icon={modelListLoading ? <Spin size='small' /> : <ReloadOutlined />}
                                    onClick={() => this.handleFetchModels(false)}
                                    disabled={modelListLoading}
                                  >
                                    {modelListLoading ? '刷新中' : '刷新模型'}
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              // API Key 模式：2x2 网格整齐排列
                              <div className='ai-import-connection-grid'>
                                <Input.Password
                                  value={apiKey}
                                  onChange={this.handleApiKeyChange}
                                  placeholder='OpenAI API Key'
                                />
                                <Input
                                  value={baseUrl}
                                  onChange={this.handleBaseUrlChange}
                                  placeholder='接口地址，如 https://api.openai.com/v1'
                                />
                                <Select
                                  value={apiMode}
                                  onChange={this.handleApiModeChange}
                                  options={[
                                    { value: 'responses', label: 'Responses 接口' },
                                    { value: 'chat_completions', label: 'Chat Completions 接口' },
                                    { value: 'cli_agy', label: 'Antigravity CLI (本地免密)' },
                                    { value: 'cli_codex', label: 'Codex CLI (本地免密)' }
                                  ]}
                                />
                                <div className='ai-import-model-box'>
                                  <AutoComplete
                                    aria-label='AI 模型'
                                    value={model}
                                    onChange={this.handleModelChange}
                                    options={modelOptions.map(item => ({ value: item }))}
                                    placeholder='模型，例如 gpt-5'
                                    style={{ width: '100%' }}
                                    filterOption={(inputValue, option) => option.value.toLowerCase().includes(inputValue.toLowerCase())}
                                  />
                                  <Button icon={modelListLoading ? <Spin size='small' /> : <ReloadOutlined />} onClick={() => this.handleFetchModels(false)} disabled={modelListLoading}>
                                    {modelListLoading ? '刷新中' : '刷新模型'}
                                  </Button>
                                </div>
                              </div>
                            )}

                            {this.props.onOpenSettings && (
                              <div className='ai-import-settings-link'>
                                <Button type='link' size='small' onClick={() => { onClose(); this.props.onOpenSettings('ai') }}>
                                  前往系统 AI 设置（可管理服务商预设）
                                </Button>
                              </div>
                            )}

                            <Checkbox
                              checked={privacyAccepted}
                              onChange={this.handlePrivacyAcceptedChange}
                              className='ai-import-privacy-confirm'
                            >
                              我确认当前脱敏内容将发送到所填 AI 接口；浏览器 CSV 的密码列只在本地合并，不会发送。
                            </Checkbox>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className='ai-import-card ai-import-external-section'>
                        <div className='ai-import-external-actions'>
                          <Button icon={<FileSearchOutlined />} onClick={this.handleGenerateExternalPrompt}>
                            生成提示词
                          </Button>
                          <Button type='primary' icon={<FileSearchOutlined />} onClick={this.handleParseExternalResult}>
                            解析结果
                          </Button>
                        </div>
                        <Input.TextArea
                          rows={4}
                          value={externalResultText}
                          onChange={this.handleExternalResultChange}
                          placeholder='把其他 AI 返回的 JSON 结果粘贴到这里'
                          className='ai-import-external-result'
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* 浏览器本地规则提示 */}
                {isLocalBrowser && (
                  <div className='ai-import-local-tip-card'>
                    <ThunderboltOutlined className='ai-import-local-tip-icon' />
                    <div className='ai-import-local-tip-body'>
                      <div className='ai-import-local-tip-title'>本地智能规则解析（零延迟 · 免等待）</div>
                      <div className='ai-import-local-tip-desc'>
                        直接在本地完成全部记录解析与网址域名归纳，无需依赖网络或外部大模型，彻底避免大文件超时问题。
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 错误警告与一键修复 */}
            {errorMessage && (
              <div className='ai-import-error-wrap'>
                <Alert
                  message={errorMessage}
                  type='error'
                  showIcon
                  className='ai-import-alert'
                  action={
                    isBrowser && this.services.parseBrowserCsvHeuristically ? (
                      <Button
                        size='small'
                        type='primary'
                        danger
                        icon={<ThunderboltOutlined />}
                        onClick={() => {
                          this.setState({ browserStrategy: 'local', errorMessage: '' }, () => this.handleAnalyze())
                        }}
                      >
                        改用本地规则立即解析
                      </Button>
                    ) : null
                  }
                />
              </div>
            )}

            {result && this.renderResult()}

            <Modal
              open={externalPromptOpen}
              title='外部分析提示词'
              width={760}
              onCancel={this.handleCloseExternalPrompt}
              footer={[
                <Button key='close' onClick={this.handleCloseExternalPrompt}>关闭</Button>,
                <Button key='copy' type='primary' icon={<CopyOutlined />} onClick={this.handleCopyExternalPrompt}>复制提示词</Button>
              ]}
            >
              <Input.TextArea rows={14} value={externalPromptText} readOnly />
            </Modal>
          </div>
        </div>
        {open && this.state.managerVisited && (
          <div className='ai-workspace-pane' hidden={!managing}>
            <AIVaultDialog
              desktopAi={this.props.desktopAi}
              aiService={this.props.aiService}
              aiSettings={{ ...this.props.aiSettings, apiKey, baseUrl, apiMode, model }}
              groupId={this.props.groupId}
              accountIds={this.props.accountIds}
              groups={this.props.groups}
              onApplied={this.props.onApplied}
              onRecoveryRequired={this.props.onRecoveryRequired}
              onClose={onClose}
              onOpenSettings={this.props.onOpenSettings}
              onBusyChange={this.handleManagerBusyChange}
              renderFrame={this.renderManagerFrame}
            />
          </div>
        )}
      </Modal>
    )
  }
}
