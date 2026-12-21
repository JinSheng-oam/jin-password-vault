import { peerPullStatus, syncOutcome } from '../../public/save-status'
import React from 'react'
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Collapse, Empty, Input, InputNumber, Modal, Select, Spin, Switch, Tabs, Tag, message } from 'antd'
import {
  CheckCircleFilled,
  CloudSyncOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SkinOutlined
} from '@ant-design/icons'
import { desk, AUTO_LOCK_MINUTES } from './desktop'
import { ClientBackupActions } from '../../src/ClientBackupActions'
import { PairingPanel } from './PairingPanel'
import { ApplicationUpdate } from './ApplicationUpdate'
import { PasswordMaintenance } from './PasswordMaintenance'
import { ChangeWebdavDialog } from '../../src/ChangeWebdavDialog'
import { SelfhostDialog } from '../../src/SelfhostDialog'
import { httpOrigin } from '../../public/webdav-presets'
import { WebdavPresetBar } from '../../src/WebdavPresetBar'
import { ConflictVersionDetails } from '../../src/ConflictVersionDetails'
import SyncManagement from '../../src/SyncManagement'
import { AI_PRESETS } from '../../src/settings/settingsDefaults'
import { normalizeApiBaseUrl } from '../../public/preload/ai-import'
import { FONT_OPTIONS, FONT_SIZES } from '../appearance'

