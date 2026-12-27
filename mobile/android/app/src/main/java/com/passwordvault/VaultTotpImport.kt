package com.passwordvault

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Read-only Root importer for Google Authenticator and Microsoft Authenticator SQLite databases. */
object VaultTotpImport {
  const val PKG_GOOGLE = "com.google.android.apps.authenticator2"
  const val PKG_MICROSOFT = "com.azure.authenticator"
  const val PKG_ALIYUN = "com.alibaba.aliyun"
  const val PKG_STEAM = "com.valvesoftware.android.steam.community"

  const val DB_GOOGLE = "/data/data/$PKG_GOOGLE/databases/databases"
  const val DB_MICROSOFT = "/data/data/$PKG_MICROSOFT/databases/PhoneFactor"
  const val DIR_ALIYUN_MERCURY = "/data/data/$PKG_ALIYUN/files/Mercury160129"
  const val DIR_STEAM_FILES = "/data/data/$PKG_STEAM/files"
  const val FILE_STEAM_SECURESTORE = "/data/data/$PKG_STEAM/shared_prefs/SecureStore.xml"

  private val BASE32_STRIP = Regex("[\\s=-]")
  private val BASE32_VALID = Regex("[A-Z2-7]{2,1024}")
  private val STEAM_GUARD_FILE = Regex("Steamguard-[0-9]{1,24}")
  private const val BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

  data class ParsedAccount(
    val source: String,
    val issuer: String,
    val name: String,
    val secret: String,
    val algorithm: String = "SHA1",
    val digits: Int = 6,
    val period: Int = 30,
    val encoder: String = "totp",
    val warning: String? = null,
  ) {
    fun toJson(): JSONObject = JSONObject()
      .put("key", "$secret|$algorithm|$digits|$period|$encoder")
      .put("source", source)
      .put("issuer", issuer)
      .put("name", name)
      .put("secret", secret)
      .put("algorithm", algorithm)
      .put("digits", digits)
      .put("period", period)
      .put("encoder", encoder)
      .apply { if (!warning.isNullOrBlank()) put("warning", warning) }
  }

  data class ParsedResult(
    val source: String,
    val items: List<ParsedAccount>,
    val skippedHotp: Int,
    val skippedEncrypted: Int,
    val skippedEmpty: Int,
    val warnings: List<String>,
  ) {
    fun toJson(): JSONObject {
      val arr = JSONArray()
      items.forEach { arr.put(it.toJson()) }
      val warnArr = JSONArray()
      warnings.forEach { warnArr.put(it) }
      return JSONObject()
        .put("source", source)
        .put("items", arr)
        .put("skippedHotp", skippedHotp)
        .put("skippedEncrypted", skippedEncrypted)
        .put("skippedEmpty", skippedEmpty)
        .put("warnings", warnArr)
    }
  }

  private fun normalizeBase32(raw: String?): String =
    (raw ?: "").uppercase().replace(BASE32_STRIP, "")

  private fun encodeBase32(bytes: ByteArray): String {
    var bits = 0
    var value = 0
    val out = StringBuilder((bytes.size * 8 + 4) / 5)
    for (b in bytes) {
      value = (value shl 8) or (b.toInt() and 0xFF)
      bits += 8
      while (bits >= 5) {
        bits -= 5
        out.append(BASE32_ALPHABET[(value ushr bits) and 31])
      }
    }
    if (bits > 0) {
      out.append(BASE32_ALPHABET[(value shl (5 - bits)) and 31])
    }
    return out.toString()
  }

