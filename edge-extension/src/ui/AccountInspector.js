import { OneTimeCode } from '../../../src/OneTimeCode'
import { callVault, copySensitiveText } from '../ui-api'
import {
  ENTRY_TYPES,
  TOTP_ALGORITHMS,
  URI_MATCH_MODES,
  entryType,
  isLoginEntry,
  normalizeTotpConfig,
  typeLabel
} from '../../../public/entry-policy'
import React, { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Select, Tooltip, message } from 'antd'
import {
  PlusOutlined,
  CopyOutlined,
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  HistoryOutlined,
  KeyOutlined,
  LoginOutlined,
  RollbackOutlined,
  StarFilled,
  StarOutlined
} from '@ant-design/icons'
import { AccountMark } from '../../../web-shared/service-icons'

const ENTRY_TYPE_OPTIONS = ENTRY_TYPES.map((value) => ({ value, label: typeLabel({ templateType: value }) }))
const MATCH_MODE_LABELS = {
  domain: '主域名',
  host: '主机名',
  origin: '同源',
  exact: '精确网址',
  regex: '正则',
  never: '从不匹配'
}

export function AccountInspector({ model, actions }) {
  const {
    editorOpen,
    accountDraft,
    revealedPassword,
    revealing,
    canFill: requestedFill,
    busyFillId,
    snapshot,
    titleInputRef,
    busy,
    selectedAccount,
    copying
  } = model
  const {
    closeInspector,
    editSelectedAccount,
    toggleFavorite,
    copyCredential,
    toggleRevealPassword,
    fill,
    setDeleteAccountOpen,
    updateDraft,
    saveAccount,
    createGroup
  } = actions
  const canFill = requestedFill && isLoginEntry(selectedAccount || accountDraft)

  const [isAddingGroup, setIsAddingGroup] = useState(false)
  const [inlineGroupName, setInlineGroupName] = useState('')
  const [addingGroupBusy, setAddingGroupBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyState, setHistoryState] = useState({ rev: '', items: [], values: {}, error: '' })

  useEffect(() => {
    setHistoryOpen(false)
    setHistoryState({ rev: '', items: [], values: {}, error: '' })
  }, [selectedAccount?.id])

  const toggleHistory = async () => {
    if (historyOpen) {
      setHistoryOpen(false)
      return
    }
    if (!selectedAccount?.id) return
    setHistoryOpen(true)
    setHistoryLoading(true)
    try {
      const next = await callVault('accounts.history', { id: selectedAccount.id })
      setHistoryState({ rev: next.rev, items: next.items || [], values: {}, error: '' })
    } catch (failure) {
      setHistoryState({ rev: '', items: [], values: {}, error: failure.message || '无法加载历史密码' })
    } finally {
      setHistoryLoading(false)
    }
  }

  const loadHistoryValue = async (index) => {
    if (!selectedAccount?.id || historyState.values[index] !== undefined) return historyState.values[index]
    const res = await callVault('accounts.history', {
      id: selectedAccount.id,
      index,
      expectedRev: historyState.rev
    })
    setHistoryState((current) => ({ ...current, values: { ...current.values, [index]: res.value } }))
    return res.value
  }

  const handleInlineCreateGroup = async () => {
    const trimmed = inlineGroupName.trim()
    if (!trimmed || addingGroupBusy) return
    setAddingGroupBusy(true)
    try {
      const created = createGroup
        ? await createGroup(trimmed)
        : await callVault('groups.create', { name: trimmed, parentId: '' })
      if (created && created.id) {
        updateDraft('groupId')(created.id)
        setIsAddingGroup(false)
        setInlineGroupName('')
      }
    } finally {
      setAddingGroupBusy(false)
    }
  }

  useEffect(() => {
    if (editorOpen) {
      const timer = setTimeout(() => {
        titleInputRef?.current?.focus?.()
      }, 0)
      return () => clearTimeout(timer)
    }
  }, [editorOpen, titleInputRef])

  return (
    <section
      className={'account-editor' + (editorOpen ? ' is-editing' : '')}
      aria-label={editorOpen ? '账号编辑' : '账号详情'}
    >
      <div className="panel-heading account-editor-heading">
        <Button
          className="editor-back"
          type="text"
          icon={<ArrowLeftOutlined />}
          aria-label={editorOpen && selectedAccount ? '返回账号详情' : '返回账号目录'}
          onClick={closeInspector}
        />
        <strong>{editorOpen ? (accountDraft.id ? '编辑账号' : '新增账号') : '账号详情'}</strong>
        {selectedAccount && !editorOpen && (
          <Button className="detail-edit" aria-label="编辑账号" icon={<EditOutlined />} onClick={editSelectedAccount}>
            编辑
          </Button>
        )}
        {selectedAccount && (
          <Tooltip title={accountDraft.favorite ? '取消收藏' : '收藏该账号'}>
            <Button
              type="text"
              aria-label={accountDraft.favorite ? '取消收藏' : '收藏该账号'}
              className={'account-editor-favorite' + (accountDraft.favorite ? ' is-active' : '')}
              icon={accountDraft.favorite ? <StarFilled /> : <StarOutlined />}
              onClick={toggleFavorite}
            />
          </Tooltip>
        )}
      </div>
      {!editorOpen && !selectedAccount ? (
        <div className="editor-placeholder">
          <KeyOutlined />
          <strong>选择一个账号</strong>
          <span>查看详情，或新增账号。</span>
        </div>
      ) : !editorOpen && selectedAccount ? (
        <div className="account-detail-scroll">
          <div className="account-detail-head-card">
            <AccountMark account={selectedAccount} large />
            <div className="account-detail-title">
              <h1>{selectedAccount.title || '未命名账号'}</h1>
              <span className="account-detail-group">{(selectedAccount.groupPath || []).join(' / ') || '未分组'}</span>
            </div>
          </div>
          {entryType(selectedAccount) === 'login' && (
            <>
              <div className="account-detail-field">
                <label>用户名</label>
                <div>
                  <span className="account-detail-text">{selectedAccount.username || '未填写用户名'}</span>
                  <Tooltip title="复制用户名">
                    <Button
                      aria-label="复制用户名"
                      icon={<CopyOutlined />}
                      loading={copying === selectedAccount.id + ':username'}
                      disabled={!selectedAccount.username || Boolean(copying)}
                      onClick={() => copyCredential(selectedAccount, 'username')}
                    />
                  </Tooltip>
                </div>
              </div>
              <div className="account-detail-field">
                <label>密码</label>
                <div>
                  <span className={'account-detail-password ' + (revealedPassword ? 'plain-password' : 'masked-password')}>
                    {revealedPassword || (selectedAccount.password ? '••••••••••••' : '未填写密码')}
                  </span>
                  <div className="field-tools">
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
                      <Button
                        aria-label="复制密码"
                        icon={<KeyOutlined />}
                        loading={copying === selectedAccount.id + ':password'}
                        disabled={!selectedAccount.password || Boolean(copying)}
                        onClick={() => copyCredential(selectedAccount, 'password')}
                      />
                    </Tooltip>
                  </div>
                </div>
              </div>
              <div className="account-detail-field">
                <label>登录地址</label>
                <div>
                  <span className="account-detail-url" title={selectedAccount.link}>
                    {selectedAccount.link || '未设置登录地址'}
                  </span>
                  {selectedAccount.link && (
                    <Tooltip title="在浏览器中打开">
                      <Button
                        type="text"
                        aria-label="在浏览器中打开"
                        icon={<ExportOutlined />}
                        onClick={() => window.open(selectedAccount.link, '_blank', 'noopener,noreferrer')}
                      />
                    </Tooltip>
                  )}
                </div>
              </div>
              {Array.isArray(selectedAccount.uris) && selectedAccount.uris.length > 1 && (
                <div className="account-detail-field">
                  <label>附加网址 ({selectedAccount.uris.length})</label>
                  <div>
                    <span className="account-detail-text">
                      {selectedAccount.uris.map((item) => `${item.uri} (${MATCH_MODE_LABELS[item.match] || item.match})`).join(' · ')}
                    </span>
                  </div>
                </div>
              )}
              <OneTimeCode
                account={selectedAccount}
                call={callVault}
                copy={async (value) => {
                  await copySensitiveText(value)
                  message.success('动态验证码已复制，30 秒后自动清理剪贴板')
                }}
              />
              {Array.isArray(selectedAccount.passkeys) && selectedAccount.passkeys.length > 0 && (
                <div className="account-detail-field">
                  <label>通行密钥 ({selectedAccount.passkeys.length})</label>
                  <div className="remark-box">
                    {selectedAccount.passkeys.map((item) => (
                      <p key={item.id}>
                        <strong>{item.rpName || item.rpId}</strong>
                        {item.userName ? ` · ${item.userName}` : ''}
                        {item.lastUsedAt > 0 ? ` · 上次使用 ${new Date(item.lastUsedAt).toLocaleDateString('zh-CN')}` : ''}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {entryType(selectedAccount) === 'card' && (
            <>
              <div className="account-detail-field"><label>持卡人</label><div><span className="account-detail-text">{selectedAccount.cardholder || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>卡号</label><div><span className="account-detail-text">{selectedAccount.number || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>有效期</label><div><span className="account-detail-text">{[selectedAccount.expMonth, selectedAccount.expYear].filter(Boolean).join(' / ') || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>安全码 / PIN</label><div><span className="account-detail-text">{[selectedAccount.cvv && `CVV ${selectedAccount.cvv}`, selectedAccount.pin && `PIN ${selectedAccount.pin}`].filter(Boolean).join(' · ') || '未填写'}</span></div></div>
            </>
          )}
          {entryType(selectedAccount) === 'note' && (
            <div className="account-detail-field account-detail-remark">
              <label>安全笔记</label>
              <div className="remark-box"><p>{selectedAccount.content || selectedAccount.remark || '未填写'}</p></div>
            </div>
          )}
          {entryType(selectedAccount) === 'identity' && (
            <>
              <div className="account-detail-field"><label>姓名</label><div><span className="account-detail-text">{selectedAccount.fullName || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>证件号</label><div><span className="account-detail-text">{selectedAccount.idNumber || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>电话 / 邮箱</label><div><span className="account-detail-text">{[selectedAccount.phone, selectedAccount.email].filter(Boolean).join(' · ') || '未填写'}</span></div></div>
              <div className="account-detail-field"><label>地址</label><div><span className="account-detail-text">{selectedAccount.address || '未填写'}</span></div></div>
            </>
          )}
          {Array.isArray(selectedAccount.customFields) && selectedAccount.customFields.length > 0 && (
            <div className="account-detail-field">
              <label>自定义字段</label>
              <div className="remark-box">
                {selectedAccount.customFields.map((field, index) => (
                  <p key={index}><strong>{field.name || '字段'}：</strong>{field.hidden ? '••••••' : (field.value || '')}</p>
                ))}
              </div>
            </div>
          )}
          {selectedAccount.remark && (
            <div className="account-detail-field account-detail-remark">
              <label>说明与备注</label>
              <div className="remark-box">
                <p>{selectedAccount.remark}</p>
              </div>
            </div>
          )}
          <div className="account-detail-tags">
            <span className="account-type-badge">{typeLabel(selectedAccount)}</span>
            {(selectedAccount.tags || []).map((tag) => (
              <span key={tag} className="account-tag-chip">
                #{tag}
              </span>
            ))}
          </div>
          <div className="account-detail-meta">
            {selectedAccount.lastUsedAt > 0 && (
              <span>
                上次使用 <strong>{new Date(selectedAccount.lastUsedAt).toLocaleString('zh-CN')}</strong>
              </span>
            )}
            {selectedAccount.updateAt > 0 && (
              <span>
                修改时间 <strong>{new Date(selectedAccount.updateAt).toLocaleString('zh-CN')}</strong>
              </span>
            )}
          </div>
          <div className="account-detail-actions">
            {isLoginEntry(selectedAccount) && (
              <Button
                type="primary"
                icon={<LoginOutlined />}
                disabled={!canFill || Boolean(busyFillId) || Boolean(copying)}
                loading={busyFillId === selectedAccount.id}
                onClick={() => fill(selectedAccount)}
              >
                填充到当前网站
              </Button>
            )}
            {isLoginEntry(selectedAccount) && selectedAccount.id && (
              <Button icon={<HistoryOutlined />} loading={historyLoading} onClick={toggleHistory}>
                {historyOpen ? '收起历史' : '历史密码'}
              </Button>
            )}
            {selectedAccount.id && (
              <Button danger icon={<DeleteOutlined />} onClick={() => setDeleteAccountOpen(true)}>
                删除
              </Button>
            )}
          </div>
          {historyOpen && isLoginEntry(selectedAccount) && (
            <div className="account-detail-field" style={{ marginTop: 12 }}>
              <label>历史密码记录</label>
              {historyState.error && <Alert type="error" showIcon message={historyState.error} />}
              {!historyState.error && historyState.items.length === 0 && !historyLoading && (
                <div className="remark-box"><p>暂无修改前的历史密码</p></div>
              )}
              {historyState.items.length > 0 && (
                <div className="remark-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[...historyState.items].reverse().map((item) => {
                    const revealed = historyState.values[item.index]
                    return (
                      <div key={item.index} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, opacity: 0.7, flex: 1 }}>
                          {item.updateAt ? new Date(item.updateAt).toLocaleString('zh-CN') : `#${item.index + 1}`}
                          {revealed !== undefined ? ` · ${revealed || '(空)'}` : ''}
                        </span>
                        <Button
                          size="small"
                          icon={revealed !== undefined ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                          onClick={async () => {
                            if (revealed !== undefined) {
                              setHistoryState((current) => {
                                const values = { ...current.values }
                                delete values[item.index]
                                return { ...current, values }
                              })
                            } else {
                              try { await loadHistoryValue(item.index) } catch (e) { message.error(e.message || '解密失败') }
                            }
                          }}
                        />
                        <Button
                          size="small"
                          icon={<CopyOutlined />}
                          onClick={async () => {
                            try {
                              const val = await loadHistoryValue(item.index)
                              if (!val) throw new Error('该历史记录为空密码')
                              await copySensitiveText(val)
                              message.success('历史密码已复制，30 秒后自动清理剪贴板')
                            } catch (e) { message.error(e.message || '复制失败') }
                          }}
                        >
                          复制
                        </Button>
                        <Button
                          size="small"
                          type="primary"
                          ghost
                          icon={<RollbackOutlined />}
                          onClick={async () => {
                            try {
                              const val = await loadHistoryValue(item.index)
                              editSelectedAccount({ password: val })
                            } catch (e) { message.error(e.message || '读取失败') }
                          }}
                        >
                          恢复
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="account-editor-scroll">
          {!accountDraft.id && (
            <>
              <label htmlFor="account-type">条目类型</label>
              <Select
                id="account-type"
                value={entryType(accountDraft)}
                onChange={updateDraft('templateType')}
                options={ENTRY_TYPE_OPTIONS}
              />
            </>
          )}
          <div className="editor-group-header">
            <label htmlFor="account-group">分组</label>
            {!isAddingGroup && (
              <Button
                type="link"
                size="small"
                icon={<PlusOutlined />}
                onClick={() => setIsAddingGroup(true)}
              >
                新建分组
              </Button>
            )}
          </div>
          {isAddingGroup ? (
            <div className="editor-inline-new-group">
              <Input
                size="small"
                placeholder="输入新分组名称"
                value={inlineGroupName}
                onChange={(e) => setInlineGroupName(e.target.value)}
                maxLength={50}
                autoFocus
                onPressEnter={handleInlineCreateGroup}
              />
              <Button size="small" type="primary" loading={addingGroupBusy} onClick={handleInlineCreateGroup}>
                确定
              </Button>
              <Button
                size="small"
                disabled={addingGroupBusy}
                onClick={() => {
                  setIsAddingGroup(false)
                  setInlineGroupName('')
                }}
              >
                取消
              </Button>
            </div>
          ) : (
            <Select
              id="account-group"
              value={accountDraft.groupId || undefined}
              onChange={updateDraft('groupId')}
              placeholder={snapshot.groups.length ? '选择分组' : '暂无分组，请先新建分组'}
              options={snapshot.groups.map((group) => ({ value: group.id, label: group.name }))}
            />
          )}
          <label htmlFor="account-title">标题</label>
          <Input
            ref={titleInputRef}
            id="account-title"
            value={accountDraft.title}
            onChange={updateDraft('title')}
            placeholder="例如：公司邮箱"
            autoFocus
          />
          {entryType(accountDraft) === 'login' && (
            <>
              <label htmlFor="account-username">用户名</label>
              <Input
                id="account-username"
                value={accountDraft.username}
                onChange={updateDraft('username')}
                autoComplete="off"
              />
              <label htmlFor="account-password">密码</label>
              <Input.Password
                id="account-password"
                value={accountDraft.password}
                onChange={updateDraft('password')}
                autoComplete="new-password"
                visibilityToggle
              />
              <label htmlFor="account-link">登录地址</label>
              <Input
                id="account-link"
                value={accountDraft.link}
                onChange={updateDraft('link')}
                placeholder="https://example.com/login"
              />
              <div className="editor-group-header">
                <label>附加网址规则</label>
                <Button
                  type="link"
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => updateDraft('uris')([...(accountDraft.uris || []), { uri: '', match: 'domain' }])}
                >
                  添加网址
                </Button>
              </div>
              {(accountDraft.uris || []).map((item, index) => (
                <div key={index} className="editor-inline-new-group">
                  <Input
                    size="small"
                    placeholder="https://..."
                    value={item.uri}
                    onChange={(event) => {
                      const next = (accountDraft.uris || []).map((row, idx) => idx === index ? { ...row, uri: event.target.value } : row)
                      updateDraft('uris')(next)
                    }}
                  />
                  <Select
                    size="small"
                    value={item.match || 'domain'}
                    onChange={(value) => {
                      const next = (accountDraft.uris || []).map((row, idx) => idx === index ? { ...row, match: value } : row)
                      updateDraft('uris')(next)
                    }}
                    options={URI_MATCH_MODES.map((mode) => ({ value: mode, label: MATCH_MODE_LABELS[mode] || mode }))}
                  />
                  <Button
                    size="small"
                    onClick={() => updateDraft('uris')((accountDraft.uris || []).filter((_, idx) => idx !== index))}
                  >
                    删
                  </Button>
                </div>
              ))}
              <label htmlFor="account-totp">TOTP 密钥 / otpauth:// URI</label>
              <Input
                id="account-totp"
                value={accountDraft.totp || ''}
                onChange={updateDraft('totp')}
                placeholder="Base32 密钥或 otpauth://totp/..."
                autoComplete="off"
              />
              <div className="editor-inline-new-group">
                <Select
                  size="small"
                  value={normalizeTotpConfig(accountDraft.totpConfig).algorithm}
                  onChange={(algorithm) => updateDraft('totpConfig')({ ...normalizeTotpConfig(accountDraft.totpConfig), algorithm })}
                  options={TOTP_ALGORITHMS.map((value) => ({ value, label: value }))}
                />
                <Select
                  size="small"
                  value={normalizeTotpConfig(accountDraft.totpConfig).digits}
                  onChange={(digits) => updateDraft('totpConfig')({ ...normalizeTotpConfig(accountDraft.totpConfig), digits })}
                  options={[{ value: 6, label: '6 位' }, { value: 8, label: '8 位' }]}
                />
                <Input
                  size="small"
                  type="number"
                  min={10}
                  max={300}
                  value={normalizeTotpConfig(accountDraft.totpConfig).period}
                  onChange={(event) => updateDraft('totpConfig')({ ...normalizeTotpConfig(accountDraft.totpConfig), period: Number(event.target.value || 30) })}
                />
              </div>
            </>
          )}
          {entryType(accountDraft) === 'login' && Array.isArray(accountDraft.passkeys) && accountDraft.passkeys.length > 0 && (
            <>
              <label>通行密钥 ({accountDraft.passkeys.length})</label>
              {accountDraft.passkeys.map((item) => (
                <div key={item.id} className="editor-inline-new-group">
                  <Input
                    size="small"
                    readOnly
                    value={`${item.rpId}${item.userName ? ` (${item.userName})` : ''}`}
                  />
                  <Button
                    size="small"
                    danger
                    onClick={() => updateDraft('passkeys')((accountDraft.passkeys || []).filter((row) => row.id !== item.id))}
                  >
                    删
                  </Button>
                </div>
              ))}
            </>
          )}
          {entryType(accountDraft) === 'card' && (
            <>
              <label htmlFor="account-cardholder">持卡人</label>
              <Input id="account-cardholder" value={accountDraft.cardholder || ''} onChange={updateDraft('cardholder')} />
              <label htmlFor="account-number">卡号</label>
              <Input.Password id="account-number" value={accountDraft.number || ''} onChange={updateDraft('number')} visibilityToggle />
              <label htmlFor="account-exp-month">有效期 (月 / 年)</label>
              <div className="editor-inline-new-group">
                <Input id="account-exp-month" placeholder="MM" value={accountDraft.expMonth || ''} onChange={updateDraft('expMonth')} />
                <Input id="account-exp-year" placeholder="YYYY" value={accountDraft.expYear || ''} onChange={updateDraft('expYear')} />
              </div>
              <label htmlFor="account-cvv">安全码 / PIN</label>
              <div className="editor-inline-new-group">
                <Input.Password id="account-cvv" placeholder="CVV" value={accountDraft.cvv || ''} onChange={updateDraft('cvv')} visibilityToggle />
                <Input.Password id="account-pin" placeholder="PIN" value={accountDraft.pin || ''} onChange={updateDraft('pin')} visibilityToggle />
              </div>
            </>
          )}
          {entryType(accountDraft) === 'note' && (
            <>
              <label htmlFor="account-content">笔记正文</label>
              <Input.TextArea id="account-content" rows={5} value={accountDraft.content || ''} onChange={updateDraft('content')} />
            </>
          )}
          {entryType(accountDraft) === 'identity' && (
            <>
              <label htmlFor="account-fullname">姓名</label>
              <Input id="account-fullname" value={accountDraft.fullName || ''} onChange={updateDraft('fullName')} />
              <label htmlFor="account-idnumber">证件号</label>
              <Input.Password id="account-idnumber" value={accountDraft.idNumber || ''} onChange={updateDraft('idNumber')} visibilityToggle />
              <label htmlFor="account-phone">电话</label>
              <Input id="account-phone" value={accountDraft.phone || ''} onChange={updateDraft('phone')} />
              <label htmlFor="account-email">邮箱</label>
              <Input id="account-email" value={accountDraft.email || ''} onChange={updateDraft('email')} />
              <label htmlFor="account-address">地址</label>
              <Input id="account-address" value={accountDraft.address || ''} onChange={updateDraft('address')} />
            </>
          )}
          <div className="editor-group-header">
            <label>自定义字段</label>
            <Button
              type="link"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => updateDraft('customFields')([...(accountDraft.customFields || []), { name: '', value: '', hidden: false }])}
            >
              添加字段
            </Button>
          </div>
          {(accountDraft.customFields || []).map((field, index) => (
            <div key={index} className="editor-inline-new-group">
              <Input
                size="small"
                placeholder="名称"
                value={field.name}
                onChange={(event) => updateDraft('customFields')((accountDraft.customFields || []).map((row, idx) => idx === index ? { ...row, name: event.target.value } : row))}
              />
              <Input
                size="small"
                placeholder="值"
                value={field.value}
                onChange={(event) => updateDraft('customFields')((accountDraft.customFields || []).map((row, idx) => idx === index ? { ...row, value: event.target.value } : row))}
              />
              <Checkbox
                checked={Boolean(field.hidden)}
                onChange={(event) => updateDraft('customFields')((accountDraft.customFields || []).map((row, idx) => idx === index ? { ...row, hidden: event.target.checked } : row))}
              >
                隐藏
              </Checkbox>
              <Button size="small" onClick={() => updateDraft('customFields')((accountDraft.customFields || []).filter((_, idx) => idx !== index))}>
                删
              </Button>
            </div>
          ))}
          <label htmlFor="account-tags">标签（逗号分隔）</label>
          <Input
            id="account-tags"
            value={(accountDraft.tags || []).join(', ')}
            onChange={(event) => updateDraft('tags')(event.target.value.split(/[,，]/).map((item) => item.trim()).filter(Boolean))}
            placeholder="例如：工作, 常用"
          />
          <label htmlFor="account-remark">说明</label>
          <Input.TextArea id="account-remark" rows={3} value={accountDraft.remark} onChange={updateDraft('remark')} />
          <div className="editor-actions">
            {accountDraft.id && (
              <Button danger icon={<DeleteOutlined />} onClick={() => setDeleteAccountOpen(true)}>
                删除
              </Button>
            )}
            <Button disabled={busy} onClick={closeInspector}>
              取消
            </Button>
            <Button type="primary" loading={busy} onClick={saveAccount}>
              {accountDraft.id ? '保存修改' : '创建条目'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
