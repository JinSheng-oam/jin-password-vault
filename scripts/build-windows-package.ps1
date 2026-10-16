# 墨匣 / 密码助手 Windows 安装包打包脚本
# 保存格式：UTF-8 with BOM | CRLF

param(
  [switch]$SkipBuild = $false
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -Path $RepoRoot

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  正在打包 墨匣 · 密码助手 Windows 安装包" -ForegroundColor Green
Write-Host "==================================================" -ForegroundColor Cyan

# 配置国内高速镜像，避免 GitHub 访问超时
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"

if (-not $SkipBuild) {
  Write-Host "[1/2] 执行 windows:build 编译生产资源..." -ForegroundColor Yellow
  & npm run windows:build
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Windows 构建失败！"
    exit $LASTEXITCODE
  }
}

Write-Host "[2/2] 执行 electron-builder 生成 Windows 安装包..." -ForegroundColor Yellow
& npx electron-builder --win nsis --x64

if ($LASTEXITCODE -eq 0) {
  Write-Host "--------------------------------------------------" -ForegroundColor Green
  Write-Host "Windows 安装包打包完成！" -ForegroundColor Green
  Get-ChildItem -Path "artifacts/windows" -Filter "*.exe" | ForEach-Object {
    Write-Host "产物文件: $($_.FullName) ($([Math]::Round($_.Length / 1MB, 2)) MB)" -ForegroundColor Cyan
  }
} else {
  Write-Warning "NSIS 安装程序下载依赖遇到网络限制，尝试生成免安装便携版 (dir)..."
  & npx electron-builder --win dir --x64
  if ($LASTEXITCODE -eq 0) {
    Write-Host "免安装便携版已生成至 artifacts/windows/win-unpacked/" -ForegroundColor Green
  }
}
