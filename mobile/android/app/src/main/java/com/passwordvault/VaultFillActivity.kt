package com.passwordvault

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.autofill.Dataset
import android.text.Editable
import android.text.InputType
import android.text.TextUtils
import android.text.TextWatcher
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.view.inputmethod.EditorInfo
import android.widget.*
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.fragment.app.FragmentActivity
import org.bouncycastle.crypto.generators.OpenBSDBCrypt
import org.bouncycastle.crypto.generators.SCrypt
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec

/** Independent, short-lived authenticated fill session. It never unlocks the main App. */
class VaultFillActivity : FragmentActivity() {
  private val worker = Executors.newSingleThreadExecutor()
  private var key: ByteArray? = null
  private var envelope: JSONObject? = null
  private var prompt: BiometricPrompt? = null
  private lateinit var fillView: VaultFillView
  private var generation = 0
  private var busy = false
  private var failures = 0
  private val handler = Handler(Looper.getMainLooper())
  private val expire = Runnable { finish() }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    window.statusBarColor = Color.parseColor("#F8FAFC")
    window.navigationBarColor = Color.parseColor("#F8FAFC")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
    }
    setResult(Activity.RESULT_CANCELED)

    val expiresAt = intent.getLongExtra("expires-at", 0)
    val targetPackage = intent.getStringExtra("target-package") ?: ""
    if (expiresAt <= System.currentTimeMillis() || targetPackage.isEmpty()) {
      finish()
      return
    }

    val appLabel = try {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(targetPackage, 0)).toString()
    } catch (_: Exception) {
      targetPackage
    }
    val domain = intent.getStringExtra("reported-domain") ?: ""

    fillView = VaultFillView(this, ::unlockWithPassword, ::biometric, ::fill)
    fillView.build(appLabel, targetPackage, domain)
    handler.postDelayed(expire, (expiresAt - System.currentTimeMillis()).coerceAtLeast(1))
  }

  private fun unlockWithPassword() {
    val entered = fillView.takePassword()
    if (busy || entered.isEmpty()) {
      if (!busy) fillView.setStatus("请输入密码库主密码", "error")
      return
    }
    if (failures >= 5) {
      fillView.setStatus("错误次数过多，请关闭后稍后重试", "error")
      return
    }
    runSecure {
      val current = readEnvelope()
      val meta = VaultCrypto.header(current)
      val hash = meta.getString("passwordHash")
      require(
        hash.substring(4, 6).toInt() in 4..14 &&
          OpenBSDBCrypt.checkPassword(hash, entered.toByteArray(Charsets.UTF_8))
      )
      val derived = SCrypt.generate(
        entered.toByteArray(Charsets.UTF_8),
        VaultCrypto.bytes(meta.getString("salt")),
        16384,
        8,
        1,
        32
      )
      try {
        showAccounts(current, derived)
      } finally {
        derived.fill(0)
      }
    }
  }

  private fun readEnvelope(): JSONObject {
    SQLiteDatabase.openDatabase(
      getDatabasePath("password-vault.db").path,
      null,
      SQLiteDatabase.OPEN_READONLY
    ).use { db ->
      db.rawQuery("SELECT envelope FROM vault WHERE id='local'", null).use { cursor ->
        require(cursor.moveToFirst())
        return JSONObject(cursor.getString(0))
      }
    }
  }

  private fun runSecure(action: () -> Unit) {
    if (busy) return
    busy = true
    fillView.setStatus("正在验证并解密账号索引…", "info")
    val current = generation
    worker.execute {
      try {
        action()
      } catch (_: Exception) {
        runOnUiThread {
          if (current == generation && !isFinishing) {
            failures++
            fillView.setStatus("解锁失败，请检查主密码或回到 App 重新启用生物识别", "error")
          }
        }
      } finally {
        runOnUiThread {
          if (current == generation) busy = false
        }
      }
    }
  }

  private fun showAccounts(current: JSONObject, derived: ByteArray) {
    val version = generation
    val local = JSONObject(VaultCrypto.decrypt(current, derived))
    val records = local.getJSONObject("state").getJSONObject("records")
    val targetPackage = intent.getStringExtra("target-package") ?: ""
    val reportedDomain = intent.getStringExtra("reported-domain") ?: ""
    val appLabel = try {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(targetPackage, 0)).toString()
    } catch (_: Exception) {
      targetPackage
    }

    val rawAccounts = ArrayList<VaultFillAccount>()
    records.keys().forEach { id ->
      if (id.startsWith("account/")) {
        val entries = records.getJSONArray(id)
        // Unresolved versions must be handled in the main App before filling.
        if (entries.length() == 1) {
          entries.getJSONObject(0).optJSONObject("doc")?.let { doc ->
            if (VaultFillMatching.isLoginType(doc.has("templateType"), doc.optString("templateType")) && doc.optString("password").isNotEmpty()) {
              val title = VaultCrypto.decryptField(doc.optString("title"), derived).ifBlank { "未命名账号" }
              val username = VaultCrypto.decryptField(doc.optString("username"), derived)
              val link = VaultCrypto.decryptField(doc.optString("link"), derived)
              val host = VaultFillMatching.extractHost(link)
              val matched = VaultFillMatching.isSmartMatch(title, host, reportedDomain, targetPackage, appLabel)
              rawAccounts.add(
                VaultFillAccount(
                  doc = doc,
                  title = title,
                  username = username,
                  host = host,
                  searchKey = "$title $username $link $host",
                  matched = matched
                )
              )
            }
          }
        }
      }
    }
    val copy = derived.clone()
    runOnUiThread {
      if (version != generation || isFinishing) {
        copy.fill(0)
        return@runOnUiThread
      }
      key?.fill(0)
      key = copy
      envelope = current
      busy = false

      fillView.showAccounts(rawAccounts, appLabel, targetPackage, reportedDomain)
    }
  }

  private fun biometric() {
    if (busy || key != null || failures >= 5) return
    try {
      val current = readEnvelope()
      val meta = VaultCrypto.header(current)
      val prefs = getSharedPreferences("vault-security", MODE_PRIVATE)
      require(prefs.getString("bio-header", "") == VaultCrypto.canonical(meta))
      val wrapped = Base64.decode(prefs.getString("bio-key", ""), Base64.NO_WRAP)
      val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(
        Cipher.DECRYPT_MODE,
        ks.getKey("utpm-biometric", null),
        GCMParameterSpec(128, wrapped.copyOfRange(0, 12))
      )
      busy = true
      val version = generation
      prompt = BiometricPrompt(
        this,
        ContextCompat.getMainExecutor(this),
        object : BiometricPrompt.AuthenticationCallback() {
          override fun onAuthenticationError(code: Int, message: CharSequence) {
            busy = false
            fillView.setStatus("生物识别未完成，请输入密码库主密码解锁", "info")
            prompt = null
          }

          override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            prompt = null
            busy = false
            if (version != generation || isFinishing) return
            runSecure {
              val derived = result.cryptoObject!!.cipher!!.doFinal(wrapped.copyOfRange(12, wrapped.size))
              try {
                showAccounts(current, derived)
              } finally {
                derived.fill(0)
              }
            }
          }
        }
      )
      prompt!!.authenticate(
        BiometricPrompt.PromptInfo.Builder()
          .setTitle("授权密码库填充")
          .setSubtitle("验证身份以选择要填入目标应用的账号")
          .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
          .setNegativeButtonText("使用主密码")
          .build(),
        BiometricPrompt.CryptoObject(cipher)
      )
    } catch (_: Exception) {
      busy = false
      fillView.setStatus("生物识别暂不可用，请使用主密码解锁", "info")
    }
  }

  @Suppress("DEPRECATION")
  private fun fill(doc: JSONObject) {
    try {
      val current = key ?: throw IllegalStateException()
      require(System.currentTimeMillis() < intent.getLongExtra("expires-at", 0))
      // Refuse stale local records if another process has synchronized since selection.
      require(readEnvelope().toString() == envelope?.toString())
      val passId = intent.getParcelableExtra<AutofillId>("password-id") ?: throw IllegalStateException()
      val userId = intent.getParcelableExtra<AutofillId>("username-id")
      val presentation = RemoteViews(packageName, R.layout.autofill_dataset_item).apply {
        setTextViewText(R.id.autofill_title, "已授权填充")
        setTextViewText(R.id.autofill_subtitle, "凭据已安全填入当前表单")
      }
      val result = Dataset.Builder(presentation)
        .setValue(passId, AutofillValue.forText(VaultCrypto.decryptField(doc.getString("password"), current)))
      if (userId != null) {
        result.setValue(userId, AutofillValue.forText(VaultCrypto.decryptField(doc.optString("username"), current)))
      }
      setResult(Activity.RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, result.build()))
      finish()
    } catch (_: Exception) {
      fillView.setStatus("数据已变化或认证已过期，请关闭后重新发起填充", "error")
    }
  }

  override fun onPause() {
    super.onPause()
    generation++
    prompt?.cancelAuthentication()
    prompt = null
    key?.fill(0)
    key = null
    if (!isFinishing) finish()
  }

  override fun onDestroy() {
    handler.removeCallbacks(expire)
    key?.fill(0)
    key = null
    worker.shutdownNow()
    super.onDestroy()
  }
}
