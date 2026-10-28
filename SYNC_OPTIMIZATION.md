# 四端同步优化记录

2026-10-28。本轮对应“依次优化所有”：先调度和可靠性，再恢复与冲突，最后设备、协议与大库维护。用户已明确现场验收暂不进行；自动化、构建及交付候选与现场使用分开记录。

## 已落实的改动

| 原不足 | 本轮实现 | 主要位置 |
| --- | --- | --- |
| 远端变化到达不及时 | Windows/Edge 解锁期间共享周期调度；窗口激活、网络恢复触发检查；Edge 保留既有每分钟浏览器闹钟。Android 使用网络回调，后台仍立即锁定 | [调度](public/mobile-sync-runtime.js)、[独立库](edge-extension/src/standalone-vault.js)、[手机](mobile/src/vault.ts) |
| 重试及错误提示不一致 | 网络/服务器/锁占用指数退避并增加随机延迟；认证、证书、完整性、格式和代次错误停止自动重试并给出动作。遵守有界的 Retry-After；同步时产生新修改会尽快再上传 | [错误与调度](public/mobile-sync-runtime.js)、[WebDAV](public/mobile-sync-transport.js) |
| 回收不能跨端使用 | 协议 2 将完整原条目作为加密回收记录同步；恢复遵守因果版本、原 ID、分组和冲突检查；永久删除同步为回收记录的删除标记。Windows 原回收站同时展示共享记录 | [记录规则](public/mobile-sync-core.js)、[恢复规则](public/mobile-sync-maintenance.js) |
| 误操作后缺少统一恢复 | 修改/合并前自动保存加密本机快照，最多 12 份、约 8 MiB；大库优先保存本次受影响记录。支持分页预览、明确选择后恢复，不覆盖未选记录；uTools 快照单独加密，不在本地状态文件留下快照明文 | [共享维护](public/mobile-sync-maintenance.js)、[uTools](public/mobile-sync.js)、[共享界面](src/SyncManagement.js)、[手机界面](mobile/src/screens/SyncManagement.tsx) |
| 冲突选择较粗糙 | Windows/Edge 增加“另存此版本，保留另一版”；展示差异字段名称，密码/TOTP 继续隐藏。协议 2 仅对同一基础版本、互不冲突的字段自动合并，保留来源以保证三端合并收敛；用户名、密码、历史、TOTP、网址与类型视为一组 | [合并核心](public/mobile-sync-core.js)、[Windows](windows/ui/Settings.jsx)、[Edge](edge-extension/src/WebdavDialog.js) |
| 设备及旧版本管理不足 | 协议 2 同步设备名称、最近活动和退役标记；明确最低写入格式。原协议默认保留，通过管理入口主动升级；旧客户端拒绝协议 2，不会误写新记录 | [协议](public/mobile-sync-core.js)、[设备规则](public/mobile-sync-maintenance.js)、[Android 认证头](mobile/android/app/src/main/java/com/passwordvault/VaultCrypto.kt) |
| 整库传输和历史增长 | 条件 GET/304 复用同一连接的远端密文缓存；失败/换连接后重新读取。展示实际 UTF-8 状态体积、删除标记及记录数；上传前限制 32 MiB。压缩只通过备份后的新代次进行，不按时间随意清除删除标记 | [传输](public/mobile-sync-transport.js)、[统计/检查点](public/mobile-sync-maintenance.js) |
| 主密码/代次维护复杂 | 维护保留最新备份校验、暂停同步和新空目录流程；重加密账号、TOTP、历史、跨端回收、快照及字段合并来源，AI 历史随新代次迁移。手机遇到代次变化停止重试并提供重新连接入口 | [维护实现](edge-extension/src/standalone-vault.js)、[向导](windows/ui/PasswordMaintenance.jsx)、[手机](mobile/src/Main.tsx) |

同时修复两处实现问题：Windows 会话密钥改为仅存进程内存，旧 `session.json` 的会话字段在新版本启动时退役；Android Gradle 显式追踪仓库外层的共享 JS，防止共享同步代码已更新而 APK 复用旧 Bundle。uTools 改主密码时同步迁移快照和共享回收，原同步状态纳入迁移日志，失败时与账号、主密码一起回滚。

## 升级和使用

1. 先更新全部客户端：uTools/Windows 2.1.0、Edge 1.3.0、Android 1.1.0 preview（versionCode 8）。更新整个插件/扩展目录或安装包，不能只刷新旧页面。
2. 使用旧协议完成一次同步，处理待上传与冲突，再导出最新加密备份。进入设置的“同步与恢复管理”，明确确认升级协议 2。
3. 同步地址仍使用 `utpm-sync-v1/vault.json`，格式由加密认证头的协议版本区分。升级不会自动更换主密码、同步目录或删除旧数据；其余新客户端在同步时接受同库同代次的协议升级。
4. 协议 1 仍可使用新调度、重试、本机快照和备份入口；跨端回收、设备记录及字段自动合并需要协议 2。升级前的删除不会自动变成共享回收记录，Windows 已有本机回收记录仍保留。
5. 选择快照先预览，再明确选择条目。恢复写入新的因果版本；当前已有修改保留为恢复前快照，其他记录不动。快照仅在本机，不能替代离线加密文件备份。

