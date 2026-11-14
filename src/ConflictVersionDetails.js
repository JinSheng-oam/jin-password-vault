import React from 'react'
import { Alert, Tag } from 'antd'
import { getConflictPlaintextRows } from '../public/conflict-diff'

export { getConflictPlaintextRows }

export function ConflictVersionDetails ({ details }) {
  if (!details?.versions?.length) return null
  const rows = getConflictPlaintextRows(details.versions)
  return (
    <div
      style={{
        marginTop: 8,
        padding: '8px 10px',
        borderRadius: 8,
        border: '1px solid var(--vault-border, rgba(128,128,128,0.25))',
        background: 'var(--vault-surface-soft, rgba(128,128,128,0.06))',
        fontSize: 12
      }}
    >
      <Alert
        type='warning'
        showIcon
        message='明文差异仅在当前弹窗临时解密展示，关闭或离开后会立即清除。'
        style={{ marginBottom: 8 }}
      />
      {!rows.length ? (
        <span>未检测到可展示的字段明文差异（可能仅分组或元数据时间不同）。</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {rows.map(row => (
            <div
              key={row.field}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 2,
                paddingBottom: 4,
                borderBottom: '1px dashed var(--vault-border, rgba(128,128,128,0.2))'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong>{row.label}</strong>
                {row.differs && <Tag color='orange'>存在差异</Tag>}
              </div>
              {row.values.map((value, idx) => (
                <div key={idx} style={{ wordBreak: 'break-all' }}>
                  <Tag>{`版本 ${idx + 1}`}</Tag>
                  <code style={{ userSelect: 'text' }}>{value || '（空）'}</code>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
