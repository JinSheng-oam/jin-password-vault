# 墨匣 Android App

React Native 0.87.1 + TypeScript，仅正式支持 Android（API 24+）；iOS 暂未立项支持。Android 原生模块负责密钥派生、AES-GCM、Keystore、生物识别、加密 SQLite 和 WebDAV 请求。

安装、同步行为、Node.js 版本与 PowerShell 7 构建说明见 [MOBILE_APP.md](../docs/clients/MOBILE_APP.md)。

```powershell
npm ci
npm run typecheck
npm run lint
npm test -- --runInBand
```

共享协议位于 `../public/mobile-sync-core.js`，WebDAV 和自建服务器传输层分别位于 `../public/mobile-sync-transport.js` 和 `../public/selfhost-sync.js`。连接和迁移见[自建服务器指南](../docs/clients/SELFHOST.md#开通和连接)。
