import React, { useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { SettingOutlined } from '@ant-design/icons'

export const PairPanel = ({ onPaired, onConnectionSettings, busy, error }) => {
  const [code, setCode] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    if (code.trim()) await onPaired(code.trim())
  }
  return (
    <form className="vault-gate" onSubmit={submit}>
      <div className="vault-gate-icon">
        <SettingOutlined />
      </div>
      <h1>连接 uTools 密码库</h1>
      <p>粘贴 uTools 设置页生成的配对信息。</p>
      <label htmlFor="pair-code">配对信息</label>
      <Input.Password
        id="pair-code"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        placeholder="utpm1:端口:密钥"
        autoComplete="off"
        visibilityToggle
      />
      {error && <Alert type="error" showIcon message={error} />}
      <Button htmlType="submit" type="primary" loading={busy} disabled={!code.trim()} block>
        完成配对
      </Button>
      <Button type="link" onClick={onConnectionSettings} block>使用 WebDAV 独立密码库</Button>
    </form>
  )
}
