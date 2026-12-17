import React, { useMemo } from 'react'
import {
  AppstoreOutlined,
  CheckOutlined,
  CloudSyncOutlined,
  CopyOutlined,
  DisconnectOutlined,
  ExportOutlined,
  LockOutlined,
  LoginOutlined,
  ReloadOutlined,
  RightOutlined,
  SaveOutlined,
  SettingOutlined
} from '@ant-design/icons'
import { estimatePasswordEntropy } from '../../../web-shared/password-generator'
import { sendUiMessage } from '../ui-api'
import { StatusBadge } from './StatusBadge'

const classifyChar = (ch) => {
  if (/[0-9]/.test(ch)) return 'is-digit'
  if (/[A-Za-z]/.test(ch)) return 'is-letter'
  return 'is-symbol'
}

const STRENGTH_LEVEL_MAP = {
  'very-strong': 'strong',
  strong: 'good',
  medium: 'medium',
  weak: 'weak'
}

const LENGTH_PRESETS = [12, 16, 20, 24, 32]

const THEME_CHOICES = [
  { value: 'extension', label: '题名检阅', swatch: '#2563eb', bg: '#edf3f9' },
  { value: 'windows', label: '纸本文册', swatch: '#9e3a34', bg: '#f3ede1' },
  { value: 'classic', label: '极简灰白', swatch: '#18181b', bg: '#f4f4f6' }
]

const GENERATOR_CHARSET_ROWS = [
  ['uppercase', '大写字母', 'A-Z'],
  ['lowercase', '小写字母', 'a-z'],
  ['numbers', '数字', '0-9'],
  ['symbols', '特殊符号', '!@#$']
]

