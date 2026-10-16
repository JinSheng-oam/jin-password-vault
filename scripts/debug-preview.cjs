const { chromium } = require('@playwright/test')
const path = require('path')

async function run() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage()

  page.on('console', msg => console.log('PAGE LOG:', msg.text()))
  page.on('pageerror', err => console.log('PAGE ERROR:', err))

  const previewPath = path.resolve(__dirname, '../tmp/windows-ui-preview.html')
  await page.goto(`file://${previewPath}`, { waitUntil: 'load' })
  await page.waitForTimeout(2000)
  await browser.close()
}

run().catch(console.error)
