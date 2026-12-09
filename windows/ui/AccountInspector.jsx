import { OneTimeCode } from '../../src/OneTimeCode'
import { entryType, isLoginEntry, typeLabel } from '../../public/entry-policy'
import React from 'react'
import { AccountMark } from './AccountMark'
import { Button, Dropdown, Empty, Select, Tag, Tooltip, message } from 'antd'
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  MoreOutlined,
  RightOutlined,
  StarFilled,
  StarOutlined,
  TagOutlined
} from '@ant-design/icons'
import { groupTone } from './groupIcons'
import { desk } from './desktop'
import { extractTags, getPureRemark } from '../vault/tags'

export function AccountInspector({ model, actions }) {
  const { snapshot, revealedPassword, revealing, flatGroupOptions, selectedAccount } = model
  const {
    toggleFavorite,
    openEditorFor,
    removeAccount,
    setDetailOpen,
    setRevealedPassword,
    handleCopyUsername,
    toggleRevealPassword,
    handleCopyPassword,
    handleOpenLink,
    moveAccount,
    toggleTagFilter,
    formatDate
  } = actions
  return (
    <aside className="account-inspector" aria-label="账号详情">
      {selectedAccount ? (
        <>
          {/* 头部区：超大品牌彩色图标 + 标题 + 收藏/更多/关闭 */}
          <header className="inspector-heading">
            <AccountMark account={selectedAccount} large />
            <div className="inspector-heading-copy">
              <div className="inspector-title-row">
                <h2>{selectedAccount.title || '账号详情'}</h2>
                <div className="inspector-top-actions">
                  <Button
                    type="text"
                    className={'favorite-button' + (selectedAccount.favorite ? ' is-favorite' : '')}
                    aria-label={selectedAccount.favorite ? '取消常用' : '设为常用'}
                    icon={selectedAccount.favorite ? <StarFilled className="star-active" /> : <StarOutlined />}
                    title={selectedAccount.favorite ? '取消常用' : '设为常用'}
                    onClick={() => toggleFavorite(selectedAccount)}
                  />
                  <Dropdown
                    menu={{
                      items: [
                        { key: 'edit', icon: <EditOutlined />, label: '编辑账号' },
                        { key: 'delete', icon: <DeleteOutlined />, label: '删除账号', danger: true }
                      ],
                      onClick: ({ key }) =>
                        key === 'edit' ? openEditorFor(selectedAccount) : removeAccount(selectedAccount)
                    }}
                    trigger={['click']}
                  >
                    <Button type="text" className="more-action-button" aria-label="更多操作" icon={<MoreOutlined />} />
                  </Dropdown>
                  <Button
                    type="text"
                    className="close-inspector-btn"
                    aria-label="收起详情"
                    icon={<RightOutlined />}
                    title="收起详情"
                    onClick={() => {
                      setDetailOpen(false)
                      setRevealedPassword('')
                    }}
                  />
                </div>
              </div>
              <span className={'inspector-group tone-' + groupTone(selectedAccount.groupId)}>
                {selectedAccount.groupPath?.at(-1) ||
                  snapshot.groups.find((group) => group.id === selectedAccount.groupId)?.name ||
                  '未分组'}
              </span>
            </div>
          </header>

          {entryType(selectedAccount) === 'login' && (
            <>
              {/* 字段区：用户名 */}
              <div className="inspector-field">
                <label>用户名</label>
                <div className="inspector-value">
                  <span className="inspector-text">{selectedAccount.username || '未填写'}</span>
                  <Tooltip title="复制用户名">
                    <Button
                      type="text"
                      aria-label="复制用户名"
                      icon={<CopyOutlined />}
                      disabled={!selectedAccount.username}
                      onClick={() => handleCopyUsername(selectedAccount)}
                    />
                  </Tooltip>
                </div>
              </div>

              {/* 字段区：密码（支持明文切换 + 复制） */}
              <div className="inspector-field">
                <label>密码</label>
                <div className="inspector-value">
                  <span className={'inspector-text ' + (revealedPassword ? 'plain-password' : 'masked-password')}>
                    {revealedPassword ? revealedPassword : '••••••••••••'}
                  </span>
                  <div className="inspector-value-tools">
                    <Tooltip title={revealedPassword ? '隐藏明文' : '查看密码明文'}>
                      <Button
                        type="text"
                        aria-label={revealedPassword ? '隐藏明文' : '查看密码明文'}
                        loading={revealing}
                        icon={revealedPassword ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                        onClick={toggleRevealPassword}
                      />
                    </Tooltip>
                    <Tooltip title="复制密码">
                      <Button type="text" aria-label="复制密码" icon={<CopyOutlined />} onClick={() => handleCopyPassword(selectedAccount)} />
                    </Tooltip>
                  </div>
                </div>
              </div>

              {/* 字段区：网站 / 地址 */}
              <div className="inspector-field">
                <label>网站 / 地址</label>
                <div className="inspector-value">
                  <a
                    className="inspector-url"
                    href="#"
                    title={selectedAccount.link}
                    onClick={(e) => handleOpenLink(selectedAccount.link, e)}
                  >
                    {selectedAccount.link || '未填写'}
                  </a>
                  {selectedAccount.link && (
                    <Tooltip title="复制网址">
                      <Button
                        type="text"
                        aria-label="复制网址"
                        icon={<CopyOutlined />}
                        onClick={async () => {
                          try {
                            await desk.copyText(selectedAccount.link)
                            message.success('网址已复制')
                          } catch (f) {
                            message.error(f.message)
                          }
                        }}
                      />
                    </Tooltip>
                  )}
                </div>
              </div>
              {Array.isArray(selectedAccount.uris) && selectedAccount.uris.length > 1 && (
                <div className="inspector-field">
                  <label>附加网址</label>
                  <div className="inspector-value">
                    <span className="inspector-text">{selectedAccount.uris.map((item) => `${item.uri} (${item.match})`).join(' · ')}</span>
                  </div>
                </div>
              )}
            </>
          )}

          {entryType(selectedAccount) === 'card' && (
            <>
              <div className="inspector-field">
                <label>持卡人</label>
                <div className="inspector-value"><span className="inspector-text">{selectedAccount.cardholder || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>卡号</label>
                <div className="inspector-value">
                  <span className="inspector-text">{selectedAccount.cardLast4 ? `•••• ${selectedAccount.cardLast4}` : '未填写'}</span>
                  <Tooltip title="复制卡号">
                    <Button
                      type="text"
                      icon={<CopyOutlined />}
                      disabled={!selectedAccount.cardLast4}
                      onClick={async () => {
                        const full = await desk.call('accounts.get', { id: selectedAccount.id })
                        await desk.copyText(full.number || '')
                        message.success('卡号已复制')
                      }}
                    />
                  </Tooltip>
                </div>
              </div>
              <div className="inspector-field">
                <label>有效期</label>
                <div className="inspector-value">
                  <span className="inspector-text">{[selectedAccount.expMonth, selectedAccount.expYear].filter(Boolean).join(' / ') || '未填写'}</span>
                </div>
              </div>
            </>
          )}

          {entryType(selectedAccount) === 'note' && (
            <div className="inspector-field note-field">
              <label>笔记正文</label>
              <p className="inspector-note">{selectedAccount.content || selectedAccount.remark || '暂无内容'}</p>
            </div>
          )}

          {entryType(selectedAccount) === 'identity' && (
            <>
              <div className="inspector-field">
                <label>姓名</label>
                <div className="inspector-value"><span className="inspector-text">{selectedAccount.fullName || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>电话 / 邮箱</label>
                <div className="inspector-value"><span className="inspector-text">{[selectedAccount.phone, selectedAccount.email].filter(Boolean).join(' · ') || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>地址</label>
                <div className="inspector-value"><span className="inspector-text">{selectedAccount.address || '未填写'}</span></div>
              </div>
            </>
          )}

          {/* 字段区：分组下拉框 */}
          <div className="inspector-field">
            <label>分组</label>
            <Select
              className="inspector-select"
              value={selectedAccount.groupId || ''}
              onChange={moveAccount}
              options={[
                { value: '', label: '未分组' },
                ...flatGroupOptions.map((group) => ({
                  value: group.id,
                  label: (group.path || [group.name]).join(' / ')
                }))
              ]}
            />
          </div>

          {/* 字段区：标签 */}
          <div className="inspector-field tags-field">
            <label>标签</label>
            <div className="inspector-tags-list">
              {extractTags(selectedAccount).map((t) => (
                <Tag
                  key={t}
                  color="volcano"
                  className="clickable-inspector-tag"
                  onClick={() => toggleTagFilter(t)}
                  title={`点击按 #${t} 过滤`}
                >
                  <TagOutlined style={{ marginRight: 3 }} />#{t}
                </Tag>
              ))}
              {!extractTags(selectedAccount).length && (
                <span className="empty-tags-hint">暂无标签（在编辑账号时添加）</span>
              )}
            </div>
          </div>

          {/* 字段区：备注 */}
          <div className="inspector-field note-field">
            <label>备注</label>
            <p className="inspector-note">{getPureRemark(selectedAccount) || '暂无备注'}</p>
          </div>

          <Tag>{typeLabel(selectedAccount)}</Tag>
          <OneTimeCode account={selectedAccount} call={desk.call} copy={desk.copyText} />
          {isLoginEntry(selectedAccount) && Array.isArray(selectedAccount.passkeys) && selectedAccount.passkeys.length > 0 && (
            <div className="inspector-field">
              <label>通行密钥 ({selectedAccount.passkeys.length})</label>
              <div className="inspector-meta">
                {selectedAccount.passkeys.map((item) => (
                  <React.Fragment key={item.id}>
                    <span>{item.rpName || item.rpId}</span>
                    <b>{item.userName || item.rpId}</b>
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}
          {isLoginEntry(selectedAccount) && <Button onClick={() => actions.openHistory(selectedAccount)}>密码历史</Button>}
          {/* 元数据 */}
          <div className="inspector-meta">
            <span>创建时间</span>
            <b>{formatDate(selectedAccount.createAt)}</b>
            <span>上次使用</span>
            <b>{formatDate(selectedAccount.lastUsedAt)}</b>
            <span>修改时间</span>
            <b>{formatDate(selectedAccount.updateAt)}</b>
          </div>

          {/* 底部操作按钮：编辑 & 删除 */}
          <div className="inspector-actions">
            <Button
              type="primary"
              className="inspector-edit-btn"
              icon={<EditOutlined />}
              onClick={() => openEditorFor(selectedAccount)}
            >
              编辑
            </Button>
            <Button
              className="inspector-del-btn"
              icon={<DeleteOutlined />}
              onClick={() => removeAccount(selectedAccount)}
            >
              删除
            </Button>
          </div>
        </>
      ) : (
        <Empty description="从列表中选择一个账号以查看详情" />
      )}
    </aside>
  )
}
