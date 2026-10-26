import React, { useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { SettingOutlined } from '@ant-design/icons'

export const PairPanel = ({ onPaired, busy, error }) => {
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
      <p>在 uTools 密码管理器的设置页生成配对信息，然后粘贴到这里。</p>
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
      <div className="vault-gate-note">配对密钥只保存在当前 Edge 配置和 uTools 加密存储中。</div>
    </form>
  )
}
