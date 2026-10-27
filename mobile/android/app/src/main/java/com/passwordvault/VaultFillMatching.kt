package com.passwordvault

import android.net.Uri
import org.json.JSONObject

  internal data class VaultFillAccount(
    val doc: JSONObject,
    val title: String,
    val username: String,
    val host: String,
    val searchKey: String,
    val matched: Boolean
  )


internal object VaultFillMatching {
  fun isLoginType(hasType: Boolean, type: String) = !hasType || type == "login"
  fun extractHost(link: String): String {
    if (link.isBlank()) return ""
    return try {
      val normalized = if (link.contains("://")) link else "https://$link"
      (Uri.parse(normalized).host ?: "").lowercase().removePrefix("www.")
    } catch (_: Exception) {
      ""
    }
  }

  fun isSmartMatch(
    title: String,
    host: String,
    reportedDomain: String,
    targetPackage: String,
    appLabel: String
  ): Boolean {
    val cleanDomain = reportedDomain.lowercase().removePrefix("www.")
    if (cleanDomain.isNotEmpty() && host.isNotEmpty()) {
      if (host == cleanDomain || host.endsWith(".$cleanDomain") || cleanDomain.endsWith(".$host")) {
        return true
      }
    }
    val lowerTitle = title.lowercase().trim()
    val lowerLabel = appLabel.lowercase().trim()
    if (lowerTitle.length >= 2 && lowerLabel.length >= 2) {
      if (lowerTitle.contains(lowerLabel) || lowerLabel.contains(lowerTitle)) {
        return true
      }
    }
    val pkgTokens = targetPackage.lowercase().split('.').filter {
      it.length >= 3 && it !in listOf("com", "org", "net", "app", "android", "mobile", "client", "cn")
    }
    if (pkgTokens.any { token ->
        (host.isNotEmpty() && host.contains(token)) || (lowerTitle.isNotEmpty() && lowerTitle.contains(token))
      }) {
      return true
    }
    return false
  }

}
