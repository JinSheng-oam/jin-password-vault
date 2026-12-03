import React, { useState } from 'react'
import { Alert, Button, Space } from 'antd'
import { checkRelease } from '../../public/release-update'

export default function ExtensionUpdate () {
  const current = chrome.runtime.getManifest().version
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const check = async () => {
    setBusy(true)
    setResult(null)
    setError('')
    try {
      let browserUpdate
      try { browserUpdate = await chrome.runtime.requestUpdateCheck?.() } catch (_) {}
      if (browserUpdate?.status === 'update_available') {
        setResult({ status: 'ready', version: browserUpdate.version })
        return
      }
      const release = await checkRelease(current, 'extension')
      setResult({ ...release, throttled: browserUpdate?.status === 'throttled' })
    } catch (failure) {
      setError(failure.message || '检查更新失败，请重试')
    } finally { setBusy(false) }
  }

  const download = async () => {
    try { await chrome.tabs.create({ url: result.url }) } catch (_) { setError('无法打开更新包，请重试') }
  }

  return <section className="autofill-shortcuts" aria-label="扩展更新">
    <h3>扩展更新</h3>
    <p>当前版本 v{current}</p>
    <Space wrap>
      <Button size="small" loading={busy} onClick={check}>检查更新</Button>
      {result?.status === 'ready' && <Button size="small" type="primary" onClick={() => chrome.runtime.reload()}>应用 v{result.version}</Button>}
      {result?.status === 'available' && <Button size="small" onClick={download}>下载 v{result.version} ZIP</Button>}
    </Space>
    {result?.status === 'available' && <p role="status">ZIP 安装版请覆盖原扩展目录，再到浏览器扩展管理页重新加载。</p>}
    {result?.status === 'missing' && <p role="status">v{result.version} 的扩展包尚未就绪。</p>}
    {result?.status === 'current' && <p role="status">已是最新 GitHub 稳定版。</p>}
    {result?.throttled && <p role="status">浏览器暂时限制商店查询频率，请稍后重试。</p>}
    {error && <Alert type="error" showIcon message={error} />}
  </section>
}
