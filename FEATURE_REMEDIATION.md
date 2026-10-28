# 四端功能整改记录

本记录保留 2026-10-27 的整改及当时产物；后续版本和同步能力以 [同步优化记录](SYNC_OPTIMIZATION.md) 为准。

范围：[功能对照](FOUR_CLIENT_FEATURE_COMPARISON.md)第 4–6 节。2026-10-27，当前工作区包含此前未提交内容，均予保留。

**19 项代码整改已落地；四端现场验收尚未完成。** 自动化、构建和安装包核验不等于真实宿主、覆盖升级或真机验收。没有读取真实密码库、主密码、WebDAV 凭据或 API Key，测试均使用虚构数据。

2026-10-27 收尾安排：用户明确“暂时不用验收”。本轮按代码整改、已有自动化记录和交付候选完成收尾；以下现场项目保留待办，不记为已通过，后续按用户安排再进行。

| 项目 | 落实内容 | 主要源码 |
| --- | --- | --- |
| P0-1 类型隔离 | 缺少类型的旧记录视为登录；显式未知、空类型、卡片、便签不进入 AI/登录填充；导入查重不覆盖非登录记录。四端显示类型并保留未知字段 | [策略](public/entry-policy.js)、[AI](public/ai-vault.js)、[网页](edge-extension/src/matching.js)、[Android](mobile/android/app/src/main/java/com/passwordvault/VaultFillActivity.kt) |
| P0-2 加密完整回收 | 原条目与同步删除标记一次落盘；恢复原 ID、分组、类型、收藏、TOTP、历史和未知字段，冲突/已有条目不覆盖。回收按库隔离并进入加密备份 | [独立库](edge-extension/src/standalone-vault.js)、[界面](windows/VaultWorkspace.jsx) |
| P0-3 自动超时保护 | 超时、关闭界面、系统锁屏、重启均只锁定；旧 logout 偏好迁为 lock。手动清库需明确确认、无待上传/冲突及完全匹配的最新加密备份；失败不报成功 | [会话/清库](edge-extension/src/standalone-vault.js)、[启动](edge-extension/src/background/runtime.js)、[手动操作](src/ClientBackupActions.js) |
| P0-4 安全 Key | uTools 改用 dbCryptoStorage，迁移/写入后读回校验，失败保留旧值；不进入普通导出。CLI 保存不要求 Key 存储；清除或切换配置使旧请求失效 | [安全存储](public/preload/settings.js)、[设置](src/settings/AiSettings.js) |
| Windows TOTP、历史 | 配置、生成/复制验证码；历史默认遮罩，可查看/复制最近 10 项。常规改密保留 10 项，既有迁移/回收不截断。扩展只取得验证码，不取得密钥 | [验证码](src/OneTimeCode.js)、[工具](windows/ui/VaultTools.jsx)、[编辑](windows/ui/AccountEditor.jsx) |
| Windows 生成器、健康 | 独立生成器 8–128 位及字符选项；弱/重复/空密码本机检查，不要求 AI，不宣称联网泄露检测 | [工具](windows/ui/VaultTools.jsx) |
| Windows CSV、统一 AI 导入 | CSV 预览、选择分组、确认后原子提交；复用文字/文件/CSV/外部 JSON 导入与管理工作区。浏览器凭据按本机 ID 回填，未知/重复/缺失记录拒绝；过期/库变化拒绝。uTools 空分组导入和凭据首尾空格同时修复 | [Windows](windows/ui/ImportWorkspace.jsx)、[共享界面](src/AIImportDialog.js)、[分析契约](windows/main/import-ai.js) |
| Edge 加密恢复 | 独立模式增加文件恢复入口，先验证格式、同库/代次、认证，再合并；旧备份不覆盖待上传修改，备份含本机完整回收记录 | [入口](edge-extension/src/WebdavDialog.js)、[操作](src/ClientBackupActions.js) |
| Android 文件备份 | SAF 文件保存/选择器读写加密 JSON，64 MB 上限，取消不改库；剪贴板保留备用。文件选择导致后台锁定时只保留加密文本，解锁后继续；恢复合并本机状态 | [原生](mobile/android/app/src/main/java/com/passwordvault/VaultModule.kt)、[控制器](mobile/src/vault.ts)、[恢复](mobile/src/screens/RestoreBackupModal.tsx) |
| 同步状态、锁提示 | Windows 补齐待上传、冲突、最近成功和独占锁兼容提示；未成功同步不再显示“连接正常”，保留其他端既有状态 | [设置](windows/ui/Settings.jsx)、[工作区](windows/VaultWorkspace.jsx) |
| 类型感知健康 | uTools/Windows/Android 只评价登录密码，共享规则并保留 zxcvbn 字典/模式检测；CVV、便签和未知类型不评分 | [共享规则](public/password-health.js)、[Android](mobile/src/healthCheck.ts) |
| Windows 配对、主密码维护 | 确认地址并成功同步后生成 3 分钟加密码；维护验证当前密码、完整最新备份、待上传和冲突，重加密条目/TOTP/历史/回收并更换代次。AI 历史随新密钥迁移，旧历史文件保留 | [配对](windows/ui/PairingPanel.jsx)、[向导](windows/ui/PasswordMaintenance.jsx)、[AI 历史](windows/main/ai-session.js) |
| 脱敏 CLI 诊断 | 程序位置、数字版本、能力、模型来源与数量；不输出凭据、提示词、整个环境和原始 stderr。agy/Codex/API 缓存隔离，agy 取消写死模型；旧 agy 可手填，迟到回复不污染配置 | [诊断](public/preload/cli-diagnostics.js)、[缓存策略](src/aiModelCache.js)、[设置](src/settings/AiSettings.js) |
| 标签字段与迁移 | 独立 tags/tagsVersion，读取兼容旧 #标签；手动编辑、AI 改备注、导入覆盖均先保留旧标签。Windows 管理，另外三端最小展示/保留 | [协议](public/entry-tags.js)、[Windows](windows/vault/tags.js)、[类型](public/mobile-sync-core.d.ts) |
| 限制未完成类型新建 | Android 新建只开放登录；旧卡片/便签可读、可编辑，不自动转换。控制器阻止绕过界面创建；专用字段模型/编辑器扩展仍属后续工作 | [编辑器](mobile/src/screens/AccountEditor.tsx)、[保存边界](mobile/src/vault.ts) |
| 免密快速进入模式保留 | 仍然保留免密快速进入模式（危险模式），允许在安全设置中验证主密码后配置开启或关闭；密钥受安全存储保护，修改主密码自动同步更新，并保留退役回滚能力 | [设置](src/settings/SecuritySettings.js)、[服务](public/preload.js) |
| 自动提交收缩 | 普通填充保留；模拟回车仅在高级设置按本次会话显式开启，默认关闭；非登录记录由界面/服务拒绝填充，不扩散到其他端 | [界面](src/AccountForm.js)、[服务](public/preload.js) |
| 明文 TXT 降级 | 移至分组高级菜单，保留主密码验证，明确包含明文密码并推荐日常使用加密备份 | [菜单](src/Tree.js)、[导出](src/ExportDialog.js) |
| 合并重复规则 | 共享类型、标签、健康、模型缓存及 CLI 启动/参数处理；业务写入仍归所属端事务或串行队列 | [Module 导航](MODULE_LAYOUT.md) |