uTools、Windows 和 Edge 管理入口可导出/预检同步格式的加密备份及快照。uTools 遇到包含 Windows 旧本机回收记录的文件会拒绝导入，请先在 Windows 恢复后同步；不会忽略旧回收内容再声称完整恢复。Android 保留既有加密文件备份封装，不承诺四端任意备份文件直接互导。

## 维护和容量

- 改主密码前先同步并校验完整最新备份；完成后使用新密码解锁，在新空 WebDAV 目录启用同步，让其他设备保留各自待上传修改后重新连接。旧目录和备份保留，不能直接覆盖旧云端。
- 新代次重新建立因果时钟并移除旧删除标记，保留当前条目和共享回收。旧离线代次不能合并进新代次，避免已删除记录复活。
- 单次快照超过 8 MiB 且无法按受影响记录缩小时会拒绝应用，需分批操作或先保留完整加密备份再重新连接。主密码维护已验证完整备份时可保留已有快照而不强行复制超限整库；不会绕过备份校验。
- WebDAV 锁采用服务器实际授予的租约，临近过期先刷新；有效期不足时拒绝写入。继续保留强 ETag、条件写入和锁令牌检查。
- 设备“退役”只管理显示记录，不能撤销已经持有的密钥和 WebDAV 凭据。设备遗失应轮换服务凭据、主密码与代次并重新配对；旧设备已保存的明文或旧备份不能远程收回。
- 本轮保留整库同步协议，先减少无变化传输并提供容量证据。没有加入增量网络日志、服务端推送或独立账号服务器；是否引入需要按实际库体积和延迟另作协议升级。

## 验证记录

| 检查 | 最终结果 | 证据 |
| --- | --- | --- |
| 根工程 | lint、63 项测试、构建、插件校验通过 | [日志](artifacts/sync-optimization/root-check.log) |
| Windows | 14 项数据/迁移/会话测试、构建与 NSIS 打包通过 | [测试](artifacts/sync-optimization/windows-check.log)、[打包](artifacts/sync-optimization/windows-package-final.log) |
| Edge | 17 项测试、构建校验、加载扩展 E2E 与模拟 WebDAV E2E 通过；覆盖服务失败后的重试状态 | [日志](artifacts/sync-optimization/edge-check.log) |
| 手机 | TypeScript、lint、32 项 Jest、preview 编译及 13 项原生测试通过 | [JS](artifacts/sync-optimization/mobile-check.log)、[原生](artifacts/sync-optimization/mobile-build.log) |
| 界面 | AI 工作区 800×600、683×358、360×600；同步界面夹具的快照预览、显式选择与确认恢复通过 | [AI](artifacts/sync-optimization/ai-ui.log)、[同步管理](artifacts/sync-optimization/sync-ui.log)、[管理截图](artifacts/qa/mobile-sync/management-360.png) |
| 旧格式保护 | 实际 2.0.3 基线解析器接受协议 1、拒绝协议 2；当前解析器接受两者 | [记录](artifacts/sync-optimization/legacy-compatibility.json) |
| 交付一致性 | ZIP 入口与构建文件一致；Windows ASAR 与构建一致；APK Bundle 与本轮 Metro 输出一致，APK 签名通过；8 个共享/preload 文件通过 Node 16 语法检查 | [核验与哈希](artifacts/sync-optimization/verification.json) |

合计 **139 项自动化测试**，另有界面和浏览器扩展端到端检查。首次回归发现的浏览器定时器接收者错误已修复；AI 测试按当前主题范围及宿主搜索入口修正，离线断言按新的服务错误分类更新。最终上述检查均已通过。

## 本轮交付候选

| 客户端 | 文件与状态 |
| --- | --- |
| uTools 2.1.0 | [完整插件 ZIP](artifacts/utools-password-manager-v2.1.0-sync.zip)，解压加载 plugin.json，非 UPXS |
| Windows 2.1.0 x64 | [安装包](artifacts/windows/sync-optimization-20261028-final/密码助手%20Setup%202.1.0.exe)，Authenticode：NotSigned |
| Edge 1.3.0 | [完整扩展 ZIP](artifacts/utools-password-manager-edge-v1.3.0.zip)，在原扩展目录更新后重新加载以保留配置 |
| Android 1.1.0 preview | [arm64 APK](artifacts/password-vault-1.1.0-preview-arm64-v8a.apk)，versionCode 8，非正式签名发布包 |

Windows 交付使用名称带 `-final` 的目录；中间目录、旧版本和测试产物均保留。

现场验收仍按用户要求暂不进行。本轮不读取真实密码库、主密码、API Key 或 WebDAV 凭据，不提交、推送、发布商店或清理旧产物。
