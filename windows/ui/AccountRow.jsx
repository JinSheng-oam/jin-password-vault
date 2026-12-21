import React from 'react'
import { Button, Checkbox, Dropdown, Modal, Tooltip } from 'antd'
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeOutlined,
  MoreOutlined,
  ReloadOutlined,
  StarFilled,
  StarOutlined
} from '@ant-design/icons'
import { extractTags } from '../vault/tags'
import { entryType, isLoginEntry, typeLabel } from '../../public/entry-policy'
import { AccountMark } from './AccountMark'
import { groupTone } from './groupIcons'

export const AccountRow = React.memo(function AccountRow({
  account,
  isSelected,
  isChecked,
  detailOpen,
  viewTrash,
  visible,
  groupName,
  actionsRef,
  modelRef
}) {
  const accountTags = extractTags(account)
  const isLogin = isLoginEntry(account)
  const currentType = entryType(account)
  return (
    <article
      className={'account-row' + (isSelected ? ' selected' : '')}
      tabIndex={0}
      aria-label={account.title || '未命名账号'}
      draggable={!viewTrash}
      onDragStart={(e) => {
        const selectedIds = modelRef.current.selectedIds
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
        if (viewTrash) { actionsRef.current.setDetailOpen(false); return }
        actionsRef.current.setSelectedId(account.id)
        actionsRef.current.setDetailOpen(true)
      }}
      onKeyDown={(e) => {
        if (viewTrash || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (isSelected && detailOpen) {
            actionsRef.current.setDetailOpen(false)
            actionsRef.current.setSelectedId('')
          } else {
            actionsRef.current.setSelectedId(account.id)
            actionsRef.current.setDetailOpen(true)
          }
        }
      }}
    >
      <span className="select-column" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          checked={isChecked}
          onChange={() => actionsRef.current.toggleAccount(account.id)}
          aria-label={'选择' + (account.title || '未命名账号')}
        />
      </span>

      {visible.has('title') && <div
        className="account-name"
        onClick={(e) => {
          if (isSelected && detailOpen) {
            e.stopPropagation()
            actionsRef.current.setDetailOpen(false)
            actionsRef.current.setSelectedId('')
            return
          }
          actionsRef.current.setSelectedId(account.id)
          actionsRef.current.setDetailOpen(true)
        }}
      >
        <AccountMark account={account} />
        <div className="account-title-wrap">
          <span className="account-title-text">
            {account.title || '未命名账号'}
            {currentType !== 'login' && (
              <span className="row-tag-badge" style={{ marginLeft: 6, cursor: 'default' }}>{typeLabel(account)}</span>
            )}
            {isLogin && account.hasTotp && (
              <span className="row-tag-badge" style={{ marginLeft: 6, cursor: 'default' }}>2FA</span>
            )}
            {isLogin && Array.isArray(account.passkeys) && account.passkeys.length > 0 && (
              <span className="row-tag-badge" style={{ marginLeft: 6, cursor: 'default' }}>通行密钥</span>
            )}
          </span>
          {accountTags.length > 0 && (
            <div className="account-row-tags">
              {accountTags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="row-tag-badge"
                  onClick={(e) => {
                    e.stopPropagation()
                    actionsRef.current.toggleTagFilter(tag)
                  }}
                  title={'按 #' + tag + ' 过滤'}
                >
                  #{tag}
                </span>
              ))}
              {accountTags.length > 3 && <span className="row-tag-more">+{accountTags.length - 3}</span>}
            </div>
          )}
        </div>
      </div>}

      {visible.has('username') && <span className="account-user">{account.username || <i className="empty-placeholder">未填写</i>}</span>}
      {visible.has('link') && (
        <a className="account-link" href="#" title={account.link} onClick={(e) => actionsRef.current.handleOpenLink(account.link, e)}>
          {account.link || '—'}
        </a>
      )}

      {visible.has('group') && <span className="account-group">
        <span
          className={'account-group-tag tone-' + groupTone(account.groupId)}
          title={account.groupPath?.join(' / ')}
        >
          {account.groupPath?.at(-1) || groupName || '未分组'}
        </span>
      </span>}

      {visible.has('lastUsedAt') && <span className="account-updated">{actionsRef.current.formatDate(account.lastUsedAt)}</span>}
      {visible.has('createAt') && <span className="account-created">{actionsRef.current.formatDate(account.createAt)}</span>}
      {visible.has('remark') && <span className="account-remark">{account.remark || '—'}</span>}

      {!detailOpen && <div className="row-actions" onClick={(e) => e.stopPropagation()}>
        {viewTrash ? (
          <>
            <Button
              type="text"
              aria-label="从回收站恢复"
              icon={<ReloadOutlined />}
              title="从回收站恢复"
              onClick={() => actionsRef.current.restoreFromTrash(account)}
            />
            <Button
              type="text"
              danger
              aria-label="彻底删除"
              icon={<DeleteOutlined />}
              title="彻底删除"
              onClick={() => Modal.confirm({
                title: '永久删除这条回收记录？',
                okText: '永久删除',
                cancelText: '取消',
                okButtonProps: { danger: true },
                onOk: () => actionsRef.current.saveTrash(
                  modelRef.current.trashList.filter(row => row.trashId !== account.trashId)
                )
              })}
            />
          </>
        ) : (
          <>
            {isLogin && (
              <Tooltip title="一键复制密码">
                <Button
                  type="text"
                  aria-label="一键复制密码"
                  className="action-icon-btn"
                  icon={<CopyOutlined />}
                  onClick={(e) => actionsRef.current.handleCopyPassword(account, e)}
                />
              </Tooltip>
            )}
            <Tooltip title="查看详情">
              <Button
                type="text"
                aria-label="查看详情"
                className="action-icon-btn"
                icon={<EyeOutlined />}
                onClick={() => {
                  actionsRef.current.setSelectedId(account.id)
                  actionsRef.current.setDetailOpen(true)
                }}
              />
            </Tooltip>
            <Tooltip title={account.link ? '在浏览器中打开' : '未设置网址'}>
              <Button
                type="text"
                aria-label="在浏览器中打开"
                className="action-icon-btn"
                icon={<ExportOutlined />}
                disabled={!account.link}
                onClick={(e) => actionsRef.current.handleOpenLink(account.link, e)}
              />
            </Tooltip>
            <Dropdown
              menu={{
                items: [
                  { key: 'copy-user', icon: <CopyOutlined />, label: '复制用户名', disabled: !account.username },
                  {
                    key: 'favorite',
                    icon: account.favorite ? <StarFilled className="star-active" /> : <StarOutlined />,
                    label: account.favorite ? '取消常用' : '设为常用'
                  },
                  { key: 'edit', icon: <EditOutlined />, label: '编辑账号' },
                  { type: 'divider' },
                  { key: 'delete', icon: <DeleteOutlined />, label: '删除账号', danger: true }
                ],
                onClick: ({ key }) => {
                  const actions = actionsRef.current
                  if (key === 'copy-user') actions.handleCopyUsername(account)
                  else if (key === 'favorite') actions.toggleFavorite(account)
                  else if (key === 'edit') actions.openEditorFor(account)
                  else if (key === 'delete') actions.removeAccount(account)
                }
              }}
              trigger={['click']}
            >
              <Button
                type="text"
                className="action-icon-btn"
                aria-label={'更多操作：' + (account.title || '未命名账号')}
                icon={<MoreOutlined />}
              />
            </Dropdown>
          </>
        )}
      </div>}
    </article>
  )
})
