import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button } from 'antd'
import { isLoginEntry } from '../public/entry-policy'

export function OneTimeCode ({ account, call, copy }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef(null)
  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])
  useEffect(() => {
    let active = true
    let timer = null
    setResult(null); setError(''); setCopied(false)
    if (!account || !isLoginEntry(account)) return undefined
    const stop = () => {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    }
    const refresh = async () => {
      if (typeof document !== 'undefined' && document.hidden) return
      try {
        const next = await call('accounts.totp', { id: account.id })
        if (!active) return
        setError('')
        setResult(next)
        if (!next?.configured) stop()
      } catch (failure) {
        if (!active) return
        setResult(null)
        setError(failure.message)
        stop()
      }
    }
    refresh()
    timer = setInterval(refresh, 1000)
    return () => { active = false; stop() }
  }, [account?.id, account?.rev, call])
  if (!account || !isLoginEntry(account)) return null
  return <div className="inspector-field account-detail-field">
    <label>动态验证码</label>
    {result?.configured ? (
      <div className="inspector-value" style={{ gap: 8 }}>
        <strong className="inspector-text plain-password" aria-label="动态验证码">{result.code}</strong>
        <span style={{ color: result.remaining <= 5 ? 'var(--wt-danger, #dc2626)' : 'var(--gate-muted)', fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums' }}>
          {result.remaining} 秒
        </span>
        <Button
          size="small"
          type="text"
          onClick={async () => {
            try {
              const next = await call('accounts.totp', { id: account.id })
              if (next.configured) {
                await copy(next.code)
                setCopied(true)
                if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
                copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
              }
            } catch (failure) {
              setError(failure.message)
            }
          }}
        >
          {copied ? '已复制' : '复制'}
        </Button>
      </div>
    ) : (
      <span>{error ? '' : '本库未保存 TOTP'}</span>
    )}
    {error && <Alert type="error" message={error} />}
  </div>
}
