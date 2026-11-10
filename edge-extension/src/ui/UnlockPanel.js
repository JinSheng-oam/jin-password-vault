import React, { useEffect, useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { KeyOutlined, ReloadOutlined } from '@ant-design/icons'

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
      <div className="vault-gate-icon">
        <KeyOutlined />
      </div>
      <h1>{offline ? '无法连接 uTools' : '解锁密码库'}</h1>
      {offline && <p>请打开 uTools 密码管理插件并保持后台运行。</p>}
      {!offline && (
        <>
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
        </>
      )}
      {error && <Alert type="error" showIcon message={error} />}
      {!offline && (
        <Button htmlType="submit" type="primary" loading={busy} disabled={!password} block>
          解锁
        </Button>
      )}
      {offline && (
        <>
          <Button type="primary" icon={<ReloadOutlined />} loading={busy} onClick={onRetry} block>
            打开插件后重试
          </Button>
          <Button type="link" onClick={onConnectionSettings} block>检查连接方式</Button>
        </>
      )}
    </form>
  )
}
