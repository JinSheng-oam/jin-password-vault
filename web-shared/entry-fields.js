import React from 'react'
import { Button, Checkbox, Input, Select } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { ENTRY_TYPES, TOTP_ALGORITHMS, URI_MATCH_MODES, normalizeTotpConfig, typeLabel } from '../public/entry-policy'

export const ENTRY_TYPE_OPTIONS = ENTRY_TYPES.map((value) => ({ value, label: typeLabel({ templateType: value }) }))

export const MATCH_MODE_LABELS = {
  domain: '主域名',
  host: '主机名',
  origin: '同源',
  exact: '精确网址',
  regex: '正则',
  never: '从不匹配'
}

const MATCH_MODE_OPTIONS = URI_MATCH_MODES.map((mode) => ({ value: mode, label: MATCH_MODE_LABELS[mode] || mode }))
const TOTP_ALG_OPTIONS = TOTP_ALGORITHMS.map((value) => ({ value, label: value }))
const TOTP_DIGIT_OPTIONS = [{ value: 6, label: '6 位' }, { value: 8, label: '8 位' }]

export function TotpConfigFields ({ config, onChange, rowClassName = 'editor-input-with-action', size, showSuffix = false }) {
  const normalized = normalizeTotpConfig(config)
  return (
    <div className={rowClassName}>
      <Select
        size={size}
        value={normalized.algorithm}
        onChange={(algorithm) => onChange({ ...normalized, algorithm })}
        options={TOTP_ALG_OPTIONS}
        style={size ? undefined : { width: 110 }}
      />
      <Select
        size={size}
        value={normalized.digits}
        onChange={(digits) => onChange({ ...normalized, digits })}
        options={TOTP_DIGIT_OPTIONS}
        style={size ? undefined : { width: 90 }}
      />
      <Input
        size={size}
        type='number'
        min={10}
        max={300}
        value={normalized.period}
        onChange={(event) => onChange({ ...normalized, period: Number(event.target.value || 30) })}
        suffix={showSuffix ? '秒' : undefined}
        style={size ? undefined : { width: 110 }}
      />
    </div>
  )
}

