import React, { useState } from 'react'
import { Alert, Button, Input } from 'antd'

export function CliDiagnostics ({ type, load, copy }) {
  const [report, setReport] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <div>
    <Button loading={busy} onClick={async () => { setBusy(true); setError(''); setReport(''); try { setReport(JSON.stringify(await load({ cliType: type }), null, 2)) } catch (_) { setError('诊断失败，请检查 CLI 安装和登录状态') } finally { setBusy(false) } }}>诊断 {type} CLI</Button>
    {report && <><Input.TextArea aria-label="脱敏 CLI 诊断" readOnly rows={8} value={report} /><Button onClick={() => copy(report)}>复制脱敏诊断</Button></>}
    {error && <Alert type="error" message={error} />}
  </div>
}
