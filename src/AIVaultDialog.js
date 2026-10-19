import React from 'react'
import MarkdownMessage from './MarkdownMessage'
import { Alert, Button, Checkbox, Empty, Input, Modal, Segmented, Select, Spin, Tag, Tooltip } from 'antd'
import {
  BranchesOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOutlined,
  HistoryOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SendOutlined,
  SettingOutlined,
  UndoOutlined,
  UserOutlined
} from '@ant-design/icons'

const PROMPT_SUGGESTIONS = [
  { icon: <FolderOutlined />, label: '整理未分组', prompt: '按用途整理分组，把未分组的账号归类到对应分组中' },
  { icon: <EditOutlined />, label: '完善说明网址', prompt: '检查账号列表，补充常见账号说明并修正网址格式' },
  { icon: <BranchesOutlined />, label: '查重与层级', prompt: '检查重复或相似的账号，并帮我规划合理的分组层级' }
]

const LABELS = { create_group: '创建分组', rename_group: '重命名分组', move_group: '移动分组', move_account: '移动账号', update_account: '修改资料', replace_password: '修改密码', delete_account: '删除账号', delete_group: '删除分组' }
const FIELDS = { title: '标题', username: '用户名', link: '网址', remark: '说明' }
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
    scope: defaultScope, selectedGroupId: initialGroupId, tab: 'chat', context: null, messages: [], input: '', operations: [], selected: [], passwords: {}, preview: null,
    conversationId: '', history: [], historyOpen: false, busy: false, error: '', canUndo: false,
    configured: desktopAi ? Boolean(aiSettings.configured) : false,
    apiKey: desktopAi ? '' : (aiSettings.apiKey ?? (window.localStorage.getItem('aiImport.apiKey') || '')),
    baseUrl: aiSettings.baseUrl ?? (desktopAi ? 'https://api.openai.com/v1' : window.localStorage.getItem('aiImport.baseUrl') || 'https://api.openai.com/v1'),
    apiMode: aiSettings.apiMode ?? (desktopAi ? 'responses' : window.localStorage.getItem('aiImport.apiMode') || 'responses'),
    model: aiSettings.model ?? (desktopAi ? 'gpt-5' : window.localStorage.getItem('aiImport.model') || 'gpt-5')
  }
}

export default class AIVaultDialog extends React.Component {
  state = initial(this.props)
  alive = true
  requestId = 0

  getAiService = () => this.props.aiService || window.services.aiVault

  isConfigured = () => this.props.desktopAi
    ? this.state.configured
    : Boolean(this.state.apiKey || this.state.apiMode?.startsWith('cli_'))

  componentDidMount () {
    this.refreshContext()
    this.loadHistory()
    Promise.resolve(this.getAiService().canUndo()).then(canUndo => {
      if (this.alive) this.setState({ canUndo })
    }).catch(error => { if (this.alive) this.setState({ error: error.message }) })
  }

  componentDidUpdate (prevProps, prevState) {
    if (prevState.busy !== this.state.busy) this.props.onBusyChange?.(this.state.busy)
    if (!this.props.desktopAi && this.props.aiSettings && ['apiKey', 'baseUrl', 'apiMode', 'model'].some(key => prevProps.aiSettings?.[key] !== this.props.aiSettings[key])) {
      const { apiKey, baseUrl, apiMode, model } = this.props.aiSettings
      this.setState({ apiKey, baseUrl, apiMode, model })
    }
  }

  componentWillUnmount () {
    this.alive = false
    this.requestId++
    if (this.confirmDialog) this.confirmDialog.destroy()
    Promise.resolve(this.getAiService().close()).catch(() => {})
    this.state = initial(this.props)
  }

