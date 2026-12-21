package com.passwordvault

import org.json.JSONObject
import org.bouncycastle.crypto.generators.OpenBSDBCrypt
import org.bouncycastle.crypto.generators.SCrypt
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Separate authenticated purpose from sync; never opens a vault session. */
object VaultPairing {
  private val NONCE_REGEX = Regex("[a-f0-9]{32}")
  private val IV_REGEX = Regex("[a-fA-F0-9]{24}")
  private val TAG_REGEX = Regex("[a-fA-F0-9]{32}")
  fun decode(envelope: JSONObject, password: String, now: Long = System.currentTimeMillis()): JSONObject {
    require(envelope.getString("app") == "utpm-mobile-pairing")
    val vault = JSONObject(envelope.toString()).put("app", "utpm-mobile-sync")
    val meta = VaultCrypto.header(vault).put("app", "utpm-mobile-pairing")
    require(NONCE_REGEX.matches(envelope.getString("nonce")))
    val expiry = envelope.getLong("expiresAt")
    require(expiry > now && expiry <= now + 240000) { "Pairing expired" }
    meta.put("nonce", envelope.getString("nonce")).put("expiresAt", expiry)
    require(IV_REGEX.matches(envelope.getString("iv")))
    require(TAG_REGEX.matches(envelope.getString("tag")))
    require(envelope.getString("ciphertext").length <= 10000)
    val hash = meta.getString("passwordHash")
    require(hash.substring(4, 6).toInt() in 4..14)
    require(OpenBSDBCrypt.checkPassword(hash, password.toByteArray(Charsets.UTF_8))) { "Wrong password" }
    val key = SCrypt.generate(password.toByteArray(Charsets.UTF_8), VaultCrypto.bytes(meta.getString("salt")), 16384, 8, 1, 32)
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, VaultCrypto.bytes(envelope.getString("iv"))))
      cipher.updateAAD(VaultCrypto.canonical(meta).toByteArray(Charsets.UTF_8))
      val connection = JSONObject(String(cipher.doFinal(VaultCrypto.bytes(envelope.getString("ciphertext")) + VaultCrypto.bytes(envelope.getString("tag"))), Charsets.UTF_8))
      require(connection.getString("url").length <= 1200 && connection.getString("username").length <= 1200 && connection.getString("password").length <= 1200)
      return JSONObject().put("connection", connection).put("vaultId", meta.getString("vaultId")).put("epoch", meta.getString("epoch")).put("nonce", meta.getString("nonce")).put("expiresAt", expiry)
    } finally { key.fill(0) }
  }
}
