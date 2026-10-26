import React from 'react'
import { Button, Dropdown, Tooltip, message } from 'antd'
import {
  ArrowUpOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  FolderAddOutlined,
  LockOutlined,
  MoreOutlined,
  PlusOutlined,
  SettingOutlined,
  StarOutlined,
  TagOutlined
} from '@ant-design/icons'
import { desk } from './desktop'
import { VaultBoxIcon } from '../service-icons'
import { getGroupComponent } from './groupIcons'
import { getDescendantGroupIds, isDescendant } from '../vault/groups'

export function GroupSidebar({ model, actions }) {
  const {
    sidebarCollapsed,
    isDraggingGroup,
    dragOverGroupId,
    snapshot,
    groupId,
    favoritesOnly,
    viewTrash,
    tagFilters,
    visibleGroupList,
    groupsById,
    collapsedGroupIds,
    trashList,
    allTags
  } = model
  const {
    openCreateGroupModal,
    setDragOverGroupId,
    setIsDraggingGroup,
    refresh,
    setFavoritesOnly,
    setGroupId,
    setViewTrash,
    setTagFilters,
    openEditGroupModal,
    triggerDeleteGroup,
    setSelectedIds,
    toggleExpandGroup,
    setTagModal,
    setSettings
  } = actions
  return (
    <aside className={'sidebar' + (sidebarCollapsed ? ' collapsed' : '')} aria-label="密码库分组">
      {!sidebarCollapsed && (
        <div className="sidebar-heading">
          <h2>账户分组</h2>
          <Button
            type="text"
            className="add-group-btn"
            icon={<PlusOutlined />}
            aria-label="新建分组"
            title="新建分组"
            onClick={() => openCreateGroupModal('')}
          />
        </div>
      )}

      {/* 拖拽分组至顶级放置区 */}
      {isDraggingGroup && !sidebarCollapsed && (
        <div
          className={'drop-to-root-zone' + (dragOverGroupId === 'root' ? ' drag-over' : '')}
          onDragOver={(e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setDragOverGroupId('root')
          }}
          onDragLeave={() => setDragOverGroupId(null)}
          onDrop={async (e) => {
            e.preventDefault()
            setDragOverGroupId(null)
            setIsDraggingGroup(false)
            try {
              const data = JSON.parse(e.dataTransfer.getData('application/json'))
              if (data.type === 'group') {
                const grp = snapshot.groups.find((g) => g.id === data.id)
                if (grp && grp.parentId) {
                  await desk.call('groups.update', { id: grp.id, name: grp.name, parentId: '', expectedRev: grp.rev })
                  message.success(`已将分组「${grp.name}」移至顶级分组`)
                  await refresh()
                }
              }
            } catch (_) {}
          }}
        >
          <ArrowUpOutlined style={{ marginRight: 6 }} /> 释放到此处以提升为顶级分组
        </div>
      )}

      <nav className="sidebar-navigation" aria-label="账户索引">
        {/* 全部账户 */}
        <button
          className={
            'nav-group' +
            (!groupId && !favoritesOnly && !viewTrash && !tagFilters.length ? ' selected' : '') +
            (dragOverGroupId === 'all' ? ' drag-over' : '')
          }
          title="全部账户"
          onClick={() => {
            setFavoritesOnly(false)
            setGroupId('')
            setViewTrash(false)
            setTagFilters([])
          }}
          onDragOver={(e) => {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            if (dragOverGroupId !== 'all') setDragOverGroupId('all')
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragOverGroupId(null)
          }}
          onDrop={async (e) => {
            e.preventDefault()
            setDragOverGroupId(null)
            setIsDraggingGroup(false)
            try {
              const data = JSON.parse(e.dataTransfer.getData('application/json'))
              if (data.type === 'group') {
                const grp = snapshot.groups.find((g) => g.id === data.id)
                if (grp && grp.parentId) {
                  await desk.call('groups.update', { id: grp.id, name: grp.name, parentId: '', expectedRev: grp.rev })
                  message.success(`已将分组「${grp.name}」移至顶级分组`)
                  await refresh()
                }
              }
            } catch (_) {}
          }}
        >
          <VaultBoxIcon size={18} />
          <span>全部账户</span>
          <em>{snapshot.accounts.length}</em>
        </button>

        {/* 常用 */}
        <button
          className={'nav-group' + (favoritesOnly && !viewTrash ? ' selected' : '')}
          title="常用"
          onClick={() => {
            setFavoritesOnly(true)
            setGroupId('')
            setViewTrash(false)
            setTagFilters([])
          }}
        >
          <StarOutlined />
          <span>常用</span>
          <em>{snapshot.accounts.filter((account) => account.favorite).length}</em>
        </button>

        {/* 各多级业务分组 */}
        {visibleGroupList.map((group, index) => {
          const Icon = getGroupComponent(group, index)
          const isSelected = !favoritesOnly && !viewTrash && !tagFilters.length && groupId === group.id
          const directCount = snapshot.accounts.filter((account) => account.groupId === group.id).length
          const descendantIds = getDescendantGroupIds(group.id, groupsById)
          const subtreeCount = snapshot.accounts.filter((account) => descendantIds.has(account.groupId)).length
          const hasChildren = group.children && group.children.length > 0
          const isCollapsed = collapsedGroupIds.has(group.id)
          const isDragOver = dragOverGroupId === group.id

          const menuItems = [
            { key: 'add-sub', icon: <FolderAddOutlined />, label: '新建子分组' },
            { key: 'rename', icon: <EditOutlined />, label: '重命名 / 编辑' },
            ...(group.parentId ? [{ key: 'move-root', icon: <ArrowUpOutlined />, label: '移出为顶级分组' }] : []),
            { type: 'divider' },
            { key: 'delete', icon: <DeleteOutlined />, label: '删除分组', danger: true }
          ]

          const handleMenuClick = ({ key }) => {
            if (key === 'add-sub') openCreateGroupModal(group.id)
            else if (key === 'rename') openEditGroupModal(group)
            else if (key === 'move-root') {
              desk
                .call('groups.update', { id: group.id, name: group.name, parentId: '', expectedRev: group.rev })
                .then(() => {
                  message.success(`已将分组「${group.name}」移至顶级分组`)
                  refresh()
                })
                .catch((err) => message.error(err.message))
            } else if (key === 'delete') {
              triggerDeleteGroup(group)
            }
          }

          return (
            <button
              key={group.id}
              className={'nav-group' + (isSelected ? ' selected' : '') + (isDragOver ? ' drag-over' : '')}
              style={{ paddingLeft: sidebarCollapsed ? undefined : 8 + group.depth * 14 }}
              title={(group.path || [group.name]).join(' / ')}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/json', JSON.stringify({ type: 'group', id: group.id }))
                e.dataTransfer.effectAllowed = 'move'
                setIsDraggingGroup(true)
              }}
              onDragEnd={() => {
                setIsDraggingGroup(false)
                setDragOverGroupId(null)
              }}
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dragOverGroupId !== group.id) setDragOverGroupId(group.id)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setDragOverGroupId(null)
              }}
              onDrop={async (e) => {
                e.preventDefault()
                setDragOverGroupId(null)
                setIsDraggingGroup(false)
                let payload
                try {
                  payload = JSON.parse(e.dataTransfer.getData('application/json'))
                } catch (_) {
                  return
                }
                if (payload.type === 'account') {
                  const ids = (payload.ids || [payload.id]).filter((id) => {
                    const acc = snapshot.accounts.find((a) => a.id === id)
                    return acc && acc.groupId !== group.id
                  })
                  if (!ids.length) return
                  try {
                    for (const id of ids) {
                      const acc = snapshot.accounts.find((a) => a.id === id)
                      await desk.call('accounts.update', { id: acc.id, groupId: group.id, expectedRev: acc.rev })
                    }
                    message.success(`已将 ${ids.length} 个账号移入「${group.name}」`)
                    setSelectedIds(new Set())
                    await refresh()
                  } catch (err) {
                    message.error(err.message || '移动账号失败')
                  }
                } else if (payload.type === 'group') {
                  const sourceId = payload.id
                  if (sourceId === group.id) return
                  if (isDescendant(group.id, sourceId, groupsById)) {
                    message.warning('不能将父分组移动到其自身的子分组下')
                    return
                  }
                  const sourceGroup = snapshot.groups.find((g) => g.id === sourceId)
                  if (!sourceGroup || sourceGroup.parentId === group.id) return
                  try {
                    await desk.call('groups.update', {
                      id: sourceGroup.id,
                      name: sourceGroup.name,
                      parentId: group.id,
                      expectedRev: sourceGroup.rev
                    })
                    message.success(`已将分组「${sourceGroup.name}」移入「${group.name}」`)
                    await refresh()
                  } catch (err) {
                    message.error(err.message || '移动分组失败')
                  }
                }
              }}
              onClick={() => {
                setFavoritesOnly(false)
                setGroupId(group.id)
                setViewTrash(false)
                setTagFilters([])
              }}
            >
              {!sidebarCollapsed &&
                (hasChildren ? (
                  <span
                    className="group-expand-icon"
                    onClick={(e) => toggleExpandGroup(group.id, e)}
                    title={isCollapsed ? '展开子分组' : '收起子分组'}
                  >
                    <DownOutlined rotate={isCollapsed ? -90 : 0} style={{ fontSize: 10 }} />
                  </span>
                ) : (
                  <span className="group-expand-placeholder" />
                ))}

              <Icon />
              {!sidebarCollapsed && <span className="group-name-text">{group.name}</span>}
              {!sidebarCollapsed && (
                <em>
                  {hasChildren && subtreeCount !== directCount ? `${directCount} (${subtreeCount})` : directCount}
                </em>
              )}

              {!sidebarCollapsed && (
                <Dropdown menu={{ items: menuItems, onClick: handleMenuClick }} trigger={['click']}>
                  <span className="group-action-trigger" onClick={(e) => e.stopPropagation()} title="分组操作">
                    <MoreOutlined />
                  </span>
                </Dropdown>
              )}
            </button>
          )
        })}
      </nav>

      {/* 侧边栏底部固定菜单：回收站、标签管理、设置 */}
      <div className="sidebar-bottom-nav">
        <button
          className={'nav-group bottom-item' + (viewTrash ? ' selected' : '')}
          title="回收站"
          onClick={() => {
            setViewTrash(true)
            setGroupId('')
            setFavoritesOnly(false)
            setTagFilters([])
          }}
        >
          <DeleteOutlined />
          <span>回收站</span>
          {trashList.length > 0 && <em className="trash-badge">{trashList.length}</em>}
        </button>

        <button
          className={'nav-group bottom-item' + (tagFilters.length > 0 ? ' selected' : '')}
          title="标签管理"
          onClick={() => setTagModal(true)}
        >
          <TagOutlined />
          <span>标签管理</span>
          {tagFilters.length > 0 ? (
            <em className="tag-filter-indicator">已选 {tagFilters.length}</em>
          ) : (
            allTags.length > 0 && <em>{allTags.length}</em>
          )}
        </button>

        <button className="nav-group bottom-item" title="应用设置" onClick={() => setSettings(true)}>
          <SettingOutlined />
          <span>设置</span>
        </button>
      </div>

      <div className="sidebar-footer-lock">
        <span className="vault-status-dot" />
        {!sidebarCollapsed && <span className="vault-status-text">已锁定保护</span>}
        <Tooltip title="立即锁定密码库">
          <Button
            type="text"
            icon={<LockOutlined />}
            aria-label="锁定密码库"
            onClick={async () => {
              await desk.lock()
              await refresh()
            }}
          >
            {!sidebarCollapsed && '锁定'}
          </Button>
        </Tooltip>
      </div>
    </aside>
  )
}
