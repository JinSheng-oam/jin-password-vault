import React, { useEffect, useState } from 'react'
import { Alert, Button, Modal, Select } from 'antd'
import AIImportDialog from '../../src/AIImportDialog'
import { prepareBrowserPasswordImport, parseBrowserCsvHeuristically } from '../../public/preload/browser-import'
import { buildExternalAiImportPrompt, parseAiImportResultText } from '../../public/preload/ai-import'
import { selectTextFile } from '../../src/ClientBackupActions'
import { desk } from './desktop'

const services = {
  getSecureSetting: () => '',
  prepareBrowserPasswordImport,
  parseBrowserCsvHeuristically,
  buildAiImportPrompt: buildExternalAiImportPrompt,
  parseExternalAiImportResult: ({ text, ...meta }) => parseAiImportResultText(text, meta),
  analyzeImportWithAI: input => desk.ai.analyzeImport(input),
  checkLocalCli: ({ cliType }) => desk.ai.listModels({ apiMode: cliType === 'agy' ? 'cli_agy' : 'cli_codex', refresh: true }),
  listOpenAIModels: async () => (await desk.ai.listModels()).models
}

export function ImportWorkspace ({ kind = 'ai', snapshot, onClose, refresh, onSettings }) {
  const [settings, setSettings] = useState(null)
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [csv, setCsv] = useState(null)
  const [groupId, setGroupId] = useState(snapshot.groups[0]?.id)
  useEffect(() => {
    let active = true
    Promise.all([desk.ai.getSettings(), desk.call('imports.begin')]).then(([value, preview]) => { if (active) { setSettings(value); setToken(preview.token) } }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [])
  if (kind === 'csv') return <Modal open title="浏览器 CSV 导入" onCancel={onClose} onOk={async () => {
    if (!csv) return
    try { await desk.call('imports.commit', { token: csv.token, groupId }); await refresh(); onClose() } catch (failure) { setError(failure.message) }
  }} okButtonProps={{ disabled: !csv }} okText="确认导入">
    <Button onClick={async () => { try { const content = await selectTextFile('.csv,text/csv'); if (content !== null) setCsv(await desk.call('imports.previewBrowserCsv', { content })) } catch (failure) { setError(failure.message) } }}>选择浏览器密码 CSV</Button>
    <Select aria-label="导入分组" value={groupId} style={{ width: '100%' }} options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} onChange={setGroupId} />
    {csv && <><p>共 {csv.count} 条，显示前 100 条。密码列仅在本机处理。</p>{csv.accounts.map((account, index) => <p key={index}>{account.title} · {account.username} · {account.link}</p>)}</>}
    {error && <Alert type="error" message={error} />}
  </Modal>
  if (!settings || !token) return <Modal open title="智能导入" footer={<Button onClick={onClose}>关闭</Button>} onCancel={onClose}>{error ? <Alert type="error" message={error} /> : '正在读取配置…'}</Modal>
  return <AIImportDialog open desktopAi aiSettings={settings} aiService={desk.ai} services={services} copyText={desk.copyText} existingAccounts={snapshot.accounts} groups={snapshot.groups} onClose={onClose} onOpenSettings={onSettings} onApplied={refresh} onImport={async draft => { await desk.call('imports.commitDraft', { token, draft }); await refresh() }} />
}
