import React, { useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, InputNumber, Modal, Select, Slider, Tooltip, message } from 'antd'
import { KeyOutlined, PlusOutlined, QrcodeOutlined, SettingOutlined } from '@ant-design/icons'
import { extractTags, getPureRemark } from '../vault/tags'
import { savedLocally } from '../../public/save-status'
import { desk } from './desktop'
import {
  ENTRY_TYPES,
  TOTP_ALGORITHMS,
  URI_MATCH_MODES,
  entryType,
  normalizeTotpConfig,
  typeLabel
} from '../../public/entry-policy'
import { evaluatePasswordStrength } from '../../public/password-health'
import { parseTotpInput } from '../../public/totp-web'
import { readTotpImage } from '../../src/totpImage'
import { generatePassword } from '../../edge-extension/src/ui-api'

const STRENGTH_LEVELS = [
  { label: '极弱', color: '#cf1322' },
  { label: '较弱', color: '#d46b08' },
  { label: '一般', color: '#d48806' },
  { label: '较强', color: '#389e0d' },
  { label: '极强', color: '#15803d' }
]

const ENTRY_TYPE_OPTIONS = ENTRY_TYPES.map((item) => ({ value: item, label: typeLabel({ templateType: item }) }))
const MATCH_MODE_LABELS = {
  domain: '主域名',
  host: '主机名',
  origin: '同源',
  exact: '精确网址',
  regex: '正则',
  never: '从不匹配'
}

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
      if (draft.id) await desk.call('accounts.update', { ...params, expectedRev: draft.rev })
      else await desk.call('accounts.create', params)
      const sync = await desk.call('sync.status').catch(() => null)
      message.success(savedLocally(sync))
      await onSaved()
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
  const totpConfig = normalizeTotpConfig(draft.totpConfig)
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
              onChange={(templateType) => set('templateType', templateType)}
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
            <div className="editor-input-with-action">
              <Select
                value={totpConfig.algorithm}
                onChange={(algorithm) => set('totpConfig', { ...totpConfig, algorithm })}
                options={TOTP_ALGORITHMS.map((value) => ({ value, label: value }))}
                style={{ width: 110 }}
              />
              <Select
                value={totpConfig.digits}
                onChange={(digits) => set('totpConfig', { ...totpConfig, digits })}
                options={[{ value: 6, label: '6 位' }, { value: 8, label: '8 位' }]}
                style={{ width: 90 }}
              />
              <Input
                type="number"
                min={10}
                max={300}
                value={totpConfig.period}
                onChange={(event) => set('totpConfig', { ...totpConfig, period: Number(event.target.value || 30) })}
                suffix="秒"
                style={{ width: 110 }}
              />
            </div>
            <label>主网址</label>
            <Input value={draft.link || ''} onChange={(event) => set('link', event.target.value)} placeholder="https://" />
            <label>附加网址</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {uris.map((item, index) => (
                <div key={index} className="editor-input-with-action">
                  <Input
                    value={item.uri || ''}
                    placeholder="https://example.com"
                    onChange={(event) => set('uris', uris.map((row, idx) => idx === index ? { ...row, uri: event.target.value } : row))}
                  />
                  <Select
                    value={item.match || 'domain'}
                    style={{ width: 110 }}
                    onChange={(match) => set('uris', uris.map((row, idx) => idx === index ? { ...row, match } : row))}
                    options={URI_MATCH_MODES.map((mode) => ({ value: mode, label: MATCH_MODE_LABELS[mode] || mode }))}
                  />
                  <Button onClick={() => set('uris', uris.filter((_, idx) => idx !== index))}>删</Button>
                </div>
              ))}
              <Button icon={<PlusOutlined />} size="small" onClick={() => set('uris', [...uris, { uri: '', match: 'domain' }])}>
                添加网址规则
              </Button>
            </div>
            {Array.isArray(draft.passkeys) && draft.passkeys.length > 0 && (
              <>
                <label>通行密钥 ({draft.passkeys.length})</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {draft.passkeys.map((item) => (
                    <div key={item.id} className="editor-input-with-action">
                      <Input
                        readOnly
                        value={`${item.rpId}${item.userName ? ` (${item.userName})` : ''}`}
                      />
                      <Button danger onClick={() => set('passkeys', draft.passkeys.filter((row) => row.id !== item.id))}>
                        删
                      </Button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
        {currentType === 'card' && (
          <>
            <label>持卡人</label>
            <Input value={draft.cardholder || ''} onChange={(event) => set('cardholder', event.target.value)} placeholder="姓名" />
            <label>卡号</label>
            <Input.Password value={draft.number || ''} onChange={(event) => set('number', event.target.value)} placeholder="银行卡或信用卡号" />
            <label>有效期</label>
            <div className="editor-input-with-action">
              <Input value={draft.expMonth || ''} onChange={(event) => set('expMonth', event.target.value)} placeholder="月 (MM)" />
              <Input value={draft.expYear || ''} onChange={(event) => set('expYear', event.target.value)} placeholder="年 (YYYY)" />
            </div>
            <label>安全码 / PIN</label>
            <div className="editor-input-with-action">
              <Input.Password value={draft.cvv || ''} onChange={(event) => set('cvv', event.target.value)} placeholder="CVV" />
              <Input.Password value={draft.pin || ''} onChange={(event) => set('pin', event.target.value)} placeholder="PIN" />
            </div>
          </>
        )}
        {currentType === 'note' && (
          <>
            <label>笔记正文</label>
            <Input.TextArea
              rows={5}
              value={draft.content || ''}
              onChange={(event) => set('content', event.target.value)}
              placeholder="恢复短语、许可证密钥或其他敏感说明"
            />
          </>
        )}
        {currentType === 'identity' && (
          <>
            <label>姓名</label>
            <Input value={draft.fullName || ''} onChange={(event) => set('fullName', event.target.value)} placeholder="真实姓名" />
            <label>证件号</label>
            <Input.Password value={draft.idNumber || ''} onChange={(event) => set('idNumber', event.target.value)} placeholder="身份证 / 护照号" />
            <label>电话</label>
            <Input value={draft.phone || ''} onChange={(event) => set('phone', event.target.value)} placeholder="联系电话" />
            <label>邮箱</label>
            <Input value={draft.email || ''} onChange={(event) => set('email', event.target.value)} placeholder="联系邮箱" />
            <label>地址</label>
            <Input value={draft.address || ''} onChange={(event) => set('address', event.target.value)} placeholder="常用地址" />
          </>
        )}
        <label>自定义字段</label>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {customFields.map((field, index) => (
            <div key={index} className="editor-input-with-action">
              <Input
                value={field.name || ''}
                placeholder="字段名"
                onChange={(event) => set('customFields', customFields.map((row, idx) => idx === index ? { ...row, name: event.target.value } : row))}
              />
              <Input
                value={field.value || ''}
                placeholder="字段值"
                onChange={(event) => set('customFields', customFields.map((row, idx) => idx === index ? { ...row, value: event.target.value } : row))}
              />
              <Checkbox
                checked={Boolean(field.hidden)}
                onChange={(event) => set('customFields', customFields.map((row, idx) => idx === index ? { ...row, hidden: event.target.checked } : row))}
              >
                隐藏
              </Checkbox>
              <Button onClick={() => set('customFields', customFields.filter((_, idx) => idx !== index))}>删</Button>
            </div>
          ))}
          <Button icon={<PlusOutlined />} size="small" onClick={() => set('customFields', [...customFields, { name: '', value: '', hidden: false }])}>
            添加字段
          </Button>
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
