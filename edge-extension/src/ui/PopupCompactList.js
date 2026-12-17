import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  CheckOutlined,
  CopyOutlined,
  CreditCardOutlined,
  FileTextOutlined,
  IdcardOutlined,
  KeyOutlined,
  LoginOutlined,
  RightOutlined,
  SafetyCertificateOutlined,
  StarFilled,
  UserOutlined
} from '@ant-design/icons'
import { entryType, isLoginEntry, typeLabel } from '../../../public/entry-policy'
import { AccountMark } from '../../../web-shared/service-icons'

const VIRTUALIZE_THRESHOLD = 28
const DEFAULT_ROW_PITCH = 56
const OVERSCAN = 5

const pickAvatarTone = (account) => {
  const seed = String(account?.title || account?.id || '')
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  }
  return hash % 6
}

const pickGroupChip = (groupPath, title) => {
  if (!Array.isArray(groupPath) || groupPath.length === 0) return ''
  const leaf = groupPath[groupPath.length - 1]
  if (leaf && leaf !== title) return leaf
  return groupPath.length > 1 ? groupPath[groupPath.length - 2] : leaf || ''
}

const maskCardTail = (number) => {
  const digits = String(number || '').replace(/\s+/g, '')
  if (!digits) return ''
  return digits.length > 4 ? `•••• ${digits.slice(-4)}` : digits
}

const getEntrySubtitle = (account) => {
  const type = entryType(account)
  if (type === 'card') {
    const parts = [maskCardTail(account.number), account.cardholder].filter(Boolean)
    return parts.join(' · ') || '银行卡'
  }
  if (type === 'note') {
    const firstLine = String(account.content || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean)
    return firstLine || '安全便签'
  }
  if (type === 'identity') {
    const parts = [account.fullName, account.phone || account.email].filter(Boolean)
    return parts.join(' · ') || '身份信息'
  }
  return account.username || account.link || '未填写用户名'
}

const getNonLoginCopyAction = (account) => {
  const type = entryType(account)
  if (type === 'card') {
    if (account.number) return { field: 'number', label: '复制卡号', icon: <CreditCardOutlined /> }
    if (account.cvv) return { field: 'cvv', label: '复制安全码', icon: <KeyOutlined /> }
    return null
  }
  if (type === 'note') {
    return account.content ? { field: 'content', label: '复制便签', icon: <FileTextOutlined /> } : null
  }
  if (type === 'identity') {
    if (account.idNumber) return { field: 'idNumber', label: '复制证件号', icon: <IdcardOutlined /> }
    if (account.phone) return { field: 'phone', label: '复制电话', icon: <CopyOutlined /> }
    if (account.fullName) return { field: 'fullName', label: '复制姓名', icon: <UserOutlined /> }
    return null
  }
  return null
}

