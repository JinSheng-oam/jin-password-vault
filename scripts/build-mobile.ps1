#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateSet('preview', 'release', 'debug')][string]$Variant = 'preview',
    [string]$SdkPath = '',
    [string]$JdkPath = $env:JAVA_HOME,
    [ValidateSet('arm64-v8a', 'x86_64', 'armeabi-v7a')][string]$Architecture = 'arm64-v8a'
)
$ErrorActionPreference = 'Stop'
$taskProject = Split-Path -Parent $PSScriptRoot
$taskToolsRoot = Join-Path $taskProject 'tmp\android-toolchain'
function Resolve-TaskToolPath([string]$LocalPath, [string]$CompatibilityPath) {
    if (Test-Path -LiteralPath $CompatibilityPath) {
        $taskLink = Get-Item -LiteralPath $CompatibilityPath -Force
        if ($taskLink.LinkType -eq 'Junction' -and [IO.Path]::GetFullPath(@($taskLink.Target)[0]).TrimEnd('\') -eq [IO.Path]::GetFullPath($LocalPath).TrimEnd('\')) {
            return $CompatibilityPath
        }
    }
    return $LocalPath
}
if (-not $JdkPath) {
    $JdkPath = Join-Path $taskToolsRoot 'jdk'
    if (-not (Test-Path -LiteralPath (Join-Path $JdkPath 'bin\javac.exe'))) {
        $compiler = Get-Command javac.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($compiler) { $JdkPath = Split-Path -Parent (Split-Path -Parent $compiler.Source) }
    }
}
if (-not $SdkPath) {
    $SdkPath = Resolve-TaskToolPath (Join-Path $taskToolsRoot 'sdk') "$env:USERPROFILE\.codex\android-sdk"
    if (-not (Test-Path -LiteralPath (Join-Path $SdkPath 'platforms\android-37.0\android.jar'))) {
        if ($env:ANDROID_HOME) { $SdkPath = $env:ANDROID_HOME }
        elseif ($env:ANDROID_SDK_ROOT) { $SdkPath = $env:ANDROID_SDK_ROOT }
    }
}
if (-not (Test-Path -LiteralPath (Join-Path $JdkPath 'bin\java.exe') -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $JdkPath 'bin\javac.exe') -PathType Leaf)) {
    throw '未找到完整 JDK，请设置 JAVA_HOME 或用 -JdkPath 指定 JDK 17 或更高版本目录。'
}
if (-not (Test-Path -LiteralPath (Join-Path $SdkPath 'platforms\android-37.0\android.jar') -PathType Leaf)) {
    throw '缺少 Android SDK Platform 37.0，请设置 ANDROID_HOME 或用 -SdkPath 指定 SDK 目录。'
}
$JdkPath = (Resolve-Path -LiteralPath $JdkPath).Path
$SdkPath = (Resolve-Path -LiteralPath $SdkPath).Path
$taskJava = Join-Path $JdkPath 'bin\java.exe'
$env:GRADLE_USER_HOME = Resolve-TaskToolPath (Join-Path $taskToolsRoot 'gradle') "$env:USERPROFILE\.gradle"
$env:ANDROID_USER_HOME = Join-Path $taskToolsRoot 'android-user'
$env:npm_config_cache = Join-Path $taskToolsRoot 'npm-cache'
$env:TEMP = Resolve-TaskToolPath (Join-Path $taskToolsRoot 'temp') "$env:USERPROFILE\.codex\utpm-android-temp"
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP, $env:ANDROID_USER_HOME | Out-Null
$taskAndroid = Join-Path $taskProject 'mobile\android'
if ($Variant -eq 'release') {
    foreach ($taskName in @('UTPM_KEYSTORE', 'UTPM_STORE_PASSWORD', 'UTPM_KEY_ALIAS', 'UTPM_KEY_PASSWORD')) {
        if (-not [Environment]::GetEnvironmentVariable($taskName)) { throw "正式签名构建缺少环境变量 $taskName" }
    }
    $taskKeystore = [IO.Path]::GetFullPath($env:UTPM_KEYSTORE)
    if ($taskKeystore.StartsWith($taskProject + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw '签名密钥必须保存在仓库外。' }
    if (-not (Test-Path -LiteralPath $taskKeystore)) { throw '签名密钥文件不存在。' }
}
$env:JAVA_HOME = $JdkPath
$env:ANDROID_HOME = $SdkPath
$taskJavaArgs = @('-Dorg.gradle.appname=gradlew', "-Dorg.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Djava.io.tmpdir=$env:TEMP")
if ($env:HTTPS_PROXY) {
    $taskProxy = [uri]$env:HTTPS_PROXY
    if ($taskProxy.UserInfo) { throw '构建脚本不将代理密码放进进程参数，请使用不含凭据的本地代理。' }
    $taskJavaArgs += @("-Dhttps.proxyHost=$($taskProxy.Host)", "-Dhttps.proxyPort=$($taskProxy.Port)", "-Dhttp.proxyHost=$($taskProxy.Host)", "-Dhttp.proxyPort=$($taskProxy.Port)")
}
$taskVariantName = $Variant.Substring(0, 1).ToUpperInvariant() + $Variant.Substring(1)
$taskJavaArgs += @('-classpath', 'gradle\wrapper\gradle-wrapper.jar', 'org.gradle.wrapper.GradleWrapperMain', ":app:assemble$taskVariantName", ":app:testDebugUnitTest", "-PreactNativeArchitectures=$Architecture", '--console=plain')
Push-Location -LiteralPath $taskAndroid
try {
    & $taskJava @taskJavaArgs
    if ($LASTEXITCODE -ne 0) { throw "Android 构建或测试失败，退出码 $LASTEXITCODE" }
} finally { Pop-Location }
$taskBuilt = Join-Path $taskAndroid "app\build\outputs\apk\$Variant\app-$Variant.apk"
if (-not (Test-Path -LiteralPath $taskBuilt)) { throw '没有生成可安装的已签名 APK。' }
$taskArtifacts = Join-Path $taskProject 'artifacts'
New-Item -ItemType Directory -Force -Path $taskArtifacts | Out-Null
$taskVersionMatch = [regex]::Match((Get-Content -LiteralPath (Join-Path $taskAndroid 'app\build.gradle') -Raw), 'versionName\s+"([^"]+)"')
if (-not $taskVersionMatch.Success) { throw '无法读取 Android 版本，未覆盖已有 APK。' }
$taskVersion = $taskVersionMatch.Groups[1].Value
$taskOutput = Join-Path $taskArtifacts "password-vault-$taskVersion-$Variant-$Architecture.apk"
Copy-Item -LiteralPath $taskBuilt -Destination $taskOutput -Force
Get-FileHash -LiteralPath $taskOutput -Algorithm SHA256 | Select-Object Path, Hash
