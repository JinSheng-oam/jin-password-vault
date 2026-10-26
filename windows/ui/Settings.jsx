import React from 'react'
import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Input, InputNumber, Modal, Select, Switch, Tag } from 'antd'
import {
  CloudSyncOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SkinOutlined
} from '@ant-design/icons'
import { desk, AUTO_LOCK_MINUTES } from './desktop'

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
        if (value.autoLockAction) setAutoLockAction(value.autoLockAction)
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
    setAiModelsBusy(true)
    setSectionFeedback('ai', '', '')
    try {
      const result = await desk.ai.listModels({ ...aiSettings, apiKey: aiKeyDraft, refresh: true })
      setAiModels(result.models || [])
      if (
        result.defaultModel &&
        (!aiSettings.model || (aiSettings.apiMode === 'cli_codex' && !result.models.includes(aiSettings.model)))
      ) {
        setAiSettings((current) => ({ ...current, model: result.defaultModel }))
      }
      setSectionFeedback(
        'ai',
        'success',
        result.version
          ? `已读取 ${result.models.length} 个 Codex CLI 模型（${result.version}）`
          : `已读取 ${result.models.length} 个可用模型`
      )
    } catch (failure) {
      setSectionFeedback('ai', 'error', failure.message || '读取模型失败')
    } finally {
      setAiModelsBusy(false)
    }
  }
  useEffect(() => {
    if (aiSettings.apiMode !== 'cli_codex') {
      setAiModels([])
      setFeedback((current) => ({ ...current, ai: null }))
      return undefined
    }
    let active = true
    setFeedback((current) => ({ ...current, ai: null }))
    setAiModelsBusy(true)
    desk.ai
      .listModels({ apiMode: 'cli_codex', refresh: false })
      .then((result) => {
        if (!active) return
        setAiModels(result.models || [])
        setAiSettings((current) => {
          if (current.apiMode !== 'cli_codex') return current
          const model = result.models?.includes(current.model) ? current.model : result.defaultModel || current.model
          return model === current.model ? current : { ...current, model }
        })
      })
      .catch((failure) => {
        if (active) setSectionFeedback('ai', 'error', failure.message || '读取 Codex CLI 模型失败')
      })
      .finally(() => {
        if (active) setAiModelsBusy(false)
      })
    return () => {
      active = false
    }
  }, [aiSettings.apiMode])

  return (
    <Modal open centered width={640} title="应用设置" footer={null} onCancel={onClose}>
      <div className="settings-body">
        <section className="settings-section desktop-ai-settings">
          <h3>
            <RobotOutlined /> AI 管理
          </h3>
          <p className="settings-help">
            AI 只接收你选定范围内的标题、用户名、网址、备注和分组。密码不会发送；改密只在本机预览后写入。
          </p>
          <label>AI 接口</label>
          <Select
            value={aiSettings.apiMode}
            onChange={(apiMode) => setAiSettings((current) => ({ ...current, apiMode }))}
            options={[
              { value: 'cli_codex', label: 'Codex CLI（本地）' },
              { value: 'responses', label: 'Responses API' },
              { value: 'chat_completions', label: 'Chat Completions' }
            ]}
          />
          {aiSettings.apiMode === 'cli_codex' ? (
            <Alert
              className="settings-alert"
              type="info"
              showIcon
              message="使用此电脑已安装并登录的 Codex CLI 及其当前账户配置。AI 在独立临时目录以只读沙箱运行；密码和 TOTP 不会发送。首次自动读取模型，之后可手动刷新。"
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
              {aiSettings.apiMode === 'cli_codex' ? '刷新模型' : '读取模型'}
            </Button>
          </div>
          <div className="settings-actions">
            <Button type="primary" loading={busy} onClick={saveAiSettings}>
              保存 AI 设置
            </Button>
            {aiSettings.apiMode !== 'cli_codex' && aiSettings.keyConfigured && (
              <Button danger loading={busy} onClick={clearAiApiKey}>
                清除 API Key
              </Button>
            )}
            {aiSettings.configured && (
              <Tag color="green">{aiSettings.apiMode === 'cli_codex' ? '本地 CLI' : '已配置'}</Tag>
            )}
          </div>
          {renderSectionFeedback('ai')}
          {aiSettings.apiMode !== 'cli_codex' && !aiSettings.secureStorage && (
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
          <p className="settings-help">同步协议兼容 Android 配套 App 和 Edge 独立密码库。</p>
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
          <p className="settings-help">设置无操作或离开电脑时的自动保护策略，防止他人查看密码库。</p>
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
                可设 1 分钟至 24 小时；计时从最后一次密码库操作开始。
              </p>
            </>
          )}
          {autoLockMode === 'immediately' && (
            <p className="settings-help" style={{ marginTop: 6 }}>
              窗口最小化或关闭至系统托盘时立即锁定密码库。
            </p>
          )}
          {autoLockMode === 'system-lock' && (
            <p className="settings-help" style={{ marginTop: 6 }}>
              检测到 Windows 系统锁屏或屏幕保护启动时执行所选操作。
            </p>
          )}
          {autoLockMode === 'never' && (
            <p className="settings-help" style={{ marginTop: 6 }}>
              不按空闲时间或窗口隐藏自动锁定；完全退出应用仍会清除内存会话。
            </p>
          )}

          <label style={{ marginTop: 10 }}>超时操作</label>
          <Select
            value={autoLockAction}
            onChange={(value) => setAutoLockAction(value)}
            options={[
              { value: 'lock', label: '锁定（保留本地密码库，重新输入主密码解锁）' },
              { value: 'logout', label: '登出（清除本地密码库和临时会话）' }
            ]}
          />
          {autoLockAction === 'lock' ? (
            <p className="settings-help" style={{ marginTop: 6 }}>
              锁定后输入主密码即可快速解锁。
            </p>
          ) : (
            <Alert
              className="settings-alert"
              type="warning"
              showIcon
              message="超时触发登出会清除本机已解密会话与本地密码库缓存；之后需要重新初始化或连接 WebDAV。"
            />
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
              <p>设置应用界面的排印字体、色彩氛围与排版质感。</p>
            </div>
            <Select
              style={{ width: 230 }}
              value={preferences.themeStyle || 'windows'}
              disabled={busy}
              onChange={(value) => updateThemeStyle(value)}
              options={[
                { value: 'windows', label: '纸本文册（Windows 经典 · 古典账册）' },
                { value: 'extension', label: '题名检阅（扩展风格 · 现代卡片双栏）' },
                { value: 'classic', label: '极简灰白（uTools 原生风格）' }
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
              <p>登录 Windows 时自动运行墨匣密码管理器。</p>
            </div>
            <Switch checked={preferences.startAtLogin} loading={busy} onChange={updateStartup} />
          </div>
          {renderSectionFeedback('startup')}
          <div className="shortcut-row">
            <div>
              <b>全局快速选择快捷键</b>
              <p>一键唤起账号快速选择浮窗，仅复制你选择的字段。</p>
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
