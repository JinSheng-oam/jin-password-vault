import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Form, Input, Modal, Radio, theme } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { downloadJsonFile } from './ClientBackupActions'
import './selfhost-dialog.less'

export function downloadSyncBackup ({ content, fileName }) {
  downloadJsonFile(JSON.parse(content), fileName)
}

export function SelfhostDialog ({ connection, setup = false, joinOnly = false, onClose, onSubmit, onBackup }) {
  const bound = connection?.provider === 'selfhost'
  const [mode, setMode] = useState(setup ? 'join' : 'migrate')
  const [url, setUrl] = useState(bound ? connection.url : '')
  const [username, setUsername] = useState(bound ? connection.username || '' : '')
  const [password, setPassword] = useState('')
  const [masterPassword, setMasterPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [changePassword, setChangePassword] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const errorRef = useRef(null)
  const { token } = theme.useToken()
  const needsBackup = !setup && !bound && mode === 'migrate'
  const actionText = bound ? '重新登录' : needsBackup ? '确认迁移' : mode === 'create' ? '创建密码库' : '确认连接'

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  const run = async action => {
    if (busy) return
    setBusy(true); setError('')
    try { await action() } catch (failure) {
      if (/设置新的服务器登录密码/.test(failure.message)) setChangePassword(true)
      setError(failure.message || '无法连接自建服务器')
    } finally { setBusy(false) }
  }
  const submit = () => run(async () => {
    if (mode === 'create' && (masterPassword.length < 8 || masterPassword !== confirm)) throw new Error('请确认两次输入的主密码一致且至少 8 位')
    if (changePassword && newPassword.length < 12) throw new Error('新登录密码至少需要 12 个字符')
    await onSubmit({ provider: 'selfhost', url, username, password, masterPassword, newPassword: changePassword ? newPassword : '',
      create: mode === 'create', seed: needsBackup, confirmed, allowHttp: false })
    onClose()
  })
  return <Modal open centered width={560} className='selfhost-modal'
    style={{ '--selfhost-divider': token.colorBorderSecondary, '--selfhost-subtle': token.colorFillQuaternary }}
    title={bound ? '重新登录自建服务器' : '自建服务器'} okText={actionText} cancelText='取消'
    onOk={submit} onCancel={busy ? undefined : onClose} confirmLoading={busy} closable={!busy} maskClosable={!busy}
    okButtonProps={{ disabled: !url.trim() || !username.trim() || !password || !masterPassword || (needsBackup && !confirmed) }}>
    <Form className='selfhost-form' layout='vertical' disabled={busy}>
      {!bound && !joinOnly && <Form.Item className='selfhost-mode'>
        <Radio.Group aria-label='连接方式' optionType='button' buttonStyle='solid' value={mode} onChange={event => { setMode(event.target.value); setConfirmed(false) }} options={setup
          ? [{ value: 'join', label: '加入已有库' }, { value: 'create', label: '在服务器创建新库' }]
          : [{ value: 'migrate', label: '迁移到空库' }, { value: 'attach', label: '接入同一个库' }]} />
      </Form.Item>}
      <Form.Item label='服务器地址' htmlFor='selfhost-url'><Input id='selfhost-url' placeholder='https://vault.example.com' value={url} readOnly={bound} onChange={event => setUrl(event.target.value)} /></Form.Item>
      <div className='selfhost-fields'>
        <Form.Item label='服务器账号' htmlFor='selfhost-user'><Input id='selfhost-user' autoComplete='username' value={username} readOnly={bound} onChange={event => setUsername(event.target.value)} /></Form.Item>
        <Form.Item label='服务器登录密码' htmlFor='selfhost-password'><Input.Password id='selfhost-password' autoComplete='current-password' value={password} onChange={event => setPassword(event.target.value)} /></Form.Item>
      </div>
      <div className='selfhost-password-option'>
        <Checkbox checked={changePassword} onChange={event => setChangePassword(event.target.checked)}>更改服务器登录密码</Checkbox>
        {changePassword && <Form.Item label='新登录密码' htmlFor='selfhost-new-password'><Input.Password id='selfhost-new-password' value={newPassword} autoComplete='new-password' onChange={event => setNewPassword(event.target.value)} /></Form.Item>}
      </div>
      <div className='selfhost-vault-fields'>
        <div className={mode === 'create' ? 'selfhost-fields' : undefined}>
          <Form.Item label='密码库主密码' htmlFor='selfhost-master'><Input.Password id='selfhost-master' value={masterPassword} autoComplete={mode === 'create' ? 'new-password' : 'off'} onChange={event => setMasterPassword(event.target.value)} /></Form.Item>
          {mode === 'create' && <Form.Item label='确认主密码' htmlFor='selfhost-confirm'><Input.Password id='selfhost-confirm' value={confirm} autoComplete='new-password' onChange={event => setConfirm(event.target.value)} /></Form.Item>}
        </div>
      </div>
      {needsBackup && <div className='selfhost-backup'>
        {onBackup && <Button size='small' icon={<DownloadOutlined />} onClick={() => run(() => onBackup(masterPassword))}>导出加密备份</Button>}
        <Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)}>已完成源端同步并保存加密备份</Checkbox>
      </div>}
      {error && <div ref={errorRef}><Alert type='error' showIcon message={error} /></div>}
    </Form>
  </Modal>
}
