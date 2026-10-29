#requires -Version 7.0
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$repoRoot = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $repoRoot 'windows/assets/brand-mark.png'
$outputPath = Join-Path $repoRoot 'windows/icon.ico'
$trayOutputPath = Join-Path $repoRoot 'windows/assets/tray-icon.png'
$traySourcePath = Join-Path $repoRoot 'windows/assets/tray-source.png'
$sizes = @(16, 20, 24, 32, 40, 48, 64, 128, 256)
$source = [System.Drawing.Bitmap]::new($sourcePath)
$frames = [System.Collections.Generic.List[object]]::new()

try {
  if ($source.Width -ne $source.Height) {
    throw '品牌图标源文件必须是正方形 PNG。'
  }

  foreach ($size in $sizes) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $stream = [System.IO.MemoryStream]::new()
    try {
      $graphics.Clear([System.Drawing.Color]::Transparent)
      $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
      $graphics.DrawImage($source, 0, 0, $size, $size)
      $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
      $frames.Add([pscustomobject]@{ Size = $size; Bytes = $stream.ToArray() })
    } finally {
      $stream.Dispose()
      $graphics.Dispose()
      $bitmap.Dispose()
    }
  }

  $directoryLength = 6 + (16 * $frames.Count)
  $offset = $directoryLength
  $iconStream = [System.IO.MemoryStream]::new()
  $writer = [System.IO.BinaryWriter]::new($iconStream)
  try {
    $writer.Write([UInt16]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]$frames.Count)
    foreach ($frame in $frames) {
      $dimension = if ($frame.Size -eq 256) { [byte]0 } else { [byte]$frame.Size }
      $writer.Write($dimension)
      $writer.Write($dimension)
      $writer.Write([byte]0)
      $writer.Write([byte]0)
      $writer.Write([UInt16]1)
      $writer.Write([UInt16]32)
      $writer.Write([UInt32]$frame.Bytes.Length)
      $writer.Write([UInt32]$offset)
      $offset += $frame.Bytes.Length
    }
    foreach ($frame in $frames) {
      $writer.Write([byte[]]$frame.Bytes)
    }
    [System.IO.File]::WriteAllBytes($outputPath, $iconStream.ToArray())
    $traySource = [System.Drawing.Bitmap]::new($traySourcePath)
    $trayBitmap = [System.Drawing.Bitmap]::new(256, 256, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $trayGraphics = [System.Drawing.Graphics]::FromImage($trayBitmap)
    try {
      $trayGraphics.Clear([System.Drawing.Color]::Transparent)
      $trayGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $trayGraphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $trayGraphics.DrawImage($traySource, 0, 0, 256, 256)
      $trayBitmap.Save($trayOutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $trayGraphics.Dispose()
      $trayBitmap.Dispose()
      $traySource.Dispose()
    }
  } finally {
    $writer.Dispose()
    $iconStream.Dispose()
  }
} finally {
  $source.Dispose()
}

Write-Host "已从当前品牌 PNG 生成 Windows 图标：$outputPath"
Write-Host "已生成托盘图标：$trayOutputPath"
