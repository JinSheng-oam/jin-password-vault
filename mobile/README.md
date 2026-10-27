# 密码库 Android App

React Native 0.87.1 + TypeScript，Android API 24+。Android 原生模块负责密钥派生、AES-GCM、Keystore、生物识别、加密 SQLite 和 WebDAV 请求。

安装、同步行为、Node.js 版本与 PowerShell 7 构建说明见 [MOBILE_APP.md](../MOBILE_APP.md)，源码职责见 [Module 导航](../MODULE_LAYOUT.md)。

```powershell
npm ci
npm run typecheck
npm run lint
npm test -- --runInBand
```

共享协议位于 ../public/mobile-sync-core.js 和 ../public/mobile-sync-transport.js。Android 首次连接只连接已初始化的密码库；库可由 uTools、Windows 独立客户端或 Edge 独立模式创建。
