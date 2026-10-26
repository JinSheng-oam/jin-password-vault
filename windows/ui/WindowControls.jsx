import React from 'react'
import { useEffect, useState } from 'react'
import { desk } from './desktop'

export function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (desk?.isMaximized) {
      desk
        .isMaximized()
        .then((val) => setMaximized(Boolean(val)))
        .catch(() => {})
    }
    if (desk?.onEvent) {
      return desk.onEvent((event, payload) => {
        if (event === 'window-maximized') setMaximized(Boolean(payload))
      })
    }
  }, [])

  return (
    <div className="window-controls">
      <button
        type="button"
        className="win-btn win-min"
        title="最小化"
        aria-label="最小化"
        onClick={() => desk?.minimize?.()}
      >
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M1 5.5h8" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="win-btn win-max"
        title={maximized ? '还原' : '最大化'}
        aria-label={maximized ? '还原' : '最大化'}
        onClick={async () => {
          if (desk?.maximize) {
            const next = await desk.maximize()
            setMaximized(Boolean(next))
          }
        }}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M3 1.5h5.5v5.5H7" fill="none" stroke="currentColor" strokeWidth="1" />
            <path d="M1.5 3h5.5v5.5H1.5z" fill="none" stroke="currentColor" strokeWidth="1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="1.5" y="1.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" rx="0.5" />
          </svg>
        )}
      </button>
      <button
        type="button"
        className="win-btn win-close"
        title="关闭"
        aria-label="关闭"
        onClick={() => desk?.closeWindow?.()}
      >
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}
