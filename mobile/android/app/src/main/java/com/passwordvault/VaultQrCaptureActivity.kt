package com.passwordvault

import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import com.journeyapps.barcodescanner.BarcodeResult
import com.journeyapps.barcodescanner.CaptureManager
import com.journeyapps.barcodescanner.DecoratedBarcodeView

/** Capture the encrypted result before returning to the React activity. */
class VaultQrCaptureActivity : Activity() {
  private lateinit var scanner: DecoratedBarcodeView
  private lateinit var capture: CaptureManager
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContentView(R.layout.vault_qr_capture)
    findViewById<android.view.View>(R.id.vault_qr_close).setOnClickListener { finish() }
    scanner = findViewById(R.id.zxing_barcode_scanner)
    capture = object : CaptureManager(this, scanner) {
      override fun returnResult(result: BarcodeResult) {
        PendingPairingScan.capture(result.text)
        super.returnResult(result)
      }
    }
    capture.initializeFromIntent(intent, savedInstanceState)
    capture.decode()
  }
  override fun onResume() {super.onResume(); capture.onResume()}
  override fun onPause() {super.onPause(); capture.onPause()}
  override fun onDestroy() {capture.onDestroy(); super.onDestroy()}
  override fun onSaveInstanceState(outState: Bundle) {super.onSaveInstanceState(outState); capture.onSaveInstanceState(outState)}
  @Deprecated("Camera permission callback")
  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    capture.onRequestPermissionsResult(requestCode, permissions, grantResults)
  }
  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean = scanner.onKeyDown(keyCode, event) || super.onKeyDown(keyCode, event)
}
