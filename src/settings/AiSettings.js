import React from 'react'
import { Alert, AutoComplete, Button, Input, Select, Tag } from 'antd'
import {
  CodeOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  ThunderboltOutlined,
  UploadOutlined
} from '@ant-design/icons'
import { AI_PRESETS } from './settingsDefaults'
import { CliDiagnostics } from '../CliDiagnostics'
import { readAiCredential } from '../aiCredential'
import { isCliMode, readModelCache } from '../aiModelCache'

export default class AiSettings extends React.Component {
  modelRequestId = 0
  state = {
    aiApiKey: readAiCredential(),
    aiBaseUrl: window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
    aiApiMode: window.localStorage.getItem('aiImport.apiMode') || 'responses',
    aiModel: window.localStorage.getItem('aiImport.model') || (isCliMode(window.localStorage.getItem('aiImport.apiMode')) ? '' : 'gpt-5'),
    aiModels: readModelCache(window.localStorage.getItem('aiImport.modelsCache'), window.localStorage.getItem('aiImport.apiMode') || 'responses').models,
    aiModelLoading: false,
    aiTesting: false,
    aiTestResult: null,
    aiSaveMessage: ''
  }
  componentDidMount() {
    if (isCliMode(this.state.aiApiMode) && !this.state.aiModels.length) this.handleFetchModelsOnly()
  }
  componentWillUnmount () { this.modelRequestId++ }
  isDialogOpen = () => Boolean(false)
  handleSelectAiPreset = (preset) => {
    this.modelRequestId++
    const isOllama = preset.key === 'ollama'
    const isCli = preset.isCli || preset.key?.startsWith('cli_')
    this.setState(
      {
        aiBaseUrl: preset.baseUrl,
        aiApiMode: preset.apiMode,
        aiModel: isCli ? '' : preset.model || this.state.aiModel,
        aiApiKey: isOllama && !this.state.aiApiKey ? 'ollama' : this.state.aiApiKey,
        aiModels:
          isCli
            ? []
            : preset.models && preset.models.length > 0
            ? preset.models
            : this.state.aiModels,
        aiTestResult: null,
        aiModelLoading: false, aiTesting: false,
        aiSaveMessage: ''
      },
      () => {
        if (isCli) this.handleFetchModelsOnly()
      }
    )
  }

  acceptCliModels = (res, source) => {
    if (!res.ok) throw new Error(res.error || '获取本地 CLI 模型列表失败')
    if (source === 'cli_agy' && !res.models?.length) {
      window.localStorage.setItem('aiImport.modelsCache', JSON.stringify({ models: [], source }))
      this.setState({ aiModels: [], aiTestResult: { success: true, message: res.warning || 'agy 已就绪，请手动填写模型名称' } })
      return { models: [], model: this.state.aiModel.trim() }
    }
    if (!Array.isArray(res.models) || !res.models.length) throw new Error(res.warning || '本地 CLI 未返回可用模型')
    const models = res.models
    const model = models.includes(this.state.aiModel.trim()) ? this.state.aiModel.trim() : res.defaultModel || models[0]
    window.localStorage.setItem(
      'aiImport.modelsCache',
      JSON.stringify({ models, source, updatedAt: new Date().toLocaleString() })
    )
    if (window.localStorage.getItem('aiImport.apiMode') === source) window.localStorage.setItem('aiImport.model', model)
    this.setState({ aiModels: models, aiModel: model })
    return { models, model }
  }

  handleAiApiModeChange = (aiApiMode) => {
    this.modelRequestId++
    const resetModels = isCliMode(aiApiMode) || isCliMode(this.state.aiApiMode)
    this.setState(
      { aiApiMode, aiSaveMessage: '', aiTestResult: null, aiModelLoading: false, aiTesting: false, ...(resetModels ? { aiModels: [], aiModel: '' } : {}) },
      () => {
        if (isCliMode(aiApiMode)) this.handleFetchModelsOnly()
      }
    )
  }

