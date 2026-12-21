import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Modal, message } from 'antd'
import {
  CopyOutlined,
  KeyOutlined,
  LockOutlined,
  SafetyCertificateOutlined,
  SearchOutlined
} from '@ant-design/icons'
import { entryType, isLoginEntry } from '../../public/entry-policy'
import { desk } from './desktop'
import { AccountMark } from './AccountMark'

function primaryFieldFor(account) {
  const type = entryType(account)
  if (type === 'card') return { field: 'number', label: '卡号' }
  if (type === 'note') return { field: 'content', label: '内容' }
  if (type === 'identity') return { field: 'idNumber', label: '证件号' }
  return { field: 'password', label: '密码' }
}

function secondaryFieldFor(account) {
  const type = entryType(account)
  if (type === 'card') return { field: 'cardholder', label: '持卡人', value: account.cardholder || '' }
  if (type === 'identity') return { field: 'email', label: '邮箱', value: account.email || '' }
  if (type === 'note') return null
  return { field: 'username', label: '用户名', value: account.username || '' }
}

function subtitleFor(account) {
  const type = entryType(account)
  if (type === 'card') return [account.cardholder || '银行卡', account.cardLast4 ? `尾号 ${account.cardLast4}` : ''].filter(Boolean).join(' · ')
  if (type === 'note') return '安全笔记'
  if (type === 'identity') return [account.fullName, account.phone || account.email].filter(Boolean).join(' · ') || '身份信息'
  return `${account.username || '未填写用户名'}${account.link ? ` · ${account.link}` : ''}`
}

function QuickSearchBody({ accounts, onClose, searchInputRef, standalone = false }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const listRef = useRef(null)

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase()
    const filtered = !q
      ? accounts
      : accounts.filter((item) =>
          [
            item.title,
            item.username,
            item.link,
            item.cardholder,
            item.fullName,
            item.email,
            ...(item.tags || []),
            ...(item.groupPath || [])
          ]
            .join('\n')
            .toLocaleLowerCase()
            .includes(q)
        )
    return filtered.slice(0, 30)
  }, [accounts, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, accounts.length])

  useEffect(() => {
    const container = listRef.current
    if (!container) return
    const activeEl = container.querySelector('.quick-row.active')
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIndex, rows.length])

  const copy = useCallback(
    async (account, field, label) => {
      if (!account) return
      setBusy(account.id + field)
      try {
        await desk.copyAccountField(account.id, field)
        if (!standalone) {
          message.success(
            field === 'password' || field === 'totp' || field === 'number' || field === 'content' || field === 'idNumber'
              ? `${label}已复制，30 秒后清理剪贴板`
              : `${label}已复制`
          )
        }
        onClose()
      } catch (failure) {
        message.error(failure.message || '复制失败')
      } finally {
        setBusy('')
      }
    },
    [onClose, standalone]
  )

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (rows.length) setActiveIndex((prev) => (prev + 1) % rows.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (rows.length) setActiveIndex((prev) => (prev - 1 + rows.length) % rows.length)
      return
    }
    if (event.key === 'Enter' && rows[activeIndex]) {
      if (event.target?.closest?.('button, [role="button"]')) return
      event.preventDefault()
      const target = rows[activeIndex]
      if (event.altKey) {
        if (target.hasTotp && isLoginEntry(target)) copy(target, 'totp', '动态验证码')
        return
      }
      if (event.ctrlKey || event.metaKey) {
        const secondary = secondaryFieldFor(target)
        if (secondary && secondary.value) copy(target, secondary.field, secondary.label)
        return
      }
      const primary = primaryFieldFor(target)
      copy(target, primary.field, primary.label)
    }
  }

  return (
    <div className="quick-picker-body" onKeyDown={handleKeyDown}>
      <Input
        ref={searchInputRef}
        autoFocus
        size="large"
        prefix={<SearchOutlined className="search-prefix-icon" />}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="搜索标题、用户名、网址或标签…"
        allowClear
      />
      <div className="quick-list" ref={listRef}>
        {rows.map((account, idx) => {
          const primary = primaryFieldFor(account)
          const secondary = secondaryFieldFor(account)
          const active = idx === activeIndex
          return (
            <div
              className={'quick-row' + (active ? ' active' : '')}
              key={account.id}
              onMouseEnter={() => setActiveIndex(idx)}
            >
              <AccountMark account={account} />
              <div>
                <strong>{account.title}</strong>
                <span>{subtitleFor(account)}</span>
              </div>
              {secondary && (
                <Button
                  size="small"
                  loading={busy === account.id + secondary.field}
                  icon={<CopyOutlined />}
                  disabled={!secondary.value}
                  onClick={() => copy(account, secondary.field, secondary.label)}
                >
                  {secondary.label}
                </Button>
              )}
              {account.hasTotp && isLoginEntry(account) && (
                <Button
                  size="small"
                  loading={busy === account.id + 'totp'}
                  icon={<SafetyCertificateOutlined />}
                  onClick={() => copy(account, 'totp', '动态验证码')}
                >
                  验证码
                </Button>
              )}
              <Button
                size="small"
                type="primary"
                loading={busy === account.id + primary.field}
                icon={<KeyOutlined />}
                onClick={() => copy(account, primary.field, primary.label)}
              >
                {primary.label}
              </Button>
            </div>
          )
        })}
        {!rows.length && <Empty description="没有匹配的条目" />}
      </div>
      <div className="quick-foot">
        <span>↑↓ 选择 · Enter 复制主字段 · Ctrl+Enter 用户名 · Alt+Enter 验证码 · Esc 关闭</span>
      </div>
    </div>
  )
}

