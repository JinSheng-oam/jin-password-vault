import React, { useState } from 'react'
import { Alert, Modal, Select } from 'antd'
import { BrowserImportRows } from '../../../src/BrowserImportRows'

export function BrowserImportPreview({ model, actions }) {
  const { snapshot, importPreview, importGroupId, busy, error } = model
  const { setImportPreview, commitImport, setImportGroupId } = actions
  const [selection, setSelection] = useState({ token: '', ids: [] })
  const approved = selection.token === importPreview?.token ? selection.ids : []
  const count = (importPreview?.counts.create || 0) + approved.length
  return (
    <Modal open={Boolean(importPreview)} title="浏览器 CSV 导入"
      okText={count ? `导入 ${count} 条` : '导入'} cancelText="取消"
      okButtonProps={{ disabled: !count || !importGroupId || busy }} confirmLoading={busy}
      onCancel={() => !busy && setImportPreview(null)} onOk={() => commitImport(approved)}>
      {importPreview && (
        <div className="import-preview">
          <label className="modal-field-label" htmlFor="import-group">导入到分组</label>
          <Select id="import-group" value={importGroupId || undefined} disabled={busy} onChange={setImportGroupId}
            options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} />
          {error && <Alert type="error" showIcon message={error} />}
          <BrowserImportRows key={importPreview.token} preview={importPreview} approved={approved} busy={busy}
            onApprove={(id, checked) => setSelection({ token: importPreview.token, ids: checked ? [...approved, id] : approved.filter(value => value !== id) })} />
        </div>
      )}
    </Modal>
  )
}
