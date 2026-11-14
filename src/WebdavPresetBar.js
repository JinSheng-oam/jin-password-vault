import React from 'react'
import { Alert, Button } from 'antd'
import { WEBDAV_PRESETS, detectWebdavPreset } from '../public/webdav-presets'

export function WebdavPresetBar ({ url, onSelect }) {
  const active = detectWebdavPreset(url)

  return (
    <div style={{ margin: '6px 0 8px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: active?.tip ? 8 : 0 }}>
        {WEBDAV_PRESETS.map(preset => (
          <Button
            key={preset.key}
            size='small'
            type={active?.key === preset.key ? 'primary' : 'default'}
            ghost={active?.key === preset.key}
            onClick={() => onSelect(preset)}
          >
            {preset.name}
          </Button>
        ))}
      </div>
      {active?.tip && (
        <Alert type='info' showIcon message={active.tip} style={{ marginBottom: 6 }} />
      )}
    </div>
  )
}
