import React, { useState } from 'react'
import { Alert, Checkbox, Input, Modal, Radio } from 'antd'
import { WebdavPresetBar } from './WebdavPresetBar'
import { httpOrigin } from '../public/webdav-presets'

const normalizeUrl = value => String(value || '').trim().replace(/\/+$/, '')

export function ChangeWebdavDialog ({
  currentUrl = '',
  initialUrl = currentUrl,
  initialUsername = '',
  initialAllowHttp,
  onSave,
  onClose
}) {
  const [url, setUrl] = useState(initialUrl)
  const [username, setUsername] = useState(initialUsername)
  const [password, setPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(
    Boolean(httpOrigin(currentUrl) && httpOrigin(currentUrl) === httpOrigin(initialUrl) && initialAllowHttp !== false)
  )
  const [seed, setSeed] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const trimmedUrl = url.trim()
  const normalizedCurrent = normalizeUrl(currentUrl)
  const normalizedUrl = normalizeUrl(trimmedUrl)
  const sameUrlOnSeed = Boolean(seed && normalizedCurrent && normalizedUrl === normalizedCurrent)
  const needsHttpOptIn = Boolean(httpOrigin(trimmedUrl)) && !allowHttp
  const canSubmit = Boolean(trimmedUrl && (!seed || confirmed) && !sameUrlOnSeed && !needsHttpOptIn)

  const clearError = () => {
    if (error) setError('')
  }

  const save = async () => {
    if (busy || !canSubmit) return
    setBusy(true)
    setError('')
    try {
      await onSave({ url: trimmedUrl, username, password, allowHttp, seed, confirmed })
      setPassword('')
      onClose()
    } catch (failure) {
      setError(failure.message || '未能切换 WebDAV 连接')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      centered
      width={460}
      className='change-webdav-modal'
      title='更换 WebDAV 服务器'
      okText={seed ? '迁移并切换' : '验证并切换'}
      cancelText='取消'
      confirmLoading={busy}
      closable={!busy}
      maskClosable={!busy}
      okButtonProps={{ disabled: !canSubmit }}
      onOk={save}
      onCancel={() => !busy && onClose()}
    >
      <form
        className='change-webdav-dialog'
        onSubmit={event => {
          event.preventDefault()
          save()
        }}
      >
        <fieldset className='change-webdav-fieldset' disabled={busy}>
          {currentUrl ? (
            <div className='change-webdav-current'>
              <span className='change-webdav-current-label'>当前目录</span>
              <span className='change-webdav-current-value'>{currentUrl}</span>
            </div>
          ) : null}

          <Radio.Group
            className='change-webdav-mode'
            value={seed}
            disabled={busy}
            onChange={event => {
              setSeed(event.target.value)
              setConfirmed(false)
              clearError()
            }}
          >
            <Radio value={false}>连接已迁移的库</Radio>
            <Radio value={true}>迁移到空目录</Radio>
          </Radio.Group>

          <p className='change-webdav-desc'>
            {seed
              ? '先让所有设备完成同步并备份。从一台数据完整的设备发起迁移，随后在其他设备连接新地址。旧服务器的数据仍然保留。'
              : '验证新地址上的同一个密码库，合并本机改动后切换。'}
          </p>

          <div className='change-webdav-field'>
            <label className='change-webdav-label' htmlFor='change-dav-url'>WebDAV 目录</label>
            <WebdavPresetBar
              url={url}
              onSelect={preset => {
                setUrl(preset.url)
                if (httpOrigin(url) !== httpOrigin(preset.url)) setAllowHttp(false)
                setConfirmed(false)
                clearError()
              }}
            />
            <Input
              id='change-dav-url'
              value={url}
              autoComplete='off'
              placeholder='https://nas.example.com/dav/passwords/'
              onChange={event => {
                if (httpOrigin(url) !== httpOrigin(event.target.value)) setAllowHttp(false)
                setUrl(event.target.value)
                setConfirmed(false)
                clearError()
              }}
            />
          </div>

          <div className='change-webdav-field'>
            <label className='change-webdav-label' htmlFor='change-dav-user'>用户名</label>
            <Input
              id='change-dav-user'
              value={username}
              autoComplete='off'
              placeholder='输入 WebDAV 用户名'
              onChange={event => {
                setUsername(event.target.value)
                clearError()
              }}
            />
          </div>

          <div className='change-webdav-field'>
            <label className='change-webdav-label' htmlFor='change-dav-password'>WebDAV 密码</label>
            <Input.Password
              id='change-dav-password'
              autoComplete='new-password'
              value={password}
              placeholder='输入新服务器密码'
              onChange={event => {
                setPassword(event.target.value)
                clearError()
              }}
            />
          </div>

          <div className='change-webdav-options'>
            <Checkbox
              disabled={!httpOrigin(trimmedUrl)}
              checked={allowHttp}
              onChange={event => {
                setAllowHttp(event.target.checked)
                clearError()
              }}
            >
              允许受信任局域网 HTTP（连接不加密）
            </Checkbox>

            {allowHttp && (
              <Alert
                className='change-webdav-alert'
                type='warning'
                showIcon
                message='HTTP 会以未加密连接传输 WebDAV 凭据，仅用于受信任内网。'
              />
            )}

            {needsHttpOptIn && (
              <Alert
                className='change-webdav-alert'
                type='warning'
                showIcon
                message='使用 http:// 地址需勾选上方「允许受信任局域网 HTTP」。'
              />
            )}

            {sameUrlOnSeed && (
              <Alert
                className='change-webdav-alert'
                type='warning'
                showIcon
                message='迁移到空目录需填写不同于当前同步目录的新地址。'
              />
            )}

            {seed && (
              <div className='change-webdav-confirm'>
                <Checkbox
                  checked={confirmed}
                  onChange={event => {
                    setConfirmed(event.target.checked)
                    clearError()
                  }}
                >
                  我已备份，并确认目标是新的空同步目录
                </Checkbox>
              </div>
            )}
          </div>
        </fieldset>

        {error && <Alert className='change-webdav-alert' type='error' showIcon message={error} />}
        <button type='submit' hidden aria-hidden='true' tabIndex={-1} />
      </form>
    </Modal>
  )
}

