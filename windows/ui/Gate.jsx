import React from 'react'
import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Radio, message } from 'antd'
import { CloudSyncOutlined, KeyOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { desk } from './desktop'
import { GateShell } from './GateShell'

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
        <h1>你的密码库，从这里开始</h1>
        <p className="gate-lead">数据只保存在这台电脑，或由你选择的 WebDAV 同步。</p>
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
            { label: '本机密码库', value: 'local' },
            { label: '同步 uTools', value: 'utools' },
            { label: '连接 WebDAV', value: 'remote' }
          ]}
        />
        {mode === 'local' && (
          <>
            <label className="field-label">设置主密码</label>
            <Input.Password
              size="large"
              autoComplete="new-password"
              value={master}
              onChange={(event) => setMaster(event.target.value)}
              placeholder="至少 8 个字符"
            />
            <label className="field-label">再次输入</label>
            <Input.Password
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
                    setMode('remote')
                    setRemoteCreate(false)
                    setError('')
                  }}
                >
                  一键载入 WebDAV 连接
                </Button>
              </div>
            )}

            <label className="field-label">uTools 加密备份文件 (.json)</label>
            <div className="file-picker-row">
              <Input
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

            <label className="field-label">原 uTools 开门密码</label>
            <Input.Password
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
                <label className="field-label">设置新主密码</label>
                <Input.Password
                  size="large"
                  autoComplete="new-password"
                  value={master}
                  onChange={(event) => setMaster(event.target.value)}
                  placeholder="至少 8 个字符"
                />
                <label className="field-label">再次输入新主密码</label>
                <Input.Password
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
              开始同步并初始化
            </Button>
            <div className="gate-note">
              <SafetyCertificateOutlined /> 源备份文件不会被修改，数据直接在本机转换为全新独立加密存储。
            </div>
          </>
        )}
        {mode === 'remote' && (
          <>
            <Radio.Group
              className="remote-mode"
              value={remoteCreate}
              onChange={(event) => setRemoteCreate(event.target.value)}
              options={[
                { label: '连接已有密码库', value: false },
                { label: '在 WebDAV 创建新库', value: true }
              ]}
            />
            <label className="field-label">WebDAV 目录</label>
            <Input
              size="large"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://nas.example.com/dav/passwords/"
            />
            <div className="gate-two">
              <div>
                <label className="field-label">用户名</label>
                <Input
                  size="large"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="WebDAV 用户名"
                />
              </div>
              <div>
                <label className="field-label">WebDAV 密码</label>
                <Input.Password
                  size="large"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="WebDAV 密码"
                />
              </div>
            </div>
            <label className="field-label">密码库主密码</label>
            <Input.Password
              size="large"
              autoComplete="current-password"
              value={master}
              onChange={(event) => setMaster(event.target.value)}
              placeholder="输入此密码库的主密码"
            />
            {remoteCreate && (
              <>
                <label className="field-label">再次输入主密码</label>
                <Input.Password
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