export function PopupGeneratorView({ model, actions }) {
  const {
    busy,
    canFill,
    generatorLength,
    generatorOptions,
    generatedPassword,
    copiedKey,
    snapshot
  } = model
  const {
    changeGenerator,
    copyGeneratedPassword,
    run,
    setSnapshot
  } = actions

  const entropyInfo = useMemo(
    () => estimatePasswordEntropy({ ...generatorOptions, length: generatorLength }),
    [generatorOptions, generatorLength]
  )
  const strength = {
    label: entropyInfo.strength.label,
    level: STRENGTH_LEVEL_MAP[entropyInfo.strength.status] || 'weak',
    percent: entropyInfo.strength.percent
  }
  const chars = useMemo(() => Array.from(generatedPassword || ''), [generatedPassword])
  const justCopied = copiedKey === 'generator:password'

  const handleLengthInput = (raw) => {
    const parsed = parseInt(String(raw || '').trim(), 10)
    if (!Number.isFinite(parsed)) return
    changeGenerator({ length: Math.max(8, Math.min(128, parsed)) })
  }

  const handleRemember = () =>
    run(async () => {
      const preferences = await sendUiMessage('SAVE_PREFERENCES', {
        generator: { ...generatorOptions, length: generatorLength }
      })
      setSnapshot((current) => ({ ...current, preferences }))
    }, '已记住生成选项')

  const handleFillOnPage = () =>
    run(async () => {
      await sendUiMessage('GENERATE_ON_PAGE', {
        password: generatedPassword,
        tabId: snapshot.tab?.id,
        pageUrl: snapshot.tab?.url
      })
    }, '已将生成的密码填入网页')

  return (
    <div className="popup-subview popup-generator-view" aria-label="安全随机密码">
      <div className="popup-gen-card">
        <div
          className="popup-gen-display"
          title="点击复制随机密码"
          onClick={copyGeneratedPassword}
        >
          <input
            id="popup-generated-password"
            className="popup-gen-hidden-input"
            aria-label="生成结果"
            readOnly
            value={generatedPassword}
            tabIndex={-1}
          />
          <div className="popup-gen-chars" aria-hidden="true">
            {chars.map((ch, index) => (
              <span key={index} className={`popup-gen-ch ${classifyChar(ch)}`}>{ch}</span>
            ))}
          </div>
        </div>

        <div className="popup-gen-strength">
          <div className="popup-gen-strength-bar">
            <span
              className={`popup-gen-strength-fill is-${strength.level}`}
              style={{ width: `${strength.percent}%` }}
            />
          </div>
          <span className={`popup-gen-strength-label is-${strength.level}`}>
            {strength.label} · {entropyInfo.entropyBits} bit
          </span>
        </div>

        <div className="popup-gen-actions">
          <button
            type="button"
            className={`popup-btn is-primary${justCopied ? ' is-success' : ''}`}
            aria-label="复制密码"
            disabled={busy}
            onClick={copyGeneratedPassword}
          >
            {justCopied ? <CheckOutlined aria-hidden="true" /> : <CopyOutlined aria-hidden="true" />}
            <span>{justCopied ? '已复制' : '复制密码'}</span>
          </button>
          <button
            type="button"
            className="popup-btn"
            aria-label="重新生成"
            onClick={() => changeGenerator({})}
          >
            <ReloadOutlined aria-hidden="true" />
            <span>换一个</span>
          </button>
          {canFill && (
            <button
              type="button"
              className="popup-btn"
              aria-label="填入网页"
              disabled={busy}
              onClick={handleFillOnPage}
            >
              <LoginOutlined aria-hidden="true" />
              <span>填入网页</span>
            </button>
          )}
        </div>
      </div>

      <div className="popup-gen-section">
        <div className="popup-gen-length-head">
          <label htmlFor="popup-generator-length">密码长度</label>
          <input
            id="popup-generator-length"
            className="popup-gen-length-num"
            type="number"
            min={8}
            max={128}
            value={generatorLength}
            onChange={(event) => handleLengthInput(event.target.value)}
            onBlur={(event) => handleLengthInput(event.target.value || 20)}
          />
        </div>
        <input
          className="popup-gen-slider"
          type="range"
          min={8}
          max={64}
          value={Math.min(64, generatorLength)}
          aria-label="长度滑块"
          onChange={(event) => handleLengthInput(event.target.value)}
        />
        <div className="popup-gen-presets" role="group" aria-label="常用长度">
          {LENGTH_PRESETS.map((len) => (
            <button
              key={len}
              type="button"
              className={`popup-gen-preset${generatorLength === len ? ' is-active' : ''}`}
              onClick={() => changeGenerator({ length: len })}
            >
              {len} 位
            </button>
          ))}
        </div>
      </div>

      <div className="popup-gen-section">
        <div className="popup-gen-options-grid">
          {GENERATOR_CHARSET_ROWS.map(([field, label, sample]) => (
            <label
              key={field}
              className={`popup-gen-option-tile${generatorOptions[field] ? ' is-checked' : ''}`}
            >
              <input
                type="checkbox"
                checked={Boolean(generatorOptions[field])}
                onChange={(event) => changeGenerator({ [field]: event.target.checked })}
              />
              <span className="popup-gen-option-label">{label}</span>
              <span className="popup-gen-option-sample">{sample}</span>
            </label>
          ))}
        </div>
        <label className="popup-gen-option-row is-compact">
          <input
            type="checkbox"
            checked={Boolean(generatorOptions.excludeAmbiguous)}
            onChange={(event) => changeGenerator({ excludeAmbiguous: event.target.checked })}
          />
          <span className="popup-gen-option-label">排除易混淆字符</span>
          <span className="popup-gen-option-sample">0O 1lI</span>
        </label>
      </div>

      <div className="popup-gen-footer-action">
        <button type="button" className="popup-text-action" disabled={busy} onClick={handleRemember}>
          <SaveOutlined />
          <span>保存为默认生成配置</span>
        </button>
      </div>
    </div>
  )
}

