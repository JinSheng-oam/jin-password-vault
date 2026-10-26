package com.passwordvault

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Intent
import android.os.CancellationSignal
import android.service.autofill.*
import android.view.View
import android.widget.RemoteViews
import java.util.concurrent.atomic.AtomicInteger

/** Returns only an authenticated placeholder. No decrypted index or background vault key. */
class VaultAutofillService : AutofillService() {
  companion object { private val serial = AtomicInteger(1) }
  override fun onFillRequest(request: FillRequest, signal: CancellationSignal, callback: FillCallback) {
    try {
      val structure = request.fillContexts.lastOrNull()?.structure ?: return callback.onSuccess(null)
      val targetPackage = structure.activityComponent.packageName
      if (targetPackage == packageName || !getDatabasePath("password-vault.db").exists()) return callback.onSuccess(null)
      val nodes = ArrayList<AssistStructure.ViewNode>()
      var visited = 0
      var oversized = false
      val domains = HashSet<String>()
      fun visit(node: AssistStructure.ViewNode, depth: Int) {
        if (depth > 40 || ++visited > 4096 || signal.isCanceled) { oversized = true; return }
        node.webDomain?.takeIf { it.length <= 253 }?.let { domains.add(it) }
        if (node.autofillId != null && node.autofillType == View.AUTOFILL_TYPE_TEXT && node.visibility == View.VISIBLE && node.isEnabled) nodes.add(node)
        for (i in 0 until node.childCount) visit(node.getChildAt(i), depth + 1)
      }
      for (i in 0 until structure.windowNodeCount) visit(structure.getWindowNodeAt(i).rootViewNode, 0)
      if (signal.isCanceled) return
      if (oversized || domains.size > 1) return callback.onSuccess(null)
      val selected = VaultFillForms.select(nodes.mapIndexed { index, node -> VaultFillForms.Field(index, node.autofillHints?.toList() ?: emptyList(), node.inputType, node.idEntry ?: "", node.isFocused) }) ?: return callback.onSuccess(null)
      val passId = nodes[selected.password].autofillId!!
      val userId = selected.username?.let { nodes[it].autofillId!! }
      val intent = Intent(this, VaultFillActivity::class.java).putExtra("password-id", passId).putExtra("username-id", userId).putExtra("target-package", targetPackage).putExtra("reported-domain", domains.firstOrNull() ?: "").putExtra("expires-at", System.currentTimeMillis() + 120000)
      val sender = PendingIntent.getActivity(this, serial.incrementAndGet(), intent, PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT).intentSender
      val presentation = RemoteViews(packageName, R.layout.autofill_dataset_item).apply {
        setTextViewText(R.id.autofill_title, "密码库 · 认证并选择账号")
        setTextViewText(R.id.autofill_subtitle, if (domains.isNotEmpty()) "验证后为 ${domains.first()} 选择凭据" else "验证身份后安全填入当前表单")
      }
      val dataset = Dataset.Builder(presentation).setValue(passId, null).setAuthentication(sender)
      if (userId != null) dataset.setValue(userId, null)
      callback.onSuccess(FillResponse.Builder().addDataset(dataset.build()).build())
    } catch (_: Exception) { if (!signal.isCanceled) callback.onSuccess(null) }
  }
  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) { callback.onSuccess() }
}
