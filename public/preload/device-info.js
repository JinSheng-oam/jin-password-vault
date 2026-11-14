'use strict'

const os = require('os')
const fs = require('fs')
const { execFile } = require('child_process')
const { formatDeviceLabel } = require('../mobile-sync-maintenance')

let cachedModel = ''
let detectionStarted = false

function parseRegValue (stdout) {
  const match = String(stdout || '').match(/REG_SZ\s+([^\r\n]+)/i)
  return match ? match[1].trim() : ''
}

function primeDesktopHardwareModel () {
  if (detectionStarted) return
  detectionStarted = true
  try {
    if (process.platform === 'win32') {
      execFile(
        'reg',
        ['query', 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS', '/v', 'SystemProductName'],
        { timeout: 1500, windowsHide: true },
        (error, stdout) => {
          if (error) return
          const value = parseRegValue(stdout)
          if (value) cachedModel = value
        }
      )
      return
    }
    if (process.platform === 'darwin') {
      execFile('sysctl', ['-n', 'hw.model'], { timeout: 1500 }, (error, stdout) => {
        if (error) return
        const value = String(stdout || '').trim()
        if (value) cachedModel = value
      })
      return
    }
    if (process.platform === 'linux') {
      fs.readFile('/sys/devices/virtual/dmi/id/product_name', 'utf8', (error, content) => {
        if (error) return
        const value = String(content || '').trim()
        if (value) cachedModel = value
      })
    }
  } catch (_) {}
}

function getDesktopDeviceName (fallback = 'Desktop') {
  primeDesktopHardwareModel()
  let host = ''
  try {
    host = os.hostname() || ''
  } catch (_) {}
  return formatDeviceLabel({
    fallback,
    model: cachedModel,
    host
  })
}

module.exports = { getDesktopDeviceName, primeDesktopHardwareModel }