export function PopupMoreView({ model, actions }) {
  const { snapshot, themeStyle, busy } = model
  const {
    refresh,
    lock,
    unpair,
    setWebdavOpen,
    setSettingsOpen,
    openSidePanel,
    openVaultWindow,
    updateThemeStyle,
    run
  } = actions

  const isStandalone = snapshot.vaultMode === 'standalone'
  const shortcuts = (snapshot.shortcuts || []).filter((item) => item.description)

  return (
    <div className="popup-subview popup-more-view" aria-label="更多与设置">
      <section className="popup-more-status-card">
        <div className="popup-more-status-head">
          <div className="popup-more-status-brand">
            <div className="brand-seal">
              <span>墨</span>
            </div>
            <div className="popup-more-status-meta">
              <strong>墨匣密码管理器</strong>
              <span>{isStandalone ? '独立密码库' : 'uTools 本地密码库'}</span>
            </div>
          </div>
          <StatusBadge connection={snapshot.connection} independent={isStandalone} />
        </div>
        <div className="popup-more-stats">
          <div>
            <strong>{snapshot.accounts.length}</strong>
            <span>条目</span>
          </div>
          <div>
            <strong>{snapshot.groups.length}</strong>
            <span>分组</span>
          </div>
          <button type="button" className="popup-btn is-sm" disabled={busy} onClick={refresh}>
            <ReloadOutlined />
            <span>刷新状态</span>
          </button>
        </div>
      </section>

      <section className="popup-more-group">
        <div className="popup-more-group-title">外观风格</div>
        <div className="popup-theme-grid" role="radiogroup" aria-label="外观风格">
          {THEME_CHOICES.map((item) => {
            const active = themeStyle === item.value
            return (
              <button
                key={item.value}
                type="button"
                role="radio"
                aria-checked={active}
                className={`popup-theme-chip${active ? ' is-active' : ''}`}
                onClick={() => updateThemeStyle(item.value)}
              >
                <span className="popup-theme-swatch" style={{ background: item.bg, borderColor: item.swatch }}>
                  <i style={{ background: item.swatch }} />
                </span>
                <span>{item.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="popup-more-group">
        <div className="popup-more-group-title">同步与偏好</div>
        <div className="popup-menu-list">
          <button type="button" className="popup-menu-row" onClick={() => setWebdavOpen(true)}>
            <CloudSyncOutlined className="popup-menu-icon" />
            <div className="popup-menu-text">
              <strong>多端同步中心</strong>
              <span>WebDAV / 自建同步与备份</span>
            </div>
            <RightOutlined className="popup-menu-arrow" />
          </button>
          <button type="button" className="popup-menu-row" onClick={() => setSettingsOpen(true)}>
            <SettingOutlined className="popup-menu-icon" />
            <div className="popup-menu-text">
              <strong>自动填充与安全设置</strong>
              <span>填充规则、通行密钥与超时</span>
            </div>
            <RightOutlined className="popup-menu-arrow" />
          </button>
        </div>
      </section>

      <section className="popup-more-group">
        <div className="popup-more-group-title">完整窗口</div>
        <div className="popup-more-window-grid">
          <button type="button" className="popup-more-window-tile" onClick={openSidePanel}>
            <AppstoreOutlined className="popup-menu-icon" />
            <span>在侧边栏打开</span>
          </button>
          <button type="button" className="popup-more-window-tile" onClick={openVaultWindow}>
            <ExportOutlined className="popup-menu-icon" />
            <span>在独立窗口打开</span>
          </button>
        </div>
      </section>

      {shortcuts.length > 0 && (
        <section className="popup-more-group">
          <div className="popup-more-group-head">
            <span className="popup-more-group-title">键盘快捷键</span>
            <button
              type="button"
              className="popup-link-btn"
              onClick={() => run(() => sendUiMessage('OPEN_SHORTCUT_SETTINGS'))}
            >
              自定义
            </button>
          </div>
          <div className="popup-shortcut-list">
            {shortcuts.map((item) => (
              <div key={item.name} className="popup-shortcut-row">
                <span>{item.description}</span>
                <kbd>{item.shortcut || '未设置'}</kbd>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="popup-more-danger-row">
        {snapshot.connection === 'unlocked' && (
          <button type="button" className="popup-btn is-full" disabled={busy} onClick={lock}>
            <LockOutlined />
            <span>立即锁定密码库</span>
          </button>
        )}
        {!isStandalone && snapshot.connection !== 'unpaired' && (
          <button type="button" className="popup-btn is-danger is-full" disabled={busy} onClick={unpair}>
            <DisconnectOutlined />
            <span>断开与 uTools 的连接</span>
          </button>
        )}
      </section>
    </div>
  )
}
