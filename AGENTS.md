# 项目协作规则

- 定位：本仓库包含 uTools 密码管理器、Electron Windows 独立客户端、Edge MV3 扩展和 React Native Android 配套 App；共享同步协议位于 `public/mobile-sync-*.js`。
- 运行：根工程使用 Node.js 20.9+；手机工程使用 Node.js 22.11+，按 `README.md`、`MOBILE_APP.md` 和 `EDGE_EXTENSION.md` 的命令运行。
- 终端：Windows 命令必须使用 `C:\Program Files\PowerShell\7\pwsh.exe`；不得调用 CMD 或 Windows PowerShell 5.1。新增 `.ps1` 使用 UTF-8 with BOM、CRLF。
- 目录：源码与工具在 `src/`、`public/`、`scripts/`、`edge-extension/`、`mobile/`、`windows/`；生成目录 `dist/`、`dist-edge/`、`windows-build/` 和临时验证 `tmp/` 按 `.gitignore` 保持本地；APK、ZIP、Windows 安装包和验收记录放在 `artifacts/`，不提交仓库。
- 安全：不把主密码、WebDAV 凭据、密钥、验证码或真实密码库写入代码、日志、测试样例、文档或提交；测试使用虚构样例，正式签名材料放在仓库外。
- 变更后：根据影响范围运行根工程 `npm run check`、`npm run check:edge`，Windows `npm run test:windows`、`npm run test:ai:ui`、`npm run windows:build`，以及手机 `npm run typecheck`、`npm run lint`、`npm test -- --runInBand` 或 `scripts/build-mobile.ps1`；自动化通过不等于真机、桌面客户端、uTools、Edge 或实际 WebDAV 验收通过。
- 现场：保留用户已有未提交内容；不要 reset、clean、删除或移动文件。清理候选须先在完整收尾报告中列出，等待用户明确确认后再执行。
- 当前下一步：在 Android 16 真机安装 `artifacts/password-vault-1.0.5-preview-arm64-v8a.apk`（`versionCode=6`），完成 SQLite/Keystore、生物识别、后台锁定、剪贴板和完整双端业务同步验收；通过后再生成仓库外签名的正式 APK。
