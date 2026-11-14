import React, { useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Empty, Modal, Select, Tag, message } from 'antd'
import { ImportOutlined, UploadOutlined } from '@ant-design/icons'
import { desk } from './desktop'

const ACTION_TAG = {
  create: { label: '新增', color: 'green' },
  review: { label: '同名异密', color: 'orange' },
  duplicate: { label: '已存在(跳过)', color: 'default' },
  invalid: { label: '缺密码(跳过)', color: 'red' }
}

export function ImportCsvModal({ groups, defaultGroupId, onClose, onImported }) {
  const fileInputRef = useRef(null)
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState(null)
  const [groupId, setGroupId] = useState(() => defaultGroupId || groups[0]?.id || '')
  const [approved, setApproved] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const groupOptions = useMemo(
    () =>
      (groups || []).map((group) => ({
        value: group.id,
        label: (group.path || [group.name]).join(' / ')
      })),
    [groups]
  )

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 1024 * 1024) {
      setError('CSV 文件不能超过 1 MB')
      return
    }
    setBusy(true)
    setError('')
    try {
      const content = await file.text()
      const next = await desk.call('imports.previewBrowserCsv', { fileName: file.name, content })
      setFileName(file.name)
      setPreview(next)
      setApproved([])
    } catch (failure) {
      setError(failure.message || 'CSV 解析失败')
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!preview) return
    if (!groupId) {
      setError('请选择目标分组')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await desk.call('imports.commit', {
        token: preview.token,
        groupId,
        approved
      })
      message.success(`成功导入 ${result.imported} 个账号`)
      await onImported()
      onClose()
    } catch (failure) {
      setError(failure.message || '导入失败')
    } finally {
      setBusy(false)
    }
  }

  const toggleApproved = (sourceId, checked) => {
    setApproved((current) =>
      checked ? [...new Set([...current, sourceId])] : current.filter((item) => item !== sourceId)
    )
  }

  const totalToImport = preview ? (preview.counts?.create || 0) + approved.length : 0

  return (
    <Modal
      open
      centered
      width={620}
      title={
        <span>
          <ImportOutlined /> 从浏览器 CSV 导入密码
        </span>
      }
      onCancel={busy ? undefined : onClose}
      closable={!busy}
      maskClosable={!busy}
      footer={[
        <Button key="cancel" disabled={busy} onClick={onClose}>
          取消
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={busy}
          disabled={!preview || !groupId || totalToImport === 0}
          onClick={handleCommit}
        >
          导入 {totalToImport > 0 ? `${totalToImport} 项` : ''}
        </Button>
      ]}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={handleFileChange}
      />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Button icon={<UploadOutlined />} loading={busy} onClick={() => fileInputRef.current?.click()}>
            {fileName ? '重新选择 CSV' : '选择 Chrome / Edge 导出的 CSV'}
          </Button>
          {fileName && <span style={{ fontSize: 12, opacity: 0.75 }}>{fileName}</span>}
        </div>

        {error && <Alert type="error" showIcon message={error} />}

        {preview && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Tag color="green">新增 {preview.counts?.create || 0}</Tag>
              <Tag color="orange">同账号异密 {preview.counts?.review || 0}</Tag>
              <Tag>重复跳过 {preview.counts?.duplicate || 0}</Tag>
              {(preview.counts?.invalid || 0) > 0 && <Tag color="red">缺少密码 {preview.counts.invalid}</Tag>}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 13 }}>导入分组</span>
              <Select
                value={groupId || undefined}
                onChange={setGroupId}
                options={groupOptions}
                placeholder="选择目标分组"
                style={{ flex: 1 }}
              />
            </div>

            <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid rgba(0,0,0,0.08)', borderRadius: 8, padding: 8 }}>
              {preview.accounts?.length ? (
                preview.accounts.map((row) => {
                  const meta = ACTION_TAG[row.action] || { label: row.action, color: 'default' }
                  return (
                    <div
                      key={row.sourceId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '6px 4px',
                        borderBottom: '1px solid rgba(0,0,0,0.05)'
                      }}
                    >
                      {row.action === 'review' ? (
                        <Checkbox
                          checked={approved.includes(row.sourceId)}
                          onChange={(e) => toggleApproved(row.sourceId, e.target.checked)}
                        />
                      ) : (
                        <Checkbox checked={row.action === 'create'} disabled />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.title || '未命名账号'}
                        </div>
                        <div style={{ fontSize: 12, opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.username || '无用户名'} {row.link ? `· ${row.link}` : ''}
                        </div>
                      </div>
                      <Tag color={meta.color}>{meta.label}</Tag>
                    </div>
                  )
                })
              ) : (
                <Empty description="未从 CSV 中解析出账号记录" />
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