  internal fun parseSteamGuardJson(jsonText: String): ParsedAccount? {
    val obj = JSONObject(jsonText)
    val rawShared = obj.optString("shared_secret", "").trim()
    val accountName = obj.optString("account_name", "").trim()
    val secret = if (rawShared.isNotEmpty()) {
      val decoded = org.bouncycastle.util.encoders.Base64.decode(rawShared)
      if (decoded.isEmpty()) return null
      encodeBase32(decoded)
    } else {
      val uri = obj.optString("uri", "").trim()
      val secretMatch = Regex("[?&]secret=([^&]+)", RegexOption.IGNORE_CASE).find(uri) ?: return null
      normalizeBase32(java.net.URLDecoder.decode(secretMatch.groupValues[1], "UTF-8"))
    }
    if (!BASE32_VALID.matches(secret)) return null
    return ParsedAccount(
      source = "steam-root",
      issuer = "Steam",
      name = accountName.ifEmpty { "Steam Guard" },
      secret = secret,
      algorithm = "SHA1",
      digits = 5,
      period = 30,
      encoder = "steam",
    )
  }

  private fun parseLabel(rawLabel: String, fallbackIssuer: String): Pair<String, String> {
    val label = rawLabel.trim()
    val issuer = fallbackIssuer.trim()
    val idx = label.indexOf(':')
    if (idx > 0) {
      val prefix = label.substring(0, idx).trim()
      val account = label.substring(idx + 1).trim()
      return (issuer.ifEmpty { prefix }) to account.ifEmpty { label }
    }
    return issuer to label
  }

  internal data class RawGoogleRow(
    val email: String?,
    val secret: String?,
    val issuer: String?,
    val type: Int,
  )

  internal data class RawMicrosoftRow(
    val name: String?,
    val username: String?,
    val oathSecretKey: String?,
    val encryptedOathSecretKey: String?,
    val accountType: Int,
  )

  internal fun parseGoogleRows(rows: List<RawGoogleRow>): ParsedResult {
    val items = mutableListOf<ParsedAccount>()
    var skippedHotp = 0
    var skippedEmpty = 0
    val warnings = mutableListOf<String>()

    for (row in rows) {
      if (row.type == 1) {
        skippedHotp += 1
        continue
      }
      val secret = normalizeBase32(row.secret)
      if (!BASE32_VALID.matches(secret)) {
        skippedEmpty += 1
        continue
      }
      val (issuer, name) = parseLabel(row.email ?: "", row.issuer ?: "")
      items.add(
        ParsedAccount(
          source = "google-root",
          issuer = issuer,
          name = name,
          secret = secret,
          algorithm = "SHA1",
          digits = 6,
          period = 30,
        ),
      )
    }

    if (skippedHotp > 0) warnings.add("已跳过 $skippedHotp 条 HOTP（计数器型）动态码，墨匣仅支持 TOTP")
    if (skippedEmpty > 0) warnings.add("已跳过 $skippedEmpty 条空密钥或无效条目")
    return ParsedResult("google", items, skippedHotp, 0, skippedEmpty, warnings)
  }

  internal fun parseMicrosoftRows(rows: List<RawMicrosoftRow>): ParsedResult {
    val items = mutableListOf<ParsedAccount>()
    var skippedEncrypted = 0
    var skippedEmpty = 0
    val warnings = mutableListOf<String>()

    for (row in rows) {
      val secret = normalizeBase32(row.oathSecretKey)
      if (secret.isEmpty()) {
        if (!row.encryptedOathSecretKey.isNullOrBlank()) skippedEncrypted += 1 else skippedEmpty += 1
        continue
      }
      if (!BASE32_VALID.matches(secret)) {
        skippedEmpty += 1
        continue
      }
      val rawName = row.name ?: ""
      val rawUser = row.username ?: ""
      val algorithm = if (row.accountType == 2) "SHA256" else "SHA1"
      val warning = if (row.accountType == 1) "微软账号可能为 8 位验证码，请在导入后核对" else null
      val (issuer, parsedName) = parseLabel(rawUser.ifBlank { rawName }, rawName)
      items.add(
        ParsedAccount(
          source = "microsoft-root",
          issuer = issuer.ifBlank { rawName.trim() },
          name = parsedName.ifBlank { rawUser.trim() },
          secret = secret,
          algorithm = algorithm,
          digits = 6,
          period = 30,
          warning = warning,
        ),
      )
    }

    if (skippedEncrypted > 0) warnings.add("已跳过 $skippedEncrypted 条仅存在加密密钥的条目")
    if (skippedEmpty > 0) warnings.add("已跳过 $skippedEmpty 条未配置 TOTP 密钥的条目")
    return ParsedResult("microsoft", items, 0, skippedEncrypted, skippedEmpty, warnings)
  }