export function QuickPicker({ accounts, onClose }) {
  return (
    <Modal open title="快速选择条目" footer={null} width={600} onCancel={onClose}>
      <QuickSearchBody accounts={accounts} onClose={onClose} />
    </Modal>
  )
}

export function QuickFloatingWindow({ themeStyle }) {
  const [snapshot, setSnapshot] = useState({ initialized: true, unlocked: false, accounts: [] })
  const [quickStatus, setQuickStatus] = useState(null)
  const [useMasterFallback, setUseMasterFallback] = useState(false)
  const [pin, setPin] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchInputRef = useRef(null)
  const unlockInputRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      const [nextSnapshot, nextQuick] = await Promise.all([
        desk.status(),
        desk.quickUnlockStatus().catch(() => null)
      ])
      setSnapshot(nextSnapshot)
      setQuickStatus(nextQuick)
      if (!nextQuick?.enabled) setUseMasterFallback(true)
    } catch (_) {}
  }, [])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
      document.body.classList.add('quick-floating-mode')
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('quick-floating-mode')
      }
    }
  }, [themeStyle])

  useEffect(() => {
    refresh()
    const off = desk.onEvent((event) => {
      if (event === 'quick-picker-open') {
        setError('')
        setPin('')
        setPassword('')
        setUseMasterFallback(false)
        refresh().then(() => {
          setTimeout(() => {
            searchInputRef.current?.focus?.()
            unlockInputRef.current?.focus?.()
          }, 20)
        })
      } else if (event === 'locked' || event === 'state-changed') {
        refresh()
      }
    })
    return off
  }, [refresh])

  const closeWindow = useCallback(() => {
    setPassword('')
    setPin('')
    setError('')
    desk.hideQuickPicker()
  }, [])

  const submitMaster = async (event) => {
    event?.preventDefault()
    if (!password) return
    setBusy(true)
    setError('')
    const secret = password
    setPassword('')
    try {
      const next = await desk.unlock(secret)
      setSnapshot(next)
      setTimeout(() => searchInputRef.current?.focus?.(), 20)
    } catch (failure) {
      setError(failure.message || '解锁失败')
    } finally {
      setBusy(false)
    }
  }

  const submitQuickUnlock = async (event) => {
    event?.preventDefault()
    setBusy(true)
    setError('')
    const submittedPin = pin
    setPin('')
    try {
      const next = await desk.unlockWithQuickUnlock(
        quickStatus?.mode === 'pin' ? { pin: submittedPin } : {}
      )
      setSnapshot(next)
      setTimeout(() => searchInputRef.current?.focus?.(), 20)
    } catch (failure) {
      setError(failure.message || '快速解锁失败')
      await desk.quickUnlockStatus().then(setQuickStatus).catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const onLockedKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeWindow()
    }
  }

  return (
    <div className="quick-floating-shell" onKeyDown={!snapshot.unlocked ? onLockedKeyDown : undefined}>
      {snapshot.connection === 'storage-error' ? (
        <div className="quick-locked-box">
          <div className="quick-locked-head">
            <LockOutlined />
            <strong>本机密码库读取异常</strong>
          </div>
          <p>{snapshot.storageError || '无法解密本机密码库，请打开主窗口检查或从备份恢复。'}</p>
          <div className="quick-locked-actions">
            <Button onClick={closeWindow}>关闭 (Esc)</Button>
            <Button
              type="primary"
              onClick={() => {
                desk.show()
                closeWindow()
              }}
            >
              打开墨匣主窗口
            </Button>
          </div>
        </div>
      ) : !snapshot.initialized ? (
        <div className="quick-locked-box">
          <div className="quick-locked-head">
            <LockOutlined />
            <strong>密码库尚未初始化</strong>
          </div>
          <p>请先在墨匣主窗口创建或连接密码库，之后即可使用全局快捷键快速取密。</p>
          <div className="quick-locked-actions">
            <Button onClick={closeWindow}>关闭 (Esc)</Button>
            <Button
              type="primary"
              onClick={() => {
                desk.show()
                closeWindow()
              }}
            >
              打开墨匣主窗口
            </Button>
          </div>
        </div>
      ) : !snapshot.unlocked ? (
        <div className="quick-locked-box">
          <div className="quick-locked-head">
            <LockOutlined />
            <strong>墨匣已锁定 — 解锁后立即取密</strong>
            <Button size="small" type="text" onClick={closeWindow}>
              Esc 关闭
            </Button>
          </div>
          {quickStatus?.enabled && !useMasterFallback ? (
            <form className="quick-unlock-form" onSubmit={submitQuickUnlock}>
              {quickStatus.mode === 'pin' ? (
                <div className="quick-unlock-row">
                  <Input.Password
                    ref={unlockInputRef}
                    autoFocus
                    size="large"
                    maxLength={6}
                    value={pin}
                    onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="输入 6 位本地 PIN 解锁"
                  />
                  <Button type="primary" size="large" htmlType="submit" loading={busy} disabled={pin.length !== 6}>
                    PIN 解锁
                  </Button>
                </div>
              ) : (
                <div className="quick-unlock-row">
                  <Button
                    type="primary"
                    size="large"
                    icon={<SafetyCertificateOutlined />}
                    loading={busy}
                    block
                    onClick={submitQuickUnlock}
                  >
                    使用 Windows Hello 快速解锁
                  </Button>
                </div>
              )}
              {error && <Alert type="error" showIcon message={error} />}
              <div className="quick-unlock-links">
                <Button type="link" size="small" onClick={() => { setUseMasterFallback(true); setError('') }}>
                  改用主密码解锁
                </Button>
              </div>
            </form>
          ) : (
            <form className="quick-unlock-form" onSubmit={submitMaster}>
              <div className="quick-unlock-row">
                <Input.Password
                  ref={unlockInputRef}
                  autoFocus
                  size="large"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="输入主密码解锁密码库"
                />
                <Button type="primary" size="large" htmlType="submit" loading={busy} disabled={!password}>
                  解锁
                </Button>
              </div>
              {error && <Alert type="error" showIcon message={error} />}
              {quickStatus?.enabled && (
                <div className="quick-unlock-links">
                  <Button type="link" size="small" onClick={() => { setUseMasterFallback(false); setError('') }}>
                    使用 {quickStatus.mode === 'hello' ? 'Windows Hello' : '6 位 PIN'} 解锁
                  </Button>
                </div>
              )}
            </form>
          )}
        </div>
      ) : (
        <QuickSearchBody
          accounts={snapshot.accounts || []}
          onClose={closeWindow}
          searchInputRef={searchInputRef}
          standalone
        />
      )}
    </div>
  )
}
