import React, { useEffect, useState } from 'react'
import { Button, Modal, QRCode, message } from 'antd'
import { QrcodeOutlined } from '@ant-design/icons'
import { desk } from './desktop'

export function PairingPanel({ status }) {
  const [pairing, setPairing] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!pairing || !Number.isFinite(pairing.expiresAt)) return
    const timer = setTimeout(() => setPairing(null), Math.max(0, pairing.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [pairing])

  const startPairing = () => {
    Modal.confirm({
      title: '确认手机连接地址',
      content: status?.url || '当前 WebDAV 目录',
      okText: '确认地址并生成配对码',
      cancelText: '取消',
      onOk: async () => {
        setBusy(true)
        setPairing(null)
        try {
          const res = await desk.call('sync.pairing')
          setPairing(res)
        } catch (failure) {
          message.error(failure.message || '生成配对码失败')
        } finally {
          setBusy(false)
        }
      }
    })
  }

  const handleCopyCode = async () => {
    if (!pairing?.code) return
    try {
      await desk.copyText(pairing.code)
      message.success('已复制加密配对码到剪贴板')
    } catch (failure) {
      message.error(failure.message || '复制失败')
    }
  }

  return (
    <div className="sync-tool-item">
      <Button
        icon={<QrcodeOutlined />}
        disabled={!status?.enabled || busy}
        loading={busy}
        onClick={startPairing}
      >
        手机配对
      </Button>

      {/* 手机扫码配对独立弹窗 */}
      <Modal
        open={Boolean(pairing)}
        title="手机扫码快速配对"
        width={420}
        onCancel={() => setPairing(null)}
        footer={[
          <Button key="copy" onClick={handleCopyCode}>
            复制配对码
          </Button>,
          <Button key="close" type="primary" onClick={() => setPairing(null)}>
            完成
          </Button>
        ]}
      >
        <div className="pairing-modal-content">
          <div style={{ padding: 12, borderRadius: 10, background: '#ffffff', display: 'inline-flex' }}>
            <QRCode
              value={pairing?.code || ''}
              size={220}
              errorLevel="L"
              color="#111827"
              bgColor="#ffffff"
              bordered={false}
            />
          </div>
          <p>
            配对码 3 分钟内有效。手机 App 扫码后仍需输入主密码以完成双端验证。
          </p>
        </div>
      </Modal>
    </div>
  )
}
