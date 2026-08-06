import React from 'react'
import { Alert, AutoComplete, Button, Checkbox, Divider, Input, Modal, Segmented, Select, Spin } from 'antd'
import { CopyOutlined, DownloadOutlined, FileSearchOutlined, ReloadOutlined, RobotOutlined, UploadOutlined } from '@ant-design/icons'

export default class AIImportDialog extends React.Component {
  modelCacheKey = 'aiImport.modelsCache'

  state = {
    apiKey: '',
    baseUrl: window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
    apiMode: window.localStorage.getItem('aiImport.apiMode') || 'responses',
    model: window.localStorage.getItem('aiImport.model') || 'gpt-5',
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
    errorMessage: ''
  }

  componentDidUpdate (prevProps) {
    if (!prevProps.open && this.props.open) {
      const cachedModels = this.readCachedModels()
      this.setState({
        doing: false,
        result: null,
        errorMessage: '',
        modelOptions: cachedModels.models,
        modelListLoadedAt: cachedModels.updatedAt,
        autoLoadedModels: cachedModels.models.length > 0,
        privacyAccepted: false
      })
      if (this.state.apiKey && cachedModels.models.length === 0) {
        this.scheduleAutoLoadModels(this.state.apiKey)
      }
    }
    if (prevProps.open && !this.props.open) {
      if (this.autoLoadTimer) {
        clearTimeout(this.autoLoadTimer)
        this.autoLoadTimer = null
      }
      this.setState({
        apiKey: '',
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
    if (this.autoLoadTimer) {
      clearTimeout(this.autoLoadTimer)
      this.autoLoadTimer = null
    }
  }

  readCachedModels = () => {
    const raw = window.localStorage.getItem(this.modelCacheKey)
    if (!raw) return { models: [], updatedAt: '' }
    try {
      const parsed = JSON.parse(raw)
      return {
        models: Array.isArray(parsed.models) ? parsed.models : [],
        updatedAt: parsed.updatedAt || ''
      }
    } catch (error) {
      return { models: [], updatedAt: '' }
    }
  }

  writeCachedModels = (models) => {
    const updatedAt = new Date().toLocaleString('zh-CN')
    window.localStorage.setItem(this.modelCacheKey, JSON.stringify({ models, updatedAt }))
    this.setState({ modelOptions: models, modelListLoadedAt: updatedAt, autoLoadedModels: true })
  }

  scheduleAutoLoadModels = (apiKey) => {
    if (!apiKey || this.state.autoLoadedModels || this.state.modelListLoading) return
    if (this.autoLoadTimer) clearTimeout(this.autoLoadTimer)
    this.autoLoadTimer = setTimeout(() => {
      this.autoLoadTimer = null
      this.handleFetchModels(true)
    }, 700)
  }

  handleApiKeyChange = (e) => {
    const apiKey = e.target.value
    this.setState({ apiKey, errorMessage: '' })
    if (this.props.open) this.scheduleAutoLoadModels(apiKey)
  }

  handleBaseUrlChange = (e) => {
    const baseUrl = e.target.value
    window.localStorage.setItem('aiImport.baseUrl', baseUrl)
    this.setState({ baseUrl, errorMessage: '', autoLoadedModels: false, privacyAccepted: false })
  }

  handleApiModeChange = (value) => {
    window.localStorage.setItem('aiImport.apiMode', value)
    this.setState({ apiMode: value, errorMessage: '' })
  }

  handleModelChange = (value) => {
    const model = value || ''
    window.localStorage.setItem('aiImport.model', model)
    this.setState({ model, errorMessage: '' })
  }

  handleFetchModels = async (silent = false) => {
    const { apiKey, baseUrl } = this.state
    if (!apiKey) {
      if (!silent) this.setState({ errorMessage: '请先输入 OpenAI API Key' })
      return
    }
    this.setState({ modelListLoading: true })
    if (!silent) this.setState({ errorMessage: '' })
    let loaded = false
    try {
      const models = await window.services.listOpenAIModels({ apiKey, baseUrl })
      this.writeCachedModels(models)
      loaded = true
      if (!this.state.model && models.length > 0) {
        window.localStorage.setItem('aiImport.model', models[0])
        this.setState({ model: models[0] })
      }
    } catch (error) {
      if (!silent) {
        this.setState({ errorMessage: error.message || '获取模型列表失败' })
      }
    } finally {
      this.setState({ modelListLoading: false, autoLoadedModels: loaded })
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
      result: null,
      errorMessage: ''
    })
  }

  handleAnalyzeModeChange = (value) => {
    this.setState({ analyzeMode: value, result: null, errorMessage: '' })
  }

  handleSourceTextChange = (e) => {
    this.setState({ sourceText: e.target.value, result: null, errorMessage: '', privacyAccepted: false })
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
        const prepared = window.services.prepareBrowserPasswordImport({
          fileName: file.name,
          content: rawContent
        })
        this.setState({
          fileName: prepared.fileName,
          fileContent: prepared.content,
          browserPasswordCount: prepared.count,
          browserCredentials: prepared.credentials || [],
          privacyAccepted: false,
          result: null,
          errorMessage: ''
        })
        return
      }
      this.setState({
        fileName: file.name,
        fileContent: rawContent,
        browserPasswordCount: 0,
        browserCredentials: [],
        privacyAccepted: false,
        result: null,
        errorMessage: ''
      })
    } catch (error) {
      this.setState({ errorMessage: error.message || '文件读取失败，请换成 UTF-8 文本文件重试' })
    }
  }

