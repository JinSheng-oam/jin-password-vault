package com.passwordvault

import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject
import org.bouncycastle.crypto.generators.SCrypt
import org.bouncycastle.crypto.generators.OpenBSDBCrypt

class VaultCryptoTest {
  @Test fun selfhostEnvelopeMatchesWebCryptoAndBindsAccountAndObject() {
    val meta = JSONObject()
      .put("format", "moxia-selfhost-1").put("salt", "00112233445566778899aabbccddeeff")
      .put("vaultId", "fixture-vault-1234").put("epoch", "fixture-epoch-1234")
    val wire = JSONObject(meta.toString()).put("iv", "BQUFBQUFBQUFBQUF")
      .put("ciphertext", "Z9kLTzNMeIldM4BeJRzfN01T1IMlpi0uhiJ+uzzTgrJrf1LEyErxKw==")
    val account = "1a".repeat(16)
    val key = VaultCrypto.bytes("42".repeat(32))
    val content = "{\"name\":\"中文 / 🔐\"}"
    assertEquals(content, VaultCrypto.openSelfhost(wire, key, meta, account, "manifest"))
    val sealed = JSONObject(VaultCrypto.sealSelfhost(content, key, meta, account, "manifest"))
    assertEquals(content, VaultCrypto.openSelfhost(sealed, key, meta, account, "manifest"))
    assertThrows(javax.crypto.AEADBadTagException::class.java) { VaultCrypto.openSelfhost(wire, key, meta, "2a".repeat(16), "manifest") }
    assertThrows(javax.crypto.AEADBadTagException::class.java) { VaultCrypto.openSelfhost(wire, key, meta, account, "snapshot-1234567890.json") }
  }

