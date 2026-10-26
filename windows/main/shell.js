const fs = require('fs')
const path = require('path')
const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, shell } = require('electron')

function createDesktopShell({
  getVault,
  getPreferences,
  DEFAULT_SHORTCUT,
  DEV_MAIN_RESTART_EXIT_CODE,
  cancelClipboardClear,
  assetDirectory
}) {
  let mainWindow = null

  let tray = null

  let quitting = false

  const showWindow = () => {
    if (!mainWindow) createWindow()
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }

  const emit = (event, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desktop:event', { event, payload })
  }

  const registerShortcut = (accelerator, fallback = getPreferences().shortcut || DEFAULT_SHORTCUT) => {
    globalShortcut.unregisterAll()
    let registered = false
    try {
      registered =
        Boolean(accelerator) &&
        globalShortcut.register(accelerator, () => {
          showWindow()
          emit('quick-picker')
        })
    } catch (_) {}
    if (!registered) {
      if (fallback && fallback !== accelerator) {
        try {
          globalShortcut.register(fallback, () => {
            showWindow()
            emit('quick-picker')
          })
        } catch (_) {}
      }
      throw new Error('快捷键已被其他程序占用，已恢复上一个设置')
    }
  }

  const createTray = () => {
    const icon = nativeImage.createFromPath(path.join(assetDirectory, 'tray-icon.png'))
    tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon)
    tray.setToolTip('密码助手')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '显示密码助手', click: showWindow },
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
    mainWindow = new BrowserWindow({
      width: 1180,
      height: 780,
      minWidth: 860,
      minHeight: 600,
      show: false,
      backgroundColor: '#f3ede1',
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
    mainWindow.loadFile(path.join(assetDirectory, 'index.html'))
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
    emit,
    registerShortcut,
    createTray,
    createWindow,
    getWindow: () => mainWindow,
    beginQuit: () => {
      quitting = true
    }
  }
}
module.exports = { createDesktopShell }
