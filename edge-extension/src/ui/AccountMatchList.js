import React from 'react'
import { Button, Empty } from 'antd'
import { CopyOutlined, KeyOutlined, LoginOutlined, StarFilled } from '@ant-design/icons'
import { AccountMark } from '../service-icons'

export const AccountMatchList = ({
  accounts,
  onFill,
  onCopy,
  busyId,
  copying,
  canFill,
  searching,
  onSearch,
  allAccounts = false
}) => (
  <div className="match-list">
    {accounts.length === 0 ? (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={
          searching
            ? '没有找到账号，试试其他关键词'
            : allAccounts
            ? '密码库暂无账号，可在侧边栏新增或导入'
            : canFill
              ? '没有匹配当前网站的账号。可搜索已有账号，检查保存的登录网址。'
              : '当前页面无法填充；可搜索密码库并手动复制。'
        }
      >
        {!searching && !allAccounts && onSearch && <Button onClick={onSearch}>搜索密码库</Button>}
      </Empty>
    ) : (
      accounts.map((account) => (
        <div className="match-item" key={account.id}>
          <div className="match-item-head">
            <AccountMark account={account} />
            <div className="match-item-content">
              <strong title={account.title}>
                {account.favorite && <StarFilled className="match-item-favorite" aria-label="已收藏" />}
                {account.title || '未命名账号'}
              </strong>
              <span title={account.username}>{account.username || '未填写用户名'}</span>
              <span className="match-item-meta" title={account.link}>
                {account.link || (account.groupPath || []).join(' / ') || '未设置登录地址'}
              </span>
            </div>
          </div>
          <div className="match-item-actions">
            <Button
              type="primary"
              icon={<LoginOutlined />}
              loading={busyId === account.id}
              disabled={!canFill || Boolean(copying) || Boolean(busyId && busyId !== account.id)}
              onClick={() => onFill(account)}
            >
              填充
            </Button>
            <Button
              icon={<CopyOutlined />}
              aria-label={`复制用户名：${account.title || '未命名账号'}`}
              loading={copying === account.id + ':username'}
              disabled={!account.username || Boolean(busyId) || Boolean(copying && copying !== account.id + ':username')}
              onClick={() => onCopy(account, 'username')}
            >
              用户名
            </Button>
            <Button
              icon={<KeyOutlined />}
              aria-label={`复制密码：${account.title || '未命名账号'}`}
              loading={copying === account.id + ':password'}
              disabled={Boolean(busyId) || Boolean(copying && copying !== account.id + ':password')}
              onClick={() => onCopy(account, 'password')}
            >
              密码
            </Button>
          </div>
        </div>
      ))
    )}
  </div>
)
