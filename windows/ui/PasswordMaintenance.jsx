import React, { useState } from 'react'
import { Button } from 'antd'
import { KeyOutlined } from '@ant-design/icons'
import { PasswordMaintenanceModal } from '../../src/PasswordMaintenanceModal'
import { desk } from './desktop'

export function PasswordMaintenance({ status, refresh }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="sync-tool-item">
      <Button icon={<KeyOutlined />} onClick={() => setOpen(true)}>
        更换主密码
      </Button>
      <PasswordMaintenanceModal
        open={open}
        onClose={() => setOpen(false)}
        call={(method, params) => desk.call(method, params)}
        status={status}
        onDone={refresh}
      />
    </div>
  )
}
