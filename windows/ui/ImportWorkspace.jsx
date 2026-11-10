import React, { useEffect, useState } from 'react'
import { Alert, Button, Modal, Select, message } from 'antd'
import { BrowserImportRows } from '../../src/BrowserImportRows'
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
  const [approved, setApproved] = useState([])
  const [busy, setBusy] = useState(false)
  const [groupId, setGroupId] = useState(snapshot.groups[0]?.id)
  useEffect(() => {
    if (kind === 'csv') return
    let active = true
    Promise.all([desk.ai.getSettings(), desk.call('imports.begin')]).then(([value, preview]) => { if (active) { setSettings(value); setToken(preview.token) } }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [kind])
  if (kind === 'csv') {
    const count = (csv?.counts.create || 0) + approved.length
    const chooseFile = async () => {
      setBusy(true)
      setError('')
      setCsv(null)
      setApproved([])
      try {
        const content = await selectTextFile('.csv,text/csv')
        if (content !== null) setCsv(await desk.call('imports.previewBrowserCsv', { content }))
      } catch (failure) { setError(failure.message) } finally { setBusy(false) }
    }
    const commit = async () => {
      if (busy || !count || !groupId) return
      setBusy(true)
      setError('')
      try {
        const result = await desk.call('imports.commit', { token: csv.token, groupId, approved })
        message.success(`已导入 ${result.imported} 条到本机密码库`)
        await refresh()
        onClose()
      } catch (failure) { setError(failure.message) } finally { setBusy(false) }
    }
    return <Modal open title="浏览器 CSV 导入" onCancel={() => !busy && onClose()} onOk={commit}
      okButtonProps={{ disabled: !count || !groupId || busy }} confirmLoading={busy}
      okText={count ? `导入 ${count} 条` : '导入'}>
      <p><Button disabled={busy} onClick={chooseFile}>选择浏览器密码 CSV</Button></p>
      <p><Select aria-label="导入分组" disabled={busy} value={groupId} style={{ width: '100%' }}
        options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} onChange={setGroupId} /></p>
      {csv && <BrowserImportRows key={csv.token} preview={csv} approved={approved} busy={busy}
        onApprove={(id, checked) => setApproved(ids => checked ? [...ids, id] : ids.filter(value => value !== id))} />}
      {error && <Alert type="error" message={error} />}
    </Modal>
  }
  if (!settings || !token) return <Modal open title="智能导入" footer={<Button onClick={onClose}>关闭</Button>} onCancel={onClose}>{error ? <Alert type="error" message={error} /> : '正在读取配置…'}</Modal>
  return <AIImportDialog open desktopAi aiSettings={settings} aiService={desk.ai} services={services} classifyBrowserImport={accounts => desk.call('imports.classifyBrowserDraft', { token, accounts: accounts.map(({ link, username, password }) => ({ link, username, password })) })} copyText={desk.copyText} existingAccounts={snapshot.accounts} groups={snapshot.groups} onClose={onClose} onOpenSettings={onSettings} onApplied={refresh} onImport={async draft => { await desk.call('imports.commitDraft', { token, draft }); await refresh() }} />
}
