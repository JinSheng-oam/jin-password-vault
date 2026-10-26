import React from 'react'
import { WindowControls } from './WindowControls'

export function GateShell({ children, themeStyle }) {
  const savedTheme = typeof document !== 'undefined' ? document.body?.dataset.themeStyle : ''
  const activeTheme = ['windows', 'extension', 'classic'].includes(themeStyle)
    ? themeStyle
    : ['windows', 'extension', 'classic'].includes(savedTheme)
    ? savedTheme
    : 'windows'
  return (
    <div className={'desktop-shell gate-shell theme-' + activeTheme} data-theme-style={activeTheme}>
      <header className="app-titlebar gate-titlebar">
        <div className="titlebar-brand">
          <div className="brand-seal">
            <span>墨</span>
          </div>
          <b className="brand-name">墨匣</b>
          <span className="brand-sub-title">密码管理器</span>
          <span className="brand-motto">· 安全于芯，温润如玉</span>
        </div>
        <WindowControls />
      </header>
      <main className="gate-wrap">{children}</main>
    </div>
  )
}
