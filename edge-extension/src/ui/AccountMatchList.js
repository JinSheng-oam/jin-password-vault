import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Empty } from 'antd'
import { CopyOutlined, FolderOutlined, KeyOutlined, LoginOutlined, SafetyCertificateOutlined, StarFilled } from '@ant-design/icons'
import { isLoginEntry } from '../../../public/entry-policy'
import { AccountMark } from '../../../web-shared/service-icons'

const VIRTUALIZE_THRESHOLD = 24
const DEFAULT_MATCH_ROW_PITCH = 104
const MATCH_OVERSCAN = 4

const MatchRow = React.memo(({
  account,
  allAccounts,
  fillLoading,
  copyUserLoading,
  copyPassLoading,
  copyTotpLoading,
  fillDisabled,
  copyUserDisabled,
  copyPassDisabled,
  copyTotpDisabled,
  onFill,
  onCopy
}) => {
  const groupLabel = (account.groupPath || []).join(' / ')
  const canCopyTotp = Boolean(account.hasTotp && isLoginEntry(account))
  return (
    <div className="match-item">
      <div className="match-item-head">
        <AccountMark account={account} />
        <div className="match-item-content">
          <div className="match-item-title-row">
            <strong title={account.title}>
              {account.favorite && <StarFilled className="match-item-favorite" aria-label="已收藏" />}
              <span className="match-item-title-text">{account.title || '未命名账号'}</span>
            </strong>
            {allAccounts && groupLabel && (
              <span className="match-item-group-pill" title={groupLabel}>
                <FolderOutlined />
                <span>{groupLabel}</span>
              </span>
            )}
          </div>
          <span title={account.username}>{account.username || '未填写用户名'}</span>
          <span className="match-item-meta" title={account.link || groupLabel}>
            {account.link || groupLabel || '未设置登录地址'}
          </span>
        </div>
      </div>
      <div className="match-item-actions">
        <Button
          type="primary"
          icon={<LoginOutlined />}
          loading={fillLoading}
          disabled={fillDisabled}
          onClick={() => onFill(account)}
        >
          填充
        </Button>
        <Button
          icon={<CopyOutlined />}
          aria-label={`复制用户名：${account.title || '未命名账号'}`}
          loading={copyUserLoading}
          disabled={copyUserDisabled}
          onClick={() => onCopy(account, 'username')}
        >
          用户名
        </Button>
        <Button
          icon={<KeyOutlined />}
          aria-label={`复制密码：${account.title || '未命名账号'}`}
          loading={copyPassLoading}
          disabled={copyPassDisabled}
          onClick={() => onCopy(account, 'password')}
        >
          密码
        </Button>
        {canCopyTotp && (
          <Button
            icon={<SafetyCertificateOutlined />}
            aria-label={`复制验证码：${account.title || '未命名账号'}`}
            loading={copyTotpLoading}
            disabled={copyTotpDisabled}
            onClick={() => onCopy(account, 'totp')}
          >
            验证码
          </Button>
        )}
      </div>
    </div>
  )
})

