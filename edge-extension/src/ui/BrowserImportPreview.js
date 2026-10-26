import React from 'react'
import { Alert, Modal, Select } from 'antd'

export function BrowserImportPreview({ model, actions }) {
  const { snapshot, importPreview, importGroupId } = model
  const { setImportPreview, commitImport, setImportGroupId } = actions
  return (
    <Modal
      open={Boolean(importPreview)}
      title="确认导入浏览器密码？"
      okText="确认导入"
      cancelText="取消"
      onCancel={() => setImportPreview(null)}
      onOk={commitImport}
    >
      {importPreview && (
        <div className="import-preview">
          <Alert
            type="info"
            showIcon
            message={`识别到 ${importPreview.count} 条记录，确认后写入当前密码库${
              snapshot.vaultMode === 'standalone' ? '并按 WebDAV 配置加密同步' : ''
            }。`}
          />
          <label className="modal-field-label" htmlFor="import-group">
            导入到分组
          </label>
          <Select
            id="import-group"
            value={importGroupId || undefined}
            onChange={setImportGroupId}
            options={snapshot.groups.map((group) => ({ value: group.id, label: group.name }))}
          />
          <div className="import-preview-list">
            {importPreview.accounts.map((account) => (
              <div key={account.sourceId}>
                <strong>{account.title || '未命名账号'}</strong>
                <span>{account.username || account.link}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
