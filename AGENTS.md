# 项目协作规则

- 定位：本仓库包含 uTools 密码管理器、Electron Windows 独立客户端、Edge MV3 扩展和 React Native Android 配套 App；共享同步协议位于 `public/mobile-sync-*.js`。
- 运行：根工程完整开发与测试使用 Node.js 22.22.2+（22.x）或 24.15+（24.x）；手机独立工程要求 22.13+（22.x）或 24.3+（24.x）。以各自 package.json 的 engines 为准；按 `README.md` 和客户端指南运行。结构定位可先读本机 `docs/dev/MODULE_LAYOUT.md`，没有该文件时按源码入口定位。
- 终端：Windows 命令必须使用 `C:\Program Files\PowerShell\7\pwsh.exe`；不得调用 CMD 或 Windows PowerShell 5.1。新增 `.ps1` 使用 UTF-8 with BOM、CRLF。
- 目录：源码与工具在 `src/`、`public/`、`scripts/`、`edge-extension/`、`mobile/`、`windows/`；生成目录 `dist/`、`dist-edge/`、`windows-build/` 和临时验证 `tmp/` 按 `.gitignore` 保持本地；APK、ZIP、Windows 安装包和验收记录放在 `artifacts/`，不提交仓库。
- 文档：共享说明以根目录 README 和 `docs/clients/` 客户端指南为准；`docs/dev/`、`docs/design/` 是被忽略的本地开发与设计资料。
- 安全：不把主密码、WebDAV 凭据、密钥、验证码或真实密码库写入代码、日志、测试样例、文档或提交；测试使用虚构样例，正式签名材料放在仓库外。
- 变更后：根据影响范围运行根工程 `npm run check`、`npm run check:edge`，Windows `npm run test:windows`、`npm run test:ai:ui`、`npm run windows:build`，以及手机 `npm run typecheck`、`npm run lint`、`npm test -- --runInBand` 或 `scripts/build-mobile.ps1`；自动化通过不等于真机、桌面客户端、uTools、Edge 或实际 WebDAV 验收通过。
- 现场：保留用户已有未提交内容；不要 reset、clean、删除或移动文件。清理候选须先在完整收尾报告中列出，等待用户明确确认后再执行。
- 当前下一步：协议 3 同步已通过自动化和本机 Android debug 构建；`artifacts/password-vault-1.1.8-debug-arm64-v8a.apk`（`versionCode=16`）由当前源码构建，但不是现场验收包。Android 16 真机与真实 WebDAV 验收仍按用户要求暂不进行；恢复现场验收前需从当前源码生成新的唯一命名 preview APK，不覆盖历史包，再完成 SQLite/Keystore、生物识别、后台锁定、剪贴板、系统加密文件读写、类型隔离、协议升级、跨端回收、快照恢复和完整双端同步验收。验收通过后再生成仓库外签名的正式 APK。
