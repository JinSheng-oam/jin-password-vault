import { OneTimeCode } from '../../src/OneTimeCode'
import { entryType, isLoginEntry, typeLabel } from '../../public/entry-policy'
import { MATCH_MODE_LABELS } from '../../web-shared/entry-fields'
import React, { useEffect, useState } from 'react'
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
  const [detailDoc, setDetailDoc] = useState(null)
  const [revealedFields, setRevealedFields] = useState({})
  const selectedId = selectedAccount?.id
  const selectedRev = selectedAccount?.rev

  useEffect(() => {
    setRevealedFields({})
    if (!selectedId) {
      setDetailDoc(null)
      return undefined
    }
    let active = true
    desk
      .call('accounts.get', { id: selectedId, includePassword: false })
      .then((doc) => {
        if (active) setDetailDoc(doc)
      })
      .catch(() => {
        if (active) setDetailDoc(null)
      })
    return () => {
      active = false
    }
  }, [selectedId, selectedRev])

  const viewAccount = selectedAccount && detailDoc?.id === selectedAccount.id
    ? { ...selectedAccount, ...detailDoc }
    : selectedAccount

  const revealAndRead = async (getter, key) => {
    try {
      const full = await desk.call('accounts.get', { id: selectedAccount.id, includePassword: true })
      const val = getter(full) || ''
      if (key) setRevealedFields((prev) => ({ ...prev, [key]: val }))
      return val
    } catch (failure) {
      message.error(failure?.message || '读取字段失败')
      return null
    }
  }

  const copySecretField = async (label, getter) => {
    const val = await revealAndRead(getter)
    if (val === null) return
    if (!val) {
      message.info(`未填写${label}`)
      return
    }
    try {
      await desk.copyText(val)
      message.success(`${label}已复制，30 秒后自动清理`)
    } catch (failure) {
      message.error(failure?.message || '复制失败')
    }
  }

  const toggleSecretField = async (key, getter) => {
    if (revealedFields[key] !== undefined) {
      setRevealedFields((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }
    await revealAndRead(getter, key)
  }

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
                    <span className="inspector-text">
                      {selectedAccount.uris.map((item) => `${item.uri} (${MATCH_MODE_LABELS[item.match] || item.match})`).join(' · ')}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {entryType(viewAccount) === 'card' && (
            <>
              <div className="inspector-field">
                <label>持卡人</label>
                <div className="inspector-value"><span className="inspector-text">{viewAccount.cardholder || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>卡号</label>
                <div className="inspector-value">
                  <span className="inspector-text">
                    {revealedFields.number !== undefined
                      ? (revealedFields.number || '未填写')
                      : (viewAccount.cardLast4 ? `•••• ${viewAccount.cardLast4}` : '未填写')}
                  </span>
                  <div className="inspector-value-tools">
                    <Tooltip title={revealedFields.number !== undefined ? '隐藏卡号' : '查看卡号'}>
                      <Button
                        type="text"
                        aria-label={revealedFields.number !== undefined ? '隐藏卡号' : '查看卡号'}
                        disabled={!viewAccount.cardLast4}
                        icon={revealedFields.number !== undefined ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                        onClick={() => toggleSecretField('number', (full) => full.number)}
                      />
                    </Tooltip>
                    <Tooltip title="复制卡号">
                      <Button
                        type="text"
                        aria-label="复制卡号"
                        icon={<CopyOutlined />}
                        disabled={!viewAccount.cardLast4}
                        onClick={() => copySecretField('卡号', (full) => full.number)}
                      />
                    </Tooltip>
                  </div>
                </div>
              </div>
              <div className="inspector-field">
                <label>有效期</label>
                <div className="inspector-value">
                  <span className="inspector-text">{[viewAccount.expMonth, viewAccount.expYear].filter(Boolean).join(' / ') || '未填写'}</span>
                </div>
              </div>
              <div className="inspector-field">
                <label>安全码 (CVV)</label>
                <div className="inspector-value">
                  <span className={'inspector-text ' + (revealedFields.cvv ? 'plain-password' : 'masked-password')}>
                    {revealedFields.cvv !== undefined ? (revealedFields.cvv || '未填写') : '•••'}
                  </span>
                  <div className="inspector-value-tools">
                    <Button
                      type="text"
                      aria-label={revealedFields.cvv !== undefined ? '隐藏 CVV' : '查看 CVV'}
                      icon={revealedFields.cvv !== undefined ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                      onClick={() => toggleSecretField('cvv', (full) => full.cvv)}
                    />
                    <Button
                      type="text"
                      aria-label="复制 CVV"
                      icon={<CopyOutlined />}
                      onClick={() => copySecretField('CVV', (full) => full.cvv)}
                    />
                  </div>
                </div>
              </div>
              <div className="inspector-field">
                <label>PIN</label>
                <div className="inspector-value">
                  <span className={'inspector-text ' + (revealedFields.pin ? 'plain-password' : 'masked-password')}>
                    {revealedFields.pin !== undefined ? (revealedFields.pin || '未填写') : '••••'}
                  </span>
                  <div className="inspector-value-tools">
                    <Button
                      type="text"
                      aria-label={revealedFields.pin !== undefined ? '隐藏 PIN' : '查看 PIN'}
                      icon={revealedFields.pin !== undefined ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                      onClick={() => toggleSecretField('pin', (full) => full.pin)}
                    />
                    <Button
                      type="text"
                      aria-label="复制 PIN"
                      icon={<CopyOutlined />}
                      onClick={() => copySecretField('PIN', (full) => full.pin)}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {entryType(viewAccount) === 'note' && (
            <div className="inspector-field note-field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label>笔记正文</label>
                {viewAccount.content && (
                  <Button
                    type="text"
                    size="small"
                    aria-label="复制笔记正文"
                    icon={<CopyOutlined />}
                    onClick={() => copySecretField('笔记正文', (full) => full.content)}
                  />
                )}
              </div>
              <p className="inspector-note" style={{ whiteSpace: 'pre-wrap' }}>
                {viewAccount.content || viewAccount.remark || '暂无内容'}
              </p>
            </div>
          )}

          {entryType(viewAccount) === 'identity' && (
            <>
              <div className="inspector-field">
                <label>姓名</label>
                <div className="inspector-value"><span className="inspector-text">{viewAccount.fullName || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>证件号</label>
                <div className="inspector-value">
                  <span className={'inspector-text ' + (revealedFields.idNumber ? 'plain-password' : 'masked-password')}>
                    {revealedFields.idNumber !== undefined ? (revealedFields.idNumber || '未填写') : '••••••••'}
                  </span>
                  <div className="inspector-value-tools">
                    <Button
                      type="text"
                      aria-label={revealedFields.idNumber !== undefined ? '隐藏证件号' : '查看证件号'}
                      icon={revealedFields.idNumber !== undefined ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                      onClick={() => toggleSecretField('idNumber', (full) => full.idNumber)}
                    />
                    <Button
                      type="text"
                      aria-label="复制证件号"
                      icon={<CopyOutlined />}
                      onClick={() => copySecretField('证件号', (full) => full.idNumber)}
                    />
                  </div>
                </div>
              </div>
              <div className="inspector-field">
                <label>电话 / 邮箱</label>
                <div className="inspector-value"><span className="inspector-text">{[viewAccount.phone, viewAccount.email].filter(Boolean).join(' · ') || '未填写'}</span></div>
              </div>
              <div className="inspector-field">
                <label>地址</label>
                <div className="inspector-value"><span className="inspector-text">{viewAccount.address || '未填写'}</span></div>
              </div>
            </>
          )}

          {Array.isArray(viewAccount?.customFields) && viewAccount.customFields.length > 0 && (
            <div className="inspector-field">
              <label>自定义字段</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {viewAccount.customFields.map((field, index) => {
                  const key = `cf:${index}`
                  const isHidden = Boolean(field.hidden)
                  const shown = !isHidden || revealedFields[key] !== undefined
                  const displayVal = isHidden ? (shown ? revealedFields[key] : '••••••••') : (field.value || '未填写')
                  return (
                    <div className="inspector-value" key={`${field.name || 'field'}-${index}`}>
                      <span className="inspector-text" title={field.name || '字段'}>
                        <b style={{ marginRight: 6 }}>{field.name || '字段'}:</b>
                        <span className={isHidden && shown ? 'plain-password' : undefined}>{displayVal || '未填写'}</span>
                      </span>
                      <div className="inspector-value-tools">
                        {isHidden && (
                          <Button
                            type="text"
                            aria-label={shown ? `隐藏 ${field.name || '字段'}` : `查看 ${field.name || '字段'}`}
                            icon={shown ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                            onClick={() => toggleSecretField(key, (full) => full.customFields?.[index]?.value)}
                          />
                        )}
                        <Button
                          type="text"
                          aria-label={`复制 ${field.name || '字段'}`}
                          icon={<CopyOutlined />}
                          onClick={() => copySecretField(field.name || '字段', (full) => full.customFields?.[index]?.value)}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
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

          <Tag style={{ alignSelf: 'flex-start', marginBlock: 4 }}>{typeLabel(selectedAccount)}</Tag>
          {isLoginEntry(selectedAccount) && selectedAccount.hasTotp && (
            <OneTimeCode account={selectedAccount} call={desk.call} copy={desk.copyText} />
          )}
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
          {isLoginEntry(selectedAccount) && (
            <Button style={{ alignSelf: 'flex-start', marginBlock: 6 }} onClick={() => actions.openHistory(selectedAccount)}>
              密码历史
            </Button>
          )}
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
