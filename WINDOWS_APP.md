# Windows 独立桌面客户端

Windows 客户端无需 uTools，可在本机创建加密密码库，也可以直接连接或创建 WebDAV 同步库。同步协议兼容 uTools 插件、Android 配套 App 和 Edge 扩展的独立模式。网页表单识别与填充仍由 Edge 扩展完成。

## 开发与打包

根工程需要 Node.js 20.9 或更高版本；当前 Windows 客户端使用 Electron。安装依赖后执行：

```powershell
npm run windows:build
npm run windows:start
npm run windows:package
```

`windows:package` 生成 Windows x64 用户级 NSIS 安装程序到 `artifacts/windows/`。该目录与 `windows-build/` 均为本地构建产物，不提交仓库。当前工作区遵循 AGENTS.md：终端命令使用 PowerShell 7；新增 PowerShell 脚本使用 UTF-8 BOM 和 CRLF。

## 首次使用

- **本机密码库：**设置至少 8 个字符的主密码。数据保存在用户数据目录，主密码不落盘。忘记主密码无法恢复。
- **WebDAV：**可连接已有 `utpm-sync-v1/vault.json` 密码库，或在空目录新建。已有密码库不会被覆盖；只接受 HTTPS，HTTP 需要显式允许且仅限可信局域网。
- **uTools 迁移：**先创建或解锁 Windows 密码库，再选择 uTools 导出的 JSON 备份并输入原开门密码。迁移在本机解密并重新加密，仅允许导入到尚未录入账号的密码库；源文件不会修改。
- **加密备份：**备份使用同步协议密文格式。恢复要求当前密码库与备份具有相同的密码库标识和同步代次。
- **AI 管理：**可用自然语言整理当前选中账号、分组或整个密码库；草案须经预览确认后才写入。AI 请求只包含账号标识、分组标识/名称/层级及账号标题、用户名、网址、备注，不含密码、TOTP 或密码历史。

## Windows 能力与安全边界

- 关闭主窗口会隐藏到托盘；托盘可以显示窗口、锁定密码库或退出程序。
- 开机启动默认关闭。全局快捷键默认 `Ctrl+Shift+Space`，设置中可更改；快捷键被占用时保留原值并提示错误。
- 快速选择器仅显示账号并提供“复制用户名”和“复制密码”，不会模拟按键、自动粘贴或提交。若剪贴板仍保留本次复制内容，30 秒后清理。
- AI 管理可使用 Responses API、Chat Completions 或本机 Codex CLI。Codex CLI 模式要求本机已安装、登录并可从 PATH 调用 `codex`，同时需要 PowerShell 7；模型列表从 CLI 的 `app-server` 实际读取。请求在独立临时目录中以只读沙箱、临时会话运行，超时会终止 CLI 进程树并清理临时文件。此模式使用 Codex CLI 自身的账户和服务配置，不读取 Windows 客户端保存的 API Key。API 模式的 Key 在 Windows 安全存储可用时由当前 Windows 用户加密保存，否则仅保留在本次应用进程内；对话历史单独按当前密码库密钥加密保存，不参与 WebDAV 同步。
- Windows DPAPI 安全存储可用时，密码库文件和 WebDAV 凭据额外使用当前 Windows 用户加密。不可用时密码库仍使用主密码加密，WebDAV 密码只保留在当前进程内存，下次启动需重新输入。
- WebDAV 独占锁兼容模式由共享同步核心处理，但 Windows 设置页目前不显示该模式提示；使用此模式时需确认所有客户端均支持，并按服务要求串行上传。
- Chromium 会话、网页缓存和 GPU 缓存单独保存在 `%LOCALAPPDATA%\密码助手\SessionData`；若该位置不可写，启动时依次尝试用户数据子目录和系统临时目录。此缓存目录不保存密码库数据。
- 5 分钟无交互自动锁定；锁定 Windows 会话时立即锁定。离开应用前也可从托盘或侧栏手动锁定。
- 主窗口使用上下文隔离、禁用 Node 集成和 sandbox preload。外部链接仅允许通过系统浏览器打开 HTTP/HTTPS 地址。

## 检查与验收

- `npm run test:windows`：本机建库、加密落盘、uTools 字段迁移、重启解锁及 WebDAV 凭据适配器。
- `npm run test:ai:ui`：AI 管理对话、调整预览和撤销的窗口尺寸回归。
- `npm run windows:build`：分别编译 Electron 主进程和 React renderer。
- 安装包和桌面系统验收仍需在 Windows 10/11 手动完成；自动化通过不代表托盘、开机启动、快捷键、DPAPI、升级卸载或实际 WebDAV 服务已验收。