  fun parseGoogleCursor(cursor: Cursor): ParsedResult {
    val emailIdx = cursor.getColumnIndex("email")
    val secretIdx = cursor.getColumnIndex("secret")
    val issuerIdx = cursor.getColumnIndex("issuer")
    val typeIdx = cursor.getColumnIndex("type")
    val rows = mutableListOf<RawGoogleRow>()
    while (cursor.moveToNext()) {
      rows.add(
        RawGoogleRow(
          email = if (emailIdx >= 0 && !cursor.isNull(emailIdx)) cursor.getString(emailIdx) else null,
          secret = if (secretIdx >= 0 && !cursor.isNull(secretIdx)) cursor.getString(secretIdx) else null,
          issuer = if (issuerIdx >= 0 && !cursor.isNull(issuerIdx)) cursor.getString(issuerIdx) else null,
          type = if (typeIdx >= 0 && !cursor.isNull(typeIdx)) cursor.getInt(typeIdx) else 0,
        ),
      )
    }
    return parseGoogleRows(rows)
  }

  fun parseMicrosoftCursor(cursor: Cursor): ParsedResult {
    val nameIdx = cursor.getColumnIndex("name")
    val userIdx = cursor.getColumnIndex("username")
    val secretIdx = cursor.getColumnIndex("oath_secret_key")
    val encIdx = cursor.getColumnIndex("encrypted_oath_secret_key")
    val typeIdx = cursor.getColumnIndex("account_type")
    val rows = mutableListOf<RawMicrosoftRow>()
    while (cursor.moveToNext()) {
      rows.add(
        RawMicrosoftRow(
          name = if (nameIdx >= 0 && !cursor.isNull(nameIdx)) cursor.getString(nameIdx) else null,
          username = if (userIdx >= 0 && !cursor.isNull(userIdx)) cursor.getString(userIdx) else null,
          oathSecretKey = if (secretIdx >= 0 && !cursor.isNull(secretIdx)) cursor.getString(secretIdx) else null,
          encryptedOathSecretKey = if (encIdx >= 0 && !cursor.isNull(encIdx)) cursor.getString(encIdx) else null,
          accountType = if (typeIdx >= 0 && !cursor.isNull(typeIdx)) cursor.getInt(typeIdx) else 0,
        ),
      )
    }
    return parseMicrosoftRows(rows)
  }

  private fun runSu(command: String, timeoutSec: Long = 15): Pair<Int, String> {
    // Use global mount namespace (-M) so Android 11+ isolated app namespaces don't hide /data/data/<other_pkg>.
    val attempts = listOf(
      listOf("su", "-M", "-c", command),
      listOf("su", "-mm", "-c", command),
      listOf("su", "-c", command),
    )
    var lastPair: Pair<Int, String> = -1 to ""
    for (args in attempts) {
      val process = ProcessBuilder(args).redirectErrorStream(true).start()
      val finished = process.waitFor(timeoutSec, TimeUnit.SECONDS)
      if (!finished) {
        process.destroyForcibly()
        throw IllegalStateException("等待 Root 授权或命令执行超时")
      }
      val output = process.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
      val code = process.exitValue()
      lastPair = code to output
      if (code == 0 || (!output.contains("unknown option", ignoreCase = true) && !output.contains("invalid option", ignoreCase = true) && !output.contains("unrecognized option", ignoreCase = true))) {
        return lastPair
      }
    }
    return lastPair
  }

