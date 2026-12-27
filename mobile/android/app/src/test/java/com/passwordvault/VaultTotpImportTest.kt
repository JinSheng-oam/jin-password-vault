package com.passwordvault

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class VaultTotpImportTest {
  @Test
  fun parsesGoogleRowsAndSkipsHotpAndEmpty() {
    val result = VaultTotpImport.parseGoogleRows(
      listOf(
        VaultTotpImport.RawGoogleRow("GitHub:alice@example.com", "JBSWY3DP EHPK3PXP=", "GitHub", 0),
        VaultTotpImport.RawGoogleRow("counter@example.com", "JBSWY3DPEHPK3PXP", "OldSvc", 1),
        VaultTotpImport.RawGoogleRow("empty@example.com", "", "EmptySvc", 0),
      ),
    )

    assertEquals("google", result.source)
    assertEquals(1, result.items.size)
    assertEquals(1, result.skippedHotp)
    assertEquals(1, result.skippedEmpty)
    assertEquals("GitHub", result.items[0].issuer)
    assertEquals("alice@example.com", result.items[0].name)
    assertEquals("JBSWY3DPEHPK3PXP", result.items[0].secret)
    assertEquals("SHA1", result.items[0].algorithm)
    assertEquals(6, result.items[0].digits)
  }

  @Test
  fun parsesMicrosoftRowsWithAccountTypeMappingAndWarnings() {
    val result = VaultTotpImport.parseMicrosoftRows(
      listOf(
        VaultTotpImport.RawMicrosoftRow("GitHub", "alice@example.com", "jbswy3dpehpk3pxp", "", 0),
        VaultTotpImport.RawMicrosoftRow("Microsoft", "msa@example.com", "MFRGGZDFMZTWQ2LK", "", 1),
        VaultTotpImport.RawMicrosoftRow("CorpSHA256", "corp@example.com", "GEZDGNBVGY3TQOJQ", "", 2),
        VaultTotpImport.RawMicrosoftRow("EncryptedOnly", "enc@example.com", "", "ciphertext", 0),
        VaultTotpImport.RawMicrosoftRow("NoSecret", "none@example.com", "", "", 0),
      ),
    )

    assertEquals("microsoft", result.source)
    assertEquals(3, result.items.size)
    assertEquals(1, result.skippedEncrypted)
    assertEquals(1, result.skippedEmpty)

    assertEquals("SHA1", result.items[0].algorithm)
    assertNull(result.items[0].warning)

    assertEquals("SHA1", result.items[1].algorithm)
    assertNotNull(result.items[1].warning)

    assertEquals("SHA256", result.items[2].algorithm)
    assertEquals("GEZDGNBVGY3TQOJQ", result.items[2].secret)
  }

  @Test
  fun parsesSteamGuardJsonWithSharedSecretAndUriFallback() {
    val rawSecret = "12345678901234567890".toByteArray(Charsets.US_ASCII)
    val b64 = org.bouncycastle.util.encoders.Base64.toBase64String(rawSecret)
    val fromShared = VaultTotpImport.parseSteamGuardJson(
      """{"shared_secret":"$b64","account_name":"demo_gamer"}""",
    )
    assertNotNull(fromShared)
    assertEquals("Steam", fromShared!!.issuer)
    assertEquals("demo_gamer", fromShared.name)
    assertEquals("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", fromShared.secret)
    assertEquals(5, fromShared.digits)
    assertEquals("steam", fromShared.encoder)

    val fromUri = VaultTotpImport.parseSteamGuardJson(
      """{"uri":"otpauth://totp/Steam:uri_user?secret=GEZDGNBVGY3TQOJQ&issuer=Steam","account_name":"uri_user"}""",
    )
    assertNotNull(fromUri)
    assertEquals("GEZDGNBVGY3TQOJQ", fromUri!!.secret)
    assertEquals("steam", fromUri.encoder)
  }
}
