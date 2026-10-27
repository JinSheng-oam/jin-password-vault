import React, { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, InputNumber, Modal } from 'antd'
import { generatePassword } from '../../edge-extension/src/ui-api'
import { desk } from './desktop'

export function VaultTools ({ mode, account, onClose }) {
  const [options, setOptions] = useState({ length: 20, uppercase: true, lowercase: true, numbers: true, symbols: true })
  const [password, setPassword] = useState('')
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    if (mode === 'generate') setPassword(generatePassword(options))
    else desk.call(mode === 'history' ? 'accounts.history' : 'tools.health', { id: account?.id }).then(value => { if (active) setReport(value) }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [mode, account?.id])
  return <Modal open title={{ generate: '生成密码', health: '本机密码健康检查', history: '密码历史（显示最近 10 项）' }[mode]} onCancel={onClose} footer={<Button onClick={onClose}>关闭</Button>}>
    {error && <Alert type="error" message={error} />}
    {mode === 'generate' ? <div className="edit-grid">
      <label>长度</label><InputNumber aria-label="密码长度" min={8} max={128} value={options.length} onChange={length => setOptions(current => ({ ...current, length }))} />
      {Object.entries({ uppercase: '大写字母', lowercase: '小写字母', numbers: '数字', symbols: '符号' }).map(([key, label]) => <Checkbox key={key} checked={options[key]} onChange={event => setOptions(current => ({ ...current, [key]: event.target.checked }))}>{label}</Checkbox>)}
      <Input.Password aria-label="生成的密码" readOnly value={password} />
      <Button onClick={() => { try { setPassword(generatePassword(options)); setError('') } catch (failure) { setError(failure.message) } }}>重新生成</Button>
      <Button disabled={!password} onClick={() => desk.copyText(password).catch(failure => setError(failure.message))}>复制密码</Button>
    </div> : mode === 'history' ? <div>
      {!report ? '正在读取…' : !report.items.length ? '暂无密码历史' : report.items.map(item => <HistoryRow key={item.index} item={item} account={account} revision={report.rev} onError={setError} />)}
    </div> : <div><p>仅检查本机登录条目，不进行联网泄露检测。</p>{report && <><p>检查 {report.total} 个账号，发现 {report.issues.length} 项。</p>{report.issues.map((item, index) => <p key={index}><b>{item.title}</b>：{item.detail}</p>)}</>}</div>}
  </Modal>
}

function HistoryRow ({ item, account, revision, onError }) {
  const [value, setValue] = useState('')
  return <p>{new Date(item.updateAt).toLocaleString()}　{value || '••••••••'}　<Button onClick={async () => {
    if (value) return setValue('')
    try { const result = await desk.call('accounts.history', { id: account.id, index: item.index, expectedRev: revision }); setValue(result.value); result.value = '' } catch (failure) { onError(failure.message) }
  }}>{value ? '隐藏' : '查看'}</Button><Button onClick={async () => { let result; try { result = await desk.call('accounts.history', { id: account.id, index: item.index, expectedRev: revision }); await desk.copyText(result.value) } catch (failure) { onError(failure.message) } finally { if (result) result.value = '' } }}>复制历史密码</Button></p>
}
