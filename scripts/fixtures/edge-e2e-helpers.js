const fs = require('node:fs')
const path = require('node:path')

const screenshot = async (page, filename, options) => {
  const directory = process.env.EDGE_E2E_ARTIFACTS
  if (!directory) return
  fs.mkdirSync(directory, { recursive: true })
  await page.screenshot({ path: path.join(directory, filename), ...options })
}

// Wait for the UI's own refresh to finish instead of guessing when it last polled.
const refreshOnForeground = async page => {
  await page.bringToFront()
  await page.evaluate(() => {
    const runtime = chrome.runtime
    const send = runtime.sendMessage
    window.fixtureForegroundRefresh = null
    runtime.sendMessage = function (...args) {
      const response = send.apply(this, args)
      if (args[0]?.source === 'utpm-ui' && args[0]?.type === 'GET_STATE') {
        runtime.sendMessage = send
        response.then(
          result => { window.fixtureForegroundRefresh = result },
          error => { window.fixtureForegroundRefresh = { ok: false, error: String(error) } }
        )
      }
      return response
    }
    window.requestFixtureRefresh = () => {
      if (runtime.sendMessage !== send) document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  const response = await page.waitForFunction(() => {
    window.requestFixtureRefresh()
    return window.fixtureForegroundRefresh
  }, null, { polling: 100, timeout: 10000 })
  try {
    return await response.jsonValue()
  } finally {
    await response.dispose()
  }
}

module.exports = { screenshot, refreshOnForeground }
