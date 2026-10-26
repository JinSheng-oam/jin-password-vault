import React from 'react'
import { useMemo, useState } from 'react'
import { Modal, Select, message } from 'antd'
import { extractTags, getPureRemark, combineRemarkAndTags } from '../vault/tags'
import { desk } from './desktop'

export function BatchTagModal({ open, onClose, selectedIds = new Set(), accounts = [], allVaultTags = [], onRefresh }) {
  const [tagsToAdd, setTagsToAdd] = useState([])
  const [tagsToRemove, setTagsToRemove] = useState([])
  const [busy, setBusy] = useState(false)

  const selectedAccounts = useMemo(() => {
    return (accounts || []).filter((a) => selectedIds.has(a.id))
  }, [accounts, selectedIds])

  // 已选账号中包含的所有现有标签
  const existingTagsOnSelected = useMemo(() => {
    const set = new Set()
    selectedAccounts.forEach((a) => {
      extractTags(a.remark).forEach((t) => set.add(t))
    })
    return Array.from(set).map((t) => ({ value: t, label: `#${t}` }))
  }, [selectedAccounts])

  const allTagOptions = useMemo(() => {
    return (allVaultTags || []).map((t) => {
      const name = typeof t === 'string' ? t : t.name
      return { value: name, label: `#${name}` }
    })
  }, [allVaultTags])

  const handleApply = async () => {
    if (!tagsToAdd.length && !tagsToRemove.length) {
      onClose()
      return
    }

    setBusy(true)
    try {
      for (const acc of selectedAccounts) {
        let curTags = extractTags(acc.remark)
        if (tagsToAdd.length) {
          curTags = Array.from(new Set([...curTags, ...tagsToAdd.map((t) => t.replace(/^#/, ''))]))
        }
        if (tagsToRemove.length) {
          const removeSet = new Set(tagsToRemove.map((t) => t.replace(/^#/, '')))
          curTags = curTags.filter((t) => !removeSet.has(t))
        }
        const pure = getPureRemark(acc.remark)
        const newRemark = combineRemarkAndTags(pure, curTags)
        await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
      }
      message.success(`已为选中的 ${selectedAccounts.length} 个账号批量更新标签`)
      if (onRefresh) await onRefresh()
      onClose()
    } catch (err) {
      message.error(err.message || '批量更新标签失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`为所选 ${selectedAccounts.length} 个账户批量设置标签`}
      okText="应用标签变更"
      cancelText="取消"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleApply}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            添加标签（追加到所选账号）：
          </label>
          <Select
            mode="tags"
            value={tagsToAdd}
            onChange={setTagsToAdd}
            options={allTagOptions}
            placeholder="输入新标签或选择已有标签，按回车添加"
            style={{ width: '100%' }}
          />
        </div>

        {existingTagsOnSelected.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              移除标签（从所选账号中扣除）：
            </label>
            <Select
              mode="multiple"
              value={tagsToRemove}
              onChange={setTagsToRemove}
              options={existingTagsOnSelected}
              placeholder="选择要从所选账号中移除的标签"
              style={{ width: '100%' }}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}
