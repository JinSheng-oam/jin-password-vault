import { readAiCredential } from './aiCredential'
import { isLoginEntry } from '../public/entry-policy'
import { isCliMode, readModelCache } from './aiModelCache'
import React from 'react'
import AIVaultDialog from './AIVaultDialog'
import { Alert, AutoComplete, Button, Checkbox, Divider, Input, Modal, Segmented, Select, Spin, Tag, Tooltip } from 'antd'
import { CopyOutlined, DeleteOutlined, DownloadOutlined, FileSearchOutlined, ReloadOutlined, RobotOutlined, UploadOutlined } from '@ant-design/icons'

const normalizeMatchText = (value) => String(value || '').trim().toLocaleLowerCase()

// 以「标题+用户名」或「网址+用户名」判定是否和本地已有帐号重复
const findDuplicateAccount = (account, existingAccounts) => {
  const title = normalizeMatchText(account.title)
  const username = normalizeMatchText(account.username)
  const link = normalizeMatchText(account.link)
  if (!username && !title && !link) return null
  for (const existing of existingAccounts || []) {
    const existingTitle = normalizeMatchText(existing.title)
    const existingUsername = normalizeMatchText(existing.username)
    const existingLink = normalizeMatchText(existing.link)
    if (title && username && title === existingTitle && username === existingUsername) {
      return { account: existing, reason: '标题和用户名相同' }
    }
    if (link && username && link === existingLink && username === existingUsername) {
      return { account: existing, reason: '登录地址和用户名相同' }
    }
  }
  return null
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
    const { apiKey, baseUrl, apiMode, model, sourceType, sourceText, fileName, fileContent, privacyAccepted } = this.state
    const isCli = apiMode?.startsWith('cli_')
    if (!apiKey && !isCli && !this.props.desktopAi) return this.setState({ errorMessage: '请先输入 OpenAI API Key' })
    if (isCli && !model.trim()) return this.setState({ errorMessage: '请先选择或填写 CLI 模型名称' })
    if (!privacyAccepted) return this.setState({ errorMessage: '请先确认数据发送范围' })
    const isFileSource = sourceType === 'file' || sourceType === 'browser_password'
    const content = isFileSource ? fileContent : sourceText
    if (!content.trim()) {
      return this.setState({ errorMessage: isFileSource ? '请先选择要分析的文件' : '请先输入要分析的文字' })
    }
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
      this.setState({ doing: false })
      this.applyResult(this.mergeBrowserCredentials(result))
    } catch (error) {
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
    const accountDecisions = accounts.map(account => {
      const duplicate = findDuplicateAccount(account, existingAccounts)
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

  applyResult = (result) => {
    const draft = this.buildDraft(result)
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
    accountDecisions[index] = { ...accountDecisions[index], selected: checked }
    this.setState({ accountDecisions })
  }

  handleRemoveDraftAccount = (index) => {
    this.setState({
      draftAccounts: this.state.draftAccounts.filter((item, itemIndex) => itemIndex !== index),
      accountDecisions: this.state.accountDecisions.filter((item, itemIndex) => itemIndex !== index)
    })
  }

  handleSelectAllDraft = () => {
    const allSelected = this.state.accountDecisions.every(item => item.selected)
    this.setState({ accountDecisions: this.state.accountDecisions.map(item => ({ ...item, selected: !allSelected })) })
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

  handleParseExternalResult = () => {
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
      this.applyResult(this.mergeBrowserCredentials(result))
    } catch (error) {
      this.setState({ errorMessage: error.message || '外部分析结果解析失败' })
    }
  }

  handleImport = async () => {
    const { result, draftGroups, draftAccounts, accountDecisions } = this.state
    if (!result) return
    const selectedIndexes = accountDecisions
      .map((decision, index) => (decision.selected ? index : -1))
      .filter(index => index !== -1)
    if (draftGroups.length === 0 && selectedIndexes.length === 0) {
      return this.setState({ errorMessage: '请至少保留一条要导入的帐号记录' })
    }
    this.setState({ doing: true, errorMessage: '' })
    try {
      await this.props.onImport({
        summary: result.summary,
        confidence: result.confidence,
        warnings: result.warnings,
        meta: result.meta,
        groups: draftGroups,
        accounts: selectedIndexes.map(index => ({
          ...draftAccounts[index],
          action: accountDecisions[index].action,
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
              <span className='ai-import-preview-count'>新建 {createCount} · 更新 {updateCount}</span>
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
                    <Checkbox checked={decision.selected} onChange={event => this.handleDecisionSelect(index, event.target.checked)} />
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
                    </div>
                    <div className='ai-import-row-side'>
                      <Segmented
                        size='small'
                        value={decision.action}
                        onChange={value => this.handleDecisionChange(index, value)}
                        options={[{ label: '新建', value: 'create' }, { label: '更新', value: 'update' }, { label: '跳过', value: 'skip' }]}
                      />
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
          <div className='ai-import-preview-hint'>重复账号默认更新，可改为新建或跳过。</div>
        )}
      </div>
    )
  }

  render () {
    const { open, onClose } = this.props
    const { apiKey, baseUrl, apiMode, model, modelOptions, modelListLoading, analyzeMode, sourceType, sourceText, fileName, browserPasswordCount, doing, errorMessage, result, accountDecisions, externalPromptOpen, externalPromptText, externalResultText, privacyAccepted } = this.state
    const pendingImportCount = result ? accountDecisions.filter(item => item.selected).length : 0
    const managing = this.state.workspaceMode === 'manage'
    return (
      <Modal
        open={open}
        onCancel={doing ? undefined : onClose}
        title={<div className='ai-workspace-title'>
          <span><RobotOutlined /> AI 智能导入</span>
          <Segmented size='small' aria-label='AI 功能' value={this.state.workspaceMode} disabled={doing || this.state.managerBusy} onChange={this.handleWorkspaceModeChange} options={[
            { label: '导入账号', value: 'import' }, { label: '管理密码库', value: 'manage' }
          ]} />
        </div>}
        width='calc(100vw - 24px)'
        centered
        className='ai-import-modal ai-vault-modal ai-workspace-modal'
        footer={managing ? null : [
          <Button key='close' onClick={onClose} disabled={doing}>关闭</Button>,
          analyzeMode === 'builtin' && <Button key='analyze' type='primary' icon={doing ? <Spin size='small' /> : <RobotOutlined />} onClick={this.handleAnalyze} disabled={doing}>
            {doing ? '分析中' : '开始分析'}
          </Button>,
          <Button key='import' type='primary' icon={<DownloadOutlined />} onClick={this.handleImport} disabled={doing || !result}>
            {pendingImportCount > 0 ? ('导入 ' + pendingImportCount + ' 条到密码库') : '导入到密码库'}
          </Button>
        ]}
      >
        <div className='ai-workspace-pane ai-workspace-import' hidden={managing}>
        <div className='ai-import-dialog'>
          <Alert message='先预览草案，确认后导入。' type='info' showIcon className='ai-import-alert' />
          <div className='ai-import-section ai-import-source-section'>
            <div className='ai-import-section-head'>
              <div className='ai-import-section-title'>输入内容</div>
              <Select
                value={sourceType}
                onChange={this.handleSourceTypeChange}
                options={[
                  { value: 'text', label: '文字' },
                  { value: 'file', label: '文件' },
                  { value: 'browser_password', label: '浏览器' }
                ]}
              />
            </div>
            {sourceType === 'text' ? (
              <Input.TextArea
                rows={7}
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
                <Button icon={<UploadOutlined />} onClick={this.handleSelectFile}>
                  {sourceType === 'browser_password' ? '选择浏览器密码 CSV' : '选择文本文件'}
                </Button>
                <div className='ai-import-file-name'>
                  {fileName || '尚未选择文件'}
                  {sourceType === 'browser_password' && browserPasswordCount > 0 ? ('，已识别 ' + browserPasswordCount + ' 条密码记录') : ''}
                </div>
                {sourceType === 'browser_password' && <div className='ai-import-file-tip'>支持 Microsoft Edge / Google Chrome 导出的密码 CSV，AI 会按域名和用途建议分组。</div>}
              </div>
            )}
          </div>
          <div className='ai-import-section'>
            <div className='ai-import-section-head'>
              <div className='ai-import-section-title'>分析方式</div>
              <Segmented
                value={analyzeMode}
                onChange={this.handleAnalyzeModeChange}
                options={[
                  { label: '内置 API', value: 'builtin' },
                  { label: '外部 AI', value: 'external' }
                ]}
              />
            </div>
            {analyzeMode === 'builtin' ? (
              <div className='ai-import-card'>
                {this.props.desktopAi ? <Alert type='info' message={`使用设置中的 ${apiMode} / ${model}`} /> : <div className='ai-import-connection-grid'>
                  <Input.Password
                    value={apiMode?.startsWith('cli_') ? '' : apiKey}
                    disabled={apiMode?.startsWith('cli_')}
                    onChange={this.handleApiKeyChange}
                    placeholder={apiMode?.startsWith('cli_') ? 'CLI 模式免 API Key' : 'OpenAI API Key'}
                  />
                  <Input
                    value={apiMode?.startsWith('cli_') ? '本地 CLI 执行通道' : baseUrl}
                    disabled={apiMode?.startsWith('cli_')}
                    onChange={this.handleBaseUrlChange}
                    placeholder={apiMode?.startsWith('cli_') ? '本地命令行执行通道' : '接口地址，例如 https://api.openai.com/v1'}
                  />
                  <Select
                    value={apiMode}
                    onChange={this.handleApiModeChange}
                    options={[
                      { value: 'responses', label: 'Responses' },
                      { value: 'chat_completions', label: 'Chat Completions' },
                      { value: 'cli_agy', label: 'Antigravity CLI (本地 agy)' },
                      { value: 'cli_codex', label: 'Codex CLI (本地 codex)' }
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
                </div>}
                {this.props.onOpenSettings && (
                  <div style={{ textAlign: 'right', marginTop: 4, marginBottom: 8 }}>
                    <Button type='link' size='small' onClick={() => { onClose(); this.props.onOpenSettings('ai') }}>
                      前往系统 AI 设置（可管理服务商预设）
                    </Button>
                  </div>
                )}
                <Checkbox checked={privacyAccepted} onChange={this.handlePrivacyAcceptedChange} className='ai-import-privacy-confirm'>
                  我确认当前内容将发送到所填 AI 接口；浏览器 CSV 的密码列只在本地合并，不会发送。
                </Checkbox>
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
                  rows={5}
                  value={externalResultText}
                  onChange={this.handleExternalResultChange}
                  placeholder='把其他 AI 返回的 JSON 结果粘贴到这里'
                  className='ai-import-external-result'
                />
              </div>
            )}
          </div>
          {errorMessage && <Alert message={errorMessage} type='error' showIcon className='ai-import-alert' />}
          {this.renderResult()}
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
