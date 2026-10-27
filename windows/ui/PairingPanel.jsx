import React, { useEffect, useState } from 'react'
import { Alert, Button, Modal, QRCode } from 'antd'
import { desk } from './desktop'

export function PairingPanel ({ status }) {
  const [pairing, setPairing] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!pairing) return
    const timer = setTimeout(() => setPairing(null), Math.max(0, pairing.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [pairing])
  return <div>
    <Button disabled={!status?.enabled || busy} loading={busy} onClick={() => Modal.confirm({ title: '确认手机连接地址', content: status.url, okText: '确认地址并生成配对码', onOk: async () => {
      setBusy(true); setError(''); setPairing(null)
      try { setPairing(await desk.call('sync.pairing')) } catch (failure) { setError(failure.message) } finally { setBusy(false) }
    } })}>手机配对</Button>
    {pairing && <div><QRCode value={pairing.code} size={240} errorLevel="L" /><p>3 分钟内有效。手机仍需输入主密码，配对后请核对同步目录。</p><Button onClick={() => desk.copyText(pairing.code)}>复制加密配对码</Button><Button onClick={() => setPairing(null)}>隐藏</Button></div>}
    {error && <Alert type="error" message={error} />}
  </div>
}