  handleSaveAiSettings = () => {
    const { aiApiKey, aiBaseUrl, aiApiMode, aiModel } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    if (isCli && !aiModel.trim()) return this.setState({ aiTestResult: { success: false, message: '请先选择或填写 CLI 模型名称' } })
    if (!isCli) {
      try { window.services.setSecureSetting('aiApiKey', aiApiKey.trim()) } catch (error) { return this.setState({ aiTestResult: { success: false, message: error.message || '安全存储不可用，未保存 Key' } }) }
    }
    window.localStorage.setItem(
      'aiImport.baseUrl',
      isCli ? aiBaseUrl.trim() : aiBaseUrl.trim() || 'https://api.openai.com/v1'
    )
    window.localStorage.setItem('aiImport.apiMode', aiApiMode)
    window.localStorage.setItem('aiImport.model', aiModel.trim() || (isCli ? 'default' : 'gpt-5'))
    this.setState({
      aiSaveMessage: isCli
        ? 'CLI 本地配置已保存，在 AI 智能导入与管理中即时生效'
        : 'AI 配置已保存，在 AI 智能导入与管理中即时生效'
    })
    setTimeout(() => {
      if (this.state.aiSaveMessage) this.setState({ aiSaveMessage: '' })
    }, 4000)
  }

  handleAiDraftChange = (field, value) => {
    this.modelRequestId++
    this.setState({ [field]: value, aiSaveMessage: '', aiTestResult: null, aiModelLoading: false, aiTesting: false })
  }

  handleClearAiApiKey = () => {
    this.modelRequestId++
    try { window.services.removeSecureSetting('aiApiKey') } catch (error) { return this.setState({ aiTesting: false, aiModelLoading: false, aiTestResult: { success: false, message: error.message || '清除 Key 失败' } }) }
    this.setState({ aiApiKey: '', aiSaveMessage: 'API Key 已从本机清除', aiTestResult: null, aiTesting: false, aiModelLoading: false })
  }

