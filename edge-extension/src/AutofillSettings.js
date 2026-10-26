import React, { useState } from 'react'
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
        {snapshot.vaultMode === 'standalone'
          ? <>
            <label className='modal-field-label' htmlFor='standalone-auto-lock-mode'>会话超时</label>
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
              <p className='autofill-setting-hint'>可设 1 分钟至 24 小时；计时从最后一次密码库操作开始。</p>
            </>}
            {draft.autoLockMode === 'immediately' && <p className='autofill-setting-hint'>扩展弹窗或侧栏关闭后立即锁定密码库。</p>}
            {draft.autoLockMode === 'system-lock' && <p className='autofill-setting-hint'>检测到系统锁屏或屏幕保护程序启动时执行所选操作。</p>}
            {draft.autoLockMode === 'browser-restart' && <p className='autofill-setting-hint'>浏览器重启或重新加载扩展时执行所选操作；后台暂时回收不会结束当前浏览器会话。</p>}
            {draft.autoLockMode === 'never' && <p className='autofill-setting-hint'>本次浏览器会话内不按空闲时间触发；浏览器重启或重新加载扩展仍会结束会话。</p>}
            <label className='modal-field-label' htmlFor='standalone-auto-lock-action'>超时操作</label>
            <Select id='standalone-auto-lock-action' aria-label='超时操作' value={draft.autoLockAction} disabled={busy} onChange={value => change('autoLockAction', value)} options={[
              { value: 'lock', label: '锁定（保留本地密码库）' },
              { value: 'logout', label: '登出（清除本地密码库）' }
            ]} />
            {draft.autoLockAction === 'lock'
              ? <p className='autofill-setting-hint'>锁定后可离线输入主密码解锁；uTools 配套模式的会话仍由 uTools 管理。</p>
              : <Alert type='warning' showIcon message='超时，或浏览器重启/重新加载扩展结束会话时，登出会清除本机加密密码库和未同步数据；之后需要重新连接 WebDAV。' />}
          </>
          : <Alert type='info' showIcon message='当前使用 uTools 密码库，会话超时由 uTools 设置管理。' />}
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
        <label className='modal-field-label' htmlFor='theme-style-select'>外观与主题风格</label>
        <Select
          id='theme-style-select'
          aria-label='外观与主题风格'
          value={draft.themeStyle || 'extension'}
          disabled={busy}
          onChange={value => change('themeStyle', value)}
          options={[
            { value: 'extension', label: '题名检阅（扩展默认 · 现代卡片双栏）' },
            { value: 'windows', label: '纸本文册（Windows 经典 · 古典账册）' },
            { value: 'classic', label: '极简灰白（uTools 原生风格）' }
          ]}
        />
        <p className='autofill-setting-hint'>自定义界面的排印字体、色彩与卡片账册形态。</p>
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
