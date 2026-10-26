import React, { useEffect, useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { KeyOutlined, ReloadOutlined } from '@ant-design/icons'

export const UnlockPanel = ({ onUnlock, onRetry, busy, error, offline, independent }) => {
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
      <p>
        {offline
          ? '请先在 uTools 中打开一次密码管理插件，并保持它在后台运行。'
          : independent
          ? '解锁本地加密密码库即可使用，无需 uTools。5 分钟无操作或浏览器重启时自动锁定。'
          : '解锁状态仅保存在 uTools 进程内存中，5 分钟无操作后自动锁定。'}
      </p>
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
        <Button type="primary" icon={<ReloadOutlined />} onClick={onRetry} block>
          重新连接
        </Button>
      )}
    </form>
  )
}
