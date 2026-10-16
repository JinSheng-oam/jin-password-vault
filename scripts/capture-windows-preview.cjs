const { chromium } = require('@playwright/test')
const path = require('path')
const fs = require('fs')

async function run() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2 // 2x 高清视网膜截图
  })

  const previewPath = path.resolve(__dirname, '../tmp/windows-ui-preview.html')
  await page.goto(`file://${previewPath}`, { waitUntil: 'networkidle' })

  const outputDir = path.resolve(__dirname, '../artifacts/previews')
  fs.mkdirSync(outputDir, { recursive: true })

  // 1. 全部账户主界面（对齐原型图 1）
  await page.waitForTimeout(600)
  const pic1 = path.join(outputDir, '01-all-accounts.png')
  await page.screenshot({ path: pic1 })
  console.log('Saved:', pic1)

  // 2. 点击第一行 Gmail 打开右侧详情抽屉（对齐原型图 2）
  await page.locator('.account-row .account-name').first().click()
  await page.waitForTimeout(600)
  const pic2 = path.join(outputDir, '02-account-inspector.png')
  await page.screenshot({ path: pic2 })
  console.log('Saved:', pic2)

  // 3. 收起详情抽屉，折叠左侧侧边栏，展示宽表格（对齐原型图 3）
  const closeBtn = page.locator('.close-inspector-btn')
  if (await closeBtn.isVisible()) {
    await closeBtn.click()
    await page.waitForTimeout(300)
  }
  const foldBtn = page.locator('.expanded-toggle')
  if (await foldBtn.isVisible()) {
    await foldBtn.click()
    await page.waitForTimeout(400)
  }
  const pic3 = path.join(outputDir, '03-collapsed-wide-ledger.png')
  await page.screenshot({ path: pic3 })
  console.log('Saved:', pic3)

  await browser.close()
}

run().catch(err => {
  console.error(err)
  process.exit(1)
})
