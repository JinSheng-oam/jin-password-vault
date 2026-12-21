import React from 'react'
import { WindowControls } from './WindowControls'

export function GateShell({ children }) {
  return (
    <div className="desktop-shell gate-shell">
      <header className="app-titlebar gate-titlebar">
        <div className="titlebar-brand">
          <div className="brand-seal">
            <span>墨</span>
          </div>
          <b className="brand-name">墨匣</b>
          <span className="brand-sub-title">密码管理器</span>
        </div>
        <WindowControls />
      </header>
      <main className="gate-wrap">{children}</main>
    </div>
  )
}
