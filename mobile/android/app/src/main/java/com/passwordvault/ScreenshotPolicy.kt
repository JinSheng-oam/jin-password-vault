package com.passwordvault

import android.content.Context
import android.view.Window
import android.view.WindowManager

object ScreenshotPolicy {
  const val KEY = "allow-screenshots"
  fun allowed(context: Context): Boolean = context.getSharedPreferences("vault-security", Context.MODE_PRIVATE).getBoolean(KEY, false)
  fun apply(window: Window, allowed: Boolean) {
    if (allowed) window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    else window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
  }
}
