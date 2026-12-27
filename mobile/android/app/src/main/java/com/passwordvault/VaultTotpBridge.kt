package com.passwordvault

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import org.json.JSONObject
import java.security.SecureRandom

/** In-memory only bridge holding a short-lived one-shot PendingIntent capture window. */
object VaultTotpBridge {
  const val EXTRA_NONCE = "moxia_export_nonce"
  const val EXTRA_CALLBACK = "moxia_export_callback"
  const val EXTRA_SOURCE = "moxia_export_source"
  const val EXTRA_PAYLOAD = "moxia_export_payload"

  const val PKG_STEAM = "com.valvesoftware.android.steam.community"
  const val PKG_ALIYUN = "com.alibaba.aliyun"

  private const val WINDOW_MS = 2 * 60 * 1000L
  private val random = SecureRandom()

  @Volatile private var armedNonce: String? = null
  @Volatile private var armedSource: String? = null
  @Volatile private var armedUntil: Long = 0L
  @Volatile private var pendingResult: JSONObject? = null
  @Volatile private var listener: (() -> Unit)? = null

  fun setListener(cb: (() -> Unit)?) {
    listener = cb
  }

  private fun generateNonce(): String {
    val bytes = ByteArray(16)
    random.nextBytes(bytes)
    return VaultCrypto.hex(bytes)
  }

  fun launchExport(ctx: Context, source: String): JSONObject {
    val targetPkg = when (source) {
      "steam" -> PKG_STEAM
      "aliyun" -> PKG_ALIYUN
      else -> throw IllegalArgumentException("不支持的 LSPosed 导入来源：$source")
    }
    val launchIntent = ctx.packageManager.getLaunchIntentForPackage(targetPkg)
      ?: throw IllegalStateException(
        if (source == "steam") "未检测到已安装的 Steam App" else "未检测到已安装的阿里云 App",
      )

    val nonce = generateNonce()
    synchronized(this) {
      pendingResult = null
      armedNonce = nonce
      armedSource = source
      armedUntil = SystemClock.elapsedRealtime() + WINDOW_MS
    }

    val receiverIntent = Intent(ctx, VaultTotpBridgeReceiver::class.java).apply {
      setPackage(ctx.packageName)
    }
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_MUTABLE
    } else {
      PendingIntent.FLAG_ONE_SHOT
    }
    val callback = PendingIntent.getBroadcast(
      ctx,
      nonce.hashCode(),
      receiverIntent,
      flags,
    )

    launchIntent.apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      putExtra(EXTRA_NONCE, nonce)
      putExtra(EXTRA_SOURCE, source)
      putExtra(EXTRA_CALLBACK, callback)
    }
    ctx.startActivity(launchIntent)
    return JSONObject()
      .put("source", source)
      .put("targetPackage", targetPkg)
      .put("expiresInMs", WINDOW_MS)
  }

  fun accept(intent: Intent?): Boolean {
    if (intent == null) return false
    val nonce = intent.getStringExtra(EXTRA_NONCE) ?: return false
    val source = intent.getStringExtra(EXTRA_SOURCE) ?: return false
    val payload = intent.getStringExtra(EXTRA_PAYLOAD) ?: return false
    if (payload.length > 512 * 1024) return false

    val accepted = synchronized(this) {
      val now = SystemClock.elapsedRealtime()
      if (armedNonce != nonce || now > armedUntil) {
        false
      } else {
        armedNonce = null
        armedSource = null
        armedUntil = 0L
        pendingResult = JSONObject()
          .put("source", source)
          .put("payload", payload)
          .put("receivedAt", System.currentTimeMillis())
        true
      }
    }
    if (accepted) {
      listener?.invoke()
    }
    return accepted
  }

  fun takePending(): JSONObject? = synchronized(this) {
    val result = pendingResult
    pendingResult = null
    result
  }

  fun clear() = synchronized(this) {
    armedNonce = null
    armedSource = null
    armedUntil = 0L
    pendingResult = null
  }
}
