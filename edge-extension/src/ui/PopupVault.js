import React from 'react'
import { ShellHeader } from './ShellHeader'
import { Alert, Button, Dropdown, Input, Radio, Select } from 'antd'
import { PendingCapture } from './PendingCapture'
import {
  AppstoreOutlined,
  DownOutlined,
  ExportOutlined,
  KeyOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined
} from '@ant-design/icons'
import { AccountMatchList } from './AccountMatchList'
import { ACCOUNT_SORT_OPTIONS } from './vaultPresentation'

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
    popupScope,
    filteredAccounts,
    sortedMatchedAccounts,
    copying,
    busyFillId,
    canFill,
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
    setPopupScope,
    fill,
    copyCredential,
    openGenerator,
    openSidePanel,
    openVaultWindow
  } = actions
  const browsingAll = Boolean(query.trim()) || popupScope === 'all'
  return (
    <div className={'vault-shell vault-shell-popup theme-' + themeStyle} data-theme-style={themeStyle}>
      <ShellHeader
        snapshot={snapshot}
        onRefresh={refresh}
        onLock={lock}
        onUnpair={unpair}
        onWebdav={() => setWebdavOpen(true)}
        onSettings={() => setSettingsOpen(true)}
        compact
      />
      <main className="popup-content">
        {refreshError && <Alert type="error" showIcon message={refreshError} />}
        {error && <Alert type="error" showIcon closable onClose={() => setError('')} message={error} />}
        {notice && <Alert type="success" showIcon closable onClose={() => setNotice('')} message={notice} />}
        {snapshot.insecurePage && (
          <Alert type="warning" showIcon message="当前页面使用不安全的 HTTP 连接，请确认网站可信。" />
        )}
        <PendingCapture snapshot={snapshot} onSave={saveCapture} onDismiss={dismissCapture} busy={busy} />
        <div className="popup-site-card">
          <div className="popup-site-header">
            <div className="popup-section-title">当前网站</div>
            <span className="popup-site-badge">
              {canFill
                ? (sortedMatchedAccounts.length > 0
                  ? `${sortedMatchedAccounts.length} 项匹配`
                  : '无匹配')
                : '非网页'}
            </span>
          </div>
          <div className="popup-site" title={site}>
            {site}
          </div>
        </div>
        <Input
          ref={searchInputRef}
          aria-label="搜索密码库"
          prefix={<SearchOutlined />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault()
              event.stopPropagation()
              setQuery('')
            }
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              document.querySelector('.match-item button:not(:disabled)')?.focus()
            }
            if (event.key === 'Enter') {
              const firstFill = document.querySelector('.match-item .ant-btn-primary:not(:disabled)')
              if (firstFill) {
                event.preventDefault()
                firstFill.click()
              }
            }
          }}
          placeholder="搜索标题、用户名或网址"
          allowClear
        />
        {!query.trim() && (
          <Radio.Group
            className="popup-scope"
            aria-label="账号范围"
            optionType="button"
            buttonStyle="solid"
            value={popupScope}
            onChange={(event) => setPopupScope(event.target.value)}
            options={[
              { label: `网站匹配 ${snapshot.matchedAccounts.length}`, value: 'site' },
              { label: `全部账号 ${snapshot.accounts.length}`, value: 'all' }
            ]}
          />
        )}
        {query.trim() && (
          <div className="popup-search-summary" role="status">
            密码库搜索结果 · {filteredAccounts.length} 个账号
          </div>
        )}
        {browsingAll && snapshot.accounts.length > 0 && (
          <div className="popup-all-toolbar">
            <Button
              size="small"
              type={favoriteOnly ? 'primary' : 'default'}
              className={`popup-filter-pill ${favoriteOnly ? 'is-active' : ''}`}
              aria-pressed={favoriteOnly}
              icon={favoriteOnly ? <StarFilled /> : <StarOutlined />}
              onClick={() => setFavoriteOnly((current) => !current)}
            >
              收藏{favoriteCount > 0 ? ` ${favoriteCount}` : ''}
            </Button>
            <Select
              size="small"
              className="popup-sort-select"
              aria-label="账号排序方式"
              value={accountSort}
              onChange={updateAccountSort}
              options={ACCOUNT_SORT_OPTIONS}
            />
          </div>
        )}
        <AccountMatchList
          accounts={browsingAll ? filteredAccounts : sortedMatchedAccounts}
          onFill={fill}
          onCopy={copyCredential}
          copying={copying}
          busyId={busyFillId}
          canFill={canFill}
          searching={Boolean(query.trim())}
          onSearch={() => searchInputRef.current?.focus()}
          allAccounts={popupScope === 'all'}
          favoriteOnly={browsingAll && favoriteOnly}
          onClearFavorite={() => setFavoriteOnly(false)}
        />
      </main>
      <footer className="popup-footer">
        <Button icon={<KeyOutlined />} onClick={openGenerator}>
          生成密码
        </Button>
        <Dropdown
          trigger={['click']}
          placement="topRight"
          menu={{
            items: [
              { key: 'sidepanel', icon: <AppstoreOutlined />, label: '在侧边栏打开', onClick: openSidePanel },
              { key: 'window', icon: <ExportOutlined />, label: '在独立窗口打开', onClick: openVaultWindow }
            ]
          }}
        >
          <Button className="vault-open-menu" type="primary" aria-label="选择密码库打开方式" icon={<KeyOutlined />}>
            打开密码库 <DownOutlined />
          </Button>
        </Dropdown>
      </footer>
      {sharedDialogs}
    </div>
  )
}
