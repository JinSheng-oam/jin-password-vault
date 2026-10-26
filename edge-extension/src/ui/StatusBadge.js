import React from 'react'

export const StatusBadge = ({ connection, independent }) => {
  const text =
    {
      unpaired: '未配对',
      offline: 'uTools 离线',
      locked: '已锁定',
      unlocked: independent ? '已解锁' : '已连接'
    }[connection] || '连接中'
  return (
    <span className={'vault-status vault-status-' + connection}>
      <span className="vault-status-dot" />
      <span className="vault-status-text">{text}</span>
    </span>
  )
}
