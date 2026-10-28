import React, { useState } from 'react'
import { Alert, Button, Input, Modal } from 'antd'
import { KeyOutlined } from '@ant-design/icons'
import { selectTextFile } from '../../src/ClientBackupActions'
import { desk } from './desktop'

export function PasswordMaintenance({ status, refresh }) {
  const [open, setOpen] = useState(false)
  const [currentPassword, setCurrent] = useState('')
  const [newPassword, setNew] = useState('')
  const [confirm, setConfirm] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const close = () => {
    setOpen(false)
    setCurrent('')
    setNew('')
    setConfirm('')
    setAddress('')
    setError('')
  }

  return (
    <div className="sync-tool-item">
      <Button icon={<KeyOutlined />} onClick={() => setOpen(true)}>
        维护主密码与同步代次
      </Button>
      <Modal
        open={open}
        title="更换主密码"
        onCancel={busy ? undefined : close}
        confirmLoading={busy}
        okText="选择最新备份并确认维护"
        onOk={async () => {
          if (newPassword !== confirm) return setError('两次新密码不一致')
          setBusy(true)
          setError('')
          try {
            const content = await selectTextFile()
            if (!content) return
            const backup = JSON.parse(content)
            await desk.call('maintenance.changePassword', {
              currentPassword,
              newPassword,
              backup,
              confirmed: true,
              confirmedAddress: address
            })
            close()
            await refresh()
            Modal.info({
              title: '主密码与同步代次已更换',
              content:
                '请使用新主密码解锁。本机已暂停同步；请在设置中启用一个新的空 WebDAV 目录，再为其他设备生成配对码并重新连接。旧目录和旧备份仍使用旧主密码，请保留用于核对。'
            })
          } catch (failure) {
            const detail = failure.message || '维护失败'
            setError(detail)
            Modal.error({ title: '主密码维护未完成', content: detail })
          } finally {
            setBusy(false)
          }
        }}
      >
        <Alert
          type="warning"
          showIcon
          message="先完成同步并保存最新加密备份。维护会更换同步代次并暂停同步；后续需使用新的空目录，所有其他设备必须重新连接。"
        />
        <div className="maintenance-modal-form">
          <p className="maintenance-field-label">当前同步目录：{status?.url || '仅本机'}</p>
          {status?.url && (
            <Input
              aria-label="确认当前同步地址"
              placeholder="完整输入当前同步目录确认"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          )}
          <Input.Password
            aria-label="当前主密码"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrent(event.target.value)}
            placeholder="当前主密码"
          />
          <Input.Password
            aria-label="新主密码"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNew(event.target.value)}
            placeholder="新主密码（至少 8 个字符）"
          />
          <Input.Password
            aria-label="确认新主密码"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="确认新主密码"
          />
          {error && <Alert type="error" showIcon message={error} />}
        </div>
      </Modal>
    </div>
  )
}
