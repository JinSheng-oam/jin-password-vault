# 墨匣 / 密码助手 Windows 客户端热更新开发启动脚本
# 保存格式：UTF-8 with BOM | CRLF

param(
  [switch]$BuildFirst = $true
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -Path $RepoRoot

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  启动 墨匣 · 密码管理器 Windows 客户端开发热更新" -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Cyan

if ($BuildFirst) {
  Write-Host "[1/2] 正在进行基线构建 windows:build..." -ForegroundColor Yellow
  & npm run windows:build
  if ($LASTEXITCODE -ne 0) {
    Write-Error "基线构建失败，请检查编译错误。"
    exit $LASTEXITCODE
  }
}

Write-Host "[2/2] 启动 Webpack Watch 与 Electron 实时热重载服务..." -ForegroundColor Yellow
Write-Host "  • 编辑 windows/ 目录下代码并保存，窗口将自动刷新呈现最新改动" -ForegroundColor Gray
Write-Host "  • 按 F12 可切换开发者工具，按 F5 可强制重载界面" -ForegroundColor Gray
Write-Host "--------------------------------------------------" -ForegroundColor DarkGray

& node scripts/start-windows-dev.cjs
