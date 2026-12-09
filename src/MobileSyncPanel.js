import { peerPullStatus, syncOutcome } from '../public/save-status'
import React from 'react'
import { ChangeWebdavDialog } from './ChangeWebdavDialog'
import { SelfhostDialog, downloadSyncBackup } from './SelfhostDialog'
import SyncManagement from './SyncManagement'
import { Alert, Button, Checkbox, Input, Modal, QRCode, Radio, Switch } from 'antd'
import {
  ClockCircleOutlined,
  MobileOutlined,
  SyncOutlined
} from '@ant-design/icons'

export default function MobileSyncPanel ({ keyIV }) {
  const initialStatus = window.services.mobileSync.getStatus()
  const [url, setUrl] = React.useState(
    window.localStorage.getItem('mobile-sync-url') ||
    window.localStorage.getItem('webdavBackup.url') ||
    initialStatus.rememberedConnection?.url ||
    ''
  )
  const [username, setUsername] = React.useState(initialStatus.rememberedConnection?.username || '')
  const [password, setPassword] = React.useState('')
  const [allowHttp, setAllowHttp] = React.useState(Boolean(initialStatus.rememberedConnection?.allowHttp))
  const [status, setStatus] = React.useState(initialStatus)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [changeServerOpen, setChangeServerOpen] = React.useState(false)
  const [selfhostOpen, setSelfhostOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [conflicts, setConflicts] = React.useState([])
  const [unlockRequest, setUnlockRequest] = React.useState(null)
  const [masterPassword, setMasterPassword] = React.useState('')
  const [unlockError, setUnlockError] = React.useState('')
  const [pairing, setPairing] = React.useState(null)
  const [connectExistingOpen, setConnectExistingOpen] = React.useState(false)
  const [connectMode, setConnectMode] = React.useState('merge')
  const [connectPassword, setConnectPassword] = React.useState('')
  const [connectConfirmed, setConnectConfirmed] = React.useState(false)
  const [connectError, setConnectError] = React.useState('')
  React.useEffect(() => {
    if (!pairing) return
    const timer = setTimeout(() => setPairing(null), Math.max(0, pairing.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [pairing])
  React.useEffect(() => {
    const timer = setInterval(() => setStatus(window.services.mobileSync.getStatus()), 2000)
    return () => clearInterval(timer)
  }, [])
  const run = async action => {
    setBusy(true); setError('')
    try { await action(); setStatus(window.services.mobileSync.getStatus()) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const syncNow = async () => {
    const result = await window.services.mobileSync.sync()
    if (result.error) throw new Error(result.error)
    setNotice(syncOutcome(result, status))
  }
  const initializeSync = reset => run(async () => {
    await window.services.mobileSync.enable({ url, username, password, allowHttp, reset })
    window.localStorage.setItem('mobile-sync-url', url)
    setPassword('')
  })
  const enable = reset => {
    if (window.services.getVaultSessionStatus().unlocked) return initializeSync(reset)
    requestUnlock({ reset })
  }
  const requestUnlock = request => {
    setError('')
    setMasterPassword('')
    setUnlockError('')
    setUnlockRequest(request)
  }
  const cancelUnlock = () => {
    setUnlockRequest(null)
    setMasterPassword('')
    setUnlockError('')
  }
  const unlockAndInitialize = () => {
    if (!unlockRequest || busy) return
    try {
      window.services.unlockVaultSession(masterPassword)
    } catch (e) {
      setMasterPassword('')
      setUnlockError(e.message || '主密码验证失败')
      return
    }
    const { reset, pair, conflicts: show, sync, changeServer } = unlockRequest
    cancelUnlock()
    if (pair) return run(() => setPairing(window.services.mobileSync.pairing()))
    if (show) return showConflicts()
    if (sync) return run(syncNow)
    if (changeServer) return setChangeServerOpen(true)
    return initializeSync(reset)
  }
  const openChangeServer = () => {
    if (window.services.getVaultSessionStatus().unlocked) return setChangeServerOpen(true)
    requestUnlock({ changeServer: true })
  }
  const openConnectExisting = () => {
    const trimmed = url.trim()
    if (!trimmed) {
      setError('请先填写 WebDAV 目录')
      return
    }
    setError('')
    setConnectMode('merge')
    setConnectPassword('')
    setConnectConfirmed(false)
    setConnectError('')
    setConnectExistingOpen(true)
  }
  const submitConnectExisting = async () => {
    const mergeLocal = connectMode === 'merge'
    if (busy || !connectConfirmed || !connectPassword) return
    setBusy(true)
    setConnectError('')
    try {
      if (mergeLocal && !window.services.getVaultSessionStatus().unlocked) {
        try {
          window.services.unlockVaultSession(connectPassword)
        } catch (_) {
          throw new Error('本机主密码验证失败；若两端主密码不同，请改用「覆盖本机数据」')
        }
      }
      const result = await window.services.mobileSync.connectExisting({
        url: url.trim(),
        username,
        password,
        allowHttp,
        masterPassword: connectPassword,
        confirmed: true,
        mergeLocal
      })
      window.localStorage.setItem('mobile-sync-url', url.trim())
      setPassword('')
      setConnectPassword('')
      setConnectExistingOpen(false)
      setStatus(window.services.mobileSync.getStatus())
      if (mergeLocal) {
        setNotice(
          result?.conflicts > 0
            ? `已合并接入同步库，存在 ${result.conflicts} 项冲突待处理`
            : '已合并接入已有同步库'
        )
      } else if (!result?.credentialsChanged) {
        setNotice('已接入已有同步库')
      }
    } catch (e) {
      setConnectError(e.message || '接入已有同步库失败')
    } finally {
      setBusy(false)
    }
  }
  const showConflicts = () => {
    if (!window.services.getVaultSessionStatus().unlocked) return requestUnlock({ conflicts: true })
    try {
      const previous = window.services.mobileSync.getStatus().conflicts || 0
      const remaining = window.services.mobileSync.listConflicts()
      setStatus(window.services.mobileSync.getStatus())
      setError(''); setConflicts(remaining)
      setNotice(previous > remaining.length ? `已自动合并 ${previous - remaining.length} 条内容一致的冲突` : remaining.length ? '' : '当前没有待处理冲突')
    } catch (e) { setNotice(''); setError(e.message) }
  }
  const label = doc => {
    if (!doc) return '删除此记录'
    if (doc.name) return doc.name
    try { return window.services.decryptValue(keyIV, doc.title) || '未命名账号' } catch (_) { return '无法解密' }
  }
  const stable = value => {
    if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}'
    return JSON.stringify(value)
  }
  const resolve = (conflict, index, copyIndex = -1) => run(() => {
    window.services.mobileSync.resolveConflict({ id: conflict.id, index, copyIndex, fingerprint: stable(conflict.entries) })
    showConflicts()
  })
  return (
    <div className='setting-panel setting-mobile-sync-zone'>
      <div className='setting-panel-header'>
        <span className='setting-panel-icon setting-panel-icon-mobile' aria-hidden='true'>
          <MobileOutlined />
        </span>
        <div className='setting-panel-title'>多端密码库同步</div>
        <div className='setting-panel-header-actions'>
          <Button
            size='small'
            className='setting-selfhost-trigger-btn'
            disabled={busy || status.busy}
            onClick={() => setSelfhostOpen(true)}
          >
            {status.provider === 'selfhost' && !status.maintenanceRequired ? '重新登录自建服务器' : '使用自建服务器'}
          </Button>
          {(status.enabled || status.hasHistory) && (
            <SyncManagement
              manage={params => window.services.mobileSync.manage(params)}
              status={status}
              onChanged={() => setStatus(window.services.mobileSync.getStatus())}
            />
          )}
          <div className={'setting-edge-status ' + (status.enabled ? 'is-paired' : 'is-offline')}>
            <span className='setting-status-dot' aria-hidden='true' />
            {status.enabled ? '已启用' : '未启用'}
          </div>
        </div>
      </div>

      {selfhostOpen && <SelfhostDialog connection={status.maintenanceRequired ? null : status} onClose={() => setSelfhostOpen(false)} onSubmit={async params => {
        if (!window.services.getVaultSessionStatus().unlocked) window.services.unlockVaultSession(params.masterPassword)
        setStatus(await window.services.mobileSync.configureSelfhost(params)); setNotice('已连接自建服务器')
      }} onBackup={async master => {
        if (!window.services.getVaultSessionStatus().unlocked) window.services.unlockVaultSession(master)
        if (status.enabled) await window.services.mobileSync.sync()
        downloadSyncBackup(window.services.mobileSync.exportSelfhostBackup())
      }} />}

      {changeServerOpen && (
        <ChangeWebdavDialog
          currentUrl={status.url}
          initialAllowHttp={/^http:\/\//i.test(status.url || '')}
          onClose={() => setChangeServerOpen(false)}
          onSave={async params => {
            const next = await window.services.mobileSync.changeServer(params)
            window.localStorage.setItem('mobile-sync-url', params.url)
            setUrl(params.url)
            setStatus(next)
            setError('')
            setNotice('已切换 WebDAV 连接')
          }}
        />
      )}

      {!status.enabled ? (
        <>
          <div className='setting-field'>
            <label className='setting-field-label-block'>
              <span className='setting-field-label'>WebDAV 目录</span>
              <Input
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder='https://nas.example.com/dav/passwords/'
              />
            </label>
          </div>
          <div className='setting-cloud-row'>
            <div className='setting-field'>
              <label className='setting-field-label-block'>
                <span className='setting-field-label'>WebDAV 用户名</span>
                <Input
                  autoComplete='off'
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  placeholder='WebDAV 用户名'
                />
              </label>
            </div>
            <div className='setting-field'>
              <label className='setting-field-label-block'>
                <span className='setting-field-label'>WebDAV 密码</span>
                <Input.Password
                  autoComplete='off'
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder='WebDAV 密码'
                />
              </label>
            </div>
          </div>
          <div className='setting-sync-card setting-mobile-http-card'>
            <div>
              <div className='setting-sync-title'>允许局域网 HTTP</div>
            </div>
            <Switch checked={allowHttp} onChange={setAllowHttp} />
          </div>
          <div className='setting-cloud-actions'>
            <Button type='primary' loading={busy} onClick={() => enable(false)}>
              初始化手机同步
            </Button>
            <Button disabled={busy || status.busy} onClick={openConnectExisting}>
              接入已有同步库
            </Button>
            {status.hasHistory && !status.maintenanceRequired && (
              <Button disabled={busy || status.busy} onClick={openChangeServer}>
                更换 WebDAV 服务器
              </Button>
            )}
            <Button
              danger
              disabled={busy}
              onClick={() => Modal.confirm({
                title: '重新建立云端密码库？',
                content: '当前电脑密码库将成为新的同步起点，原有手机必须重新连接。请确认本地数据完整且已有备份。',
                okText: '确认重建',
                cancelText: '取消',
                okButtonProps: { danger: true },
                onOk: () => enable(true)
              })}
            >
              重新建立同步代次
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className='setting-mobile-status-card'>
            <div className='setting-mobile-status-item'>
              <span className='setting-mobile-status-label'>待上传变更</span>
              <span className='setting-mobile-status-val'>{status.pending} 项</span>
            </div>
            <div className='setting-mobile-status-item'>
              <span className='setting-mobile-status-label'>待处理冲突</span>
              <span className={'setting-mobile-status-val' + (status.conflicts > 0 ? ' is-warning' : '')}>
                {status.conflicts} 项
              </span>
            </div>
            <div className='setting-mobile-status-item setting-mobile-status-item-full'>
              <span className='setting-mobile-status-label'>同步目录</span>
              <span className='setting-mobile-status-sub setting-mobile-status-url'>{status.url || '未配置'}</span>
            </div>
            <div className='setting-mobile-status-item setting-mobile-status-item-full'>
              <span className='setting-mobile-status-label'>本机同步模式</span>
              <span className='setting-mobile-status-val'>{status.syncMode === 'paused' ? '已暂停' : status.syncMode === 'pull-only' ? '只拉取' : '双向同步'}</span>
            </div>
            <div className='setting-mobile-status-item setting-mobile-status-item-full'>
              <span className='setting-mobile-status-label'>最近同步</span>
              <span className='setting-mobile-status-sub'>
                {status.lastSuccess ? new Date(status.lastSuccess).toLocaleString('zh-CN') : '暂无记录'}
              </span>
            </div>
            <div className='setting-mobile-status-item setting-mobile-status-item-full'>
              <span className='setting-mobile-status-label'>同步协议 / 写入方式</span>
              <span className='setting-mobile-status-sub'>
                协议 {status.protocol || '—'} · {status.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}
              </span>
            </div>
            {status.lastRemoteDevice && (
              <div className='setting-mobile-status-item setting-mobile-status-item-full'>
                <span className='setting-mobile-status-label'>最近其他设备</span>
                <span className='setting-mobile-status-sub'>
                  {status.lastRemoteDevice.platform ? `${status.lastRemoteDevice.platform} · ` : ''}{status.lastRemoteDevice.name} · {new Date(status.lastRemoteDevice.lastSyncedAt || status.lastRemoteDevice.lastSeen).toLocaleString('zh-CN')}
                  {' · ' + peerPullStatus(status.lastRemoteDevice)}
                </span>
              </div>
            )}
            {(status.busy || status.phase === 'retrying') && (
              <div className='setting-mobile-status-item setting-mobile-status-item-full'>
                <span className='setting-mobile-status-label'>同步进度</span>
                <span className='setting-mobile-status-sub'>
                  {status.action || ({ pulling: '正在拉取修改', merging: '正在合并修改', uploading: '正在上传结果' })[status.phase] || '正在同步'}
                  {status.retryAt > 0 ? ` · 下次重试 ${new Date(status.retryAt).toLocaleTimeString('zh-CN')}` : ''}
                </span>
              </div>
            )}
          </div>
          <div className='setting-edge-actions'>
            {status.provider !== 'selfhost' && <Button disabled={busy || status.busy} onClick={() => {
              if (window.services.getVaultSessionStatus().unlocked) return run(() => setPairing(window.services.mobileSync.pairing()))
              requestUnlock({ pair: true })
            }}>扫码连接手机</Button>}
            <Button
              type='primary'
              loading={busy || status.busy}
              onClick={() => {
                if (!window.services.getVaultSessionStatus().unlocked) return requestUnlock({ sync: true })
                return run(syncNow)
              }}
            >
              立即同步
            </Button>
            <Button type={status.syncMode === 'bidirectional' ? 'primary' : 'default'} disabled={busy || status.busy} onClick={() => run(() => window.services.mobileSync.setMode('bidirectional'))}>双向同步</Button>
            <Button type={status.syncMode === 'pull-only' ? 'primary' : 'default'} disabled={busy || status.busy} onClick={() => run(() => window.services.mobileSync.setMode('pull-only'))}>只拉取</Button>
            <Button type={status.syncMode === 'paused' ? 'primary' : 'default'} disabled={busy || status.busy} onClick={() => run(() => window.services.mobileSync.setMode(status.syncMode === 'paused' ? 'bidirectional' : 'paused'))}>{status.syncMode === 'paused' ? '恢复双向同步' : '暂停同步'}</Button>
            <Button
              disabled={busy || status.busy}
              danger={status.conflicts > 0}
              onClick={showConflicts}
            >
              处理冲突{status.conflicts > 0 ? ` (${status.conflicts})` : ''}
            </Button>
            <Button disabled={busy || status.busy} onClick={openChangeServer}>
              更换 WebDAV 服务器
            </Button>
            <Button
              danger
              disabled={busy || status.busy}
              onClick={() => Modal.confirm({
                title: '停用双向同步？',
                content: '本地数据保留。修改主密码或恢复整库后，需要重新建立同步代次并让手机重新连接。',
                okText: '停用同步',
                cancelText: '取消',
                okButtonProps: { danger: true },
                onOk: () => run(() => window.services.mobileSync.disable())
              })}
            >
              停用同步
            </Button>
          </div>
        </>
      )}

      {(error || status.error) && (
        <div className='setting-mobile-alert'>
          <Alert type='error' showIcon message={error || status.error} />
        </div>
      )}
      {notice && !error && <div className='setting-mobile-alert'><Alert type='success' showIcon message={notice} /></div>}
      {status.warning && (
        <div className='setting-mobile-alert'>
          <Alert type='warning' showIcon message={status.warning} />
        </div>
      )}

      <Modal
        title={unlockRequest?.pair ? '验证主密码以生成配对码' : unlockRequest?.conflicts ? '验证主密码以处理冲突' : unlockRequest?.sync ? '验证主密码以同步' : unlockRequest?.changeServer ? '验证主密码以更换 WebDAV 服务器' : '验证主密码以初始化同步'}
        open={unlockRequest !== null}
        okText={unlockRequest?.pair || unlockRequest?.conflicts || unlockRequest?.sync || unlockRequest?.changeServer ? '验证并继续' : '验证并初始化'}
        cancelText='取消'
        onOk={unlockAndInitialize}
        onCancel={cancelUnlock}
        destroyOnHidden
      >
        <Input.Password
          aria-label='密码库主密码'
          autoComplete='off'
          value={masterPassword}
          onChange={e => setMasterPassword(e.target.value)}
          onPressEnter={unlockAndInitialize}
        />
        {unlockError && <Alert style={{ marginTop: 12 }} type='error' showIcon message={unlockError} />}
      </Modal>

      <Modal
        title='接入已有同步库'
        open={connectExistingOpen}
        okText={connectMode === 'merge' ? '验证并合并接入' : '验证并覆盖接入'}
        cancelText='取消'
        confirmLoading={busy}
        closable={!busy}
        maskClosable={!busy}
        okButtonProps={{ danger: connectMode === 'overwrite', disabled: !connectConfirmed || !connectPassword }}
        onOk={submitConnectExisting}
        onCancel={() => {
          if (busy) return
          setConnectExistingOpen(false)
          setConnectPassword('')
          setConnectError('')
        }}
        destroyOnHidden
      >
        <Radio.Group
          aria-label='接入方式'
          optionType='button'
          buttonStyle='solid'
          style={{ marginBottom: 12 }}
          value={connectMode}
          disabled={busy}
          onChange={e => {
            setConnectMode(e.target.value)
            setConnectConfirmed(false)
            if (connectError) setConnectError('')
          }}
          options={[
            { value: 'merge', label: '保留本机并合并' },
            { value: 'overwrite', label: '覆盖本机数据' }
          ]}
        />
        <Alert
          type={connectMode === 'merge' ? 'info' : 'warning'}
          showIcon
          style={{ marginBottom: 12 }}
          message={connectMode === 'merge'
            ? '保留本机现有数据并与云端密码库合并，拉取其他设备新增项；同条目冲突请在“处理冲突”中选择。'
            : '将从当前 WebDAV 目录拉取已有密码库并覆盖本机当前密码库与主密码配置。请确认本机未同步数据已备份或为空。'}
        />
        <div className='setting-field'>
          <label className='setting-field-label-block'>
            <span className='setting-field-label'>云端密码库主密码</span>
            <Input.Password
              aria-label='云端密码库主密码'
              autoComplete='current-password'
              value={connectPassword}
              onChange={e => {
                setConnectPassword(e.target.value)
                if (connectError) setConnectError('')
              }}
              onPressEnter={submitConnectExisting}
              placeholder='输入云端密码库的主密码'
            />
          </label>
        </div>
        <div style={{ marginTop: 12 }}>
          <Checkbox
            checked={connectConfirmed}
            disabled={busy}
            onChange={e => setConnectConfirmed(e.target.checked)}
          >
            {connectMode === 'merge'
              ? '我已确认将本机数据与云端同步库合并接入'
              : '我已确认使用云端密码库替换本机数据'}
          </Checkbox>
        </div>
        {connectError && <Alert style={{ marginTop: 12 }} type='error' showIcon message={connectError} />}
      </Modal>

      <Modal
        title={
          <span className='sync-pairing-modal-title'>
            <MobileOutlined className='sync-pairing-title-icon' />
            手机扫码连接
          </span>
        }
        className='sync-pairing-modal'
        width={380}
        centered
        open={!!pairing && status.enabled}
        onCancel={() => setPairing(null)}
        footer={null}
        destroyOnHidden
      >
        <div className='sync-pairing-body'>
          <div className='sync-pairing-qr-box'>
            {pairing && <QRCode value={pairing.code} size={240} errorLevel='L' />}
          </div>
          <div className='sync-pairing-expiry-pill'>
            <ClockCircleOutlined className='sync-pairing-expiry-icon' />
            <span className='sync-pairing-expiry'>有效至 {pairing && new Date(pairing.expiresAt).toLocaleTimeString('zh-CN')}</span>
          </div>
        </div>
      </Modal>

      <Modal
        title='选择保留的冲突版本'
        open={conflicts.length > 0}
        width={620}
        centered
        className='sync-conflicts-modal'
        footer={null}
        onCancel={() => setConflicts([])}
      >
        <div className='setting-conflicts-container'>
          {conflicts.map(conflict => (
            <div key={conflict.id} className='setting-conflict-card'>
              <div className='setting-conflict-header'>
                <strong className='setting-conflict-title'>{label(conflict.entries.find(e => e.doc)?.doc)}</strong>
                <span className='setting-conflict-id'>{conflict.id}</span>
              </div>
              <div className='setting-conflict-fields'>
                差异字段：{conflict.fields?.length ? conflict.fields.join('、') : '其他字段'}（密码与 TOTP 值不在此显示）
              </div>
              <div className='setting-conflict-versions'>
                {conflict.entries.map((entry, i) => (
                  <div key={i} className='setting-conflict-version'>
                    <div className='setting-conflict-version-header'>
                      <span className='setting-conflict-badge'>版本 {i + 1}</span>
                      <span className='setting-conflict-doc-title'>{label(entry.doc)}</span>
                    </div>
                    <div className='setting-conflict-details'>
                      {entry.doc?.username && (
                        <div className='setting-conflict-detail-row'>
                          <span className='setting-conflict-label'>用户名：</span>
                          <span>{window.services.decryptValue(keyIV, entry.doc.username)}</span>
                        </div>
                      )}
                      {entry.doc?.link && (
                        <div className='setting-conflict-detail-row'>
                          <span className='setting-conflict-label'>网址：</span>
                          <span>{window.services.decryptValue(keyIV, entry.doc.link)}</span>
                        </div>
                      )}
                      {entry.doc?.password && (
                        <div className='setting-conflict-detail-row'>
                          <span className='setting-conflict-label'>密码：</span>
                          <Input.Password size='small' readOnly value={window.services.decryptValue(keyIV, entry.doc.password)} />
                        </div>
                      )}
                      {entry.doc?.remark && (
                        <div className='setting-conflict-detail-row'>
                          <span className='setting-conflict-label'>备注：</span>
                          <span>{window.services.decryptValue(keyIV, entry.doc.remark)}</span>
                        </div>
                      )}
                    </div>
                    <div className='setting-conflict-actions'>
                      <Button size='small' type='primary' disabled={busy} onClick={() => resolve(conflict, i)}>
                        使用此版本
                      </Button>
                      {entry.doc && conflict.id.startsWith('account/') && conflict.entries.length === 2 && conflict.entries[1 - i].doc && (
                        <Button size='small' disabled={busy} onClick={() => resolve(conflict, 1 - i, i)}>
                          另存此版本并保留另一版
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  )
}
