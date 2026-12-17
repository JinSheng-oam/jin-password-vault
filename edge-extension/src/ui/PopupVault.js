import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Dropdown, Modal } from 'antd'
import {
  AppstoreOutlined,
  CheckOutlined,
  CloseCircleFilled,
  CloseOutlined,
  DownOutlined,
  ExclamationCircleFilled,
  ExportOutlined,
  KeyOutlined,
  LockOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
  StarFilled,
  ThunderboltOutlined,
  WarningOutlined
} from '@ant-design/icons'
import { entryType, isLoginEntry } from '../../../public/entry-policy'
import { PendingCapture } from './PendingCapture'
import { PopupCompactList } from './PopupCompactList'
import { PopupGeneratorView, PopupMoreView } from './PopupSubViews'
import { ACCOUNT_SORT_OPTIONS } from './vaultPresentation'

const LazyAccountInspector = React.lazy(() =>
  import(/* webpackChunkName: "account-inspector" */ './AccountInspector').then((mod) => ({
    default: mod.AccountInspector
  }))
)

const TYPE_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'favorite', label: '收藏' },
  { value: 'login', label: '登录' },
  { value: 'card', label: '银行卡' },
  { value: 'note', label: '便签' },
  { value: 'identity', label: '身份' }
]

const STATUS_DOT_LABELS = {
  unlocked: '已解锁',
  locked: '已锁定',
  offline: 'uTools 离线',
  unpaired: '未配对'
}

