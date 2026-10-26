import React, { useEffect, useState } from 'react'
import { Button, Select } from 'antd'
import { SafetyCertificateOutlined } from '@ant-design/icons'

export const PendingCapture = ({ snapshot, onSave, onDismiss, busy }) => {
  const pending = snapshot.pending
  const [groupId, setGroupId] = useState('')
  useEffect(() => {
    if (pending && pending.mode === 'create') {
      setGroupId((current) =>
        snapshot.groups.some((group) => group.id === current) ? current : snapshot.groups[0]?.id || ''
      )
    }
  }, [pending?.captureId, pending?.mode, snapshot.groups])
  if (!pending) return null
  return (
    <section className="capture-card" aria-label="待保存登录信息">
      <div className="capture-card-head">
        <SafetyCertificateOutlined />
        <div>
          <strong>{pending.mode === 'update' ? '更新已保存的密码？' : '保存新的登录信息？'}</strong>
          <span>{pending.title || pending.url}</span>
        </div>
      </div>
      <div className="capture-card-user">{pending.username || '未识别用户名'}</div>
      {pending.mode === 'create' && (
        <Select
          aria-label="保存到分组"
          value={groupId || undefined}
          onChange={setGroupId}
          placeholder="选择保存分组"
          options={snapshot.groups.map((group) => ({ value: group.id, label: group.name }))}
        />
      )}
      {pending.mode === 'create' && snapshot.groups.length === 0 && (
        <div className="capture-card-guidance">请先在密码库侧边栏新建分组，再确认保存。</div>
      )}
      <div className="capture-card-actions">
        <Button disabled={busy} onClick={onDismiss}>
          忽略
        </Button>
        <Button
          type="primary"
          loading={busy}
          disabled={busy || (pending.mode === 'create' && !groupId)}
          onClick={() => onSave(groupId)}
        >
          {pending.mode === 'update' ? '确认更新' : '确认保存'}
        </Button>
      </div>
    </section>
  )
}
