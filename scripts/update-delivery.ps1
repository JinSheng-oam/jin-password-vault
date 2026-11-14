#Requires -Version 7.0
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$ProjectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$ArtifactsRoot = [IO.Path]::GetFullPath((Join-Path $ProjectRoot 'artifacts'))
$DeliveryRoot = [IO.Path]::GetFullPath((Join-Path $ArtifactsRoot 'delivery'))
$StageRoot = [IO.Path]::GetFullPath((Join-Path $ArtifactsRoot ('.delivery-stage-' + [guid]::NewGuid().ToString('N'))))
$DeliveryBackupRoot = [IO.Path]::GetFullPath((Join-Path $ArtifactsRoot ('.delivery-backup-' + [guid]::NewGuid().ToString('N'))))
$PackageExtensions = @('.7z', '.apk', '.crx', '.exe', '.msi', '.upxs', '.zip')

function Assert-ArtifactChild([string]$Candidate, [string]$Label) {
  $fullCandidate = [IO.Path]::GetFullPath($Candidate)
  $artifactPrefix = $ArtifactsRoot.TrimEnd([char[]]@('\', '/')) + [IO.Path]::DirectorySeparatorChar
  if (-not $fullCandidate.StartsWith($artifactPrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw "$Label 必须位于 artifacts 内：$fullCandidate"
  }
  return $fullCandidate
}

function Invoke-Checked([string]$Executable, [string[]]$CommandArgs) {
  Write-Host ("> {0} {1}" -f $Executable, ($CommandArgs -join ' ')) -ForegroundColor DarkCyan
  & $Executable @CommandArgs
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) { throw "命令失败，退出码 $exitCode：$Executable" }
}

function Test-DeliveryPackageFile([IO.FileInfo]$File) {
  if ($File.Extension.ToLowerInvariant() -notin $PackageExtensions) { return $false }
  return $File.Name -match '^(utools-password-manager|password-vault|墨匣|密码助手)(?:[- _]|$)'
}

function Copy-PreservedDeliveryContents([string]$Source, [string]$Destination) {
  if (-not (Test-Path -LiteralPath $Source -PathType Container)) { return }

  $sourceFull = Assert-ArtifactChild $Source '现有交付目录'
  $destinationFull = Assert-ArtifactChild $Destination '新交付暂存目录'
  $sourceItem = Get-Item -LiteralPath $sourceFull -Force
  if (($sourceItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
    throw "现有交付目录不能是符号链接或联接：$sourceFull"
  }

  $existingItems = @(Get-ChildItem -LiteralPath $sourceFull -Force -Recurse)
  foreach ($item in $existingItems) {
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
      throw "交付目录含有链接项，已停止替换以保护目录外文件：$($item.FullName)"
    }
  }

  foreach ($directory in $existingItems | Where-Object { $_.PSIsContainer }) {
    $relativePath = [IO.Path]::GetRelativePath($sourceFull, $directory.FullName)
    New-Item -ItemType Directory -Path (Join-Path $destinationFull $relativePath) -Force | Out-Null
  }

  foreach ($file in $existingItems | Where-Object { -not $_.PSIsContainer }) {
    $relativePath = [IO.Path]::GetRelativePath($sourceFull, $file.FullName)
    if (Test-DeliveryPackageFile $file) { continue }
    if ([IO.Path]::GetDirectoryName($relativePath) -eq '' -and $file.Name -in @('README.md', 'SHA256SUMS.txt', 'manifest.json')) { continue }

    $targetPath = Join-Path $destinationFull $relativePath
    New-Item -ItemType Directory -Path (Split-Path -Parent $targetPath) -Force | Out-Null
    Copy-Item -LiteralPath $file.FullName -Destination $targetPath -Force
    $sourceHash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    $targetHash = (Get-FileHash -LiteralPath $targetPath -Algorithm SHA256).Hash
    if ($sourceHash -ne $targetHash) { throw "交付目录中的用户文件复制校验失败：$relativePath" }
  }
}

$nodeVersionText = (& node --version).Trim()
if ($LASTEXITCODE -ne 0) { throw '未找到 Node.js，请先启用项目要求的 Node.js 版本。' }
$nodeMatch = [regex]::Match($nodeVersionText, '^v?(\d+)\.(\d+)\.(\d+)')
if (-not $nodeMatch.Success) { throw "无法识别 Node.js 版本：$nodeVersionText" }
$nodeVersion = [version]::new([int]$nodeMatch.Groups[1].Value, [int]$nodeMatch.Groups[2].Value, [int]$nodeMatch.Groups[3].Value)
$nodeMajor = $nodeVersion.Major
$nodeSupported = ($nodeMajor -eq 22 -and $nodeVersion -ge [version]'22.22.2') -or
  ($nodeMajor -eq 24 -and $nodeVersion -ge [version]'24.15.0') -or $nodeMajor -ge 26
if (-not $nodeSupported) { throw "项目打包要求 Node.js 22.22.2+、24.15+ 或 26+，当前为 $nodeVersionText。" }

$rootPackage = Get-Content -LiteralPath (Join-Path $ProjectRoot 'package.json') -Raw | ConvertFrom-Json
$edgeManifest = Get-Content -LiteralPath (Join-Path $ProjectRoot 'edge-extension\public\manifest.json') -Raw | ConvertFrom-Json
$gradlePath = Join-Path $ProjectRoot 'mobile\android\app\build.gradle'
$gradleText = Get-Content -LiteralPath $gradlePath -Raw
$mobileVersionMatch = [regex]::Match($gradleText, 'versionName\s+"([^"]+)"')
if (-not $mobileVersionMatch.Success) { throw '无法读取 Android 版本号。' }
$mobileVersion = $mobileVersionMatch.Groups[1].Value
$mobileVariant = 'preview'
$mobileArchitecture = 'arm64-v8a'
$expectedApkName = "password-vault-$mobileVersion-$mobileVariant-$mobileArchitecture.apk"
$expectedWindowsName = "墨匣 Setup $($rootPackage.version).exe"
$expectedUtoolsName = "utools-password-manager-v$($rootPackage.version).zip"
$expectedEdgeZipName = "utools-password-manager-edge-v$($edgeManifest.version).zip"
$expectedEdgeCrxName = "utools-password-manager-edge-v$($edgeManifest.version).crx"

New-Item -ItemType Directory -Path (Assert-ArtifactChild $StageRoot '交付暂存目录') -Force | Out-Null
$previousOutputDir = $env:UTPM_ARTIFACTS_DIR
$hasPreviousOutputDir = Test-Path Env:UTPM_ARTIFACTS_DIR
Push-Location -LiteralPath $ProjectRoot
try {
  $env:UTPM_ARTIFACTS_DIR = $StageRoot

  Write-Host '[1/4] 构建 uTools 包并校验产物' -ForegroundColor Cyan
  Invoke-Checked 'npm' @('run', 'build')
  Invoke-Checked 'node' @('scripts/validate-build.js')
  Invoke-Checked 'node' @('scripts/package-utools.js')

  Write-Host '[2/4] 构建 Edge 安装包' -ForegroundColor Cyan
  Invoke-Checked 'npm' @('run', 'build:edge')
  Invoke-Checked 'node' @('scripts/validate-edge-build.js')
  Invoke-Checked 'node' @('scripts/package-edge.js')

  $signingRoot = if ($env:EDGE_CRX_KEY_DIR) {
    $env:EDGE_CRX_KEY_DIR
  } elseif ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA '墨匣\edge-signing'
  } elseif ($env:APPDATA) {
    Join-Path $env:APPDATA '墨匣\edge-signing'
  } else {
    Join-Path $env:USERPROFILE 'AppData\Local\墨匣\edge-signing'
  }
  $edgePrivateKey = Join-Path $signingRoot 'edge-extension-pkcs8.pem'
  $includeEdgeCrx = Test-Path -LiteralPath $edgePrivateKey
  if ($includeEdgeCrx) {
    Invoke-Checked 'node' @('scripts/package-edge-crx.js')
  } else {
    Write-Warning '没有找到现有 Edge CRX 签名密钥；保留 Edge ZIP，不自动创建新密钥或更换扩展 ID。'
  }

  Write-Host '[3/4] 构建 Windows x64 安装包' -ForegroundColor Cyan
  Invoke-Checked 'npm' @('run', 'windows:package')
  $windowsOutput = Assert-ArtifactChild (Join-Path $ArtifactsRoot 'windows') 'Windows 构建目录'
  $windowsInstaller = Join-Path $windowsOutput $expectedWindowsName
  if (-not (Test-Path -LiteralPath $windowsInstaller -PathType Leaf)) {
    throw "Windows 安装包未生成：$windowsInstaller"
  }
  Copy-Item -LiteralPath $windowsInstaller -Destination (Join-Path $StageRoot $expectedWindowsName)

  Write-Host '[4/4] 构建 Android ARM64 预览 APK' -ForegroundColor Cyan
  $mobileBuilder = Join-Path $ProjectRoot 'scripts\build-mobile.ps1'
  & $mobileBuilder -Variant $mobileVariant -Architecture $mobileArchitecture
  $mobileApk = Join-Path $ArtifactsRoot $expectedApkName
  if (-not (Test-Path -LiteralPath $mobileApk -PathType Leaf)) { throw "Android 预览 APK 未生成：$mobileApk" }
  Copy-Item -LiteralPath $mobileApk -Destination (Join-Path $StageRoot $expectedApkName)

  $requiredNames = @($expectedUtoolsName, $expectedEdgeZipName, $expectedWindowsName, $expectedApkName)
  foreach ($requiredName in $requiredNames) {
    $requiredPath = Join-Path $StageRoot $requiredName
    if (-not (Test-Path -LiteralPath $requiredPath -PathType Leaf)) { throw "交付包缺失：$requiredName" }
    if ((Get-Item -LiteralPath $requiredPath).Length -lt 1024) { throw "交付包异常或过小：$requiredName" }
  }
  if ((Test-Path -LiteralPath $edgePrivateKey) -and -not (Test-Path -LiteralPath (Join-Path $StageRoot $expectedEdgeCrxName) -PathType Leaf)) {
    throw "检测到 Edge 签名密钥，但 CRX 未生成：$expectedEdgeCrxName"
  }

  $packageFiles = @(Get-ChildItem -LiteralPath $StageRoot -File | Where-Object { $_.Extension.ToLowerInvariant() -in $PackageExtensions })
  $hashLines = foreach ($packageFile in $packageFiles) {
    $hash = (Get-FileHash -LiteralPath $packageFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$hash  $($packageFile.Name)"
  }
  Set-Content -LiteralPath (Join-Path $StageRoot 'SHA256SUMS.txt') -Value $hashLines -Encoding utf8NoBOM

  $readme = @(
    '# 当前交付包',
    '',
    "生成时间：$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss zzz')",
    "源码版本：$($rootPackage.version)",
    '',
    '- Android 为 ARM64 预览 APK，使用预览签名，不是正式签名包。',
    '- Windows 安装包未进行代码签名。',
    $(if ($includeEdgeCrx) { '- Edge CRX 使用仓库外的现有签名密钥；其扩展 ID 保持不变。' } else { '- 未找到现有 Edge CRX 签名密钥，仅交付 Edge ZIP；脚本不会自动生成新密钥。' }),
    '- SHA-256 校验值见 `SHA256SUMS.txt`。',
    '- 打包成功不代表完成 Android 真机、WebDAV 现场或安装后验收。',
    ''
  )
  Set-Content -LiteralPath (Join-Path $StageRoot 'README.md') -Value $readme -Encoding utf8NoBOM

  $manifestPackages = foreach ($packageFile in $packageFiles) {
    [pscustomobject]@{
      file = $packageFile.Name
      bytes = $packageFile.Length
      sha256 = (Get-FileHash -LiteralPath $packageFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    }
  }
  [pscustomobject]@{
    generatedAt = (Get-Date).ToString('o')
    nodeVersion = $nodeVersionText
    packages = @($manifestPackages)
  } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $StageRoot 'manifest.json') -Encoding utf8NoBOM

  $deliveryFull = Assert-ArtifactChild $DeliveryRoot '交付目录'
  Copy-PreservedDeliveryContents $deliveryFull $StageRoot
  $packageHashes = @{}
  foreach ($manifestPackage in $manifestPackages) { $packageHashes[$manifestPackage.file] = $manifestPackage.sha256 }

  # Replace the delivery directory only after every new package and preserved file is ready.
  $hadPreviousDelivery = Test-Path -LiteralPath $deliveryFull -PathType Container
  if (Test-Path -LiteralPath $deliveryFull -PathType Leaf) { throw "交付路径已存在但不是目录：$deliveryFull" }
  if ($hadPreviousDelivery) { Move-Item -LiteralPath $deliveryFull -Destination $DeliveryBackupRoot }
  try {
    Move-Item -LiteralPath $StageRoot -Destination $deliveryFull
    foreach ($packageFile in $packageFiles) {
      $deliveredPath = Join-Path $deliveryFull $packageFile.Name
      if (-not (Test-Path -LiteralPath $deliveredPath -PathType Leaf)) { throw "交付包替换后文件缺失：$($packageFile.Name)" }
      $actualHash = (Get-FileHash -LiteralPath $deliveredPath -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($packageHashes[$packageFile.Name] -ne $actualHash) { throw "交付包替换后哈希不匹配：$($packageFile.Name)" }
    }
  } catch {
    if ((Test-Path -LiteralPath $deliveryFull) -and -not (Test-Path -LiteralPath $StageRoot)) {
      Move-Item -LiteralPath $deliveryFull -Destination $StageRoot
    }
    if ($hadPreviousDelivery -and (Test-Path -LiteralPath $DeliveryBackupRoot) -and -not (Test-Path -LiteralPath $deliveryFull)) {
      Move-Item -LiteralPath $DeliveryBackupRoot -Destination $deliveryFull
    }
    throw
  }

  if ($hadPreviousDelivery -and (Test-Path -LiteralPath $DeliveryBackupRoot)) {
    $verifiedBackup = Assert-ArtifactChild $DeliveryBackupRoot '交付目录备份'
    Remove-Item -LiteralPath $verifiedBackup -Recurse -Force
  }

  $deliveryPrefix = $deliveryFull.TrimEnd([char[]]@('\', '/')) + [IO.Path]::DirectorySeparatorChar
  $stagePrefix = $StageRoot.TrimEnd([char[]]@('\', '/')) + [IO.Path]::DirectorySeparatorChar
  $backupPrefix = $DeliveryBackupRoot.TrimEnd([char[]]@('\', '/')) + [IO.Path]::DirectorySeparatorChar
  $oldPackages = Get-ChildItem -LiteralPath $ArtifactsRoot -File -Recurse -Force | Where-Object {
    (Test-DeliveryPackageFile $_) -and
      -not $_.FullName.StartsWith($deliveryPrefix, [StringComparison]::OrdinalIgnoreCase) -and
      -not $_.FullName.StartsWith($stagePrefix, [StringComparison]::OrdinalIgnoreCase) -and
      -not $_.FullName.StartsWith($backupPrefix, [StringComparison]::OrdinalIgnoreCase)
  }
  foreach ($oldPackage in $oldPackages) {
    $oldPackagePath = Assert-ArtifactChild $oldPackage.FullName '历史安装包'
    Write-Host "删除旧安装包：$oldPackagePath" -ForegroundColor Yellow
    Remove-Item -LiteralPath $oldPackagePath -Force
  }

  $remaining = @(Get-ChildItem -LiteralPath $ArtifactsRoot -File -Recurse -Force | Where-Object {
    (Test-DeliveryPackageFile $_) -and
      -not $_.FullName.StartsWith($deliveryPrefix, [StringComparison]::OrdinalIgnoreCase) -and
      -not $_.FullName.StartsWith($stagePrefix, [StringComparison]::OrdinalIgnoreCase) -and
      -not $_.FullName.StartsWith($backupPrefix, [StringComparison]::OrdinalIgnoreCase)
  })
  if ($remaining.Count -gt 0) { throw "仍存在交付目录以外的安装包：$($remaining.FullName -join ', ')" }

  Write-Host ''
  Write-Host "交付包已更新：$deliveryFull" -ForegroundColor Green
  foreach ($packageFile in $packageFiles) { Get-Item -LiteralPath (Join-Path $deliveryFull $packageFile.Name) | Select-Object Name, Length }
} finally {
  if ($hasPreviousOutputDir) { $env:UTPM_ARTIFACTS_DIR = $previousOutputDir }
  else { Remove-Item Env:UTPM_ARTIFACTS_DIR -ErrorAction SilentlyContinue }
  Pop-Location
  if (Test-Path -LiteralPath $StageRoot) {
    $verifiedStage = Assert-ArtifactChild $StageRoot '交付暂存目录'
    Remove-Item -LiteralPath $verifiedStage -Recurse -Force
  }
}
