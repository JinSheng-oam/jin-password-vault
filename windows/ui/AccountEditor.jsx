import React from 'react'
import { useState } from 'react'
import { Alert, Button, Input, Modal, Select, Tooltip, message } from 'antd'
import { KeyOutlined } from '@ant-design/icons'
import { extractTags, getPureRemark } from '../vault/tags'
import { savedLocally } from '../../public/save-status'
import { desk } from './desktop'
import { isLoginEntry } from '../../public/entry-policy'
import { generatePassword } from '../../edge-extension/src/ui-api'

export function AccountEditor({ value, groups, allVaultTags = [], onClose, onSaved }) {
  const [draft, setDraft] = useState(value)
  const [tags, setTags] = useState(() => extractTags(value))
  const [pureRemark, setPureRemark] = useState(() => getPureRemark(value))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key, next) => setDraft((current) => ({ ...current, [key]: next }))
  const handleGenerate = () => {
    try {
      const generated = generatePassword(20)
      set('password', generated)
      message.success('已生成 20 位高强度随机密码')
    } catch (f) {
      setError(f.message || '生成密码失败')
    }
  }
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const params = { ...draft, remark: pureRemark, tags, tagsVersion: 1 }
      if (draft.id) await desk.call('accounts.update', { ...params, expectedRev: draft.rev })
      else await desk.call('accounts.create', params)
      const sync = await desk.call('sync.status').catch(() => null)
      message.success(savedLocally(sync))
      await onSaved()
      onClose()
    } catch (failure) {
      setError(failure.message || '保存失败')
    } finally {
      setBusy(false)
    }
  }
  const groupOptions = (groups || []).map((group) => ({
    value: group.id,
    label: (group.path || [group.name]).join(' / ')
  }))
  const tagOptions = (allVaultTags || []).map((t) => {
    const name = typeof t === 'string' ? t : t.name
    return { value: name, label: `#${name}` }
  })

  return (
    <Modal
      open
      centered
      width={560}
      title={draft.id ? '编辑账号' : '新增账号'}
      okText="保存账号"
      cancelText="取消"
      confirmLoading={busy}
      onCancel={onClose}
      onOk={save}
    >
      <div className="edit-grid">
        <label>账号名称</label>
        <Input
          autoFocus
          value={draft.title}
          onChange={(event) => set('title', event.target.value)}
          placeholder="例如：Gmail (个人)"
        />
        <label>分组</label>
        <Select
          value={draft.groupId || undefined}
          onChange={(groupId) => set('groupId', groupId)}
          options={groupOptions}
          placeholder="选择分组"
        />
        <label>用户名</label>
        <Input
          autoComplete="off"
          value={draft.username}
          onChange={(event) => set('username', event.target.value)}
          placeholder="邮箱、手机号或用户名"
        />
        <label>密码</label>
        <div className="editor-input-with-action">
          <Input.Password
            autoComplete="new-password"
            value={draft.password}
            onChange={(event) => set('password', event.target.value)}
            placeholder="请输入密码"
          />
          <Tooltip title="生成 20 位高强度密码">
            <Button icon={<KeyOutlined />} onClick={handleGenerate}>
              生成
            </Button>
          </Tooltip>
        </div>
        {isLoginEntry(draft) && (
          <>
            <label>TOTP 密钥</label>
            <div className="editor-input-with-action">
              <Input.Password
                autoComplete="new-password"
                placeholder="留空保留；输入新密钥或 otpauth URI"
                value={draft.totp || ''}
                onChange={(event) => set('totp', event.target.value)}
              />
              {draft.totp && (
                <Button danger onClick={() => set('totp', '')}>
                  移除
                </Button>
              )}
            </div>
          </>
        )}
        <label>网址</label>
        <Input value={draft.link} onChange={(event) => set('link', event.target.value)} placeholder="https://" />
        <label>标签</label>
        <Select
          mode="tags"
          value={tags}
          onChange={setTags}
          options={tagOptions}
          placeholder="输入或选择标签，回车添加"
          style={{ width: '100%' }}
        />
        <label>备注</label>
        <Input.TextArea
          rows={3}
          value={pureRemark}
          onChange={(event) => setPureRemark(event.target.value)}
          placeholder="备注信息，如两步验证、安全提示等"
        />
      </div>
      {error && <Alert type="error" showIcon message={error} />}
    </Modal>
  )
}
