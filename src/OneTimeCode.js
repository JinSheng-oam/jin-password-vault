import React, { useEffect, useState } from 'react'
import { Alert, Button } from 'antd'
import { isLoginEntry } from '../public/entry-policy'

export function OneTimeCode ({ account, call, copy }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setResult(null); setError('')
    if (!account || !isLoginEntry(account)) return
    const refresh = async () => {
      try { const next = await call('accounts.totp', { id: account.id }); if (active) setResult(next) } catch (failure) { if (active) { setResult(null); setError(failure.message) } }
    }
    refresh()
    const timer = setInterval(refresh, 1000)
    return () => { active = false; clearInterval(timer) }
  }, [account?.id, call])
  if (!account || !isLoginEntry(account)) return null
  return <div className="inspector-field account-detail-field">
    <label>动态验证码</label>
    {result?.configured ? <div><strong aria-label="动态验证码">{result.code}</strong> <span>{result.remaining} 秒</span> <Button onClick={async () => { try { const next = await call('accounts.totp', { id: account.id }); if (next.configured) await copy(next.code) } catch (failure) { setError(failure.message) } }}>复制验证码</Button></div> : <span>{error ? '' : '本库未保存 TOTP'}</span>}
    {error && <Alert type="error" message={error} />}
  </div>
}
