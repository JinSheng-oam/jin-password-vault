package com.passwordvault

import com.passwordvault.VaultCrypto.hex
import com.passwordvault.VaultCrypto.bytes
import com.passwordvault.VaultCrypto.canonical
import com.passwordvault.VaultCrypto.header
import com.passwordvault.VaultCrypto.encrypt
import com.passwordvault.VaultCrypto.decrypt
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.app.Activity
import android.graphics.BitmapFactory
import java.io.File
import com.google.zxing.integration.android.IntentIntegrator
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.bouncycastle.crypto.generators.SCrypt
import org.json.JSONObject
import org.bouncycastle.crypto.generators.OpenBSDBCrypt
import java.net.URI
import android.net.ConnectivityManager
import android.net.Network
import java.security.KeyStore
import java.security.SecureRandom
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** All secret keys remain in the native session, not in JS or ordinary preferences. */
class VaultModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), LifecycleEventListener {
  private class VaultFailure(val code: String, override val message: String) : Exception(message)
  private val worker = Executors.newSingleThreadExecutor()
  private val networkWorker = Executors.newSingleThreadExecutor()
  private val networkReadWorker = Executors.newFixedThreadPool(4)
  private val handler = Handler(Looper.getMainLooper())
  private val random = SecureRandom()
  private var sessionKey: ByteArray? = null
  private var sessionHeader: JSONObject? = null
  private var sessionGeneration = 0L
  private var expires = 0L
  private var failures = 0
  private var cooldown = 0L
  @Volatile private var pendingConnection: JSONObject? = null
  private var biometricPrompt: BiometricPrompt? = null
  private var biometricActive = false
  @Volatile private var scanPromise: Promise? = null
  @Volatile private var scanMode: String = "pairing"
  @Volatile private var internalScanActive: Boolean = false
  private fun takeScanRequest(): Pair<Promise, String>? = synchronized(this) {
    val pending = scanPromise
    val mode = scanMode
    scanPromise = null
    scanMode = "pairing"
    internalScanActive = false
    pending?.let { it to mode }
  }
  private fun takeScanPromise(): Promise? = takeScanRequest()?.first
  private var filePromise: Promise? = null
  private var fileContent: String? = null
  private val scanListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode == 6401 || requestCode == 6402 || requestCode == 6403 || requestCode == 6404) {
        val promise = filePromise ?: return
        val content = fileContent
        filePromise = null; fileContent = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
        worker.execute {
          try {
            if (requestCode == 6401) {
              val output = ctx.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("无法写入文件")
              output.use { it.write((content ?: throw IllegalStateException("备份已取消")).toByteArray(Charsets.UTF_8)) }
              promise.resolve(true)
            } else if (requestCode == 6403) {
              val input = ctx.contentResolver.openInputStream(uri) ?: throw IllegalStateException("无法读取图片")
              val stamp = System.currentTimeMillis()
              val tmpFile = File(ctx.filesDir, "custom_bg_tmp_$stamp")
              try {
                input.use { stream ->
                  tmpFile.outputStream().use { out ->
                    val chunk = ByteArray(8192)
                    var total = 0L
                    while (true) {
                      val count = stream.read(chunk)
                      if (count < 0) break
                      total += count
                      if (total > 20L * 1024 * 1024) throw IllegalArgumentException("背景图片不能超过 20 MB")
                      out.write(chunk, 0, count)
                    }
                  }
                }
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(tmpFile.absolutePath, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                  throw IllegalArgumentException("所选文件不是有效的图片")
                }
                ctx.filesDir.listFiles { _, name -> name.startsWith("custom_background_") }?.forEach { it.delete() }
                val dest = File(ctx.filesDir, "custom_background_$stamp.img")
                if (!tmpFile.renameTo(dest)) {
                  tmpFile.copyTo(dest, overwrite = true)
                  tmpFile.delete()
                }
                promise.resolve("file://${dest.absolutePath}")
              } catch (e: Exception) {
                tmpFile.delete()
                throw e
              }
            } else if (requestCode == 6404) {
              val input = ctx.contentResolver.openInputStream(uri) ?: throw IllegalStateException("无法读取文件")
              val buffer = java.io.ByteArrayOutputStream()
              input.use {
                val chunk = ByteArray(8192)
                while (true) {
                  val count = it.read(chunk)
                  if (count < 0) break
                  if (buffer.size().toLong() + count > 2L * 1024 * 1024) throw IllegalArgumentException("导入文件超过 2 MB")
                  buffer.write(chunk, 0, count)
                }
              }
              promise.resolve(buffer.toString("UTF-8").removePrefix("\uFEFF"))
            } else {
              val input = ctx.contentResolver.openInputStream(uri) ?: throw IllegalStateException("无法读取文件")
              val buffer = java.io.ByteArrayOutputStream()
              input.use {
                val chunk = ByteArray(8192)
                while (true) {
                  val count = it.read(chunk)
                  if (count < 0) break
                  if (buffer.size().toLong() + count > 64L * 1024 * 1024) throw IllegalArgumentException("备份文件超过 64 MB")
                  buffer.write(chunk, 0, count)
                }
              }
              promise.resolve(buffer.toString("UTF-8").removePrefix("\uFEFF"))
            }
          } catch (_: Exception) { promise.reject("BACKUP_FILE_FAILED", "加密文件读写失败，请检查文件大小和存储权限") }
        }
        return
      }
      val result = IntentIntegrator.parseActivityResult(requestCode, resultCode, data) ?: return
      val request = takeScanRequest()
      if (request == null) {
        if (result.contents?.startsWith("utpm-pair:") == true && ctx.hasActiveReactInstance()) {
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("VaultPairingScanReady", null)
        }
        return
      }
      val (promise, mode) = request
      val content = result.contents
      if (mode == "totp") {
        if (content == null) promise.reject("TOTP_SCAN_CANCELLED", "已取消扫描")
        else if (content.length > 8192) promise.reject("TOTP_INVALID", "二维码内容过长，请扫描两步验证或迁移二维码")
        else promise.resolve(content)
      } else {
        if (content == null) promise.reject("PAIR_SCAN_CANCELLED", "已取消扫描，可手动填写连接")
        else if (!content.startsWith("utpm-pair:") || content.length > 8000) promise.reject("PAIR_INVALID", "这不是电脑插件生成的配对码")
        else promise.resolve(content)
      }
    }
  }
  private val prefs = ctx.getSharedPreferences("vault-security", Context.MODE_PRIVATE)
  private val bgDelayOptions = setOf(0L, 30000L, 60000L, 300000L, -1L)
  @Volatile private var pausedAt = 0L
  private val bgLockTask = Runnable { clearSession() }
  private fun bgLockDelay(): Long = prefs.getLong("bg-lock-delay-ms", 30000L)
  private fun autofillCopyTotp(): Boolean = prefs.getBoolean("autofill-copy-totp", false)
  private val expiryTask = Runnable { synchronized(this) { if (sessionKey != null && SystemClock.elapsedRealtime() >= expires) clearSession() } }
  private val store = object : SQLiteOpenHelper(ctx, "password-vault.db", null, 1) {
    override fun onConfigure(db: SQLiteDatabase) {
      super.onConfigure(db)
      db.enableWriteAheadLogging()
    }
    override fun onCreate(db: SQLiteDatabase) { db.execSQL("CREATE TABLE vault (id TEXT PRIMARY KEY, envelope TEXT NOT NULL)") }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}
  }
  private val connectivity = ctx.getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as ConnectivityManager
  private val networkCallback = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) {
      if (ctx.hasActiveReactInstance()) ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("VaultNetworkAvailable", null)
    }
  }
  init {
    ctx.addLifecycleEventListener(this); ctx.addActivityEventListener(scanListener)
    connectivity.registerDefaultNetworkCallback(networkCallback)
  }
  override fun getName() = "VaultNative"
  private fun task(promise: Promise, network: Boolean = false, parallelRead: Boolean = false, action: () -> Any?) {
    val generation = synchronized(this) { sessionGeneration }
    val executor = when {
      parallelRead -> networkReadWorker
      network -> networkWorker
      else -> worker
    }
    executor.execute {
      try {
        if (generation != synchronized(this) { sessionGeneration }) throw VaultFailure("VAULT_LOCKED", "密码库已锁定，请重新解锁")
        val result = action()
        if (generation != synchronized(this) { sessionGeneration }) throw VaultFailure("VAULT_LOCKED", "密码库已锁定，请重新解锁")
        promise.resolve(result)
      } catch (error: VaultFailure) { promise.reject(error.code, error.message) }
      catch (_: javax.net.ssl.SSLException) { promise.reject("SYNC_TLS", "服务器证书或 TLS 连接异常，请检查证书配置") }
      catch (_: java.net.SocketTimeoutException) { promise.reject("SYNC_TIMEOUT", "WebDAV 连接超时，将自动重试") }
      catch (_: java.io.IOException) { promise.reject(if (network) "SYNC_NETWORK" else "LOCAL_STORAGE_FAILED", if (network) "WebDAV 网络连接中断，将自动重试" else "本地文件读写失败，请检查存储空间") }
      catch (_: javax.crypto.AEADBadTagException) { promise.reject("AUTH_FAILED", "密文认证失败：数据被修改或加密格式不兼容，请更新两端并重新下载") }
      catch (_: java.security.GeneralSecurityException) { promise.reject("SECURITY_STORE_FAILED", "设备安全存储或加密操作失败，请重试；仍失败时检查设备密钥状态") }
      catch (_: org.json.JSONException) { promise.reject("FORMAT_INVALID", "密码库或连接数据格式异常") }
      catch (_: android.database.sqlite.SQLiteBlobTooBigException) { promise.reject("LOCAL_STORAGE_FAILED", "手机本地密码库数据过大，无法一次性读取，请更新应用后重试") }
      catch (_: android.database.sqlite.SQLiteException) { promise.reject("LOCAL_STORAGE_FAILED", "手机本地密码库读写失败，请检查应用存储空间后重试") }
      catch (_: IndexOutOfBoundsException) { promise.reject("FORMAT_INVALID", "密码库或加密字段格式异常，请在电脑端重新初始化手机同步") }
      catch (_: IllegalArgumentException) { promise.reject("FORMAT_INVALID", "密码库格式不兼容，请在电脑端重新初始化手机同步") }
      catch (_: IllegalStateException) { promise.reject("VAULT_STATE_INVALID", "密码库状态已变化，请返回连接页面后重新连接") }
      catch (_: Exception) { promise.reject("VAULT_ERROR", "操作失败，请检查密码、网络、证书或密码库格式") }
    }
  }
  private fun clearSession(notify: Boolean = true) {
    handler.removeCallbacks(expiryTask)
    handler.removeCallbacks(bgLockTask)
    pausedAt = 0L
    VaultTotpBridge.clear()
    synchronized(this) {
      sessionKey?.fill(0); sessionKey = null; sessionHeader = null; expires = 0; sessionGeneration++
    }
    if (notify && ctx.hasActiveReactInstance()) ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("VaultLocked", null)
  }
  private fun key(): ByteArray = synchronized(this) {
    if (sessionKey == null || SystemClock.elapsedRealtime() >= expires) { clearSession(); throw IllegalStateException() }
    sessionKey!!.clone()
  }
  private fun setSession(key: ByteArray, meta: JSONObject) {
    synchronized(this) {
      sessionKey?.fill(0); sessionKey = key.clone(); sessionHeader = meta; expires = SystemClock.elapsedRealtime() + 300000
    }
    handler.removeCallbacks(expiryTask)
    handler.postDelayed(expiryTask, 300000)
  }
  private fun nativeKey(alias: String, biometric: Boolean): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getKey(alias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
    if (biometric) {
      spec.setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true)
      if (android.os.Build.VERSION.SDK_INT >= 30) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
    }
    generator.init(spec.build())
    return generator.generateKey()
  }
  private fun encryptedConnection(connection: JSONObject): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, nativeKey("utpm-connection", false))
    val encrypted = cipher.doFinal(connection.toString().toByteArray(Charsets.UTF_8))
    return Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP)
  }
  private fun saveConnection(connection: JSONObject) {
    val previous = runCatching { storedConnection() }.getOrNull()
    store.writableDatabase.execSQL("INSERT OR REPLACE INTO vault(id,envelope) VALUES('connection',?)", arrayOf(encryptedConnection(connection)))
    revokeSupersededSelfhost(previous, connection)
  }
  private fun connection(): JSONObject {
    pendingConnection?.let { return JSONObject(it.toString()) }
    return storedConnection()
  }
  private fun storedConnection(): JSONObject {
    val sealed = VaultDb.readEnvelope(store.readableDatabase, "connection") ?: throw VaultFailure("CONNECTION_MISSING", "请先配置 WebDAV 连接")
    val value = Base64.decode(sealed, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, nativeKey("utpm-connection", false), GCMParameterSpec(128, value.copyOfRange(0, 12)))
    return JSONObject(String(cipher.doFinal(value.copyOfRange(12, value.size)), Charsets.UTF_8))
  }
  private fun revokeSupersededSelfhost(previous: JSONObject?, next: JSONObject) {
    if (previous == null || previous.optString("provider") != "selfhost") return
    val token = previous.optString("token")
    if (token == next.optString("token") || !token.matches(Regex("[A-Za-z0-9_-]{43}"))) return
    val origin = previous.optString("url").trimEnd('/')
    networkWorker.execute {
      runCatching {
        val uri = URI(origin)
        require(uri.scheme == "https" && uri.host != null && uri.rawPath.isEmpty() && uri.userInfo == null && uri.query == null && uri.fragment == null)
        VaultHttp.request("POST", "$origin/api/v1/auth/logout", JSONObject().put("Authorization", "Bearer $token"), "", "", "", true)
      }
    }
  }
  @ReactMethod fun getConnection(promise: Promise) = task(promise) {
    try { val config = connection(); config.remove("password"); config.remove("token"); config.toString() } catch (error: VaultFailure) { if (error.code == "CONNECTION_MISSING") null else throw error }
  }
  @ReactMethod fun configure(configJson: String, promise: Promise) = task(promise) {
    val config = JSONObject(configJson)
    val uri = URI(config.getString("url"))
    require(uri.scheme == "https" || (uri.scheme == "http" && config.optBoolean("allowHttp")))
    require(uri.userInfo == null && uri.query == null && uri.fragment == null)
    if (config.optString("provider") == "selfhost") {
      require(uri.scheme == "https" && uri.host != null && uri.rawPath in listOf("", "/"))
      require(config.optString("accountId").matches(Regex("[a-f0-9]{32}")) && config.optString("token").matches(Regex("[A-Za-z0-9_-]{43}")))
      config.remove("password")
    }
    if (uri.scheme == "http") require(isPrivate(uri.host))
    pendingConnection = config
    true
  }
  private fun isPrivate(host: String?) = host != null && (host == "localhost" || host == "::1" || host == "[::1]" || host.endsWith(".local") || host.matches(Regex("(127|10)\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+|172\\.(1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+")))
  @ReactMethod fun commitConnection(promise: Promise) = task(promise) {
    key().fill(0)
    pendingConnection?.let { saveConnection(it) }
    pendingConnection = null
    true
  }
  @ReactMethod fun stageConnection(envelopeJson: String, promise: Promise) = task(promise) {
    header(JSONObject(envelopeJson))
    val config = pendingConnection ?: throw VaultFailure("CONNECTION_MISSING", "请先配置 WebDAV 连接")
    val sealed = encryptedConnection(config)
    val db = store.writableDatabase
    db.beginTransaction()
    try {
      db.execSQL("INSERT OR REPLACE INTO vault(id,envelope) VALUES('pending-connection',?)", arrayOf(sealed))
      db.execSQL("INSERT OR REPLACE INTO vault(id,envelope) VALUES('pending-vault',?)", arrayOf(envelopeJson))
      db.setTransactionSuccessful()
    } finally { db.endTransaction() }
    true
  }
  @ReactMethod fun resumeConnection(promise: Promise) = task(promise) {
    val db = store.readableDatabase
    val sealed = VaultDb.readEnvelope(db, "pending-connection")
    val envelope = VaultDb.readEnvelope(db, "pending-vault")
    if (sealed == null || envelope == null) null else {
      val value = Base64.decode(sealed, Base64.NO_WRAP)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, nativeKey("utpm-connection", false), GCMParameterSpec(128, value.copyOfRange(0, 12)))
      pendingConnection = JSONObject(String(cipher.doFinal(value.copyOfRange(12, value.size)), Charsets.UTF_8))
      header(JSONObject(envelope))
      envelope
    }
  }
  @ReactMethod fun cancelConnection(promise: Promise) = task(promise) {
    pendingConnection = null
    store.writableDatabase.delete("vault", "id IN ('pending-connection','pending-vault')", null)
    true
  }
  @ReactMethod fun readLocal(promise: Promise) = task(promise) {
    VaultDb.readEnvelope(store.readableDatabase, "local")
  }
  @ReactMethod fun unlock(envelopeJson: String, password: String, promise: Promise) = task(promise) {
    openWithPassword(envelopeJson, password, true)
  }
  @ReactMethod fun createSession(password: String, vaultId: String, epoch: String, protocol: Int, promise: Promise) = task(promise) {
    require(password.length >= 8)
    require(vaultId.matches(Regex("[a-zA-Z0-9-]{8,100}")) && epoch.matches(Regex("[a-zA-Z0-9-]{8,100}")))
    require(protocol in 1..3)
    val saltBytes = ByteArray(16).also { random.nextBytes(it) }
    val passwordHash = org.mindrot.jbcrypt.BCrypt.hashpw(password, org.mindrot.jbcrypt.BCrypt.gensalt(10, random))
    val meta = JSONObject()
      .put("app", "utpm-mobile-sync")
      .put("protocol", protocol)
      .put("vaultId", vaultId)
      .put("epoch", epoch)
      .put("salt", hex(saltBytes))
      .put("passwordHash", passwordHash)
    header(meta)
    val derived = SCrypt.generate(password.toByteArray(Charsets.UTF_8), saltBytes, 16384, 8, 1, 32)
    try {
      prefs.edit().remove("bio-key").remove("bio-header").apply()
      setSession(derived, meta)
      failures = 0
      cooldown = 0L
      meta.toString()
    } finally {
      derived.fill(0)
    }
  }
  @ReactMethod fun previewBackup(envelopeJson: String, password: String, promise: Promise) = task(promise) {
    openWithPassword(envelopeJson, password, false)
  }
  private fun openWithPassword(envelopeJson: String, password: String, activate: Boolean): String {
    if (SystemClock.elapsedRealtime() < cooldown) throw VaultFailure("UNLOCK_COOLDOWN", "主密码错误次数过多，请稍后重试")
    val generation = synchronized(this) { sessionGeneration }
    val envelope = JSONObject(envelopeJson)
    val meta = header(envelope)
    val hash = meta.getString("passwordHash")
    require(hash.substring(4, 6).toInt() in 4..14)
    if (!OpenBSDBCrypt.checkPassword(hash, password.toByteArray(Charsets.UTF_8))) {
      failures++
      if (failures >= 5) { cooldown = SystemClock.elapsedRealtime() + 30000; failures = 0 }
      throw VaultFailure("PASSWORD_INVALID", "主密码错误，请输入电脑密码库的开门密码")
    }
    val derived = SCrypt.generate(password.toByteArray(Charsets.UTF_8), bytes(meta.getString("salt")), 16384, 8, 1, 32)
    try {
      val content = decrypt(envelope, derived)
      synchronized(this) {
        require(generation == sessionGeneration)
        if (activate) setSession(derived, meta)
      }
      failures = 0
      return content
    } finally { derived.fill(0) }
  }
  @ReactMethod fun decryptEnvelope(envelopeJson: String, promise: Promise) = task(promise) {
    val envelope = JSONObject(envelopeJson)
    val remoteHeader = header(envelope)
    val activeHeader = synchronized(this) { sessionHeader ?: throw IllegalStateException() }
    val comparable = JSONObject(remoteHeader.toString()).put("protocol", activeHeader.getInt("protocol"))
    if (canonical(comparable) != canonical(activeHeader)) {
      if (remoteHeader.optString("vaultId") == activeHeader.getString("vaultId") && remoteHeader.optString("epoch") != activeHeader.getString("epoch")) {
        throw VaultFailure("SYNC_EPOCH_TAKEOVER", "云端密码库已更换主密码与同步代次，请输入新主密码自动接管")
      }
      throw VaultFailure("SYNC_GENERATION_CHANGED", "电脑端已重新建立同步代次，请在手机点击“重新连接 WebDAV”后再同步")
    }
    val current = key()
    try { val result = decrypt(envelope, current); synchronized(this) { if (remoteHeader.getInt("protocol") > activeHeader.getInt("protocol")) sessionHeader = remoteHeader }; result } finally { current.fill(0) }
  }
  @ReactMethod fun encryptEnvelope(content: String, promise: Promise) = task(promise) {
    val current = key()
    try { encrypt(content, current, encryptionHeader(content)) } finally { current.fill(0) }
  }
  @ReactMethod fun verifyCurrentPassword(password: String, promise: Promise) = task(promise) {
    val active = synchronized(this) { sessionHeader ?: throw IllegalStateException() }
    val current = key()
    try {
      val candidate = SCrypt.generate(password.toByteArray(Charsets.UTF_8), bytes(active.getString("salt")), 16384, 8, 1, 32)
      try { java.security.MessageDigest.isEqual(candidate, current) } finally { candidate.fill(0) }
    } finally { current.fill(0) }
  }
  private fun selfhostKey(meta: JSONObject, password: String): ByteArray {
    val salt = meta.getString("salt")
    require(salt.matches(Regex("[a-fA-F0-9]{32}")))
    if (password.isNotEmpty()) return SCrypt.generate(password.toByteArray(Charsets.UTF_8), bytes(salt), 16384, 8, 1, 32)
    val active = synchronized(this) { sessionHeader ?: throw IllegalStateException() }
    if (salt != active.getString("salt")) {
      if (meta.getString("vaultId") == active.getString("vaultId")) throw VaultFailure("SYNC_EPOCH_TAKEOVER", "云端已更换主密码，请输入新主密码接管")
      throw VaultFailure("SYNC_GENERATION_CHANGED", "目标属于其他密码库，本机数据已保留")
    }
    return key()
  }
  @ReactMethod fun sealSelfhost(content: String, metaJson: String, accountId: String, name: String, promise: Promise) = task(promise) {
    val meta = JSONObject(metaJson)
    val current = selfhostKey(meta, "")
    try { VaultCrypto.sealSelfhost(content, current, meta, accountId, name) } finally { current.fill(0) }
  }
  @ReactMethod fun openSelfhost(wireJson: String, metaJson: String, accountId: String, name: String, password: String, promise: Promise) = task(promise) {
    val meta = JSONObject(metaJson)
    val current = selfhostKey(meta, password)
    try { VaultCrypto.openSelfhost(JSONObject(wireJson), current, meta, accountId, name) } finally { current.fill(0) }
  }
  private fun encryptionHeader(content: String): JSONObject = synchronized(this) {
    val meta = sessionHeader ?: throw IllegalStateException()
    val parsed = JSONObject(content)
    val state = parsed.optJSONObject("state") ?: parsed
    require(state.optString("vaultId") == meta.getString("vaultId") && state.optString("epoch") == meta.getString("epoch"))
    val protocol = state.getInt("protocol")
    require(protocol in meta.getInt("protocol")..3)
    JSONObject(meta.toString()).put("protocol", protocol).also { sessionHeader = it }
  }
  @ReactMethod fun saveLocal(content: String, promise: Promise) = task(promise) {
    val current = key()
    try {
      val sealed = encrypt(content, current, encryptionHeader(content))
      val db = store.writableDatabase
      val nextConnection = pendingConnection
      val previous = nextConnection?.let { runCatching { storedConnection() }.getOrNull() }
      val connectionCipher = nextConnection?.let { encryptedConnection(it) }
      db.beginTransaction()
      try {
        db.execSQL("INSERT OR REPLACE INTO vault(id,envelope) VALUES('local',?)", arrayOf(sealed))
        if (connectionCipher != null) db.execSQL("INSERT OR REPLACE INTO vault(id,envelope) VALUES('connection',?)", arrayOf(connectionCipher))
        if (connectionCipher != null) db.delete("vault", "id IN ('pending-connection','pending-vault')", null)
        db.setTransactionSuccessful()
      } finally { db.endTransaction() }
      if (nextConnection != null) {
        pendingConnection = null
        revokeSupersededSelfhost(previous, nextConnection)
      }
      true
    } finally { current.fill(0) }
  }
  private val entryStringFields = listOf(
    "title", "username", "password", "remark", "link", "totp",
    "cardholder", "number", "expMonth", "expYear", "cvv", "pin",
    "content", "fullName", "idNumber", "phone", "email", "address"
  )
  private val passkeyEncryptedFields = listOf(
    "credentialId", "rpId", "rpName", "userHandle",
    "userName", "userDisplayName", "privateKey", "publicKey"
  )
  private fun transformEntryFields(doc: JSONObject, field: (String) -> String) {
    for (i in 0 until entryStringFields.size) {
      val name = entryStringFields[i]
      if (doc.has(name)) doc.put(name, field(doc.optString(name)))
    }
    doc.optJSONArray("passwordHistory")?.let { list ->
      for (i in 0 until list.length()) {
        val item = list.getJSONObject(i)
        item.put("value", field(item.optString("value")))
      }
    }
    doc.optJSONArray("uris")?.let { list ->
      for (i in 0 until list.length()) {
        val item = list.optJSONObject(i) ?: continue
        if (item.has("uri")) item.put("uri", field(item.optString("uri")))
      }
    }
    doc.optJSONArray("customFields")?.let { list ->
      for (i in 0 until list.length()) {
        val item = list.optJSONObject(i) ?: continue
        if (item.has("name")) item.put("name", field(item.optString("name")))
        if (item.has("value")) item.put("value", field(item.optString("value")))
      }
    }
    doc.optJSONArray("passkeys")?.let { list ->
      for (i in 0 until list.length()) {
        val item = list.optJSONObject(i) ?: continue
        for (j in 0 until passkeyEncryptedFields.size) {
          val name = passkeyEncryptedFields[j]
          if (item.has(name)) item.put(name, field(item.optString(name)))
        }
      }
    }
  }
  @ReactMethod fun decryptFields(docJson: String, promise: Promise) = task(promise) {
    val doc = JSONObject(docJson)
    val current = key()
    val keySpec = SecretKeySpec(current, "AES")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    try {
      transformEntryFields(doc) { value -> VaultCrypto.decryptField(value, keySpec, cipher) }
      doc.toString()
    } finally { current.fill(0) }
  }
  @ReactMethod fun decryptFieldsBatch(docsJson: String, promise: Promise) = task(promise) {
    val list = org.json.JSONArray(docsJson)
    val current = key()
    val keySpec = SecretKeySpec(current, "AES")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    try {
      for (i in 0 until list.length()) {
        val doc = list.getJSONObject(i)
        transformEntryFields(doc) { value -> VaultCrypto.decryptField(value, keySpec, cipher) }
      }
      list.toString()
    } finally { current.fill(0) }
  }
  @ReactMethod fun encryptFields(docJson: String, promise: Promise) = task(promise) {
    val doc = JSONObject(docJson)
    val current = key()
    val keySpec = SecretKeySpec(current, "AES")
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    try {
      transformEntryFields(doc) { value -> VaultCrypto.encryptField(value, keySpec, cipher) }
      doc.toString()
    } finally { current.fill(0) }
  }
  @ReactMethod fun randomId(promise: Promise) = task(promise) { hex(ByteArray(16).also { random.nextBytes(it) }) }
  @ReactMethod fun scanPairing(promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null || scanPromise != null) { promise.reject("PAIR_SCAN_BUSY", "相机暂不可用，请稍后重试"); return }
    activity.runOnUiThread {
      PendingPairingScan.take()
      scanMode = "pairing"
      internalScanActive = false
      scanPromise = promise
      try {
        IntentIntegrator(activity).setCaptureActivity(VaultQrCaptureActivity::class.java).setOrientationLocked(false).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE).setPrompt("请将电脑上的二维码完整放入方框内").setBeepEnabled(false).setBarcodeImageEnabled(false).initiateScan()
      } catch (_: Exception) { scanPromise = null; scanMode = "pairing"; promise.reject("PAIR_SCAN_FAILED", "无法打开相机，请检查相机权限") }
    }
  }
  @ReactMethod fun scanTotp(promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null || scanPromise != null) { promise.reject("TOTP_SCAN_BUSY", "相机暂不可用，请稍后重试"); return }
    activity.runOnUiThread {
      PendingPairingScan.take()
      scanMode = "totp"
      internalScanActive = true
      scanPromise = promise
      try {
        IntentIntegrator(activity).setCaptureActivity(VaultQrCaptureActivity::class.java).setOrientationLocked(false).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE).setPrompt("请将动态验证码二维码完整放入方框内").setBeepEnabled(false).setBarcodeImageEnabled(false).initiateScan()
      } catch (_: Exception) { scanPromise = null; scanMode = "pairing"; internalScanActive = false; promise.reject("TOTP_SCAN_FAILED", "无法打开相机，请检查相机权限") }
    }
  }
  @ReactMethod fun takePendingPairingScan(promise: Promise) {
    val result = PendingPairingScan.take()
    if (result != null) {
      takeScanPromise()?.resolve(result)
    }
    promise.resolve(result)
  }
  @ReactMethod fun exportBackupFile(content: String, promise: Promise) {
    try {
      require(content.toByteArray(Charsets.UTF_8).size <= 64 * 1024 * 1024)
      val backup = JSONObject(content)
      require(backup.optString("type") == "utpm-encrypted-backup" && backup.getJSONObject("envelope").has("ciphertext"))
      val activity = ctx.currentActivity ?: throw IllegalStateException("应用未就绪")
      if (filePromise != null) throw IllegalStateException("已有文件操作进行中")
      filePromise = promise; fileContent = content
      activity.runOnUiThread {
        try { activity.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply { addCategory(Intent.CATEGORY_OPENABLE); type = "application/json"; putExtra(Intent.EXTRA_TITLE, "password-vault-backup-${System.currentTimeMillis()}.json") }, 6401) }
        catch (_: Exception) { filePromise = null; fileContent = null; promise.reject("BACKUP_FILE_FAILED", "无法打开系统文件保存器") }
      }
    } catch (_: Exception) { promise.reject("BACKUP_FILE_FAILED", "无法导出加密备份，或已有文件操作进行中") }
  }
  @ReactMethod fun importBackupFile(promise: Promise) {
    try {
      val activity = ctx.currentActivity ?: throw IllegalStateException("应用未就绪")
      if (filePromise != null) throw IllegalStateException("已有文件操作进行中")
      filePromise = promise; fileContent = null
      activity.runOnUiThread {
        try { activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { addCategory(Intent.CATEGORY_OPENABLE); type = "application/json" }, 6402) }
        catch (_: Exception) { filePromise = null; promise.reject("BACKUP_FILE_FAILED", "无法打开系统文件选择器") }
      }
    } catch (_: Exception) { promise.reject("BACKUP_FILE_FAILED", "无法选择备份，或已有文件操作进行中") }
  }
  @ReactMethod fun pickBackgroundImage(promise: Promise) {
    try {
      val activity = ctx.currentActivity ?: throw IllegalStateException("应用未就绪")
      if (filePromise != null) throw IllegalStateException("已有文件操作进行中")
      filePromise = promise; fileContent = null
      activity.runOnUiThread {
        try { activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { addCategory(Intent.CATEGORY_OPENABLE); type = "image/*" }, 6403) }
        catch (_: Exception) { filePromise = null; promise.reject("BG_IMAGE_FAILED", "无法打开系统图片选择器") }
      }
    } catch (_: Exception) { promise.reject("BG_IMAGE_FAILED", "无法选择背景图片，或已有文件操作进行中") }
  }
  @ReactMethod fun clearBackgroundImage(promise: Promise) = task(promise) {
    ctx.filesDir.listFiles { _, name -> name.startsWith("custom_background_") }?.forEach { it.delete() }
    true
  }
  @ReactMethod fun setPredictiveBackState(enabled: Boolean, canGoBack: Boolean, promise: Promise) {
    (ctx.currentActivity as? MainActivity)?.updatePredictiveBack(enabled, canGoBack)
    promise.resolve(true)
  }
  @ReactMethod fun decodePairing(code: String, password: String, promise: Promise) = task(promise) {
    if (!code.startsWith("utpm-pair:") || code.length > 8000) throw VaultFailure("PAIR_INVALID", "配对码格式不正确")
    try {
      val envelope = JSONObject(String(Base64.decode(code.removePrefix("utpm-pair:"), Base64.URL_SAFE or Base64.NO_WRAP), Charsets.UTF_8))
      if (envelope.optLong("expiresAt") <= System.currentTimeMillis()) throw VaultFailure("PAIR_EXPIRED", "配对码已过期，请在电脑重新生成")
      if (prefs.contains("pair-used-" + envelope.optString("nonce"))) throw VaultFailure("PAIR_USED", "本设备已使用此配对码，请重新生成")
      VaultPairing.decode(envelope, password).toString()
    } catch (error: VaultFailure) { throw error }
    catch (_: Exception) { throw VaultFailure("PAIR_INVALID", "无法解开配对码，请检查主密码、设备时间或重新生成配对码") }
  }
  @ReactMethod fun markPairingUsed(nonce: String, expiresAt: Double, promise: Promise) = task(promise) {
    require(nonce.matches(Regex("[a-f0-9]{32}")))
    val editor = prefs.edit()
    prefs.all.forEach { (name, value) -> if (name.startsWith("pair-used-") && (value as? Long ?: Long.MAX_VALUE) < System.currentTimeMillis()) editor.remove(name) }
    require(editor.putLong("pair-used-" + nonce, expiresAt.toLong()).commit())
    true
  }
  @ReactMethod fun generatePassword(length: Int, promise: Promise) = task(promise) {
    require(length in 12..128)
    val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#\$%&*-_+="
    var value: String
    do { value = (1..length).map { alphabet[random.nextInt(alphabet.length)] }.joinToString("") } while (!value.any { it.isUpperCase() } || !value.any { it.isLowerCase() } || !value.any { it.isDigit() } || !value.any { !it.isLetterOrDigit() })
    value
  }
  @ReactMethod fun generatePasswordWithOptions(length: Int, upper: Boolean, lower: Boolean, digits: Boolean, symbols: Boolean, avoidAmbiguous: Boolean, promise: Promise) = task(promise) {
    require(length in 8..128)
    val ambiguous = setOf('I', 'l', '1', 'O', '0', 'o')
    fun filterPool(raw: String): String = if (avoidAmbiguous) raw.filterNot { it in ambiguous } else raw
    val pools = buildList {
      if (upper) add(filterPool("ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
      if (lower) add(filterPool("abcdefghijklmnopqrstuvwxyz"))
      if (digits) add(filterPool("0123456789"))
      if (symbols) add("!@#\$%&*-_+=")
    }.filter { it.isNotEmpty() }
    val activePools = if (pools.isEmpty()) listOf(filterPool("abcdefghijklmnopqrstuvwxyz")) else pools
    val merged = activePools.joinToString("")
    val chars = ArrayList<Char>(length)
    for (pool in activePools) {
      if (chars.size < length) chars.add(pool[random.nextInt(pool.length)])
    }
    while (chars.size < length) {
      chars.add(merged[random.nextInt(merged.length)])
    }
    for (i in chars.lastIndex downTo 1) {
      val j = random.nextInt(i + 1)
      val tmp = chars[i]; chars[i] = chars[j]; chars[j] = tmp
    }
    chars.joinToString("")
  }
  @ReactMethod fun totp(secretText: String, promise: Promise) = task(promise) {
    key().fill(0)
    VaultCrypto.totp(secretText, System.currentTimeMillis() / 1000).toString()
  }
  @ReactMethod fun totpWithConfig(secretText: String, algorithm: String, digits: Int, period: Int, promise: Promise) = task(promise) {
    key().fill(0)
    VaultCrypto.totp(secretText, System.currentTimeMillis() / 1000, algorithm, digits, period).toString()
  }
  @ReactMethod fun pickTotpImportFile(promise: Promise) {
    try {
      val activity = ctx.currentActivity ?: throw IllegalStateException("应用未就绪")
      if (filePromise != null) throw IllegalStateException("已有文件操作进行中")
      filePromise = promise; fileContent = null
      activity.runOnUiThread {
        try {
          activity.startActivityForResult(
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
              addCategory(Intent.CATEGORY_OPENABLE)
              type = "*/*"
            },
            6404,
          )
        } catch (_: Exception) {
          filePromise = null
          fileContent = null
          promise.reject("TOTP_FILE_FAILED", "无法打开系统文件选择器")
        }
      }
    } catch (_: Exception) {
      promise.reject("TOTP_FILE_FAILED", "无法选择导入文件，或已有文件操作进行中")
    }
  }
  @ReactMethod fun totpSteam(secretText: String, promise: Promise) = task(promise) {
    key().fill(0)
    VaultCrypto.totp(secretText, System.currentTimeMillis() / 1000, "SHA1", 5, 30, "steam").toString()
  }
  @ReactMethod fun launchXposedTotpImport(source: String, promise: Promise) {
    try {
      key().fill(0)
    } catch (_: Exception) {
      promise.reject("LOCKED", "请先解锁密码库")
      return
    }
    try {
      VaultTotpBridge.setListener {
        if (ctx.hasActiveReactInstance()) {
          ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("VaultTotpBridgeReady", null)
        }
      }
      val result = VaultTotpBridge.launchExport(ctx, source)
      promise.resolve(result.toString())
    } catch (e: Exception) {
      promise.reject("XPOSED_LAUNCH_FAILED", e.message ?: "无法打开目标应用")
    }
  }
  @ReactMethod fun takePendingXposedTotpImport(promise: Promise) {
    try {
      key().fill(0)
    } catch (_: Exception) {
      VaultTotpBridge.clear()
      promise.resolve(null)
      return
    }
    promise.resolve(VaultTotpBridge.takePending()?.toString())
  }
  @ReactMethod fun cancelXposedTotpImport(promise: Promise) {
    VaultTotpBridge.clear()
    promise.resolve(true)
  }
  @ReactMethod fun probeTotpImportSources(promise: Promise) {
    try {
      key().fill(0)
    } catch (_: Exception) {
      promise.reject("LOCKED", "请先解锁密码库")
      return
    }
    Thread {
      try {
        promise.resolve(VaultTotpImport.probeSources().toString())
      } catch (e: Exception) {
        promise.reject("ROOT_PROBE_FAILED", e.message ?: "检测 Root 权限失败")
      }
    }.start()
  }
  @ReactMethod fun readRootTotpAccounts(source: String, promise: Promise) {
    try {
      key().fill(0)
    } catch (_: Exception) {
      promise.reject("LOCKED", "请先解锁密码库")
      return
    }
    Thread {
      try {
        promise.resolve(VaultTotpImport.readSource(ctx, source).toString())
      } catch (e: Exception) {
        promise.reject("ROOT_IMPORT_FAILED", e.message ?: "读取本地验证器数据失败")
      }
    }.start()
  }
  @ReactMethod fun copy(value: String, promise: Promise) {
    try {
      key().fill(0)
      val clipboard = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val copyToken = "密码库-" + hex(ByteArray(8).also { random.nextBytes(it) })
      val clip = ClipData.newPlainText(copyToken, value)
      if (android.os.Build.VERSION.SDK_INT >= 33) clip.description.extras = android.os.PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
      clipboard.setPrimaryClip(clip)
      handler.postDelayed({
        try {
          val current = clipboard.primaryClip
          if (current != null && current.description.label?.toString() == copyToken && current.itemCount == 1 && current.getItemAt(0).text?.toString() == value) {
            if (android.os.Build.VERSION.SDK_INT >= 28) clipboard.clearPrimaryClip() else clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
          }
        } catch (_: SecurityException) { /* Android may deny background clipboard access. */ }
      }, 30000)
      promise.resolve(true)
    } catch (_: Exception) { promise.reject("LOCKED", "请先解锁密码库") }
  }
  @ReactMethod fun request(method: String, url: String, headersJson: String, body: String, promise: Promise) =
    task(promise, network = true, parallelRead = method == "GET") {
    val config = connection()
    val base = URI(config.getString("url").trimEnd('/') + "/")
    val target = URI(url)
    require(base.scheme == target.scheme && base.host == target.host && base.port == target.port && target.rawPath.startsWith(base.rawPath) && target.userInfo == null && target.query == null && target.fragment == null)
    require(target.scheme == "https" || (config.optBoolean("allowHttp") && isPrivate(target.host)))
    val headers = JSONObject(headersJson)
    val selfhost = config.optString("provider") == "selfhost"
    if (selfhost) {
      require(target.scheme == "https" && target.rawPath.startsWith("/api/v1/sync/"))
      require(method == "GET" || method == "PUT" || (method == "POST" && target.rawPath == "/api/v1/sync/manifest/refs"))
      headers.put("Authorization", "Bearer " + config.getString("token"))
    } else {
      require(method in listOf("GET", "PUT", "MKCOL", "DELETE", "LOCK", "UNLOCK"))
    }
    VaultHttp.request(method, url, headers, body, config.optString("username"), config.optString("password"), selfhost).toString()
  }
  @ReactMethod fun selfhostAuthRequest(url: String, headersJson: String, body: String, promise: Promise) = task(promise, true) {
    val target = URI(url)
    require(target.scheme == "https" && target.host != null && target.userInfo == null && target.query == null && target.fragment == null)
    require(target.rawPath in listOf("/api/v1/auth/login", "/api/v1/auth/password", "/api/v1/auth/logout"))
    VaultHttp.request("POST", url, JSONObject(headersJson), body, "", "", true).toString()
  }
  @ReactMethod fun biometricStatus(promise: Promise) {
    val available = BiometricManager.from(ctx).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
    promise.resolve(JSONObject().put("available", available).put("enabled", prefs.contains("bio-key")).toString())
  }
  @ReactMethod fun getScreenshotAllowed(promise: Promise) { promise.resolve(ScreenshotPolicy.allowed(ctx)) }
  @ReactMethod fun performHaptic(kind: String) {
    val activity = ctx.currentActivity ?: return
    activity.runOnUiThread {
      try {
        val feedback = when (kind) {
          "tick" -> if (android.os.Build.VERSION.SDK_INT >= 34) android.view.HapticFeedbackConstants.SEGMENT_TICK else android.view.HapticFeedbackConstants.CLOCK_TICK
          "light" -> android.view.HapticFeedbackConstants.VIRTUAL_KEY
          "medium" -> android.view.HapticFeedbackConstants.CONTEXT_CLICK
          "warning" -> if (android.os.Build.VERSION.SDK_INT >= 30) android.view.HapticFeedbackConstants.REJECT else android.view.HapticFeedbackConstants.LONG_PRESS
          else -> return@runOnUiThread
        }
        activity.window.decorView.performHapticFeedback(feedback)
      } catch (_: Exception) { /* Touch feedback must never block navigation. */ }
    }
  }
  @ReactMethod fun getDynamicColors(promise: Promise) {
    try {
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
        val lightPrimary = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_accent1_600))
        val lightPrimaryContainer = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_accent1_100))
        val lightSurface = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_neutral1_10))
        val lightOnPrimary = "#FFFFFF"

        val darkPrimary = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_accent1_200))
        val darkPrimaryContainer = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_accent1_700))
        val darkSurface = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_neutral1_900))
        val darkOnPrimary = String.format("#%06X", 0xFFFFFF and ContextCompat.getColor(ctx, android.R.color.system_accent1_800))

        val map = Arguments.createMap().apply {
          putBoolean("supported", true)
          putString("primary", lightPrimary)
          putString("primaryContainer", lightPrimaryContainer)
          putString("surface", lightSurface)
          putString("onPrimary", lightOnPrimary)
          putString("darkPrimary", darkPrimary)
          putString("darkPrimaryContainer", darkPrimaryContainer)
          putString("darkSurface", darkSurface)
          putString("darkOnPrimary", darkOnPrimary)
        }
        promise.resolve(map)
      } else {
        promise.resolve(Arguments.createMap().apply { putBoolean("supported", false) })
      }
    } catch (_: Exception) {
      promise.resolve(Arguments.createMap().apply { putBoolean("supported", false) })
    }
  }
  @ReactMethod fun getThemePreferences(promise: Promise) {
    try {
      promise.resolve(prefs.getString("theme-preferences-v2", null))
    } catch (e: Exception) {
      promise.reject("THEME_PREFS_LOAD_FAILED", e.message)
    }
  }
  @ReactMethod fun saveThemePreferences(preferencesJson: String, promise: Promise) {
    try {
      val success = prefs.edit().putString("theme-preferences-v2", preferencesJson).commit()
      promise.resolve(success)
    } catch (e: Exception) {
      promise.reject("THEME_PREFS_SAVE_FAILED", e.message)
    }
  }
  @ReactMethod fun setScreenshotAllowed(allowed: Boolean, promise: Promise) {
    val activity = ctx.currentActivity
    if (activity == null) { promise.reject("SCREENSHOT_UNAVAILABLE", "应用窗口暂不可用，请稍后重试"); return }
    activity.runOnUiThread {
      try {
        val previous = ScreenshotPolicy.allowed(ctx)
        ScreenshotPolicy.apply(activity.window, allowed)
        if (!prefs.edit().putBoolean(ScreenshotPolicy.KEY, allowed).commit()) {
          ScreenshotPolicy.apply(activity.window, previous)
          throw IllegalStateException()
        }
        promise.resolve(allowed)
      } catch (_: Exception) { promise.reject("SCREENSHOT_SETTING_FAILED", "无法保存截屏设置，请重试") }
    }
  }
  @ReactMethod fun openAutofillSettings(promise: Promise) {
    if (android.os.Build.VERSION.SDK_INT < 26) {promise.reject("AUTOFILL_UNAVAILABLE", "系统自动填充需要 Android 8 或更高版本"); return}
    try {
      val intent = Intent(android.provider.Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE, android.net.Uri.parse("package:" + ctx.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      ctx.startActivity(intent); promise.resolve(true)
    } catch (_: Exception) {promise.reject("AUTOFILL_UNAVAILABLE", "无法打开系统设置，请在系统密码与自动填充设置中选择密码库")}
  }
  @ReactMethod fun disableBiometric(promise: Promise) {
    prefs.edit().remove("bio-key").remove("bio-header").apply()
    try { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry("utpm-biometric") } catch (_: Exception) {}
    promise.resolve(true)
  }
  @ReactMethod fun biometric(enable: Boolean, envelopeJson: String, promise: Promise) {
    val activity = ctx.currentActivity as? FragmentActivity
    if (activity == null || biometricActive) { promise.reject("BIO_UNAVAILABLE", "生物识别暂不可用"); return }
    val generation = synchronized(this) { sessionGeneration }
    activity.runOnUiThread {
      var wrappingKey: ByteArray? = null
      try {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val meta = if (enable) sessionHeader ?: throw IllegalStateException() else header(JSONObject(envelopeJson))
        if (enable) { wrappingKey = key(); cipher.init(Cipher.ENCRYPT_MODE, nativeKey("utpm-biometric", true)) }
        else {
          if (prefs.getString("bio-header", "") != canonical(meta)) {
            throw VaultFailure("BIO_INVALID", "密码库已升级或变更，请先用主密码解锁后重新启用生物识别")
          }
          val encoded = prefs.getString("bio-key", null)
            ?: throw VaultFailure("BIO_INVALID", "尚未启用生物识别或密钥已失效，请先用主密码解锁后重新启用")
          val wrapped = Base64.decode(encoded, Base64.NO_WRAP)
          cipher.init(Cipher.DECRYPT_MODE, nativeKey("utpm-biometric", true), GCMParameterSpec(128, wrapped.copyOfRange(0, 12)))
        }
        biometricActive = true
        val callback = object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationError(code: Int, message: CharSequence) {
            wrappingKey?.fill(0); biometricActive = false; biometricPrompt = null; promise.reject("BIO_CANCELLED", "生物识别未完成，请使用主密码")
          }
          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            try {
              require(generation == synchronized(this@VaultModule) { sessionGeneration })
              val authenticated = result.cryptoObject?.cipher ?: throw IllegalStateException()
              if (enable) {
                val wrapped = authenticated.iv + authenticated.doFinal(wrappingKey ?: throw IllegalStateException())
                require(prefs.edit().putString("bio-key", Base64.encodeToString(wrapped, Base64.NO_WRAP)).putString("bio-header", canonical(meta)).commit())
                promise.resolve(true)
              } else {
                val wrapped = Base64.decode(prefs.getString("bio-key", ""), Base64.NO_WRAP)
                val derived = authenticated.doFinal(wrapped.copyOfRange(12, wrapped.size))
                try { val content = decrypt(JSONObject(envelopeJson), derived); setSession(derived, meta); promise.resolve(content) } finally { derived.fill(0) }
              }
            } catch (_: Exception) { promise.reject("BIO_INVALID", "生物识别密钥失效，请使用主密码重新启用") }
            finally { wrappingKey?.fill(0); biometricActive = false; biometricPrompt = null }
          }
        }
        biometricPrompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(ctx), callback)
        val info = BiometricPrompt.PromptInfo.Builder().setTitle(if (enable) "启用密码库生物识别" else "解锁密码库").setSubtitle("使用设备认证保护密码库密钥").setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG).setNegativeButtonText("使用主密码").build()
        biometricPrompt!!.authenticate(info, BiometricPrompt.CryptoObject(cipher))
      } catch (error: VaultFailure) {
        wrappingKey?.fill(0); biometricActive = false; promise.reject(error.code, error.message)
      } catch (_: android.security.keystore.KeyPermanentlyInvalidatedException) {
        wrappingKey?.fill(0); biometricActive = false; promise.reject("BIO_INVALID", "生物识别密钥已失效，请先用主密码解锁后重新启用生物识别")
      } catch (_: Exception) { wrappingKey?.fill(0); biometricActive = false; promise.reject("BIO_UNAVAILABLE", "设备不支持安全生物识别，请使用主密码") }
    }
  }
  @ReactMethod fun getSecurityPreferences(promise: Promise) {
    promise.resolve(
      JSONObject()
        .put("backgroundLockDelayMs", bgLockDelay())
        .put("autofillCopyTotp", autofillCopyTotp())
        .toString()
    )
  }
  @ReactMethod fun setBackgroundLockDelay(delayMs: Double, promise: Promise) {
    val ms = delayMs.toLong()
    if (ms !in bgDelayOptions) {
      promise.reject("INVALID_OPTION", "不支持的后台锁定延迟设置")
      return
    }
    prefs.edit().putLong("bg-lock-delay-ms", ms).apply()
    promise.resolve(true)
  }
  @ReactMethod fun setAutofillCopyTotp(enabled: Boolean, promise: Promise) {
    prefs.edit().putBoolean("autofill-copy-totp", enabled).apply()
    promise.resolve(true)
  }
  @ReactMethod fun isSessionUnlocked(promise: Promise) {
    val unlocked = synchronized(this) { sessionKey != null && SystemClock.elapsedRealtime() < expires }
    promise.resolve(unlocked)
  }
  @ReactMethod fun lock(promise: Promise) { biometricPrompt?.cancelAuthentication(); clearSession(false); pendingConnection = null; promise.resolve(true) }
  @ReactMethod fun touch(promise: Promise) {
    synchronized(this) { if (sessionKey != null && SystemClock.elapsedRealtime() < expires) expires = SystemClock.elapsedRealtime() + 300000 }
    handler.removeCallbacks(expiryTask)
    handler.postDelayed(expiryTask, 300000)
    promise.resolve(true)
  }
  @ReactMethod fun getDeviceLabel(promise: Promise) {
    try {
      val brand = android.os.Build.BRAND?.trim() ?: ""
      val model = android.os.Build.MODEL?.trim() ?: ""
      val deviceName = try {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N_MR1) {
          android.provider.Settings.Global.getString(ctx.contentResolver, android.provider.Settings.Global.DEVICE_NAME)?.trim() ?: ""
        } else {
          ""
        }
      } catch (_: Exception) {
        ""
      }
      val payload = JSONObject()
        .put("brand", brand)
        .put("model", model)
        .put("host", deviceName)
      promise.resolve(payload.toString())
    } catch (_: Exception) {
      promise.resolve(JSONObject().put("brand", "").put("model", "").put("host", "").toString())
    }
  }
  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}
  override fun onHostResume() {
    internalScanActive = false
    handler.removeCallbacks(bgLockTask)
    val paused = pausedAt
    pausedAt = 0L
    val delay = bgLockDelay()
    if (paused > 0L && delay >= 0L && SystemClock.elapsedRealtime() - paused >= delay) {
      clearSession()
    }
  }
  override fun onHostPause() {
    biometricPrompt?.cancelAuthentication()
    if (internalScanActive) return
    val delay = bgLockDelay()
    handler.removeCallbacks(bgLockTask)
    if (delay == 0L) {
      pausedAt = 0L
      clearSession()
    } else if (delay > 0L) {
      pausedAt = SystemClock.elapsedRealtime()
      handler.postDelayed(bgLockTask, delay)
    } else {
      pausedAt = 0L
    }
  }
  override fun onHostDestroy() { clearSession() }
  override fun invalidate() { clearSession(); connectivity.unregisterNetworkCallback(networkCallback); scanPromise?.reject("PAIR_SCAN_CANCELLED", "已取消扫描"); scanPromise = null; filePromise?.reject("BACKUP_FILE_CANCELLED", "已取消文件操作"); filePromise = null; fileContent = null; worker.shutdownNow(); networkWorker.shutdownNow(); networkReadWorker.shutdownNow(); ctx.removeActivityEventListener(scanListener); ctx.removeLifecycleEventListener(this); super.invalidate() }
}