export function PopupVault({ model, actions }) {
  const {
    themeStyle,
    snapshot,
    refreshError,
    error,
    notice,
    busy,
    site,
    searchInputRef,
    query,
    favoriteOnly,
    favoriteCount,
    accountSort,
    filteredAccounts,
    sortedMatchedAccounts,
    copying,
    copiedKey,
    busyFillId,
    canFill,
    selectedAccount,
    editorOpen,
    accountDraft,
    revealedPassword,
    revealing,
    titleInputRef,
    deleteAccountOpen,
    generatorLength,
    generatorOptions,
    generatedPassword,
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
    setQuery,
    setFavoriteOnly,
    updateAccountSort,
    fill,
    copyCredential,
    openSidePanel,
    openVaultWindow,
    selectAccount,
    closeInspector,
    editSelectedAccount,
    createAccountForSite,
    toggleFavorite,
    toggleRevealPassword,
    setDeleteAccountOpen,
    updateDraft,
    saveAccount,
    deleteSelectedAccount,
    createGroup,
    changeGenerator,
    copyGeneratedPassword,
    updateThemeStyle,
    run,
    setSnapshot
  } = actions

  const [activeTab, setActiveTab] = useState('vault')
  const [typeFilter, setTypeFilter] = useState('all')
  const [activeFlatIndex, setActiveFlatIndex] = useState(-1)

  const inInspector = Boolean(selectedAccount || editorOpen)
  const trimmedQuery = query.trim()
  const isSearching = Boolean(trimmedQuery)

  const matchedIdSet = useMemo(
    () => new Set(sortedMatchedAccounts.map((item) => item.id)),
    [sortedMatchedAccounts]
  )

  const typeCounts = useMemo(() => {
    const counts = { login: 0, card: 0, note: 0, identity: 0 }
    for (const item of snapshot.accounts) {
      const type = entryType(item)
      if (Object.prototype.hasOwnProperty.call(counts, type)) counts[type] += 1
    }
    return counts
  }, [snapshot.accounts])

  const vaultSectionAccounts = useMemo(() => {
    const base = filteredAccounts
    if (typeFilter === 'all' || typeFilter === 'favorite') return base
    return base.filter((item) => entryType(item) === typeFilter)
  }, [filteredAccounts, typeFilter])

  const flatItems = useMemo(() => {
    if (isSearching) {
      return filteredAccounts.map((account) => ({
        account,
        isSiteMatch: matchedIdSet.has(account.id)
      }))
    }
    const items = []
    for (const account of sortedMatchedAccounts) {
      items.push({ account, isSiteMatch: true })
    }
    for (const account of vaultSectionAccounts) {
      items.push({ account, isSiteMatch: false })
    }
    return items
  }, [isSearching, filteredAccounts, matchedIdSet, sortedMatchedAccounts, vaultSectionAccounts])

  useEffect(() => {
    setActiveFlatIndex(-1)
  }, [trimmedQuery, typeFilter, activeTab, inInspector])

  useEffect(() => {
    const onGlobalKeyDown = (event) => {
      if (event.key === 'Escape' && inInspector) {
        event.preventDefault()
        closeInspector()
        return
      }
      if (
        event.key === '/' &&
        activeTab === 'vault' &&
        !inInspector &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        event.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown)
    return () => window.removeEventListener('keydown', onGlobalKeyDown)
  }, [activeTab, inInspector, closeInspector, searchInputRef])

  const handleSelectFilter = useCallback((nextFilter) => {
    setTypeFilter(nextFilter)
    setFavoriteOnly(nextFilter === 'favorite')
  }, [setFavoriteOnly])

  const handlePrimaryAction = useCallback((account, isSiteMatch) => {
    if (isSiteMatch && canFill && isLoginEntry(account)) {
      fill(account)
      return
    }
    selectAccount(account)
  }, [canFill, fill, selectAccount])

  const handleOpenDetail = useCallback((account) => {
    selectAccount(account)
  }, [selectAccount])

  const handleSwitchTab = useCallback((tab) => {
    if (inInspector) closeInspector()
    setActiveTab(tab)
    if (tab === 'vault') {
      window.requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [inInspector, closeInspector, searchInputRef])

  const handleCreateNew = useCallback(() => {
    setActiveTab('vault')
    createAccountForSite('login')
  }, [createAccountForSite])

  const scrollRowIntoView = (index) => {
    const row = document.querySelector(`.popup-row[data-flat-index="${index}"]`)
    row?.scrollIntoView?.({ block: 'nearest' })
  }

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Escape') {
      if (query) {
        event.preventDefault()
        event.stopPropagation()
        setQuery('')
      }
      setActiveFlatIndex(-1)
      return
    }
    if (event.key === 'ArrowDown') {
      if (flatItems.length === 0) return
      event.preventDefault()
      const nextIndex = activeFlatIndex < flatItems.length - 1 ? activeFlatIndex + 1 : 0
      setActiveFlatIndex(nextIndex)
      scrollRowIntoView(nextIndex)
      return
    }
    if (event.key === 'ArrowUp') {
      if (flatItems.length === 0) return
      event.preventDefault()
      const nextIndex = activeFlatIndex > 0 ? activeFlatIndex - 1 : flatItems.length - 1
      setActiveFlatIndex(nextIndex)
      scrollRowIntoView(nextIndex)
      return
    }
    if (event.key === 'Enter') {
      const target = flatItems[activeFlatIndex >= 0 ? activeFlatIndex : 0]
      if (!target) return
      event.preventDefault()
      handlePrimaryAction(target.account, target.isSiteMatch)
    }
  }

  const toastMessage = error || refreshError || notice
  const toastIsError = Boolean(error || refreshError)

  const openMenuProps = {
    items: [
      { key: 'sidepanel', icon: <AppstoreOutlined />, label: '在侧边栏打开', onClick: openSidePanel },
      { key: 'window', icon: <ExportOutlined />, label: '在独立窗口打开', onClick: openVaultWindow }
    ]
  }

  const currentSortLabel =
    ACCOUNT_SORT_OPTIONS.find((opt) => opt.value === accountSort)?.label || ACCOUNT_SORT_OPTIONS[0].label

  const sortMenuProps = {
    selectable: true,
    selectedKeys: [accountSort],
    items: ACCOUNT_SORT_OPTIONS.map((opt) => ({
      key: opt.value,
      label: (
        <span className="popup-sort-option">
          <span>{opt.label}</span>
          {opt.value === accountSort && <CheckOutlined className="popup-sort-check" />}
        </span>
      ),
      onClick: () => updateAccountSort(opt.value)
    }))
  }

  return (
    <div
      className={'vault-shell vault-shell-popup theme-' + themeStyle}
      data-theme-style={themeStyle}
    >
      {!inInspector && activeTab === 'vault' && (
        <header className="popup-topbar">
          <button
            type="button"
            className="popup-brand-btn"
            title={`墨匣 · ${STATUS_DOT_LABELS[snapshot.connection] || '已连接'}（点击刷新）`}
            aria-label="刷新密码库状态"
            onClick={refresh}
          >
            <span className="brand-seal">
              <span>墨</span>
            </span>
            <span className={`popup-brand-dot is-${snapshot.connection}`} aria-hidden="true" />
          </button>

          <div className="popup-search-box">
            <SearchOutlined className="popup-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="popup-search-input"
              aria-label="搜索密码库"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="搜索账号、银行卡、便签或网址"
              spellCheck={false}
              autoComplete="off"
            />
            {query ? (
              <button
                type="button"
                className="popup-search-clear"
                aria-label="清空搜索"
                onClick={() => {
                  setQuery('')
                  searchInputRef.current?.focus()
                }}
              >
                <CloseCircleFilled />
              </button>
            ) : (
              <kbd className="popup-search-kbd" aria-hidden="true">/</kbd>
            )}
          </div>

          <div className="popup-topbar-actions">
            <button
              type="button"
              className="popup-top-btn is-accent"
              title="新建条目"
              aria-label="新建条目"
              onClick={handleCreateNew}
            >
              <PlusOutlined />
            </button>
            {snapshot.connection === 'unlocked' && (
              <button
                type="button"
                className="popup-top-btn"
                title="锁定密码库"
                aria-label="锁定密码库"
                onClick={lock}
              >
                <LockOutlined />
              </button>
            )}
          </div>
        </header>
      )}

      {!inInspector && activeTab !== 'vault' && (
        <header className="popup-topbar is-subview">
          <div className="popup-subview-heading">
            <span className="brand-seal is-sm">
              <span>墨</span>
            </span>
            <strong>{activeTab === 'generator' ? '安全密码生成器' : '更多与设置'}</strong>
          </div>
          <div className="popup-topbar-actions">
            {snapshot.connection === 'unlocked' && (
              <button
                type="button"
                className="popup-top-btn"
                title="锁定密码库"
                aria-label="锁定密码库"
                onClick={lock}
              >
                <LockOutlined />
              </button>
            )}
          </div>
        </header>
      )}

      {inInspector ? (
        <main className="popup-inspector-host">
          <Suspense fallback={<div className="popup-inline-loading">正在加载详情…</div>}>
            <LazyAccountInspector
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
          </Suspense>
        </main>
      ) : activeTab === 'generator' ? (
        <main className="popup-scroll-area">
          <PopupGeneratorView
            model={{
              busy,
              canFill,
              generatorLength,
              generatorOptions,
              generatedPassword,
              copiedKey,
              snapshot
            }}
            actions={{
              changeGenerator,
              copyGeneratedPassword,
              run,
              setSnapshot
            }}
          />
        </main>
      ) : activeTab === 'more' ? (
        <main className="popup-scroll-area">
          <PopupMoreView
            model={{ snapshot, themeStyle, busy }}
            actions={{
              refresh,
              lock,
              unpair,
              setWebdavOpen,
              setSettingsOpen,
              openSidePanel,
              openVaultWindow,
              updateThemeStyle,
              run
            }}
          />
        </main>
      ) : (
        <main className="popup-scroll-area popup-vault-main">
          {snapshot.insecurePage && (
            <div className="popup-inline-banner is-warning" role="status">
              <WarningOutlined />
              <span>当前页面使用不安全的 HTTP 连接，请确认网站可信。</span>
            </div>
          )}

          <PendingCapture snapshot={snapshot} onSave={saveCapture} onDismiss={dismissCapture} busy={busy} />

          {isSearching ? (
            <section className="popup-section">
              <div className="popup-section-head">
                <span className="popup-section-label">搜索结果</span>
                <span className="popup-section-count">{filteredAccounts.length} 项</span>
              </div>
              {filteredAccounts.length > 0 ? (
                <PopupCompactList
                  accounts={filteredAccounts}
                  isSiteMatch={false}
                  indexOffset={0}
                  activeFlatIndex={activeFlatIndex}
                  canFill={canFill}
                  busyFillId={busyFillId}
                  copying={copying}
                  copiedKey={copiedKey}
                  onPrimaryAction={(account) => handlePrimaryAction(account, matchedIdSet.has(account.id))}
                  onOpenDetail={handleOpenDetail}
                  onFill={fill}
                  onCopy={copyCredential}
                  onHoverIndex={setActiveFlatIndex}
                />
              ) : (
                <div className="popup-empty-inline">
                  <span>没有找到账号，试试其他关键词</span>
                  <button type="button" className="popup-link-btn" onClick={() => setQuery('')}>
                    清空搜索
                  </button>
                </div>
              )}
            </section>
          ) : (
            <>
              <section className="popup-section popup-site-section">
                <div className="popup-section-head">
                  <div className="popup-site-meta">
                    <span className="popup-section-label">当前网站</span>
                    <span className={`popup-site-host${canFill ? '' : ' is-non-web'}`} title={site}>{site}</span>
                  </div>
                  <span className={`popup-section-count${sortedMatchedAccounts.length > 0 ? ' is-match' : ''}`}>
                    {canFill
                      ? (sortedMatchedAccounts.length > 0 ? `${sortedMatchedAccounts.length} 项匹配` : '无匹配')
                      : '非网页'}
                  </span>
                </div>

                {sortedMatchedAccounts.length > 0 ? (
                  <PopupCompactList
                    accounts={sortedMatchedAccounts}
                    isSiteMatch
                    indexOffset={0}
                    activeFlatIndex={activeFlatIndex}
                    canFill={canFill}
                    busyFillId={busyFillId}
                    copying={copying}
                    copiedKey={copiedKey}
                    onPrimaryAction={handlePrimaryAction}
                    onOpenDetail={handleOpenDetail}
                    onFill={fill}
                    onCopy={copyCredential}
                    onHoverIndex={setActiveFlatIndex}
                  />
                ) : canFill ? (
                  <div className="popup-no-match-strip">
                    <span>没有匹配当前网站的账号</span>
                    <button
                      type="button"
                      className="popup-mini-primary-btn"
                      onClick={handleCreateNew}
                    >
                      <PlusOutlined />
                      <span>为此网站新建</span>
                    </button>
                  </div>
                ) : null}
              </section>

              <section className="popup-section popup-all-section">
                <div className="popup-section-head">
                  <div className="popup-all-title-wrap">
                    <span className="popup-section-label">全部密码库</span>
                    <span className="popup-section-count">{snapshot.accounts.length}</span>
                  </div>
                  {snapshot.accounts.length > 1 && (
                    <Dropdown menu={sortMenuProps} trigger={['click']} placement="bottomRight">
                      <button
                        type="button"
                        className="popup-sort-trigger"
                        aria-label="账号排序方式"
                      >
                        <span>{currentSortLabel}</span>
                        <DownOutlined className="popup-sort-chevron" aria-hidden="true" />
                      </button>
                    </Dropdown>
                  )}
                </div>

                {snapshot.accounts.length > 0 && (
                  <div className="popup-filter-pills" role="tablist" aria-label="条目筛选">
                    {TYPE_FILTERS.map((item) => {
                      const count =
                        item.value === 'all'
                          ? snapshot.accounts.length
                          : item.value === 'favorite'
                            ? favoriteCount
                            : typeCounts[item.value] || 0
                      if (item.value !== 'all' && item.value !== 'favorite' && count === 0) return null
                      const active = typeFilter === item.value
                      return (
                        <button
                          key={item.value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`popup-pill${active ? ' is-active' : ''}`}
                          onClick={() => handleSelectFilter(item.value)}
                        >
                          {item.value === 'favorite' && <StarFilled className="popup-pill-star" />}
                          <span>{item.label}</span>
                          {item.value !== 'all' && count > 0 && <em className="popup-pill-num">{count}</em>}
                        </button>
                      )
                    })}
                  </div>
                )}

                {vaultSectionAccounts.length > 0 ? (
                  <PopupCompactList
                    accounts={vaultSectionAccounts}
                    isSiteMatch={false}
                    indexOffset={sortedMatchedAccounts.length}
                    activeFlatIndex={activeFlatIndex}
                    canFill={canFill}
                    busyFillId={busyFillId}
                    copying={copying}
                    copiedKey={copiedKey}
                    onPrimaryAction={handlePrimaryAction}
                    onOpenDetail={handleOpenDetail}
                    onFill={fill}
                    onCopy={copyCredential}
                    onHoverIndex={setActiveFlatIndex}
                  />
                ) : (
                  <div className="popup-empty-inline">
                    <span>
                      {favoriteOnly
                        ? '当前筛选范围内暂无收藏条目'
                        : snapshot.accounts.length === 0
                          ? '密码库暂无条目，点击上方 + 新建'
                          : '该分类下暂无条目'}
                    </span>
                    {typeFilter !== 'all' ? (
                      <button type="button" className="popup-link-btn" onClick={() => handleSelectFilter('all')}>
                        查看全部
                      </button>
                    ) : (
                      <button type="button" className="popup-link-btn" onClick={handleCreateNew}>
                        立即新建
                      </button>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      )}

      {toastMessage && (
        <div
          className={`popup-toast${toastIsError ? ' is-error' : ' is-success'}`}
          role={toastIsError ? 'alert' : 'status'}
        >
          {toastIsError && <ExclamationCircleFilled />}
          <span className="popup-toast-text">{toastMessage}</span>
          <button
            type="button"
            className="popup-toast-close"
            aria-label="关闭提示"
            onClick={() => {
              setError('')
              setNotice('')
            }}
          >
            <CloseOutlined />
          </button>
        </div>
      )}

      <nav className="popup-tabbar" aria-label="扩展导航">
        <button
          type="button"
          className={`popup-tab-btn${activeTab === 'vault' && !inInspector ? ' is-active' : ''}`}
          aria-label="密码库"
          aria-current={activeTab === 'vault' && !inInspector ? 'page' : undefined}
          onClick={() => handleSwitchTab('vault')}
        >
          <KeyOutlined aria-hidden="true" />
          <span>密码库</span>
        </button>
        <button
          type="button"
          className={`popup-tab-btn${activeTab === 'generator' && !inInspector ? ' is-active' : ''}`}
          aria-label="生成器"
          aria-current={activeTab === 'generator' && !inInspector ? 'page' : undefined}
          onClick={() => handleSwitchTab('generator')}
        >
          <ThunderboltOutlined aria-hidden="true" />
          <span>生成器</span>
        </button>
        <button
          type="button"
          className={`popup-tab-btn${activeTab === 'more' && !inInspector ? ' is-active' : ''}`}
          aria-label="更多"
          aria-current={activeTab === 'more' && !inInspector ? 'page' : undefined}
          onClick={() => handleSwitchTab('more')}
        >
          <SettingOutlined aria-hidden="true" />
          <span>更多</span>
        </button>
        <span className="popup-tab-divider" aria-hidden="true" />
        <Dropdown trigger={['click']} placement="topRight" menu={openMenuProps}>
          <button
            type="button"
            className="popup-tab-expand vault-open-menu"
            aria-label="选择密码库打开方式"
            title="在侧边栏或独立窗口打开"
          >
            <ExportOutlined />
          </button>
        </Dropdown>
      </nav>

      <Modal
        open={deleteAccountOpen}
        title="确认删除条目"
        okText="确认删除"
        okType="danger"
        cancelText="取消"
        confirmLoading={busy}
        onCancel={() => setDeleteAccountOpen(false)}
        onOk={deleteSelectedAccount}
      >
        <p>确定删除「{accountDraft.title || '未命名条目'}」？删除后将进入回收站。</p>
      </Modal>

      {sharedDialogs}
    </div>
  )
}
