import React, { useEffect, useState } from 'react'
import { Alert, Button, Modal, Progress, Space } from 'antd'
import { desk } from './desktop'

export function ApplicationUpdate () {
  const [update, setUpdate] = useState(null)
  const [action, setAction] = useState('')
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => desk.onUpdateProgress?.(setProgress), [])

  const run = async (name, task) => {
    setAction(name)
    setError('')
    try { await task() } catch (failure) {
      setError(failure.message || '更新失败，请重试')
    } finally { setAction('') }
  }

  const install = () => Modal.confirm({
    title: `安装 v${update.version}？`,
    content: '墨匣将退出并打开安装程序，请先保存正在编辑的内容。',
    okText: '退出并安装',
    cancelText: '取消',
    onOk: () => run('install', () => desk.installUpdate(update.version))
  })

  return <section className="settings-section">
    {update && <p>当前版本 v{update.current}</p>}
    <Space wrap>
      <Button disabled={Boolean(action)} loading={action === 'check'} onClick={() => run('check', async () => {
        setUpdate(null)
        setReady(false)
        setUpdate(await desk.checkUpdate())
      })}>
        检查更新
      </Button>
      {update?.status === 'available' && <Button type="primary" disabled={Boolean(action)} onClick={ready ? install : () => {
        setProgress(0)
        run('download', async () => {
          await desk.downloadUpdate(update.version)
          setReady(true)
        })
      }}>{ready ? `安装 v${update.version}` : `下载 v${update.version}`}</Button>}
    </Space>
    {action === 'download' && <Progress percent={progress} aria-label="更新下载进度" />}
    {update?.status === 'current' && <p role="status">已是最新稳定版</p>}
    {update?.status === 'unsupported' && <p role="status">应用内安装适用于 Windows x64 正式安装版</p>}
    {update?.status === 'missing' && <p role="status">v{update.version} 的已校验安装包尚未就绪</p>}
    {error && <Alert showIcon type="error" message={error} />}
  </section>
}
