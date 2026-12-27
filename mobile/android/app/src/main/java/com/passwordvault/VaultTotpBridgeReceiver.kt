package com.passwordvault

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Non-exported receiver invoked exclusively via a one-shot PendingIntent created by VaultTotpBridge. */
class VaultTotpBridgeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    VaultTotpBridge.accept(intent)
  }
}
