package com.passwordvault

import android.app.Activity
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.WindowManager
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import android.service.autofill.Dataset
import android.widget.*
import androidx.fragment.app.FragmentActivity
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import org.json.JSONObject
import org.bouncycastle.crypto.generators.SCrypt
import org.bouncycastle.crypto.generators.OpenBSDBCrypt
import android.util.Base64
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
  private lateinit var layout: LinearLayout
  private lateinit var error: TextView
  private lateinit var password: EditText
  private var generation = 0
  private var busy = false
  private var failures = 0
  private val authButtons = ArrayList<View>()
  private val handler = Handler(Looper.getMainLooper())
  private val expire = Runnable { finish() }
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    setResult(Activity.RESULT_CANCELED)
    if (intent.getLongExtra("expires-at", 0) <= System.currentTimeMillis() || intent.getStringExtra("target-package").isNullOrEmpty()) { finish(); return }
    layout = LinearLayout(this).apply {orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32)}
    setContentView(layout)
    text("认证后选择要填入的账号", 22f)
    val targetPackage = intent.getStringExtra("target-package")!!
    val label = try {packageManager.getApplicationLabel(packageManager.getApplicationInfo(targetPackage, 0)).toString()} catch (_: Exception) {targetPackage}
    text("目标应用：$label\n包名：$targetPackage")
    val domain = intent.getStringExtra("reported-domain") ?: ""
    if (domain.isNotEmpty()) text("页面报告域名：$domain（尚未验证归属）")
    text("请确认目标可信，再选择账号。只填入用户名和密码，不会自动登录。")
    password = EditText(this).apply {hint = "密码库主密码"; inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD; importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO; isSaveEnabled = false}
    layout.addView(password)
    error = TextView(this); layout.addView(error)
    authButtons.add(button("使用主密码解锁") {
      val entered = password.text.toString(); password.text.clear()
      if (busy || entered.isEmpty()) return@button
      if (failures >= 5) {error.text = "错误次数过多，请关闭后稍后重试"; return@button}
      runSecure {
        val current = readEnvelope()
        val meta = VaultCrypto.header(current)
        val hash = meta.getString("passwordHash")
        require(hash.substring(4, 6).toInt() in 4..14 && OpenBSDBCrypt.checkPassword(hash, entered.toByteArray(Charsets.UTF_8)))
        val derived = SCrypt.generate(entered.toByteArray(Charsets.UTF_8), VaultCrypto.bytes(meta.getString("salt")), 16384, 8, 1, 32)
        try {showAccounts(current, derived)} finally {derived.fill(0)}
      }
    })
    authButtons.add(button("使用生物识别") {biometric()})
    button("取消填充") {finish()}
    handler.postDelayed(expire, (intent.getLongExtra("expires-at", 0) - System.currentTimeMillis()).coerceAtLeast(1))
    if (getSharedPreferences("vault-security", MODE_PRIVATE).contains("bio-key")) layout.post {biometric()}
  }
  private fun readEnvelope(): JSONObject {
    SQLiteDatabase.openDatabase(getDatabasePath("password-vault.db").path, null, SQLiteDatabase.OPEN_READONLY).use {db ->
      db.rawQuery("SELECT envelope FROM vault WHERE id='local'", null).use {cursor -> require(cursor.moveToFirst()); return JSONObject(cursor.getString(0))}
    }
  }
  private fun runSecure(action: () -> Unit) {
    if (busy) return
    busy = true; error.text = "正在解锁…"
    val current = generation
    worker.execute {
      try {action()} catch (_: Exception) {runOnUiThread {if (current == generation && !isFinishing) {failures++; error.text = "解锁失败，请检查主密码或回到 App 重新启用生物识别"}}}
      finally {runOnUiThread {if (current == generation) busy = false}}
    }
  }
  private fun showAccounts(current: JSONObject, derived: ByteArray) {
    val version = generation
    val local = JSONObject(VaultCrypto.decrypt(current, derived))
    val records = local.getJSONObject("state").getJSONObject("records")
    val accounts = ArrayList<Triple<JSONObject, String, String>>()
    records.keys().forEach {id ->
      if (id.startsWith("account/")) {
        val entries = records.getJSONArray(id)
        // Unresolved versions must be handled in the main App before filling.
        if (entries.length() == 1) entries.getJSONObject(0).optJSONObject("doc")?.let {doc ->
          if (doc.optString("password").isNotEmpty()) {
            val title = VaultCrypto.decryptField(doc.optString("title"), derived)
            val username = VaultCrypto.decryptField(doc.optString("username"), derived)
            val link = VaultCrypto.decryptField(doc.optString("link"), derived)
            accounts.add(Triple(doc, "$title · $username", "$title $username $link"))
          }
        }
      }
    }
    val copy = derived.clone()
    runOnUiThread {
      if (version != generation || isFinishing) {copy.fill(0); return@runOnUiThread}
      key?.fill(0); key = copy; envelope = current; busy = false
      password.visibility = View.GONE; error.text = if (accounts.isEmpty()) "没有可填充账号，冲突账号请先在 App 处理" else "点击一个账号，确认后填入上述目标应用"
      authButtons.forEach {it.visibility = View.GONE}
      val all = accounts.sortedBy {it.second}
      val filtered = all.toMutableList()
      val search = EditText(this).apply {hint = "搜索名称、用户名或网址"; importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO; isSaveEnabled = false; inputType = InputType.TYPE_CLASS_TEXT}
      layout.addView(search)
      val adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, filtered.map {it.second}.toMutableList())
      val list = ListView(this).apply {this.adapter = adapter}
      layout.addView(list, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
      list.setOnItemClickListener {_, _, index, _ ->
        val (doc, label) = filtered[index]
        android.app.AlertDialog.Builder(this).setTitle("确认填入此应用？").setMessage(label + "\n目标包名：" + intent.getStringExtra("target-package")).setNegativeButton("取消", null).setPositiveButton("填入") {_, _ -> fill(doc)}.show()
      }
      search.addTextChangedListener(object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
          val query = s.toString().trim()
          filtered.clear(); filtered.addAll(all.filter {it.third.contains(query, ignoreCase = true)})
          adapter.clear(); adapter.addAll(filtered.map {it.second}); adapter.notifyDataSetChanged()
        }
        override fun afterTextChanged(s: Editable?) {}
      })
    }
  }
  private fun biometric() {
    if (busy || key != null || failures >= 5) return
    try {
      val current = readEnvelope(); val meta = VaultCrypto.header(current)
      val prefs = getSharedPreferences("vault-security", MODE_PRIVATE)
      require(prefs.getString("bio-header", "") == VaultCrypto.canonical(meta))
      val wrapped = Base64.decode(prefs.getString("bio-key", ""), Base64.NO_WRAP)
      val ks = KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, ks.getKey("utpm-biometric", null), GCMParameterSpec(128, wrapped.copyOfRange(0, 12)))
      busy = true
      val version = generation
      prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationError(code: Int, message: CharSequence) {busy = false; error.text = "生物识别未完成，可输入主密码"; prompt = null}
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
          prompt = null; busy = false
          if (version != generation || isFinishing) return
          runSecure {
            val derived = result.cryptoObject!!.cipher!!.doFinal(wrapped.copyOfRange(12, wrapped.size))
            try {showAccounts(current, derived)} finally {derived.fill(0)}
          }
        }
      })
      prompt!!.authenticate(BiometricPrompt.PromptInfo.Builder().setTitle("授权密码库填充").setAllowedAuthenticators(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG).setNegativeButtonText("使用主密码").build(), BiometricPrompt.CryptoObject(cipher))
    } catch (_: Exception) {busy = false; error.text = "生物识别不可用，请使用主密码"}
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
      val presentation = RemoteViews(packageName, android.R.layout.simple_list_item_1).apply {setTextViewText(android.R.id.text1, "已授权填充")}
      val result = Dataset.Builder(presentation).setValue(passId, AutofillValue.forText(VaultCrypto.decryptField(doc.getString("password"), current)))
      if (userId != null) result.setValue(userId, AutofillValue.forText(VaultCrypto.decryptField(doc.optString("username"), current)))
      setResult(Activity.RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, result.build()))
      finish()
    } catch (_: Exception) {error.text = "数据已变化或认证已过期，请关闭后重新发起填充"}
  }
  private fun text(value: String, size: Float = 16f) {layout.addView(TextView(this).apply {text = value; textSize = size; setPadding(0, 12, 0, 12)})}
  private fun button(label: String, action: () -> Unit): Button {val button = Button(this).apply {text = label; setOnClickListener {action()}}; layout.addView(button); return button}
  override fun onPause() {super.onPause(); generation++; prompt?.cancelAuthentication(); prompt = null; key?.fill(0); key = null; if (!isFinishing) finish()}
  override fun onDestroy() {handler.removeCallbacks(expire); key?.fill(0); key = null; worker.shutdownNow(); super.onDestroy()}
}
