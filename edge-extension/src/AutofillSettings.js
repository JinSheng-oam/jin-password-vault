import React, { useState } from 'react'
import { Alert, Button, Modal, Select, Switch, Input } from 'antd'
import { DEFAULT_PREFERENCES, normalizePreferences } from './preferences'
import { sendUiMessage } from './ui-api'

export default function AutofillSettings ({ snapshot, onSaved, onClose }) {
  const [draft, setDraft] = useState(() => normalizePreferences(snapshot.preferences))
  const [sites, setSites] = useState(() => (snapshot.preferences?.excludedOrigins || []).join('\n'))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const change = (field, value) => setDraft(current => ({ ...current, [field]: value }))
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const origins = sites.split(/\r?\n/).map(value => value.trim()).filter(Boolean).map(value => {
        let url
        try { url = new URL(value) } catch (_) { throw new Error(`网址格式不正确：${value}`) }
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('停用网址必须以 http:// 或 https:// 开头，且不包含账号密码')
        return url.origin
      })
      if (origins.length > 200) throw new Error('最多可设置 200 个停用站点')
      const preferences = await sendUiMessage('SAVE_PREFERENCES', { ...draft, excludedOrigins: origins })
      onSaved(preferences)
      onClose()
    } catch (failure) { setError(failure.message || '设置保存失败，请重试') } finally { setBusy(false) }
  }
  const currentOrigin = (() => { try { const url = new URL(snapshot.tab?.url); return /^https?:$/.test(url.protocol) ? url.origin : '' } catch (_) { return '' } })()
  return (
    <Modal open centered className='autofill-settings-modal' title='自动填充设置' width={480} okText='保存设置' cancelText='取消' confirmLoading={busy} onOk={save} onCancel={busy ? undefined : onClose}>
      {error && <Alert type='error' showIcon message={error} />}
      <div className='autofill-settings-body'>
        {[
          ['autoFillOnLoad', '页面加载时自动填充', '仅自动填充唯一同源的 HTTPS 账号，始终由你提交登录。'],
          ['showInlineMenu', '输入框旁显示账号入口', '直接在网页选择账号，也可用方向键和回车操作。'],
          ['promptToSave', '提交登录后提示保存', '新账号与新密码均需确认后保存。'],
          ['showMatchCount', '工具栏显示匹配数量', '有待保存登录信息时优先显示提醒。'],
          ['contextMenu', '显示右键菜单', '在登录输入框右键填充账号或生成新密码。']
        ].map(([field, label, hint]) => (
          <div className='autofill-setting-row' key={field}>
            <label htmlFor={'setting-' + field}><strong>{label}</strong><span>{hint}</span></label>
            <Switch id={'setting-' + field} aria-label={label} checked={draft[field]} disabled={busy} onChange={value => change(field, value)} />
          </div>
        ))}
        <label className='modal-field-label' htmlFor='autofill-match-mode'>网站匹配方式</label>
        <Select id='autofill-match-mode' aria-label='网站匹配方式' value={draft.matchDetection} onChange={value => change('matchDetection', value)} options={[
          { value: 'domain', label: '主域名：相关子域名也显示在扩展列表' },
          { value: 'host', label: '主机名：相同主机，端口和协议可不同' },
          { value: 'origin', label: '同源：协议、主机、端口均一致' },
          { value: 'exact', label: '完整网址：包括路径和参数均一致' }
        ]} />
        <p className='autofill-setting-hint'>网页内和快捷填充始终要求同源；不同来源需在扩展中核对后确认。</p>
        <label className='modal-field-label' htmlFor='autofill-excluded-sites'>停用站点（每行一个完整网址）</label>
        <Input.TextArea id='autofill-excluded-sites' value={sites} rows={3} placeholder='https://example.com' onChange={event => setSites(event.target.value)} />
        <p className='autofill-setting-hint'>按协议、主机和端口停用自动识别及保存提示，路径不区分。</p>
        {currentOrigin && <Button size='small' disabled={busy} onClick={() => setSites(current => [...new Set([...current.split(/\r?\n/).filter(Boolean), currentOrigin])].join('\n'))}>停用当前网站</Button>}
        <div className='autofill-shortcuts'>
          <h3>键盘快捷键</h3>
          {(snapshot.shortcuts || []).filter(item => item.description).map(item => <div key={item.name}><span>{item.description}</span><kbd>{item.shortcut || '未设置'}</kbd></div>)}
          <Button size='small' onClick={async () => { try { await sendUiMessage('OPEN_SHORTCUT_SETTINGS') } catch (failure) { setError(failure.message) } }}>管理浏览器快捷键</Button>
        </div>
        <Button type='text' disabled={busy} onClick={() => { setDraft(normalizePreferences(DEFAULT_PREFERENCES)); setSites('') }}>恢复默认选项</Button>
      </div>
    </Modal>
  )
}
