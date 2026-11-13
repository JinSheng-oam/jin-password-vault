import { peerPullStatus, syncOutcome } from '../../public/save-status'
import { ClientBackupActions } from '../../src/ClientBackupActions'
import { ChangeWebdavDialog } from '../../src/ChangeWebdavDialog'
import SyncManagement from '../../src/SyncManagement'
import React, { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Tag } from 'antd'
import { SyncOutlined } from '@ant-design/icons'
import { callVault, sendUiMessage } from './ui-api'

export default function WebdavDialog ({ snapshot, onSnapshot, onClose }) {
  const independent = snapshot.vaultMode === 'standalone'
  const exists = snapshot.standaloneExists
  const [modeChoice, setModeChoice] = useState(independent ? 'standalone' : 'utools')
  const activeStandalone = modeChoice === 'standalone'
  const unlocked = activeStandalone && independent && snapshot.connection === 'unlocked'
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
  const [pairCode, setPairCode] = useState('')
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
  const switchMode = mode => run(async () => {
    setEditing(false)
    onSnapshot(await sendUiMessage('USE_VAULT_MODE', { mode }))
    setModeChoice(mode)
    setStatus(null)
  })
  const chooseMode = mode => {
    if (mode === modeChoice) return
    if (exists) return switchMode(mode)
    setModeChoice(mode)
  }
  const pair = () => run(async () => {
    onSnapshot(await sendUiMessage('PAIR', { code: pairCode.trim() }))
    setPairCode('')
    setNotice('已连接 uTools 本机密码库')
  })
  const refreshVault = () => run(async () => onSnapshot(await sendUiMessage('GET_STATE')))
  const disconnectExtension = () => Modal.confirm({
    title: '断开当前扩展？',
    content: '只移除 Edge 扩展与 uTools 本机库的配对，不会删除密码库数据。',
    okText: '断开配对',
    cancelText: '取消',
    onOk: () => run(async () => onSnapshot(await sendUiMessage('UNPAIR')))
  })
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
  return <Modal open centered className='webdav-modal' title='多端同步中心' footer={null} onCancel={busy ? undefined : onClose} closable={!busy} maskClosable={!busy} width={480}>
    <div className='webdav-dialog'>
      <p className='webdav-help'>管理当前 Edge 密码库连接。uTools 配套模式读取本机密码库；独立模式使用 WebDAV 与其他独立客户端同步。</p>
      <Radio.Group
        className='webdav-mode-select'
        optionType='button'
        buttonStyle='solid'
        value={modeChoice}
        onChange={event => chooseMode(event.target.value)}
        options={[{ label: 'uTools 配套库', value: 'utools' }, { label: '独立 WebDAV 库', value: 'standalone' }]}
      />
      {error && <Alert type='error' showIcon message={error} />}
      {notice && <Alert type='success' showIcon message={notice} />}
      {!activeStandalone ? <>
        <h4 className='webdav-section-title'>uTools 连接状态</h4>
        <dl className='webdav-status'>
          <div><dt>连接类型</dt><dd>uTools 本机库</dd></div>
          <div><dt>连接状态</dt><dd>{({ unpaired: '未配对', offline: '桥接离线', locked: '密码库已锁定', unlocked: '已连接' })[snapshot.connection] || '未知'}</dd></div>
        </dl>
        {snapshot.connection === 'unpaired' ? (
          <form className='webdav-pair-form' onSubmit={event => { event.preventDefault(); pair() }}>
            <label className='modal-field-label' htmlFor='utools-pair-code'>uTools 配对信息</label>
            <Input.Password id='utools-pair-code' value={pairCode} onChange={event => setPairCode(event.target.value)} autoComplete='off' placeholder='utpm1:端口:密钥' />
            <Button type='primary' block loading={busy} disabled={!pairCode.trim()} htmlType='submit'>连接 uTools 密码库</Button>
          </form>
        ) : <>
          {snapshot.connection === 'unlocked' && <Alert type='success' showIcon message='Edge 正在通过本机桥接使用 uTools 密码库；此连接不会同步到其他设备。' />}
          {snapshot.connection === 'locked' && <>
            <Alert type='info' showIcon message='uTools 密码库已锁定。请先在 uTools 解锁，再刷新连接状态。' />
            <Button block onClick={onClose}>返回 uTools 解锁</Button>
          </>}
          {snapshot.connection === 'offline' && <Alert type='warning' showIcon message={snapshot.error || 'uTools 本机桥接暂不可用，请确认 uTools 正在运行。'} />}
          <div className='webdav-actions'>
            <Button disabled={busy} onClick={refreshVault}>刷新连接</Button>
            <Button danger disabled={busy} onClick={disconnectExtension}>断开配对</Button>
          </div>
        </>}
      </> : !exists ? <>
        <Radio.Group value={create} onChange={event => setCreate(event.target.value)} options={[{ label: '连接已有密码库', value: false }, { label: '创建新密码库', value: true }]} />
        {connectionFields}
        <label className='modal-field-label' htmlFor='dav-master'>密码库主密码</label>
        <Input.Password id='dav-master' value={masterPassword} onChange={event => setMasterPassword(event.target.value)} autoComplete={create ? 'new-password' : 'current-password'} />
        {create && <><label className='modal-field-label' htmlFor='dav-confirm'>再次输入主密码</label><Input.Password id='dav-confirm' value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete='new-password' /></>}
        <p className='webdav-help'>{create ? '请使用空目录创建新库。' : '使用双向同步目录和同一主密码，不支持旧版备份 JSON。'}</p>
        <Button type='primary' loading={busy} block onClick={connect} disabled={!url.trim() || !masterPassword}>{create ? '创建并启用独立同步' : '连接并启用独立同步'}</Button>
      </> : !unlocked ? <>
        <Alert type='info' showIcon message='独立密码库已锁定。关闭此窗口后解锁，再回到同步中心管理连接。' />
        <Button block onClick={onClose}>返回解锁</Button>
      </> : !status ? <p>正在读取同步状态…</p> : <>
        <h4 className='webdav-section-title'>同步状态</h4>
        <dl className='webdav-status'>
          <div><dt>同步目录</dt><dd>{status.url || '未连接，可离线管理'}</dd></div>
          <div><dt>本机同步模式</dt><dd>{status.syncMode === 'paused' ? '已暂停' : status.syncMode === 'pull-only' ? '只拉取' : '双向同步'}</dd></div>
          <div><dt>最近同步</dt><dd>{status.lastSuccess ? new Date(status.lastSuccess).toLocaleString('zh-CN') : '尚未同步'}</dd></div>
          <div><dt>待上传 / 冲突</dt><dd>{status.pending} / {status.conflicts}</dd></div>
          <div><dt>协议 / 写入方式</dt><dd>{status.protocol || '—'} · {status.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}</dd></div>
          {status.lastRemoteDevice && <div><dt>最近其他设备</dt><dd>{status.lastRemoteDevice.platform ? `${status.lastRemoteDevice.platform} · ` : ''}{status.lastRemoteDevice.name} · {new Date(status.lastRemoteDevice.lastSyncedAt || status.lastRemoteDevice.lastSeen).toLocaleString('zh-CN')}{' · ' + peerPullStatus(status.lastRemoteDevice)}</dd></div>}
          {(status.busy || status.phase === 'retrying') && <div><dt>同步进度</dt><dd>{status.action || ({ pulling: '正在拉取修改', merging: '正在合并修改', uploading: '正在上传结果' })[status.phase] || '正在同步'}{status.retryAt > 0 ? ` · 下次重试 ${new Date(status.retryAt).toLocaleTimeString('zh-CN')}` : ''}</dd></div>}
        </dl>
        {status.error && <Alert type='error' showIcon message={status.error} />}
        {status.warning && <Alert type='warning' showIcon message={status.warning} />}
        <SyncManagement manage={params => callVault('sync.manage', params)} status={status} onChanged={async () => onSnapshot(await sendUiMessage('GET_STATE'))} />
        <h4 className='webdav-section-title'>同步操作</h4>
        <div className='webdav-actions'>
          <Button type='primary' icon={<SyncOutlined />} loading={busy || status.busy} disabled={!status.enabled} onClick={() => run(async () => { const result = await callVault('sync.run'); setStatus(result); onSnapshot(await sendUiMessage('GET_STATE')); if (result.error) throw new Error(result.error); setNotice(syncOutcome(result, status)) })}>立即同步</Button>
          <Button disabled={busy || status.busy} onClick={showConflicts}>处理冲突 ({status.conflicts})</Button>
          <Button disabled={busy || status.busy} onClick={() => setEditing(true)}>更换 WebDAV 服务器</Button>
          <Button type={status.syncMode === 'bidirectional' ? 'primary' : 'default'} disabled={busy || status.busy || !status.enabled} onClick={() => run(async () => setStatus(await callVault('sync.setMode', {mode: 'bidirectional'})))}>双向同步</Button>
          <Button type={status.syncMode === 'pull-only' ? 'primary' : 'default'} disabled={busy || status.busy || !status.enabled} onClick={() => run(async () => setStatus(await callVault('sync.setMode', {mode: 'pull-only'})))}>只拉取</Button>
          <Button disabled={busy || status.busy || !status.enabled} onClick={() => run(async () => setStatus(await callVault('sync.setMode', {mode: status.syncMode === 'paused' ? 'bidirectional' : 'paused'})))}>{status.syncMode === 'paused' ? '恢复双向同步' : '暂停同步'}</Button>
        </div>
        <h4 className='webdav-section-title'>加密备份 / 恢复</h4>
        <ClientBackupActions call={callVault} onChanged={async () => { onSnapshot(await sendUiMessage('GET_STATE')); onClose() }} />
        {editing && (
          <ChangeWebdavDialog
            currentUrl={status.url}
            initialUsername={status.username}
            initialAllowHttp={/^http:\/\//i.test(status.url || '')}
            onClose={() => setEditing(false)}
            onSave={async params => {
              setStatus(await callVault('sync.configure', params))
              setError('')
              setNotice('已切换 WebDAV 连接')
              onSnapshot(await sendUiMessage('GET_STATE'))
            }}
          />
        )}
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
    </div>
  </Modal>
}
