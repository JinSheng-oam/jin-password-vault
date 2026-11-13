import { peerPullStatus, syncOutcome } from '../../public/save-status'
import React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Input, InputNumber, Modal, Select, Spin, Switch, Tabs, Tag, message } from 'antd'
import {
  CheckCircleFilled,
  CloudSyncOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SkinOutlined
} from '@ant-design/icons'
import { desk, AUTO_LOCK_MINUTES } from './desktop'
import { ClientBackupActions } from '../../src/ClientBackupActions'
import { PairingPanel } from './PairingPanel'
import { PasswordMaintenance } from './PasswordMaintenance'
import { ChangeWebdavDialog } from '../../src/ChangeWebdavDialog'
import SyncManagement from '../../src/SyncManagement'
import { AI_PRESETS } from '../../src/settings/settingsDefaults'

export function Settings({ snapshot, onClose, refresh, onThemeChange, initialTab = 'general' }) {
  const [activeTab, setActiveTab] = useState(initialTab || 'general')

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab)
  }, [initialTab])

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
  const [changeServerOpen, setChangeServerOpen] = useState(false)
  const [syncStatus, setSyncStatus] = useState(null)
  const [conflicts, setConflicts] = useState([])
  const [conflictDialog, setConflictDialog] = useState(false)
  const [diagnosticsModal, setDiagnosticsModal] = useState({ open: false, report: '', error: '', busy: false })
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({})
  const [shortcut, setShortcut] = useState('Ctrl+Shift+Space')

  const runCliDiagnostics = async () => {
    const cliType = aiSettings.apiMode === 'cli_agy' ? 'agy' : 'codex'
    setDiagnosticsModal({ open: true, report: '', error: '', busy: true })
    try {
      const res = await desk.cliDiagnostics({ cliType })
      setDiagnosticsModal({ open: true, report: JSON.stringify(res, null, 2), error: '', busy: false })
    } catch (_) {
      setDiagnosticsModal({ open: true, report: '', error: '诊断失败，请检查 CLI 安装和登录状态', busy: false })
    }
  }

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
        setAllowHttp(/^http:\/\//i.test(status.url || ''))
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
      if (syncStatus?.enabled && url.trim().replace(/\/+$/, '') !== syncStatus.url?.trim().replace(/\/+$/, '')) {
        setChangeServerOpen(true)
        return
      }
      const method = syncStatus && syncStatus.enabled ? 'sync.configure' : 'sync.enable'
      const next = await desk.call(method, { url, username, password, allowHttp })
      setPassword('')
      setSyncStatus(next)
      setSectionFeedback('webdav', 'success', '同步连接已保存')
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
      const next = await desk.call('sync.setMode', { mode: syncStatus?.syncMode === 'paused' ? 'bidirectional' : 'paused' })
      setSyncStatus(next)
      setSectionFeedback('webdav', 'success', next.syncMode === 'paused' ? '已暂停同步，本机密码库仍可使用' : '已恢复双向同步')
    })

  const loadConflicts = () =>
    run('webdav', async () => {
      setConflicts(await desk.call('sync.conflicts'))
      setConflictDialog(true)
    })

  const keepConflict = (conflict, index, copyIndex) =>
    run('webdav', async () => {
      setSyncStatus(await desk.call('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index, copyIndex }))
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
      const next = await desk.ai.saveSettings({ ...aiSettings, apiKey: '' })
      setAiSettings(next)
      setAiKeyDraft('')
      setSectionFeedback('ai', 'success', 'API Key 已从安全存储中清除')
    })

  const loadAiModels = async () => {
    setAiModelsBusy(true)
    setSectionFeedback('ai', '', '')
    try {
      const result = await desk.ai.listModels({
        baseUrl: aiSettings.baseUrl,
        apiKey: aiKeyDraft,
        apiMode: aiSettings.apiMode,
        refresh: true
      })
      setAiModels(result.models || [])
      setAiSettings((current) => {
        const nextModel =
          result.models && result.models.includes(current.model)
            ? current.model
            : result.defaultModel || current.model
        return nextModel === current.model ? current : { ...current, model: nextModel }
      })
      if (result.warning) setSectionFeedback('ai', 'warning', result.warning)
      else setSectionFeedback('ai', 'success', `已读取 ${result.models?.length || 0} 个可用模型`)
    } catch (failure) {
      setSectionFeedback('ai', 'error', failure.message || '读取模型失败')
    } finally {
      setAiModelsBusy(false)
    }
  }

  useEffect(() => {
    const apiMode = aiSettings.apiMode
    const requestId = aiRequestRef.current + 1
    aiRequestRef.current = requestId
    if (!['cli_codex', 'cli_agy'].includes(apiMode)) {
      setAiModels([])
      setAiModelsBusy(false)
      setFeedback((current) => ({ ...current, ai: null }))
      return () => {
        aiRequestRef.current += 1
      }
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
          const model = result.models?.includes(current.model)
            ? current.model
            : result.defaultModel || current.model
          return model === current.model ? current : { ...current, model }
        })
        if (result.warning) setSectionFeedback('ai', 'warning', result.warning)
      })
      .catch((failure) => {
        if (requestId === aiRequestRef.current)
          setSectionFeedback('ai', 'error', failure.message || '读取 CLI 模型失败')
      })
      .finally(() => {
        if (requestId === aiRequestRef.current) setAiModelsBusy(false)
      })
    return () => {
      aiRequestRef.current += 1
    }
  }, [aiSettings.apiMode])

  // 当前激活的主题标识
  const currentTheme = preferences.themeStyle || 'windows'

  // Tab 1: 常规与外观
  const renderGeneralTab = () => (
    <div className="settings-tab-pane">
      <section className="settings-section">
        <h3>
          <SkinOutlined /> 界面主题风格
        </h3>
        <p className="settings-help">
          选择与您的阅读习惯和光照环境最契合的视觉质感。
        </p>

        {/* 交互式主题选择卡片 */}
        <div className="theme-cards-grid">
          <div
            className={'theme-choice-card' + (currentTheme === 'windows' ? ' active' : '')}
            onClick={() => updateThemeStyle('windows')}
          >
            <div className="theme-card-header">
              <div className="theme-swatch-pills">
                <span className="swatch-dot swatch-windows-primary" />
                <span className="swatch-dot swatch-windows-bg" />
              </div>
              {currentTheme === 'windows' && <CheckCircleFilled className="active-badge" />}
            </div>
            <strong className="theme-card-name">纸本文册</strong>
            <span className="theme-card-sub">暖纸朱砂 · 宋体优先</span>
          </div>

          <div
            className={'theme-choice-card' + (currentTheme === 'extension' ? ' active' : '')}
            onClick={() => updateThemeStyle('extension')}
          >
            <div className="theme-card-header">
              <div className="theme-swatch-pills">
                <span className="swatch-dot swatch-extension-primary" />
                <span className="swatch-dot swatch-extension-bg" />
              </div>
              {currentTheme === 'extension' && <CheckCircleFilled className="active-badge" />}
            </div>
            <strong className="theme-card-name">题名检阅</strong>
            <span className="theme-card-sub">冰蓝微光 · 科技蓝清爽</span>
          </div>

          <div
            className={'theme-choice-card' + (currentTheme === 'classic' ? ' active' : '')}
            onClick={() => updateThemeStyle('classic')}
          >
            <div className="theme-card-header">
              <div className="theme-swatch-pills">
                <span className="swatch-dot swatch-classic-primary" />
                <span className="swatch-dot swatch-classic-bg" />
              </div>
              {currentTheme === 'classic' && <CheckCircleFilled className="active-badge" />}
            </div>
            <strong className="theme-card-name">极简灰白</strong>
            <span className="theme-card-sub">纯粹石墨 · 现代无彩</span>
          </div>
        </div>
        {renderSectionFeedback('theme')}
      </section>

      <section className="settings-section">
        <h3>
          <SafetyCertificateOutlined /> Windows 快捷设置
        </h3>
        <div className="setting-row">
          <div>
            <b>开机自启</b>
            <p>登录 Windows 时自动在后台托盘启动墨匣密码库</p>
          </div>
          <Switch checked={preferences.startAtLogin} loading={busy} onChange={updateStartup} />
        </div>
        {renderSectionFeedback('startup')}

        <div className="shortcut-row">
          <div>
            <b>全局快捷挑选热键</b>
            <p>在任意软件中一键呼出快速账号检索浮层</p>
          </div>
          <Input
            value={shortcut}
            placeholder="例如 Ctrl+Shift+Space"
            onChange={(event) => setShortcut(event.target.value)}
          />
          <Button loading={busy} onClick={updateShortcut}>
            保存
          </Button>
        </div>
        {renderSectionFeedback('shortcut')}
      </section>
    </div>
  )

  // Tab 2: 安全与锁定
  const renderSecurityTab = () => (
    <div className="settings-tab-pane">
      <section className="settings-section">
        <h3>
          <LockOutlined /> 会话安全与超时锁定
        </h3>
        <p className="settings-help">
          当满足设定的条件时，自动清空解密内存并锁定主界面，确保无人值守时的资产安全。
        </p>
        <label>锁定方式</label>
        <Select
          value={autoLockMode}
          onChange={(value) => setAutoLockMode(value)}
          options={[
            { value: 'time', label: '经过一段时间（无操作自动超时锁定）' },
            { value: 'immediately', label: '立即锁定（窗口最小化或关闭至托盘时）' },
            { value: 'system-lock', label: '系统锁定时（Windows 锁屏时联动锁定）' },
            { value: 'never', label: '从不（仅退出应用或手动锁定时）' }
          ]}
        />
        {autoLockMode === 'time' && (
          <>
            <label style={{ marginTop: 12 }}>无操作等待时长</label>
            <Select
              value={AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? autoLockMinutes : 'custom'}
              onChange={(value) =>
                setAutoLockMinutes(
                  value === 'custom'
                    ? AUTO_LOCK_MINUTES.includes(autoLockMinutes)
                      ? 30
                      : autoLockMinutes
                    : value
                )
              }
              options={[
                ...AUTO_LOCK_MINUTES.map((minutes) => ({
                  value: minutes,
                  label: minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时`
                })),
                { value: 'custom', label: '自定义时长' }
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
              支持范围：1 分钟至 24 小时。
            </p>
          </>
        )}
        {autoLockMode === 'never' && (
          <p className="settings-help" style={{ marginTop: 6 }}>
            退出应用仍会结束解锁会话；为保证安全，推荐开启自动锁定。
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
        <h3>加密备份与本机数据</h3>
        <p className="settings-help">
          导出全库经过高强度加密的只读备份文件，或在更换设备时导入恢复。
        </p>
        <ClientBackupActions call={desk.call} onChanged={refresh} />
      </section>
    </div>
  )

  // Tab 3: 多端同步中心
  const renderSyncTab = () => (
    <div className="settings-tab-pane">
      <section className="settings-section">
        <h3>
          <CloudSyncOutlined /> 多端同步中心
        </h3>
        <p className="settings-help sync-center-intro">
          uTools、Windows、Edge 独立库和 Android 连接同一 WebDAV 目录，并使用同一主密码。
        </p>
        <h4 className="sync-center-section-title">同步状态</h4>
        {syncStatus && (
          <div className="sync-facts">
            <span>同步状态</span>
            <b>{syncStatus.busy ? '同步中' : !syncStatus.enabled ? '仅本机' : syncStatus.syncMode === 'paused' ? '已暂停' : syncStatus.syncMode === 'pull-only' ? '只拉取' : '双向同步'}</b>
            <span>待上传 / 冲突</span>
            <b>
              {syncStatus.pending} / {syncStatus.conflicts}
              {syncStatus.conflicts > 0 && (
                <Button type="link" size="small" onClick={loadConflicts}>
                  处理冲突
                </Button>
              )}
            </b>
            <span>最近成功同步</span>
            <b>
              {syncStatus.lastSuccess
                ? new Date(syncStatus.lastSuccess).toLocaleString('zh-CN')
                : '尚未同步'}
            </b>
            <span>同步协议 / 写入方式</span>
            <b>
              协议 {syncStatus.protocol || '—'} · {syncStatus.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}
            </b>
            {syncStatus.lastRemoteDevice && (
              <>
                <span>最近其他设备</span>
                <b>{syncStatus.lastRemoteDevice.platform ? `${syncStatus.lastRemoteDevice.platform} · ` : ''}{syncStatus.lastRemoteDevice.name} · {new Date(syncStatus.lastRemoteDevice.lastSyncedAt || syncStatus.lastRemoteDevice.lastSeen).toLocaleString('zh-CN')}{' · ' + peerPullStatus(syncStatus.lastRemoteDevice)}</b>
              </>
            )}
            {syncStatus.busy && syncStatus.action && (
              <>
                <span>当前进度</span>
                <b>{syncStatus.action}</b>
              </>
            )}
            {syncStatus.retryAt > 0 && (
              <>
                <span>下次重试</span>
                <b>{new Date(syncStatus.retryAt).toLocaleTimeString('zh-CN')}</b>
              </>
            )}
          </div>
        )}
        {syncStatus?.warning && (
          <Alert className="settings-alert" type="warning" showIcon message={syncStatus.warning} />
        )}

        <h4 className="sync-center-section-title">设备与密码库维护</h4>
        <div className="sync-tools-row">
          <SyncManagement manage={params => desk.call('sync.manage', params)} status={syncStatus || {}} onChanged={refresh} />
          <PairingPanel status={syncStatus} />
          <PasswordMaintenance status={syncStatus} refresh={refresh} />
        </div>

        {syncStatus?.requiresCredentials && (
          <Alert className="settings-alert" type="warning" showIcon message="请重新输入 WebDAV 密码后继续同步。" />
        )}

        <h4 className="sync-center-section-title">WebDAV 连接</h4>
        {changeServerOpen && (
          <ChangeWebdavDialog
            currentUrl={syncStatus?.url}
            initialUrl={url}
            initialUsername={username}
            initialAllowHttp={allowHttp}
            onClose={() => setChangeServerOpen(false)}
            onSave={async params => {
              const next = await desk.call('sync.configure', params)
              setSyncStatus(next)
              setUrl(params.url)
              setUsername(params.username)
              setAllowHttp(Boolean(params.allowHttp))
              setPassword('')
              setSectionFeedback('webdav', 'success', '已切换 WebDAV 连接')
              await refresh()
            }}
          />
        )}

        <label>同步目录</label>
        <Input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://nas.example.com/dav/passwords/"
        />
        <div className="gate-two">
          <div>
            <label>用户名</label>
            <Input
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
          <div>
            <label>WebDAV 访问密码</label>
            <Input.Password
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          <Checkbox checked={allowHttp} onChange={(event) => setAllowHttp(event.target.checked)}>
            允许受信任局域网 HTTP（非加密传输）
          </Checkbox>
        </div>
        {allowHttp && (
          <Alert
            className="settings-alert"
            type="warning"
            showIcon
            message="HTTP 会明文传输 WebDAV 凭据，请确保仅在受信任局域网内开启。"
          />
        )}

        <div className="settings-actions">
          <Button
            type="primary"
            loading={busy}
            disabled={!url || !username || !password}
            onClick={saveWebdav}
          >
            {syncStatus?.enabled ? '验证并更新连接' : '启用同步'}
          </Button>
          {syncStatus?.enabled && (
            <>
              <Button
                loading={busy}
                onClick={() =>
                  run('webdav', async () => {
                    const result = await desk.call('sync.run')
                    setSyncStatus(result)
                    await refresh()
                    if (result.error) throw new Error(result.error)
                    setSectionFeedback('webdav', result.conflicts || result.pending ? 'warning' : 'success', syncOutcome(result, syncStatus))
                  })
                }
              >
                立即同步
              </Button>
              <Button disabled={busy || syncStatus?.busy} onClick={() => setChangeServerOpen(true)}>
                更换 WebDAV 服务器
              </Button>
              <Button type={syncStatus?.syncMode === 'bidirectional' ? 'primary' : 'default'} loading={busy} onClick={() => run('webdav', async () => setSyncStatus(await desk.call('sync.setMode', { mode: 'bidirectional' })))}>双向同步</Button>
              <Button type={syncStatus?.syncMode === 'pull-only' ? 'primary' : 'default'} loading={busy} onClick={() => run('webdav', async () => setSyncStatus(await desk.call('sync.setMode', { mode: 'pull-only' })))}>只拉取</Button>
              <Button loading={busy} onClick={disconnect}>
                {syncStatus?.syncMode === 'paused' ? '恢复双向同步' : '暂停同步'}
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
    </div>
  )

  // Tab 4: AI 管理
  const selectAiPreset = (preset) => {
    aiRequestRef.current += 1
    const isCli = Boolean(preset.isCli || preset.apiMode?.startsWith('cli_'))
    setAiModels(isCli ? [] : preset.models || [])
    setAiModelsBusy(false)
    if (preset.key === 'ollama' && !aiKeyDraft && !aiSettings.keyConfigured) {
      setAiKeyDraft('ollama')
    }
    setAiSettings((current) => ({
      ...current,
      baseUrl: isCli ? current.baseUrl : preset.baseUrl,
      apiMode: preset.apiMode,
      model: isCli ? '' : preset.model || current.model
    }))
  }

  const renderAiTab = () => (
    <div className="settings-tab-pane">
      <section className="settings-section desktop-ai-settings">
        <div className="desktop-ai-header">
          <h3>
            <RobotOutlined /> AI 服务与模型配置
          </h3>
          {aiSettings.configured && (
            <span className="settings-status-pill status-ready">
              <CheckCircleFilled /> {isLocalCli ? '本地 CLI 已就绪' : '已配置并验证'}
            </span>
          )}
        </div>

        <label>服务商预设</label>
        <div className="desktop-ai-presets">
          {AI_PRESETS.map((preset) => {
            const isMatch = preset.isCli
              ? aiSettings.apiMode === preset.apiMode
              : !isLocalCli && aiSettings.baseUrl === preset.baseUrl && aiSettings.apiMode === preset.apiMode
            return (
              <Button
                key={preset.key}
                size="small"
                className={'desktop-ai-preset-chip' + (isMatch ? ' is-active' : '')}
                onClick={() => selectAiPreset(preset)}
              >
                {preset.name}
              </Button>
            )
          })}
        </div>

        <div className="desktop-ai-grid">
          <div className="desktop-ai-field">
            <label>AI 接口架构</label>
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
          </div>

          <div className="desktop-ai-field">
            <label>默认 AI 模型</label>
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
                    onChange={(event) =>
                      setAiSettings((current) => ({ ...current, model: event.target.value }))
                    }
                    placeholder="输入或选择模型（如 gpt-5）"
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
                {isLocalCli ? '刷新' : '读取'}
              </Button>
            </div>
          </div>
        </div>

        {isLocalCli ? (
          <div className="desktop-ai-cli-bar">
            <span>使用本机已登录的 {cliLabel}，无需配置 API Key</span>
            <Button size="small" onClick={runCliDiagnostics}>
              诊断 {cliLabel}
            </Button>
          </div>
        ) : (
          <div className="desktop-ai-grid">
            <div className="desktop-ai-field">
              <label>API 服务地址</label>
              <Input
                value={aiSettings.baseUrl}
                onChange={(event) =>
                  setAiSettings((current) => ({ ...current, baseUrl: event.target.value }))
                }
                placeholder="https://api.openai.com/v1"
              />
            </div>
            <div className="desktop-ai-field">
              <label>API Key</label>
              <Input.Password
                autoComplete="new-password"
                value={aiKeyDraft}
                onChange={(event) => setAiKeyDraft(event.target.value)}
                placeholder={
                  aiSettings.keyConfigured
                    ? '已安全保存；留空则保留现有密钥'
                    : '保存在 Windows 用户安全存储中'
                }
              />
            </div>
          </div>
        )}

        <div className="settings-actions">
          <Button type="primary" loading={busy} onClick={saveAiSettings}>
            保存 AI 设置
          </Button>
          {!isLocalCli && aiSettings.keyConfigured && (
            <Button danger loading={busy} onClick={clearAiApiKey}>
              清除 API Key
            </Button>
          )}
        </div>
        {renderSectionFeedback('ai')}

        {!isLocalCli && !aiSettings.secureStorage && (
          <Alert
            className="settings-alert"
            type="warning"
            showIcon
            message="Windows 安全存储不可用，API Key 仅保留在当前应用进程；退出后需重新输入。"
          />
        )}
      </section>
    </div>
  )

  return (
    <Modal open centered width={700} title="偏好设置" footer={null} onCancel={onClose} destroyOnClose>
      <Tabs
        activeKey={activeTab}
        onChange={setActiveTab}
        className="settings-tabs"
        items={[
          {
            key: 'general',
            label: (
              <span>
                <SkinOutlined /> 常规与外观
              </span>
            ),
            children: renderGeneralTab()
          },
          {
            key: 'security',
            label: (
              <span>
                <LockOutlined /> 安全与锁定
              </span>
            ),
            children: renderSecurityTab()
          },
          {
            key: 'sync',
            label: (
              <span>
                <CloudSyncOutlined /> 多端同步
              </span>
            ),
            children: renderSyncTab()
          },
          {
            key: 'ai',
            label: (
              <span>
                <RobotOutlined /> AI 助手
              </span>
            ),
            children: renderAiTab()
          }
        ]}
      />

      {/* 冲突处理子弹窗 */}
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
            <section key={conflict.id} className="conflict-item-card">
              <div className="conflict-header-row">
                <Tag color={conflict.id.startsWith('group/') ? 'purple' : 'blue'}>
                  {conflict.id.startsWith('group/') ? '分组冲突' : '账号冲突'}
                </Tag>
                <div className="conflict-fields-wrap">
                  <span className="conflict-fields-label">差异字段：</span>
                  {(conflict.fields || []).length > 0 ? (
                    (conflict.fields || []).map((field) => (
                      <Tag key={field} color="orange">
                        {field}
                      </Tag>
                    ))
                  ) : (
                    <Tag>其他字段</Tag>
                  )}
                  <span className="conflict-fields-note">（密码与 TOTP 保持隐藏）</span>
                </div>
              </div>
              <div className="conflict-versions-list">
                {conflict.versions.map((version, index) => (
                  <div className="conflict-version" key={index}>
                    <div className="conflict-version-content">
                      <div className="conflict-version-main">
                        <Tag>{`版本 ${index + 1}`}</Tag>
                        <span className="conflict-version-title">
                          {version.deleted ? '此版本删除了记录' : version.title || version.name || '未命名账号'}
                        </span>
                      </div>
                      <small className="conflict-version-meta">
                        {version.username ? `${version.username} · ` : ''}
                        {version.updateAt ? new Date(version.updateAt).toLocaleString('zh-CN') : '无修改时间'}
                        {version.device ? ` · 设备：${version.device}` : ''}
                      </small>
                    </div>
                    <div className="conflict-version-actions">
                      <Button loading={busy} onClick={() => keepConflict(conflict, index)}>
                        保留此版本
                      </Button>
                      {conflict.id.startsWith('account/') && conflict.versions.length === 2 && conflict.versions.every(item => !item.deleted) && (
                        <Button
                          disabled={busy}
                          onClick={() =>
                            Modal.confirm({
                              title: '另存此版本并保留另一版？',
                              content: '此版本会保存为新账号，另一版保留原 ID。',
                              okText: '保留两版',
                              cancelText: '取消',
                              onOk: () => keepConflict(conflict, 1 - index, index)
                            })
                          }
                        >
                          另存此版本，保留另一版
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        {!conflicts.length && <Empty description="没有待处理冲突" />}
      </Modal>

      {/* CLI 诊断弹窗 */}
      <Modal
        open={diagnosticsModal.open}
        title={`脱敏 ${cliLabel} 诊断报告`}
        width={620}
        onCancel={() => setDiagnosticsModal({ open: false, report: '', error: '', busy: false })}
        footer={[
          <Button
            key="copy"
            disabled={!diagnosticsModal.report}
            onClick={() => {
              desk.copyText(diagnosticsModal.report)
              message.success('已复制脱敏诊断报告')
            }}
          >
            复制脱敏诊断
          </Button>,
          <Button
            key="close"
            type="primary"
            onClick={() => setDiagnosticsModal({ open: false, report: '', error: '', busy: false })}
          >
            关闭
          </Button>
        ]}
      >
        {diagnosticsModal.busy ? (
          <div style={{ textAlign: 'center', padding: '36px 0' }}>
            <Spin />
            <p style={{ marginTop: 12, color: 'var(--gate-muted)' }}>正在检测 {cliLabel} 安装环境与运行状态…</p>
          </div>
        ) : diagnosticsModal.error ? (
          <Alert type="error" showIcon message={diagnosticsModal.error} />
        ) : (
          <div>
            <p className="settings-help">已完成脱敏检测，报告中不含密码、API Key 或任何私人敏感凭据：</p>
            <Input.TextArea
              aria-label="脱敏 CLI 诊断"
              readOnly
              rows={12}
              value={diagnosticsModal.report}
              style={{ fontFamily: 'ui-monospace, "Cascadia Mono", monospace', fontSize: 12 }}
            />
          </div>
        )}
      </Modal>
    </Modal>
  )
}
