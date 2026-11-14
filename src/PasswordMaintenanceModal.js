import React, { useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Tag } from 'antd'
import { DownloadOutlined } from '@ant-design/icons'
import { downloadJsonFile } from './ClientBackupActions'

export function PasswordMaintenanceModal ({ open, onClose, call, status, onDone }) {
  const [currentPassword, setCurrent] = useState('')
  const [newPassword, setNew] = useState('')
  const [confirm, setConfirm] = useState('')
  const [autoSaveBackup, setAutoSaveBackup] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const reset = () => {
    setCurrent('')
    setNew('')
    setConfirm('')
    setAutoSaveBackup(true)
    setError('')
    setResult(null)
  }

  const handleClose = async () => {
    const doneResult = result
    reset()
    onClose()
    if (doneResult && typeof onDone === 'function') {
      await onDone(doneResult)
    }
  }

  const handleDownloadBackup = (backup) => {
    if (!backup) return
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    downloadJsonFile(backup, `moxia-pre-rekey-${stamp}.json`)
  }

  const handleSubmit = async () => {
    if (!currentPassword) return setError('请输入当前主密码')
    if (newPassword.length < 8) return setError('新主密码至少需要 8 个字符')
    if (newPassword !== confirm) return setError('两次新密码不一致')
    setBusy(true)
    setError('')
    try {
      const nextResult = await call('maintenance.changePassword', {
        currentPassword,
        newPassword,
        confirmed: true
      })
      if (autoSaveBackup && nextResult?.recoveryBackup) {
        handleDownloadBackup(nextResult.recoveryBackup)
      }
      setCurrent('')
      setNew('')
      setConfirm('')
      setResult(nextResult)
    } catch (failure) {
      setError(failure.message || '主密码更换未完成')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={result ? '主密码与同步代次已更新' : '更换主密码'}
      onCancel={busy ? undefined : handleClose}
      closable={!busy}
      maskClosable={!busy}
      footer={
        result
          ? [
              result.recoveryBackup && (
                <Button
                  key='download'
                  icon={<DownloadOutlined />}
                  onClick={() => handleDownloadBackup(result.recoveryBackup)}
                >
                  保存换密前备份 (.json)
                </Button>
              ),
              <Button key='done' type='primary' onClick={handleClose}>
                完成并使用新密码解锁
              </Button>
            ].filter(Boolean)
          : undefined
      }
      confirmLoading={busy}
      okText='自动同步备份并更换主密码'
      onOk={result ? handleClose : handleSubmit}
    >
      {result ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Alert
            type='success'
            showIcon
            message={
              result.syncedToRemote
                ? `已完成云端同步合并、旧代次归档（${result.archivedRemote ? '已归档' : '已记录'}）并在原 WebDAV 目录切换为新代次。`
                : '已完成本机主密码与同步代次更换，本机已安全锁定。'
            }
          />
          {status?.url && result.syncedToRemote && (
            <div style={{ fontSize: 12.5 }}>
              同步目录已原地保留：<code>{status.url}</code>
            </div>
          )}
          {Array.isArray(result.devices) && result.devices.length > 0 && (
            <div style={{ fontSize: 12.5 }}>
              <strong>其他已连接设备（{result.devices.length} 台）：</strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {result.devices.map(device => (
                  <Tag key={device.id}>
                    {device.platform ? `${device.platform} · ` : ''}{device.name || device.id}
                  </Tag>
                ))}
              </div>
              <div style={{ marginTop: 6, color: 'var(--vault-muted, #666)' }}>
                这些设备下次同步时只需直接输入新主密码即可自动接管当前同步目录，无需重新填写 WebDAV 地址。
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <Alert
            type='info'
            showIcon
            message='系统会自动拉取合并云端修改、生成换密前加密备份并归档旧同步快照，随后在原 WebDAV 目录启用新代次。其他设备下次同步时输入新主密码即可自动接管。'
          />
          <div className='maintenance-modal-form' style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <div className='maintenance-field-label' style={{ fontSize: 12.5 }}>
              当前同步目录：{status?.url || '仅本机'}
            </div>
            <Input.Password
              aria-label='当前主密码'
              autoComplete='current-password'
              value={currentPassword}
              onChange={(event) => setCurrent(event.target.value)}
              placeholder='当前主密码'
            />
            <Input.Password
              aria-label='新主密码'
              autoComplete='new-password'
              value={newPassword}
              onChange={(event) => setNew(event.target.value)}
              placeholder='新主密码（至少 8 个字符）'
            />
            <Input.Password
              aria-label='确认新主密码'
              autoComplete='new-password'
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder='确认新主密码'
            />
            <Checkbox checked={autoSaveBackup} onChange={(event) => setAutoSaveBackup(event.target.checked)}>
              更换前自动保存一份加密恢复备份（.json，建议保留）
            </Checkbox>
            {error && <Alert type='error' showIcon message={error} />}
          </div>
        </>
      )}
    </Modal>
  )
}
