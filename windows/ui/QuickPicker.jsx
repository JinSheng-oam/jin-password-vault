import React from 'react'
import { useState } from 'react'
import { Button, Empty, Input, Modal, message } from 'antd'
import { CopyOutlined, KeyOutlined, SearchOutlined } from '@ant-design/icons'
import { desk } from './desktop'
import { AccountMark } from './AccountMark'

export function QuickPicker({ accounts, onClose }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const rows = accounts.filter((item) =>
    [item.title, item.username, item.link, ...(item.groupPath || [])]
      .join('\n')
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase())
  )
  const copy = async (account, field) => {
    setBusy(account.id + field)
    try {
      await desk.copyAccountField(account.id, field)
      message.success(field === 'password' ? '密码已复制，30 秒后清理剪贴板' : '用户名已复制')
      onClose()
    } catch (failure) {
      message.error(failure.message || '复制失败')
    } finally {
      setBusy('')
    }
  }
  return (
    <Modal open title="快速选择账号" footer={null} width={560} onCancel={onClose}>
      <Input
        autoFocus
        size="large"
        prefix={<SearchOutlined className="search-prefix-icon" />}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="搜索账号名称、用户名或网址"
        allowClear
      />
      <div className="quick-list">
        {rows.slice(0, 30).map((account) => (
          <div className="quick-row" key={account.id}>
            <AccountMark account={account} />
            <div>
              <strong>{account.title}</strong>
              <span>
                {account.username || '未填写用户名'}{account.link ? ` · ${account.link}` : ''}
              </span>
            </div>
            <Button
              size="small"
              loading={busy === account.id + 'username'}
              icon={<CopyOutlined />}
              disabled={!account.username}
              onClick={() => copy(account, 'username')}
            >
              用户名
            </Button>
            <Button
              size="small"
              type="primary"
              loading={busy === account.id + 'password'}
              icon={<KeyOutlined />}
              onClick={() => copy(account, 'password')}
            >
              密码
            </Button>
          </div>
        ))}
      </div>
      {!rows.length && <Empty description="没有匹配的账号" />}
      <div className="quick-foot">仅复制到剪贴板，不会自动输入或提交。</div>
    </Modal>
  )
}
