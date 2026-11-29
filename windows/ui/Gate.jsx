import React from 'react'
import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Radio, message } from 'antd'
import { CloudSyncOutlined, KeyOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { desk } from './desktop'
import { GateShell } from './GateShell'
import { WebdavPresetBar } from '../../src/WebdavPresetBar'
import { SelfhostDialog } from '../../src/SelfhostDialog'

export function Gate({ refresh, themeStyle }) {
  const [mode, setMode] = useState('local')
  const [remoteCreate, setRemoteCreate] = useState(false)
  const [master, setMaster] = useState('')
  const [confirm, setConfirm] = useState('')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(false)
  const [utoolsFile, setUtoolsFile] = useState(null)
  const [utoolsPassword, setUtoolsPassword] = useState('')
  const [useSamePassword, setUseSamePassword] = useState(true)
  const [utoolsDetected, setUtoolsDetected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selfhostOpen, setSelfhostOpen] = useState(false)

  useEffect(() => {
    if (desk?.detectUtools) {
      desk
        .detectUtools()
        .then((info) => {
          if (info && info.detected) setUtoolsDetected(info)
        })
        .catch(() => {})
    }
  }, [])

  const run = async () => {
    setError('')
    if (!master) return setError('请输入密码库主密码。')
    if ((mode === 'local' || remoteCreate) && master.length < 8) return setError('新密码库主密码至少需要 8 个字符。')
    if ((mode === 'local' || remoteCreate) && master !== confirm) return setError('两次输入的主密码不一致。')
    setBusy(true)
    const submitted = master
    const webdavPassword = password
    try {
      if (mode === 'local') {
        await desk.createLocal(submitted)
      } else {
        await desk.connect({
          url,
          username,
          password: webdavPassword,
          masterPassword: submitted,
          allowHttp,
          create: remoteCreate
        })
      }
      setMaster('')
      setConfirm('')
      setPassword('')
      await refresh()
    } catch (failure) {
      setError(failure.message || '无法创建密码库')
    } finally {
      setMaster('')
      setConfirm('')
      setPassword('')
      setBusy(false)
    }
  }

  const runUtoolsImport = async () => {
    setError('')
    if (!utoolsFile?.filePath) return setError('请选择 uTools 导出的备份文件 (.json)')
    if (!utoolsPassword) return setError('请输入原 uTools 开门密码')
    if (!useSamePassword) {
      if (master.length < 8) return setError('新密码库主密码至少需要 8 个字符。')
      if (master !== confirm) return setError('两次输入的新主密码不一致。')
    }
    setBusy(true)
    try {
      const res = await desk.initFromUtools({
        filePath: utoolsFile.filePath,
        utoolsPassword,
        newMasterPassword: useSamePassword ? utoolsPassword : master
      })
      if (res && !res.canceled) {
        message.success(`已成功从 uTools 迁移并初始化 ${res.imported} 个账号！`)
        await refresh()
      }
    } catch (failure) {
      setError(failure.message || '导入失败，请检查开门密码是否正确')
    } finally {
      setBusy(false)
    }
  }

  return (
    <GateShell themeStyle={themeStyle}>
      <section className="gate-panel">
        <div className="gate-mark">
          <KeyOutlined />
        </div>
        <h1>创建或连接密码库</h1>
        <Button type="link" disabled={busy} onClick={() => setSelfhostOpen(true)}>使用自建服务器</Button>
        {selfhostOpen && <SelfhostDialog setup onClose={() => setSelfhostOpen(false)} onSubmit={async params => { await desk.connect(params); await refresh() }} />}
        <Radio.Group
          className="gate-mode"
          value={mode}
          onChange={(event) => {
            setMode(event.target.value)
            setError('')
          }}
          optionType="button"
          buttonStyle="solid"
          options={[
            { label: '创建本机库', value: 'local' },
            { label: '从 uTools 备份迁移', value: 'utools' },
            { label: '使用 WebDAV 同步', value: 'remote' }
          ]}
        />
        {mode === 'local' && (
          <>
            <label className="field-label" htmlFor="setup-master">设置主密码</label>
            <Input.Password
              id="setup-master"
              size="large"
              autoComplete="new-password"
              value={master}
              onChange={(event) => setMaster(event.target.value)}
              placeholder="至少 8 个字符"
            />
            <label className="field-label" htmlFor="setup-confirm">再次输入</label>
            <Input.Password
              id="setup-confirm"
              size="large"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="再次输入以确认主密码"
            />
            <Button type="primary" size="large" block loading={busy} disabled={!master || !confirm} onClick={run}>
              创建本机密码库
            </Button>
            <div className="gate-note">
              <SafetyCertificateOutlined /> 主密码只用于解锁，不会保存在电脑上。
            </div>
          </>
        )}
        {mode === 'utools' && (
          <>
            <label className="field-label" htmlFor="setup-backup">uTools 加密备份文件 (.json)</label>
            <div className="file-picker-row">
              <Input
                id="setup-backup"
                size="large"
                readOnly
                value={utoolsFile?.fileName || ''}
                placeholder="请选择 uTools 导出的 JSON 备份文件"
              />
              <Button
                size="large"
                onClick={async () => {
                  try {
                    const picked = await desk.pickUtoolsFile()
                    if (!picked.canceled && picked.filePath) {
                      setUtoolsFile(picked)
                      setError('')
                    }
                  } catch (err) {
                    setError(err.message || '选择文件失败')
                  }
                }}
              >
                选择文件
              </Button>
            </div>

            <label className="field-label" htmlFor="setup-utools-master">原 uTools 开门密码</label>
            <Input.Password
              id="setup-utools-master"
              size="large"
              autoComplete="current-password"
              value={utoolsPassword}
              onChange={(event) => setUtoolsPassword(event.target.value)}
              placeholder="输入该备份文件的开门密码"
            />

            <div className="gate-checkbox-row">
              <Checkbox checked={useSamePassword} onChange={(event) => setUseSamePassword(event.target.checked)}>
                沿用原开门密码作为新密码库主密码
              </Checkbox>
            </div>

            {!useSamePassword && (
              <>
                <label className="field-label" htmlFor="setup-new-master">设置新主密码</label>
                <Input.Password
                  id="setup-new-master"
                  size="large"
                  autoComplete="new-password"
                  value={master}
                  onChange={(event) => setMaster(event.target.value)}
                  placeholder="至少 8 个字符"
                />
                <label className="field-label" htmlFor="setup-new-confirm">再次输入新主密码</label>
                <Input.Password
                  id="setup-new-confirm"
                  size="large"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="再次输入以确认主密码"
                />
              </>
            )}

            <Button
              type="primary"
              size="large"
              block
              loading={busy}
              disabled={!utoolsFile || !utoolsPassword || (!useSamePassword && (!master || !confirm))}
              onClick={runUtoolsImport}
            >
              从备份导入并初始化
            </Button>
            <div className="gate-note">
              <SafetyCertificateOutlined /> 备份会导入到本机，之后不会自动与 uTools 同步。
            </div>
          </>
        )}
        {mode === 'remote' && (
          <>
            {utoolsDetected?.webdavUrl && (
              <div className="utools-detected-card">
                <div className="utools-detected-badge">
                  <CloudSyncOutlined /> 检测到本机 uTools 同步服务
                </div>
                <p>
                  地址：<code>{utoolsDetected.webdavUrl}</code>
                  {utoolsDetected.accountCount ? `（包含约 ${utoolsDetected.accountCount} 个账号）` : ''}
                </p>
                <Button
                  size="small"
                  onClick={() => {
                    setUrl(utoolsDetected.webdavUrl)
                    setRemoteCreate(false)
                    setError('')
                  }}
                >
                  使用此地址连接已有库
                </Button>
              </div>
            )}

            <Radio.Group
              className="remote-mode"
              value={remoteCreate}
              onChange={(event) => setRemoteCreate(event.target.value)}
              options={[
                { label: '连接已有密码库', value: false },
                { label: '在 WebDAV 创建新库', value: true }
              ]}
            />
            <label className="field-label" htmlFor="setup-url">WebDAV 目录</label>
            <WebdavPresetBar
              url={url}
              onSelect={(preset) => {
                setUrl(preset.url)
                setAllowHttp(Boolean(preset.allowHttp))
              }}
            />
            <Input
              id="setup-url"
              size="large"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://nas.example.com/dav/passwords/"
            />
            <div className="gate-two">
              <div>
                <label className="field-label" htmlFor="setup-webdav-user">用户名</label>
                <Input
                  id="setup-webdav-user"
                  size="large"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="WebDAV 用户名"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="setup-webdav-password">WebDAV 密码</label>
                <Input.Password
                  id="setup-webdav-password"
                  size="large"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="WebDAV 密码"
                />
              </div>
            </div>
            <label className="field-label" htmlFor="setup-remote-master">密码库主密码</label>
            <Input.Password
              id="setup-remote-master"
              size="large"
              autoComplete="current-password"
              value={master}
              onChange={(event) => setMaster(event.target.value)}
              placeholder="输入此密码库的主密码"
            />
            {remoteCreate && (
              <>
                <label className="field-label" htmlFor="setup-remote-confirm">再次输入主密码</label>
                <Input.Password
                  id="setup-remote-confirm"
                  size="large"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="再次输入主密码确认"
                />
              </>
            )}
            <div className="gate-checkbox-row">
              <Checkbox checked={allowHttp} onChange={(event) => setAllowHttp(event.target.checked)}>
                允许受信任局域网 HTTP
              </Checkbox>
            </div>
            {allowHttp && (
              <Alert type="warning" showIcon message="HTTP 会明文传输 WebDAV 凭据，仅供受信任的局域网使用。" />
            )}
            <Button
              type="primary"
              size="large"
              block
              loading={busy}
              disabled={!url || !username || !password || !master || (remoteCreate && !confirm)}
              onClick={run}
            >
              {remoteCreate ? '创建并连接' : '连接并解锁'}
            </Button>
          </>
        )}
        {error && <Alert className="gate-error" type="error" showIcon message={error} />}
      </section>
    </GateShell>
  )
}
