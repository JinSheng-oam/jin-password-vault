'use strict'

const fs = require('node:fs')
const path = require('node:path')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')

function resolveBrowserExecutable () {
  if (process.env.UTPM_TEST_BROWSER_EXECUTABLE) return process.env.UTPM_TEST_BROWSER_EXECUTABLE
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/microsoft-edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium'
  ]
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate
    } catch (_) {}
  }
  return undefined
}

async function bundleUiFixture (entry, outDir, publicPath) {
  const config = require('../../webpack.config')
  await new Promise((resolve, reject) => {
    const output = { path: outDir, filename: 'ui.js', ...(publicPath ? { publicPath } : {}) }
    const compiler = webpack({ ...config, mode: 'development', devtool: false, entry, output, plugins: [], optimization: { minimize: false } })
    compiler.run((error, stats) => compiler.close(() => (error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve())))
  })
}

async function launchTestBrowser (options = {}) {
  const executablePath = resolveBrowserExecutable()
  try {
    return await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), ...options })
  } catch (err) {
    if (process.platform !== 'win32') throw err
    for (const channel of ['msedge', 'chrome']) {
      try {
        return await chromium.launch({ headless: true, channel, ...options })
      } catch (_) {}
    }
    throw err
  }
}

module.exports = { resolveBrowserExecutable, bundleUiFixture, launchTestBrowser }
