import React, { useEffect, useState } from 'react'
import { Button, Input, Select } from 'antd'
import { PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons'

export const PendingCapture = (props) => {
  const pending = props.snapshot.pending
  return pending ? <CaptureForm key={`${pending.captureId}:${pending.mode}:${pending.existingAccountId}`} {...props} /> : null
}

const CaptureForm = ({ snapshot, onSave, onDismiss, busy }) => {
  const pending = snapshot.pending
  const [initialFields] = useState(() => ({ title: pending.title || '', username: pending.username || '', remark: pending.remark || '' }))
  const [fields, setFields] = useState(initialFields)
  const change = (field, value) => setFields(current => ({ ...current, [field]: value }))
  const [groupId, setGroupId] = useState('')
  const [isCreatingGroup, setIsCreatingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')

  useEffect(() => {
    if (pending && pending.mode === 'create') {
      if (snapshot.groups.length === 0) {
        setIsCreatingGroup(true)
      } else {
        setGroupId((current) =>
          snapshot.groups.some((group) => group.id === current) ? current : snapshot.groups[0]?.id || ''
        )
      }
    }
  }, [pending?.captureId, pending?.mode, snapshot.groups])

  const canSave =
    !busy &&
    Boolean(fields.title.trim()) &&
    (pending.mode === 'update' ||
      (isCreatingGroup ? Boolean(newGroupName.trim()) : Boolean(groupId)))

  const handleSave = () => {
    const edits = Object.fromEntries(Object.entries(fields).filter(([field, value]) => value !== initialFields[field]))
    onSave({ ...edits, groupId: isCreatingGroup ? '' : groupId, newGroupName: isCreatingGroup ? newGroupName.trim() : '' })
  }

  return (
    <section className="capture-card" aria-label="待保存登录信息">
      <div className="capture-card-head">
        <SafetyCertificateOutlined />
        <div>
          <strong>{pending.mode === 'update' ? '更新已保存的密码？' : '保存新的登录信息？'}</strong>
          <span>{pending.url}</span>
        </div>
      </div>
      <div className="capture-fields">
        <label>标题<Input value={fields.title} maxLength={4096} disabled={busy} onChange={event => change('title', event.target.value)} /></label>
        <label>用户名<Input value={fields.username} maxLength={4096} disabled={busy} onChange={event => change('username', event.target.value)} /></label>
        <label>备注<Input.TextArea value={fields.remark} maxLength={20000} autoSize={{ minRows: 2, maxRows: 4 }} disabled={busy} onChange={event => change('remark', event.target.value)} /></label>
      </div>
      {pending.mode === 'create' && (
        <div className="capture-group-section">
          {isCreatingGroup ? (
            <div className="capture-new-group-row">
              <Input
                aria-label="新分组名称"
                placeholder="输入新分组名称"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                maxLength={50}
                autoFocus
                onPressEnter={() => {
                  if (canSave) handleSave()
                }}
              />
              {snapshot.groups.length > 0 && (
                <Button size="small" onClick={() => setIsCreatingGroup(false)}>
                  选择已有
                </Button>
              )}
            </div>
          ) : (
            <div className="capture-group-row">
              <Select
                aria-label="保存到分组"
                value={groupId || undefined}
                onChange={setGroupId}
                placeholder="选择保存分组"
                options={snapshot.groups.map((group) => ({ value: group.id, label: group.name }))}
              />
              <Button
                size="small"
                icon={<PlusOutlined />}
                onClick={() => {
                  setIsCreatingGroup(true)
                  setNewGroupName('')
                }}
              >
                新建
              </Button>
            </div>
          )}
        </div>
      )}
      {pending.mode === 'create' && snapshot.groups.length === 0 && (
        <div className="capture-card-guidance">输入新分组名称即可新建分组并保存账号。</div>
      )}
      <div className="capture-card-actions">
        <Button disabled={busy} onClick={onDismiss}>
          忽略
        </Button>
        <Button
          type="primary"
          loading={busy}
          disabled={!canSave}
          onClick={handleSave}
        >
          {pending.mode === 'update' ? '确认更新' : '确认保存'}
        </Button>
      </div>
    </section>
  )
}
