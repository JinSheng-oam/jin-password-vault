package com.passwordvault

/** Volatile fallback for an activity result delivered before React has restored its listener. */
object PendingPairingScan {
  private var value: String? = null
  private var capturedAt: Long = 0
  @Synchronized fun capture(code: String?, now: Long = System.nanoTime() / 1_000_000) {
    value = code?.takeIf {it.startsWith("utpm-pair:") && it.length <= 8000}
    capturedAt = now
  }
  @Synchronized fun take(now: Long = System.nanoTime() / 1_000_000): String? {
    val result = value?.takeIf {now >= capturedAt && now - capturedAt <= 120_000}
    value = null
    capturedAt = 0
    return result
  }
}
