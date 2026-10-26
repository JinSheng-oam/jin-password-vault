import React from 'react'
import { Alert, AutoComplete, Button, Input, Select, Tag } from 'antd'
import {
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SaveOutlined,
  ThunderboltOutlined,
  UploadOutlined
} from '@ant-design/icons'
import { AI_PRESETS } from './settingsDefaults'

export default class AiSettings extends React.Component {
  state = {
    aiApiKey: window.localStorage.getItem('aiImport.apiKey') || '',
    aiBaseUrl: window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1',
    aiApiMode: window.localStorage.getItem('aiImport.apiMode') || 'responses',
    aiModel: window.localStorage.getItem('aiImport.model') || 'gpt-5',
    aiModels: (() => {
      try {
        const c = JSON.parse(window.localStorage.getItem('aiImport.modelsCache') || '{}')
        if (window.localStorage.getItem('aiImport.apiMode') === 'cli_codex' && c.source !== 'cli_codex') return []
        if (window.localStorage.getItem('aiImport.apiMode') !== 'cli_codex' && c.source === 'cli_codex') return []
        return Array.isArray(c.models) && c.models.length > 0
          ? c.models
          : ['gpt-5', 'gpt-4o', 'gpt-4o-mini', 'deepseek-chat', 'qwen-plus']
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
  componentDidMount() {
    if (this.state.aiApiMode === 'cli_codex' && !this.state.aiModels.length) this.handleFetchModelsOnly()
  }
  isDialogOpen = () => Boolean(false)
  handleSelectAiPreset = (preset) => {
    const isOllama = preset.key === 'ollama'
    const isCli = preset.isCli || preset.key?.startsWith('cli_')
    this.setState(
      {
        aiBaseUrl: preset.baseUrl,
        aiApiMode: preset.apiMode,
        aiModel: preset.key === 'cli_codex' ? '' : preset.model || this.state.aiModel,
        aiApiKey: isCli ? '' : isOllama && !this.state.aiApiKey ? 'ollama' : this.state.aiApiKey,
        aiModels:
          preset.key === 'cli_codex'
            ? []
            : preset.models && preset.models.length > 0
            ? preset.models
            : this.state.aiModels,
        aiTestResult: null,
        aiSaveMessage: ''
      },
      () => {
        if (preset.key === 'cli_codex') this.handleFetchModelsOnly()
      }
    )
  }

  acceptCliModels = (res, source) => {
    if (!res.ok) throw new Error(res.error || '获取本地 CLI 模型列表失败')
    if (!Array.isArray(res.models) || !res.models.length) throw new Error('本地 CLI 未返回可用模型')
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
    const resetModels = aiApiMode === 'cli_codex' || this.state.aiApiMode === 'cli_codex'
    this.setState(
      { aiApiMode, aiSaveMessage: '', aiTestResult: null, ...(resetModels ? { aiModels: [], aiModel: '' } : {}) },
      () => {
        if (aiApiMode === 'cli_codex') this.handleFetchModelsOnly()
      }
    )
  }

  handleSaveAiSettings = () => {
    const { aiApiKey, aiBaseUrl, aiApiMode, aiModel } = this.state
    const isCli = aiApiMode.startsWith('cli_')
    window.localStorage.setItem('aiImport.apiKey', aiApiKey.trim())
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
      window.localStorage.setItem(
        'aiImport.modelsCache',
        JSON.stringify({
          models: uniqueModels,
          updatedAt: new Date().toLocaleString()
        })
      )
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
        window.localStorage.setItem(
          'aiImport.modelsCache',
          JSON.stringify({
            models,
            updatedAt: new Date().toLocaleString()
          })
        )
        this.setState({ aiModels: models })
      }
    } catch (error) {
      this.setState({ aiTestResult: { success: false, message: error.message || '获取模型列表失败' } })
    } finally {
      this.setState({ aiModelLoading: false, aiTesting: false })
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
                  message="本地命令行免密模式"
                  description="当前模式直接调用本机已登录或已配置的 CLI（如 agy / codex）进行结构化分析，无需在本插件填写第三方 API Key，元数据通过本地进程通道安全交互。"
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
                  onChange={(e) => this.setState({ aiBaseUrl: e.target.value, aiSaveMessage: '', aiTestResult: null })}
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
                  onChange={(e) => this.setState({ aiApiKey: e.target.value, aiSaveMessage: '', aiTestResult: null })}
                />
                <div className="setting-field-help">
                  {aiApiMode.startsWith('cli_')
                    ? '直接通过本机命令行进程调用，使用本地 CLI 已认证会话，免输入第三方 API Key，密码绝不出境。'
                    : '保存后保存在本地存储中，在“AI 智能导入”的导入和管理功能中自动生效。'}
                </div>
              </div>

              <div className="setting-cloud-row">
                <div className="setting-field">
                  <div className="setting-field-label">接口协议类型</div>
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
                  保存 AI 配置
                </Button>
                <Button loading={aiTesting} icon={<ThunderboltOutlined />} onClick={this.handleTestAiConnection}>
                  {aiApiMode.startsWith('cli_') ? '测试本地 CLI 状态与同步模型' : '测试连通性并拉取模型'}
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
                <div className="setting-panel-title">隐私脱敏守则与快捷直达</div>
              </div>

              <div className="setting-ai-security-box">
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-green">
                    <SafetyCertificateOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>零密码出境承诺</strong>
                    <p>
                      密码库中的主密码、账号密码、支付卡信息与 TOTP 双重认证密钥永远保留在本地设备，绝不包含在发往 AI
                      的请求中。
                    </p>
                  </div>
                </div>
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-blue">
                    <RobotOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>仅元数据脱敏分析</strong>
                    <p>
                      仅在您明确勾选授权后，将所选账号的标题、网址、用户名和分组目录发送给您配置的大模型，用于整理分类和补充说明。
                    </p>
                  </div>
                </div>
                <div className="setting-ai-sec-item">
                  <div className="setting-ai-sec-icon is-purple">
                    <ReloadOutlined />
                  </div>
                  <div className="setting-ai-sec-text">
                    <strong>本地生成执行与即时撤销</strong>
                    <p>
                      所有建议变更均先以草案形式生成，经检查比对后由您点击应用。每次批量变更均支持在主界面随时“撤销最近一批”。
                    </p>
                  </div>
                </div>
              </div>

              <div className="setting-ai-shortcuts">
                <div className="setting-field-label">快速进入 AI 功能</div>
                <div className="setting-ai-shortcut-buttons">
                  <Button
                    block
                    size="large"
                    icon={<UploadOutlined />}
                    onClick={() => {
                      if (this.props.onCancel) this.props.onCancel()
                      if (this.props.onOpenAiImport) this.props.onOpenAiImport()
                    }}
                  >
                    打开 AI 智能导入与管理
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