  private fun copyRemoteFileViaSu(remotePath: String, destFile: File, maxBytes: Long = 32L * 1024 * 1024): Boolean {
    // Only fixed, allowlisted paths inside /data/data/ may be passed here.
    require(
      remotePath == DB_GOOGLE ||
        remotePath == "$DB_GOOGLE-wal" ||
        remotePath == "$DB_GOOGLE-shm" ||
        remotePath == DB_MICROSOFT ||
        remotePath == "$DB_MICROSOFT-wal" ||
        remotePath == "$DB_MICROSOFT-shm",
    ) { "非法源文件路径" }
    val mirrorPath = remotePath.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")
    val shellCmd = "if [ -f '$remotePath' ]; then cat '$remotePath'; elif [ -f '$mirrorPath' ]; then cat '$mirrorPath'; fi"
    val process = ProcessBuilder("su", "-M", "-c", shellCmd).start()
    var total = 0L
    try {
      FileOutputStream(destFile).use { out ->
        process.inputStream.use { input ->
          val buf = ByteArray(8192)
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) throw IllegalStateException("源数据库文件过大")
            out.write(buf, 0, n)
          }
        }
      }
      val finished = process.waitFor(20, TimeUnit.SECONDS)
      if (!finished) {
        process.destroyForcibly()
        throw IllegalStateException("读取数据库超时")
      }
      if (process.exitValue() != 0) {
        val err = process.errorStream.bufferedReader(Charsets.UTF_8).use { it.readText() }.trim()
        if (err.isNotEmpty() && total == 0L) {
          throw IllegalStateException("无法读取数据库，请确认已授予 Root 权限")
        }
      }
    } finally {
      if (total == 0L) destFile.delete()
    }
    return total > 0L
  }

  private fun pathCheckExpr(flag: String, dataPath: String): String {
    val mirrorPath = dataPath.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")
    return "[ $flag '$dataPath' ] || [ $flag '$mirrorPath' ]"
  }

  fun probeSources(): JSONObject {
    val (exit, idOut) = try {
      runSu(
        "id; " +
          "if ${pathCheckExpr("-f", DB_GOOGLE)}; then echo HAS_GOOGLE; fi; " +
          "if ${pathCheckExpr("-f", DB_MICROSOFT)}; then echo HAS_MICROSOFT; fi; " +
          "if ${pathCheckExpr("-d", DIR_ALIYUN_MERCURY)}; then echo HAS_ALIYUN; fi; " +
          "if ls '$DIR_STEAM_FILES'/Steamguard-* >/dev/null 2>&1 || ls '${DIR_STEAM_FILES.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")}'/Steamguard-* >/dev/null 2>&1; then echo HAS_STEAM_LEGACY; fi; " +
          "if ([ -f '$FILE_STEAM_SECURESTORE' ] && grep -q 'key_v1-SteamGuard' '$FILE_STEAM_SECURESTORE' 2>/dev/null) || ([ -f '${FILE_STEAM_SECURESTORE.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")}' ] && grep -q 'key_v1-SteamGuard' '${FILE_STEAM_SECURESTORE.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")}' 2>/dev/null); then echo HAS_STEAM_SECURE; fi",
      )
    } catch (_: Exception) {
      return JSONObject()
        .put("rooted", false)
        .put(
          "apps",
          JSONObject()
            .put("google", false)
            .put("microsoft", false)
            .put("aliyun", false)
            .put("steam", false)
            .put("steamEncrypted", false),
        )
        .put("message", "未检测到可用的 Root 权限（su）")
    }
    val rooted = exit == 0 && idOut.contains("uid=0")
    val apps = JSONObject()
      .put("google", rooted && idOut.contains("HAS_GOOGLE"))
      .put("microsoft", rooted && idOut.contains("HAS_MICROSOFT"))
      .put("aliyun", rooted && idOut.contains("HAS_ALIYUN"))
      .put("steam", rooted && idOut.contains("HAS_STEAM_LEGACY"))
      .put("steamEncrypted", rooted && idOut.contains("HAS_STEAM_SECURE"))
    return JSONObject()
      .put("rooted", rooted)
      .put("apps", apps)
      .apply {
        if (!rooted) put("message", "Root 授权被拒绝或当前设备未 Root")
      }
  }

  private fun readSteamLegacy(): JSONObject {
    val mirrorDir = DIR_STEAM_FILES.replaceFirst("/data/data/", "/data_mirror/data_ce/null/0/")
    val (listExit, listOut) = runSu("if [ -d '$DIR_STEAM_FILES' ]; then ls -1 '$DIR_STEAM_FILES'; elif [ -d '$mirrorDir' ]; then ls -1 '$mirrorDir'; fi 2>/dev/null")
    if (listExit != 0) {
      throw IllegalStateException("无法读取 Steam 数据目录，请确认已授予 Root 权限")
    }
    val fileNames = listOut.lineSequence()
      .map { it.trim() }
      .filter { STEAM_GUARD_FILE.matches(it) }
      .toList()
    if (fileNames.isEmpty()) {
      throw IllegalStateException("未找到旧版 Steam 明文令牌文件（Steamguard-*）")
    }
    val items = mutableListOf<ParsedAccount>()
    var skippedEmpty = 0
    for (name in fileNames) {
      val (readExit, content) = runSu("if [ -f '$DIR_STEAM_FILES/$name' ]; then cat '$DIR_STEAM_FILES/$name'; elif [ -f '$mirrorDir/$name' ]; then cat '$mirrorDir/$name'; fi")
      if (readExit != 0 || content.isBlank()) {
        skippedEmpty += 1
        continue
      }
      val parsed = try { parseSteamGuardJson(content) } catch (_: Exception) { null }
      if (parsed != null) items.add(parsed) else skippedEmpty += 1
    }
    val warnings = mutableListOf<String>()
    if (skippedEmpty > 0) warnings.add("已跳过 $skippedEmpty 个无效或空 Steam 令牌文件")
    return ParsedResult("steam", items, 0, 0, skippedEmpty, warnings).toJson()
  }

  fun readSource(ctx: Context, source: String): JSONObject {
    if (source == "steam") return readSteamLegacy()
    val targetDb = when (source) {
      "google" -> DB_GOOGLE
      "microsoft" -> DB_MICROSOFT
      else -> throw IllegalArgumentException("不支持的 Root 读取来源：$source")
    }
    val tempDir = File(ctx.cacheDir, "totp_import_${UUID.randomUUID()}")
    if (!tempDir.mkdirs()) {
      throw IllegalStateException("无法创建临时读取目录")
    }
    try {
      val localDb = File(tempDir, "source.db")
      val copied = copyRemoteFileViaSu(targetDb, localDb)
      if (!copied || !localDb.exists() || localDb.length() == 0L) {
        throw IllegalStateException("未找到对应应用的本地数据库文件")
      }
      copyRemoteFileViaSu("$targetDb-wal", File(tempDir, "source.db-wal"))
      copyRemoteFileViaSu("$targetDb-shm", File(tempDir, "source.db-shm"))

      // Open our private copy read-write so SQLite can cleanly replay WAL/SHM without touching the source app DB.
      val db = SQLiteDatabase.openDatabase(
        localDb.absolutePath,
        null,
        SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.NO_LOCALIZED_COLLATORS,
      )
      db.use { sqlite ->
        val sql = when (source) {
          "google" -> "SELECT email, secret, issuer, type FROM accounts"
          else -> "SELECT name, username, oath_secret_key, encrypted_oath_secret_key, account_type FROM accounts"
        }
        sqlite.rawQuery(sql, null).use { cursor ->
          val parsed = if (source == "google") {
            parseGoogleCursor(cursor)
          } else {
            parseMicrosoftCursor(cursor)
          }
          return parsed.toJson()
        }
      }
    } finally {
      tempDir.listFiles()?.forEach { it.delete() }
      tempDir.delete()
    }
  }
}
