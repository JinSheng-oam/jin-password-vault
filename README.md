# 墨匣（MoXia）密码管理器

一个本地优先的开源密码管理器，以 **Windows 独立客户端**为主力桌面端，搭配 **浏览器扩展（Edge / Chrome）** 与 **Android App**（另保留 uTools 衍生端），支持通过自己的 WebDAV 服务在多台设备之间加密同步。

## 开始使用

| 我想做什么 | 从哪里开始 |
| --- | --- |
| 第一次用，只想在电脑上保存密码 | 用 [Windows 独立客户端](docs/clients/WINDOWS_APP.md#首次使用)创建本机库；已经使用 uTools，也可在插件里建库。 |
| 把已有的 uTools 密码搬到 Windows | 选择「从 uTools 备份迁移」导入副本；要持续共享修改，请让两端连接同一个 WebDAV 库。 |
| 让另一台电脑或手机加入已有密码库 | 电脑连接已有 WebDAV 库；[Android](docs/clients/MOBILE_APP.md#安装与首次连接)可扫描电脑生成的配对码。 |
| 在 Edge 网页中填充 | [安装 Edge 扩展](docs/clients/EDGE_EXTENSION.md)，可连接本机 uTools，也可独立连接 WebDAV。Windows 客户端负责查找和复制凭据。 |

安装说明见各客户端指南。发行包可从项目 [Releases](https://github.com/JinSheng-oam/jin-password-vault/releases) 获取。

## 功能特性

客户端共享三种本机同步模式：双向同步、只拉取、暂停。协议 3 需 uTools、Windows、Edge 和 Android 全部更新后，在同步管理中明确升级；旧客户端不能读写已升级的库。

- 分组管理：支持嵌套分组、拖动排序、批量选择和批量移动
- 安全存储：开门密码使用 BCrypt；账号字段使用带认证的 AES-256-GCM 加密
- 密码工具：安全随机密码生成、密码历史记录、重复密码检查与免密快速进入模式
- 自动填充：uTools 支持用户主动触发的桌面填充；模拟回车仅在高级设置中按本次会话显式开启；Edge 按设置识别网页并填充，不提交表单；Windows 独立客户端仅复制凭据
- 智能导入：分析文字、文本文件或浏览器 CSV，生成分组和账号记录草案
- 隐私控制：浏览器 CSV 的密码列不会发送到 AI，只在本地按记录 ID 回填
- 云备份：支持 WebDAV 自动同步、手动备份、固定恢复文件和历史版本保留
- 多端同步：本地加密待同步队列、设备游标、冲突差异说明；协议 3 通过加密清单和日志分段增量同步，并周期生成完整快照
- 数据恢复：恢复前预览备份内容和数量；确认时说明是合并、恢复所选记录，还是替换本机库

更换 WebDAV 时，先让在用设备完成同步并导出加密备份。在一台数据完整的 Windows、uTools 或 Edge 独立客户端中选择「更换 WebDAV 服务器 → 迁移到空目录」，再让其余设备连接新地址。保留原主密码与同步代次；不要在两边继续同时写入。Edge 桥接模式使用 uTools 的连接，Android 在同步中心验证同一个库后切换。

## 安全设计

- 新写入的账号数据使用随机 IV 的 AES-256-GCM 认证加密，防止密文被静默篡改
- 旧版本 AES-CBC 数据在成功解锁后自动迁移，不要求用户手动导出再导入
- WebDAV 账号密码和免密密钥使用 uTools 加密存储，不放在普通浏览器存储中
- 修改开门密码和云端恢复均带操作快照，写入失败时自动回滚
- 忘记开门密码无法找回；请在 uTools 的插件数据管理中格式化数据后重新初始化

## 开发与构建

根工程完整开发与测试使用 Node.js 22.x 的 22.22.2+ 或 24.x 的 24.15+；engines 也允许 Node.js 26+。版本范围由当前 jsdom、Electron 等开发依赖共同决定。Windows 终端使用 `C:\Program Files\PowerShell\7\pwsh.exe`；手机工程的 Node.js 和 Android 工具链要求见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md)。Node 16 的 CI 任务仅检查 uTools preload 语法，不是开发工具链的最低版本。

```powershell
npm install
npm run dev
```

或者构建生产版本：

```powershell
npm run build
```

在 uTools 开发者工具中加载 `dist/plugin.json`，然后搜索“密码管理”进入插件。

### 本地 AI CLI

使用 agy 或 Codex 前，先在终端完成对应 CLI 的安装与登录。插件按当前 CLI 的实际能力选择参数；agy 从 `agy models` 获取模型，Codex 从 `app-server` 的 `model/list` 获取模型，不使用预置列表替代检测结果。

Windows 会识别 PATH、常见用户安装目录，以及应用启动后新增的注册表 PATH。原生 CLI 和可识别的标准 npm Codex 安装可直接启动，无需额外安装 PowerShell；自定义脚本启动器仍使用 PowerShell 7。便携或自定义位置可设置 `UTPM_AGY_PATH` / `UTPM_CODEX_PATH` 为程序绝对路径后重启应用。

旧版 agy 不支持流式输入时可处理短文本，长文本会提示更新 CLI 或分批导入。Codex 必须支持只读沙箱和临时会话；版本过旧时会明确提示升级，不会自动取消这些限制。

常用检查命令：

```powershell
npm run lint
npm test
npm run check
npm run check:edge
npm run package:edge
npm run package:edge:crx
```

Android 配套 App 的检查和 APK 构建命令见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md)。自动化检查通过不代表已经完成 Android 真机、实际 uTools、Edge 或实际 WebDAV 验收。

### GitHub 发行版

推送与根目录 `package.json` 版本一致的 `v<版本>` 标签（例如 `v2.2.0`）后，[Release 工作流](.github/workflows/release.yml) 会在构建和校验通过后发布 Windows x64 安装程序、uTools ZIP、Edge ZIP、正式签名的 Android ARM64 APK 和 `SHA256SUMS.txt`。各端统一使用同一发行版本号。签名配置缺失或任一构建失败时不会发布不完整的发行版。

手动运行 Release 默认只打包桌面端；勾选 `build_android` 也可试打正式 APK，两种方式都不发布。已有发行版缺少 APK 时，可在 `main` 上手动运行 Release 并填写 `android_backfill_tag`；工作流会用该标签的源码构建，只补传 APK 和对应校验文件。Android 签名配置见 [MOBILE_APP.md](docs/clients/MOBILE_APP.md#github-release-签名)。CI 的 Windows 安装程序未签名，Edge CRX 仍需使用扩展签名密钥单独打包。

## 使用提示

- `Ctrl/Cmd + U`：复制当前账号用户名
- `Ctrl/Cmd + P`：复制当前账号密码
- `Ctrl/Cmd + N`：新增账号
- 账号可以拖动排序，也可以拖到分组上快速移动
- AI 导入会先生成草案，确认后才写入本地数据库
- WebDAV 恢复会先预览备份统计，确认后才覆盖本地数据
- 协议 3 的 WebDAV 目录包含 `vault.json`、`snapshot-*.json` 和 `segment-*.json`；清理时须保留清单引用的所有文件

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
