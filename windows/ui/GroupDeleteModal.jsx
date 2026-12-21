import React from 'react'
import { useEffect, useState } from 'react'
import { Alert, Modal, Select } from 'antd'

export function GroupDeleteModal({ open, targetGroup, directAccountCount = 0, eligibleTargets = [], onClose, onConfirm }) {
  const [targetId, setTargetId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setTargetId(eligibleTargets.length > 0 ? eligibleTargets[0].id : '')
  }, [open, eligibleTargets])

  if (!targetGroup) return null

  const needsTarget = directAccountCount > 0
  const targetOptions = eligibleTargets.map((g) => ({
    value: g.id,
    label: (g.path || [g.name]).join(' / ')
  }))

  const handleOk = async () => {
    if (busy || (needsTarget && !targetId)) return
    setBusy(true)
    try {
      await onConfirm(targetId)
      onClose()
    } catch {
      // 错误提示由调用方负责，保留弹窗以便用户重试或调整目标
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`删除分组「${targetGroup.name}」`}
      okText="确认迁移并删除"
      okButtonProps={{ danger: true, disabled: needsTarget && !targetId }}
      cancelText="取消"
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      maskClosable={!busy}
      keyboard={!busy}
      confirmLoading={busy}
      onCancel={() => {
        if (!busy) onClose()
      }}
      onOk={handleOk}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
        <Alert
          type="warning"
          showIcon
          message="分组内包含账号或子分组"
          description={needsTarget ? '请选择账号迁移分组；子分组将提升为顶级分组。' : '子分组将提升为顶级分组。'}
        />
        {needsTarget && (
          <div>
            <label htmlFor="group-delete-target" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              将该分组下的直属账号移至：
            </label>
            <Select
              id="group-delete-target"
              value={targetId || undefined}
              onChange={setTargetId}
              options={targetOptions}
              placeholder={targetOptions.length ? '选择目标分组' : '没有可迁移的目标分组'}
              style={{ width: '100%' }}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}
