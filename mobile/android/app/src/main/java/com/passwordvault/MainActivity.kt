package com.passwordvault

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import android.os.Build
import android.os.Bundle
import android.content.Intent
import android.app.Activity
import android.window.BackEvent
import android.window.OnBackAnimationCallback
import android.window.OnBackInvokedDispatcher
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.zxing.integration.android.IntentIntegrator

class MainActivity : ReactActivity() {
  private var predictiveBackEnabled = true
  private var canGoBackInApp = false
  private var backCallbackRegistered = false
  private var backAnimCallback: OnBackAnimationCallback? = null

  private fun emitPredictiveBack(phase: String, progress: Double, edge: Int) {
    val ctx = runCatching { reactHost?.currentReactContext }.getOrNull() ?: return
    if (!ctx.hasActiveReactInstance()) return
    val map = Arguments.createMap().apply {
      putString("phase", phase)
      putDouble("progress", progress)
      putInt("edge", edge)
    }
    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("VaultPredictiveBack", map)
  }

  private fun syncPredictiveBackCallback() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
    val shouldRegister = predictiveBackEnabled && canGoBackInApp
    if (shouldRegister == backCallbackRegistered) return
    val dispatcher = onBackInvokedDispatcher
    if (shouldRegister) {
      val cb = backAnimCallback ?: object : OnBackAnimationCallback {
        override fun onBackStarted(backEvent: BackEvent) {
          emitPredictiveBack("start", 0.0, backEvent.swipeEdge)
        }
        override fun onBackProgressed(backEvent: BackEvent) {
          emitPredictiveBack("progress", backEvent.progress.toDouble(), backEvent.swipeEdge)
        }
        override fun onBackCancelled() {
          emitPredictiveBack("cancel", 0.0, 0)
        }
        override fun onBackInvoked() {
          emitPredictiveBack("commit", 1.0, 0)
        }
      }.also { backAnimCallback = it }
      dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT + 1, cb)
      backCallbackRegistered = true
    } else {
      backAnimCallback?.let { dispatcher.unregisterOnBackInvokedCallback(it) }
      backCallbackRegistered = false
    }
  }

  fun updatePredictiveBack(enabled: Boolean, canGoBack: Boolean) {
    runOnUiThread {
      predictiveBackEnabled = enabled
      canGoBackInApp = canGoBack
      syncPredictiveBackCallback()
    }
  }

  override fun onDestroy() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && backCallbackRegistered) {
      backAnimCallback?.let { runCatching { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) } }
      backCallbackRegistered = false
    }
    super.onDestroy()
  }
  @Deprecated("ZXing Activity result")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode == IntentIntegrator.REQUEST_CODE && resultCode == Activity.RESULT_OK) {
      data?.getStringExtra("SCAN_RESULT")?.takeIf { it.startsWith("utpm-pair:") }?.let { PendingPairingScan.capture(it) }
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