export function UriRulesEditor ({ uris = [], onChange, rowClassName = 'editor-input-with-action', size, addButtonLabel = '添加网址规则', inlineHeader = false }) {
  const rows = Array.isArray(uris) ? uris : []
  const updateRow = (index, patch) => onChange(rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  const removeRow = (index) => onChange(rows.filter((_, idx) => idx !== index))
  const addRow = () => onChange([...rows, { uri: '', match: 'domain' }])
  return (
    <>
      {inlineHeader && (
        <div className='editor-group-header'>
          <label>附加网址规则</label>
          <Button type='link' size='small' icon={<PlusOutlined />} onClick={addRow}>
            {addButtonLabel}
          </Button>
        </div>
      )}
      {rows.map((item, index) => (
        <div key={index} className={rowClassName}>
          <Input
            size={size}
            value={item.uri || ''}
            placeholder={size ? 'https://...' : 'https://example.com'}
            onChange={(event) => updateRow(index, { uri: event.target.value })}
          />
          <Select
            size={size}
            value={item.match || 'domain'}
            style={size ? undefined : { width: 110 }}
            onChange={(match) => updateRow(index, { match })}
            options={MATCH_MODE_OPTIONS}
          />
          <Button size={size} onClick={() => removeRow(index)}>删</Button>
        </div>
      ))}
      {!inlineHeader && (
        <Button icon={<PlusOutlined />} size='small' onClick={addRow}>
          {addButtonLabel}
        </Button>
      )}
    </>
  )
}

export function PasskeysListEditor ({ passkeys = [], onChange, rowClassName = 'editor-input-with-action', size }) {
  if (!Array.isArray(passkeys) || passkeys.length === 0) return null
  return (
    <>
      {passkeys.map((item) => (
        <div key={item.id} className={rowClassName}>
          <Input
            size={size}
            readOnly
            value={`${item.rpId}${item.userName ? ` (${item.userName})` : ''}`}
          />
          <Button size={size} danger onClick={() => onChange(passkeys.filter((row) => row.id !== item.id))}>
            删
          </Button>
        </div>
      ))}
    </>
  )
}

export function NonLoginEntryFields ({ type, draft, setField, rowClassName = 'editor-input-with-action', withIds = false }) {
  const idOf = (name) => (withIds ? `account-${name}` : undefined)
  if (type === 'card') {
    return (
      <>
        <label htmlFor={idOf('cardholder')}>持卡人</label>
        <Input id={idOf('cardholder')} value={draft.cardholder || ''} onChange={(e) => setField('cardholder', e.target.value)} placeholder={withIds ? undefined : '姓名'} />
        <label htmlFor={idOf('number')}>卡号</label>
        <Input.Password id={idOf('number')} value={draft.number || ''} onChange={(e) => setField('number', e.target.value)} placeholder={withIds ? undefined : '银行卡或信用卡号'} visibilityToggle />
        <label htmlFor={idOf('exp-month')}>{withIds ? '有效期 (月 / 年)' : '有效期'}</label>
        <div className={rowClassName}>
          <Input id={idOf('exp-month')} value={draft.expMonth || ''} onChange={(e) => setField('expMonth', e.target.value)} placeholder={withIds ? 'MM' : '月 (MM)'} />
          <Input id={idOf('exp-year')} value={draft.expYear || ''} onChange={(e) => setField('expYear', e.target.value)} placeholder={withIds ? 'YYYY' : '年 (YYYY)'} />
        </div>
        <label htmlFor={idOf('cvv')}>安全码 / PIN</label>
        <div className={rowClassName}>
          <Input.Password id={idOf('cvv')} value={draft.cvv || ''} onChange={(e) => setField('cvv', e.target.value)} placeholder='CVV' visibilityToggle />
          <Input.Password id={idOf('pin')} value={draft.pin || ''} onChange={(e) => setField('pin', e.target.value)} placeholder='PIN' visibilityToggle />
        </div>
      </>
    )
  }
  if (type === 'note') {
    return (
      <>
        <label htmlFor={idOf('content')}>笔记正文</label>
        <Input.TextArea
          id={idOf('content')}
          rows={5}
          value={draft.content || ''}
          onChange={(e) => setField('content', e.target.value)}
          placeholder={withIds ? undefined : '恢复短语、许可证密钥或其他敏感说明'}
        />
      </>
    )
  }
  if (type === 'identity') {
    return (
      <>
        <label htmlFor={idOf('fullname')}>姓名</label>
        <Input id={idOf('fullname')} value={draft.fullName || ''} onChange={(e) => setField('fullName', e.target.value)} placeholder={withIds ? undefined : '真实姓名'} />
        <label htmlFor={idOf('idnumber')}>证件号</label>
        <Input.Password id={idOf('idnumber')} value={draft.idNumber || ''} onChange={(e) => setField('idNumber', e.target.value)} placeholder={withIds ? undefined : '身份证 / 护照号'} visibilityToggle />
        <label htmlFor={idOf('phone')}>电话</label>
        <Input id={idOf('phone')} value={draft.phone || ''} onChange={(e) => setField('phone', e.target.value)} placeholder={withIds ? undefined : '联系电话'} />
        <label htmlFor={idOf('email')}>邮箱</label>
        <Input id={idOf('email')} value={draft.email || ''} onChange={(e) => setField('email', e.target.value)} placeholder={withIds ? undefined : '联系邮箱'} />
        <label htmlFor={idOf('address')}>地址</label>
        <Input id={idOf('address')} value={draft.address || ''} onChange={(e) => setField('address', e.target.value)} placeholder={withIds ? undefined : '常用地址'} />
      </>
    )
  }
  return null
}

export function CustomFieldsEditor ({ fields = [], onChange, rowClassName = 'editor-input-with-action', size, inlineHeader = false }) {
  const rows = Array.isArray(fields) ? fields : []
  const updateRow = (index, patch) => onChange(rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)))
  const removeRow = (index) => onChange(rows.filter((_, idx) => idx !== index))
  const addRow = () => onChange([...rows, { name: '', value: '', hidden: false }])
  return (
    <>
      {inlineHeader && (
        <div className='editor-group-header'>
          <label>自定义字段</label>
          <Button type='link' size='small' icon={<PlusOutlined />} onClick={addRow}>
            添加字段
          </Button>
        </div>
      )}
      {rows.map((field, index) => (
        <div key={index} className={rowClassName}>
          <Input size={size} value={field.name || ''} placeholder={size ? '名称' : '字段名'} aria-label='自定义字段名' onChange={(e) => updateRow(index, { name: e.target.value })} />
          {field.hidden ? (
            <Input.Password size={size} value={field.value || ''} placeholder={size ? '值' : '字段值'} aria-label='自定义字段值' onChange={(e) => updateRow(index, { value: e.target.value })} />
          ) : (
            <Input size={size} value={field.value || ''} placeholder={size ? '值' : '字段值'} aria-label='自定义字段值' onChange={(e) => updateRow(index, { value: e.target.value })} />
          )}
          <Checkbox checked={Boolean(field.hidden)} onChange={(e) => updateRow(index, { hidden: e.target.checked })}>
            隐藏
          </Checkbox>
          <Button size={size} onClick={() => removeRow(index)}>删</Button>
        </div>
      ))}
      {!inlineHeader && (
        <Button icon={<PlusOutlined />} size='small' onClick={addRow}>
          添加字段
        </Button>
      )}
    </>
  )
}
