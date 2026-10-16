# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Windows 用户在本机管理密码库，重点场景是整理和维护大量账号；同一密码库也可由配套 Android App 和 Edge 扩展使用。

## Product Purpose

为用户提供本机离线可用的加密密码管理，并在用户配置后通过 WebDAV 与其他客户端同步。

## Positioning

Windows 客户端可以独立离线工作，同时沿用共享同步协议与 Android App、Edge 独立模式互通。

## Operating Context

Windows 桌面客户端以键鼠操作为主，支持分组、搜索、账号维护、剪贴板复制和同步设置。网页填充由 Edge 扩展通过用户明确操作完成。

## Capabilities and Constraints

- 本机密码库加密保存；主密码不落盘。
- 支持 WebDAV 双向同步、冲突处理、加密导入导出和从 uTools 密码库迁移。
- 支持托盘、全局快捷键和可选开机启动。
- 支持 AI 对话整理账号元数据；调整先预览并由用户确认，密码和 TOTP 保留在本机处理。
- 快捷选择只在用户选择后复制用户名或密码，不模拟键盘输入、不自动粘贴或提交。
- 复制内容在剪贴板仍保持为本次复制值时，30 秒后清理。
- WebDAV 凭据使用 Windows 用户级安全存储；无法安全保存时需在连接时重新输入。

## Product Principles

- 本机密码库在离线时仍可管理。
- 只有用户发起的操作才复制敏感凭据。
- 同步状态与冲突应当容易发现并由用户处理。
- 不把网页自动填充职责放进 Windows 客户端。

