import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ShellHeader } from './ShellHeader'
import { Alert, Button, Dropdown, Empty, Input, Modal, Select } from 'antd'
import { PendingCapture } from './PendingCapture'
import { AccountMatchList } from './AccountMatchList'
import {
  AppstoreOutlined,
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  FolderOutlined,
  KeyOutlined,
  LeftOutlined,
  MoreOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  StarFilled,
  UploadOutlined
} from '@ant-design/icons'
import { ACCOUNT_SORT_OPTIONS } from './vaultPresentation'
import { AccountMark } from '../service-icons'
import { AccountInspector } from './AccountInspector'
import { BrowserImportPreview } from './BrowserImportPreview'

const ACCOUNT_ROW_HEIGHT = 72
const ACCOUNT_ROW_OVERSCAN = 8

const AccountRowItem = React.memo(function AccountRowItem ({
  account,
  groupName,
  index,
  selected,
  rowRefs,
  onKeyDown,
  onSelect
}) {
  return (
    <button
      ref={node => {
        if (node) rowRefs.current.set(account.id, node)
        else rowRefs.current.delete(account.id)
      }}
      type="button"
      aria-pressed={selected}
      className={'account-row' + (selected ? ' is-active' : '')}
      onKeyDown={event => onKeyDown(event, index)}
      onClick={() => onSelect(account)}
    >
      <div className="account-row-head">
        <AccountMark account={account} />
        <div className="account-row-content">
          <span className="account-row-title">
            <strong>{account.title || '未命名账号'}</strong>
            {account.favorite && <StarFilled className="account-row-favorite" aria-label="已收藏" />}
          </span>
          <span className="account-row-user">{account.username || '未填写用户名'}</span>
          <span className="account-row-link">
            {account.link || (account.groupPath || []).join(' / ') || '未设置登录地址'}
          </span>
        </div>
        <span className="account-group-tag" title={account.groupPath?.join(' / ')}>
          {account.groupPath?.at(-1) || groupName || '未分组'}
        </span>
      </div>
    </button>
  )
})

function VirtualAccountList ({ accounts, groupNames, selectedAccountId, resetKey, onSelect }) {
  const viewportRef = useRef(null)
  const rowRefs = useRef(new Map())
  const pendingFocusId = useRef('')
  const [range, setRange] = useState({ start: 0, end: 24 })
  const updateRange = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const start = Math.max(0, Math.floor(viewport.scrollTop / ACCOUNT_ROW_HEIGHT) - ACCOUNT_ROW_OVERSCAN)
    const end = Math.min(
      accounts.length,
      Math.ceil((viewport.scrollTop + viewport.clientHeight) / ACCOUNT_ROW_HEIGHT) + ACCOUNT_ROW_OVERSCAN
    )
    setRange(current => current.start === start && current.end === end ? current : { start, end })
  }, [accounts.length])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return undefined
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateRange) : null
    observer?.observe(viewport)
    window.addEventListener('resize', updateRange)
    updateRange()
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', updateRange)
    }
  }, [updateRange])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    viewport.scrollTop = 0
    pendingFocusId.current = ''
    updateRange()
  }, [resetKey, updateRange])

  useEffect(() => {
    const id = pendingFocusId.current
    if (!id) return
    const row = rowRefs.current.get(id)
    if (!row) return
    pendingFocusId.current = ''
    row.focus()
  }, [range])

  const onRowKeyDown = useCallback((event, index) => {
    const viewport = viewportRef.current
    if (!viewport || !accounts.length) return
    const pageRows = Math.max(1, Math.floor(viewport.clientHeight / ACCOUNT_ROW_HEIGHT))
    const nextIndex = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? accounts.length - 1
        : event.key === 'PageUp'
          ? Math.max(0, index - pageRows)
          : event.key === 'PageDown'
            ? Math.min(accounts.length - 1, index + pageRows)
            : event.key === 'ArrowUp'
              ? index - 1
              : event.key === 'ArrowDown'
                ? index + 1
                : index
    if (nextIndex === index || nextIndex < 0 || nextIndex >= accounts.length) return
    event.preventDefault()
    const next = accounts[nextIndex]
    const nextRow = rowRefs.current.get(next.id)
    if (nextRow) {
      nextRow.focus()
      return
    }
    pendingFocusId.current = next.id
    viewport.scrollTop = nextIndex * ACCOUNT_ROW_HEIGHT
    updateRange()
  }, [accounts, updateRange])

  const start = Math.min(range.start, accounts.length)
  const end = Math.min(Math.max(start, range.end), accounts.length)
  const visibleAccounts = accounts.slice(start, end)

  return (
    <div ref={viewportRef} className="account-list-scroll" onScroll={updateRange}>
      <div aria-hidden="true" style={{ height: start * ACCOUNT_ROW_HEIGHT }} />
      {visibleAccounts.map((account, offset) => (
        <AccountRowItem
          key={account.id}
          account={account}
          groupName={groupNames.get(account.groupId)}
          index={start + offset}
          selected={selectedAccountId === account.id}
          rowRefs={rowRefs}
          onKeyDown={onRowKeyDown}
          onSelect={onSelect}
        />
      ))}
      <div aria-hidden="true" style={{ height: (accounts.length - end) * ACCOUNT_ROW_HEIGHT }} />
    </div>
  )
}

