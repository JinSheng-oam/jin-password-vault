package com.passwordvault.xposed

import android.app.Activity
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Toast
import de.robv.android.xposed.IXposedHookLoadPackage
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import de.robv.android.xposed.XposedHelpers
import de.robv.android.xposed.callbacks.XC_LoadPackage
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference
import javax.crypto.Cipher

/**
 * Optional LSPosed/Xposed entry loaded strictly inside Steam or Aliyun processes when enabled by the user.
 * Only transfers decrypted OTP secrets back to MoXia via the one-shot PendingIntent supplied at launch.
 */
class VaultXposedEntry : IXposedHookLoadPackage {
  private companion object {
    const val PKG_STEAM = "com.valvesoftware.android.steam.community"
    const val PKG_ALIYUN = "com.alibaba.aliyun"
    const val EXTRA_NONCE = "moxia_export_nonce"
    const val EXTRA_CALLBACK = "moxia_export_callback"
    const val EXTRA_SOURCE = "moxia_export_source"
    const val EXTRA_PAYLOAD = "moxia_export_payload"
    const val ARM_WINDOW_MS = 90_000L
    const val MAX_CIPHER_BYTES = 262_144
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  @Volatile private var pendingCallback: PendingIntent? = null
  @Volatile private var pendingNonce: String? = null
  @Volatile private var pendingSource: String? = null
  @Volatile private var armedUntil: Long = 0L
  @Volatile private var lastActivityRef: WeakReference<Activity>? = null

  @Volatile private var cachedSteamPayload: String? = null
  @Volatile private var cachedAliyunPayload: String? = null
  @Volatile private var aliyunServiceRef: WeakReference<Any>? = null
  @Volatile private var aliyunHookInstalled = false

  override fun handleLoadPackage(lpparam: XC_LoadPackage.LoadPackageParam) {
    when (lpparam.packageName) {
      PKG_STEAM -> {
        installActivityHooks("steam")
        installSteamHooks()
      }
      PKG_ALIYUN -> {
        installActivityHooks("aliyun")
        tryInstallAliyunHooks(lpparam.classLoader)
      }
    }
  }

  private fun extractPendingIntent(intent: Intent?): PendingIntent? {
    if (intent == null) return null
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(EXTRA_CALLBACK, PendingIntent::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(EXTRA_CALLBACK)
    }
  }

  private fun inspectLaunchIntent(activity: Activity, intent: Intent?, expectedSource: String) {
    lastActivityRef = WeakReference(activity)
    if (expectedSource == "aliyun" && !aliyunHookInstalled) {
      tryInstallAliyunHooks(activity.classLoader)
    }
    if (intent == null) return
    val callback = extractPendingIntent(intent) ?: return
    val nonce = intent.getStringExtra(EXTRA_NONCE) ?: return
    val source = intent.getStringExtra(EXTRA_SOURCE) ?: expectedSource
    if (source != expectedSource) return

    // Consume extras so rotation / recreation does not re-trigger.
    intent.removeExtra(EXTRA_CALLBACK)
    intent.removeExtra(EXTRA_NONCE)

    synchronized(this) {
      pendingCallback = callback
      pendingNonce = nonce
      pendingSource = source
      armedUntil = SystemClock.elapsedRealtime() + ARM_WINDOW_MS
    }

    if (expectedSource == "steam") {
      val cached = cachedSteamPayload
      if (cached != null) {
        deliverIfArmed("steam", cached)
      } else {
        showToast(activity, "请在 Steam 内打开「令牌 / Steam Guard」页面以完成导出")
      }
    } else {
      tryQueryAliyunServiceNow()
      val cached = cachedAliyunPayload
      if (cached != null) {
        deliverIfArmed("aliyun", cached)
      } else {
        showToast(activity, "请在阿里云 App 内打开「虚拟 MFA」页面以完成导出")
      }
    }
  }

  private fun deliverIfArmed(source: String, payload: String): Boolean {
    val (callback, nonce) = synchronized(this) {
      val now = SystemClock.elapsedRealtime()
      val cb = pendingCallback
      val n = pendingNonce
      val src = pendingSource
      if (cb == null || n == null || src != source || now > armedUntil) {
        return false
      }
      pendingCallback = null
      pendingNonce = null
      pendingSource = null
      armedUntil = 0L
      cb to n
    }

    val ctx = lastActivityRef?.get() ?: return false
    return try {
      val fillIn = Intent().apply {
        putExtra(EXTRA_SOURCE, source)
        putExtra(EXTRA_NONCE, nonce)
        putExtra(EXTRA_PAYLOAD, payload)
      }
      callback.send(ctx, 0, fillIn)
      val count = try { JSONArray(payload).length() } catch (_: Exception) { 1 }
      showToast(ctx, "已将 $count 条密钥传回墨匣，请返回确认导入")
      true
    } catch (t: Throwable) {
      XposedBridge.log("MoXia TotpBridge send failed: ${t.message}")
      showToast(ctx, "回传墨匣失败，请重新从墨匣发起导入")
      false
    }
  }

  private fun showToast(activity: Activity, msg: String) {
    mainHandler.post {
      try {
        Toast.makeText(activity.applicationContext, msg, Toast.LENGTH_LONG).show()
      } catch (_: Throwable) {}
    }
  }

  private fun installActivityHooks(expectedSource: String) {
    XposedBridge.hookAllMethods(
      Activity::class.java,
      "onResume",
      object : XC_MethodHook() {
        override fun afterHookedMethod(param: MethodHookParam) {
          val activity = param.thisObject as? Activity ?: return
          inspectLaunchIntent(activity, activity.intent, expectedSource)
        }
      },
    )
    XposedBridge.hookAllMethods(
      Activity::class.java,
      "onNewIntent",
      object : XC_MethodHook() {
        override fun afterHookedMethod(param: MethodHookParam) {
          val activity = param.thisObject as? Activity ?: return
          val intent = param.args.firstOrNull() as? Intent ?: return
          inspectLaunchIntent(activity, intent, expectedSource)
        }
      },
    )
  }

  private fun installSteamHooks() {
    XposedBridge.hookAllMethods(
      Cipher::class.java,
      "doFinal",
      object : XC_MethodHook() {
        override fun afterHookedMethod(param: MethodHookParam) {
          val raw = param.result as? ByteArray ?: return
          if (raw.size < 20 || raw.size > MAX_CIPHER_BYTES) return
          var firstIdx = 0
          while (firstIdx < raw.size && raw[firstIdx] <= 32) firstIdx += 1
          if (firstIdx >= raw.size) return
          val firstChar = raw[firstIdx].toInt().toChar()
          if (firstChar != '{' && firstChar != '[') return
          val text = try { String(raw, Charsets.UTF_8) } catch (_: Throwable) { return }
          if (!text.contains("\"shared_secret\"")) return
          val sanitized = sanitizeSteamJson(text) ?: return
          cachedSteamPayload = sanitized
          deliverIfArmed("steam", sanitized)
        }
      },
    )
  }

  private fun sanitizeSteamJson(text: String): String? {
    val result = JSONArray()
    try {
      val trimmed = text.trim()
      val items = if (trimmed.startsWith("[")) JSONArray(trimmed) else JSONArray().put(JSONObject(trimmed))
      for (i in 0 until items.length()) {
        val obj = items.optJSONObject(i) ?: continue
        val shared = obj.optString("shared_secret", "").trim()
        if (shared.isEmpty()) continue
        val out = JSONObject()
          .put("shared_secret", shared)
          .put("account_name", obj.optString("account_name", "").trim())
        val uri = obj.optString("uri", "").trim()
        if (uri.isNotEmpty()) out.put("uri", uri)
        result.put(out)
      }
    } catch (_: Throwable) {
      return null
    }
    return if (result.length() > 0) result.toString() else null
  }

  private fun tryInstallAliyunHooks(classLoader: ClassLoader?) {
    if (aliyunHookInstalled || classLoader == null) return
    val cls = try {
      XposedHelpers.findClassIfExists(
        "com.alibaba.aliyun.module.security.impl.OtpServiceImpl",
        classLoader,
      )
    } catch (_: Throwable) {
      null
    } ?: return
    aliyunHookInstalled = true

    val hook = object : XC_MethodHook() {
      override fun afterHookedMethod(param: MethodHookParam) {
        param.thisObject?.let { aliyunServiceRef = WeakReference(it) }
        val payload = extractAliyunAccounts(param.result) ?: return
        cachedAliyunPayload = payload
        deliverIfArmed("aliyun", payload)
      }
    }
    for (methodName in listOf("getOtpAccount", "loadAccounts", "loadAccountsFromFile")) {
      try {
        XposedBridge.hookAllMethods(cls, methodName, hook)
      } catch (_: Throwable) {}
    }
  }

  private fun tryQueryAliyunServiceNow() {
    val service = aliyunServiceRef?.get() ?: return
    try {
      val list = XposedHelpers.callMethod(service, "getOtpAccount")
      val payload = extractAliyunAccounts(list) ?: return
      cachedAliyunPayload = payload
    } catch (_: Throwable) {}
  }

  private fun extractAliyunAccounts(raw: Any?): String? {
    val list = raw as? List<*> ?: return null
    val out = JSONArray()
    for (item in list) {
      if (item == null) continue
      val secret = try {
        (XposedHelpers.getObjectField(item, "secret") as? String)?.trim().orEmpty()
      } catch (_: Throwable) {
        ""
      }
      if (secret.isEmpty()) continue
      val accountName = try {
        (XposedHelpers.getObjectField(item, "accountName") as? String)?.trim().orEmpty()
      } catch (_: Throwable) {
        ""
      }
      out.put(
        JSONObject()
          .put("issuer", "阿里云")
          .put("accountName", accountName)
          .put("secret", secret),
      )
    }
    return if (out.length() > 0) out.toString() else null
  }
}
