# uTools 密码管理器

一个本地优先的 uTools 密码管理器，帮助你安全保存账号、生成强密码，并在需要时快速完成自动填充。

支持 AI 整理导入、Edge / Chrome 密码 CSV 导入、WebDAV 云备份和历史版本恢复。数据默认保存在本机，适合个人使用和离线场景。

仓库同时提供 Android 配套 App 和 Microsoft Edge Manifest V3 扩展。Android App 通过独立同步目录与电脑端共享密码库；安装、构建、WebDAV 兼容模式和真机验收请参阅 [MOBILE_APP.md](MOBILE_APP.md)。Edge 扩展支持独立 WebDAV 双向同步及离线管理，也可通过本机加密桥接访问 uTools 密码库；两种模式均支持网页填充和确认保存登录信息。安装、配对和独立同步请参阅 [EDGE_EXTENSION.md](EDGE_EXTENSION.md)。

仓库还提供无需 uTools 的 Windows 独立客户端，支持本机加密密码库、AI 对话整理、WebDAV 双向同步、托盘和全局快速复制。开发、打包、迁移与 Windows 验收说明见 [WINDOWS_APP.md](WINDOWS_APP.md)。

## 功能特性

开发时可从 [Module 导航](MODULE_LAYOUT.md) 定位各端入口、拆分目录和验证命令。

- 分组管理：支持嵌套分组、拖动排序、批量选择和批量移动
- 安全存储：开门密码使用 BCrypt；账号字段使用带认证的 AES-256-GCM 加密
- 密码工具：安全随机密码生成、密码历史记录、重复密码检查和危险模式保护
- 自动填充：支持用户名、密码、提交表单和填充后剪贴板策略配置
- 智能导入：分析文字、文本文件或浏览器 CSV，生成分组和账号记录草案
- 隐私控制：浏览器 CSV 的密码列不会发送到 AI，只在本地按记录 ID 回填
- 云备份：支持 WebDAV 自动同步、手动备份、固定恢复文件和历史版本保留
- 数据恢复：恢复前展示备份时间及数量统计，确认后才覆盖本地数据

## 安全设计

- 新写入的账号数据使用随机 IV 的 AES-256-GCM 认证加密，防止密文被静默篡改
- 旧版本 AES-CBC 数据在成功解锁后自动迁移，不要求用户手动导出再导入
- WebDAV 账号密码和免密密钥使用 uTools 加密存储，不放在普通浏览器存储中
- 修改开门密码和云端恢复均带操作快照，写入失败时自动回滚
- 忘记开门密码无法找回；请在 uTools 的插件数据管理中格式化数据后重新初始化

## 快速开始

项目需要 Node.js 20.9 或更高版本。

```bash
npm install
npm run dev
```

或者构建生产版本：

```bash
npm run build
```

在 uTools 开发者工具中加载 `dist/plugin.json`，然后搜索“密码管理”进入插件。

常用检查命令：

```bash
npm run lint
npm test
npm run check
npm run check:edge
npm run package:edge
```

Android 配套 App 的检查和 APK 构建命令见 [MOBILE_APP.md](MOBILE_APP.md)。自动化检查通过不代表已经完成 Android 真机、实际 uTools、Edge 或实际 WebDAV 验收。

## 使用提示

- `Ctrl/Cmd + U`：复制当前账号用户名
- `Ctrl/Cmd + P`：复制当前账号密码
- `Ctrl/Cmd + N`：新增账号
- 账号可以拖动排序，也可以拖到分组上快速移动
- AI 导入会先生成草案，确认后才写入本地数据库
- WebDAV 恢复会先预览备份统计，确认后才覆盖本地数据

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