  handleAnalyze = async () => {
    const { apiKey, baseUrl, apiMode, model, sourceType, sourceText, fileName, fileContent, privacyAccepted } = this.state
    if (!apiKey) return this.setState({ errorMessage: '请先输入 OpenAI API Key' })
    if (!privacyAccepted) return this.setState({ errorMessage: '请先确认数据发送范围' })
    const isFileSource = sourceType === 'file' || sourceType === 'browser_password'
    const content = isFileSource ? fileContent : sourceText
    if (!content.trim()) {
      return this.setState({ errorMessage: isFileSource ? '请先选择要分析的文件' : '请先输入要分析的文字' })
    }
    this.setState({ doing: true, errorMessage: '' })
    try {
      const result = await window.services.analyzeImportWithAI({
        apiKey,
        baseUrl,
        apiMode,
        model,
        sourceType,
        fileName,
        content
      })
      this.setState({ doing: false, result: this.mergeBrowserCredentials(result) })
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
    const credentialMap = new Map(credentials.map(item => [item.source_id, item.password]))
    const credentialByAccount = new Map(credentials.map(item => [[item.username || '', item.link || ''].join('\n'), item.password]))
    return {
      ...result,
      accounts: result.accounts.map(account => {
        const accountKey = [account.username || '', account.link || ''].join('\n')
        const localPassword = credentialMap.has(account.source_id)
          ? credentialMap.get(account.source_id)
          : credentialByAccount.get(accountKey)
        return { ...account, password: localPassword === undefined ? (account.password || '') : localPassword }
      })
    }
  }

  handlePrivacyAcceptedChange = (e) => {
    this.setState({ privacyAccepted: e.target.checked, errorMessage: '' })
  }

  handleGenerateExternalPrompt = () => {
    const { sourceType, fileName } = this.state
    const content = this.getSourceContent()
    try {
      const externalPromptText = window.services.buildAiImportPrompt({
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
    window.utools.copyText(this.state.externalPromptText)
  }

  handleExternalResultChange = (e) => {
    this.setState({ externalResultText: e.target.value, result: null, errorMessage: '' })
  }

  handleParseExternalResult = () => {
    const { externalResultText, sourceType, fileName } = this.state
    if (!externalResultText.trim()) {
      return this.setState({ errorMessage: '请先粘贴外部 AI 返回的 JSON 结果' })
    }
    try {
      const result = window.services.parseExternalAiImportResult({
        text: externalResultText,
        sourceType,
        fileName
      })
      this.setState({ result: this.mergeBrowserCredentials(result), errorMessage: '' })
    } catch (error) {
      this.setState({ errorMessage: error.message || '外部分析结果解析失败' })
    }
  }

  handleImport = async () => {
    if (!this.state.result) return
    this.setState({ doing: true, errorMessage: '' })
    try {
      await this.props.onImport(this.state.result)
      this.setState({
        doing: false,
        result: null,
        sourceText: '',
        fileName: '',
        fileContent: '',
        browserPasswordCount: 0,
        browserCredentials: [],
        privacyAccepted: false,
        externalResultText: '',
        errorMessage: ''
      })
      this.props.onClose()
    } catch (error) {
      this.setState({ doing: false, errorMessage: error.message || '导入失败' })
    }
  }

  renderResult () {
    const { result } = this.state
    if (!result) return null
    const warnings = Array.isArray(result.warnings) ? result.warnings : []
    const groups = Array.isArray(result.groups) ? result.groups : []
    const accounts = Array.isArray(result.accounts) ? result.accounts : []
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
        <div className='ai-import-preview-section'>
          <div className='ai-import-preview-title'>建议创建分组（{groups.length}）</div>
          <div className='ai-import-preview-list'>
            {groups.length > 0 ? groups.map((group, index) => (
              <div key={index} className='ai-import-preview-item'>
                <div>{group.path.join(' / ') || 'AI 导入'}</div>
                <div className='ai-import-preview-item-sub'>{group.reason}</div>
              </div>
            )) : <div className='ai-import-preview-empty'>未识别到独立分组，导入时会按帐号记录自动补分组。</div>}
          </div>
        </div>
        <div className='ai-import-preview-section'>
          <div className='ai-import-preview-title'>建议创建密码记录（{accounts.length}）</div>
          <div className='ai-import-preview-list'>
            {accounts.length > 0 ? accounts.map((account, index) => (
              <div key={index} className='ai-import-preview-item'>
                <div>{account.title || ('AI 导入记录 ' + (index + 1))}</div>
                <div className='ai-import-preview-item-sub'>
                  {(account.group_path && account.group_path.length > 0 ? account.group_path.join(' / ') : 'AI 导入') + ' | ' + (account.username || '无用户名')}
                </div>
              </div>
            )) : <div className='ai-import-preview-empty'>未识别到可导入的帐号记录。</div>}
          </div>
        </div>
      </div>
    )
  }

  render () {
    const { open, onClose } = this.props
    const { apiKey, baseUrl, apiMode, model, modelOptions, modelListLoading, analyzeMode, sourceType, sourceText, fileName, browserPasswordCount, doing, errorMessage, result, externalPromptOpen, externalPromptText, externalResultText, privacyAccepted } = this.state
    return (
      <Modal
        open={open}
        onCancel={doing ? undefined : onClose}
        title='AI 智能导入'
        width={760}
        centered
        className='ai-import-modal'
        footer={[
          <Button key='close' onClick={onClose} disabled={doing}>关闭</Button>,
          analyzeMode === 'builtin' && <Button key='analyze' type='primary' icon={doing ? <Spin size='small' /> : <RobotOutlined />} onClick={this.handleAnalyze} disabled={doing}>
            {doing ? '分析中' : '开始分析'}
          </Button>,
          <Button key='import' type='primary' icon={<DownloadOutlined />} onClick={this.handleImport} disabled={doing || !result}>
            导入到密码库
          </Button>
        ]}
      >
        <div className='ai-import-dialog'>
          <Alert message='AI 会先生成分组和密码记录草案，确认后才写入本地数据库。' type='info' showIcon className='ai-import-alert' />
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
                <div className='ai-import-connection-grid'>
                  <Input.Password value={apiKey} onChange={this.handleApiKeyChange} placeholder='OpenAI API Key' />
                  <Input value={baseUrl} onChange={this.handleBaseUrlChange} placeholder='接口地址，例如 https://api.openai.com/v1' />
                  <Select
                    value={apiMode}
                    onChange={this.handleApiModeChange}
                    options={[
                      { value: 'responses', label: 'Responses' },
                      { value: 'chat_completions', label: 'Chat Completions' }
                    ]}
                  />
                  <div className='ai-import-model-box'>
                    <AutoComplete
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
      </Modal>
    )
  }
}
