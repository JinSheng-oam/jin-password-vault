const fs = require('fs')
const path = require('path')
const { app, BrowserWindow, Tray, Menu, nativeImage, nativeTheme, globalShortcut, shell, screen } = require('electron')

function resolveThemeBackground(themeStyle) {
  if (themeStyle === 'extension') return nativeTheme.shouldUseDarkColors ? '#0f172a' : '#edf3f9'
  if (themeStyle === 'classic') return '#f4f4f6'
  return '#f3ede1'
}

function syncNativeTheme(themeStyle) {
  nativeTheme.themeSource = themeStyle === 'extension' ? 'system' : 'light'
  return resolveThemeBackground(themeStyle)
}

function createDesktopShell({
  getVault,
  getPreferences,
  DEFAULT_SHORTCUT,
  DEV_MAIN_RESTART_EXIT_CODE,
  cancelClipboardClear,
  assetDirectory
}) {
  let mainWindow = null
  let quickWindow = null
  let tray = null
  let quitting = false
  let quickBlurSuppressed = false

  const emit = (event, payload) => {
    if (event === 'theme-changed') {
      const bg = syncNativeTheme(payload)
      for (const win of [mainWindow, quickWindow]) {
        if (win && !win.isDestroyed()) win.setBackgroundColor(bg)
      }
    }
    for (const win of [mainWindow, quickWindow]) {
      if (win && !win.isDestroyed()) win.webContents.send('desktop:event', { event, payload })
    }
  }

  const showWindow = () => {
    if (!mainWindow) createWindow()
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }

  const positionQuickWindow = (win) => {
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    const area = display?.workArea || { x: 0, y: 0, width: 1280, height: 800 }
    const width = Math.min(620, area.width)
    const height = Math.min(460, area.height)
    const x = Math.round(area.x + (area.width - width) / 2)
    const y = Math.round(area.y + (area.height - height) * 0.28)
    win.setBounds({ x, y, width, height })
  }

  const hideQuickPicker = () => {
    if (quickWindow && !quickWindow.isDestroyed() && quickWindow.isVisible()) {
      quickWindow.hide()
    }
  }

  const createQuickWindow = () => {
    quickWindow = new BrowserWindow({
      width: 620,
      height: 460,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: syncNativeTheme(getPreferences()?.themeStyle),
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(assetDirectory, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    })
    quickWindow.loadFile(path.join(assetDirectory, 'index.html'), {
      query: { mode: 'quick', theme: getPreferences()?.themeStyle || 'windows' }
    })
    quickWindow.webContents.on('will-navigate', (event) => event.preventDefault())
    quickWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    quickWindow.on('blur', () => {
      if (!quickBlurSuppressed && !quitting) hideQuickPicker()
    })
    quickWindow.on('close', (event) => {
      if (!quitting) {
        event.preventDefault()
        hideQuickPicker()
      }
    })
    quickWindow.on('closed', () => {
      quickWindow = null
    })
    return quickWindow
  }

  const showQuickPicker = () => {
    const existed = Boolean(quickWindow && !quickWindow.isDestroyed())
    const win = existed ? quickWindow : createQuickWindow()
    const present = () => {
      if (win.isDestroyed()) return
      positionQuickWindow(win)
      win.setAlwaysOnTop(true, 'screen-saver')
      win.show()
      win.focus()
      win.webContents.send('desktop:event', { event: 'quick-picker-open' })
    }
    if (existed && !win.webContents.isLoadingMainFrame()) {
      present()
    } else {
      win.once('ready-to-show', present)
    }
  }

  const registerShortcut = (accelerator, fallback = getPreferences().shortcut || DEFAULT_SHORTCUT) => {
    globalShortcut.unregisterAll()
    let registered = false
    try {
      registered =
        Boolean(accelerator) &&
        globalShortcut.register(accelerator, () => {
          showQuickPicker()
        })
    } catch (_) {}
    if (!registered) {
      if (fallback && fallback !== accelerator) {
        try {
          globalShortcut.register(fallback, () => {
            showQuickPicker()
          })
        } catch (_) {}
      }
      throw new Error('快捷键已被其他程序占用，已恢复上一个设置')
    }
  }

  const createTray = () => {
    const icon = nativeImage.createFromPath(path.join(assetDirectory, 'tray-icon.png'))
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
    tray.setToolTip('墨匣')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '快速搜索取密', click: showQuickPicker },
        { label: '显示墨匣主窗口', click: showWindow },
        {
          label: '锁定密码库',
          click: async () => {
            getVault().lock()
            emit('locked')
          }
        },
        { type: 'separator' },
        {
          label: '退出',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
    tray.on('double-click', showWindow)
  }

  const createWindow = () => {
    const { workAreaSize } = screen.getPrimaryDisplay()
    mainWindow = new BrowserWindow({
      width: Math.min(1280, workAreaSize.width),
      height: Math.min(820, workAreaSize.height),
      minWidth: Math.min(640, workAreaSize.width),
      minHeight: Math.min(420, workAreaSize.height),
      show: false,
      icon: path.join(assetDirectory, 'icon.ico'),
      backgroundColor: syncNativeTheme(getPreferences()?.themeStyle),
      titleBarStyle: 'hidden',
      titleBarOverlay: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(assetDirectory, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    })
    mainWindow.loadFile(path.join(assetDirectory, 'index.html'), {
      query: { theme: getPreferences()?.themeStyle || 'windows' }
    })
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url)
        if (['https:', 'http:'].includes(parsed.protocol)) shell.openExternal(parsed.toString()).catch(() => {})
      } catch (_) {}
      return { action: 'deny' }
    })
    mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())
    mainWindow.once('ready-to-show', () => mainWindow.show())
    mainWindow.on('maximize', () => emit('window-maximized', true))
    mainWindow.on('unmaximize', () => emit('window-maximized', false))
    mainWindow.on('minimize', () => {
      if (getVault()) getVault().lockOnImmediate()
    })
    mainWindow.on('close', (event) => {
      if (!quitting) {
        event.preventDefault()
        mainWindow.hide()
        if (getVault()) getVault().lockOnImmediate()
      }
    })
    mainWindow.on('closed', () => {
      mainWindow = null
    })

    if (!app.isPackaged) {
      let rendererReloadTimer = null
      let mainRestartTimer = null
      try {
        fs.watch(assetDirectory, (eventType, filename) => {
          const changedFile = filename && filename.toString()
          if (changedFile === 'main.cjs' && process.env.PASSWORD_VAULT_DEV_WATCH === '1') {
            clearTimeout(mainRestartTimer)
            mainRestartTimer = setTimeout(() => {
              console.log('检测到 Electron 主进程更新，正在重启以重新注册 IPC 通道...')
              if (getVault()) getVault().lock()
              globalShortcut.unregisterAll()
              cancelClipboardClear()
              app.exit(DEV_MAIN_RESTART_EXIT_CODE)
            }, 300)
          } else if (
            changedFile &&
            (changedFile.endsWith('.js') || changedFile.endsWith('.css') || changedFile.endsWith('.html'))
          ) {
            clearTimeout(rendererReloadTimer)
            rendererReloadTimer = setTimeout(() => {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.reload()
              }
              if (quickWindow && !quickWindow.isDestroyed()) {
                quickWindow.webContents.reload()
              }
            }, 150)
          }
        })
      } catch (_) {}

      mainWindow.webContents.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown') {
          if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
            mainWindow.webContents.toggleDevTools()
            event.preventDefault()
          } else if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
            mainWindow.webContents.reload()
            event.preventDefault()
          }
        }
      })
    }
  }
  return {
    showWindow,
    showQuickPicker,
    hideQuickPicker,
    emit,
    registerShortcut,
    createTray,
    createWindow,
    getWindow: () => mainWindow,
    getQuickWindow: () => quickWindow,
    setQuickBlurSuppressed: (active) => {
      quickBlurSuppressed = Boolean(active)
    },
    beginQuit: () => {
      quitting = true
    }
  }
}
module.exports = { createDesktopShell }
