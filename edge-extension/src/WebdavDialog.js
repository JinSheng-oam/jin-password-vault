import { peerPullStatus, syncOutcome } from '../../public/save-status'
import { ClientBackupActions } from '../../src/ClientBackupActions'
import { ChangeWebdavDialog } from '../../src/ChangeWebdavDialog'
import { SelfhostDialog, downloadSyncBackup } from '../../src/SelfhostDialog'
import { WebdavPresetBar } from '../../src/WebdavPresetBar'
import { ConflictVersionDetails } from '../../src/ConflictVersionDetails'
import { PasswordMaintenanceModal } from '../../src/PasswordMaintenanceModal'
import SyncManagement from '../../src/SyncManagement'
import React, { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Collapse, Input, Modal, Radio, Tag } from 'antd'
import { EyeInvisibleOutlined, EyeOutlined, KeyOutlined, SyncOutlined } from '@ant-design/icons'
import { callVault, sendUiMessage } from './ui-api'

export default function WebdavDialog ({ snapshot, onSnapshot, onClose }) {
  const independent = snapshot.vaultMode === 'standalone'
  const exists = snapshot.standaloneExists
  const [create, setCreate] = useState(true)
  const [enableWebdavOnCreate, setEnableWebdavOnCreate] = useState(false)
  const [status, setStatus] = useState(null)
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [masterPassword, setMasterPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflicts, setConflicts] = useState([])
  const [revealedConflicts, setRevealedConflicts] = useState({})
  const [takeoverPassword, setTakeoverPassword] = useState('')
  const [editing, setEditing] = useState(false)
  const [selfhostOpen, setSelfhostOpen] = useState(false)
  const [maintenanceOpen, setMaintenanceOpen] = useState(false)
  const [pairCode, setPairCode] = useState('')
  const unlocked = independent && snapshot.connection === 'unlocked'

  useEffect(() => {
    if (!unlocked) return
    let active = true
    const refresh = () =>
      callVault('sync.status')
        .then(next => {
          if (active) setStatus(next)
        })
        .catch(failure => {
          if (active) setError(failure.message)
        })
    refresh()
    const timer = setInterval(refresh, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [unlocked])

  const run = async action => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (failure) {
      setError(failure.message || '同步操作失败')
    } finally {
      setBusy(false)
    }
  }

  const submitStandaloneSetup = () =>
    run(async () => {
      if (create) {
        if (masterPassword.length < 8) throw new Error('新库主密码至少需要 8 个字符')
        if (masterPassword !== confirmPassword) throw new Error('两次主密码不一致')
      }
      if (!create || enableWebdavOnCreate) {
        const params = { url, username, password, masterPassword, allowHttp, create }
        setPassword('')
        setMasterPassword('')
        setConfirmPassword('')
        try {
          if (!independent) await sendUiMessage('USE_VAULT_MODE', { mode: 'standalone' })
          onSnapshot(await sendUiMessage('CONNECT_WEBDAV', params))
          onClose()
        } finally {
          params.password = ''
          params.masterPassword = ''
        }
        return
      }
      const secret = masterPassword
      setMasterPassword('')
      setConfirmPassword('')
      if (!independent) await sendUiMessage('USE_VAULT_MODE', { mode: 'standalone' })
      onSnapshot(await sendUiMessage('CREATE_LOCAL_VAULT', { masterPassword: secret }))
      onClose()
    })

  const switchMode = mode =>
    run(async () => {
      setEditing(false)
      onSnapshot(await sendUiMessage('USE_VAULT_MODE', { mode }))
      setStatus(null)
    })

  const pair = () =>
    run(async () => {
      if (independent) await sendUiMessage('USE_VAULT_MODE', { mode: 'utools' })
      onSnapshot(await sendUiMessage('PAIR', { code: pairCode.trim() }))
      setPairCode('')
      setNotice('已连接 uTools 本机密码库')
    })

  const refreshVault = () => run(async () => onSnapshot(await sendUiMessage('GET_STATE')))

  const disconnectExtension = () =>
    Modal.confirm({
      title: '断开当前扩展？',
      content: '只移除浏览器扩展与 uTools 本机库的配对，不会删除密码库数据。',
      okText: '断开配对',
      cancelText: '取消',
      onOk: () => run(async () => onSnapshot(await sendUiMessage('UNPAIR')))
    })

  const showConflicts = () => run(async () => {
    setRevealedConflicts({})
    setConflicts(await callVault('sync.conflicts'))
  })

  const toggleConflictDetails = (conflict) => {
    const cacheKey = `${conflict.id}:${conflict.fingerprint}`
    if (revealedConflicts[cacheKey]) {
      setRevealedConflicts(current => {
        const next = { ...current }
        delete next[cacheKey]
        return next
      })
      return
    }
    return run(async () => {
      const details = await callVault('sync.conflictDetails', {
        id: conflict.id,
        fingerprint: conflict.fingerprint
      })
      setRevealedConflicts(current => ({ ...current, [cacheKey]: details }))
    })
  }

  const submitTakeoverEpoch = () =>
    run(async () => {
      const submitted = takeoverPassword
      setTakeoverPassword('')
      const result = await callVault('sync.takeoverEpoch', { newPassword: submitted })
      setStatus(result.sync)
      setNotice('已使用新主密码接管当前同步目录')
      onSnapshot(await sendUiMessage('GET_STATE'))
    })

  const resolve = (conflict, index, copyIndex) =>
    Modal.confirm({
      title: copyIndex === undefined ? '保留此版本？' : '另存并保留两版？',
      content:
        copyIndex === undefined
          ? '该记录的其他冲突版本将不再作为当前版本。请先核对标题、用户名和修改时间。'
          : '所选版本另存为新账号，另一版保留原 ID。',
      okText: '保留此版本',
      cancelText: '取消',
      onOk: () =>
        run(async () => {
          setStatus(await callVault('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index, copyIndex }))
          setRevealedConflicts({})
          setConflicts(await callVault('sync.conflicts'))
          onSnapshot(await sendUiMessage('GET_STATE'))
        })
    })

  const connectionFields = (
    <>
      <label className='modal-field-label' htmlFor='dav-url'>WebDAV 目录</label>
      <WebdavPresetBar
        url={url}
        onSelect={preset => {
          setUrl(preset.url)
          setAllowHttp(Boolean(preset.allowHttp))
        }}
      />
      <Input id='dav-url' value={url} onChange={event => setUrl(event.target.value)} placeholder='https://nas.example.com/dav/passwords/' autoComplete='off' />
      <label className='modal-field-label' htmlFor='dav-user'>WebDAV 用户名</label>
      <Input id='dav-user' value={username} onChange={event => setUsername(event.target.value)} autoComplete='off' />
      <label className='modal-field-label' htmlFor='dav-password'>WebDAV 密码</label>
      <Input.Password id='dav-password' value={password} onChange={event => setPassword(event.target.value)} autoComplete='new-password' />
      <Checkbox className='webdav-http-option' checked={allowHttp} onChange={event => setAllowHttp(event.target.checked)}>允许受信任局域网 HTTP</Checkbox>
      {allowHttp && <Alert type='warning' showIcon message='HTTP 会以未加密连接传输 WebDAV 凭据，仅用于受信任内网。' />}
    </>
  )

  const utoolsBridgePanel = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {independent && (
        <Button size='small' disabled={busy} onClick={() => switchMode('utools')}>
          切换为 uTools 配套桥接模式
        </Button>
      )}
      {!independent && (
        <>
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
          ) : (
            <>
              {snapshot.connection === 'unlocked' && <Alert type='success' showIcon message='已连接本机 uTools 密码库。' />}
              {snapshot.connection === 'locked' && (
                <>
                  <Alert type='info' showIcon message='uTools 密码库已锁定，请先在 uTools 解锁后刷新。' />
                  <Button block onClick={onClose}>返回 uTools 解锁</Button>
                </>
              )}
              {snapshot.connection === 'offline' && <Alert type='warning' showIcon message={snapshot.error || 'uTools 本机桥接暂不可用，请确认 uTools 正在运行。'} />}
              <div className='webdav-actions'>
                <Button disabled={busy} onClick={refreshVault}>刷新连接</Button>
                <Button danger disabled={busy} onClick={disconnectExtension}>断开配对</Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )

  return (
    <Modal open centered className='webdav-modal' title='多端同步中心' footer={null} onCancel={busy ? undefined : onClose} closable={!busy} maskClosable={!busy} width={480}>
      <div className='webdav-dialog'>
        {error && <Alert type='error' showIcon message={error} />}
        {notice && <Alert type='success' showIcon message={notice} />}

        {independent && exists && !unlocked ? (
          <>
            <Alert type='info' showIcon message='独立密码库已锁定，请先解锁。' />
            <Button block onClick={onClose}>返回解锁</Button>
          </>
        ) : independent && exists && unlocked ? (
          !status ? (
            <p>正在读取同步状态…</p>
          ) : (
            <>
              <section className='webdav-group'>
                <div className='webdav-group-title'>同步状态</div>
                <div className='webdav-card'>
                  <dl className='webdav-status'>
                    <div><dt>同步目录</dt><dd>{status.url || '仅本地存储（可随时配置 WebDAV）'}</dd></div>
                    <div><dt>本机模式</dt><dd>{status.syncMode === 'paused' ? '已暂停' : status.syncMode === 'pull-only' ? '只拉取' : '双向同步'}</dd></div>
                    <div><dt>最近同步</dt><dd>{status.lastSuccess ? new Date(status.lastSuccess).toLocaleString('zh-CN') : '尚未同步'}</dd></div>
                    <div><dt>待上传 / 冲突</dt><dd>{status.pending} / {status.conflicts}</dd></div>
                    {status.lastRemoteDevice && <div><dt>最近其他设备</dt><dd>{status.lastRemoteDevice.platform ? `${status.lastRemoteDevice.platform} · ` : ''}{status.lastRemoteDevice.name} · {new Date(status.lastRemoteDevice.lastSyncedAt || status.lastRemoteDevice.lastSeen).toLocaleString('zh-CN')}{' · ' + peerPullStatus(status.lastRemoteDevice)}</dd></div>}
                    {(status.busy || status.phase === 'retrying') && <div><dt>同步进度</dt><dd>{status.action || ({ pulling: '正在拉取修改', merging: '正在合并修改', uploading: '正在上传结果' })[status.phase] || '正在同步'}{status.retryAt > 0 ? ` · 下次重试 ${new Date(status.retryAt).toLocaleTimeString('zh-CN')}` : ''}</dd></div>}
                  </dl>
                  <div className='webdav-card-footer'>
                    <Radio.Group
                      className='webdav-sync-mode-group'
                      optionType='button'
                      size='small'
                      disabled={busy || status.busy || !status.enabled}
                      value={status.syncMode || 'bidirectional'}
                      onChange={event => run(async () => setStatus(await callVault('sync.setMode', { mode: event.target.value })))}
                      options={[
                        { label: '双向同步', value: 'bidirectional' },
                        { label: '只拉取', value: 'pull-only' },
                        { label: '暂停同步', value: 'paused' }
                      ]}
                    />
                    <Button
                      type='primary'
                      block
                      icon={<SyncOutlined />}
                      loading={busy || status.busy}
                      disabled={!status.enabled}
                      onClick={() => run(async () => { const result = await callVault('sync.run'); setStatus(result); onSnapshot(await sendUiMessage('GET_STATE')); if (result.error) throw new Error(result.error); setNotice(syncOutcome(result, status)) })}
                    >
                      立即同步
                    </Button>
                  </div>
                  <Collapse
                    ghost
                    size='small'
                    className='webdav-inline-collapse'
                    defaultActiveKey={status.error || status.warning ? ['diagnostics'] : []}
                    items={[
                      {
                        key: 'diagnostics',
                        label: '连接诊断详情',
                        children: (
                          <dl className='webdav-status is-nested'>
                            <div><dt>协议 / 写入方式</dt><dd>{status.protocol || '—'} · {status.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}</dd></div>
                            {status.error && <div><dt>最近错误</dt><dd>{status.error}</dd></div>}
                          </dl>
                        )
                      }
                    ]}
                  />
                </div>
              </section>

              {status.error && <Alert type='error' showIcon message={status.error} />}
              {status.warning && <Alert type='warning' showIcon message={status.warning} />}
              {status.epochTakeoverRequired && (
                <div className='webdav-card is-padded'>
                  <Alert
                    type='warning'
                    showIcon
                    message='云端密码库已更换主密码与同步代次，请输入新主密码接管。'
                  />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <Input.Password
                      aria-label='新主密码接管'
                      placeholder='输入新的密码库主密码'
                      value={takeoverPassword}
                      onChange={event => setTakeoverPassword(event.target.value)}
                    />
                    <Button type='primary' loading={busy} disabled={!takeoverPassword} onClick={submitTakeoverEpoch}>
                      接管当前目录
                    </Button>
                  </div>
                </div>
              )}

              <section className='webdav-group'>
                <div className='webdav-group-title'>同步操作</div>
                <div className='webdav-card is-padded'>
                  <div className='webdav-btn-grid'>
                    {status.provider !== 'selfhost' && (
                      <Button disabled={busy || status.busy} onClick={() => setEditing(true)}>
                        {status.enabled ? '更换 WebDAV 服务器' : '配置 WebDAV 同步'}
                      </Button>
                    )}
                    <Button disabled={busy || status.busy} onClick={() => setSelfhostOpen(true)}>
                      {status.provider === 'selfhost' ? '重新登录自建服务器' : '使用自建服务器'}
                    </Button>
                    <Button danger={status.conflicts > 0} disabled={busy || status.busy} onClick={showConflicts}>
                      处理冲突 ({status.conflicts})
                    </Button>
                    <Button icon={<KeyOutlined />} disabled={busy || status.busy} onClick={() => setMaintenanceOpen(true)}>
                      更换主密码
                    </Button>
                  </div>
                  <div className='webdav-management-row'>
                    <SyncManagement manage={params => callVault('sync.manage', params)} status={status} onChanged={async () => onSnapshot(await sendUiMessage('GET_STATE'))} />
                  </div>
                </div>
              </section>

              <section className='webdav-group'>
                <div className='webdav-group-title'>加密备份 / 恢复</div>
                <div className='webdav-card is-padded webdav-backup-card'>
                  <ClientBackupActions call={callVault} onChanged={async () => { onSnapshot(await sendUiMessage('GET_STATE')); onClose() }} />
                </div>
              </section>
              {editing && (
                <ChangeWebdavDialog
                  currentUrl={status.url}
                  initialUsername={status.username}
                  initialAllowHttp={/^http:\/\//i.test(status.url || '')}
                  onClose={() => setEditing(false)}
                  onSave={async params => {
                    setStatus(await callVault('sync.configure', params))
                    setError('')
                    setNotice('已更新 WebDAV 连接')
                    onSnapshot(await sendUiMessage('GET_STATE'))
                  }}
                />
              )}
              {maintenanceOpen && (
                <PasswordMaintenanceModal
                  open={maintenanceOpen}
                  onClose={() => setMaintenanceOpen(false)}
                  call={callVault}
                  status={status}
                  onDone={async () => {
                    onSnapshot(await sendUiMessage('GET_STATE'))
                    onClose()
                  }}
                />
              )}
              {conflicts.map(conflict => {
                const detailKey = `${conflict.id}:${conflict.fingerprint}`
                const revealed = revealedConflicts[detailKey]
                return (
                  <section className='webdav-conflict' key={conflict.id}>
                    <div className='webdav-conflict-head'>
                      <Tag color={conflict.id.startsWith('group/') ? 'purple' : 'blue'}>
                        {conflict.id.startsWith('group/') ? '分组冲突' : '账号冲突'}
                      </Tag>
                      <span className='webdav-conflict-diff'>
                        差异：{(conflict.fields || []).join('、') || '其他字段'}
                      </span>
                      <Button
                        size='small'
                        type='link'
                        icon={revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                        disabled={busy}
                        onClick={() => toggleConflictDetails(conflict)}
                      >
                        {revealed ? '隐藏明文差异' : '查看明文差异'}
                      </Button>
                    </div>
                    {revealed && <ConflictVersionDetails details={revealed} />}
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
                )
              })}
            </>
          )
        ) : (
          <>
            {!independent && (
              <Button size='small' style={{ marginBottom: 8 }} disabled={busy} onClick={() => switchMode('standalone')}>
                返回独立模式（本地库 / WebDAV 同步）
              </Button>
            )}
            <Radio.Group
              value={create}
              onChange={event => setCreate(event.target.value)}
              options={[
                { label: '创建新密码库', value: true },
                { label: '连接已有 WebDAV 库', value: false }
              ]}
            />
            <Button type='link' disabled={busy} onClick={() => setSelfhostOpen(true)}>使用自建服务器</Button>
            <label className='modal-field-label' htmlFor='dav-master'>密码库主密码</label>
            <Input.Password id='dav-master' value={masterPassword} onChange={event => setMasterPassword(event.target.value)} autoComplete={create ? 'new-password' : 'current-password'} />
            {create && (
              <>
                <label className='modal-field-label' htmlFor='dav-confirm'>再次输入主密码</label>
                <Input.Password id='dav-confirm' value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete='new-password' />
                <Checkbox className='webdav-http-option' checked={enableWebdavOnCreate} onChange={event => setEnableWebdavOnCreate(event.target.checked)}>
                  同时配置 WebDAV 云同步
                </Checkbox>
              </>
            )}
            {(!create || enableWebdavOnCreate) && connectionFields}
            <Button
              type='primary'
              loading={busy}
              block
              onClick={submitStandaloneSetup}
              disabled={!masterPassword || ((!create || enableWebdavOnCreate) && !url.trim())}
            >
              {create ? (enableWebdavOnCreate ? '创建并启用独立同步' : '创建本地离线密码库') : '连接并启用独立同步'}
            </Button>
          </>
        )}

        {selfhostOpen && <SelfhostDialog setup={!exists} connection={status} onClose={() => setSelfhostOpen(false)} onSubmit={async params => {
          if (exists) {
            setStatus(await callVault('sync.configure', params))
            onSnapshot(await sendUiMessage('GET_STATE'))
          } else {
            if (!independent) await sendUiMessage('USE_VAULT_MODE', { mode: 'standalone' })
            onSnapshot(await sendUiMessage('CONNECT_WEBDAV', params)); onClose()
          }
        }} onBackup={async () => {
          if (status?.enabled) await callVault('sync.run')
          downloadSyncBackup(await callVault('backup.exportEncrypted'))
        }} />}

        <div className='webdav-card webdav-advanced-card'>
          <Collapse
            ghost
            size='small'
            defaultActiveKey={!independent ? ['utools'] : []}
            items={[
              {
                key: 'utools',
                label: '其他连接方式 / 高级（uTools 本机配套）',
                children: utoolsBridgePanel
              }
            ]}
          />
        </div>
      </div>
    </Modal>
  )
}