  handleTestAiConnection = async () => {
    const requestId = ++this.modelRequestId
    const { aiApiKey, aiBaseUrl, aiApiMode, aiModel, aiModels } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    if (!isCli && !aiApiKey.trim()) {
      return this.setState({ aiTesting: false, aiModelLoading: false, aiTestResult: { success: false, message: '请先填写 API Key（Ollama 本地可填任意字符）' } })
    }
    this.setState({ aiTesting: true, aiModelLoading: false, aiTestResult: null, aiSaveMessage: '' })
    try {
      if (isCli) {
        const cliType = aiApiMode === 'cli_agy' ? 'agy' : 'codex'
        const res = await window.services.checkLocalCli({ cliType })
        if (requestId !== this.modelRequestId || this.state.aiApiMode !== aiApiMode) return
        if (!res.ok) {
          return this.setState({
            aiTesting: false,
            aiTestResult: { success: false, message: res.error || '未检测到本地 CLI 命令' }
          })
        }
        if (aiApiMode === 'cli_agy' && !res.models?.length) {
          this.acceptCliModels(res, aiApiMode)
          this.setState({ aiTesting: false, aiTestResult: { success: true, message: res.warning || 'agy CLI 已就绪，请手动填写模型名称。' } })
          return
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
      if (requestId !== this.modelRequestId || this.state.aiApiMode !== aiApiMode) return
      const uniqueModels = Array.isArray(models) && models.length > 0 ? models : aiModels
      window.localStorage.setItem(
        'aiImport.modelsCache',
        JSON.stringify({
          models: uniqueModels, source: aiApiMode,
          updatedAt: new Date().toLocaleString()
        })
      )
      window.services.setSecureSetting('aiApiKey', aiApiKey.trim())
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
      if (requestId !== this.modelRequestId) return
      this.setState({
        aiTesting: false,
        aiTestResult: { success: false, message: error.message || '连接失败，请检查网络或 API Key' }
      })
    } finally {
      if (requestId === this.modelRequestId) this.setState({ aiTesting: false })
    }
  }

  handleFetchModelsOnly = async () => {
    const requestId = ++this.modelRequestId
    const { aiApiKey, aiBaseUrl, aiApiMode } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    if (!isCli && !aiApiKey.trim()) return
    this.setState({ aiModelLoading: true, aiTesting: false })
    try {
      if (isCli) {
        const cliType = aiApiMode === 'cli_agy' ? 'agy' : 'codex'
        const res = await window.services.checkLocalCli({ cliType })
        if (requestId !== this.modelRequestId || this.state.aiApiMode !== aiApiMode) return
        this.acceptCliModels(res, aiApiMode)
        return
      }
      const models = await window.services.listOpenAIModels({
        apiKey: aiApiKey.trim(),
        baseUrl: aiBaseUrl.trim() || 'https://api.openai.com/v1'
      })
      if (requestId !== this.modelRequestId || this.state.aiApiMode !== aiApiMode) return
      if (Array.isArray(models) && models.length > 0) {
        window.localStorage.setItem(
          'aiImport.modelsCache',
          JSON.stringify({
            models, source: aiApiMode,
            updatedAt: new Date().toLocaleString()
          })
        )
        this.setState({ aiModels: models })
      }
    } catch (error) {
      if (requestId !== this.modelRequestId) return
      this.setState({ aiTestResult: { success: false, message: error.message || '获取模型列表失败' } })
    } finally {
      if (requestId === this.modelRequestId) this.setState({ aiModelLoading: false })
    }
  }
  render() {
    const {
      aiApiKey,
      aiBaseUrl,
      aiApiMode,
      aiModel,
      aiModels,
      aiModelLoading,
      aiTesting,
      aiTestResult,
      aiSaveMessage
    } = this.state

    return (
      <>
        {this.props.active && (
          <div className="setting-columns">
            <div className="setting-panel setting-ai-config-panel">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-ai" aria-hidden="true">
                  <RobotOutlined />
                </span>
                <div className="setting-panel-title">AI 服务商与接口配置</div>
                {aiSaveMessage && (
                  <Tag color="success" className="setting-ai-save-tag">
                    {aiSaveMessage}
                  </Tag>
                )}
              </div>

              <div className="setting-field">
                <div className="setting-field-label">快速选择服务商预设</div>
                <div className="setting-ai-presets">
                  {AI_PRESETS.map((preset) => {
                    const isMatch = aiBaseUrl === preset.baseUrl && aiApiMode === preset.apiMode
                    return (
                      <Button
                        key={preset.key}
                        size="small"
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
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  message="使用本机已登录的 CLI，无需填写 API Key。"
                />
              )}

              <div className="setting-field">
                <div className="setting-field-label">
                  API 地址 (Base URL)
                  {aiApiMode.startsWith('cli_') && (
                    <Tag color="processing" style={{ marginLeft: 8 }}>
                      CLI 通道
                    </Tag>
                  )}
                </div>
                <Input
                  disabled={aiApiMode.startsWith('cli_')}
                  placeholder={
                    aiApiMode.startsWith('cli_')
                      ? '本地命令行执行通道 (无需填写 HTTP 地址)'
                      : '例如：https://api.openai.com/v1 或 http://localhost:11434/v1'
                  }
                  value={aiBaseUrl}
                  onChange={(e) => this.handleAiDraftChange('aiBaseUrl', e.target.value)}
                />
              </div>

              <div className="setting-field">
                <div className="setting-field-label">
                  API Key (接口密钥)
                  {aiApiMode.startsWith('cli_') && (
                    <Tag color="success" style={{ marginLeft: 8 }}>
                      CLI 免密模式
                    </Tag>
                  )}
                </div>
                <Input.Password
                  disabled={aiApiMode.startsWith('cli_')}
                  placeholder={
                    aiApiMode.startsWith('cli_')
                      ? '本地 CLI 自动使用已认证会话，无需配置 API Key'
                      : '填入 API Key（Ollama 本地私有模型可填任意字符）'
                  }
                  value={aiApiMode.startsWith('cli_') ? '' : aiApiKey}
                  onChange={(e) => this.handleAiDraftChange('aiApiKey', e.target.value)}
                />
              </div>

              <div className="setting-cloud-row setting-ai-row-grid">
                <div className="setting-field">
                  <div className="setting-field-label">接口协议类型</div>
                  <Select
                    value={aiApiMode}
                    onChange={this.handleAiApiModeChange}
                    popupMatchSelectWidth={false}
                    dropdownStyle={{ minWidth: 200 }}
                    options={[
                      { value: 'responses', label: 'Responses' },
                      { value: 'chat_completions', label: 'Chat Completions' },
                      { value: 'cli_agy', label: 'Antigravity CLI (本地)' },
                      { value: 'cli_codex', label: 'Codex CLI (本地)' }
                    ]}
                  />
                </div>
                <div className="setting-field">
                  <div className="setting-field-label">默认 AI 模型</div>
                  <div className="setting-ai-model-box">
                    <AutoComplete
                      value={aiModel}
                      options={aiModels.map((m) => ({ value: m }))}
                      filterOption={(input, option) =>
                        (option?.value || '').toLowerCase().includes(input.toLowerCase())
                      }
                      onChange={(v) => this.setState({ aiModel: v, aiSaveMessage: '', aiTestResult: null })}
                      placeholder="输入或选择模型"
                    />
                    <Button
                      loading={aiModelLoading}
                      onClick={this.handleFetchModelsOnly}
                      title={aiApiMode.startsWith('cli_') ? '检测本地 CLI 模型' : '从服务器拉取模型列表'}
                    >
                      刷新
                    </Button>
                  </div>
                </div>
              </div>

              {aiTestResult && (
                <Alert
                  type={aiTestResult.success ? 'success' : 'error'}
                  showIcon
                  className="setting-ai-alert"
                  message={aiTestResult.message}
                />
              )}

              <div className="setting-ai-actions">
                <Button type="primary" icon={<SaveOutlined />} onClick={this.handleSaveAiSettings}>
                  保存配置
                </Button>
                <Button loading={aiTesting} icon={<ThunderboltOutlined />} onClick={this.handleTestAiConnection}>
                  {aiApiMode.startsWith('cli_') ? '测试 CLI 并同步模型' : '测试连通性并拉取模型'}
                </Button>
                <Button disabled={aiApiMode.startsWith('cli_') || !aiApiKey} onClick={this.handleClearAiApiKey}>
                  清除 Key
                </Button>
              </div>
            </div>

            <div className="setting-panel setting-ai-info-panel">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-security" aria-hidden="true">
                  <SafetyCertificateOutlined />
                </span>
                <div className="setting-panel-title">AI 工作台与安全边界</div>
              </div>

              <div className="setting-ai-quick-card">
                <div className="setting-ai-quick-body">
                  <div className="setting-ai-quick-icon">
                    <UploadOutlined />
                  </div>
                  <div className="setting-ai-quick-text">
                    <div className="setting-ai-quick-title">AI 智能导入与管理工作台</div>
                    <div className="setting-ai-quick-desc">
                      智能解析多格式文本、批量归类入库与自动整理账号
                    </div>
                  </div>
                </div>
                <Button
                  type="primary"
                  block
                  className="setting-ai-quick-btn"
                  onClick={() => {
                    if (this.props.onCancel) this.props.onCancel()
                    if (this.props.onOpenAiImport) this.props.onOpenAiImport()
                  }}
                >
                  打开 AI 智能导入与管理
                </Button>
              </div>

              {aiApiMode.startsWith('cli_') && (
                <div className="setting-ai-cli-card">
                  <div className="setting-ai-cli-header">
                    <div className="setting-ai-cli-badge">
                      <CodeOutlined />
                      <span>{aiApiMode === 'cli_agy' ? 'Antigravity CLI (本地 agy)' : 'Codex CLI (本地 codex)'}</span>
                    </div>
                    <Tag color="cyan">本地免密管道</Tag>
                  </div>
                  <CliDiagnostics
                    key={aiApiMode}
                    type={aiApiMode === 'cli_agy' ? 'agy' : 'codex'}
                    load={window.services.getLocalCliDiagnostics}
                    copy={(text) => {
                      window.utools.copyText(text)
                      this.setState({ aiSaveMessage: '脱敏诊断报告已复制' })
                    }}
                  />
                </div>
              )}

              <div className="setting-ai-security-box">
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-green">
                    <SafetyCertificateOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>敏感字段绝不外发</strong>
                    <p>
                      主密码、账号密码、支付卡信息与 TOTP 密钥物理隔离，绝不发送给模型。
                    </p>
                  </div>
                </div>
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-blue">
                    <RobotOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>按需传输元数据</strong>
                    <p>
                      仅发送所选账号的标题、网址、用户名和分组给配置的模型。
                    </p>
                  </div>
                </div>
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-purple">
                    <ReloadOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>变更透明可撤销</strong>
                    <p>
                      所有 AI 操作生成草案均由您人工确认后生效，并支持一键撤销。
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