## 维护与迁移

- 主密码维护先同步、导出最新完整备份，维护后本机锁定并暂停同步。用新密码解锁，在**新的空 WebDAV 目录**启用同步，其他设备重新配对/连接。旧目录、旧备份仍使用旧密码，不直接覆盖旧云端文件；未知加密字段不能安全重加密时拒绝维护。
- 旧回收站摘要不能补回原先未保存的密码。先确认属于当前库，加密写入并读回校验后才退役旧 localStorage；不完整摘要恢复前再次确认，取消迁移保留原记录。
- Windows 退出托盘旧进程再安装，主进程、preload 和界面一起更新；只刷新界面不能替换 IPC/CLI 后端。uTools 更新完整目录并重载；Edge 解压后重新加载整个目录。

## 验证证据

| 检查 | 结果/范围 | 记录 |
| --- | --- | --- |
| 根工程 check | lint、57 项测试、构建、插件验证 | [日志](artifacts/feature-remediation/root-check.log) |
| Windows 数据路径 | 12 项；含原子回收/导入、错误备份拒绝、TOTP 向量、历史、旧标签、重加密及 AI 历史迁移 | [日志](artifacts/feature-remediation/windows-tests.log) |
| 共享 AI 界面 | 800×600、683×358、360×600；含 CLI 缓存/旧 agy/无 Key 存储/迟到回复、空组导入与凭据空格 | [日志](artifacts/feature-remediation/ai-ui.log) |
| Windows 构建界面 | 实际 renderer + 虚构 IPC；TOTP/历史/生成/健康/CSV/AI 导入/诊断/配对/维护入口，1180×780、860×600；不是原生安装验收 | [结果](artifacts/feature-remediation/windows-ui-result.json)、[截图](artifacts/feature-remediation/windows-settings-860.png) |
| Windows 打包程序 | 最终 win-unpacked 程序 2.0.3，以独立用户目录运行；真实主进程/preload/IPC、DPAPI 落盘、TOTP、历史、回收恢复、备份认证、关闭锁定与重启持久化通过。全程虚构库；不等于安装/覆盖升级验收 | [结果](artifacts/feature-remediation/windows-native-result.json)、[锁定截图](artifacts/feature-remediation/windows-native-locked.png) |
| Edge | 17 项、构建/验证、实际加载扩展 E2E 与模拟 WebDAV 往返/离线/锁定/重启 | [日志](artifacts/feature-remediation/edge-check.log) |
| Android | TypeScript、lint、31 项 Jest；preview 构建与 12 项原生测试 | [JS](artifacts/feature-remediation/mobile-check.log)、[原生](artifacts/feature-remediation/mobile-build.log) |
| Node 16 预加载 | 32 个非 bcrypt 公共 JS 语法通过，可读 CommonJS 保留 | [结果](artifacts/feature-remediation/node16-check.json) |
| 产物一致性 | 最终哈希、APK 标识/签名、app.asar 与构建文件一致性 | [核验记录](artifacts/feature-remediation/verification.json) |