  loadHistory = async () => {
    try { this.setState({ history: await this.getAiService().listConversations() }) } catch (error) { this.setState({ error: error.message }) }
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

  refreshContext = async (nextScope = this.state.scope, nextGroupId = this.state.selectedGroupId) => {
    try {
      this.requestId++
      let scope = nextScope
      let groupId = nextGroupId !== undefined ? nextGroupId : (this.state.selectedGroupId || this.props.groupId || '')
      const accountIds = this.props.accountIds || []
      const availableGroups = this.getAvailableGroups()
      let fallbackError = ''

      if (scope === 'selected' && (!accountIds || accountIds.length === 0)) {
        scope = 'all'
        fallbackError = '未检测到选中的账号，已自动切换为整个密码库'
      }

      if (scope === 'group') {
        if (!groupId || (availableGroups.length > 0 && !availableGroups.some(g => (g.id || g._id) === groupId))) {
          if (availableGroups.length > 0) {
            groupId = availableGroups[0].id || availableGroups[0]._id
          } else {
            scope = 'all'
            fallbackError = '当前密码库无分组，已自动切换为整个密码库'
          }
        }
      }

      let context = null
      try {
        context = await this.getAiService().context({ scope, groupId, accountIds })
      } catch (err) {
        if (scope !== 'all') {
          try {
            context = await this.getAiService().context({ scope: 'all' })
            fallbackError = err.message + '，已自动切换为整个密码库'
            scope = 'all'
          } catch (fallbackErr) {
            throw err
          }
        } else {
          throw err
        }
      }

      this.setState({
        scope,
        selectedGroupId: groupId,
        context,
        operations: [],
        selected: [],
        preview: null,
        passwords: {},
        error: fallbackError,
        busy: false
      })
      return context
    } catch (error) {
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
    this.setState({ conversationId })
    await this.loadHistory()
  }

  // Refresh the snapshot without discarding conversation messages or the draft.
  ensureContext = async () => {
    const { scope, selectedGroupId } = this.state
    const groupId = selectedGroupId || this.props.groupId || ''
    const accountIds = this.props.accountIds || []
    try {
      const context = await this.getAiService().context({ scope, groupId, accountIds })
      this.setState({ context })
      return context
    } catch (error) {
      this.setState({ context: null, error: error.message })
      return null
    }
  }

  send = async () => {
    const { input, messages, apiKey, baseUrl, apiMode, model, busy } = this.state
    if (busy || !input.trim()) return
    if (!this.isConfigured()) return this.setState({ error: this.props.desktopAi ? '请先在应用设置中配置 AI API 或选择 Codex CLI' : '请先在系统设置中配置 AI API Key 或本地 CLI' })
    if (messages.length > 98) return this.setState({ error: '每个对话最多 100 条消息，请新建对话' })

    // Pass the returned token directly instead of waiting for React state updates.
    const context = await this.ensureContext()
    if (!context || !context.contextToken) {
      return // ensureContext already set the error message
    }

    const nextMessages = [...messages, { role: 'user', content: input.trim() }]
    const requestId = ++this.requestId
    this.setState({ busy: true, error: '' })
    try {
      const request = {
        contextToken: context.contextToken,
        scope: this.state.scope,
        groupId: this.state.selectedGroupId || this.props.groupId || '',
        accountIds: this.props.accountIds || [],
        messages: nextMessages,
        previousOperations: this.state.operations
      }
      if (!this.props.desktopAi) Object.assign(request, { apiKey, baseUrl, apiMode, model })
      const result = await this.getAiService().analyze(request)
      if (!this.alive || requestId !== this.requestId) return
      const complete = [...nextMessages, { role: 'assistant', content: result.reply }]
      this.setState({ messages: complete, input: '', operations: result.operations, selected: result.operations.map((_, i) => i), preview: result.preview, passwords: {} }, () => {
        this.saveHistory(complete, result.operations).catch(error => this.setState({ error: '草案已生成，但对话保存失败：' + error.message }))
      })
    } catch (error) {
      if (this.alive && requestId === this.requestId) this.setState({ error: error.message || 'AI 请求失败，请检查连接设置' })
    } finally { if (this.alive && requestId === this.requestId) this.setState({ busy: false }) }
  }

  editOperation = (index, field, value) => {
    const operations = this.state.operations.map((op, i) => i === index ? { ...op, [field]: value } : op)
    this.setState({ operations, preview: null, error: '' })
  }

  selectOperation = (index, checked) => {
    this.setState({ selected: checked ? [...this.state.selected, index] : this.state.selected.filter(i => i !== index), preview: null, error: '' })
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
      this.setState({ preview, error: '' })
      return preview
    } catch (error) { this.setState({ preview: null, error: error.message }); return null }
  }

  apply = async () => {
    const preview = await this.validate()
    if (!preview || !preview.rows.length) return
    const execute = async () => {
      try {
        const result = await this.getAiService().apply({ previewToken: preview.previewToken, passwords: this.state.passwords, confirmedDeletes: preview.deleteCount > 0 })
        this.setState({ canUndo: true, operations: [], selected: [], preview: null, passwords: {} })
        await this.props.onApplied()
        await this.refreshContext()
        try { await this.saveHistory(this.state.messages, [], '已应用 ' + result.count + ' 条记录调整') } catch (error) { this.setState({ error: '调整已完成，但结果保存失败：' + error.message }) }
      } catch (error) {
        if (error.code === 'AI_RECOVERY_REQUIRED') { await this.props.onRecoveryRequired(); return }
        if (error.message.includes('已自动恢复原数据')) { await this.props.onApplied(); await this.refreshContext() }
        this.setState({ error: error.message, preview: null, passwords: {} })
      }
    }
    if (preview.deleteCount) {
      this.confirmDialog = Modal.confirm({ title: '确认删除记录？', content: '本次将删除 ' + preview.deleteCount + ' 条账号或空分组。请核对调整预览。', okText: '确认删除并应用', okButtonProps: { danger: true }, cancelText: '取消', onOk: async () => { if (this.alive) await execute() } })
    } else execute()
  }

  undo = async () => {
    try {
      await this.getAiService().undoLast()
      this.setState({ canUndo: false })
      await this.props.onApplied()
      await this.refreshContext()
      try { await this.saveHistory(this.state.messages, [], '最近一批调整已撤销') } catch (error) { this.setState({ error: '撤销已完成，但结果保存失败：' + error.message }) }
    } catch (error) {
      if (error.code === 'AI_RECOVERY_REQUIRED') { await this.props.onRecoveryRequired(); return }
      this.setState({ error: error.message })
    }
  }

  newConversation = () => {
    this.requestId++
    this.setState({ messages: [], input: '', conversationId: '', operations: [], passwords: {}, preview: null, selected: [] }, () => this.refreshContext())
  }

  openConversation = (conversation) => {
    this.setState({ messages: conversation.messages, conversationId: conversation.id, historyOpen: false, tab: 'chat', input: '' }, () => {
      this.refreshContext()
      this.setState({ error: '已载入历史对话。请发送新的指令，基于当前密码库重新生成草案。' })
    })
  }

  deleteHistory = async (id) => {
    try {
      await this.getAiService().deleteConversation(id)
      if (this.state.conversationId === id) this.newConversation()
      await this.loadHistory()
    } catch (error) { this.setState({ error: error.message }) }
  }

  renderPreview () {
    const { operations, selected, passwords, context } = this.state
    const targets = [{ value: '', label: '顶层' }, ...(context?.destinations || []).map(g => ({ value: g.id, label: g.name + ' · ' + g.id })), ...operations.filter(o => o.type === 'create_group').map(o => ({ value: o.id, label: o.value || '新分组' }))]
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
    return (
      <div className='ai-vault-preview'>
        <Alert type='info' showIcon message='勾选要应用的调整；修改密码仅更新本地记录，不会修改网站密码。' />
        {!operations.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='还没有调整草案，请先通过对话提出要求' />}
        {operations.map((op, index) => {
          const account = context?.accounts.find(a => a.id === op.id)
          const group = context?.destinations.find(g => g.id === op.id)
          const label = account?.title || account?.username || group?.name || op.id
          const before = op.type === 'update_account' ? account?.[op.field] : op.type === 'rename_group' ? group?.name : ['move_account', 'move_group'].includes(op.type) ? targets.find(t => t.value === (account?.groupId || group?.parentId || ''))?.label : op.type === 'create_group' ? '未创建' : label
          const isDanger = op.type.startsWith('delete_')
          return (
            <div key={index} className={'ai-vault-operation' + (isDanger ? ' ai-vault-operation-danger' : '')}>
              <div className='ai-vault-operation-head'>
                <Checkbox checked={selected.includes(index)} onChange={e => this.selectOperation(index, e.target.checked)}>
                  <Tag color={opColors[op.type] || 'default'} className='ai-vault-op-tag'>{LABELS[op.type]}{op.field ? ' · ' + FIELDS[op.field] : ''}</Tag>
                </Checkbox>
                <strong className='ai-vault-operation-target'>{label}</strong>
              </div>
              <div className='ai-vault-diff-box'>
                <div className='ai-vault-before'>
                  <span className='ai-vault-diff-label'>原：</span>
                  <span className='ai-vault-diff-val'>{op.type === 'replace_password' ? '当前密码（加密隐藏）' : before || '空'}</span>
                </div>
                {['create_group', 'rename_group', 'update_account'].includes(op.type) && (
                  <div className='ai-vault-diff-after'>
                    <span className='ai-vault-diff-label'>新：</span>
                    <Input.TextArea aria-label='调整后的内容' autoSize={{ minRows: 1, maxRows: 4 }} value={op.value} onChange={e => this.editOperation(index, 'value', e.target.value)} />
                  </div>
                )}
                {['create_group', 'move_group', 'move_account'].includes(op.type) && (
                  <div className='ai-vault-diff-after'>
                    <span className='ai-vault-diff-label'>目标：</span>
                    <Select aria-label='目标分组' showSearch optionFilterProp='label' value={op.targetId} options={op.type === 'move_account' ? targets.filter(t => t.value) : targets} onChange={value => this.editOperation(index, 'targetId', value)} />
                  </div>
                )}
                {op.type === 'replace_password' && (
                  <div className='ai-vault-password'>
                    <Input.Password aria-label='本机新密码' placeholder='仅在本机输入新密码' value={passwords[op.id] || ''} onChange={e => this.setState({ passwords: { ...passwords, [op.id]: e.target.value } })} />
                    <Button onClick={async () => {
                      try {
                        const value = await this.getAiService().randomPassword()
                        this.setState({ passwords: { ...passwords, [op.id]: value } })
                      } catch (error) { this.setState({ error: error.message }) }
                    }}>生成</Button>
                  </div>
                )}
              </div>
              {isDanger && <Tag color='error'>将删除此记录</Tag>}
              {op.reason && <small className='ai-vault-reason'>{op.reason}</small>}
            </div>
          )
        })}
      </div>
    )
  }

  render () {
    const s = this.state
    const renderFrame = this.props.renderFrame || (({ content, footer }) => (
      <Modal open title={<span className='ai-vault-modal-title'><RobotOutlined className='ai-vault-modal-title-icon' />AI 管理密码库</span>} centered width='calc(100vw - 24px)' className='ai-vault-modal' onCancel={this.props.onClose} footer={footer}>{content}</Modal>
    ))
    return renderFrame({ footer: [
        <Button key='undo' icon={<UndoOutlined />} disabled={!s.canUndo || s.busy} className={s.canUndo ? 'ai-vault-btn-undo' : ''} onClick={this.undo}>撤销最近一批</Button>,
        <Button key='validate' disabled={!s.selected.length || s.busy} onClick={this.validate}>检查调整</Button>,
        <Button key='apply' type='primary' disabled={!s.selected.length || s.busy || s.tab !== 'preview' || s.historyOpen} onClick={this.apply}>应用所选调整（{s.selected.length}）</Button>
      ], content: (
        <div className='ai-vault-shell' onKeyDown={e => e.stopPropagation()}>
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
              {s.model && <Tag className='ai-vault-model-tag'>{s.apiMode?.startsWith('cli_') ? `${s.apiMode === 'cli_agy' ? 'agy' : 'codex'}: ${s.model}` : s.model}</Tag>}
            </div>
            <div className='ai-vault-control-actions'>
              <Button size='small' icon={<ReloadOutlined />} disabled={s.busy} onClick={() => this.refreshContext()}>刷新范围</Button>
              <Button size='small' icon={<PlusOutlined />} onClick={this.newConversation}>新对话</Button>
              <Button size='small' type={s.historyOpen ? 'primary' : 'default'} icon={<HistoryOutlined />} onClick={() => this.setState({ historyOpen: !s.historyOpen })}>历史</Button>
              {this.props.onOpenSettings && (
                <Button size='small' icon={<SettingOutlined />} onClick={() => { this.props.onClose?.(); this.props.onOpenSettings('ai') }}>设置</Button>
              )}
            </div>
          </div>
          {!this.isConfigured() && (
            <Alert
              type='warning'
              showIcon
              message={
                <span>
                  未配置 AI API 或本地 CLI，请前往 {this.props.onOpenSettings ? <Button type='link' size='small' style={{ padding: 0 }} onClick={() => { this.props.onClose?.(); this.props.onOpenSettings('ai') }}>{this.props.desktopAi ? '应用设置' : '系统 AI 设置'}</Button> : '设置'} 配置 API Key{this.props.desktopAi ? ' 或选择 Codex CLI' : ' 或切换为本地 CLI 模式'}
                </span>
              }
            />
          )}
          {s.error && <Alert type='error' showIcon message={s.error} />}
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
                    <div className='ai-vault-history-main-text'>{c.title}</div>
                    <small>{new Date(c.updatedAt).toLocaleString()} {c.result}</small>
                  </Button>
                  <Button type='text' danger aria-label='删除对话' icon={<DeleteOutlined />} onClick={() => this.deleteHistory(c.id)} />
                </div>
              ))}
            </div>
          ) : (
            <>
              <Segmented block value={s.tab} options={[{ value: 'chat', label: '对话' }, { value: 'preview', label: '调整预览（' + s.operations.length + '）' }]} onChange={tab => this.setState({ tab })} />
              <div className='ai-vault-scroll'>
                {s.tab === 'preview' ? this.renderPreview() : (
                  <div className='ai-vault-messages'>
                    {!s.messages.length && (
                      <div className='ai-vault-empty-guide'>
                        <div className='ai-vault-empty-avatar'>
                          <RobotOutlined />
                        </div>
                        <div className='ai-vault-empty-title'>AI 密码库管理助理</div>
                        <div className='ai-vault-empty-desc'>用自然语言描述整理需求，AI 仅分析脱敏元数据并本地生成调整草案</div>
                        <div className='ai-vault-privacy-badge'>
                          <SafetyCertificateOutlined />
                          <span>密码与密钥始终在本机加密，绝不出境</span>
                        </div>
                        <div className='ai-vault-prompt-suggestions'>
                          <span className='ai-vault-prompt-hint'>快捷示例：</span>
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
                    {s.busy && (
                      <div role='status' className='ai-vault-status-indicator'>
                        <Spin size='small' />
                        <span>正在生成调整草案…</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {s.tab === 'chat' && (
                <div className='ai-vault-compose-box'>
                  <Input.TextArea
                    aria-label='管理指令'
                    bordered={false}
                    className='ai-vault-compose-textarea'
                    placeholder='描述要调整的内容，例如“按用途整理未分组账号”（支持 Ctrl+Enter 快捷发送）'
                    value={s.input}
                    maxLength={16000}
                    autoSize={{ minRows: 2, maxRows: 3 }}
                    onChange={e => this.setState({ input: e.target.value })}
                    onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); this.send() } }}
                  />
                  <div className='ai-vault-compose-bar'>
                    <div className='ai-vault-compose-tip'>
                      <SafetyCertificateOutlined className='ai-vault-compose-tip-icon' />
                      <span>Ctrl + Enter 快捷发送 · 密码与凭据不离开本机</span>
                    </div>
                    <Tooltip title={!this.isConfigured() ? '请在应用设置中配置 AI' : !s.input.trim() ? '请输入管理指令' : ''}>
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
                  </div>
                </div>
              )}
              {s.preview && s.tab === 'preview' && (
                <div role='status' className='ai-vault-preview-status'>
                  已通过检查：{s.preview.rows.length} 项调整，{s.preview.deleteCount} 项删除
                </div>
              )}
            </>
          )}
        </div>
      )
    })
  }
}

