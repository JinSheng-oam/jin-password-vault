import React, { useState } from 'react'
import { Alert, Checkbox, Pagination } from 'antd'

const labels = { create: '新增', duplicate: '完全重复 · 跳过', review: '密码不同 · 待确认', invalid: '无密码 · 跳过' }
const pageSize = 12

export function BrowserImportRows({ preview, approved, onApprove, busy }) {
  const [page, setPage] = useState(1)
  const { counts, accounts } = preview
  const rows = [...accounts.filter(row => row.action === 'review'), ...accounts.filter(row => row.action !== 'review')]
  return (
    <>
      <Alert type={counts.review ? 'warning' : 'info'} showIcon
        message={`新增 ${counts.create} · 重复 ${counts.duplicate} · 待确认 ${counts.review} · 无效 ${counts.invalid}`}
        description={counts.review ? '相同网站和用户名下出现不同密码。勾选后另存为新记录，已有账号不会被覆盖。' : undefined}
      />
      <ul aria-label="导入预览记录" tabIndex={0} style={{ paddingInlineStart: 20, maxHeight: 'min(42vh, 24rem)', overflowY: 'auto' }}>
        {rows.slice((page - 1) * pageSize, page * pageSize).map(row => (
          <li key={row.sourceId} style={{ overflowWrap: 'anywhere', marginBlock: 8 }}>
            <strong>{row.title || '未命名账号'}</strong>{row.username ? ` · ${row.username}` : ''}
            {row.link ? ` · ${row.link}` : ''} · {labels[row.action]}
            {row.action === 'review' && (
              <div><Checkbox aria-label={`另存 ${row.title || '未命名账号'}`} disabled={busy} checked={approved.includes(row.sourceId)}
                onChange={event => onApprove(row.sourceId, event.target.checked)}>另存此条</Checkbox></div>
            )}
          </li>
        ))}
      </ul>
      {rows.length > pageSize && <Pagination simple size="small" current={page} pageSize={pageSize} total={rows.length} onChange={setPage} />}
    </>
  )
}
