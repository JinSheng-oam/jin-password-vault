import React, { useEffect, useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { DisconnectOutlined, LockOutlined, ReloadOutlined } from '@ant-design/icons'

export const UnlockPanel = ({ onUnlock, onRetry, onConnectionSettings, busy, error, offline, independent }) => {
  const [password, setPassword] = useState('')
  useEffect(() => {
    if (offline) setPassword('')
  }, [offline])
  const submit = async (event) => {
    event.preventDefault()
    if (!offline && password) {
      const submitted = password
      setPassword('')
      await onUnlock(submitted)
    }
  }
  return (
    <form className="vault-gate" onSubmit={submit}>
      <div className={`vault-gate-icon${offline ? ' is-offline' : ' is-locked'}`}>
        {offline ? <DisconnectOutlined /> : <LockOutlined />}
        <span className="vault-gate-status-dot" aria-hidden="true" />
      </div>
      <h1>{offline ? '无法连接 uTools' : '解锁密码库'}</h1>
      {offline ? (
        <p>请先打开 uTools 密码管理插件。</p>
      ) : (
        <div className="vault-gate-meta">
          <span className="vault-gate-meta-dot" aria-hidden="true" />
          <span>{independent ? '独立密码库 · 已锁定' : 'uTools 本地库 · 已锁定'}</span>
        </div>
      )}
      {!offline && (
        <div className="vault-gate-field">
          <label htmlFor="vault-password">开门密码</label>
          <Input.Password
            id="vault-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={independent ? '输入独立密码库主密码' : '输入 uTools 开门密码'}
            autoComplete="current-password"
            autoFocus
            visibilityToggle
          />
        </div>
      )}
      {error && <Alert type="error" showIcon message={error} />}
      {!offline && (
        <Button htmlType="submit" type="primary" autoInsertSpace={false} loading={busy} disabled={!password} block>
          解锁
        </Button>
      )}
      {offline && (
        <>
          <Button type="primary" icon={<ReloadOutlined />} loading={busy} onClick={onRetry} block>
            <span>打开插件后重试</span>
          </Button>
          <Button type="link" onClick={onConnectionSettings} block>检查连接方式</Button>
        </>
      )}
    </form>
  )
}
