import React from 'react'
import { Button, Checkbox, Popover } from 'antd'
import { TableOutlined } from '@ant-design/icons'

const STORAGE_KEY = 'moxia.windows.account-columns.v1'
const MIN_WIDTH = 64
const MAX_WIDTH = 1200

const accountColumns = [
  { id: 'title', label: '名称', min: 140, weight: 1.1, sortable: true },
  { id: 'username', label: '用户名', min: 115, weight: 0.95, sortable: true },
  { id: 'link', label: '网站 / 地址', min: 120, weight: 1.2, sortable: true },
  { id: 'group', label: '分组', min: 72, weight: 0.65 },
  { id: 'lastUsedAt', label: '上次使用', min: 108, weight: 0.85, sortable: true },
  { id: 'createAt', label: '创建时间', min: 108, weight: 0.8, sortable: true, wideOnly: true },
  { id: 'remark', label: '备注', min: 120, weight: 0.88, wideOnly: true }
]

const clampWidth = width => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)))

export function readAccountColumns() {
  const result = { shown: {}, widths: {} }
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY))
    for (const { id } of accountColumns) {
      if (typeof saved?.shown?.[id] === 'boolean') result.shown[id] = saved.shown[id]
      if (Number.isFinite(saved?.widths?.[id])) result.widths[id] = clampWidth(saved.widths[id])
    }
  } catch (_) {}
  return result
}

export function saveAccountColumns(value) {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch (_) {}
}

export function visibleAccountColumns(shown, wide) {
  const visible = accountColumns.filter(({ id, wideOnly }) => shown[id] ?? (!wideOnly || wide))
  return visible.length ? visible : [accountColumns[0]]
}

export function accountGrid(columns, widths, detailOpen) {
  const tracks = ['32px']
  let min = 32 + 16
  for (const { id, min: fallback, weight } of columns) {
    const width = widths[id]
    tracks.push(width ? width + 'px' : `minmax(${fallback}px, ${weight}fr)`)
    min += width || fallback
  }
  if (!detailOpen) {
    tracks.push('128px')
    min += 128
  }
  return { '--account-grid': tracks.join(' '), '--account-grid-min': min + 'px' }
}

export function AccountColumnSettings({ columns, onToggle, onReset }) {
  const [open, setOpen] = React.useState(false)
  const triggerRef = React.useRef(null)
  const visible = new Set(columns.map(column => column.id))
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      destroyOnHidden
      title="显示字段"
      getPopupContainer={trigger => trigger.closest('.desktop-shell') || document.body}
      classNames={{ root: 'account-column-popover' }}
      content={
        <div
          className="account-column-options"
          role="group"
          aria-label="显示字段"
          onKeyDown={event => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            setOpen(false)
            triggerRef.current?.focus()
          }}
        >
          {accountColumns.map(({ id, label }, index) => (
            <Checkbox
              key={id}
              autoFocus={index === (visible.size === 1 && visible.has(accountColumns[0].id) ? 1 : 0)}
              checked={visible.has(id)}
              disabled={visible.size === 1 && visible.has(id)}
              onChange={event => onToggle(id, event.target.checked)}
            >{label}</Checkbox>
          ))}
          <Button size="small" onClick={onReset}>恢复默认</Button>
        </div>
      }
    >
      <Button
        ref={triggerRef}
        type="text"
        className="more-button"
        icon={<TableOutlined />}
        aria-label="表格字段"
        aria-expanded={open}
        title="表格字段"
      />
    </Popover>
  )
}

export function AccountColumnResize({ width, label, onPreview, onCommit }) {
  const drag = React.useRef(null)
  const currentWidth = element => Math.round(element.parentElement.getBoundingClientRect().width)
  const apply = (element, next) => {
    const value = clampWidth(next)
    element.setAttribute('aria-valuenow', value)
    onPreview(value)
    return value
  }
  return (
    <span
      className="account-column-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={'调整' + label + '列宽'}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      onFocus={event => event.currentTarget.setAttribute('aria-valuenow', clampWidth(currentWidth(event.currentTarget)))}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return
        const element = event.currentTarget
        event.preventDefault()
        element.focus({ preventScroll: true })
        element.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, x: event.clientX, start: currentWidth(element) }
      }}
      onPointerMove={event => {
        const current = drag.current
        if (current?.id === event.pointerId) apply(event.currentTarget, current.start + event.clientX - current.x)
      }}
      onPointerUp={event => {
        const current = drag.current
        if (current?.id !== event.pointerId) return
        drag.current = null
        if (event.clientX !== current.x) {
          onCommit(apply(event.currentTarget, current.start + event.clientX - current.x))
        } else {
          onPreview(null)
          event.currentTarget.setAttribute('aria-valuenow', clampWidth(currentWidth(event.currentTarget)))
        }
      }}
      onLostPointerCapture={event => {
        if (drag.current?.id !== event.pointerId) return
        drag.current = null
        onPreview(null)
        event.currentTarget.setAttribute('aria-valuenow', clampWidth(currentWidth(event.currentTarget)))
      }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        event.stopPropagation()
        onCommit(apply(event.currentTarget, currentWidth(event.currentTarget) + (event.key === 'ArrowLeft' ? -16 : 16)))
      }}
    />
  )
}
