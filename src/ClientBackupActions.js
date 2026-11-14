import React, { useState } from 'react'
import { Alert, Button, Modal } from 'antd'

export function selectTextFile (accept = '.json,application/json') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = accept
    input.oncancel = () => resolve(null)
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      if (file.size > 64 * 1024 * 1024) return reject(new Error('文件超过 64 MB'))
      try { resolve(await file.text()) } catch (_) { reject(new Error('无法读取文件')) }
    }
    input.click()
  })
}

export function downloadJsonFile (data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ClientBackupActions ({ call, onChanged }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async operation => {
    setBusy(true); setError('')
    try { await operation() } catch (failure) {
      const detail = failure.message || '操作失败'
      setError(detail)
      Modal.error({ title: '操作未完成', content: detail })
    } finally { setBusy(false) }
  }
  const choose = async () => {
    const content = await selectTextFile()
    if (!content) return null
    let envelope
    try { envelope = JSON.parse(content) } catch (_) { throw new Error('请选择有效的加密 JSON 备份') }
    return envelope
  }
  return <div className="settings-actions">
    <Button disabled={busy} onClick={() => run(async () => {
      const envelope = await choose(); if (!envelope) return
      const preview = await call('backup.preview', { envelope })
      Modal.confirm({ title: '合并加密备份？', content: `已验证同一密码库和同步代次，包含 ${preview.accounts} 个账号、${preview.trash} 条回收记录。先合并到本机，保留当前修改；开启双向同步时，合并结果可传播到其他设备。冲突需手动处理。`, onOk: () => run(async () => { await call('backup.importEncrypted', { envelope }); await onChanged() }) })
    })}>从加密文件恢复</Button>
    <Button danger disabled={busy} onClick={() => run(async () => {
      const backup = await choose(); if (!backup) return
      Modal.confirm({ title: '删除本机密码库？', content: '仅在没有待上传修改和冲突，且所选备份完整匹配当前库时执行。云端数据保留。', okText: '确认删除本机库', okButtonProps: { danger: true }, onOk: () => run(async () => { await call('session.clearLocal', { backup, confirmed: true }); await onChanged() }) })
    })}>校验备份后删除本机库</Button>
    {error && <Alert type="error" showIcon message={error} />}
  </div>
}
