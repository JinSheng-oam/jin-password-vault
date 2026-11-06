import React from 'react'
import { Button, Empty } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { AccountRow } from './AccountRow'

export function AccountList({ model, actions }) {
  const {
    pageAccounts,
    viewTrash,
    detailOpen,
    snapshot,
    sidebarCollapsed,
    visibleAccounts,
    query,
    favoritesOnly,
    tagFilters,
    pageSize,
    activePage,
    pageCount,
    selectedId,
    selectedIds
  } = model
  const { newAccount, setPage } = actions
  const actionsRef = React.useRef(actions)
  actionsRef.current = actions
  const modelRef = React.useRef(model)
  modelRef.current = model
  const groupNameById = React.useMemo(
    () => new Map((snapshot.groups || []).map((group) => [group.id, group.name])),
    [snapshot.groups]
  )
  return (
    <div className="account-list">
      {pageAccounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          isSelected={selectedId === account.id}
          isChecked={selectedIds.has(account.id) || (selectedId === account.id && detailOpen)}
          detailOpen={detailOpen}
          viewTrash={viewTrash}
          sidebarCollapsed={sidebarCollapsed}
          groupName={groupNameById.get(account.groupId)}
          actionsRef={actionsRef}
          modelRef={modelRef}
        />
      ))}
      {!visibleAccounts.length && (
        <Empty
          className="empty-accounts"
          description={
            viewTrash
              ? '回收站是空的'
              : query
              ? '没有找到匹配的账号'
              : favoritesOnly
              ? '还没有常用账号'
              : tagFilters.length > 0
              ? `没有匹配当前标签（${tagFilters.map((t) => '#' + t).join(' ')}）的账号`
              : '这里还没有账号'
          }
        >
          {!viewTrash && (
            <Button type="primary" icon={<PlusOutlined />} onClick={newAccount}>
              添加第一个账号
            </Button>
          )}
        </Empty>
      )}

      {visibleAccounts.length > pageSize && (
        <div className="account-pagination" aria-label="账号列表分页">
          <span>
            第 {activePage} / {pageCount} 页 · 每页 {pageSize} 条 · 共 {visibleAccounts.length} 条
          </span>
          <div>
            <Button size="small" disabled={activePage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
              上一页
            </Button>
            <Button
              size="small"
              disabled={activePage >= pageCount}
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              下一页
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
