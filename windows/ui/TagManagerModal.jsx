import React from 'react'
import { useMemo, useState } from 'react'
import { Button, Empty, Input, Modal, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined, SearchOutlined, TagOutlined } from '@ant-design/icons'
import { extractTags, getPureRemark, combineRemarkAndTags } from '../vault/tags'
import { desk } from './desktop'

export function TagManagerModal({ open, onClose, tags = [], accounts = [], onSelectTag, onRefresh }) {
  const [search, setSearch] = useState('')
  const [editingTag, setEditingTag] = useState(null)
  const [busy, setBusy] = useState(false)

  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return tags
    return tags.filter((t) => t.name.toLowerCase().includes(q))
  }, [tags, search])

  const handleRenameTag = async () => {
    if (!editingTag || !editingTag.newName.trim()) return
    const oldName = editingTag.oldName.trim()
    const newName = editingTag.newName.trim().replace(/^#/, '')
    if (oldName === newName) {
      setEditingTag(null)
      return
    }

    const targetAccounts = (accounts || []).filter((a) => extractTags(a.remark).includes(oldName))
    if (!targetAccounts.length) {
      message.info('没有关联该标签的账号')
      setEditingTag(null)
      return
    }

    setBusy(true)
    try {
      for (const acc of targetAccounts) {
        const curTags = extractTags(acc.remark)
        const updatedTags = curTags.map((t) => (t === oldName ? newName : t))
        const pure = getPureRemark(acc.remark)
        const newRemark = combineRemarkAndTags(pure, updatedTags)
        await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
      }
      message.success(`已将标签 #${oldName} 重命名为 #${newName}（已同步更新 ${targetAccounts.length} 个账号）`)
      setEditingTag(null)
      if (onRefresh) await onRefresh()
    } catch (err) {
      message.error(err.message || '重命名标签失败')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTag = (tagName, count) => {
    Modal.confirm({
      title: `删除标签 #${tagName}`,
      content: `确定从所有 ${count} 个关联账号中移除标签「#${tagName}」吗？账号的备注文本将完整保留。`,
      okText: '确认移除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        const targetAccounts = (accounts || []).filter((a) => extractTags(a.remark).includes(tagName))
        if (!targetAccounts.length) return
        setBusy(true)
        try {
          for (const acc of targetAccounts) {
            const curTags = extractTags(acc.remark).filter((t) => t !== tagName)
            const pure = getPureRemark(acc.remark)
            const newRemark = combineRemarkAndTags(pure, curTags)
            await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
          }
          message.success(`已从 ${targetAccounts.length} 个账号中移除标签 #${tagName}`)
          if (onRefresh) await onRefresh()
        } catch (err) {
          message.error(err.message || '移除标签失败')
        } finally {
          setBusy(false)
        }
      }
    })
  }

  return (
    <Modal open={open} title="标签管理中心" footer={null} width={520} onCancel={onClose}>
      <div className="tag-manager-shell">
        <p className="tags-lead">统一查看、重命名或安全清理标签。修改将直接同步至关联账号：</p>
        <div style={{ marginBottom: 14 }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#8c8273' }} />}
            placeholder="搜索标签名称..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
          />
        </div>

        <div className="tag-manager-list" style={{ maxHeight: 360, overflowY: 'auto' }}>
          {filteredTags.map((tag) => (
            <div className="tag-item-card" key={tag.name}>
              <div
                className="tag-item-info"
                onClick={() => {
                  onSelectTag(tag.name)
                  onClose()
                }}
                title="点击按此标签快速筛选"
              >
                <Tag color="volcano" className="tag-badge">
                  <TagOutlined style={{ marginRight: 4 }} />#{tag.name}
                </Tag>
                <span className="tag-count-text">{tag.count} 个账号</span>
              </div>
              <div className="tag-item-actions">
                <Button
                  size="small"
                  type="link"
                  onClick={() => {
                    onSelectTag(tag.name)
                    onClose()
                  }}
                >
                  筛选
                </Button>
                <Button
                  size="small"
                  type="text"
                  icon={<EditOutlined />}
                  title="重命名标签"
                  onClick={() => setEditingTag({ oldName: tag.name, newName: tag.name })}
                />
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  title="从所有账号中移除此标签"
                  onClick={() => handleDeleteTag(tag.name, tag.count)}
                />
              </div>
            </div>
          ))}

          {!filteredTags.length && (
            <Empty
              description={search ? '没有找到匹配的标签' : '暂无标签数据。在编辑账号时添加标签即可在这里统一分类'}
            />
          )}
        </div>
      </div>

      {editingTag && (
        <Modal
          open
          title={`重命名标签 #${editingTag.oldName}`}
          okText="确认重命名"
          cancelText="取消"
          confirmLoading={busy}
          onCancel={() => setEditingTag(null)}
          onOk={handleRenameTag}
        >
          <p style={{ color: '#685f50', fontSize: 13, marginBottom: 12 }}>
            输入新的标签名称，关联该标签的账号备注将自动同步替换：
          </p>
          <Input
            autoFocus
            prefix="#"
            value={editingTag.newName}
            onChange={(e) => setEditingTag((cur) => ({ ...cur, newName: e.target.value }))}
            placeholder="输入新标签名称"
            maxLength={50}
            onPressEnter={handleRenameTag}
          />
        </Modal>
      )}
    </Modal>
  )
}
