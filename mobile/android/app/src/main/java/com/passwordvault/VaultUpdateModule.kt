package com.passwordvault

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

class VaultUpdateModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "VaultUpdate"
  private val busy = AtomicBoolean()
  private val client by lazy {
    OkHttpClient.Builder().followRedirects(false).callTimeout(5, TimeUnit.MINUTES).build()
  }
  private val supportedHosts = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com")
  private val versionPattern = Regex("[0-9]{1,8}\\.[0-9]{1,8}\\.[0-9]{1,8}")

  @Suppress("DEPRECATION")
  private fun installed() = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)

  private fun supported() = context.packageName == "com.passwordvault" &&
    context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0 &&
    Build.SUPPORTED_ABIS.contains("arm64-v8a")

  @ReactMethod fun getInfo(promise: Promise) {
    try {
      promise.resolve(Arguments.createMap().apply {
        putString("version", installed().versionName ?: "")
        putBoolean("supported", supported())
      })
    } catch (_: Exception) {
      promise.reject("UPDATE_INFO", "无法读取当前应用版本")
    }
  }

  @Suppress("DEPRECATION")
  private fun versionCode(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

  private fun download(version: String, digest: String, size: Long, partial: File) {
    val artifact = "password-vault-android-v$version-arm64-v8a.apk"
    var url = "https://github.com/JinSheng-oam/jin-password-vault/releases/download/v$version/$artifact".toHttpUrl()
    repeat(5) {
      require(url.isHttps && url.host in supportedHosts && url.port == 443) { "更新下载地址异常" }
      client.newCall(Request.Builder().url(url).build()).execute().use { response ->
        if (response.isRedirect) {
          url = response.header("Location")?.let { url.resolve(it) } ?: error("更新下载地址异常")
          return@use
        }
        if (!response.isSuccessful) throw IOException("下载更新失败（HTTP ${response.code}）")
        val body = response.body ?: throw IOException("更新下载内容为空")
        val hash = MessageDigest.getInstance("SHA-256")
        var bytes = 0L
        body.byteStream().use { input ->
          partial.outputStream().use { output ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              bytes += count
              require(bytes <= size) { "下载文件超出预期大小" }
              hash.update(buffer, 0, count)
              output.write(buffer, 0, count)
            }
          }
        }
        val actual = hash.digest().joinToString("") { "%02x".format(it) }
        require(bytes == size && actual == digest) { "安装包校验失败，请重新检查更新" }
        return
      }
    }
    throw IOException("更新下载重定向过多")
  }

  @Suppress("DEPRECATION")
  private fun verifyApk(file: File, version: String) {
    val current = installed()
    val update = context.packageManager.getPackageArchiveInfo(file.absolutePath, PackageManager.GET_SIGNATURES)
      ?: error("无法读取安装包信息")
    require(update.packageName == context.packageName && update.versionName == version &&
      versionCode(update) > versionCode(current)) { "安装包不是当前应用的较新版本" }
    val certificate = current.signatures?.toSet().orEmpty()
    require(certificate.isNotEmpty() && update.signatures?.toSet() == certificate) {
      "安装包签名与当前应用不一致"
    }
  }

  @ReactMethod fun install(version: String, digest: String, size: Double, promise: Promise) {
    if (!supported() || !versionPattern.matches(version) || !Regex("[0-9a-f]{64}").matches(digest) ||
      size < 1 || size > 512 * 1024 * 1024 || size != size.toLong().toDouble()) {
      return promise.reject("UPDATE_INVALID", "当前版本或安装包不支持应用内更新")
    }
    if (!busy.compareAndSet(false, true)) return promise.reject("UPDATE_BUSY", "正在下载更新")
    Thread {
      val folder = File(context.cacheDir, "updates")
      val partial = File(folder, "update-part.apk")
      val apk = File(folder, "update.apk")
      try {
        if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
          context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          promise.resolve("permission")
          return@Thread
        }
        folder.mkdirs()
        download(version, digest, size.toLong(), partial)
        verifyApk(partial, version)
        check(partial.renameTo(apk)) { "无法保存更新安装包" }
        val uri = FileProvider.getUriForFile(context, context.packageName + ".update", apk)
        context.startActivity(Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, "application/vnd.android.package-archive")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
        promise.resolve("installer")
      } catch (failure: Exception) {
        promise.reject("UPDATE_INSTALL", failure.message ?: "安装更新失败，请重试")
      } finally {
        partial.delete()
        busy.set(false)
      }
    }.start()
  }
}
