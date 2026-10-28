import { ClientBackupActions } from '../../src/ClientBackupActions'
import SyncManagement from '../../src/SyncManagement'
import React, { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Tag } from 'antd'
import { SyncOutlined } from '@ant-design/icons'
import { callVault, sendUiMessage } from './ui-api'

export default function WebdavDialog ({ snapshot, onSnapshot, onClose }) {
  const independent = snapshot.vaultMode === 'standalone'
  const exists = snapshot.standaloneExists
  const unlocked = independent && snapshot.connection === 'unlocked'
  const [status, setStatus] = useState(null)
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [masterPassword, setMasterPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [create, setCreate] = useState(false)
  const [allowHttp, setAllowHttp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflicts, setConflicts] = useState([])
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!unlocked) return
    let active = true
    const refresh = () => callVault('sync.status').then(next => { if (active) setStatus(next) }).catch(failure => { if (active) setError(failure.message) })
    refresh()
    const timer = setInterval(refresh, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [unlocked])
  const run = async action => {
    setBusy(true); setError(''); setNotice('')
    try { await action() } catch (failure) { setError(failure.message || '同步操作失败') } finally { setBusy(false) }
  }
  const connect = () => run(async () => {
    if (create && masterPassword !== confirmPassword) throw new Error('两次主密码不一致')
    if (create && masterPassword.length < 8) throw new Error('新库主密码至少需要 8 个字符')
    const params = { url, username, password, masterPassword, allowHttp, create }
    setPassword(''); setMasterPassword(''); setConfirmPassword('')
    try {
      onSnapshot(await sendUiMessage('CONNECT_WEBDAV', params))
      onClose()
    } finally { params.password = ''; params.masterPassword = '' }
  })
  const configure = () => run(async () => {
    const params = { url, username, password, allowHttp }
    setPassword('')
    try { setStatus(await callVault('sync.configure', params)); setEditing(false); setNotice('WebDAV 配置已更新') } finally { params.password = '' }
  })
  const switchMode = mode => run(async () => { onSnapshot(await sendUiMessage('USE_VAULT_MODE', { mode })); onClose() })
  const showConflicts = () => run(async () => setConflicts(await callVault('sync.conflicts')))
  const resolve = (conflict, index, copyIndex) => Modal.confirm({
    title: copyIndex === undefined ? '保留此版本？' : '另存并保留两版？', content: copyIndex === undefined ? '该记录的其他冲突版本将不再作为当前版本。请先核对标题、用户名和修改时间。' : '所选版本另存为新账号，另一版保留原 ID。', okText: '保留此版本', cancelText: '取消',
    onOk: () => run(async () => { setStatus(await callVault('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index, copyIndex })); setConflicts(await callVault('sync.conflicts')); onSnapshot(await sendUiMessage('GET_STATE')) })
  })
  const connectionFields = <>
    <label className='modal-field-label' htmlFor='dav-url'>WebDAV 目录</label>
    <Input id='dav-url' value={url} onChange={event => setUrl(event.target.value)} placeholder='https://nas.example.com/dav/passwords/' autoComplete='off' />
    <label className='modal-field-label' htmlFor='dav-user'>WebDAV 用户名</label>
    <Input id='dav-user' value={username} onChange={event => setUsername(event.target.value)} autoComplete='off' />
    <label className='modal-field-label' htmlFor='dav-password'>WebDAV 密码</label>
    <Input.Password id='dav-password' value={password} onChange={event => setPassword(event.target.value)} autoComplete='new-password' />
    <Checkbox className='webdav-http-option' checked={allowHttp} onChange={event => setAllowHttp(event.target.checked)}>允许受信任局域网 HTTP</Checkbox>
    {allowHttp && <Alert type='warning' showIcon message='HTTP 会以未加密连接传输 WebDAV 凭据，仅用于受信任内网。' />}
  </>
  return <Modal open centered className='webdav-modal' title='WebDAV 独立同步' footer={null} onCancel={busy ? undefined : onClose} closable={!busy} maskClosable={!busy} width={480}>
    <div className='webdav-dialog'>
      {error && <Alert type='error' showIcon message={error} />}
      {notice && <Alert type='success' showIcon message={notice} />}
      {!exists ? <>
        <Radio.Group value={create} onChange={event => setCreate(event.target.value)} options={[{ label: '连接已有密码库', value: false }, { label: '创建新密码库', value: true }]} />
        {connectionFields}
        <label className='modal-field-label' htmlFor='dav-master'>密码库主密码</label>
        <Input.Password id='dav-master' value={masterPassword} onChange={event => setMasterPassword(event.target.value)} autoComplete={create ? 'new-password' : 'current-password'} />
        {create && <><label className='modal-field-label' htmlFor='dav-confirm'>再次输入主密码</label><Input.Password id='dav-confirm' value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete='new-password' /></>}
        <p className='webdav-help'>{create ? '请使用空目录创建新库。' : '使用双向同步目录和同一主密码，不支持旧版备份 JSON。'}</p>
        <Button type='primary' loading={busy} block onClick={connect} disabled={!url.trim() || !masterPassword}>{create ? '创建并启用独立同步' : '连接并启用独立同步'}</Button>
      </> : !unlocked ? <>
        <Alert type='info' showIcon message={independent ? '请先关闭此窗口并解锁独立密码库，再管理同步。' : '本机已有独立密码库，可切换后解锁，无需 uTools。'} />
        {!independent && <Button type='primary' loading={busy} onClick={() => switchMode('standalone')}>切换到独立密码库</Button>}
      </> : !status ? <p>正在读取同步状态…</p> : <>
        <dl className='webdav-status'>
          <div><dt>同步目录</dt><dd>{status.url || '未连接，可离线管理'}</dd></div>
          <div><dt>最近同步</dt><dd>{status.lastSuccess ? new Date(status.lastSuccess).toLocaleString('zh-CN') : '尚未同步'}</dd></div>
          <div><dt>待上传 / 冲突</dt><dd>{status.pending} / {status.conflicts}</dd></div>
        </dl>
        {status.error && <Alert type='error' showIcon message={status.error} />}
        {status.warning && <Alert type='warning' showIcon message={status.warning} />}
        <SyncManagement manage={params => callVault('sync.manage', params)} status={status} onChanged={async () => onSnapshot(await sendUiMessage('GET_STATE'))} />
        <div className='webdav-actions'>
          <Button type='primary' icon={<SyncOutlined />} loading={busy || status.busy} disabled={!status.enabled} onClick={() => run(async () => { const result = await callVault('sync.run'); setStatus(result); onSnapshot(await sendUiMessage('GET_STATE')); setNotice(result.conflicts ? '同步完成，请处理冲突' : '同步完成') })}>立即同步</Button>
          <Button disabled={busy || status.busy} onClick={showConflicts}>处理冲突 ({status.conflicts})</Button>
          <Button disabled={busy || status.busy} onClick={() => { setEditing(!editing); setUrl(status.url) }}>配置连接</Button>
          <Button disabled={busy || status.busy || !status.enabled} onClick={() => Modal.confirm({ title: '暂停 WebDAV 同步？', content: '本地加密密码库保留，可继续离线管理。', okText: '暂停同步', cancelText: '取消', onOk: () => run(async () => setStatus(await callVault('sync.disconnect'))) })}>暂停同步</Button>
        </div>
        <ClientBackupActions call={callVault} onChanged={async () => { onSnapshot(await sendUiMessage('GET_STATE')); onClose() }} />
        {editing && <section>{connectionFields}<Button type='primary' loading={busy} disabled={!url.trim()} onClick={configure}>验证并保存连接</Button></section>}
        {conflicts.map(conflict => (
          <section className='webdav-conflict' key={conflict.id}>
            <div className='webdav-conflict-head'>
              <Tag color={conflict.id.startsWith('group/') ? 'purple' : 'blue'}>
                {conflict.id.startsWith('group/') ? '分组冲突' : '账号冲突'}
              </Tag>
              <span className='webdav-conflict-diff'>
                差异：{(conflict.fields || []).join('、') || '其他字段'}（密码与 TOTP 保持隐藏）
              </span>
            </div>
            <div className='webdav-conflict-versions'>
              {conflict.versions.map((version, index) => (
                <div className='webdav-conflict-version' key={index}>
                  <div className='webdav-conflict-info'>
                    <div className='webdav-conflict-title'>
                      <Tag>{`版本 ${index + 1}`}</Tag>
                      <span>{version.deleted ? '删除此记录' : version.title || version.name || '未命名账号'}</span>
                    </div>
                    <small className='webdav-conflict-meta'>
                      {version.username ? `${version.username} · ` : ''}
                      {version.updateAt ? new Date(version.updateAt).toLocaleString('zh-CN') : '无修改时间'}
                    </small>
                  </div>
                  <div className='webdav-conflict-actions'>
                    <Button disabled={busy} onClick={() => resolve(conflict, index)}>保留版本 {index + 1}</Button>
                    {conflict.id.startsWith('account/') && conflict.versions.length === 2 && conflict.versions.every(item => !item.deleted) && (
                      <Button disabled={busy} onClick={() => resolve(conflict, 1 - index, index)}>另存此版本，保留另一版</Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </>}
      {independent && <Button block disabled={busy} onClick={() => switchMode('utools')}>切换到 uTools 配套模式</Button>}
    </div>
  </Modal>
}
