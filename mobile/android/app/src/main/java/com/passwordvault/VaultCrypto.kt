package com.passwordvault

import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.bouncycastle.util.encoders.Base64

/** Android-independent cipher codec, verified against desktop Node.js fixtures. */
object VaultCrypto {
  private val random = SecureRandom()
  private val HEX_CHARS = "0123456789abcdef".toCharArray()
  private val HEX_NIBBLE = IntArray(128) { -1 }.apply {
    for (i in 0..9) this['0'.code + i] = i
    for (i in 0..5) {
      this['a'.code + i] = 10 + i
      this['A'.code + i] = 10 + i
    }
  }
  private val SALT_REGEX = Regex("[0-9a-fA-F]{32}")
  private val ID_REGEX = Regex("[a-zA-Z0-9-]{8,100}")
  private val BCRYPT_REGEX = Regex("\\\$2[aby]\\\$\\d\\d\\\$[./a-zA-Z0-9]{53}")
  private val IV_REGEX = Regex("[0-9a-fA-F]{24}")
  private val TAG_REGEX = Regex("[0-9a-fA-F]{32}")
  private val ACCOUNT_ID_REGEX = Regex("[a-f0-9]{32}")
  private val TOTP_STRIP_REGEX = Regex("[\\s=-]")
  private val TOTP_BASE32_REGEX = Regex("[A-Z2-7]{2,1024}")
  private const val BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  private const val STEAM_ALPHABET = "23456789BCDFGHJKMNPQRTVWXY"

  fun hex(bytes: ByteArray, offset: Int = 0, length: Int = bytes.size - offset): String {
    val chars = CharArray(length shl 1)
    var pos = 0
    val end = offset + length
    for (i in offset until end) {
      val v = bytes[i].toInt() and 0xFF
      chars[pos++] = HEX_CHARS[v ushr 4]
      chars[pos++] = HEX_CHARS[v and 0x0F]
    }
    return String(chars)
  }

  private fun hexNibble(c: Char): Int {
    val code = c.code
    require(code < 128)
    val n = HEX_NIBBLE[code]
    require(n >= 0)
    return n
  }

  private fun decodeHexInto(hex: String, start: Int, end: Int, dst: ByteArray, dstOffset: Int) {
    val len = end - start
    require((len and 1) == 0)
    var out = dstOffset
    var i = start
    while (i < end) {
      val hi = hexNibble(hex[i])
      val lo = hexNibble(hex[i + 1])
      dst[out++] = ((hi shl 4) or lo).toByte()
      i += 2
    }
  }

