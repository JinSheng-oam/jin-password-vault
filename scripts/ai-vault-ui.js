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
  const browser = await chromium.launch({ headless: true })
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
          const importer = new window.AiImport({ existingAccounts: [{ id: 'account/card', title: 'Card', username: 'fictional-number', templateType: 'card' }] })
          const decision = importer.buildDraft({ accounts: [{ title: 'Card', username: 'fictional-number' }] }).accountDecisions[0].action
          let passwordReads = 0
          const existingLogin = { id: 'account/login', title: 'Old title', username: ' user@example.invalid ', link: 'https://old.invalid/login', getPassword: () => { passwordReads++; return ' exact secret ' } }
          const credentialImporter = new window.AiImport({ existingAccounts: [existingLogin] })
          const credentialMatch = credentialImporter.buildDraft({ accounts: [{ title: 'New title', username: 'USER@example.invalid', password: ' exact secret ', link: 'https://new.invalid/' }] }).accountDecisions[0]
          const mismatchedPassword = credentialImporter.buildDraft({ accounts: [{ title: 'Different', username: 'USER@example.invalid', password: 'other secret', link: 'https://different.invalid/' }] }).accountDecisions[0]
          const repeatedRows = new window.AiImport({ existingAccounts: [] }).buildDraft({ accounts: [
            { title: 'First', username: ' user@example.invalid ', password: 'same secret' },
            { title: 'Second', username: 'USER@example.invalid', password: 'same secret' }
          ] }).accountDecisions
          const skippedRowsAfterSelectAll = new window.AiImport({ existingAccounts: [] })
          skippedRowsAfterSelectAll.state.accountDecisions = repeatedRows.map(item => ({ ...item, selected: false }))
          skippedRowsAfterSelectAll.setState = update => {
            const next = typeof update === 'function' ? update(skippedRowsAfterSelectAll.state, skippedRowsAfterSelectAll.props) : update
            skippedRowsAfterSelectAll.state = { ...skippedRowsAfterSelectAll.state, ...next }
          }
          skippedRowsAfterSelectAll.handleSelectAllDraft()
          const manuallySelectedDuplicate = new window.AiImport({ existingAccounts: [] })
          manuallySelectedDuplicate.state.accountDecisions = repeatedRows
          manuallySelectedDuplicate.setState = update => {
            const next = typeof update === 'function' ? update(manuallySelectedDuplicate.state, manuallySelectedDuplicate.props) : update
            manuallySelectedDuplicate.state = { ...manuallySelectedDuplicate.state, ...next }
          }
          manuallySelectedDuplicate.handleDecisionSelect(1, true)
          importer.state.sourceType = 'browser_password'
          importer.state.browserCredentials = [{ source_id: 'browser-1', username: ' user ', password: ' secret ', link: 'https://fixture.invalid/' }]
          const merged = importer.mergeBrowserCredentials({ accounts: [{ source_id: 'browser-1', username: 'AI-modified', password: 'AI-value', link: 'https://wrong.invalid/' }] }).accounts[0]
          let rejectsUnknown = false
          try { importer.mergeBrowserCredentials({ accounts: [{ source_id: 'unknown' }] }) } catch (_) { rejectsUnknown = true }
          return {
            decision,
            credentialMatch: { action: credentialMatch.action, targetId: credentialMatch.targetId, reason: credentialMatch.duplicateReason },
            mismatchedPassword: mismatchedPassword.action,
            repeatedRows: repeatedRows.map(item => ({ action: item.action, selected: item.selected })),
            selectAllRows: skippedRowsAfterSelectAll.state.accountDecisions.map(item => ({ action: item.action, selected: item.selected })),
            manualSelectDuplicate: {
              action: manuallySelectedDuplicate.state.accountDecisions[1].action,
              selected: manuallySelectedDuplicate.state.accountDecisions[1].selected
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
            return { modal: rect('.ant-modal-content'), footer: rect('.ant-modal-footer'), compose: rect('.ai-vault-compose-box'), wrapOverflow: wrap.scrollHeight - wrap.clientHeight }
          })
          assert.ok(layout.modal.top >= 0 && layout.modal.bottom <= size.height + 1, JSON.stringify(layout))
          assert.ok(layout.modal.left >= 0 && layout.modal.right <= size.width + 1, JSON.stringify(layout))
          assert.ok(layout.compose.bottom <= layout.footer.top + 1, JSON.stringify(layout))
          assert.ok(layout.footer.bottom <= size.height + 1 && layout.wrapOverflow <= 1, JSON.stringify(layout))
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
        return { modal: rect('.ant-modal-content'), footer: rect('.ant-modal-footer'), pageWidth: document.documentElement.scrollWidth, width: innerWidth, height: innerHeight }
      })
      assert.ok(boxes.modal.top >= 0 && boxes.modal.bottom <= boxes.height + 1, JSON.stringify(boxes))
      assert.ok(boxes.footer.bottom <= boxes.height + 1, JSON.stringify(boxes))
      assert.ok(boxes.pageWidth <= boxes.width, JSON.stringify(boxes))
      await page.getByRole('button', { name: /应用所选调整/ }).click()
      assert.equal(await page.evaluate(() => window.appliedCount), 1)
      assert.equal(await page.evaluate(() => window.appliedArgs.passwords['account/work']), 'local-generated-password')
      assert.ok(!(await page.evaluate(() => JSON.stringify(window.sentArgs))).includes('local-generated-password'))
      await page.getByRole('button', { name: '撤销最近一批' }).click()
      assert.equal(await page.evaluate(() => window.undoCount), 1)
      await page.getByRole('button', { name: 'Close' }).click()
      await page.evaluate(() => {
        localStorage.setItem('aiImport.apiMode', 'responses')
        localStorage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['test-model'] }))
        window.workspaceCloseCount = 0
        const analyze = window.services.aiVault.analyze
        window.services.aiVault.analyze = args => new Promise(resolve => { window.releaseWorkspaceAi = async () => resolve(await analyze(args)) })
        window.services.aiVault.close = () => { window.workspaceCloseCount++ }
        window.mountAiWorkspace()
      })
      const source = page.getByPlaceholder('粘贴登录信息、服务器配置、账号资料、邮件内容、备忘等文本')
      await source.fill('虚构账号导入草稿')
      await page.screenshot({ path: path.join(out, 'workspace-import-' + viewport.width + 'x' + viewport.height + '.png'), animations: 'disabled' })
      await page.getByText('管理密码库', { exact: true }).click()
      assert.equal(await page.getByRole('dialog').count(), 1)
      await page.getByRole('textbox', { name: '管理指令' }).fill('整理虚构账号说明')
      await page.getByRole('button', { name: /发\s*送/ }).click()
      await page.getByRole('status').filter({ hasText: '正在生成调整草案' }).waitFor()
      assert.equal(await page.getByRole('radio', { name: '导入账号', exact: true }).isDisabled(), true)
      await page.evaluate(() => window.releaseWorkspaceAi())
      await page.getByText('已生成草案，请预览后确认。', { exact: true }).waitFor()
      await page.getByRole('textbox', { name: '管理指令' }).fill('待发送的追问')
      await page.getByText('导入账号', { exact: true }).click()
      assert.equal(await source.inputValue(), '虚构账号导入草稿')
      assert.equal(await page.getByRole('button', { name: '开始分析' }).isVisible(), true)
      await page.getByRole('combobox', { name: 'AI 模型', exact: true }).fill('shared-test-model')
      await page.getByText('管理密码库', { exact: true }).click()
      assert.equal(await page.getByRole('textbox', { name: '管理指令' }).inputValue(), '待发送的追问')
      assert.equal(await page.getByText('调整预览（2）', { exact: true }).isVisible(), true)
      assert.equal(await page.locator('.ai-vault-model-tag').innerText(), 'shared-test-model')
      assert.equal(await page.evaluate(() => window.workspaceCloseCount), 0)
      const managerBox = await page.locator('.ai-workspace-manager').boundingBox()
      assert.ok(managerBox.y >= 0 && managerBox.y + managerBox.height <= viewport.height + 1)
      const footerBox = await page.getByRole('button', { name: /应用所选调整/ }).boundingBox()
      const composeBox = await page.locator('.ai-vault-compose-box').boundingBox()
      assert.ok(composeBox.y + composeBox.height <= footerBox.y + 1)
      await page.screenshot({ path: path.join(out, 'workspace-' + viewport.width + 'x' + viewport.height + '.png'), animations: 'disabled' })
      await page.getByRole('button', { name: 'Close', exact: true }).click()
      assert.equal(await page.evaluate(() => window.workspaceCloseCount), 1)
      console.log('PASS unified AI import/management preserves drafts and gates pending work ' + viewport.width + 'x' + viewport.height)
      if (viewport.width === 800) {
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
          const account = { _id: 'account/fixture', _rev: '1', title: 'before', tags: [] }
          const form = new window.AccountForm({ data: account, keyIV: {}, decryptAccountDic: { [account._id]: {} }, onUpdate: () => false })
          form.setState = update => Object.assign(form.state, update)
          window.services.encryptValue = (key, value) => value
          form.handleInputChang('title')({ target: { value: 'unsaved' } })
          form.flushPendingChanges()
          const retained = form.pendingFieldValues.title
          form.props.onUpdate = () => true
          form.flushPendingChanges()
          const cleared = form.pendingFieldValues === null
          window.utools.db.get = originalGet; window.services.vaultDb = originalDb
          return { merged, mergedDoc, blocked, after: stored.title, retained, cleared }
        })
        assert.equal(save.merged, true)
        assert.equal(save.mergedDoc.title, 'local')
        assert.equal(save.mergedDoc.remark, 'remote')
        assert.equal(save.blocked, false)
        assert.equal(save.after, 'other')
        assert.equal(save.retained, 'unsaved')
        assert.equal(save.cleared, true)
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
          storage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['wrong-api-model'] }))
          const importer = sync(new window.AiImport({ open: true }))
          const importIgnoredLegacyCache = importer.readCachedModels().models.length === 0
          window.services.checkLocalCli = async () => ({ ok: true, models: ['fixture-b'], defaultModel: 'fixture-b' })
          await importer.handleFetchModels()
          const importModel = importer.state.model
          const importOptions = importer.state.modelOptions
          const nativeTimeout = window.setTimeout
          let timeoutState
          try {
            window.setTimeout = (callback, ms, ...args) => nativeTimeout(callback, ms === 25000 ? 5 : ms, ...args)
            window.services.checkLocalCli = () => new Promise(() => {})
            await importer.handleFetchModels(true)
            timeoutState = { loading: importer.state.modelListLoading, error: importer.state.errorMessage }
          } finally { window.setTimeout = nativeTimeout }
          window.services.checkLocalCli = async () => ({ ok: true, models: ['fixture-retry'] })
          await importer.handleFetchModels()
          const retryModel = importer.state.model
          let release
          window.services.checkLocalCli = () => new Promise(resolve => { release = resolve })
          const pending = importer.handleFetchModels()
          importer.handleBaseUrlChange({ target: { value: 'https://fixture.example/v1' } })
          await pending
          release({ ok: true, models: ['stale-model'] })
          await Promise.resolve()
          return { ignoredLegacyCache, importIgnoredLegacyCache, refreshed, failure, apiCalls, importModel, importOptions, timeoutState, retryModel, staleIgnored: !importer.state.modelOptions.includes('stale-model'), loading: importer.state.modelListLoading }
        })
        assert.equal(cliModels.ignoredLegacyCache, true)
        assert.equal(cliModels.importIgnoredLegacyCache, true)
        assert.deepEqual(cliModels.refreshed, { models: ['fixture-a', 'fixture-b'], model: 'fixture-b', source: 'cli_codex' })
        assert.deepEqual(cliModels.failure, { success: false, message: 'fixture CLI unavailable' })
        assert.equal(cliModels.apiCalls, 0)
        assert.equal(cliModels.importModel, 'fixture-b')
        assert.deepEqual(cliModels.importOptions, ['fixture-b'])
        assert.equal(cliModels.timeoutState.loading, false)
        assert.match(cliModels.timeoutState.error, /超时/)
        assert.equal(cliModels.retryModel, 'fixture-retry')
        assert.equal(cliModels.staleIgnored, true)
        assert.equal(cliModels.loading, false)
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
          const importer = sync(new window.AiImport({ open: true }))
          storage.setItem('aiImport.modelsCache', JSON.stringify({ models: ['codex-only'], source: 'cli_codex' }))
          const remove = window.services.removeSecureSetting
          window.services.removeSecureSetting = () => { throw new Error('fictional storage unavailable') }
          settings.state.aiTesting = true; settings.handleClearAiApiKey()
          window.services.removeSecureSetting = remove
          return { isolated, savedWithoutKeyStorage, manual: settings.state.aiModel, models: settings.state.aiModels, importerIsolated: importer.readCachedModels('cli_agy').models.length === 0, busy: settings.state.aiModelLoading || settings.state.aiTesting }
        })
        assert.equal(agyCompatibility.isolated, true)
        assert.equal(agyCompatibility.savedWithoutKeyStorage, true)
        assert.equal(agyCompatibility.manual, 'manual-agy-model')
        assert.deepEqual(agyCompatibility.models, [])
        assert.equal(agyCompatibility.importerIsolated, true)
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
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS AI management UI ' + viewport.width + 'x' + viewport.height)
    }
  } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
