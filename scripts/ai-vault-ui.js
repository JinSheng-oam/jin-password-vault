const path = require('node:path')

const assert = require('node:assert/strict')
const webpack = require('webpack')
const { chromium } = require('@playwright/test')

async function main () {
  const root = path.resolve(__dirname, '..')
  const out = path.join(root, 'artifacts', 'qa', 'ai-vault')
  const config = require('../webpack.config')
  await new Promise((resolve, reject) => {
    const compiler = webpack({ ...config, mode: 'development', devtool: false, entry: path.join(__dirname, 'fixtures/ai-vault-ui.js'), output: { path: out, filename: 'ui.js', publicPath: 'http://ai-vault.test/' }, plugins: [], optimization: { minimize: false } })
    compiler.run((error, stats) => compiler.close(() => error || stats.hasErrors() ? reject(error || new Error(stats.toString({ all: false, errors: true }))) : resolve()))
  })
  let browser
  try {
    browser = await chromium.launch({ headless: true })
  } catch (err) {
    if (process.platform !== 'win32') throw err
    for (const channel of ['msedge', 'chrome']) {
      try {
        browser = await chromium.launch({ headless: true, channel })
        break
      } catch (_) {}
    }
    if (!browser) throw err
  }
  try {
    for (const viewport of [{ width: 800, height: 600 }, { width: 683, height: 358 }, { width: 360, height: 600 }]) {
      const page = await browser.newPage({ viewport })
      const errors = []
      const imageRequests = []
      page.on('pageerror', error => errors.push(error.message))
      await page.route('https://markdown-image.test/**', route => {
        imageRequests.push(route.request().url())
        return route.fulfill({ status: 204, body: '' })
      })
      await page.route('http://ai-vault.test/', route => route.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0"><div id="root"></div></body></html>' }))
      await page.goto('http://ai-vault.test/')
      await page.evaluate(() => {
        window.appliedCount = 0
        window.undoCount = 0
        window.localStorage.setItem('aiImport.apiKey', 'test-key')
        window.localStorage.setItem('aiImport.model', 'test-model')
        let history = []
        const reply = [
          '已生成草案，请预览后确认。', '', '## 整理建议', '',
          '**工作邮箱**与 *日常使用*，使用 `account/work` 标识。', '',
          '- 保留现有分组', '- 补充账号说明', '',
          '1. 检查调整', '2. 确认后应用', '',
          '> 只修改密码库记录', '', '- [x] 已检查', '- [ ] 待确认', '',
          '| 分组 | 账号 | 说明 | 目标 | 原标题 | 新标题 | 网址 | 状态 |',
          '| --- | --- | --- | --- | --- | --- | --- | --- |',
          '| 工作 | 邮箱 | 日常使用 | 工作 | 邮件 | 邮箱 | example.com | 待确认 |', '',
          '```text', 'example-' + 'x'.repeat(240), '```', '',
          '[查看文档](https://example.com/docs)', '',
          '[危险链接](javascript:alert%281%29) [本地文件](file:///test.txt)', '',
          '![图片说明](https://markdown-image.test/beacon.png)', '',
          '<img src="https://markdown-image.test/raw.png" onerror="window.markdownUnsafe=true">',
          '<script>window.markdownUnsafe=true</script>'
        ].join('\n')
        const operations = [{ type: 'update_account', id: 'account/work', field: 'remark', value: '工作邮箱，用于登录内部服务。'.repeat(8), targetId: '', reason: '根据用途补充说明' }, { type: 'replace_password', id: 'account/work', field: '', value: '', targetId: '', reason: '本机设置新密码' }]
        const rows = [{ index: 0, before: '原说明', after: '新说明' }, { index: 1, before: '密码隐藏', after: '本机设置' }]
        window.services = {
          getSecureSetting: key => key === 'aiApiKey' ? 'test-key' : '',
          setSecureSetting: () => true,
          removeSecureSetting: () => true,
          listOpenAIModels: async () => ['test-model'],
          aiVault: {
            context: () => ({ contextToken: 'context', groups: [], destinations: [{ id: 'group/work', name: '工作' }], accounts: [{ id: 'account/work', title: '工作邮箱', username: 'test@example.com', remark: '原说明', groupId: 'group/work' }] }),
            analyze: async args => { window.sentArgs = args; return { reply, operations, preview: { previewToken: 'preview', rows, deleteCount: 0 } } },
            validate: args => ({ previewToken: 'preview', rows: args.operations.map(() => ({})), deleteCount: 0 }),
            apply: args => { window.appliedArgs = args; return { count: 1, canUndo: true } },
            undoLast: () => { window.undoCount++ }, canUndo: () => false, close: () => {}, cancelRequest: () => {},
            recover: () => false,
            randomPassword: () => 'local-generated-password',
            listConversations: () => history,
            saveConversation: args => { history = [{ id: 'history', title: args.messages[0].content, updatedAt: Date.now(), ...args }]; return 'history' },
            deleteConversation: () => { history = [] }, clearConversations: () => { history = [] }
          }
        }
      })
      await page.addScriptTag({ path: path.join(out, 'ui.js') })
      if (viewport.width === 800) {
        const importPolicy = await page.evaluate(() => {
          const { buildImportDraftSync, mergeBrowserCredentials } = window.aiImportDraft
          const decision = buildImportDraftSync({ accounts: [{ title: 'Card', username: 'fictional-number' }] }, { existingAccounts: [{ id: 'account/card', title: 'Card', username: 'fictional-number', templateType: 'card' }] }).accountDecisions[0].action
          let passwordReads = 0
          const existingLogin = { id: 'account/login', title: 'Old title', username: ' user@example.invalid ', link: 'https://old.invalid/login', getPassword: () => { passwordReads++; return ' exact secret ' } }
          const credentialMatch = buildImportDraftSync({ accounts: [{ title: 'New title', username: 'USER@example.invalid', password: ' exact secret ', link: 'https://new.invalid/' }] }, { existingAccounts: [existingLogin] }).accountDecisions[0]
          const mismatchedPassword = buildImportDraftSync({ accounts: [{ title: 'Different', username: 'USER@example.invalid', password: 'other secret', link: 'https://different.invalid/' }] }, { existingAccounts: [existingLogin] }).accountDecisions[0]
          const repeatedDraft = buildImportDraftSync({ accounts: [
            { title: 'First', username: ' user@example.invalid ', password: 'same secret' },
            { title: 'Second', username: 'USER@example.invalid', password: 'same secret' }
          ] }, { existingAccounts: [] })
          const repeatedRows = repeatedDraft.accountDecisions
          const skippedRowsAfterSelectAll = new window.AIVaultDialog({ existingAccounts: [] })
          skippedRowsAfterSelectAll.state.importDraft = { ...repeatedDraft, accountDecisions: repeatedRows.map(item => ({ ...item, selected: false })) }
          skippedRowsAfterSelectAll.setState = update => {
            const next = typeof update === 'function' ? update(skippedRowsAfterSelectAll.state, skippedRowsAfterSelectAll.props) : update
            skippedRowsAfterSelectAll.state = { ...skippedRowsAfterSelectAll.state, ...next }
          }
          skippedRowsAfterSelectAll.handleSelectAllDraft()
          const manuallySelectedDuplicate = new window.AIVaultDialog({ existingAccounts: [] })
          manuallySelectedDuplicate.state.importDraft = { ...repeatedDraft, accountDecisions: repeatedRows }
          manuallySelectedDuplicate.setState = update => {
            const next = typeof update === 'function' ? update(manuallySelectedDuplicate.state, manuallySelectedDuplicate.props) : update
            manuallySelectedDuplicate.state = { ...manuallySelectedDuplicate.state, ...next }
          }
          manuallySelectedDuplicate.handleDecisionSelect(1, true)
          const merged = mergeBrowserCredentials(
            { accounts: [{ source_id: 'browser-1', username: 'AI-modified', password: 'AI-value', link: 'https://wrong.invalid/' }] },
            'browser_password',
            [{ source_id: 'browser-1', username: ' user ', password: ' secret ', link: 'https://fixture.invalid/' }]
          ).accounts[0]
          let rejectsUnknown = false
          try {
            mergeBrowserCredentials(
              { accounts: [{ source_id: 'unknown' }] },
              'browser_password',
              [{ source_id: 'browser-1', username: ' user ', password: ' secret ', link: 'https://fixture.invalid/' }]
            )
          } catch (_) { rejectsUnknown = true }
          return {
            decision,
            credentialMatch: { action: credentialMatch.action, targetId: credentialMatch.targetId, reason: credentialMatch.duplicateReason },
            mismatchedPassword: mismatchedPassword.action,
            repeatedRows: repeatedRows.map(item => ({ action: item.action, selected: item.selected })),
            selectAllRows: skippedRowsAfterSelectAll.state.importDraft.accountDecisions.map(item => ({ action: item.action, selected: item.selected })),
            manualSelectDuplicate: {
              action: manuallySelectedDuplicate.state.importDraft.accountDecisions[1].action,
              selected: manuallySelectedDuplicate.state.importDraft.accountDecisions[1].selected
            },
            passwordReads,
            merged,
            rejectsUnknown
          }
        })
        assert.equal(importPolicy.decision, 'create')
        assert.deepEqual(importPolicy.credentialMatch, { action: 'update', targetId: 'account/login', reason: '用户名和密码相同' })
        assert.equal(importPolicy.mismatchedPassword, 'create')
        assert.deepEqual(importPolicy.repeatedRows, [{ action: 'create', selected: true }, { action: 'skip', selected: false }])
        assert.deepEqual(importPolicy.selectAllRows, [{ action: 'create', selected: true }, { action: 'skip', selected: false }])
        assert.deepEqual(importPolicy.manualSelectDuplicate, { action: 'create', selected: true })
        assert.equal(importPolicy.passwordReads, 2)
        assert.equal(importPolicy.merged.username, ' user ')
        assert.equal(importPolicy.merged.password, ' secret ')
        assert.equal(importPolicy.merged.link, 'https://fixture.invalid/')
        assert.equal(importPolicy.rejectsUnknown, true)
      }
      await page.evaluate(() => window.mountAiVault())
      await page.getByText('AI 管理密码库').waitFor()
      await page.screenshot({ path: path.join(out, 'default-' + viewport.width + 'x' + viewport.height + '.png') })
      await page.getByRole('textbox', { name: '管理指令' }).fill('补充工作账号说明，并更换密码')
      if (viewport.width === 800) {
        for (const size of [{ width: 1200, height: 800 }, { width: 683, height: 358 }, { width: 360, height: 600 }, viewport]) {
          await page.setViewportSize(size)
          await page.waitForFunction(() => {
            const box = document.querySelector('.ai-vault-modal .ant-modal-content').getBoundingClientRect()
            return Math.abs(box.width - (innerWidth - 24)) <= 1 && Math.abs(box.height - (innerHeight - 24)) <= 1
          }, null, { timeout: 3000 })
          const layout = await page.evaluate(() => {
            const rect = selector => {
              const r = document.querySelector(selector).getBoundingClientRect()
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }
            }
            const wrap = document.querySelector('.ant-modal-wrap')
            const composeEl = document.querySelector('.ai-vault-compose-box')
            return {
              modal: rect('.ant-modal-content'),
              compose: rect('.ai-vault-compose-box'),
              hasModalFooter: Boolean(document.querySelector('.ai-vault-modal .ant-modal-footer')),
              actionsInsideCompose: Boolean(composeEl && composeEl.querySelector('.ai-vault-compose-vault-actions')),
              wrapOverflow: wrap.scrollHeight - wrap.clientHeight
            }
          })
          assert.equal(layout.hasModalFooter, false, JSON.stringify(layout))
          assert.equal(layout.actionsInsideCompose, true, JSON.stringify(layout))
          assert.ok(layout.modal.top >= 0 && layout.modal.bottom <= size.height + 1, JSON.stringify(layout))
          assert.ok(layout.modal.left >= 0 && layout.modal.right <= size.width + 1, JSON.stringify(layout))
          assert.ok(layout.compose.bottom <= layout.modal.bottom + 1 && layout.wrapOverflow <= 1, JSON.stringify(layout))
          assert.equal(await page.getByRole('textbox', { name: '管理指令' }).inputValue(), '补充工作账号说明，并更换密码')
          await page.screenshot({ path: path.join(out, 'resize-' + size.width + 'x' + size.height + '.png') })
        }
        console.log('PASS open AI dialog follows live window resizing and preserves input')
      }
      await page.screenshot({ path: path.join(out, 'chat-' + viewport.width + 'x' + viewport.height + '.png') })
      await page.getByRole('button', { name: /发\s*送/ }).click()
      await page.getByText('已生成草案，请预览后确认。', { exact: true }).waitFor()
      const markdown = page.locator('.ai-vault-message-assistant .ai-vault-markdown')
      assert.equal(await markdown.locator('h2').innerText(), '整理建议')
      assert.equal(await markdown.locator('strong').innerText(), '工作邮箱')
      assert.equal(await markdown.locator('ol > li').count(), 2)
      assert.equal(await markdown.locator('blockquote').innerText(), '只修改密码库记录')
      assert.equal(await markdown.locator('pre code').count(), 1)
      assert.equal(await markdown.locator('table tbody tr').count(), 1)
      assert.equal(await markdown.locator('input[type="checkbox"][disabled]').count(), 2)
      assert.equal(await markdown.locator('img, script, a[href^="javascript:"], a[href^="file:"]').count(), 0)
      assert.equal(await page.evaluate(() => Boolean(window.markdownUnsafe)), false)
      assert.deepEqual(imageRequests, [])
      await page.evaluate(() => { window.utools = { shellOpenExternal: url => { window.openedUrl = url } } })
      await markdown.getByRole('link', { name: '查看文档' }).click()
      assert.equal(await page.evaluate(() => window.openedUrl), 'https://example.com/docs')
      const overflow = await page.locator('.ai-vault-scroll').evaluate(el => el.scrollWidth - el.clientWidth)
      assert.ok(overflow <= 1, 'Markdown must not widen the message area: ' + overflow)
      await page.screenshot({ path: path.join(out, 'markdown-' + viewport.width + 'x' + viewport.height + '.png') })
      if (viewport.width === 800) {
        const previousTheme = await page.evaluate(() => ({ html: document.documentElement.dataset.themeStyle, body: document.body.dataset.themeStyle }))
        await page.evaluate(() => { document.documentElement.dataset.themeStyle = 'extension'; document.body.dataset.themeStyle = 'extension' })
        await page.emulateMedia({ colorScheme: 'dark' })
        assert.equal(await markdown.evaluate(el => getComputedStyle(el).getPropertyValue('--md-link').trim()), '#93c5fd')
        await page.screenshot({ path: path.join(out, 'markdown-dark.png') })
        await page.evaluate(previous => {
          if (previous.html === undefined) delete document.documentElement.dataset.themeStyle; else document.documentElement.dataset.themeStyle = previous.html
          if (previous.body === undefined) delete document.body.dataset.themeStyle; else document.body.dataset.themeStyle = previous.body
        }, previousTheme)
        assert.equal(await markdown.evaluate(el => getComputedStyle(el).getPropertyValue('--md-link').trim()), '#2563eb', 'classic theme must remain independent from the OS color scheme')
        await page.emulateMedia({ colorScheme: 'light' })
      }
      assert.equal(await page.evaluate(() => window.appliedCount), 0)
      await page.getByText('调整预览（2）', { exact: true }).click()
      await page.getByRole('button', { name: /生\s*成/ }).click()
      await page.getByRole('button', { name: '检查调整' }).click()
      await page.screenshot({ path: path.join(out, 'preview-' + viewport.width + 'x' + viewport.height + '.png') })
      const boxes = await page.evaluate(() => {
        const rect = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right, left: r.left } }
        return {
          modal: rect('.ant-modal-content'),
          actions: rect('.ai-vault-preview-actions'),
          hasModalFooter: Boolean(document.querySelector('.ai-vault-modal .ant-modal-footer')),
          pageWidth: document.documentElement.scrollWidth,
          width: innerWidth,
          height: innerHeight
        }
      })
      assert.equal(boxes.hasModalFooter, false, JSON.stringify(boxes))
      assert.ok(boxes.modal.top >= 0 && boxes.modal.bottom <= boxes.height + 1, JSON.stringify(boxes))
      assert.ok(boxes.actions.bottom <= boxes.modal.bottom + 1 && boxes.actions.bottom <= boxes.height + 1, JSON.stringify(boxes))
      assert.ok(boxes.pageWidth <= boxes.width, JSON.stringify(boxes))
      await page.getByRole('button', { name: /应用所选调整/ }).click()
      assert.equal(await page.evaluate(() => window.appliedCount), 1)
      assert.equal(await page.evaluate(() => window.appliedArgs.passwords['account/work']), 'local-generated-password')
      assert.ok(!(await page.evaluate(() => JSON.stringify(window.sentArgs))).includes('local-generated-password'))
      await page.getByRole('button', { name: '撤销最近一批' }).click()
      assert.equal(await page.evaluate(() => window.undoCount), 1)
      await page.getByRole('button', { name: 'Close', exact: true }).click()
      await page.evaluate(() => {
        localStorage.setItem('aiImport.apiMode', 'responses')
        localStorage.setItem('aiImport.model', 'shared-test-model')
        localStorage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['test-model'] }))
        window.workspaceCloseCount = 0
        const analyze = window.services.aiVault.analyze
        window.services.aiVault.analyze = (args, onProgress) => new Promise(resolve => {
          window.showWorkspaceAiProgress = onProgress
          window.releaseWorkspaceAi = async () => resolve(await analyze(args))
        })
        window.services.aiVault.close = () => { window.workspaceCloseCount++ }
        window.services.buildAiImportPrompt = () => 'prompt'
        window.services.prepareBrowserPasswordImport = ({ fileName }) => ({
          sourceType: 'browser_password',
          fileName: fileName || 'passwords.csv',
          count: 1,
          content: '[{"title":"GitHub","link":"https://github.com","username":"octo","folder":["开发"]}]',
          credentials: [{ title: 'GitHub', link: 'https://github.com', username: 'octo', password: 'local-csv-password', group_path: ['开发'] }]
        })
        window.services.parseBrowserCsvHeuristically = () => ({
          summary: '本地识别到 1 条浏览器密码记录',
          confidence: 'medium',
          groups: [{ path: ['开发'], reason: '来源分组' }],
          accounts: [{ title: 'GitHub', link: 'https://github.com', username: 'octo', group_path: ['开发'], remark: '' }],
          warnings: [],
          meta: { sourceType: 'browser_password', fileName: 'passwords.csv', mode: 'local' }
        })
        window.services.analyzeImportWithAI = async ({ sourceType, fileName, content }) => ({
          summary: 'AI 提取到 1 条账号草稿',
          confidence: 'high',
          groups: [{ path: ['开发'], reason: '用途归类' }],
          accounts: [{ source_id: 'text-1', title: 'GitHub', link: 'https://github.com', username: 'octo', password: 'ai-text-password', group_path: ['开发'], remark: content }],
          warnings: [],
          meta: { sourceType, fileName: fileName || '粘贴文本' }
        })
        window.services.parseHeuristicAccounts = ({ content }) => ({
          summary: '本地识别到 1 条账号草稿',
          confidence: 'medium',
          groups: [{ path: ['AI 导入'], reason: '默认分组' }],
          accounts: [{ title: 'GitHub', link: 'https://github.com', username: 'octo', password: 'local-text-password', group_path: ['AI 导入'], remark: content }],
          warnings: [],
          meta: { sourceType: 'text', fileName: '粘贴文本', mode: 'local' }
        })
        window.mountAiWorkspace()
      })
      const composeBoxInput = page.getByRole('textbox', { name: '管理指令' })
      await composeBoxInput.waitFor()
      const emptyBarHeight = await page.locator('.ai-vault-compose-bar').evaluate(el => el.offsetHeight)
      await composeBoxInput.fill('整理虚构账号说明')
      const typedBarHeight = await page.locator('.ai-vault-compose-bar').evaluate(el => el.offsetHeight)
      if (viewport.width === 800) {
        assert.ok(typedBarHeight <= 40 && typedBarHeight === emptyBarHeight, JSON.stringify({ emptyBarHeight, typedBarHeight }))
      }
      assert.equal(await page.locator('.ai-vault-model-tag').innerText(), 'shared-test-model')
      await page.getByRole('button', { name: /发\s*送/ }).click()
      await page.getByRole('status').filter({ hasText: '正在处理请求…' }).waitFor()
      assert.equal(await page.getByRole('button', { name: /提取导入/ }).isDisabled(), true)
      await page.evaluate(() => window.showWorkspaceAiProgress({ batch: 2, total: 3, processed: 24, accountCount: 60 }))
      await page.getByRole('status').filter({ hasText: '正在处理第 2/3 批，已处理 24/60 个账号' }).waitFor()
      await page.evaluate(() => window.releaseWorkspaceAi())
      await page.getByText('已生成草案，请预览后确认。', { exact: true }).waitFor()
      await composeBoxInput.fill('GitHub octo https://github.com')
      await page.getByRole('button', { name: /提取导入/ }).click()
      await page.getByRole('button', { name: '批量设分组 (1)' }).waitFor()
      assert.equal(await page.getByRole('button', { name: '导入 1 条到密码库' }).isVisible(), true)
      if (viewport.width < 960) {
        await page.getByText('对话与导入', { exact: true }).click()
      }
      await page.screenshot({ path: path.join(out, 'workspace-' + viewport.width + 'x' + viewport.height + '.png'), animations: 'disabled' })
      const workspaceLayout = await page.evaluate(() => {
        const modal = document.querySelector('.ai-vault-modal .ant-modal-content').getBoundingClientRect()
        const compose = document.querySelector('.ai-vault-compose-box').getBoundingClientRect()
        return {
          hasModalFooter: Boolean(document.querySelector('.ai-vault-modal .ant-modal-footer')),
          actionsInsideCompose: Boolean(document.querySelector('.ai-vault-compose-box .ai-vault-compose-vault-actions')),
          composeBottom: compose.bottom,
          modalBottom: modal.bottom
        }
      })
      assert.equal(workspaceLayout.hasModalFooter, false, JSON.stringify(workspaceLayout))
      assert.equal(workspaceLayout.actionsInsideCompose, true, JSON.stringify(workspaceLayout))
      assert.ok(workspaceLayout.composeBottom <= workspaceLayout.modalBottom + 1, JSON.stringify(workspaceLayout))
      await page.getByRole('button', { name: 'Close', exact: true }).click()
      assert.equal(await page.evaluate(() => window.workspaceCloseCount), 1)
      console.log('PASS unified AI import/management preserves drafts and gates pending work ' + viewport.width + 'x' + viewport.height)
      if (viewport.width === 800) {
        await page.evaluate(() => {
          window.scopeCalls = []
          window.originalAiContext = window.services.aiVault.context
          window.services.aiVault.context = ({ scope }) => {
            window.scopeCalls.push(scope)
            throw new Error('虚构分组读取失败')
          }
          window.mountAiWorkspace()
        })
        await page.getByText('虚构分组读取失败').waitFor()
        await composeBoxInput.fill('仅整理当前分组')
        await page.getByRole('button', { name: /发\s*送/ }).click()
        await page.getByText('虚构分组读取失败').waitFor()
        assert.deepEqual(await page.evaluate(() => window.scopeCalls), ['group', 'group'])
        assert.equal(await composeBoxInput.inputValue(), '仅整理当前分组')
        await page.getByRole('button', { name: 'Close', exact: true }).click()
        await page.evaluate(() => {
          window.services.aiVault.context = window.originalAiContext
          const analyzeImport = window.services.analyzeImportWithAI
          window.services.analyzeImportWithAI = args => {
            window.sentGroupingHint = args.groupingHint
            return analyzeImport(args)
          }
          window.mountAiWorkspace()
        })
        await page.locator('.ai-vault-modal input[type=file]').setInputFiles({
          name: 'fictional.txt', mimeType: 'text/plain', buffer: Buffer.from('用户名: fictional-user\n网址: https://example.invalid')
        })
        await page.getByText('fictional.txt', { exact: true }).waitFor()
        await composeBoxInput.fill('归入虚构分组')
        await page.getByRole('button', { name: /解析导入/ }).click()
        await page.getByRole('button', { name: '导入 1 条到密码库' }).waitFor()
        assert.equal(await page.evaluate(() => window.sentGroupingHint), '归入虚构分组')
        await page.getByRole('button', { name: 'Close', exact: true }).click()
        console.log('PASS AI scope never expands on error and file grouping instructions reach the import service')
        await page.evaluate(() => {
          const values = [
            { _id: 'group/work', name: '工作', parentId: '' },
            { _id: 'group/target', name: '目标', parentId: '' },
            { _id: 'account/work', groupId: 'group/work', title: '工作邮箱', username: 'test@example.com', remark: '原说明', sort: 0 }
          ]
          window.uiDocs = values
          window.utools = { isMacOs: () => false, setSubInput: (callback, placeholder) => { window.hostSearch = { callback, placeholder } }, db: {
            allDocs: prefix => JSON.parse(JSON.stringify(values.filter(d => d._id.startsWith(prefix)))),
            get: id => values.find(d => d._id === id), put: doc => ({ ok: true, rev: 'test' })
          } }
          window.services.decryptValue = (key, text) => text
          window.services.getSecureSetting = () => ''
          window.services.getVaultSessionStatus = () => ({ unlocked: true, expiresAt: Date.now() + 600000 })
          window.mountHome()
        })
        await page.waitForFunction(() => window.hostSearch?.placeholder === '搜索账号或分组')
        await page.evaluate(() => window.hostSearch.callback({ text: '工作' }))
        await page.waitForFunction(() => window.homeRef.state.searchKey === '工作')
        await page.evaluate(() => window.hostSearch.callback({ text: '' }))
        await page.waitForFunction(() => window.homeRef.state.searchKey === '')
        assert.equal(await page.getByRole('button', { name: 'AI 管理', exact: true }).count(), 1)
        await page.waitForFunction(() => window.homeRef.state.selectedGroupId === 'group/work')
        await page.evaluate(() => {
          window.uiDocs.find(d => d._id === 'account/work').groupId = 'group/target'
          window.homeRef.reloadAfterAi()
        })
        await page.waitForFunction(() => window.homeRef.state.selectedGroupId === 'group/target' && window.homeRef.accountAreaRef.renderedSelectedAccountId === 'account/work')
        // Allow the tree's delayed restored selection to run; it must not clear the selected group.
        await page.waitForTimeout(50)
        assert.equal(await page.evaluate(() => window.homeRef.state.selectedGroupId), 'group/target')
        console.log('PASS home reload preserves moved account and restores group by ID')
        const save = await page.evaluate(() => {
          const originalGet = window.utools.db.get
          const originalDb = window.services.vaultDb
          const base = { _id: 'account/fixture', _rev: '1', title: 'before', remark: 'old', updateAt: 1 }
          let stored = { ...base, _rev: '2', remark: 'remote', updateAt: 2 }
          window.utools.db.get = () => ({ ...stored })
          window.services.vaultDb = { put: doc => {
            if (doc._rev !== stored._rev) return { error: true, name: 'conflict' }
            stored = { ...doc, _rev: '3' }; return { ok: true, rev: '3' }
          } }
          const local = { ...base, title: 'local', updateAt: 3 }
          const merged = window.homeRef.writeAccountDoc(local, base)
          const mergedDoc = { ...stored }
          stored = { ...base, _rev: '4', title: 'other' }
          const blocked = window.homeRef.writeAccountDoc({ ...base, title: 'local' }, base)
          const after = stored.title
          const account = { _id: 'account/fixture', _rev: '1', title: 'before', tags: [] }
          const home = window.homeRef
          const originalShowMessage = home.showMessage
          const originalSync = window.services.mobileSync
          const notices = []
          home.showMessage = (body, type) => notices.push(type)
          window.services.mobileSync = { getStatus: () => ({ enabled: false }) }
          const form = new window.AccountForm({ data: account, keyIV: {}, decryptAccountDic: { [account._id]: {} }, onUpdate: home.handleAccountUpdate })
          form.setState = update => Object.assign(form.state, update)
          window.services.encryptValue = (key, value) => value
          form.handleInputChang('title')({ target: { value: 'unsaved' } })
          form.flushPendingChanges()
          const retained = form.pendingFieldValues.title
          stored = { ...base }
          form.flushPendingChanges()
          const cleared = form.pendingFieldValues === null
          const savedTitle = stored.title
          home.handleAccountUpdate({ ...stored, favorite: true }, stored)
          home.showMessage = originalShowMessage
          window.services.mobileSync = originalSync
          window.utools.db.get = originalGet; window.services.vaultDb = originalDb
          return { merged, mergedDoc, blocked, after, savedTitle, retained, cleared, notices }
        })
        assert.equal(save.merged, true)
        assert.equal(save.mergedDoc.title, 'local')
        assert.equal(save.mergedDoc.remark, 'remote')
        assert.equal(save.blocked, false)
        assert.equal(save.after, 'other')
        assert.equal(save.retained, 'unsaved')
        assert.equal(save.cleared, true)
        assert.equal(save.savedTitle, 'unsaved')
        assert.deepEqual(save.notices, ['error', 'success'])
        const importedToEmptyGroup = await page.evaluate(() => {
          const home = window.homeRef
          const previous = { ensure: home.ensureAiGroupPath, encrypt: window.services.encryptValue, create: window.services.createDocumentId, db: window.services.vaultDb }
          try {
            home.ensureAiGroupPath = () => ({ node: { _id: 'group/empty' }, createdCount: 0 })
            window.services.encryptValue = (key, value) => 'cipher:' + value
            window.services.createDocumentId = () => 'account/fictional-import'
            window.services.vaultDb = { put: doc => ({ ok: true, id: doc._id, rev: 'fictional-rev' }) }
            return home.importAccountFromAi({ title: 'Fixture', username: ' user ', password: ' secret ', group_path: ['空分组'] }, { group2Accounts: { 'group/empty': [] }, decryptAccountDic: {}, createdDocs: [] }).account
          } finally {
            home.ensureAiGroupPath = previous.ensure
            window.services.encryptValue = previous.encrypt; window.services.createDocumentId = previous.create; window.services.vaultDb = previous.db
          }
        })
        assert.equal(importedToEmptyGroup.sort, 0)
        assert.equal(importedToEmptyGroup.username, 'cipher: user ')
        assert.equal(importedToEmptyGroup.password, 'cipher: secret ')
        const cliModels = await page.evaluate(async () => {
          const storage = window.localStorage
          storage.setItem('aiImport.apiMode', 'cli_codex')
          storage.setItem('aiImport.model', 'obsolete-model')
          storage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['obsolete-model'] }))
          window.services.getEdgeBridgeStatus = () => ({})
          let apiCalls = 0
          window.services.listOpenAIModels = async () => { apiCalls++; return ['wrong-api-model'] }
          window.services.checkLocalCli = async () => ({ ok: true, version: 'fixture-cli', models: ['fixture-a', 'fixture-b'], defaultModel: 'fixture-b' })
          const sync = instance => {
            instance.setState = (update, callback) => {
              Object.assign(instance.state, typeof update === 'function' ? update(instance.state) : update)
              if (callback) callback()
            }
            return instance
          }
          const settings = sync(new window.AiSettings({}))
          const ignoredLegacyCache = settings.state.aiModels.length === 0
          await settings.handleFetchModelsOnly()
          const refreshed = { models: settings.state.aiModels, model: settings.state.aiModel, source: JSON.parse(storage.getItem('aiImport.modelsCache')).source }
          window.services.checkLocalCli = async () => ({ ok: false, error: 'fixture CLI unavailable' })
          await settings.handleFetchModelsOnly()
          const failure = settings.state.aiTestResult
          const draft = await window.aiImportDraft.buildImportDraft(
            { summary: 'test', groups: [{ path: ['开发'], reason: '源文件夹' }], accounts: [{ title: '工作邮箱', username: 'test@example.com', link: 'https://mail.example.com', password: 'p1', group_path: ['工作'] }], warnings: [], meta: { sourceType: 'browser_password' } },
            { sourceType: 'browser_password', existingAccounts: [{ id: 'account/work', title: '工作邮箱', username: 'test@example.com', link: 'https://mail.example.com', getPassword: () => 'p1' }] }
          )
          return { ignoredLegacyCache, refreshed, failure, apiCalls, duplicateAction: draft.accountDecisions[0].browserAction }
        })
        assert.equal(cliModels.ignoredLegacyCache, true)
        assert.deepEqual(cliModels.refreshed, { models: ['fixture-a', 'fixture-b'], model: 'fixture-b', source: 'cli_codex' })
        assert.deepEqual(cliModels.failure, { success: false, message: 'fixture CLI unavailable' })
        assert.equal(cliModels.apiCalls, 0)
        assert.equal(cliModels.duplicateAction, 'duplicate')
        const agyCompatibility = await page.evaluate(async () => {
          const storage = window.localStorage
          storage.setItem('aiImport.apiMode', 'cli_agy'); storage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['API-only-model'], source: 'responses' }))
          const sync = instance => { instance.setState = (update, callback) => { Object.assign(instance.state, update); if (callback) callback() }; return instance }
          const settings = sync(new window.AiSettings({}))
          const isolated = settings.state.aiModels.length === 0
          window.services.checkLocalCli = async () => ({ ok: true, models: [], warning: '手动填写模型' })
          await settings.handleFetchModelsOnly()
          settings.state.aiModel = 'manual-agy-model'
          const save = window.services.setSecureSetting
          window.services.setSecureSetting = () => { throw new Error('fictional old host has no secure storage') }
          settings.handleSaveAiSettings()
          window.services.setSecureSetting = save
          const savedWithoutKeyStorage = storage.getItem('aiImport.model') === 'manual-agy-model' && Boolean(settings.state.aiSaveMessage)
          let release
          window.services.checkLocalCli = () => new Promise(resolve => { release = resolve })
          const old = settings.handleFetchModelsOnly()
          settings.handleAiDraftChange('aiBaseUrl', 'cli://changed')
          release({ ok: true, models: ['late-agy-model'] }); await old
          const remove = window.services.removeSecureSetting
          window.services.removeSecureSetting = () => { throw new Error('fictional storage unavailable') }
          settings.state.aiTesting = true; settings.handleClearAiApiKey()
          window.services.removeSecureSetting = remove
          return { isolated, savedWithoutKeyStorage, manual: settings.state.aiModel, models: settings.state.aiModels, busy: settings.state.aiModelLoading || settings.state.aiTesting }
        })
        assert.equal(agyCompatibility.isolated, true)
        assert.equal(agyCompatibility.savedWithoutKeyStorage, true)
        assert.equal(agyCompatibility.manual, 'manual-agy-model')
        assert.deepEqual(agyCompatibility.models, [])
        assert.equal(agyCompatibility.busy, false)
        console.log('PASS CLI settings/import use discovered models, replace legacy cache and never fall back to API')
        await page.evaluate(() => {
          localStorage.setItem('aiImport.apiMode', 'responses')
          window.settingsBackCount = 0
          window.services.getAutoLockMinutes = () => 5
          window.services.getEdgeBridgeStatus = () => ({ configured: false })
          window.services.verifyPassword = () => ({})
          window.mountSettings()
        })
        const oldPassword = page.getByPlaceholder('输入旧的开门密码')
        await oldPassword.fill('fictional-settings-draft')
        await page.getByText('AI 设置', { exact: true }).click()
        await page.getByRole('button', { name: 'Codex CLI', exact: true }).click()
        const aiSettingsLayout = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          singleLineCliHeader: (() => {
            const badge = document.querySelector('.setting-ai-cli-badge')?.getBoundingClientRect()
            const trigger = document.querySelector('.cli-diag-trigger-row')?.getBoundingClientRect()
            return Boolean(badge && trigger && Math.abs(badge.top - trigger.top) <= 8)
          })()
        }))
        assert.ok(aiSettingsLayout.scrollWidth <= aiSettingsLayout.innerWidth, JSON.stringify(aiSettingsLayout))
        assert.equal(aiSettingsLayout.singleLineCliHeader, true, JSON.stringify(aiSettingsLayout))
        await page.screenshot({ path: path.join(out, 'settings-ai-800x600.png'), animations: 'disabled' })
        await page.getByText('安全与密码', { exact: true }).click()
        assert.equal(await oldPassword.inputValue(), 'fictional-settings-draft')
        await page.getByText('系统与高级', { exact: true }).click()
        await page.getByPlaceholder('再次输入当前开门密码').fill('fictional-confirmation')
        await page.getByRole('button', { name: '清空所有数据', exact: true }).click()
        await page.getByRole('dialog').waitFor()
        await page.getByRole('dialog').getByRole('button', { name: /取\s*消/ }).focus()
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        assert.equal(await page.evaluate(() => window.settingsBackCount), 0)
        await page.keyboard.press('Escape')
        assert.equal(await page.evaluate(() => window.settingsBackCount), 1)
        console.log('PASS split settings retain drafts and give modal Escape priority')
      }
      await page.evaluate(() => window.mountSelfhost())
      const selfhost = page.getByRole('dialog', { name: '自建服务器' })
      await selfhost.waitFor()
      const migrate = selfhost.getByRole('button', { name: '确认迁移' })
      const assertSelfhostFits = async () => {
        const layout = await selfhost.evaluate(dialog => {
          const box = dialog.getBoundingClientRect()
          const footer = dialog.querySelector('.ant-modal-footer').getBoundingClientRect()
          const body = dialog.querySelector('.ant-modal-body')
          const user = dialog.querySelector('#selfhost-user').closest('.ant-form-item').getBoundingClientRect()
          const password = dialog.querySelector('#selfhost-password').closest('.ant-form-item').getBoundingClientRect()
          return {
            fits: box.top >= 0 && footer.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth,
            sideBySide: user.top === password.top,
            horizontalOverflow: body.scrollWidth > body.clientWidth,
            scrolls: body.scrollHeight > body.clientHeight
          }
        })
        assert.ok(layout.fits, JSON.stringify(layout))
        assert.equal(layout.sideBySide, viewport.width > 440)
        assert.equal(layout.horizontalOverflow, false)
        return layout
      }
      await assertSelfhostFits()
      await page.waitForFunction(() => {
        const modal = document.querySelector('.selfhost-modal')
        return modal && !modal.classList.value.includes('-appear') && getComputedStyle(modal).opacity === '1'
      })
      await selfhost.screenshot({ path: path.join(out, 'selfhost-' + viewport.width + 'x' + viewport.height + '.png') })
      await selfhost.getByLabel('服务器地址').fill('https://vault.example.invalid')
      await selfhost.getByLabel('服务器账号').fill('fictional-user')
      await selfhost.getByLabel('服务器登录密码', { exact: true }).fill('fictional-login')
      await selfhost.getByLabel('密码库主密码').fill('fictional-master')
      assert.equal(await migrate.isDisabled(), true)
      await selfhost.getByLabel('更改服务器登录密码').check()
      await selfhost.getByLabel('新登录密码').fill('fictional-new-password')
      if (viewport.height < 400) assert.equal((await assertSelfhostFits()).scrolls, true)
      await selfhost.getByRole('button', { name: '导出加密备份' }).click()
      assert.equal(await page.evaluate(() => window.selfhostBackupCount), 1)
      await selfhost.getByLabel('已完成源端同步并保存加密备份').check()
      await migrate.click()
      await selfhost.waitFor({ state: 'hidden' })
      assert.deepEqual(await page.evaluate(() => window.selfhostResult), { seed: true, confirmed: true, changedPassword: true })
      console.log('PASS self-host dialog keeps migration actions visible ' + viewport.width + 'x' + viewport.height)
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS AI management UI ' + viewport.width + 'x' + viewport.height)
    }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
