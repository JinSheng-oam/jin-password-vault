import React, { useState } from 'react'
import { Alert, Badge, Button, Checkbox, Empty, Input, Modal, Space, Tabs, Tag, Tooltip } from 'antd'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudSyncOutlined,
  DeleteOutlined,
  DownloadOutlined,
  ExclamationCircleOutlined,
  HistoryOutlined,
  LaptopOutlined,
  ReloadOutlined,
  RestOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  UndoOutlined,
  UploadOutlined
} from '@ant-design/icons'
import { selectTextFile } from './ClientBackupActions'

const formatDeviceTime = value => value ? new Date(value).toLocaleString() : '暂无记录'

export default function SyncManagement ({ manage, status = {}, onChanged = () => {} }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [preview, setPreview] = useState(null)
  const [selected, setSelected] = useState([])
  const [names, setNames] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [masterPassword, setMasterPassword] = useState('')
  const [unlockError, setUnlockError] = useState('')
  const [upgradeBackup, setUpgradeBackup] = useState(false)
  const [upgradeDevices, setUpgradeDevices] = useState(false)
  const upgradeBlocked = Boolean(status.pending || status.conflicts || status.busy)

  const run = async action => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure.message || '同步维护失败')
    } finally {
      setBusy(false)
    }
  }

  const refresh = async () => {
    setData(await manage({ action: 'status' }))
    await onChanged()
  }

  const isSessionUnlocked = () => {
    if (window.services?.getVaultSessionStatus) {
      return Boolean(window.services.getVaultSessionStatus()?.unlocked)
    }
    return true
  }

  const handleOpen = () => {
    setOpen(true)
    setUpgradeBackup(false)
    setUpgradeDevices(false)
    setMasterPassword('')
    setUnlockError('')
    if (isSessionUnlocked()) {
      run(refresh)
    } else {
      setError('密码库已锁定')
    }
  }

  const handleUnlock = async () => {
    if (!masterPassword.trim() || busy) return
    try {
      if (window.services?.unlockVaultSession) {
        window.services.unlockVaultSession(masterPassword)
      } else if (typeof manage === 'function') {
        await manage({ action: 'unlock', password: masterPassword })
      }
      setMasterPassword('')
      setUnlockError('')
      setError('')
      await run(refresh)
    } catch (e) {
      setUnlockError(e.message || '主密码验证失败')
    }
  }

  const previewPage = (id, offset = 0) =>
    run(async () => {
      const result = await manage({ action: 'preview', snapshotId: id, offset })
      setData(current => ({ ...current, revision: result.revision }))
      setPreview({ ...result, id })
      setSelected([])
    })

  const change = (params, title, content, okText = '确认') =>
    Modal.confirm({
      title,
      content,
      centered: true,
      okText,
      cancelText: '取消',
      onOk: () =>
        run(async () => {
          await manage({ ...params, revision: data.revision, confirmed: true })
          setPreview(null)
          setSelected([])
          await refresh()
        })
    })

  const handleSelectAllCurrentPage = () => {
    if (!preview?.items?.length) return
    const pageIds = preview.items.map(item => item.id)
    const allSelected = pageIds.every(id => selected.includes(id))
    if (allSelected) {
      setSelected(selected.filter(id => !pageIds.includes(id)))
    } else {
      setSelected(Array.from(new Set([...selected, ...pageIds])))
    }
  }

  // 状态胶囊配置
  const renderStatusBadge = () => {
    if (status.busy) {
      const progress = {
        pulling: '正在拉取修改',
        merging: '正在合并修改',
        uploading: '正在上传结果'
      }[status.phase] || '正在同步'
      return (
        <span className='sync-status-capsule is-busy'>
          <SyncOutlined spin /> {progress}
        </span>
      )
    }
    if (status.phase === 'retrying') {
      return (
        <span className='sync-status-capsule is-warning'>
          <ClockCircleOutlined /> 等待自动重试
        </span>
      )
    }
    if (status.phase === 'attention') {
      return (
        <span className='sync-status-capsule is-danger'>
          <ExclamationCircleOutlined /> 需要处理
        </span>
      )
    }
    if (status.enabled) {
      return (
        <span className='sync-status-capsule is-success'>
          <CheckCircleOutlined /> 已启用同步
        </span>
      )
    }
    return (
      <span className='sync-status-capsule is-muted'>
        同步未启用
      </span>
    )
  }

  return (
    <div className='sync-tool-item'>
      <Button
        className='sync-mgmt-trigger-btn'
        icon={<CloudSyncOutlined />}
        onClick={handleOpen}
      >
        同步与恢复管理
      </Button>

      <Modal
        open={open}
        centered
        wrapClassName='sync-mgmt-modal-wrap'
        title={
          <div className='sync-mgmt-modal-title'>
            <CloudSyncOutlined className='sync-mgmt-title-icon' />
            <span>同步与恢复管理</span>
          </div>
        }
        width='min(720px, calc(100vw - 32px))'
        footer={null}
        onCancel={() => {
          if (!busy) {
            setOpen(false)
            setData(null)
            setPreview(null)
            setSelected([])
            setNames({})
            setError('')
            setMasterPassword('')
            setUnlockError('')
          }
        }}
        destroyOnClose
        maskClosable={!busy}
        className='sync-mgmt-modal'
      >
        <div className='sync-mgmt-content-scroll'>
          {error && error !== '密码库已锁定' && (
            <Alert type='error' message={error} showIcon className='sync-mgmt-alert' />
          )}

          {error === '密码库已锁定' && (
            <div className='sync-mgmt-unlock-card'>
              <div className='sync-mgmt-unlock-header'>
                <SafetyCertificateOutlined className='sync-mgmt-unlock-icon' />
                <div className='sync-mgmt-unlock-info'>
                  <div className='sync-mgmt-unlock-title'>密码库已锁定</div>
                  <div className='sync-mgmt-unlock-desc'>
                    查看同步指标、本机恢复快照及管理加密备份需要验证主密码以建立安全会话。
                  </div>
                </div>
              </div>
              <div className='sync-mgmt-unlock-form'>
                <Input.Password
                  placeholder='输入主密码以解锁'
                  value={masterPassword}
                  onChange={e => {
                    setMasterPassword(e.target.value)
                    setUnlockError('')
                  }}
                  onPressEnter={handleUnlock}
                  className='sync-mgmt-unlock-input'
                  autoFocus
                />
                <Button
                  type='primary'
                  loading={busy}
                  disabled={!masterPassword.trim()}
                  onClick={handleUnlock}
                  className='sync-mgmt-unlock-btn'
                >
                  验证并解锁
                </Button>
              </div>
              {unlockError && (
                <div className='sync-mgmt-unlock-error'>
                  <ExclamationCircleOutlined /> {unlockError}
                </div>
              )}
            </div>
          )}

          {/* 顶部运行状态栏 */}
          <div className='sync-mgmt-status-bar' aria-live='polite'>
            <div className='sync-mgmt-status-info'>
              <div className='sync-mgmt-status-heading'>
                {renderStatusBadge()}
                {Boolean(status.lastCheck) && (
                  <span className='sync-mgmt-status-meta'>
                    最近校验：{new Date(status.lastCheck).toLocaleTimeString()}
                  </span>
                )}
                {Boolean(status.retryAt) && (
                  <span className='sync-mgmt-status-meta is-warning'>
                    重试时间：{new Date(status.retryAt).toLocaleTimeString()}
                  </span>
                )}
              </div>
              {status.action && (
                <div className='sync-mgmt-status-action'>
                  {status.busy ? <SyncOutlined spin /> : <ExclamationCircleOutlined />} {status.action}
                </div>
              )}
            </div>
            <Button
              icon={<ReloadOutlined />}
              loading={busy}
              onClick={() => {
                if (isSessionUnlocked()) {
                  run(refresh)
                } else {
                  setError('密码库已锁定')
                }
              }}
              className='sync-mgmt-refresh-btn'
            >
              刷新维护状态
            </Button>
          </div>

          {/* 备份与预检快捷栏 */}
          <div className='sync-mgmt-actions-bar'>
            <Button
              icon={<DownloadOutlined />}
              disabled={busy || !data}
              onClick={() =>
                run(async () => {
                  const file = await manage({ action: 'export' })
                  const url = URL.createObjectURL(new Blob([file.content], { type: 'application/json' }))
                  const anchor = document.createElement('a')
                  anchor.href = url
                  anchor.download = file.fileName
                  anchor.click()
                  setTimeout(() => URL.revokeObjectURL(url), 1000)
                })
              }
            >
              导出同步加密备份
            </Button>
            <Button
              icon={<UploadOutlined />}
              disabled={busy || !data}
              onClick={() =>
                run(async () => {
                  const text = await selectTextFile()
                  if (!text) return
                  const envelope = JSON.parse(text)
                  const result = await manage({ action: 'file.preview', envelope })
                  Modal.confirm({
                    title: '合并此加密备份？',
                    content: `备份包含 ${result.accounts} 条账号。先合并到本机；启用双向同步时，合并结果可上传并被其他设备拉取。当前修改会保留，冲突需处理。`,
                    centered: true,
                    okText: '确认合并',
                    cancelText: '取消',
                    onOk: () =>
                      run(async () => {
                        await manage({ action: 'file.import', envelope, revision: result.revision, confirmed: true })
                        await refresh()
                      })
                  })
                })
              }
            >
              从加密备份合并
            </Button>
          </div>

          {data && (
            <>
              {/* 指标卡片栅格 */}
              <div className='sync-mgmt-stats-grid'>
                <div className='sync-mgmt-stat-card'>
                  <span className='sync-mgmt-stat-label'>同步协议</span>
                  <div className='sync-mgmt-stat-val'>
                    <Tag color={data.protocol >= 2 ? 'blue' : 'default'} style={{ margin: 0 }}>
                      协议 {data.protocol}
                    </Tag>
                  </div>
                </div>
                <div className='sync-mgmt-stat-card'>
                  <span className='sync-mgmt-stat-label'>登录条目</span>
                  <span className='sync-mgmt-stat-val'>{data.accounts}</span>
                </div>
                <div className='sync-mgmt-stat-card'>
                  <span className='sync-mgmt-stat-label'>删除标记</span>
                  <span className='sync-mgmt-stat-val'>{data.tombstones}</span>
                </div>
                <div className={`sync-mgmt-stat-card ${data.bytes > 4 * 1024 * 1024 ? 'is-warning' : ''}`}>
                  <span className='sync-mgmt-stat-label'>状态密文体积</span>
                  <span className='sync-mgmt-stat-val'>约 {(data.bytes / 1024).toFixed(0)} KiB</span>
                </div>
              </div>

              {data.bytes > 4 * 1024 * 1024 && (
                <Alert
                  type='warning'
                  showIcon
                  message='状态文件正在增大。先导出加密备份，再维护同步代次；请勿直接删除删除标记。'
                  className='sync-mgmt-alert'
                />
              )}

              {data.protocol < 3 && (
                <div className='sync-mgmt-upgrade-card'>
                  <div className='sync-mgmt-upgrade-info'>
                    <div className='sync-mgmt-upgrade-title'>
                      <SafetyCertificateOutlined /> 推荐升级到协议 3
                    </div>
                    <div className='sync-mgmt-upgrade-desc'>
                      升级作用于共享密码库，旧客户端将无法读写。这里无法确认其他设备的版本。
                    </div>
                    <div><Checkbox checked={upgradeBackup} onChange={event => setUpgradeBackup(event.target.checked)}>已导出最新加密备份</Checkbox></div>
                    <div><Checkbox checked={upgradeDevices} onChange={event => setUpgradeDevices(event.target.checked)}>已核对并更新所有仍在使用的设备</Checkbox></div>
                    <div className='sync-mgmt-upgrade-desc' role='status'>
                      {upgradeBlocked ? '请先完成同步并处理待上传修改与冲突。' : ''}
                    </div>
                  </div>
                  <Button
                    type='primary'
                    disabled={busy || upgradeBlocked || !upgradeBackup || !upgradeDevices}
                    onClick={() =>
                      change(
                        { action: 'upgrade', protocol: 3 },
                        '升级此同步库？',
                        '我已导出加密备份并更新所有设备。升级后旧版本将无法连接；待上传修改与冲突须先处理。'
                      )
                    }
                  >
                    升级同步协议
                  </Button>
                </div>
              )}

              {/* 选项卡划分板块 */}
              <Tabs
                defaultActiveKey='snapshots'
                className='sync-mgmt-tabs'
                size='small'
                items={[
                  {
                    key: 'snapshots',
                    label: (
                      <span>
                        <HistoryOutlined /> 本机快照{' '}
                        <Tag style={{ marginLeft: 4 }} color={data.snapshots?.length ? 'blue' : 'default'}>
                          {data.snapshots?.length || 0}
                        </Tag>
                      </span>
                    ),
                    children: (
                      <div className='sync-mgmt-tab-pane'>
                        <p className='sync-mgmt-section-desc'>
                          自动保留最近 12 份、总计约 8 MiB；只在本机保存，设备丢失不能依赖本机快照恢复。
                        </p>

                        {!data.snapshots.length ? (
                          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无快照' />
                        ) : (
                          <div className='sync-mgmt-list'>
                            {data.snapshots.map(row => (
                              <div key={row.id} className='sync-mgmt-list-item'>
                                <div className='sync-mgmt-item-meta'>
                                  <span className='sync-mgmt-item-time'>
                                    <ClockCircleOutlined style={{ marginRight: 4 }} />
                                    {new Date(row.createdAt).toLocaleString()}
                                  </span>
                                  <Tag color='cyan'>{row.accounts} 条记录</Tag>
                                  <Tag>{row.reason}</Tag>
                                </div>
                                <Button
                                  size='small'
                                  disabled={busy}
                                  onClick={() => previewPage(row.id)}
                                >
                                  预览恢复
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* 预览恢复控制面板 */}
                        {preview && (
                          <div className='sync-mgmt-preview-panel'>
                            <div className='sync-mgmt-preview-header'>
                              <span className='sync-mgmt-preview-tip'>
                                选择需要恢复的记录；按原 ID 写入新版本，其他记录保留。每次最多恢复 1000 条。
                              </span>
                              <div className='sync-mgmt-preview-nav'>
                                <Button
                                  size='small'
                                  disabled={busy || !(preview.offset > 0)}
                                  onClick={() => previewPage(preview.id, preview.offset - 1000)}
                                >
                                  上一页
                                </Button>
                                <span className='sync-mgmt-preview-pager'>
                                  {(preview.offset || 0) + 1}–{(preview.offset || 0) + preview.items.length} /{' '}
                                  {preview.total ?? preview.items.length}
                                </span>
                                <Button
                                  size='small'
                                  disabled={busy || !((preview.offset || 0) + preview.items.length < preview.total)}
                                  onClick={() => previewPage(preview.id, (preview.offset || 0) + 1000)}
                                >
                                  下一页
                                </Button>
                                <Button
                                  size='small'
                                  type='dashed'
                                  disabled={busy || !preview.items.length}
                                  onClick={handleSelectAllCurrentPage}
                                >
                                  {preview.items.length > 0 && preview.items.every(item => selected.includes(item.id))
                                    ? '取消全选'
                                    : '全选本页'}
                                </Button>
                              </div>
                            </div>

                            <div className='sync-mgmt-checkbox-container'>
                              <Checkbox.Group
                                value={selected}
                                onChange={setSelected}
                                className='sync-mgmt-checkbox-group'
                                options={preview.items.map(row => ({
                                  label: `${row.title || '未命名'} · ${row.type}`,
                                  value: row.id
                                }))}
                              />
                            </div>

                            <div className='sync-mgmt-preview-footer'>
                              <span className='sync-mgmt-selected-count'>
                                已选 <Tag color='blue'>{selected.length}</Tag> 条
                              </span>
                              <Button
                                type='primary'
                                disabled={busy || !selected.length}
                                onClick={() =>
                                  change(
                                    { action: 'restore', snapshotId: preview.id, ids: selected },
                                    `恢复选中的 ${selected.length} 条记录？`,
                                    '选中的记录会在本机写入快照版本；启用双向同步时，新版本可传播到其他设备。其他记录保留，冲突记录需先处理。'
                                  )
                                }
                              >
                                确认选择性恢复
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  },
                  {
                    key: 'recovery',
                    label: (
                      <span>
                        <RestOutlined /> 跨端回收{' '}
                        <Tag style={{ marginLeft: 4 }} color={data.recovery?.length ? 'orange' : 'default'}>
                          {data.recovery?.length || 0}
                        </Tag>
                      </span>
                    ),
                    children: (
                      <div className='sync-mgmt-tab-pane'>
                        <p className='sync-mgmt-section-desc'>
                          {data.protocol === 1
                            ? '当前协议仅同步删除标记。Windows 原有完整回收站仍只保存在本机。'
                            : '仅协议升级后的删除会生成跨端回收记录。永久删除也会同步，请先备份。'}
                          <br />
                          每次展示最多 100 条回收记录；处理后刷新继续。
                        </p>

                        {!data.recovery.length ? (
                          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无跨端回收记录' />
                        ) : (
                          <div className='sync-mgmt-list'>
                            {data.recovery.map(row => (
                              <div key={row.id} className='sync-mgmt-list-item'>
                                <div className='sync-mgmt-item-meta'>
                                  <span className='sync-mgmt-item-title'>{row.title || row.sourceId}</span>
                                  <Tag>{row.type}</Tag>
                                  <span className='sync-mgmt-item-time'>
                                    <ClockCircleOutlined style={{ marginRight: 4 }} />
                                    {new Date(row.deletedAt).toLocaleString()}
                                  </span>
                                </div>
                                <Space>
                                  <Button
                                    size='small'
                                    disabled={busy}
                                    icon={<UndoOutlined />}
                                    onClick={() =>
                                      change(
                                        { action: 'recovery.restore', id: row.id },
                                        '恢复此记录？',
                                        '将恢复 1 条记录。双向同步开启时，其他设备可收到恢复结果。已有记录不会被覆盖；原分组缺失时请先恢复分组。'
                                      )
                                    }
                                  >
                                    恢复
                                  </Button>
                                  <Button
                                    size='small'
                                    danger
                                    disabled={busy}
                                    icon={<DeleteOutlined />}
                                    onClick={() =>
                                      change(
                                        { action: 'recovery.purge', id: row.id },
                                        '永久删除此回收记录？',
                                        '永久删除会同步到其他设备；仅已有快照或备份可能保留副本。'
                                      )
                                    }
                                  >
                                    永久删除
                                  </Button>
                                </Space>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  },
                  {
                    key: 'devices',
                    label: (
                      <span>
                        <LaptopOutlined /> 设备记录{' '}
                        <Tag style={{ marginLeft: 4 }} color={data.devices?.length ? 'green' : 'default'}>
                          {data.devices?.length || 0}
                        </Tag>
                      </span>
                    ),
                    children: (
                      <div className='sync-mgmt-tab-pane'>
                        <Alert
                          type={data.protocol < 3 ? 'warning' : 'info'}
                          showIcon
                          message={data.protocol < 3
                            ? '退役和删除保护需要协议 3。请先更新所有客户端，再升级同步库。'
                            : '设备下次同步时会被阻止；只能由其他活动设备重新启用。'}
                          description={data.protocol < 3
                            ? '协议升级后，旧版本客户端将无法连接。'
                            : '已退役或超过 30 天未同步的设备可删除。删除后，其他旧版客户端需先更新才能同步；记录会保留阻止旧设备回连的标记。'}
                          className='sync-mgmt-alert'
                          style={{ marginBottom: 8 }}
                        />

                        {!data.devices.length ? (
                          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无设备记录' />
                        ) : (
                          <div className='sync-mgmt-list'>
                            {data.devices.map(row => (
                              <div
                                key={row._id}
                                className={`sync-mgmt-device-item ${row.retired ? 'is-retired' : ''} ${row.current && !row.retired ? 'is-current' : ''} ${row.status === 'inactive' ? 'is-inactive' : ''}`}
                              >
                                <div className='sync-mgmt-device-info'>
                                  <div className='sync-mgmt-device-primary'>
                                    <Input
                                      aria-label='设备名称'
                                      maxLength={80}
                                      value={names[row._id] ?? row.name}
                                      onChange={event => setNames({ ...names, [row._id]: event.target.value })}
                                      className='sync-mgmt-device-input'
                                      placeholder='设备名称'
                                    />
                                    <Tag color={row.platform ? 'blue' : 'default'}>{row.platform || '未标注'}</Tag>
                                    <Tag color={row.retired ? 'default' : row.current ? 'processing' : row.status === 'inactive' ? 'warning' : 'success'}>
                                      {row.retired ? '已退役' : row.current ? '本机' : row.status === 'inactive' ? '30天以上未同步' : '30天内有同步'}
                                    </Tag>
                                    {row.conflicted && <Tag color='warning'>并发记录 · {row.versions} 个版本</Tag>}
                                  </div>
                                  <div className='sync-mgmt-device-meta'>
                                    <span>编号 · {row.deviceSuffix} · 最近同步 · {formatDeviceTime(row.lastSyncedAt || row.lastSeen)}</span>
                                  </div>
                                </div>
                                <Space wrap className='sync-mgmt-device-actions'>
                                  <Button
                                    size='small'
                                    disabled={busy}
                                    onClick={() => {
                                      const newName = names[row._id] ?? row.name
                                      change(
                                        { action: 'device.rename', id: row._id, name: newName },
                                        '保存设备名称',
                                        `确定将当前设备名称修改为「${newName}」吗？`
                                      )
                                    }}
                                  >
                                    保存名称
                                  </Button>
                                  {!row.current && (
                                    <Button
                                      size='small'
                                      icon={row.retired ? <UndoOutlined /> : <SafetyCertificateOutlined />}
                                      disabled={busy || data.protocol < 3}
                                      onClick={() =>
                                        change(
                                          { action: row.retired ? 'device.reactivate' : 'device.retire', id: row._id },
                                          row.retired ? '重新启用此设备？' : '退役此设备？',
                                          row.retired
                                            ? '允许此设备下次连接时恢复同步。操作须由另一台活动设备发起。'
                                            : '设备下次同步时会被阻止；只能由其他活动设备重新启用。不会擦除本地数据或撤销 WebDAV 凭据。',
                                          row.retired ? '重新启用' : '退役设备'
                                        )
                                      }
                                    >
                                      {row.retired ? '重新启用' : '退役设备'}
                                    </Button>
                                  )}
                                  {!row.current && (row.retired || row.status === 'inactive') && (
                                    <Button
                                      size='small'
                                      danger
                                      icon={<DeleteOutlined />}
                                      disabled={busy || data.protocol < 3}
                                      onClick={() =>
                                        change(
                                          { action: 'device.delete', id: row._id },
                                          '删除此设备记录？',
                                          '设备将从列表移除并被阻止回连。同步库会要求其他客户端更新到支持删除的版本；操作不可撤销，也不会擦除本地数据或撤销 WebDAV 凭据。',
                                          '删除记录'
                                        )
                                      }
                                    >
                                      删除记录
                                    </Button>
                                  )}
                                </Space>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  }
                ]}
              />
            </>
          )}
        </div>
      </Modal>
    </div>
  )
}
