import { OneTimeCode } from '../../../src/OneTimeCode'
import { callVault } from '../ui-api'
import { typeLabel, isLoginEntry } from '../../../public/entry-policy'
import React, { useEffect, useState } from 'react'
import { Button, Input, Select, Tooltip } from 'antd'
import {
  PlusOutlined,
  CopyOutlined,
  ArrowLeftOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  KeyOutlined,
  LoginOutlined,
  StarFilled,
  StarOutlined
} from '@ant-design/icons'
import { AccountMark } from '../service-icons'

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
          <OneTimeCode account={selectedAccount} call={callVault} copy={(value) => navigator.clipboard.writeText(value)} />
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
            <Button
              type="primary"
              icon={<LoginOutlined />}
              disabled={!canFill || Boolean(busyFillId) || Boolean(copying)}
              loading={busyFillId === selectedAccount.id}
              onClick={() => fill(selectedAccount)}
            >
              填充到当前网站
            </Button>
            {selectedAccount.id && (
              <Button danger icon={<DeleteOutlined />} onClick={() => setDeleteAccountOpen(true)}>
                删除
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="account-editor-scroll">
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
          <label htmlFor="account-remark">说明</label>
          <Input.TextArea id="account-remark" rows={4} value={accountDraft.remark} onChange={updateDraft('remark')} />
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
              {accountDraft.id ? '保存修改' : '创建账号'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
