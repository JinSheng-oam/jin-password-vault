const { chromium } = require('@playwright/test')
const path = require('path')
const fs = require('fs')

async function run() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({
    viewport: { width: 1180, height: 780 },
    deviceScaleFactor: 2
  })

  page.on('console', msg => console.log('LOG:', msg.text()))
  page.on('pageerror', err => console.log('ERROR:', err))

  const previewPath = path.resolve(__dirname, '../tmp/windows-ui-preview.html')
  await page.goto(`file://${previewPath}`, { waitUntil: 'networkidle' })

  // 验证全局原生控制按钮存在并居右
  const winControls = page.locator('.window-controls')
  console.log('Window controls count:', await winControls.count())

  // 点击 AI 管理按钮打开弹窗
  await page.waitForSelector('.btn-ai-manager')
  await page.click('.btn-ai-manager')
  await page.waitForSelector('.ai-vault-modal', { state: 'visible' })
  await page.waitForTimeout(600)

  const outputDir = path.resolve(__dirname, '../artifacts/previews')
  fs.mkdirSync(outputDir, { recursive: true })

  // 1. 全图预览
  const picFull = path.join(outputDir, '04-ai-vault-dialog.png')
  await page.screenshot({ path: picFull })
  console.log('Saved full preview to:', picFull)

  // 2. 专门截取右上角 240x80 区域 (对齐用户上传的裁切区域)
  const picCorner = path.join(outputDir, '05-top-right-corner.png')
  await page.screenshot({
    path: picCorner,
    clip: { x: 1180 - 240, y: 0, width: 240, height: 80 }
  })
  console.log('Saved corner preview to:', picCorner)

  // 验证弹窗的顶部位置在 48px 之后
  const modalBox = await page.locator('.ai-vault-modal .ant-modal-content').boundingBox()
  console.log('Modal bounding box:', modalBox)
  if (modalBox.y < 48) {
    console.error('FAIL: Modal top Y is less than 48px, will collide with titlebar!')
  } else {
    console.log(`SUCCESS: Modal top Y is ${modalBox.y}px, safely below titlebar (48px).`)
  }

  // 验证 close 按钮可见
  const closeBtn = page.locator('.ai-vault-modal .ant-modal-close')
  const isCloseVisible = await closeBtn.isVisible()
  console.log('Modal Close button visible:', isCloseVisible)
  const closeBox = await closeBtn.boundingBox()
  console.log('Modal Close button bounding box:', closeBox)

  await browser.close()
}

run().catch(err => {
  console.error(err)
  process.exit(1)
})