export function FullVault({ model, actions }) {
  const {
    themeStyle,
    snapshot,
    editorOpen,
    selectedAccount,
    refreshError,
    error,
    notice,
    busy,
    canFill,
    site,
    sortedMatchedAccounts,
    copying,
    busyFillId,
    searchInputRef,
    query,
    importInputRef,
    groupFilter,
    currentGroup,
    filteredAccounts,
    accountSort,
    accountDraft,
    revealedPassword,
    revealing,
    titleInputRef,
    deleteAccountOpen,
    groupDialog,
    groupName,
    groupDelete,
    importPreview,
    importGroupId,
    sharedDialogs
  } = model
  const {
    refresh,
    lock,
    unpair,
    setWebdavOpen,
    setSettingsOpen,
    setError,
    setNotice,
    saveCapture,
    dismissCapture,
    fill,
    copyCredential,
    setQuery,
    createAccount,
    openGenerator,
    exportBackup,
    chooseImportFile,
    setGroupFilter,
    setGroupDialog,
    setGroupName,
    setGroupDelete,
    updateAccountSort,
    emptyAccountHint,
    selectAccount,
    closeInspector,
    editSelectedAccount,
    toggleFavorite,
    toggleRevealPassword,
    setDeleteAccountOpen,
    updateDraft,
    saveAccount,
    deleteSelectedAccount,
    createGroup,
    saveGroup,
    deleteGroup,
    setImportPreview,
    commitImport,
    setImportGroupId
  } = actions

  const groupTabsRef = useRef(null)
  const [scrollState, setScrollState] = useState({ canScrollLeft: false, canScrollRight: false })

  const checkScroll = useCallback(() => {
    const el = groupTabsRef.current
    if (!el) return
    const canScrollLeft = el.scrollLeft > 2
    const canScrollRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setScrollState((prev) =>
      prev.canScrollLeft !== canScrollLeft || prev.canScrollRight !== canScrollRight
        ? { canScrollLeft, canScrollRight }
        : prev
    )
  }, [])

  useEffect(() => {
    checkScroll()
    const onResize = () => checkScroll()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [checkScroll, snapshot.groups])

  useEffect(() => {
    const activeEl = groupTabsRef.current?.querySelector('button.is-active')
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
    checkScroll()
  }, [groupFilter, snapshot.groups, checkScroll])

  const groupDescendantMap = useMemo(() => {
    const map = new Map()
    for (const group of snapshot.groups) {
      const ids = new Set([group.id])
      const collect = (id) => {
        for (const g of snapshot.groups) {
          if (g.parentId === id && !ids.has(g.id)) {
            ids.add(g.id)
            collect(g.id)
          }
        }
      }
      collect(group.id)
      map.set(group.id, ids)
    }
    return map
  }, [snapshot.groups])

  const groupNameById = useMemo(
    () => new Map(snapshot.groups.map(group => [group.id, group.name])),
    [snapshot.groups]
  )

  const getGroupAccountCount = useCallback(
    (groupId) => {
      if (!groupId) return snapshot.accounts.length
      const ids = groupDescendantMap.get(groupId)
      if (!ids) return snapshot.accounts.filter((a) => a.groupId === groupId).length
      return snapshot.accounts.filter((a) => ids.has(a.groupId)).length
    },
    [groupDescendantMap, snapshot.accounts]
  )

  const flattenedGroupList = useMemo(() => {
    const byId = new Map()
    const roots = []
    for (const group of snapshot.groups) {
      byId.set(group.id, { ...group, children: [] })
    }
    for (const group of snapshot.groups) {
      const item = byId.get(group.id)
      if (group.parentId && byId.has(group.parentId)) {
        byId.get(group.parentId).children.push(item)
      } else {
        roots.push(item)
      }
    }
    const list = []
    const traverse = (items, depth = 0) => {
      for (const item of items) {
        list.push({ ...item, depth })
        if (item.children && item.children.length > 0) {
          traverse(item.children, depth + 1)
        }
      }
    }
    traverse(roots)
    return list
  }, [snapshot.groups])

  const groupMenuItems = useMemo(() => {
    const items = [
      {
        key: 'group:all',
        label: (
          <div className={'group-dropdown-item' + (!groupFilter ? ' is-active' : '')}>
            <span className="group-dropdown-label">
              <AppstoreOutlined style={{ fontSize: 13 }} />
              全部账号
            </span>
            <span className="group-dropdown-count">{snapshot.accounts.length}</span>
            {!groupFilter && <CheckOutlined style={{ fontSize: 11, marginLeft: 4 }} />}
          </div>
        ),
        onClick: () => setGroupFilter('')
      }
    ]

    if (flattenedGroupList.length > 0) {
      items.push({ type: 'divider' })
      for (const g of flattenedGroupList) {
        const isCurrent = groupFilter === g.id
        const count = getGroupAccountCount(g.id)
        items.push({
          key: 'group:' + g.id,
          label: (
            <div
              className={'group-dropdown-item' + (isCurrent ? ' is-active' : '')}
              style={{ paddingLeft: g.depth > 0 ? g.depth * 14 : undefined }}
            >
              <span className="group-dropdown-label" title={g.name}>
                <FolderOutlined style={{ fontSize: 13, color: isCurrent ? 'var(--vault-primary)' : undefined }} />
                <span>{g.depth > 0 ? `└ ${g.name}` : g.name}</span>
              </span>
              <span className="group-dropdown-count">{count}</span>
              {isCurrent && <CheckOutlined style={{ fontSize: 11, marginLeft: 4 }} />}
            </div>
          ),
          onClick: () => setGroupFilter(g.id)
        })
      }
    }

    items.push(
      { type: 'divider' },
      {
        key: 'action:create',
        label: '新建分组',
        icon: <PlusOutlined />,
        onClick: () => {
          setGroupDialog({})
          setGroupName('')
        }
      },
      {
        key: 'action:edit',
        label: '编辑当前分组',
        icon: <EditOutlined />,
        disabled: !currentGroup,
        onClick: () => {
          setGroupDialog(currentGroup)
          setGroupName(currentGroup.name)
        }
      },
      {
        key: 'action:delete',
        label: '删除当前分组',
        icon: <DeleteOutlined />,
        danger: true,
        disabled: !currentGroup,
        onClick: () => setGroupDelete(currentGroup)
      }
    )

    return items
  }, [
    groupFilter,
    snapshot.accounts.length,
    flattenedGroupList,
    getGroupAccountCount,
    setGroupFilter,
    setGroupDialog,
    setGroupName,
    setGroupDelete,
    currentGroup
  ])
  return (
    <div className={'vault-shell vault-shell-sidepanel theme-' + themeStyle} data-theme-style={themeStyle}>
      <ShellHeader
        snapshot={snapshot}
        onRefresh={refresh}
        onLock={lock}
        onUnpair={unpair}
        onWebdav={() => setWebdavOpen(true)}
        onSettings={() => setSettingsOpen(true)}
      />
      <main
        className={'sidepanel-content' + (editorOpen ? ' is-editing' : '') + (selectedAccount ? ' is-inspecting' : '')}
      >
        {refreshError && <Alert type="error" showIcon message={refreshError} />}
        {error && <Alert type="error" showIcon closable onClose={() => setError('')} message={error} />}
        {notice && <Alert type="success" showIcon closable onClose={() => setNotice('')} message={notice} />}
        {snapshot.insecurePage && (
          <Alert type="warning" showIcon message="当前标签页使用 HTTP，填充前请核对网站地址。" />
        )}
        <PendingCapture snapshot={snapshot} onSave={saveCapture} onDismiss={dismissCapture} busy={busy} />
        {canFill && (
          <section className="site-quick-access" aria-label="当前网站快捷操作">
            <div className="site-quick-heading">
              <strong>当前网站</strong>
              <span title={site}>{site}</span>
              <small>
                {snapshot.matchedAccounts.length ? `匹配 ${snapshot.matchedAccounts.length} 个账号` : '暂无同源账号'}
              </small>
            </div>
            {snapshot.matchedAccounts.length ? (
              <AccountMatchList
                accounts={sortedMatchedAccounts}
                onFill={fill}
                onCopy={copyCredential}
                copying={copying}
                busyId={busyFillId}
                canFill={canFill}
              />
            ) : (
              <p className="site-no-match">可搜索全部账号。</p>
            )}
          </section>
        )}
        <div className="vault-toolbar">
          <Input
            ref={searchInputRef}
            aria-label="搜索密码库"
            prefix={<SearchOutlined />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索标题、用户名或网址"
            allowClear
          />
          <div className="vault-toolbar-actions">
            <Button type="primary" icon={<PlusOutlined />} onClick={createAccount}>
              新增账号
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'generate', icon: <KeyOutlined />, label: '生成密码', onClick: openGenerator },
                  {
                    key: 'import',
                    icon: <UploadOutlined />,
                    label: '导入 CSV',
                    onClick: () => importInputRef.current?.click()
                  },
                  { key: 'export', icon: <ExportOutlined />, label: '导出备份', onClick: exportBackup }
                ]
              }}
            >
              <Button icon={<MoreOutlined />} aria-label="更多密码库操作">
                更多
              </Button>
            </Dropdown>
            <input
              ref={importInputRef}
              className="visually-hidden-file"
              type="file"
              tabIndex={-1}
              aria-hidden="true"
              accept=".csv,text/csv"
              onChange={chooseImportFile}
            />
          </div>
        </div>
        <div className="group-navigation">
          <div
            className={
              'group-tabs-shell' +
              (scrollState.canScrollLeft ? ' has-left' : '') +
              (scrollState.canScrollRight ? ' has-right' : '')
            }
          >
            {scrollState.canScrollLeft && (
              <button
                type="button"
                className="group-tab-scroll-btn left"
                aria-label="向左滚动分组"
                onClick={() => groupTabsRef.current?.scrollBy({ left: -140, behavior: 'smooth' })}
              >
                <LeftOutlined />
              </button>
            )}
            <nav
              ref={groupTabsRef}
              className="group-tabs"
              aria-label="分组筛选"
              onScroll={checkScroll}
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY
                }
              }}
            >
              <button
                type="button"
                aria-pressed={!groupFilter}
                className={!groupFilter ? 'is-active' : ''}
                onClick={() => setGroupFilter('')}
              >
                全部账号 <span>{snapshot.accounts.length}</span>
              </button>
              {snapshot.groups.map((group) => {
                const count = getGroupAccountCount(group.id)
                return (
                  <button
                    type="button"
                    key={group.id}
                    aria-pressed={groupFilter === group.id}
                    className={groupFilter === group.id ? 'is-active' : ''}
                    onClick={() => setGroupFilter(group.id)}
                    title={group.name}
                  >
                    {group.name}
                    <span>{count}</span>
                  </button>
                )
              })}
            </nav>
            {scrollState.canScrollRight && (
              <button
                type="button"
                className="group-tab-scroll-btn right"
                aria-label="向右滚动分组"
                onClick={() => groupTabsRef.current?.scrollBy({ left: 140, behavior: 'smooth' })}
              >
                <RightOutlined />
              </button>
            )}
          </div>
          <Dropdown trigger={['click']} menu={{ items: groupMenuItems }} placement="bottomRight">
            <Button
              className={'group-manage' + (groupFilter ? ' is-filtered' : '')}
              aria-label="管理分组"
              title={currentGroup ? `当前分组：${currentGroup.name}（点击切换或管理）` : '全部分组与管理'}
              icon={<MoreOutlined />}
            />
          </Dropdown>
        </div>
        <div className="vault-workspace">
          <section className="account-list-panel" aria-label="账号列表">
            <div className="panel-heading panel-heading-split">
              <div className="panel-heading-main">
                <strong>账号</strong>
                <span>{filteredAccounts.length}</span>
              </div>
              <Select
                size="small"
                className="account-sort-select"
                aria-label="账号排序方式"
                value={accountSort}
                onChange={updateAccountSort}
                options={ACCOUNT_SORT_OPTIONS}
              />
            </div>
            {filteredAccounts.length === 0 ? (
              <div className="account-list-scroll">
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyAccountHint()} />
              </div>
            ) : (
              <VirtualAccountList
                accounts={filteredAccounts}
                groupNames={groupNameById}
                selectedAccountId={selectedAccount?.id || ''}
                resetKey={JSON.stringify([query, groupFilter, accountSort])}
                onSelect={selectAccount}
              />
            )}
          </section>
          <AccountInspector
            model={{
              editorOpen,
              accountDraft,
              revealedPassword,
              revealing,
              canFill,
              busyFillId,
              snapshot,
              titleInputRef,
              busy,
              selectedAccount,
              copying
            }}
            actions={{
              closeInspector,
              editSelectedAccount,
              toggleFavorite,
              copyCredential,
              toggleRevealPassword,
              fill,
              setDeleteAccountOpen,
              updateDraft,
              saveAccount,
              createGroup
            }}
          />
        </div>
      </main>
      <Modal
        open={deleteAccountOpen}
        title="确认删除账号？"
        okText="确认删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onCancel={() => setDeleteAccountOpen(false)}
        onOk={deleteSelectedAccount}
      >
        此操作会从当前密码库删除“{accountDraft.title || '未命名账号'}”，无法撤销。
      </Modal>
      <Modal
        open={Boolean(groupDialog)}
        title={groupDialog && groupDialog.id ? '编辑分组' : '新建分组'}
        okText="保存"
        cancelText="取消"
        onCancel={() => setGroupDialog(null)}
        onOk={saveGroup}
      >
        <label className="modal-field-label" htmlFor="group-name">
          分组名称
        </label>
        <Input id="group-name" value={groupName} onChange={(event) => setGroupName(event.target.value)} autoFocus />
      </Modal>
      <Modal
        open={Boolean(groupDelete)}
        title="确认删除分组？"
        okText="确认删除"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        onCancel={() => setGroupDelete(null)}
        onOk={deleteGroup}
      >
        仅可删除不含账号和子分组的空分组。
      </Modal>
      <BrowserImportPreview
        model={{ snapshot, importPreview, importGroupId, busy, error }}
        actions={{ setImportPreview, commitImport, setImportGroupId }}
      />
      {sharedDialogs}
    </div>
  )
}