export const PopupAccountRow = React.memo(function PopupAccountRow({
  account,
  isSiteMatch,
  canFill,
  active,
  busyFillId,
  copying,
  copiedKey,
  onPrimaryAction,
  onOpenDetail,
  onFill,
  onCopy,
  onHoverIndex,
  flatIndex
}) {
  const type = entryType(account)
  const login = isLoginEntry(account)
  const canFillEntry = Boolean(canFill && login)
  const primaryIsFill = Boolean(isSiteMatch && canFillEntry)
  const titleText = account.title || '未命名条目'
  const subtitle = getEntrySubtitle(account)
  const groupFull = (account.groupPath || []).join(' / ')
  const groupLabel = pickGroupChip(account.groupPath, titleText)
  const avatarTone = pickAvatarTone(account)
  const passkeyCount = Array.isArray(account.passkeys) ? account.passkeys.length : Number(account.passkeyCount || 0)
  const hasTotp = Boolean(account.hasTotp && login)
  const fillBusy = busyFillId === account.id
  const copyBusyAny = Boolean(copying)
  const fillBusyOther = Boolean(busyFillId && busyFillId !== account.id)
  const nonLoginCopy = !login ? getNonLoginCopyAction(account) : null

  const stopAnd = (fn) => (event) => {
    event.stopPropagation()
    fn()
  }

  const isCopied = (field) => copiedKey === `${account.id}:${field}`
  const isCopying = (field) => copying === `${account.id}:${field}`

  return (
    <div
      className={`popup-row${active ? ' is-active' : ''}${primaryIsFill ? ' is-fillable' : ''}${fillBusy ? ' is-loading' : ''}`}
      data-account-id={account.id}
      data-flat-index={flatIndex}
      data-tone={avatarTone}
      role="option"
      aria-selected={active}
      onMouseEnter={() => onHoverIndex && onHoverIndex(flatIndex)}
    >
      <button
        type="button"
        className="popup-row-main"
        disabled={primaryIsFill && (copyBusyAny || fillBusyOther)}
        aria-label={primaryIsFill ? `填充：${titleText}` : `查看详情：${titleText}`}
        onClick={() => onPrimaryAction(account, isSiteMatch)}
      >
        <AccountMark account={account} />
        <div className="popup-row-info">
          <div className="popup-row-title-line">
            {account.favorite && <StarFilled className="popup-row-fav" aria-label="已收藏" />}
            <span className="popup-row-title" title={titleText}>{titleText}</span>
            {!login && <span className="popup-row-tag">{typeLabel(account)}</span>}
            {passkeyCount > 0 && <span className="popup-row-tag is-passkey">通行密钥</span>}
          </div>
          <div className="popup-row-sub-line">
            <span className="popup-row-sub" title={subtitle}>{subtitle}</span>
            {!isSiteMatch && groupLabel && (
              <span className="popup-row-group" title={groupFull}>{groupLabel}</span>
            )}
          </div>
        </div>
        {primaryIsFill && (
          <span className="popup-row-fill-hint" aria-hidden="true">
            <LoginOutlined />
            <span>{fillBusy ? '填充中' : '填充'}</span>
          </span>
        )}
      </button>

      <div className="popup-row-actions">
        {login && !isSiteMatch && (
          <button
            type="button"
            className="popup-icon-action is-primary-subtle"
            title={canFillEntry ? '填充到当前网页' : '当前页面不可填充'}
            aria-label={`填充：${titleText}`}
            disabled={!canFillEntry || copyBusyAny || fillBusyOther}
            onClick={stopAnd(() => onFill(account))}
          >
            <LoginOutlined />
          </button>
        )}
        {login && (
          <>
            <button
              type="button"
              className={`popup-icon-action${isCopied('username') ? ' is-copied' : ''}`}
              title="复制用户名"
              aria-label={`复制用户名：${titleText}`}
              disabled={!account.username || Boolean(busyFillId) || (copyBusyAny && !isCopying('username'))}
              onClick={stopAnd(() => onCopy(account, 'username'))}
            >
              {isCopied('username') ? <CheckOutlined /> : <UserOutlined />}
            </button>
            <button
              type="button"
              className={`popup-icon-action${isCopied('password') ? ' is-copied' : ''}`}
              title="复制密码"
              aria-label={`复制密码：${titleText}`}
              disabled={Boolean(busyFillId) || (copyBusyAny && !isCopying('password'))}
              onClick={stopAnd(() => onCopy(account, 'password'))}
            >
              {isCopied('password') ? <CheckOutlined /> : <KeyOutlined />}
            </button>
            {hasTotp && (
              <button
                type="button"
                className={`popup-icon-action${isCopied('totp') ? ' is-copied' : ''}`}
                title="复制动态验证码"
                aria-label={`复制验证码：${titleText}`}
                disabled={Boolean(busyFillId) || (copyBusyAny && !isCopying('totp'))}
                onClick={stopAnd(() => onCopy(account, 'totp'))}
              >
                {isCopied('totp') ? <CheckOutlined /> : <SafetyCertificateOutlined />}
              </button>
            )}
          </>
        )}
        {nonLoginCopy && (
          <button
            type="button"
            className={`popup-icon-action${isCopied(nonLoginCopy.field) ? ' is-copied' : ''}`}
            title={nonLoginCopy.label}
            aria-label={`${nonLoginCopy.label}：${titleText}`}
            disabled={Boolean(busyFillId) || (copyBusyAny && !isCopying(nonLoginCopy.field))}
            onClick={stopAnd(() => onCopy(account, nonLoginCopy.field))}
          >
            {isCopied(nonLoginCopy.field) ? <CheckOutlined /> : nonLoginCopy.icon}
          </button>
        )}
        <button
          type="button"
          className="popup-icon-action is-chevron"
          title="查看详情"
          aria-label={`查看详情：${titleText}`}
          onClick={stopAnd(() => onOpenDetail(account))}
        >
          <RightOutlined />
        </button>
      </div>
    </div>
  )
})

