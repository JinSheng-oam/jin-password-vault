import React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Input, InputNumber, Modal, Select, Switch, Tag } from 'antd'
import {
  CloudSyncOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SkinOutlined
} from '@ant-design/icons'
import { desk, AUTO_LOCK_MINUTES } from './desktop'
import { ClientBackupActions } from '../../src/ClientBackupActions'
import { CliDiagnostics } from '../../src/CliDiagnostics'
import { PairingPanel } from './PairingPanel'
import { PasswordMaintenance } from './PasswordMaintenance'

export function Settings({ snapshot, onClose, refresh, onThemeChange }) {
  const [preferences, setPreferences] = useState({
    shortcut: 'Ctrl+Shift+Space',
    startAtLogin: false,
    secureStorage: true,
    autoLockMode: 'time',
    autoLockMinutes: 5,
    autoLockAction: 'lock',
    themeStyle: 'windows'
  })
  const [autoLockMode, setAutoLockMode] = useState('time')
  const [autoLockMinutes, setAutoLockMinutes] = useState(5)
  const [autoLockAction, setAutoLockAction] = useState('lock')
  const [aiSettings, setAiSettings] = useState({
    baseUrl: 'https://api.openai.com/v1',
    apiMode: 'responses',
    model: 'gpt-5',
    configured: false,
    keyConfigured: false,
    secureStorage: true
  })
  const [aiKeyDraft, setAiKeyDraft] = useState('')
  const [aiModels, setAiModels] = useState([])
  const [aiModelsBusy, setAiModelsBusy] = useState(false)
  const aiRequestRef = useRef(0)
  const isLocalCli = ['cli_codex', 'cli_agy'].includes(aiSettings.apiMode)
  const cliLabel = aiSettings.apiMode === 'cli_agy' ? 'agy CLI' : 'Codex CLI'
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(false)
  const [syncStatus, setSyncStatus] = useState(null)
  const [conflicts, setConflicts] = useState([])
  const [conflictDialog, setConflictDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({})
  const [shortcut, setShortcut] = useState('Ctrl+Shift+Space')

  useEffect(() => {
    desk
      .getPreferences()
      .then((value) => {
        setPreferences(value)
        setShortcut(value.shortcut)
        if (value.autoLockMode) setAutoLockMode(value.autoLockMode)
        if (value.autoLockMinutes) setAutoLockMinutes(Number(value.autoLockMinutes) || 5)
        if (value.autoLockAction) setAutoLockAction('lock')
        setUrl(snapshot.syncUrl || '')
      })
      .catch(() => {})
    desk
      .call('sync.status')
      .then((status) => {
        setSyncStatus(status)
        setUrl(status.url || '')
        setUsername(status.username || '')
      })
      .catch(() => {})
    desk.ai
      .getSettings()
      .then(setAiSettings)
      .catch(() => {})
  }, [snapshot.syncUrl])
  const setSectionFeedback = (section, type, text) => {
    setFeedback((current) => ({ ...current, [section]: text ? { type, text } : null }))
  }
  const renderSectionFeedback = (section) => {
    const item = feedback[section]
    return item && <Alert className="settings-feedback" type={item.type} showIcon message={item.text} />
  }
  const run = async (section, action) => {
    setBusy(true)
    setSectionFeedback(section, '', '')
    try {
      await action()
    } catch (failure) {
      setSectionFeedback(section, 'error', failure.message || '设置未能保存')
    } finally {
      setBusy(false)
    }
  }
  const updateThemeStyle = (nextStyle) =>
    run('theme', async () => {
      const next = await desk.savePreferences({ themeStyle: nextStyle })
      setPreferences((current) => ({ ...current, ...next, themeStyle: nextStyle }))
      setSectionFeedback('theme', 'success', '主题风格已应用')
      if (typeof onThemeChange === 'function') onThemeChange(nextStyle)
    })
  const saveAutoLock = () =>
    run('lock', async () => {
      const next = await desk.setAutoLock({ mode: autoLockMode, minutes: autoLockMinutes, action: autoLockAction })
      setPreferences((current) => ({ ...current, ...next }))
      setSectionFeedback('lock', 'success', '会话锁定设置已保存')
    })
  const saveWebdav = () =>
    run('webdav', async () => {
      const method = syncStatus && syncStatus.enabled ? 'sync.configure' : 'sync.enable'
      const next = await desk.call(method, { url, username, password, allowHttp })
      setPassword('')
      setSyncStatus(next)
      setSectionFeedback('webdav', 'success', 'WebDAV 同步设置已保存')
      await refresh()
    })
  const updateShortcut = () =>
    run('shortcut', async () => {
      const value = await desk.setShortcut(shortcut)
      setShortcut(value)
      setPreferences((current) => ({ ...current, shortcut: value }))
      setSectionFeedback('shortcut', 'success', '快捷键已更新')
    })
  const updateStartup = (checked) =>
    run('startup', async () => {
      const next = await desk.setStartup(checked)
      setPreferences((current) => ({ ...current, startAtLogin: next }))
      setSectionFeedback('startup', 'success', next ? '已开启开机启动' : '已关闭开机启动')
    })
  const disconnect = () =>
    run('webdav', async () => {
      const next = await desk.call('sync.disconnect')
      setSyncStatus(next)
      setSectionFeedback('webdav', 'success', '已暂停同步，本机密码库仍可使用')
    })
  const loadConflicts = () =>
    run('webdav', async () => {
      setConflicts(await desk.call('sync.conflicts'))
      setConflictDialog(true)
    })
  const keepConflict = (conflict, index) =>
    run('webdav', async () => {
      setSyncStatus(await desk.call('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index }))
      const remaining = await desk.call('sync.conflicts')
      setConflicts(remaining)
      if (!remaining.length) setConflictDialog(false)
      await refresh()
      setSectionFeedback('webdav', 'success', '已保留所选版本')
    })
  const saveAiSettings = () =>
    run('ai', async () => {
      const next = await desk.ai.saveSettings({ ...aiSettings, apiKey: aiKeyDraft })
      setAiSettings(next)
      setAiKeyDraft('')
      setSectionFeedback('ai', 'success', 'AI 设置已保存')
    })
  const clearAiApiKey = () =>
    run('ai', async () => {
      const next = await desk.ai.saveSettings({ ...aiSettings, clearApiKey: true })
      setAiSettings(next)
      setAiKeyDraft('')
      setSectionFeedback('ai', 'success', '已清除保存的 AI API Key')
    })
  const loadAiModels = async () => {
    const requestId = ++aiRequestRef.current
    setAiModelsBusy(true)
    setSectionFeedback('ai', '', '')
    try {
      const result = await desk.ai.listModels({ ...aiSettings, apiKey: aiKeyDraft, refresh: true })
      if (requestId !== aiRequestRef.current) return
      setAiModels(result.models || [])
      if (
        result.defaultModel &&
        (!aiSettings.model || (isLocalCli && !result.models.includes(aiSettings.model)))
      ) {
        setAiSettings((current) => ({ ...current, model: result.defaultModel }))
      }
      setSectionFeedback(
        'ai',
        result.warning ? 'warning' : 'success',
        result.warning || (result.version
          ? `已读取 ${result.models.length} 个 ${cliLabel} 模型（${result.version}）`
          : `已读取 ${result.models.length} 个可用模型`)
      )
    } catch (failure) {
      if (requestId === aiRequestRef.current) setSectionFeedback('ai', 'error', failure.message || '读取模型失败')
    } finally {
      if (requestId === aiRequestRef.current) setAiModelsBusy(false)
    }
  }
  useEffect(() => {
    const requestId = ++aiRequestRef.current
    const apiMode = aiSettings.apiMode
    if (!['cli_codex', 'cli_agy'].includes(apiMode)) {
      setAiModels([])
      setAiModelsBusy(false)
      setFeedback((current) => ({ ...current, ai: null }))
      return () => { aiRequestRef.current += 1 }
    }
    setFeedback((current) => ({ ...current, ai: null }))
    setAiModelsBusy(true)
    desk.ai
      .listModels({ apiMode, refresh: false })
      .then((result) => {
        if (requestId !== aiRequestRef.current) return
        setAiModels(result.models || [])
        setAiSettings((current) => {
          if (current.apiMode !== apiMode) return current
          const model = result.models?.includes(current.model) ? current.model : result.defaultModel || current.model
          return model === current.model ? current : { ...current, model }
        })
        if (result.warning) setSectionFeedback('ai', 'warning', result.warning)
      })
      .catch((failure) => {
        if (requestId === aiRequestRef.current) setSectionFeedback('ai', 'error', failure.message || '读取 CLI 模型失败')
      })
      .finally(() => {
        if (requestId === aiRequestRef.current) setAiModelsBusy(false)
      })
    return () => {
      aiRequestRef.current += 1
    }
  }, [aiSettings.apiMode])

  return (
    <Modal open centered width={640} title="应用设置" footer={null} onCancel={onClose}>
      <div className="settings-body">
        <section className="settings-section"><h3>加密备份与本机数据</h3><ClientBackupActions call={desk.call} onChanged={refresh} /></section>
        <section className="settings-section desktop-ai-settings">
          <h3>
            <RobotOutlined /> AI 管理
          </h3>
          <p className="settings-help">
            AI 接收所选账号的标题、用户名、网址、备注和分组，不发送密码或 TOTP；改动需预览确认。
          </p>
          <label>AI 接口</label>
          <Select
            aria-label="AI 接口"
            value={aiSettings.apiMode}
            onChange={(apiMode) => {
              aiRequestRef.current += 1
              setAiModels([])
              setAiModelsBusy(false)
              setAiSettings((current) => ({ ...current, apiMode, model: '' }))
            }}
            options={[
              { value: 'cli_codex', label: 'Codex CLI（本地）' },
              { value: 'cli_agy', label: 'agy CLI（本地）' },
              { value: 'responses', label: 'Responses API' },
              { value: 'chat_completions', label: 'Chat Completions' }
            ]}
          />
          {isLocalCli ? (
            <Alert
              className="settings-alert"
              type="info"
              showIcon
              message={`请先在本机安装并登录 ${cliLabel}。`}
            />
          ) : (
            <>
              <label>服务地址</label>
              <Input
                value={aiSettings.baseUrl}
                onChange={(event) => setAiSettings((current) => ({ ...current, baseUrl: event.target.value }))}
                placeholder="https://api.openai.com/v1"
              />
              <label>API Key</label>
              <Input.Password
                autoComplete="new-password"
                value={aiKeyDraft}
                onChange={(event) => setAiKeyDraft(event.target.value)}
                placeholder={
                  aiSettings.keyConfigured ? '已保存；留空则保留现有密钥' : '仅保存在 Windows 用户安全存储中'
                }
              />
            </>
          )}
          <label>模型</label>
          <div className="desktop-ai-model-row">
            {aiSettings.apiMode === 'cli_codex' ? (
              <Select
                aria-label="AI 模型"
                showSearch
                optionFilterProp="label"
                value={aiSettings.model || undefined}
                onChange={(model) => setAiSettings((current) => ({ ...current, model }))}
                options={aiModels.map((model) => ({ value: model, label: model }))}
                placeholder="搜索并选择 Codex CLI 模型"
              />
            ) : (
              <>
                <Input
                  aria-label="AI 模型"
                  value={aiSettings.model}
                  onChange={(event) => setAiSettings((current) => ({ ...current, model: event.target.value }))}
                  placeholder="输入模型名称"
                  list="desktop-ai-model-list"
                />
                <datalist id="desktop-ai-model-list">
                  {aiModels.map((model) => (
                    <option key={model} value={model} />
                  ))}
                </datalist>
              </>
            )}
            <Button loading={aiModelsBusy} onClick={loadAiModels}>
              {isLocalCli ? '刷新模型' : '读取模型'}
            </Button>
          </div>
          <div className="settings-actions">
            <Button type="primary" loading={busy} onClick={saveAiSettings}>
              保存 AI 设置
            </Button>
            {!isLocalCli && aiSettings.keyConfigured && (
              <Button danger loading={busy} onClick={clearAiApiKey}>
                清除 API Key
              </Button>
            )}
            {aiSettings.configured && (
              <Tag color="green">{isLocalCli ? '本地 CLI' : '已配置'}</Tag>
            )}
          </div>
          {renderSectionFeedback('ai')}
          {isLocalCli && <CliDiagnostics key={aiSettings.apiMode} type={aiSettings.apiMode === 'cli_agy' ? 'agy' : 'codex'} load={desk.cliDiagnostics} copy={desk.copyText} />}
          {!isLocalCli && !aiSettings.secureStorage && (
            <Alert
              className="settings-alert"
              type="warning"
              showIcon
              message="Windows 安全存储不可用，API Key 仅保留在当前应用进程；退出后需重新输入。"
            />
          )}
        </section>
        <section className="settings-section">
          <h3>
            <CloudSyncOutlined /> WebDAV 双向同步
          </h3>
          {syncStatus && (
            <div className="sync-facts">
              <span>同步状态</span>
              <b>{syncStatus.enabled ? '已连接' : '仅本机'}</b>
              <span>待上传 / 冲突</span>
              <b>
                {syncStatus.pending} / {syncStatus.conflicts}
                {syncStatus.conflicts > 0 && (
                  <Button type="link" size="small" onClick={loadConflicts}>
                    处理冲突
                  </Button>
                )}
              </b>
              <span>最近成功</span>
              <b>{syncStatus.lastSuccess ? new Date(syncStatus.lastSuccess).toLocaleString('zh-CN') : '尚未同步'}</b>
            </div>
          )}
          {syncStatus?.warning && <Alert type="warning" showIcon message={syncStatus.warning} />}
          <PairingPanel status={syncStatus} />
          <PasswordMaintenance status={syncStatus} refresh={refresh} />
          {syncStatus?.requiresCredentials && (
            <Alert type="warning" showIcon message="请重新输入 WebDAV 密码后继续同步。" />
          )}
          <label>WebDAV 目录</label>
          <Input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://nas.example.com/dav/passwords/"
          />
          <div className="gate-two">
            <div>
              <label>用户名</label>
              <Input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
            </div>
            <div>
              <label>WebDAV 密码</label>
              <Input.Password
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </div>
          <Checkbox checked={allowHttp} onChange={(event) => setAllowHttp(event.target.checked)}>
            允许受信任局域网 HTTP
          </Checkbox>
          {allowHttp && <Alert type="warning" showIcon message="HTTP 会明文传输 WebDAV 凭据。" />}
          <div className="settings-actions">
            <Button type="primary" loading={busy} disabled={!url || !username || !password} onClick={saveWebdav}>
              {syncStatus?.enabled ? '验证并更新连接' : '启用同步'}
            </Button>
            {syncStatus?.enabled && (
              <>
                <Button
                  loading={busy}
                  onClick={() =>
                    run('webdav', async () => {
                      setSyncStatus(await desk.call('sync.run'))
                      await refresh()
                      setSectionFeedback('webdav', 'success', '同步完成')
                    })
                  }
                >
                  立即同步
                </Button>
                <Button loading={busy} onClick={disconnect}>
                  暂停同步
                </Button>
              </>
            )}
          </div>
          {renderSectionFeedback('webdav')}
          {!preferences.secureStorage && (
            <Alert
              className="settings-alert"
              type="info"
              showIcon
              message="Windows 安全存储不可用，WebDAV 密码仅保留在当前会话；下次启动需重新输入。"
            />
          )}
        </section>
        <section className="settings-section">
          <h3>
            <LockOutlined /> 会话安全与超时锁定
          </h3>
          <label>锁定方式</label>
          <Select
            value={autoLockMode}
            onChange={(value) => setAutoLockMode(value)}
            options={[
              { value: 'time', label: '经过一段时间（无操作自动锁定）' },
              { value: 'immediately', label: '立即锁定（窗口最小化或关闭至托盘时）' },
              { value: 'system-lock', label: '系统锁定时（Windows 锁屏时锁定）' },
              { value: 'never', label: '从不（仅退出应用或手动锁定时）' }
            ]}
          />
          {autoLockMode === 'time' && (
            <>
              <label style={{ marginTop: 10 }}>无操作时长</label>
              <Select
                value={AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? autoLockMinutes : 'custom'}
                onChange={(value) =>
                  setAutoLockMinutes(
                    value === 'custom' ? (AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? 30 : autoLockMinutes) : value
                  )
                }
                options={[
                  ...AUTO_LOCK_MINUTES.map((minutes) => ({
                    value: minutes,
                    label: minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时`
                  })),
                  { value: 'custom', label: '自定义' }
                ]}
              />
              {!AUTO_LOCK_MINUTES.includes(autoLockMinutes) && (
                <div className="settings-lock-custom">
                  <InputNumber
                    aria-label="自定义小时"
                    min={0}
                    max={24}
                    step={1}
                    precision={0}
                    value={Math.floor(autoLockMinutes / 60)}
                    onChange={(val) => {
                      const h = Math.max(0, Math.min(24, Number(val) || 0))
                      const m = autoLockMinutes % 60
                      setAutoLockMinutes(Math.max(1, Math.min(1440, h * 60 + m)))
                    }}
                  />
                  <span>小时</span>
                  <InputNumber
                    aria-label="自定义分钟"
                    min={0}
                    max={59}
                    step={1}
                    precision={0}
                    value={autoLockMinutes % 60}
                    onChange={(val) => {
                      const h = Math.floor(autoLockMinutes / 60)
                      const m = Math.max(0, Math.min(59, Number(val) || 0))
                      setAutoLockMinutes(Math.max(1, Math.min(1440, h * 60 + m)))
                    }}
                  />
                  <span>分钟</span>
                </div>
              )}
              <p className="settings-help" style={{ marginTop: 6 }}>
                无操作时长：1 分钟至 24 小时。
              </p>
            </>
          )}
          {autoLockMode === 'never' && (
            <p className="settings-help" style={{ marginTop: 6 }}>
              退出应用仍会结束解锁会话。
            </p>
          )}

          <div className="settings-actions">
            <Button type="primary" loading={busy} onClick={saveAutoLock}>
              保存锁定设置
            </Button>
          </div>
          {renderSectionFeedback('lock')}
        </section>
        <section className="settings-section">
          <h3>
            <SkinOutlined /> 外观与主题风格
          </h3>
          <div className="setting-row">
            <div>
              <b>界面风格</b>
            </div>
            <Select
              style={{ width: 230 }}
              value={preferences.themeStyle || 'windows'}
              disabled={busy}
              onChange={(value) => updateThemeStyle(value)}
              options={[
                { value: 'windows', label: '纸本文册' },
                { value: 'extension', label: '题名检阅' },
                { value: 'classic', label: '极简灰白' }
              ]}
            />
          </div>
          {renderSectionFeedback('theme')}
        </section>
        <section className="settings-section">
          <h3>
            <SafetyCertificateOutlined /> Windows 快捷设置
          </h3>
          <div className="setting-row">
            <div>
              <b>开机启动</b>
            </div>
            <Switch checked={preferences.startAtLogin} loading={busy} onChange={updateStartup} />
          </div>
          {renderSectionFeedback('startup')}
          <div className="shortcut-row">
            <div>
              <b>全局快速选择快捷键</b>
            </div>
            <Input
              value={shortcut}
              placeholder="例如 Ctrl+Alt+P"
              onChange={(event) => setShortcut(event.target.value)}
            />
            <Button loading={busy} onClick={updateShortcut}>
              保存
            </Button>
          </div>
          {renderSectionFeedback('shortcut')}
        </section>
      </div>
      <Modal
        open={conflictDialog}
        title="处理同步冲突"
        footer={null}
        width={620}
        onCancel={() => setConflictDialog(false)}
      >
        <p>每条冲突选择一个要保留的版本；其他版本将不再作为当前记录。</p>
        {renderSectionFeedback('webdav')}
        <div className="conflict-list">
          {conflicts.map((conflict) => (
            <section key={conflict.id}>
              <b>{conflict.id.startsWith('group/') ? '分组' : '账号'}冲突</b>
              {conflict.versions.map((version, index) => (
                <div className="conflict-version" key={index}>
                  <span>
                    {version.deleted ? '此版本删除了记录' : version.title || version.name || '未命名账号'}
                    <small>
                      {version.username || ''}{' '}
                      {version.updateAt ? new Date(version.updateAt).toLocaleString('zh-CN') : ''}
                    </small>
                  </span>
                  <Button loading={busy} onClick={() => keepConflict(conflict, index)}>
                    保留此版本
                  </Button>
                </div>
              ))}
            </section>
          ))}
        </div>
        {!conflicts.length && <Empty description="没有待处理冲突" />}
      </Modal>
    </Modal>
  )
}