export function Settings({ snapshot, onClose, refresh, onThemeChange, initialTab = 'general' }) {
  const [activeTab, setActiveTab] = useState(initialTab || 'general')
  const [selfhostOpen, setSelfhostOpen] = useState(false)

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
  const [customLockMode, setCustomLockMode] = useState(false)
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
  const [revealedConflicts, setRevealedConflicts] = useState({})
  const [takeoverPassword, setTakeoverPassword] = useState('')
  const [diagnosticsModal, setDiagnosticsModal] = useState({ open: false, report: '', error: '', busy: false })
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({})
  const [shortcut, setShortcut] = useState('Ctrl+Shift+Space')
  const [quickStatus, setQuickStatus] = useState(null)
  const [quickStatusError, setQuickStatusError] = useState('')
  const [quickMode, setQuickMode] = useState('pin')
  const [quickPin, setQuickPin] = useState('')
  const [quickPinConfirm, setQuickPinConfirm] = useState('')
  const [quickMasterPassword, setQuickMasterPassword] = useState('')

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
        if (value.autoLockMinutes) {
          const mins = Number(value.autoLockMinutes) || 5
          setAutoLockMinutes(mins)
          setCustomLockMode(!AUTO_LOCK_MINUTES.includes(mins))
        }
        if (value.autoLockAction) setAutoLockAction('lock')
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
    desk
      .quickUnlockStatus()
      .then((status) => {
        setQuickStatusError('')
        setQuickStatus(status)
        if (status?.mode) setQuickMode(status.mode)
        else if (status?.helloAvailable) setQuickMode('hello')
      })
      .catch((failure) => {
        setQuickStatusError(failure?.message || '读取快速解锁状态失败')
      })
  }, [])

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

  const updateTypography = (patch) =>
    run('typography', async () => {
      const next = await desk.savePreferences(patch)
      setPreferences((current) => ({ ...current, ...next }))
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
      setRevealedConflicts({})
      setConflicts(await desk.call('sync.conflicts'))
      setConflictDialog(true)
    })

  const toggleConflictDetails = (conflict) => {
    const cacheKey = `${conflict.id}:${conflict.fingerprint}`
    if (revealedConflicts[cacheKey]) {
      setRevealedConflicts((current) => {
        const next = { ...current }
        delete next[cacheKey]
        return next
      })
      return
    }
    return run('webdav', async () => {
      const details = await desk.call('sync.conflictDetails', {
        id: conflict.id,
        fingerprint: conflict.fingerprint
      })
      setRevealedConflicts((current) => ({ ...current, [cacheKey]: details }))
    })
  }

  const submitTakeoverEpoch = () =>
    run('webdav', async () => {
      const submitted = takeoverPassword
      setTakeoverPassword('')
      const result = await desk.call('sync.takeoverEpoch', { newPassword: submitted })
      setSyncStatus(result.sync)
      await refresh()
      setSectionFeedback('webdav', 'success', '已使用新主密码接管当前同步目录')
    })

  const keepConflict = (conflict, index, copyIndex) =>
    run('webdav', async () => {
      setSyncStatus(await desk.call('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index, copyIndex }))
      setRevealedConflicts({})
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
      const next = await desk.ai.saveSettings({ clearApiKey: true })
      setAiSettings(next)
      setAiKeyDraft('')
      setSectionFeedback('ai', 'success', 'API Key 已从安全存储中清除')
    })

  const loadAiModels = async () => {
    const requestId = ++aiRequestRef.current
    setAiModelsBusy(true)
    setSectionFeedback('ai', '', '')
    try {
      const result = await desk.ai.listModels({
        baseUrl: aiSettings.baseUrl,
        apiKey: aiKeyDraft,
        apiMode: aiSettings.apiMode,
        refresh: true
      })
      if (requestId !== aiRequestRef.current) return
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
      if (requestId === aiRequestRef.current) setSectionFeedback('ai', 'error', failure.message || '读取模型失败')
    } finally {
      if (requestId === aiRequestRef.current) setAiModelsBusy(false)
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
        <h3>界面字体</h3>
        <div className="typography-settings">
          <div>
            <label htmlFor="desktop-font-family">字体</label>
            <Select
              id="desktop-font-family"
              value={preferences.fontFamily || 'theme'}
              options={FONT_OPTIONS}
              disabled={busy}
              onChange={(fontFamily) => updateTypography({ fontFamily })}
            />
          </div>
          <div>
            <label htmlFor="desktop-font-size">字号</label>
            <Select
              id="desktop-font-size"
              value={preferences.fontSize || 14}
              options={FONT_SIZES.map((size) => ({ value: size, label: `${size} px` }))}
              disabled={busy}
              onChange={(fontSize) => updateTypography({ fontSize })}
            />
          </div>
        </div>
        {renderSectionFeedback('typography')}
      </section>

      <section className="settings-section">
        <h3>
          <SkinOutlined /> 界面主题风格
        </h3>
        <p className="settings-help">
          选择与您的阅读习惯和光照环境最契合的视觉质感。
        </p>

        {/* 交互式主题选择卡片 */}
        <div className="theme-cards-grid" role="radiogroup" aria-label="界面主题风格">
          <div
            role="radio"
            aria-checked={currentTheme === 'windows'}
            tabIndex={0}
            className={'theme-choice-card' + (currentTheme === 'windows' ? ' active' : '')}
            onClick={() => updateThemeStyle('windows')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); updateThemeStyle('windows') } }}
          >
            <div className="theme-card-header">
              <div className="theme-swatch-pills">
                <span className="swatch-dot swatch-windows-primary" />
                <span className="swatch-dot swatch-windows-bg" />
              </div>
              {currentTheme === 'windows' && <CheckCircleFilled className="active-badge" />}
            </div>
            <strong className="theme-card-name">纸本文册</strong>
            <span className="theme-card-sub">暖纸朱砂 · 浅色</span>
          </div>

          <div
            role="radio"
            aria-checked={currentTheme === 'extension'}
            tabIndex={0}
            className={'theme-choice-card' + (currentTheme === 'extension' ? ' active' : '')}
            onClick={() => updateThemeStyle('extension')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); updateThemeStyle('extension') } }}
          >
            <div className="theme-card-header">
              <div className="theme-swatch-pills">
                <span className="swatch-dot swatch-extension-primary" />
                <span className="swatch-dot swatch-extension-bg" />
              </div>
              {currentTheme === 'extension' && <CheckCircleFilled className="active-badge" />}
            </div>
            <strong className="theme-card-name">题名检阅</strong>
            <span className="theme-card-sub">冰蓝微光 · 跟随系统深浅色</span>
          </div>

          <div
            role="radio"
            aria-checked={currentTheme === 'classic'}
            tabIndex={0}
            className={'theme-choice-card' + (currentTheme === 'classic' ? ' active' : '')}
            onClick={() => updateThemeStyle('classic')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); updateThemeStyle('classic') } }}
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

  const saveQuickUnlock = async () => {
    setBusy(true)
    setFeedback((current) => ({ ...current, quickUnlock: null }))
    try {
      if (!quickMasterPassword) throw new Error('请输入当前主密码以确认身份')
      if (quickMode === 'pin') {
        if (!/^\d{6}$/.test(quickPin)) throw new Error('请输入 6 位数字 PIN')
        if (quickPin !== quickPinConfirm) throw new Error('两次输入的 PIN 不一致')
      }
      const nextStatus = await desk.quickUnlockEnable({
        mode: quickMode,
        pin: quickMode === 'pin' ? quickPin : '',
        masterPassword: quickMasterPassword
      })
      setQuickStatus(nextStatus)
      setQuickMasterPassword('')
      setQuickPin('')
      setQuickPinConfirm('')
      setSectionFeedback(
        'quickUnlock',
        'success',
        quickMode === 'hello' ? 'Windows Hello 快速解锁已启用' : '6 位本机 PIN 快速解锁已启用'
      )
    } catch (failure) {
      setSectionFeedback('quickUnlock', 'error', failure.message || '启用快速解锁失败')
    } finally {
      setBusy(false)
    }
  }

  const removeQuickUnlock = async () => {
    setBusy(true)
    setFeedback((current) => ({ ...current, quickUnlock: null }))
    try {
      const nextStatus = await desk.quickUnlockDisable()
      setQuickStatus(nextStatus)
      setSectionFeedback('quickUnlock', 'success', '已停用本机快速解锁')
    } catch (failure) {
      setSectionFeedback('quickUnlock', 'error', failure.message || '停用失败')
    } finally {
      setBusy(false)
    }
  }

  // Tab 2: 安全与锁定
  const renderSecurityTab = () => (
    <div className="settings-tab-pane">
      <section className="settings-section">
        <h3>
          <SafetyCertificateOutlined /> 本机快速解锁（Windows Hello / PIN）
        </h3>
        <p className="settings-help">
          {quickStatus?.enabled
            ? `已启用：${quickStatus.mode === 'hello' ? 'Windows Hello' : '6 位本机 PIN'}（连续输错 5 次或长期未用自动回退主密码；导出备份和修改主密码仍校验主密码）`
            : '在本机受 DPAPI 保护的前提下，启用生物识别或 6 位 PIN 快速解锁（更换设备后需重新配置）。'}
        </p>
        {quickStatusError ? (
          <Alert type="error" showIcon message={quickStatusError} />
        ) : !quickStatus ? (
          <Spin size="small" />
        ) : !quickStatus.supported ? (
          <Alert type="info" showIcon message="当前环境不支持 Windows DPAPI 安全存储，无法启用快速解锁。" />
        ) : (
          <>
            <label>解锁方式</label>
            <Select
              value={quickMode}
              onChange={(val) => setQuickMode(val)}
              options={[
                {
                  value: 'hello',
                  disabled: !quickStatus?.helloAvailable,
                  label: quickStatus?.helloAvailable ? 'Windows Hello（指纹 / 面容 / 系统 PIN）' : 'Windows Hello（当前设备未就绪）'
                },
                { value: 'pin', label: '6 位数字本机 PIN' }
              ]}
            />
            <label style={{ marginTop: 12 }}>当前主密码验证</label>
            <Input.Password
              value={quickMasterPassword}
              onChange={(event) => setQuickMasterPassword(event.target.value)}
              placeholder="启用前请先验证当前主密码"
              autoComplete="current-password"
            />
            {quickMode === 'pin' && (
              <div className="settings-grid-two" style={{ marginTop: 12 }}>
                <div>
                  <label>设置 6 位 PIN</label>
                  <Input.Password
                    maxLength={6}
                    value={quickPin}
                    onChange={(event) => setQuickPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="输入 6 位数字"
                  />
                </div>
                <div>
                  <label>确认 6 位 PIN</label>
                  <Input.Password
                    maxLength={6}
                    value={quickPinConfirm}
                    onChange={(event) => setQuickPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="再次输入 6 位数字"
                  />
                </div>
              </div>
            )}
            <div className="settings-actions">
              <Button type="primary" loading={busy} onClick={saveQuickUnlock}>
                {quickStatus?.enabled ? '更新快速解锁' : '启用快速解锁'}
              </Button>
              {quickStatus?.enabled && (
                <Button danger loading={busy} onClick={removeQuickUnlock}>
                  停用快速解锁
                </Button>
              )}
            </div>
            {renderSectionFeedback('quickUnlock')}
          </>
        )}
      </section>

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
              value={customLockMode || !AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? 'custom' : autoLockMinutes}
              onChange={(value) => {
                if (value === 'custom') {
                  setCustomLockMode(true)
                  setAutoLockMinutes((prev) => (prev > 0 ? prev : 30))
                } else {
                  setCustomLockMode(false)
                  setAutoLockMinutes(value)
                }
              }}
              options={[
                ...AUTO_LOCK_MINUTES.map((minutes) => ({
                  value: minutes,
                  label: minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时`
                })),
                { value: 'custom', label: '自定义时长' }
              ]}
            />
            {(customLockMode || !AUTO_LOCK_MINUTES.includes(autoLockMinutes)) && (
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
        {syncStatus?.epochTakeoverRequired && (
          <div className="settings-alert" style={{ padding: 12, borderRadius: 8, border: '1px solid var(--vault-border, rgba(128,128,128,0.25))' }}>
            <Alert
              type="warning"
              showIcon
              message="云端密码库已更换主密码与同步代次，无需重填 WebDAV 地址，输入新主密码即可自动接管当前同步目录。"
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <Input.Password
                aria-label="接管同步代次的新主密码"
                placeholder="输入新的密码库主密码"
                value={takeoverPassword}
                onChange={(event) => setTakeoverPassword(event.target.value)}
              />
              <Button
                type="primary"
                loading={busy}
                disabled={!takeoverPassword}
                onClick={submitTakeoverEpoch}
              >
                接管当前目录
              </Button>
            </div>
          </div>
        )}
        {syncStatus && (
          <Collapse
            ghost
            size="small"
            defaultActiveKey={syncStatus.error || syncStatus.warning ? ['diagnostics'] : []}
            items={[
              {
                key: 'diagnostics',
                label: '连接诊断详情',
                children: (
                  <div className="sync-facts">
                    <span>同步协议 / 写入方式</span>
                    <b>协议 {syncStatus.protocol || '—'} · {syncStatus.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}</b>
                    {syncStatus.url && (
                      <>
                        <span>同步目录</span>
                        <b>{syncStatus.url}</b>
                      </>
                    )}
                    {syncStatus.error && (
                      <>
                        <span>最近错误</span>
                        <b>{syncStatus.error}</b>
                      </>
                    )}
                  </div>
                )
              }
            ]}
          />
        )}

        <h4 className="sync-center-section-title">设备与密码库维护</h4>
        <div className="sync-tools-row">
          <SyncManagement manage={params => desk.call('sync.manage', params)} status={syncStatus || {}} onChanged={refresh} />
          {syncStatus?.provider !== 'selfhost' && <PairingPanel status={syncStatus} />}
          <PasswordMaintenance status={syncStatus} refresh={refresh} />
        </div>

        {syncStatus?.requiresCredentials && (
          <Alert className="settings-alert" type="warning" showIcon message={syncStatus.provider === 'selfhost' ? '请重新登录自建服务器后继续同步。' : '请重新输入 WebDAV 密码后继续同步。'} />
        )}

        <h4 className="sync-center-section-title">服务器连接</h4>
        <Button disabled={busy || syncStatus?.busy} onClick={() => setSelfhostOpen(true)}>{syncStatus?.provider === 'selfhost' ? '重新登录自建服务器' : '使用自建服务器'}</Button>
        {selfhostOpen && <SelfhostDialog connection={syncStatus} onClose={() => setSelfhostOpen(false)} onSubmit={async params => {
          setSyncStatus(await desk.call('sync.configure', params)); setSectionFeedback('webdav', 'success', '已连接自建服务器'); await refresh()
        }} onBackup={async (masterPassword) => {
          if (syncStatus?.enabled) await desk.call('sync.run')
          await desk.exportEncrypted(masterPassword)
          message.success('已导出加密备份')
        }} />}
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

        {syncStatus?.provider !== 'selfhost' && <>
        <label>WebDAV 同步目录</label>
        <WebdavPresetBar
          url={url}
          onSelect={(preset) => {
            setUrl(preset.url)
            if (httpOrigin(url) !== httpOrigin(preset.url)) setAllowHttp(false)
          }}
        />
        <Input
          value={url}
          onChange={(event) => {
            if (httpOrigin(url) !== httpOrigin(event.target.value)) setAllowHttp(false)
            setUrl(event.target.value)
          }}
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
          <Checkbox disabled={!httpOrigin(url)} checked={allowHttp} onChange={(event) => setAllowHttp(event.target.checked)}>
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
        </>}

        <div className="settings-actions">
          {syncStatus?.provider !== 'selfhost' && <Button
            type="primary"
            loading={busy}
            disabled={!url || !username || !password || Boolean(httpOrigin(url) && !allowHttp)}
            onClick={saveWebdav}
          >
            {syncStatus?.enabled ? '验证并更新连接' : '启用同步'}
          </Button>}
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
    if (!isCli && normalizeApiBaseUrl(preset.baseUrl) !== normalizeApiBaseUrl(aiSettings.baseUrl)) {
      setAiKeyDraft(preset.key === 'ollama' ? 'ollama' : '')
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
              <CheckCircleFilled /> {isLocalCli ? '本地 CLI 已就绪' : '已配置'}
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
                onChange={(event) => {
                  const baseUrl = event.target.value
                  if (normalizeApiBaseUrl(baseUrl) !== normalizeApiBaseUrl(aiSettings.baseUrl)) {
                    aiRequestRef.current += 1
                    setAiModelsBusy(false)
                    setAiModels([])
                    setAiKeyDraft('')
                    setSectionFeedback('ai', '', '')
                  }
                  setAiSettings((current) => ({ ...current, baseUrl }))
                }}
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
                    ? '仅在原服务地址可复用已保存密钥'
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
    <Modal open centered className="desktop-settings-modal" width={700} title="偏好设置" footer={null} onCancel={onClose} destroyOnClose>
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
          },
          { key: 'update', label: '应用更新', children: <ApplicationUpdate /> }
        ]}
      />

      {/* 冲突处理子弹窗 */}
      <Modal
        open={conflictDialog}
        title="处理同步冲突"
        footer={null}
        width={620}
        onCancel={() => {
          setConflictDialog(false)
          setRevealedConflicts({})
        }}
      >
        <p>每条冲突选择一个要保留的版本；其他版本将不再作为当前记录。</p>
        {renderSectionFeedback('webdav')}
        <div className="conflict-list">
          {conflicts.map((conflict) => {
            const detailKey = `${conflict.id}:${conflict.fingerprint}`
            const revealed = revealedConflicts[detailKey]
            return (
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
                    <Button
                      size="small"
                      type="link"
                      icon={revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                      loading={busy}
                      onClick={() => toggleConflictDetails(conflict)}
                    >
                      {revealed ? '隐藏明文差异' : '查看明文差异'}
                    </Button>
                  </div>
                </div>
                {revealed && <ConflictVersionDetails details={revealed} />}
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
            )
          })}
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
            onClick={async () => {
              try {
                await desk.copyText(diagnosticsModal.report)
                message.success('已复制脱敏诊断报告')
              } catch (failure) {
                message.error(failure?.message || '复制失败')
              }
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