export const AccountMatchList = ({
  accounts,
  onFill,
  onCopy,
  busyId,
  copying,
  canFill,
  searching,
  onSearch,
  allAccounts = false,
  favoriteOnly = false,
  onClearFavorite
}) => {
  const listRef = useRef(null)
  const pitchRef = useRef(DEFAULT_MATCH_ROW_PITCH)
  const virtualized = accounts.length > VIRTUALIZE_THRESHOLD
  const [range, setRange] = useState({ start: 0, end: VIRTUALIZE_THRESHOLD })

  const recomputeRange = useCallback(() => {
    if (!virtualized || !listRef.current) return
    const listEl = listRef.current
    const scrollParent = listEl.closest('.popup-content, .account-list-scroll')
    const viewportHeight = scrollParent ? scrollParent.clientHeight : window.innerHeight || 480
    const scrollTop = scrollParent ? scrollParent.scrollTop : window.scrollY || 0
    const offsetTop = scrollParent ? Math.max(0, listEl.offsetTop - scrollParent.offsetTop) : listEl.offsetTop
    const pitch = pitchRef.current || DEFAULT_MATCH_ROW_PITCH
    const relativeScroll = Math.max(0, scrollTop - offsetTop)
    const start = Math.max(0, Math.floor(relativeScroll / pitch) - MATCH_OVERSCAN)
    const visibleCount = Math.ceil((viewportHeight || 480) / pitch) + MATCH_OVERSCAN * 2
    const end = Math.min(accounts.length, start + visibleCount)
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [virtualized, accounts.length])

  useLayoutEffect(() => {
    if (!virtualized || !listRef.current) return undefined
    const listEl = listRef.current
    const firstItem = listEl.querySelector('.match-item')
    if (firstItem) {
      const gap = parseFloat(window.getComputedStyle(listEl).rowGap || '8') || 8
      const measured = firstItem.getBoundingClientRect().height + gap
      if (measured >= 60 && Math.abs(measured - pitchRef.current) > 1) {
        pitchRef.current = measured
      }
    }
    recomputeRange()
    return undefined
  }, [virtualized, accounts, recomputeRange])

  useEffect(() => {
    if (!virtualized || !listRef.current) return undefined
    const scrollParent = listRef.current.closest('.popup-content, .account-list-scroll') || window
    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        recomputeRange()
      })
    }
    scrollParent.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => {
      scrollParent.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [virtualized, recomputeRange])

  if (accounts.length === 0) {
    return (
      <div className="match-list">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            favoriteOnly
              ? '当前筛选范围内暂无收藏账号'
              : searching
                ? '没有找到账号，试试其他关键词'
                : allAccounts
                  ? '密码库暂无账号，可在侧边栏新增或导入'
                  : canFill
                    ? '没有匹配当前网站的账号。可搜索已有账号，检查保存的登录网址。'
                    : '当前页面无法填充；可搜索密码库并手动复制。'
          }
        >
          {favoriteOnly && onClearFavorite && <Button onClick={onClearFavorite}>查看全部账号</Button>}
          {!favoriteOnly && !searching && !allAccounts && onSearch && (
            <Button onClick={onSearch}>搜索密码库</Button>
          )}
        </Empty>
      </div>
    )
  }

  const start = virtualized ? Math.min(range.start, Math.max(0, accounts.length - 1)) : 0
  const end = virtualized ? Math.min(accounts.length, Math.max(start + 1, range.end)) : accounts.length
  const visibleAccounts = virtualized ? accounts.slice(start, end) : accounts
  const pitch = pitchRef.current || DEFAULT_MATCH_ROW_PITCH
  const paddingTop = virtualized ? start * pitch : 0
  const paddingBottom = virtualized ? Math.max(0, (accounts.length - end) * pitch) : 0

  return (
    <div
      ref={listRef}
      className="match-list"
      style={virtualized ? { paddingTop, paddingBottom } : undefined}
    >
      {visibleAccounts.map((account) => {
        const fillLoading = busyId === account.id
        const copyUserLoading = copying === account.id + ':username'
        const copyPassLoading = copying === account.id + ':password'
        const copyTotpLoading = copying === account.id + ':totp'
        const otherFilling = Boolean(busyId && busyId !== account.id)
        const otherCopying = Boolean(copying && !copyUserLoading && !copyPassLoading && !copyTotpLoading)
        return (
          <MatchRow
            key={account.id}
            account={account}
            allAccounts={allAccounts || searching}
            fillLoading={fillLoading}
            copyUserLoading={copyUserLoading}
            copyPassLoading={copyPassLoading}
            copyTotpLoading={copyTotpLoading}
            fillDisabled={!canFill || Boolean(copying) || otherFilling}
            copyUserDisabled={!account.username || Boolean(busyId) || otherCopying}
            copyPassDisabled={Boolean(busyId) || otherCopying}
            copyTotpDisabled={Boolean(busyId) || otherCopying}
            onFill={onFill}
            onCopy={onCopy}
          />
        )
      })}
    </div>
  )
}
