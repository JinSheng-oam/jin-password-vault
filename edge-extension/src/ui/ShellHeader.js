import React from 'react'
import { Button, Tooltip } from 'antd'
import { DisconnectOutlined, LockOutlined, ReloadOutlined, SettingOutlined } from '@ant-design/icons'
import { CloudSyncOutlined } from '@ant-design/icons'
import { StatusBadge } from './StatusBadge'

export const ShellHeader = ({ snapshot, onRefresh, onLock, onUnpair, onWebdav, onSettings, compact }) => (
  <header className={`vault-header${compact ? ' is-compact' : ''}`}>
    <div className="vault-brand">
      <div className={`brand-seal${compact ? ' is-sm' : ''}`} title="墨匣 密码管理器">
        <span>墨</span>
      </div>
      <div className="vault-brand-text">
        <div className="vault-brand-title">
          <strong className="brand-name">墨匣</strong>
          {!compact && <span className="brand-sub-title">密码管理器</span>}
        </div>
        {!compact && (
          <span className="vault-mode-caption">
            {snapshot.vaultMode === 'standalone' ? 'WebDAV 独立密码库' : 'uTools 本地密码库'}
          </span>
        )}
      </div>
    </div>
    <div className="vault-header-actions">
      {!compact && <StatusBadge connection={snapshot.connection} independent={snapshot.vaultMode === 'standalone'} />}
      <Tooltip title="自动填充设置">
        <Button aria-label="自动填充设置" icon={<SettingOutlined />} onClick={onSettings} />
      </Tooltip>
      <Tooltip title="多端同步中心">
        <Button aria-label="多端同步中心" icon={<CloudSyncOutlined />} onClick={onWebdav} />
      </Tooltip>
      <Tooltip title="刷新">
        <Button aria-label="刷新" icon={<ReloadOutlined />} onClick={onRefresh} />
      </Tooltip>
      {snapshot.connection === 'unlocked' && (
        <Tooltip title="锁定密码库">
          <Button aria-label="锁定密码库" icon={<LockOutlined />} onClick={onLock} />
        </Tooltip>
      )}
      {!compact && snapshot.vaultMode !== 'standalone' && snapshot.connection !== 'unpaired' && (
        <Tooltip title="断开当前扩展">
          <Button aria-label="断开当前扩展" danger icon={<DisconnectOutlined />} onClick={onUnpair} />
        </Tooltip>
      )}
    </div>
  </header>
)
