package com.passwordvault

import org.junit.Assert.*
import org.junit.Test

class PendingPairingScanTest {
  @Test fun validScanIsReadOnceAndExpires() {
    PendingPairingScan.capture("utpm-pair:fixture", 1000)
    assertEquals("utpm-pair:fixture", PendingPairingScan.take(1001))
    assertNull(PendingPairingScan.take(1002))
    PendingPairingScan.capture("utpm-pair:fixture", 1000)
    assertNull(PendingPairingScan.take(121001))
    PendingPairingScan.capture("https://example.invalid", 1000)
    assertNull(PendingPairingScan.take(1001))
  }
}
