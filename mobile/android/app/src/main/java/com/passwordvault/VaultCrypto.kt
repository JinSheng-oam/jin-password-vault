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
  fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }
  fun bytes(hex: String): ByteArray {
    require(hex.length % 2 == 0 && hex.matches(Regex("[0-9a-fA-F]*")))
    return ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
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
    require(envelope.optString("salt").matches(Regex("[0-9a-fA-F]{32}")))
    require(envelope.optString("vaultId").matches(Regex("[a-zA-Z0-9-]{8,100}")) && envelope.optString("epoch").matches(Regex("[a-zA-Z0-9-]{8,100}")))
    require(envelope.optString("passwordHash").matches(Regex("\\$2[aby]\\$\\d\\d\\$[./a-zA-Z0-9]{53}")))
    val result = JSONObject()
    listOf("app", "protocol", "vaultId", "epoch", "salt", "passwordHash").forEach { result.put(it, envelope.get(it)) }
    return result
  }
  fun decrypt(envelope: JSONObject, key: ByteArray): String {
    val meta = header(envelope)
    require(envelope.optString("iv").matches(Regex("[0-9a-fA-F]{24}")) && envelope.optString("tag").matches(Regex("[0-9a-fA-F]{32}")))
    require(envelope.getString("ciphertext").length <= 64 * 1024 * 1024)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, bytes(envelope.getString("iv"))))
    cipher.updateAAD(canonical(meta).toByteArray(Charsets.UTF_8))
    return String(cipher.doFinal(bytes(envelope.getString("ciphertext")) + bytes(envelope.getString("tag"))), Charsets.UTF_8)
  }
  fun encrypt(content: String, key: ByteArray, meta: JSONObject): String {
    val iv = ByteArray(12).also { random.nextBytes(it) }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
    cipher.updateAAD(canonical(meta).toByteArray(Charsets.UTF_8))
    val encrypted = cipher.doFinal(content.toByteArray(Charsets.UTF_8))
    return JSONObject(meta.toString()).put("iv", hex(iv)).put("tag", hex(encrypted.takeLast(16).toByteArray())).put("ciphertext", hex(encrypted.dropLast(16).toByteArray())).toString()
  }
  private fun selfhostCipher(mode: Int, key: ByteArray, meta: JSONObject, accountId: String, name: String, iv: ByteArray): Cipher {
    val format = "moxia-selfhost-1"
    require(accountId.matches(Regex("[a-f0-9]{32}")) && iv.size == 12 && meta.getString("format") == format)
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
      val parts = value.split(":")
      require(parts.size == 4 && parts[0] == "v2" && parts[1].length == 24 && parts[2].length == 32)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(current, "AES"), GCMParameterSpec(128, bytes(parts[1])))
      return String(cipher.doFinal(bytes(parts[3]) + bytes(parts[2])), Charsets.UTF_8)
    }
  fun encryptField(value: String, current: ByteArray): String {
      if (value.isEmpty()) return ""
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      val iv = ByteArray(12).also { random.nextBytes(it) }
      cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(current, "AES"), GCMParameterSpec(128, iv))
      val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
      return "v2:" + hex(iv) + ":" + hex(encrypted.takeLast(16).toByteArray()) + ":" + hex(encrypted.dropLast(16).toByteArray())
    }
  fun totp(secretText: String, now: Long, algorithm: String = "SHA1", digits: Int = 6, period: Int = 30): JSONObject {
    val normalized = secretText.uppercase().replace(Regex("[\\s=-]"), "")
    require(normalized.matches(Regex("[A-Z2-7]{2,1024}")))
    val algKey = when (algorithm.uppercase()) {
      "SHA256" -> "HmacSHA256"
      "SHA512" -> "HmacSHA512"
      else -> "HmacSHA1"
    }
    val safeDigits = if (digits == 8) 8 else 6
    val safePeriod = if (period in 10..300) period else 30
    var bits = 0; var buffer = 0
    val output = ArrayList<Byte>()
    normalized.forEach { char -> buffer = (buffer shl 5) or "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char); bits += 5; if (bits >= 8) { bits -= 8; output.add((buffer shr bits).toByte()) } }
    var counter = now / safePeriod
    val message = ByteArray(8)
    for (i in 7 downTo 0) { message[i] = counter.toByte(); counter = counter ushr 8 }
    val mac = Mac.getInstance(algKey).apply { init(SecretKeySpec(output.toByteArray(), algKey)) }
    val hash = mac.doFinal(message)
    val offset = hash.last().toInt() and 15
    val number = ((hash[offset].toInt() and 127) shl 24) or ((hash[offset + 1].toInt() and 255) shl 16) or ((hash[offset + 2].toInt() and 255) shl 8) or (hash[offset + 3].toInt() and 255)
    val modulo = if (safeDigits == 8) 100000000 else 1000000
    val code = "%0${safeDigits}d".format(java.util.Locale.US, number % modulo)
    return JSONObject().put("code", code).put("remaining", safePeriod - now % safePeriod)
  }
}
