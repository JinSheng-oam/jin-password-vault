import React, { useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Slider, Tooltip, message } from 'antd'
import { KeyOutlined, QrcodeOutlined, SettingOutlined } from '@ant-design/icons'
import { extractTags, getPureRemark } from '../vault/tags'
import { savedLocally } from '../../public/save-status'
import { desk } from './desktop'
import { entryType, typeLabel } from '../../public/entry-policy'
import { evaluatePasswordStrength } from '../../public/password-health'
import { parseTotpInput } from '../../public/totp-web'
import { readTotpImage } from '../../src/totpImage'
import { generatePassword } from '../../web-shared/password-generator'
import {
  CustomFieldsEditor,
  ENTRY_TYPE_OPTIONS,
  NonLoginEntryFields,
  PasskeysListEditor,
  TotpConfigFields,
  UriRulesEditor
} from '../../web-shared/entry-fields'

const STRENGTH_LEVELS = [
  { label: '极弱', color: '#cf1322' },
  { label: '较弱', color: '#d46b08' },
  { label: '一般', color: '#d48806' },
  { label: '较强', color: '#389e0d' },
  { label: '极强', color: '#15803d' }
]

export function AccountEditor({ value, groups, allVaultTags = [], onClose, onSaved }) {
  const [draft, setDraft] = useState({ templateType: entryType(value), ...value })
  const [tags, setTags] = useState(() => extractTags(value))
  const [pureRemark, setPureRemark] = useState(() => getPureRemark(value))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [generatorExpanded, setGeneratorExpanded] = useState(false)
  const [generatorOptions, setGeneratorOptions] = useState({
    length: 20,
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    excludeAmbiguous: false
  })
  const qrInputRef = useRef(null)
  const currentType = entryType(draft)
  const set = (key, next) => setDraft((current) => ({ ...current, [key]: next }))
  const strength = useMemo(
    () => (draft.password ? evaluatePasswordStrength(draft.password) : null),
    [draft.password]
  )
  const handleGenerate = (customOptions) => {
    const opts = customOptions || generatorOptions
    try {
      const generated = generatePassword(opts)
      set('password', generated)
      setError('')
    } catch (f) {
      setError(f.message || '生成密码失败')
    }
  }
  const updateGeneratorOption = (patch) => {
    const next = { ...generatorOptions, ...patch }
    setGeneratorOptions(next)
    handleGenerate(next)
  }
  const handleTotpQrSource = async (file) => {
    if (!file) return
    setError('')
    try {
      const uri = await readTotpImage(file)
      const parsed = parseTotpInput(uri, draft.totpConfig)
      setDraft((current) => ({
        ...current,
        totp: uri,
        totpConfig: parsed.config
      }))
      message.success('已识别二维码并提取动态验证码密钥')
    } catch (failure) {
      setError(failure.message || '二维码识别失败')
    }
  }
  const handleTotpPaste = async (event) => {
    const items = Array.from(event.clipboardData?.items || [])
    const imageItem = items.find((item) => item.type && item.type.startsWith('image/'))
    if (!imageItem) return
    event.preventDefault()
    const file = imageItem.getAsFile()
    if (file) await handleTotpQrSource(file)
  }
  const handleTotpDrop = async (event) => {
    const file = event.dataTransfer?.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    event.preventDefault()
    await handleTotpQrSource(file)
  }
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const params = { ...draft, remark: pureRemark, tags }
      const saved = draft.id
        ? await desk.call('accounts.update', { ...params, expectedRev: draft.rev })
        : await desk.call('accounts.create', params)
      const sync = await desk.call('sync.status').catch(() => null)
      message.success(savedLocally(sync))
      await onSaved(saved, !draft.id)
      onClose()
    } catch (failure) {
      setError(failure.message || '保存失败')
    } finally {
      setBusy(false)
    }
  }
  const groupOptions = (groups || []).map((group) => ({
    value: group.id,
    label: (group.path || [group.name]).join(' / ')
  }))
  const tagOptions = (allVaultTags || []).map((t) => {
    const name = typeof t === 'string' ? t : t.name
    return { value: name, label: `#${name}` }
  })
  const uris = Array.isArray(draft.uris) ? draft.uris : []
  const customFields = Array.isArray(draft.customFields) ? draft.customFields : []

  return (
    <Modal
      open
      centered
      width={600}
      title={draft.id ? `编辑${typeLabel(draft)}` : '新增条目'}
      okText="保存"
      cancelText="取消"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={save}
    >
      <div className="edit-grid">
        {!draft.id && (
          <>
            <label>条目类型</label>
            <Select
              value={currentType}
              onChange={(templateType) =>
                setDraft((current) => ({
                  ...current,
                  templateType,
                  ...(templateType !== 'login' ? { username: '', password: '', totp: '', link: '' } : {})
                }))
              }
              options={ENTRY_TYPE_OPTIONS}
            />
          </>
        )}
        <label>名称 / 标题</label>
        <Input
          autoFocus
          value={draft.title}
          onChange={(event) => set('title', event.target.value)}
          placeholder="例如：Gmail (个人)"
        />
        <label>分组</label>
        <Select
          value={draft.groupId || undefined}
          onChange={(groupId) => set('groupId', groupId)}
          options={groupOptions}
          placeholder="选择分组"
        />
        {currentType === 'login' && (
          <>
            <label>用户名</label>
            <Input
              autoComplete="off"
              value={draft.username || ''}
              onChange={(event) => set('username', event.target.value)}
              placeholder="邮箱、手机号或用户名"
            />
            <label>密码</label>
            <div>
              <div className="editor-input-with-action">
                <Input.Password
                  autoComplete="new-password"
                  value={draft.password || ''}
                  onChange={(event) => set('password', event.target.value)}
                  placeholder="请输入密码"
                />
                <Tooltip title={`生成 ${generatorOptions.length} 位随机密码`}>
                  <Button icon={<KeyOutlined />} onClick={() => handleGenerate()}>
                    生成
                  </Button>
                </Tooltip>
                <Tooltip title="展开密码生成器选项">
                  <Button
                    icon={<SettingOutlined />}
                    type={generatorExpanded ? 'primary' : 'default'}
                    aria-label="生成器选项"
                    onClick={() => setGeneratorExpanded((open) => !open)}
                  />
                </Tooltip>
              </div>
              {strength && (
                <div className="editor-strength-meter">
                  <div className="editor-strength-bars" aria-label={`密码强度：${STRENGTH_LEVELS[strength.score]?.label}`}>
                    {[0, 1, 2, 3].map((idx) => (
                      <span
                        key={idx}
                        style={{
                          background: strength.score > idx ? STRENGTH_LEVELS[strength.score]?.color : undefined
                        }}
                      />
                    ))}
                  </div>
                  <span style={{ color: STRENGTH_LEVELS[strength.score]?.color }}>
                    {STRENGTH_LEVELS[strength.score]?.label} · {strength.feedback}
                  </span>
                </div>
              )}
              {generatorExpanded && (
                <div className="editor-generator-panel">
                  <div className="editor-generator-row">
                    <span>长度</span>
                    <Slider
                      min={8}
                      max={64}
                      value={generatorOptions.length}
                      onChange={(length) => updateGeneratorOption({ length })}
                    />
                    <InputNumber
                      size="small"
                      min={8}
                      max={64}
                      value={generatorOptions.length}
                      onChange={(length) => updateGeneratorOption({ length: Number(length || 20) })}
                      style={{ width: 64 }}
                    />
                  </div>
                  <div className="editor-generator-checks">
                    <Checkbox
                      checked={generatorOptions.uppercase}
                      onChange={(e) => updateGeneratorOption({ uppercase: e.target.checked })}
                    >
                      A-Z
                    </Checkbox>
                    <Checkbox
                      checked={generatorOptions.lowercase}
                      onChange={(e) => updateGeneratorOption({ lowercase: e.target.checked })}
                    >
                      a-z
                    </Checkbox>
                    <Checkbox
                      checked={generatorOptions.numbers}
                      onChange={(e) => updateGeneratorOption({ numbers: e.target.checked })}
                    >
                      0-9
                    </Checkbox>
                    <Checkbox
                      checked={generatorOptions.symbols}
                      onChange={(e) => updateGeneratorOption({ symbols: e.target.checked })}
                    >
                      !@#
                    </Checkbox>
                    <Checkbox
                      checked={generatorOptions.excludeAmbiguous}
                      onChange={(e) => updateGeneratorOption({ excludeAmbiguous: e.target.checked })}
                    >
                      排除易混字符
                    </Checkbox>
                  </div>
                </div>
              )}
            </div>
            <label>TOTP 密钥</label>
            <div
              className="editor-input-with-action"
              onDragOver={(event) => event.preventDefault()}
              onDrop={handleTotpDrop}
            >
              <Input.Password
                autoComplete="new-password"
                placeholder="输入密钥 / otpauth://，或粘贴/拖入二维码图片"
                value={draft.totp || ''}
                onPaste={handleTotpPaste}
                onChange={(event) => {
                  const val = event.target.value
                  set('totp', val)
                  if (/^otpauth:\/\//i.test(val)) {
                    try {
                      const parsed = parseTotpInput(val, draft.totpConfig)
                      setDraft((current) => ({ ...current, totp: val, totpConfig: parsed.config }))
                    } catch (_) {}
                  }
                }}
              />
              <input
                ref={qrInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) handleTotpQrSource(file)
                }}
              />
              <Tooltip title="从二维码图片识别 TOTP 密钥（支持粘贴截图或拖入图片）">
                <Button icon={<QrcodeOutlined />} onClick={() => qrInputRef.current?.click()}>
                  二维码
                </Button>
              </Tooltip>
              {draft.totp && (
                <Button danger onClick={() => set('totp', '')}>
                  移除
                </Button>
              )}
            </div>
            <label>TOTP 参数</label>
            <TotpConfigFields config={draft.totpConfig} onChange={(next) => set('totpConfig', next)} showSuffix />
            <label>主网址</label>
            <Input value={draft.link || ''} onChange={(event) => set('link', event.target.value)} placeholder="https://" />
            <label>附加网址</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <UriRulesEditor uris={uris} onChange={(next) => set('uris', next)} />
            </div>
            {Array.isArray(draft.passkeys) && draft.passkeys.length > 0 && (
              <>
                <label>通行密钥 ({draft.passkeys.length})</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <PasskeysListEditor passkeys={draft.passkeys} onChange={(next) => set('passkeys', next)} />
                </div>
              </>
            )}
          </>
        )}
        <NonLoginEntryFields type={currentType} draft={draft} setField={set} />
        <label>自定义字段</label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <CustomFieldsEditor fields={customFields} onChange={(next) => set('customFields', next)} />
        </div>
        <label>标签</label>
        <Select
          mode="tags"
          value={tags}
          onChange={setTags}
          options={tagOptions}
          placeholder="输入或选择标签，回车添加"
          style={{ width: '100%' }}
        />
        <label>备注</label>
        <Input.TextArea
          rows={3}
          value={pureRemark}
          onChange={(event) => setPureRemark(event.target.value)}
          placeholder="补充备注信息"
        />
      </div>
      {error && <Alert type="error" showIcon message={error} />}
    </Modal>
  )
}