## 交付候选

| 客户端 | 文件 |
| --- | --- |
| uTools 2.0.3 | [完整插件 ZIP](artifacts/utools-password-manager-v2.0.3-final.zip)，解压后加载 plugin.json，不是 UPXS |
| Windows 2.0.3 x64 | [安装包](artifacts/windows/feature-remediation-20261027-final/密码助手%20Setup%202.0.3.exe)，Authenticode 状态为 NotSigned |
| Edge 1.2.8 | [完整扩展 ZIP](artifacts/utools-password-manager-edge-v1.2.8-final.zip) |
| Android 1.0.6 preview，versionCode 7，arm64 | [预览 APK](artifacts/password-vault-1.0.6-preview-arm64-v8a.apk)，不是正式签名发布包 |

此前包和本轮中间构建保留，未清理工作区，未提交、推送或发布商店版本。交付使用上表带 final 的 ZIP/Windows 目录及 1.0.6 APK。

## 现场验收待办（按用户要求暂不进行）

1. 当前 adb 没有已连接设备。Android 的系统文件选择器实际读写/取消、后台往返、生物识别、Autofill 和剪贴板须真机核对。
2. Windows 最终打包程序已通过隔离虚构库的原生运行验证；安装器新安装/覆盖升级、保留既有用户数据，以及另一台电脑 CLI 环境尚未现场验证。
3. uTools 宿主重载、Edge 日常配置目录和用户实际 WebDAV 的完整四端往返尚未验收；E2E 使用独立浏览器及虚构服务。

现场按“创建→同步→另一端编辑→回传→备份→恢复”核对类型、收藏、TOTP、历史、标签、未知字段，再测并发、删除冲突、离线待上传、锁定和错误备份。正式 APK 签名材料继续放在仓库外。
