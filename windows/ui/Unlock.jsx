import React from 'react'
import { useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { LockOutlined } from '@ant-design/icons'
import { desk } from './desktop'
import { GateShell } from './GateShell'

export function Unlock({ refresh, themeStyle }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    const secret = password
    setPassword('')
    try {
      await desk.unlock(secret)
      await refresh()
    } catch (failure) {
      setError(failure.message || '解锁失败')
    } finally {
      setPassword('')
      setBusy(false)
    }
  }
  return (
    <GateShell themeStyle={themeStyle}>
      <form className="gate-panel unlock-panel" onSubmit={submit}>
        <div className="gate-mark">
          <LockOutlined />
        </div>
        <h1>密码库已锁定</h1>
        <label className="field-label" htmlFor="unlock-master">主密码</label>
        <Input.Password
          id="unlock-master"
          size="large"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="请输入密码库主密码"
        />
        {error && <Alert type="error" showIcon message={error} />}
        <Button htmlType="submit" type="primary" size="large" block loading={busy} disabled={!password}>
          解锁密码库
        </Button>
      </form>
    </GateShell>
  )
}