export function PopupCompactList({
  accounts,
  isSiteMatch = false,
  indexOffset = 0,
  activeFlatIndex = -1,
  canFill,
  busyFillId,
  copying,
  copiedKey,
  onPrimaryAction,
  onOpenDetail,
  onFill,
  onCopy,
  onHoverIndex
}) {
  const listRef = useRef(null)
  const pitchRef = useRef(DEFAULT_ROW_PITCH)
  const virtualized = accounts.length > VIRTUALIZE_THRESHOLD
  const [range, setRange] = useState({ start: 0, end: VIRTUALIZE_THRESHOLD })

  const recomputeRange = useCallback(() => {
    if (!virtualized || !listRef.current) return
    const listEl = listRef.current
    const scrollParent = listEl.closest('.popup-scroll-area')
    const viewportHeight = scrollParent ? scrollParent.clientHeight : 440
    const scrollTop = scrollParent ? scrollParent.scrollTop : 0
    const offsetTop = scrollParent ? Math.max(0, listEl.offsetTop - scrollParent.offsetTop) : listEl.offsetTop
    const pitch = pitchRef.current || DEFAULT_ROW_PITCH
    const relativeScroll = Math.max(0, scrollTop - offsetTop)
    const start = Math.max(0, Math.floor(relativeScroll / pitch) - OVERSCAN)
    const visibleCount = Math.ceil((viewportHeight || 440) / pitch) + OVERSCAN * 2
    const end = Math.min(accounts.length, start + visibleCount)
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
  }, [virtualized, accounts.length])

  useLayoutEffect(() => {
    if (!virtualized || !listRef.current) return undefined
    const listEl = listRef.current
    const firstRow = listEl.querySelector('.popup-row')
    if (firstRow) {
      const gap = parseFloat(window.getComputedStyle(listEl).rowGap || '4') || 4
      const measured = firstRow.getBoundingClientRect().height + gap
      if (measured >= 44 && Math.abs(measured - pitchRef.current) > 1) {
        pitchRef.current = measured
      }
    }
    recomputeRange()
    return undefined
  }, [virtualized, accounts, recomputeRange])

  useEffect(() => {
    if (!virtualized || !listRef.current) return undefined
    const scrollParent = listRef.current.closest('.popup-scroll-area') || window
    let rafId = 0
    const onScroll = () => {
      if (rafId) return
      rafId = window.requestAnimationFrame(() => {
        rafId = 0
        recomputeRange()
      })
    }
    scrollParent.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scrollParent.removeEventListener('scroll', onScroll)
      if (rafId) window.cancelAnimationFrame(rafId)
    }
  }, [virtualized, recomputeRange])

  const start = virtualized ? Math.min(range.start, Math.max(0, accounts.length - 1)) : 0
  const end = virtualized ? Math.min(accounts.length, Math.max(start + 1, range.end)) : accounts.length
  const visibleAccounts = virtualized ? accounts.slice(start, end) : accounts
  const pitch = pitchRef.current || DEFAULT_ROW_PITCH
  const paddingTop = virtualized ? start * pitch : 0
  const paddingBottom = virtualized ? Math.max(0, (accounts.length - end) * pitch) : 0

  return (
    <div
      ref={listRef}
      className="popup-compact-list"
      role="listbox"
      aria-label={isSiteMatch ? '当前网站匹配条目' : '全部密码库条目'}
      style={virtualized ? { paddingTop, paddingBottom } : undefined}
    >
      {visibleAccounts.map((account, idx) => {
        const flatIndex = indexOffset + start + idx
        return (
          <PopupAccountRow
            key={account.id}
            account={account}
            isSiteMatch={isSiteMatch}
            canFill={canFill}
            active={flatIndex === activeFlatIndex}
            busyFillId={busyFillId}
            copying={copying}
            copiedKey={copiedKey}
            onPrimaryAction={onPrimaryAction}
            onOpenDetail={onOpenDetail}
            onFill={onFill}
            onCopy={onCopy}
            onHoverIndex={onHoverIndex}
            flatIndex={flatIndex}
          />
        )
      })}
    </div>
  )
}
