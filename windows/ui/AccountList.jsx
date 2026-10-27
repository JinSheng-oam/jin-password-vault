import React from 'react'
import { extractTags } from '../vault/tags'
import { Button, Checkbox, Dropdown, Empty, Modal, Tooltip } from 'antd'
import { AccountMark } from './AccountMark'
import { groupTone } from './groupIcons'
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeOutlined,
  MoreOutlined,
  PlusOutlined,
  ReloadOutlined,
  StarFilled,
  StarOutlined
} from '@ant-design/icons'

export function AccountList({ model, actions }) {
  const {
    pageAccounts,
    viewTrash,
    detailOpen,
    snapshot,
    sidebarCollapsed,
    trashList,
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
  const {
    setSelectedId,
    setDetailOpen,
    toggleAccount,
    toggleTagFilter,
    handleOpenLink,
    formatDate,
    restoreFromTrash,
    saveTrash,
    handleCopyPassword,
    handleCopyUsername,
    toggleFavorite,
    openEditorFor,
    removeAccount,
    newAccount,
    setPage
  } = actions
  return (
    <div className="account-list">
      {pageAccounts.map((account) => {
        const isSelected = selectedId === account.id
        const accountTags = extractTags(account)
        return (
          <article
            className={'account-row' + (isSelected ? ' selected' : '')}
            key={account.id}
            tabIndex={0}
            draggable={!viewTrash}
            onDragStart={(e) => {
              e.dataTransfer.setData(
                'application/json',
                JSON.stringify({
                  type: 'account',
                  id: account.id,
                  ids: selectedIds.has(account.id) && selectedIds.size > 1 ? [...selectedIds] : [account.id]
                })
              )
              e.dataTransfer.effectAllowed = 'move'
            }}
            onClick={() => {
              if (viewTrash) { setDetailOpen(false); return }
              setSelectedId(account.id)
              setDetailOpen(true)
            }}
            onKeyDown={(e) => {
              if (viewTrash) return
              if (e.target !== e.currentTarget) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (isSelected && detailOpen) {
                  setDetailOpen(false)
                  setSelectedId('')
                } else {
                  setSelectedId(account.id)
                  setDetailOpen(true)
                }
              }
            }}
          >
            {/* 复选框 */}
            <span className="select-column" onClick={(e) => e.stopPropagation()}>
              <Checkbox
                checked={selectedIds.has(account.id) || (isSelected && detailOpen)}
                onChange={() => toggleAccount(account.id)}
                aria-label={`选择${account.title}`}
              />
            </span>

            {/* 名称 + 彩色品牌图标 + 标签 */}
            <div
              className="account-name"
              onClick={(e) => {
                if (isSelected && detailOpen) {
                  e.stopPropagation()
                  setDetailOpen(false)
                  setSelectedId('')
                  return
                }
                setSelectedId(account.id)
                setDetailOpen(true)
              }}
            >
              <AccountMark account={account} />
              <div className="account-title-wrap">
                <span className="account-title-text">{account.title || '未命名账号'}</span>
                {accountTags.length > 0 && (
                  <div className="account-row-tags">
                    {accountTags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="row-tag-badge"
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleTagFilter(tag)
                        }}
                        title={`按 #${tag} 过滤`}
                      >
                        #{tag}
                      </span>
                    ))}
                    {accountTags.length > 3 && <span className="row-tag-more">+{accountTags.length - 3}</span>}
                  </div>
                )}
              </div>
            </div>

            {/* 用户名 */}
            <span className="account-user">{account.username || <i className="empty-placeholder">未填写</i>}</span>

            {/* 网站/地址 */}
            <a className="account-link" href="#" title={account.link} onClick={(e) => handleOpenLink(account.link, e)}>
              {account.link || '—'}
            </a>

            {/* 分组胶囊标签 */}
            <span className="account-group">
              <span
                className={'account-group-tag tone-' + groupTone(account.groupId)}
                title={account.groupPath?.join(' / ')}
              >
                {account.groupPath?.at(-1) ||
                  snapshot.groups.find((group) => group.id === account.groupId)?.name ||
                  '未分组'}
              </span>
            </span>

            {/* 上次使用 */}
            <span className="account-updated">{formatDate(account.lastUsedAt)}</span>

            {/* 宽屏下的创建时间和备注 */}
            {sidebarCollapsed && !detailOpen && (
              <>
                <span className="account-created">{formatDate(account.createAt)}</span>
                <span className="account-remark">{account.remark || '—'}</span>
              </>
            )}

            {/* 行操作列：4个常驻小按钮（复制密码、查看详情、打开网址、更多菜单） */}
            <div className="row-actions" onClick={(e) => e.stopPropagation()}>
              {viewTrash ? (
                <>
                  <Button
                    type="text"
                    icon={<ReloadOutlined />}
                    title="从回收站恢复"
                    onClick={() => restoreFromTrash(account)}
                  />
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    title="彻底删除"
                    onClick={() => Modal.confirm({ title: '永久删除这条回收记录？', okText: '永久删除', okButtonProps: { danger: true }, onOk: () => saveTrash(trashList.filter(row => row.trashId !== account.trashId)) })}
                  />
                </>
              ) : (
                <>
                  {/* 1. 复制密码 */}
                  <Tooltip title="一键复制密码">
                    <Button
                      type="text"
                      className="action-icon-btn"
                      icon={<CopyOutlined />}
                      onClick={(e) => handleCopyPassword(account, e)}
                    />
                  </Tooltip>

                  {/* 2. 查看详情 */}
                  <Tooltip title="查看详情">
                    <Button
                      type="text"
                      className="action-icon-btn"
                      icon={<EyeOutlined />}
                      onClick={() => {
                        setSelectedId(account.id)
                        setDetailOpen(true)
                      }}
                    />
                  </Tooltip>

                  {/* 3. 在浏览器打开 */}
                  <Tooltip title={account.link ? '在浏览器中打开' : '未设置网址'}>
                    <Button
                      type="text"
                      className="action-icon-btn"
                      icon={<ExportOutlined />}
                      disabled={!account.link}
                      onClick={(e) => handleOpenLink(account.link, e)}
                    />
                  </Tooltip>

                  {/* 4. 更多菜单 */}
                  <Dropdown
                    menu={{
                      items: [
                        { key: 'copy-user', icon: <CopyOutlined />, label: '复制用户名', disabled: !account.username },
                        {
                          key: 'favorite',
                          icon: account.favorite ? <StarFilled style={{ color: '#aa543e' }} /> : <StarOutlined />,
                          label: account.favorite ? '取消常用' : '设为常用'
                        },
                        { key: 'edit', icon: <EditOutlined />, label: '编辑账号' },
                        { type: 'divider' },
                        { key: 'delete', icon: <DeleteOutlined />, label: '删除账号', danger: true }
                      ],
                      onClick: ({ key }) => {
                        if (key === 'copy-user') handleCopyUsername(account)
                        else if (key === 'favorite') toggleFavorite(account)
                        else if (key === 'edit') openEditorFor(account)
                        else if (key === 'delete') removeAccount(account)
                      }
                    }}
                    trigger={['click']}
                  >
                    <Button
                      type="text"
                      className="action-icon-btn"
                      aria-label={`更多操作：${account.title || '未命名账号'}`}
                      icon={<MoreOutlined />}
                    />
                  </Dropdown>
                </>
              )}
            </div>
          </article>
        )
      })}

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
