package com.passwordvault

import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject

class VaultPairingTest {
  private fun fixture() = JSONObject(javaClass.classLoader!!.getResource("desktop-pairing.json")!!.readText(Charsets.UTF_8))
  @Test fun decryptsDesktopPairingAndPreservesUnicodeCredentials() {
    val sample = fixture()
    val value = VaultPairing.decode(sample.getJSONObject("envelope"), sample.getString("password"), sample.getLong("now"))
    assertEquals(sample.getJSONObject("connection").getString("password"), value.getJSONObject("connection").getString("password"))
    assertEquals(sample.getJSONObject("connection").getString("url"), value.getJSONObject("connection").getString("url"))
    assertEquals("fixture-vault-1234", value.getString("vaultId"))
  }
  @Test fun rejectsExpiredWrongPasswordAndTamperedPurpose() {
    val sample = fixture()
    val envelope = sample.getJSONObject("envelope")
    assertThrows(IllegalArgumentException::class.java) {VaultPairing.decode(envelope, "wrong", sample.getLong("now"))}
    assertThrows(IllegalArgumentException::class.java) {VaultPairing.decode(envelope, sample.getString("password"), envelope.getLong("expiresAt"))}
    val changed = JSONObject(envelope.toString()).put("epoch", "tampered-epoch-1234")
    assertThrows(javax.crypto.AEADBadTagException::class.java) {VaultPairing.decode(changed, sample.getString("password"), sample.getLong("now"))}
  }
}