  fun bytes(hex: String): ByteArray {
    require((hex.length and 1) == 0)
    val out = ByteArray(hex.length ushr 1)
    decodeHexInto(hex, 0, hex.length, out, 0)
    return out
  }
  fun canonical(obj: JSONObject): String = obj.keys().asSequence().toList().sorted().joinToString(",", "{", "}") { key ->
    val value = obj.get(key)
    val encoded = when (value) {
      is String -> jsonString(value)
      is Number, is Boolean -> value.toString()
      else -> throw IllegalArgumentException("Invalid envelope header")
    }
    jsonString(key) + ":" + encoded
  }
  // JSON.stringify-compatible encoding, independent of Android's JSONObject.quote
  // (which escapes '/' and therefore changes the authenticated header bytes).
  private fun jsonString(value: String): String = buildString {
    append('"')
    value.forEach { c ->
      when (c) {
        '"' -> append("\\\"")
        '\\' -> append("\\\\")
        '\b' -> append("\\b")
        '\u000c' -> append("\\f")
        '\n' -> append("\\n")
        '\r' -> append("\\r")
        '\t' -> append("\\t")
        else -> if (c.code < 32) append("\\u" + c.code.toString(16).padStart(4, '0')) else append(c)
      }
    }
    append('"')
  }
  fun header(envelope: JSONObject): JSONObject {
    require(envelope.optString("app") == "utpm-mobile-sync" && envelope.optInt("protocol") in 1..3)
    require(SALT_REGEX.matches(envelope.optString("salt")))
    require(ID_REGEX.matches(envelope.optString("vaultId")) && ID_REGEX.matches(envelope.optString("epoch")))
    require(BCRYPT_REGEX.matches(envelope.optString("passwordHash")))
    val result = JSONObject()
    listOf("app", "protocol", "vaultId", "epoch", "salt", "passwordHash").forEach { result.put(it, envelope.get(it)) }
    return result
  }
  fun decrypt(envelope: JSONObject, key: ByteArray): String {
    val meta = header(envelope)
    val ivHex = envelope.optString("iv")
    val tagHex = envelope.optString("tag")
    require(IV_REGEX.matches(ivHex) && TAG_REGEX.matches(tagHex))
    val ctHex = envelope.getString("ciphertext")
    require(ctHex.length <= 64 * 1024 * 1024 && (ctHex.length and 1) == 0)
    val ctLen = ctHex.length ushr 1
    val input = ByteArray(ctLen + 16)
    decodeHexInto(ctHex, 0, ctHex.length, input, 0)
    decodeHexInto(tagHex, 0, tagHex.length, input, ctLen)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, bytes(ivHex)))
    cipher.updateAAD(canonical(meta).toByteArray(Charsets.UTF_8))
    return String(cipher.doFinal(input), Charsets.UTF_8)
  }
  fun encrypt(content: String, key: ByteArray, meta: JSONObject): String {
    val iv = ByteArray(12).also { random.nextBytes(it) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
    cipher.updateAAD(canonical(meta).toByteArray(Charsets.UTF_8))
    val encrypted = cipher.doFinal(content.toByteArray(Charsets.UTF_8))
    val ctLen = encrypted.size - 16
    return JSONObject(meta.toString())
      .put("iv", hex(iv))
      .put("tag", hex(encrypted, ctLen, 16))
      .put("ciphertext", hex(encrypted, 0, ctLen))
      .toString()
  }
  private fun selfhostCipher(mode: Int, key: ByteArray, meta: JSONObject, accountId: String, name: String, iv: ByteArray): Cipher {
    val format = "moxia-selfhost-1"
    require(ACCOUNT_ID_REGEX.matches(accountId) && iv.size == 12 && meta.getString("format") == format)
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(bytes(accountId), "HmacSHA256"))
    val extracted = mac.doFinal(key)
    try {
      mac.init(SecretKeySpec(extracted, "HmacSHA256"))
      val expanded = mac.doFinal(format.toByteArray(Charsets.UTF_8) + byteArrayOf(1))
      try {
        return Cipher.getInstance("AES/GCM/NoPadding").apply {
          init(mode, SecretKeySpec(expanded, "AES"), GCMParameterSpec(128, iv))
          val associated = JSONObject(meta.toString()).put("accountId", accountId).put("name", name)
          updateAAD(canonical(associated).toByteArray(Charsets.UTF_8))
        }
      } finally { expanded.fill(0) }
    } finally { extracted.fill(0) }
  }
  fun sealSelfhost(content: String, key: ByteArray, meta: JSONObject, accountId: String, name: String): String {
    val iv = ByteArray(12).also { random.nextBytes(it) }
    val cipher = selfhostCipher(Cipher.ENCRYPT_MODE, key, meta, accountId, name, iv)
    return JSONObject(meta.toString()).put("iv", Base64.toBase64String(iv))
      .put("ciphertext", Base64.toBase64String(cipher.doFinal(content.toByteArray(Charsets.UTF_8)))).toString()
  }
  fun openSelfhost(wire: JSONObject, key: ByteArray, meta: JSONObject, accountId: String, name: String): String {
    val encoded = wire.getString("ciphertext")
    require(encoded.length <= 44 * 1024 * 1024)
    val cipher = selfhostCipher(Cipher.DECRYPT_MODE, key, meta, accountId, name, Base64.decode(wire.getString("iv")))
    return String(cipher.doFinal(Base64.decode(encoded)), Charsets.UTF_8)
  }
  fun decryptField(value: String, current: ByteArray): String {
    if (value.isEmpty()) return ""
    return decryptField(value, SecretKeySpec(current, "AES"), Cipher.getInstance("AES/GCM/NoPadding"))
  }
  fun decryptField(value: String, keySpec: SecretKeySpec, cipher: Cipher): String {
    if (value.isEmpty()) return ""
    require(value.length >= 61 && value.startsWith("v2:") && value[27] == ':' && value[60] == ':' && value.indexOf(':', 61) == -1)
    val ctHexLen = value.length - 61
    require((ctHexLen and 1) == 0)
    val ctLen = ctHexLen ushr 1
    val iv = ByteArray(12)
    decodeHexInto(value, 3, 27, iv, 0)
    val input = ByteArray(ctLen + 16)
    decodeHexInto(value, 61, value.length, input, 0)
    decodeHexInto(value, 28, 60, input, ctLen)
    cipher.init(Cipher.DECRYPT_MODE, keySpec, GCMParameterSpec(128, iv))
    return String(cipher.doFinal(input), Charsets.UTF_8)
  }
  fun encryptField(value: String, current: ByteArray): String {
    if (value.isEmpty()) return ""
    return encryptField(value, SecretKeySpec(current, "AES"), Cipher.getInstance("AES/GCM/NoPadding"))
  }
  fun encryptField(value: String, keySpec: SecretKeySpec, cipher: Cipher): String {
    if (value.isEmpty()) return ""
    val iv = ByteArray(12).also { random.nextBytes(it) }
    cipher.init(Cipher.ENCRYPT_MODE, keySpec, GCMParameterSpec(128, iv))
    val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
    val ctLen = encrypted.size - 16
    return buildString(61 + (ctLen shl 1)) {
      append("v2:")
      append(hex(iv))
      append(':')
      append(hex(encrypted, ctLen, 16))
      append(':')
      append(hex(encrypted, 0, ctLen))
    }
  }
  fun totp(secretText: String, now: Long, algorithm: String = "SHA1", digits: Int = 6, period: Int = 30, encoder: String = "totp"): JSONObject {
    val normalized = secretText.uppercase().replace(TOTP_STRIP_REGEX, "")
    require(TOTP_BASE32_REGEX.matches(normalized))
    val isSteam = encoder.equals("steam", ignoreCase = true)
    val algKey = if (isSteam) "HmacSHA1" else when (algorithm.uppercase()) {
      "SHA256" -> "HmacSHA256"
      "SHA512" -> "HmacSHA512"
      else -> "HmacSHA1"
    }
    val safeDigits = if (isSteam) 5 else if (digits == 8) 8 else 6
    val safePeriod = if (isSteam) 30 else if (period in 10..300) period else 30
    var bits = 0
    var buffer = 0
    val keyBytes = ByteArray((normalized.length * 5) ushr 3)
    var keyPos = 0
    for (i in 0 until normalized.length) {
      buffer = (buffer shl 5) or BASE32_ALPHABET.indexOf(normalized[i])
      bits += 5
      if (bits >= 8) {
        bits -= 8
        keyBytes[keyPos++] = (buffer shr bits).toByte()
      }
    }
    var counter = now / safePeriod
    val message = ByteArray(8)
    for (i in 7 downTo 0) { message[i] = counter.toByte(); counter = counter ushr 8 }
    val mac = Mac.getInstance(algKey).apply { init(SecretKeySpec(keyBytes, 0, keyPos, algKey)) }
    val hash = mac.doFinal(message)
    val offset = hash.last().toInt() and 15
    val number = ((hash[offset].toInt() and 127) shl 24) or ((hash[offset + 1].toInt() and 255) shl 16) or ((hash[offset + 2].toInt() and 255) shl 8) or (hash[offset + 3].toInt() and 255)
    val code = if (isSteam) {
      var value = number
      buildString(5) {
        repeat(5) {
          append(STEAM_ALPHABET[value % STEAM_ALPHABET.length])
          value /= STEAM_ALPHABET.length
        }
      }
    } else {
      val modulo = if (safeDigits == 8) 100000000 else 1000000
      "%0${safeDigits}d".format(java.util.Locale.US, number % modulo)
    }
    return JSONObject().put("code", code).put("remaining", safePeriod - now % safePeriod)
  }
}