  @Test fun protocolThreeHeadersAreAuthenticatedAndFutureProtocolsAreRejected() {
    val fixture = fixture()
    val key = VaultCrypto.bytes(fixture.getString("keyHex"))
    val meta = VaultCrypto.header(fixture.getJSONObject("envelope")).put("protocol", 3)
    val state = fixture.getJSONObject("state").put("protocol", 3).put("minWriter", 3)
    val envelope = JSONObject(VaultCrypto.encrypt(state.toString(), key, meta))
    assertEquals(3, VaultCrypto.header(envelope).getInt("protocol"))
    assertEquals(state.toString(), JSONObject(VaultCrypto.decrypt(envelope, key)).toString())
    assertThrows(Exception::class.java) { VaultCrypto.decrypt(JSONObject(envelope.toString()).put("protocol", 1), key) }
    assertThrows(Exception::class.java) { VaultCrypto.header(JSONObject(envelope.toString()).put("protocol", 4)) }
  }
  private fun fixture() = JSONObject(javaClass.classLoader!!.getResource("desktop-vault.json")!!.readText(Charsets.UTF_8))
  @Test fun authenticatedHeaderUsesDesktopJsonBytesIncludingSlash() {
    val fixture = fixture()
    val meta = VaultCrypto.header(fixture.getJSONObject("envelope"))
    assertTrue(meta.getString("passwordHash").contains('/'))
    val expected = fixture.getString("aad")
    assertEquals(expected, VaultCrypto.canonical(meta))
    // Android's JSONObject.quote would encode slash as backslash+slash.
    val androidQuoted = expected.replace("/", "\\/")
    assertNotEquals(androidQuoted, VaultCrypto.canonical(meta))
    val envelope = fixture.getJSONObject("envelope")
    val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(javax.crypto.Cipher.DECRYPT_MODE, javax.crypto.spec.SecretKeySpec(VaultCrypto.bytes(fixture.getString("keyHex")), "AES"), javax.crypto.spec.GCMParameterSpec(128, VaultCrypto.bytes(envelope.getString("iv"))))
    cipher.updateAAD(androidQuoted.toByteArray(Charsets.UTF_8))
    assertThrows(javax.crypto.AEADBadTagException::class.java) { cipher.doFinal(VaultCrypto.bytes(envelope.getString("ciphertext")) + VaultCrypto.bytes(envelope.getString("tag"))) }
    assertNotNull(VaultCrypto.decrypt(envelope, VaultCrypto.bytes(fixture.getString("keyHex"))))
  }
  @Test fun desktopCipherAndScryptAreCompatible() {
    val fixture = fixture()
    val envelope = fixture.getJSONObject("envelope")
    val password = fixture.getString("password")
    assertTrue(OpenBSDBCrypt.checkPassword(envelope.getString("passwordHash"), password.toByteArray(Charsets.UTF_8)))
    assertFalse(OpenBSDBCrypt.checkPassword(envelope.getString("passwordHash"), "wrong password".toByteArray(Charsets.UTF_8)))
    val key = SCrypt.generate(password.toByteArray(Charsets.UTF_8), VaultCrypto.bytes(envelope.getString("salt")), 16384, 8, 1, 32)
    assertEquals(fixture.getString("keyHex"), VaultCrypto.hex(key))
    val state = JSONObject(VaultCrypto.decrypt(envelope, key))
    assertEquals("fixture-vault-1234", state.getString("vaultId"))
    val account = state.getJSONObject("records").getJSONArray("account/fixture").getJSONObject(0).getJSONObject("doc")
    assertEquals("中文账号", VaultCrypto.decryptField(account.getString("title"), key))
    assertEquals("假密码🔐\n<>", VaultCrypto.decryptField(account.getString("password"), key))
    assertEquals("", VaultCrypto.decryptField(account.getString("remark"), key))
    assertEquals("假旧密码", VaultCrypto.decryptField(account.getJSONArray("passwordHistory").getJSONObject(0).getString("value"), key))
    assertEquals("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", VaultCrypto.decryptField(account.getString("totp"), key))
    assertEquals("中文 / 特殊🔐", VaultCrypto.decryptField(VaultCrypto.encryptField("中文 / 特殊🔐", key), key))
    val resealed = JSONObject(VaultCrypto.encrypt(state.toString(), key, VaultCrypto.header(envelope)))
    assertEquals(state.toString(), JSONObject(VaultCrypto.decrypt(resealed, key)).toString())
  }
  @Test fun rejectsTamperedIdentityAndCiphertext() {
    val fixture = fixture()
    val key = VaultCrypto.bytes(fixture.getString("keyHex"))
    val envelope = fixture.getJSONObject("envelope")
    val identityTamper = JSONObject(envelope.toString()).put("epoch", "different-epoch-1234")
    assertThrows(Exception::class.java) { VaultCrypto.decrypt(identityTamper, key) }
    val ciphertext = envelope.getString("ciphertext")
    val changed = (if (ciphertext.startsWith("00")) "01" else "00") + ciphertext.substring(2)
    assertThrows(Exception::class.java) { VaultCrypto.decrypt(JSONObject(envelope.toString()).put("ciphertext", changed), key) }
    assertThrows(Exception::class.java) { VaultCrypto.decrypt(envelope, ByteArray(32)) }
  }
  @Test fun rfc6238Vectors() {
    val secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assertEquals("287082", VaultCrypto.totp(secret, 59).getString("code"))
    assertEquals("081804", VaultCrypto.totp(secret, 1111111109).getString("code"))
    assertEquals("050471", VaultCrypto.totp(secret, 1111111111).getString("code"))
    // RFC 6238 Appendix B's SHA1 vectors, reduced to the supported six digits.
    assertEquals("005924", VaultCrypto.totp(secret, 1234567890).getString("code"))
    assertEquals("279037", VaultCrypto.totp(secret, 2000000000).getString("code"))
    assertEquals("353130", VaultCrypto.totp(secret, 20000000000).getString("code"))
    assertThrows(Exception::class.java) { VaultCrypto.totp("invalid!", 59) }
  }
  @Test fun steamGuardVectors() {
    val secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assertEquals("PV9M4", VaultCrypto.totp(secret, 59, encoder = "steam").getString("code"))
    assertEquals("VHHQY", VaultCrypto.totp(secret, 1234567890, encoder = "steam").getString("code"))
  }
}
