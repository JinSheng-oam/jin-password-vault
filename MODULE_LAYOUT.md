# Module 导航

入口负责组装，各端内部 Implementation 按职责组织。前端通过各自的桥接 Interface 调用本地能力；共享密码库格式和同步协议集中维护。

| 范围 | 入口与组合 | Implementation |
| --- | --- | --- |
| uTools 设置 | `src/Reset.js` | `src/settings/`：安全、双端同步与备份、AI、外观、系统；各自持有草稿和操作状态，切换页签保留草稿 |
| uTools 本地能力 | `public/preload.js` | `public/preload/`：加密、迁移、会话、备份、扩展操作、AI 导入、浏览器导入、网络、TOTP、诊断等 |
| Windows 页面 | `windows/renderer.jsx` → `windows/VaultWorkspace.jsx` | `windows/ui/`：门禁、设置、账号列表、详情、分组、标签等；`windows/vault/`：分组与标签计算 |
| Windows 主进程 | `windows/main.js` | `windows/main/`：文件读写、安全存储 Adapter、AI 会话、剪贴板和桌面窗口行为 |
| Edge 页面 | `edge-extension/src/VaultApp.js` | `edge-extension/src/ui/`：Popup、完整窗口、门禁、顶部导航、账号匹配列表、捕获提示、账号详情与编辑、生成器及导入预览 |
| Edge 后台 | `edge-extension/src/service-worker.js` | `edge-extension/src/background/`：运行会话、临时状态、网页校验、快照、填充、捕获、路由和浏览器操作 |
| Android React Native | `mobile/App.tsx` → `mobile/src/Main.tsx` | `mobile/src/screens/`：账号与分组编辑、分组选择、密码生成、备份恢复、冲突处理；共享样式在 `mobile/src/ui/appStyles.ts` |
| Android 系统填充 | `VaultFillActivity.kt` | `VaultFillView.kt`：展示与用户确认；`VaultFillMatching.kt`：账号摘要和匹配计算 |

## 需要保持的约束

- `public/preload/*.js` 保持可读 CommonJS，由 Webpack 原样复制到 `dist/preload/`；构建校验逐文件比较源文件和产物哈希。
- `public/preload/cli-runtime.js` 统一处理 CLI 安装定位、进程启动、超时和错误分类；`cli-ai.js` 按实际帮助信息选择调用参数。这两处同时供 uTools 和 Windows AI 使用。
- preload 中的运行时 Module 通过工厂接受依赖。`getDb`、`getSync` 和 `getAiVault` 延迟获取已组装的实例，保持初始化顺序，避免循环加载。
- Windows 的 IPC 来源校验和操作白名单仍在主进程入口；安全存储降级策略、剪贴板延迟清除及锁定回调由对应 Module 维护。
- Windows `standaloneSession` 只允许存在内存，不得落入 `session.json`；浏览器宿主的会话 Adapter 与 Windows 文件 Adapter 的持久化语义不同。
- Edge 各后台 Module 共用同一密码库实例和临时状态串行队列。填充来源、当前网页和表单校验随填充流程集中维护。
- Android 填充认证、密钥、会话代次、过期检查、生命周期清理和最终 Dataset 返回仍归 Activity；展示 Module 不接收解密密钥。
- 四个 Less 入口只组织 `*-styles/` 中的文件，顺序保持为基础、布局、弹窗、主题覆盖。不要随意重排导入。
- Windows 与 Edge 独立模式共用 `edge-extension/src/standalone-vault.js`，Android 使用 `mobile/src/vault.ts`；共享协议和 WebDAV 写入保护位于 `public/mobile-sync-*.js`，修改时需覆盖所有调用端。
- `public/mobile-sync-runtime.js` 统一调度、退避和错误动作；`mobile-sync-maintenance.js` 统一快照、选择性恢复、设备、回收与代次检查点。协议 2 的业务记录、设备和共享回收由 `mobile-sync-core.js` 维护；界面不可自行裁剪删除标记。

## 验证

本轮共享策略位于 `public/entry-policy.js`（登录类型白名单）、`public/entry-tags.js`（独立标签与旧格式读取）、`public/password-health.js`（三端统一强度规则，保留 zxcvbn 字典检查）及 `public/totp-web.js`（独立库短期验证码）。CLI 脱敏诊断在 `public/preload/cli-diagnostics.js`，没有环境变量或凭据导出接口。

uTools 设置与共享 AI 导入界面使用 `src/aiModelCache.js` 隔离 agy/Codex/API 模型来源；CLI 预设不内置模型列表，无模型目录的旧 agy 保留手动输入。非 CLI 的 Key 写入安全存储，保存 CLI 设置不触发无关的 Key 写入。

Windows 新入口位于 `windows/ui/VaultTools.jsx`、`ImportWorkspace.jsx`、`PairingPanel.jsx`、`PasswordMaintenance.jsx`；导入分析调用共享契约 `public/preload/ai-import.js`。跨 Windows/Edge 的文件恢复界面在 `src/ClientBackupActions.js`。账号删除、完整回收、备份验证与主密码重加密必须通过独立库串行队列一次落盘，不能在界面先写回收摘要再删除。

Android 系统文件读写由 `VaultModule.kt` 的 SAF Intent 与活动结果回调承担；离开主 App 仍锁定。控制器恢复合并本机状态，文件选择后只在 JS 保留加密文本，重新解锁后继续。

- uTools：`npm run check`
- Edge：`npm run check:edge`
- Windows：`npm run test:windows`、`npm run windows:build`
- 设置及 AI 交互：`npm run test:ai:ui`
- Android：手机目录运行 `npm run typecheck`、`npm run lint`、`npm test -- --runInBand`；根目录通过 PowerShell 7 执行 `scripts/build-mobile.ps1`

自动化和构建通过仍需与真实 uTools、Windows、Edge、Android 设备及实际 WebDAV 验收分别记录。

Edge 端到端脚本默认使用 Playwright Chromium；也可以通过 `UTPM_TEST_BROWSER_EXECUTABLE` 指定本机浏览器可执行文件。测试创建独立配置目录并使用模拟 WebDAV，不使用日常浏览器的登录状态，也不能替代实际服务验收。
