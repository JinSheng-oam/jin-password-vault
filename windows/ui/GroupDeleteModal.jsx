import React from 'react'
import { useEffect, useState } from 'react'
import { Alert, Modal, Select } from 'antd'

export function GroupDeleteModal({ open, targetGroup, eligibleTargets = [], onClose, onConfirm }) {
  const [targetId, setTargetId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (eligibleTargets.length > 0) {
      setTargetId(eligibleTargets[0].id)
    }
  }, [eligibleTargets])

  if (!targetGroup) return null

  const targetOptions = eligibleTargets.map((g) => ({
    value: g.id,
    label: (g.path || [g.name]).join(' / ')
  }))

  const handleOk = async () => {
    setBusy(true)
    try {
      await onConfirm(targetId)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`删除分组「${targetGroup.name}」`}
      okText="确认迁移并删除"
      okButtonProps={{ danger: true }}
      cancelText="取消"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleOk}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
        <Alert
          type="warning"
          showIcon
          message="分组内包含账号或子分组"
          description="为了保障数据安全，系统要求先将当前直属账号迁移到其他分组，该分组下的所有子分组将自动提升为顶级分组。"
        />
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            将该分组下的直属账号移至：
          </label>
          <Select
            value={targetId}
            onChange={setTargetId}
            options={targetOptions}
            placeholder="选择目标分组"
            style={{ width: '100%' }}
          />
        </div>
      </div>
    </Modal>
  )
}
