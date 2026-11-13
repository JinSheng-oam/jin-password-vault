import React, { useState } from 'react'
import { Alert, Button, Input } from 'antd'
import { CheckOutlined, CopyOutlined, ToolOutlined } from '@ant-design/icons'

export function CliDiagnostics ({ type, load, copy, headerLeft }) {
  const [report, setReport] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const handleRun = async () => {
    setBusy(true)
    setError('')
    setReport('')
    setCopied(false)
    try {
      const data = await load({ cliType: type })
      setReport(JSON.stringify(data, null, 2))
    } catch (_) {
      setError('诊断失败，请检查 CLI 安装和登录状态')
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = () => {
    copy(report)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  return (
    <div className="cli-diag-container">
      <div className="cli-diag-header-row">
        {headerLeft}
        <div className="cli-diag-trigger-row">
          <Button
            size="small"
            loading={busy}
            icon={<ToolOutlined />}
            onClick={handleRun}
          >
            诊断 {type} CLI 环境
          </Button>
          {report && (
            <Button
              size="small"
              type="primary"
              ghost
              icon={copied ? <CheckOutlined /> : <CopyOutlined />}
              onClick={handleCopy}
            >
              {copied ? '已复制' : '复制脱敏诊断'}
            </Button>
          )}
        </div>
      </div>
      {report && (
        <div className="cli-diag-report-area">
          <div className="cli-diag-report-head">
            <span className="cli-diag-report-label">脱敏运行诊断输出</span>
            <Button size="small" type="link" onClick={() => setReport('')}>
              收起报告
            </Button>
          </div>
          <Input.TextArea
            aria-label="脱敏 CLI 诊断"
            readOnly
            rows={5}
            value={report}
            className="cli-diag-textarea"
          />
        </div>
      )}
      {error && <Alert type="error" showIcon message={error} style={{ marginTop: 8 }} />}
    </div>
  )
}
