# 墨匣（MoXia）密码管理器

一个本地优先的开源密码管理器，以 **Windows 独立客户端**、**uTools 插件**、**浏览器扩展（Edge / Chrome）** 与 **Android App** 四端协同并重维护，支持通过自建服务器或 WebDAV 在多台设备之间加密同步。

## 开始使用

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 第一次用，只想在电脑上保存密码 | 使用 [Windows 独立客户端](docs/clients/WINDOWS_APP.md#首次使用) 或 **uTools 插件**创建本机、自建或 WebDAV 密码库。 |
| 把已有的 uTools 密码搬到 Windows | 在 Windows 客户端选择「从 uTools 备份迁移」导入副本。持续共享修改时，可让 Windows 和 uTools 接入同一同步库。 |
| 让另一台电脑或手机加入已有密码库 | 按原库的同步方式接入[自建服务器](docs/clients/SELFHOST.md#开通和连接)或同一 WebDAV 目录。[Android](docs/clients/MOBILE_APP.md#安装与首次连接)可扫码接入 WebDAV。 |
| 在浏览器中自动填充与保存 | 安装[墨匣浏览器扩展（Edge / Chrome 通用）](docs/clients/EDGE_EXTENSION.md)。独立模式可使用本地库、自建服务器或 WebDAV，也可展开选项切换至 uTools 配套模式。 |
| 给家人或同事分别开通账号 | 按[自建服务器部署指南](docs/clients/SELFHOST.md)部署服务，由管理员开通账号。每人的密码库单独加密和同步。 |

安装说明见各客户端指南。发行包可从项目 [Releases](https://github.com/JinSheng-oam/jin-password-vault/releases) 获取。

## 功能特性

**墨匣 Windows 独立客户端**、**uTools 插件**、**墨匣浏览器扩展（Edge / Chrome 通用）** 与 **墨匣 Android** 四端均持续维护，各端按运行环境提供对应桌面、浏览器或系统级能力，共享本机同步模式（双向同步、只拉取、暂停），统一使用协议 3 增量同步。

- 统一条目模型：底层与同步协议及四端界面均已支持登录凭证（含多 URI 匹配规则、独立 TOTP 参数与 Passkey 通行密钥）、银行卡、安全笔记与身份信息的创建、编辑与查看，并支持独立结构化 `tags` 标签、自定义字段与收藏；网页端 Passkey 注册/验证由浏览器扩展承担，Windows、uTools 与浏览器扩展支持查看及删除已保存的 Passkey
- 分组管理：支持嵌套分组、拖动排序、批量选择、批量移动与批量标签
- 安全存储：主密码使用 BCrypt 校验，scrypt 派生密钥，条目与同步载体均采用带认证的 AES-256-GCM 加密
- 桌面快速取密：Windows 支持全局热键（默认 `Ctrl+Shift+Space`）唤起独立 Spotlight 悬浮选择器（未解锁可直接快速解锁，支持 `Enter` / `Ctrl+Enter` / `Alt+Enter` 复制密码、用户名或 TOTP 并自动归还窗口焦点），并支持 Windows Hello / 6 位本机 PIN 快速解锁
- 网页填充与快捷操作：Edge / Chrome 扩展支持同源表单识别、单账号自动填充（不自动提交）、网页内选择器、TOTP 一键复制/2FA 自动填码、密码历史恢复，以及 30 秒剪贴板自动清理
- 移动与系统填充：Android 支持本地独立建库、可配置后台锁定宽限期（默认 30 秒）、生物识别解锁与 Android 8+ 系统自动填充（含可选填后自动复制 TOTP 并 30 秒清理）
- 智能与标准导入：支持独立的 Chrome / Edge 浏览器 CSV 导入向导（密码列仅在本地回填、不送入 AI），以及 AI 自然语言整理与外部文本/JSON 导入预览确认
- 云同步与恢复：自建服务器和 WebDAV 共用协议 3，支持离线编辑、增量同步、周期快照及冲突对比。WebDAV 内置坚果云、群晖、Alist 和 Nextcloud 预设
- 原地修改主密码：Windows 和浏览器扩展可生成加密还原点、切换同步代次并归档旧清单。其他已连接设备可按提示用新主密码接管

更换 WebDAV 服务器时，先让在用设备完成同步并导出加密备份，在完整数据端执行「更换 WebDAV 服务器 → 迁移到空目录」后再连接新地址。

## 安全设计

- 所有新写入及同步数据均使用随机 IV 的 AES-256-GCM 认证加密，防止密文被静默篡改
- Windows 本地凭据与快速解锁会话受 DPAPI 保护；Android 凭据使用 Android Keystore 加密存储；浏览器扩展会话密钥仅保存在内存型 `chrome.storage.session`
- 修改主密码与云端恢复均执行事务校验与操作快照，失败时自动回滚并保留旧版本归档
- 主密码不落盘且无法找回；忘记主密码时无法解密已有密文，只能重建本地库或导入之前导出的可读加密备份

## 开发与构建

根工程完整开发与测试使用 Node.js 22.x（`>=22.22.2`）或 24.x（`>=24.15.0`，engines 亦允许 26+）。Windows 终端使用 PowerShell 7（`pwsh`）；手机工程的 Node.js 与 Android 工具链要求见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md)。Node 16 的 CI 任务仅验证 `public/` 下的 CommonJS 运行时语法，不是开发工具链版本。

Windows 独立客户端开发与打包：

```powershell
npm install
npm run windows:dev      # 启动实时构建的 Electron 桌面端
npm run windows:package  # 生成 Windows x64 NSIS 安装程序到 artifacts/windows/
```

uTools 插件与扩展构建：

```powershell
npm run dev              # 监听编译 uTools dist/
npm run build            # 构建 uTools dist/plugin.json
npm run check:edge       # 检查、构建并 E2E 验证 Edge/Chrome 扩展 dist-edge/
```

### 本地 AI CLI

使用 agy 或 Codex 前，先在终端完成对应 CLI 的安装与登录。插件按当前 CLI 的实际能力选择参数；agy 从 `agy models` 获取模型，Codex 从 `app-server` 的 `model/list` 获取模型，不使用预置列表替代检测结果。

Windows 会识别 PATH、常见用户安装目录，以及应用启动后新增的注册表 PATH。原生 CLI 和可识别的标准 npm Codex 安装可直接启动，无需额外安装 PowerShell；自定义脚本启动器仍使用 PowerShell 7。便携或自定义位置可设置 `UTPM_AGY_PATH` / `UTPM_CODEX_PATH` 为程序绝对路径后重启应用。

旧版 agy 不支持流式输入时可处理短文本，长文本会提示更新 CLI 或分批导入。Codex 必须支持只读沙箱和临时会话；版本过旧时会明确提示升级，不会自动取消这些限制。

常用检查命令：

```powershell
npm run lint
npm test
npm run test:windows
npm run test:selfhost    # 使用 Node.js 24 运行后端测试
npm run windows:build
npm run check
npm run check:edge
npm run package:edge
npm run package:edge:crx
```

扩展 E2E 默认不截图。需要查看测试界面时，可在 PowerShell 中设置 `$env:EDGE_E2E_ARTIFACTS = 'artifacts/qa'`，再运行 `npm run check:edge`。

Android 配套 App 的检查和 APK 构建命令见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md)。自动化检查通过不代表已经完成 Android 真机、实际 uTools、Edge 或实际 WebDAV 验收。

### GitHub 发行版

推送与根目录 `package.json` 版本一致的 `v<版本>` 标签（例如 `v2.4.2`）后，[Release 工作流](.github/workflows/release.yml) 会对标签指向的同一提交运行完整 CI，包括依赖审计、后端测试和浏览器端到端验证。CI、打包和验签均通过后公开发布 Windows x64 安装程序、uTools ZIP、Edge ZIP、正式签名的 Android ARM64 APK 和 `SHA256SUMS.txt`。

手动运行 Release 默认只打包桌面端；勾选 `build_android` 也可试打正式 APK，两种方式都不发布。已有发行版缺少 APK 时，可在 `main` 上手动运行 Release 并填写 `android_backfill_tag`；工作流会用该标签的源码构建，只补传 APK 和对应校验文件。Android 签名配置见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md#github-release-签名)。CI 的 Windows 安装程序未签名，Edge CRX 仍需使用扩展签名密钥单独打包。

## 使用提示

- `Ctrl+Shift+Space`：在 Windows 客户端全局唤起 Spotlight 悬浮快捷取密窗
- `Ctrl/Cmd + U` / `Ctrl/Cmd + P` / `Ctrl/Cmd + N`：在桌面端主界面复制用户名、复制密码、新增账号
- 账号可以拖动排序，也可以拖到分组上快速移动
- 文本与 CSV 先在本机识别账号，AI 只对脱敏记录归类；导入预览确认后才写入数据库。无法识别的文本不会原样发送给 AI。
- 浏览器扩展与客户端剪贴板敏感复制默认在 30 秒后条件清理
- WebDAV 目录中的协议 3 文件（`vault.json`、`snapshot-*.json`、`segment-*.json`）与 `archive/` 归档由客户端维护，切勿手动删除清单引用文件

## 依赖

- [uTools](https://www.u-tools.cn/)
- [React](https://react.dev/)
- [Ant Design](https://ant.design/)
- [node.bcrypt.js](https://github.com/kelektiv/node.bcrypt.js)

## 许可证

本项目沿用仓库中的 [LICENSE](LICENSE) 文件。

## 上游来源与二次开发

本项目基于 [uTools-Labs/utools-upassword](https://github.com/uTools-Labs/utools-upassword) 进行二次开发和功能改版。

在原项目基础上增加或优化了：

- AI 智能导入与外部 AI 提示词
- Edge / Chrome 浏览器密码导入
- 自动填充与密码复制策略
- AES-256-GCM 数据加密和旧数据迁移
- WebDAV 自动备份、历史版本和恢复预览
- 密码历史、重复密码检查和界面交互

本仓库不是 uTools-Labs 官方仓库。原项目版权和 MIT License 请见 [LICENSE](LICENSE)。
