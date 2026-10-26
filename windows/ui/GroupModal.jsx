import React from 'react'
import { useEffect, useState } from 'react'
import { Input, Modal, Select, Tooltip } from 'antd'
import { GROUP_ICON_OPTIONS } from './groupIcons'

export function GroupModal({
  open,
  mode,
  initialName,
  parentId,
  initialIcon = '',
  groupId,
  eligibleParents = [],
  onClose,
  onSubmit
}) {
  const [name, setName] = useState(initialName || '')
  const [selectedParent, setSelectedParent] = useState(parentId || '')
  const [selectedIcon, setSelectedIcon] = useState(initialIcon || '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setName(initialName || '')
    setSelectedParent(parentId || '')
    setSelectedIcon(initialIcon || '')
  }, [open, initialName, parentId, initialIcon])

  const handleOk = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSubmit(name.trim(), selectedParent || '', selectedIcon || '')
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const parentOptions = [
    { value: '', label: '无（作为顶级分组）' },
    ...eligibleParents.map((g) => ({
      value: g.id,
      label: (g.path || [g.name]).join(' / ')
    }))
  ]

  const activeIconLabel = selectedIcon
    ? GROUP_ICON_OPTIONS.find((o) => o.key === selectedIcon)?.label || '自定义'
    : '自动推荐'

  return (
    <Modal
      open={open}
      title={mode === 'edit' ? '重命名 / 编辑分组' : '新建分组'}
      okText={mode === 'edit' ? '保存' : '创建分组'}
      cancelText="取消"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleOk}
      width={480}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>分组名称</label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：开发工具、生活日常"
            maxLength={100}
            onPressEnter={handleOk}
          />
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>分组图标（可选）</label>
            <span style={{ fontSize: 12, color: '#8c8273' }}>当前：{activeIconLabel}</span>
          </div>
          <div className="group-icon-selector">
            {GROUP_ICON_OPTIONS.map((opt) => {
              const IconComp = opt.Component
              const isSelected = (selectedIcon || '') === opt.key
              return (
                <Tooltip key={opt.key || 'auto'} title={opt.label}>
                  <button
                    type="button"
                    className={'group-icon-option' + (isSelected ? ' active' : '')}
                    onClick={() => setSelectedIcon(opt.key)}
                  >
                    <IconComp />
                    {opt.key === '' && <span className="auto-text">自动</span>}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>上级分组（可选）</label>
          <Select
            value={selectedParent}
            onChange={setSelectedParent}
            options={parentOptions}
            placeholder="选择上级分组"
            style={{ width: '100%' }}
          />
        </div>
      </div>
    </Modal>
  )
}
