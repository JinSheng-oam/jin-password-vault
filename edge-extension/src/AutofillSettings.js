import React, { useState } from 'react'
import ExtensionUpdate from './ExtensionUpdate'
import { Alert, Button, InputNumber, Modal, Select, Switch, Input } from 'antd'
import { AUTO_LOCK_MINUTES, DEFAULT_PREFERENCES, normalizePreferences } from './preferences'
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
  const lockMinutes = Number(draft.autoLockMinutes) || DEFAULT_PREFERENCES.autoLockMinutes
  const lockHours = Math.floor(lockMinutes / 60)
  const lockRemainder = lockMinutes % 60
  return (
    <Modal
      open
      centered
      className='autofill-settings-modal'
      title='自动填充设置'
      width={460}
      okText='保存设置'
      cancelText='取消'
      okButtonProps={{ autoInsertSpace: false }}
      cancelButtonProps={{ autoInsertSpace: false }}
      confirmLoading={busy}
      onOk={save}
      onCancel={busy ? undefined : onClose}
    >
      {error && <Alert className='autofill-settings-alert' type='error' showIcon message={error} />}
      <div className='autofill-settings-body'>
        <section className='autofill-settings-group'>
          <div className='autofill-settings-group-title'>填充与识别</div>
          <div className='autofill-settings-card'>
            {[
              ['autoFillOnLoad', '页面加载时自动填充', '仅填充唯一同源 HTTPS 账号'],
              ['showInlineMenu', '输入框旁显示账号入口'],
              ['promptToSave', '提交登录后提示保存'],
              ['enablePasskeys', '启用通行密钥（Passkey）', '在网页中保存和验证通行密钥'],
              ['showMatchCount', '工具栏显示匹配数量'],
              ['contextMenu', '显示右键菜单']
            ].map(([field, label, hint]) => (
              <div className='autofill-setting-row' key={field}>
                <label htmlFor={'setting-' + field}><strong>{label}</strong>{hint && <span>{hint}</span>}</label>
                <Switch size='small' id={'setting-' + field} aria-label={label} checked={draft[field]} disabled={busy} onChange={value => change(field, value)} />
              </div>
            ))}
          </div>
        </section>

        <section className='autofill-settings-group'>
          <div className='autofill-settings-group-title'>安全与匹配</div>
          <div className='autofill-settings-card is-padded'>
            {snapshot.vaultMode === 'standalone'
              ? <>
                <label className='modal-field-label is-first' htmlFor='standalone-auto-lock-mode'>会话超时</label>
                <Select id='standalone-auto-lock-mode' aria-label='会话超时' value={draft.autoLockMode} disabled={busy} onChange={value => change('autoLockMode', value)} options={[
                  { value: 'immediately', label: '立即（关闭扩展弹窗或侧栏时锁定）' },
                  { value: 'time', label: '经过一段时间' },
                  { value: 'system-lock', label: '系统锁定时' },
                  { value: 'browser-restart', label: '浏览器重启时' },
                  { value: 'never', label: '从不（本次浏览器会话）' }
                ]} />
                {draft.autoLockMode === 'time' && <>
                  <label className='modal-field-label' htmlFor='standalone-auto-lock-duration'>无操作时长</label>
                  <Select id='standalone-auto-lock-duration' aria-label='无操作时长' value={AUTO_LOCK_MINUTES.includes(lockMinutes) ? lockMinutes : 'custom'} disabled={busy} onChange={value => change('autoLockMinutes', value === 'custom' ? (AUTO_LOCK_MINUTES.includes(lockMinutes) ? 37 : lockMinutes) : value)} options={[
                    ...AUTO_LOCK_MINUTES.map(minutes => ({ value: minutes, label: minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时` })),
                    { value: 'custom', label: '自定义' }
                  ]} />
                  {!AUTO_LOCK_MINUTES.includes(lockMinutes) && <div className='autofill-lock-custom'>
                    <InputNumber aria-label='自定义小时' min={0} max={24} step={1} precision={0} value={lockHours} disabled={busy} onChange={value => change('autoLockMinutes', Math.min(1440, Math.max(0, Math.min(24, Number(value) || 0)) * 60 + lockRemainder))} />
                    <span>小时</span>
                    <InputNumber aria-label='自定义分钟' min={0} max={59} step={1} precision={0} value={lockRemainder} disabled={busy} onChange={value => change('autoLockMinutes', Math.min(1440, lockHours * 60 + Math.max(0, Math.min(59, Number(value) || 0))))} />
                    <span>分钟</span>
                  </div>}
                </>}
              </>
              : <Alert type='info' showIcon message='会话超时由 uTools 设置管理。' />}
            <label className='modal-field-label' htmlFor='autofill-match-mode'>网站匹配方式</label>
            <Select id='autofill-match-mode' aria-label='网站匹配方式' value={draft.matchDetection} onChange={value => change('matchDetection', value)} options={[
              { value: 'domain', label: '主域名：相关子域名也显示在扩展列表' },
              { value: 'host', label: '主机名：相同主机，端口和协议可不同' },
              { value: 'origin', label: '同源：协议、主机、端口均一致' },
              { value: 'exact', label: '完整网址：包括路径和参数均一致' }
            ]} />
            <div className='autofill-field-head'>
              <label className='modal-field-label' htmlFor='autofill-excluded-sites'>停用站点（每行一个完整网址）</label>
              {currentOrigin && (
                <Button type='link' size='small' className='autofill-inline-link' disabled={busy} onClick={() => setSites(current => [...new Set([...current.split(/\r?\n/).filter(Boolean), currentOrigin])].join('\n'))}>
                  停用当前网站
                </Button>
              )}
            </div>
            <Input.TextArea id='autofill-excluded-sites' value={sites} rows={2} placeholder='https://example.com' onChange={event => setSites(event.target.value)} />
            <p className='autofill-setting-hint'>按来源（协议、主机、端口）停用自动识别与保存提示。</p>
          </div>
        </section>

        <section className='autofill-settings-group'>
          <div className='autofill-settings-group-title'>外观与快捷键</div>
          <div className='autofill-settings-card is-padded'>
            <label className='modal-field-label is-first' htmlFor='theme-style-select'>外观与主题风格</label>
            <Select
              id='theme-style-select'
              aria-label='外观与主题风格'
              value={draft.themeStyle || 'extension'}
              disabled={busy}
              onChange={value => change('themeStyle', value)}
              options={[
                { value: 'extension', label: '题名检阅' },
                { value: 'windows', label: '纸本文册' },
                { value: 'classic', label: '极简灰白' }
              ]}
            />
            <div className='autofill-shortcuts'>
              <div className='autofill-shortcuts-head'>
                <h3>键盘快捷键</h3>
                <Button type='link' size='small' className='autofill-inline-link' onClick={async () => { try { await sendUiMessage('OPEN_SHORTCUT_SETTINGS') } catch (failure) { setError(failure.message) } }}>
                  管理浏览器快捷键
                </Button>
              </div>
              {(snapshot.shortcuts || []).filter(item => item.description).map(item => (
                <div className='autofill-shortcut-item' key={item.name}>
                  <span>{item.description}</span>
                  <kbd>{item.shortcut || '未设置'}</kbd>
                </div>
              ))}
            </div>
            <ExtensionUpdate />
          </div>
        </section>

        <div className='autofill-settings-reset'>
          <Button type='text' size='small' disabled={busy} onClick={() => { setDraft(normalizePreferences(DEFAULT_PREFERENCES)); setSites('') }}>
            恢复默认选项
          </Button>
        </div>
      </div>
    </Modal>
  )
}
