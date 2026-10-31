package com.passwordvault

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import android.os.Bundle
import android.content.Intent
import android.app.Activity
import com.google.zxing.integration.android.IntentIntegrator

class MainActivity : ReactActivity() {
  @Deprecated("ZXing Activity result")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode == IntentIntegrator.REQUEST_CODE && resultCode == Activity.RESULT_OK) {
      data?.getStringExtra("SCAN_RESULT")?.let { PendingPairingScan.capture(it) }
    }
    super.onActivityResult(requestCode, resultCode, data)
  }
  override fun onCreate(savedInstanceState: Bundle?) {
    ScreenshotPolicy.apply(window, ScreenshotPolicy.allowed(this))
    super.onCreate(savedInstanceState)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "PasswordVault"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
