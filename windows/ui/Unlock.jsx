import React, { useEffect, useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { LockOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { desk } from './desktop'
import { GateShell } from './GateShell'

export function Unlock({ refresh, themeStyle }) {
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [quickStatus, setQuickStatus] = useState(null)
  const [useMasterFallback, setUseMasterFallback] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const loadQuickStatus = () => {
    desk
      .quickUnlockStatus()
      .then((status) => {
        setQuickStatus(status)
        if (!status?.enabled) setUseMasterFallback(true)
      })
      .catch(() => setUseMasterFallback(true))
  }

  useEffect(() => {
    loadQuickStatus()
  }, [])

  const submitMaster = async (event) => {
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

  const submitQuick = async (event) => {
    event?.preventDefault()
    setError('')
    setBusy(true)
    const submittedPin = pin
    setPin('')
    try {
      await desk.unlockWithQuickUnlock(quickStatus?.mode === 'pin' ? { pin: submittedPin } : {})
      await refresh()
    } catch (failure) {
      setError(failure.message || '快速解锁失败')
      loadQuickStatus()
    } finally {
      setPin('')
      setBusy(false)
    }
  }

  const showingQuick = Boolean(quickStatus?.enabled && !useMasterFallback)

  return (
    <GateShell themeStyle={themeStyle}>
      {showingQuick ? (
        <form className="gate-panel unlock-panel" onSubmit={submitQuick}>
          <div className="gate-mark">
            <SafetyCertificateOutlined />
          </div>
          <h1>密码库已锁定</h1>
          {quickStatus.mode === 'pin' ? (
            <>
              <label className="field-label" htmlFor="unlock-pin">
                本机 6 位 PIN
              </label>
              <Input.Password
                id="unlock-pin"
                size="large"
                autoFocus
                maxLength={6}
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="请输入 6 位数字 PIN"
              />
              {error && <Alert type="error" showIcon message={error} />}
              <Button htmlType="submit" type="primary" size="large" block loading={busy} disabled={pin.length !== 6}>
                PIN 快速解锁
              </Button>
            </>
          ) : (
            <>
              {error && <Alert type="error" showIcon message={error} />}
              <Button
                type="primary"
                size="large"
                block
                icon={<SafetyCertificateOutlined />}
                loading={busy}
                onClick={submitQuick}
              >
                使用 Windows Hello 解锁
              </Button>
            </>
          )}
          <Button
            type="link"
            block
            disabled={busy}
            onClick={() => {
              setUseMasterFallback(true)
              setError('')
            }}
          >
            改用主密码解锁
          </Button>
        </form>
      ) : (
        <form className="gate-panel unlock-panel" onSubmit={submitMaster}>
          <div className="gate-mark">
            <LockOutlined />
          </div>
          <h1>密码库已锁定</h1>
          <label className="field-label" htmlFor="unlock-master">
            主密码
          </label>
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
          {quickStatus?.enabled && (
            <Button
              type="link"
              block
              disabled={busy}
              onClick={() => {
                setUseMasterFallback(false)
                setError('')
              }}
            >
              使用 {quickStatus.mode === 'hello' ? 'Windows Hello' : '6 位 PIN'} 快速解锁
            </Button>
          )}
        </form>
      )}
    </GateShell>
  )
}
