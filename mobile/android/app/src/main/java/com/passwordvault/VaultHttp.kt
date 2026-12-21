package com.passwordvault

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import okio.ByteString.Companion.encodeUtf8

/** Supports WebDAV custom verbs; never follows credential-bearing redirects. */
object VaultHttp {
  private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
    .connectTimeout(20, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).callTimeout(25, TimeUnit.SECONDS).build()
  fun request(method: String, url: String, headers: JSONObject, body: String, username: String, password: String, selfhost: Boolean = false): JSONObject {
    require(method in if (selfhost) listOf("GET", "PUT", "POST") else listOf("GET", "PUT", "MKCOL", "DELETE", "LOCK", "UNLOCK"))
    val request = Request.Builder().url(url).header("Cache-Control", "no-cache")
    if (!selfhost) request.header("Authorization", "Basic " + (username + ":" + password).encodeUtf8().base64())
    headers.keys().forEach { name -> request.header(name, headers.getString(name)) }
    request.method(method, if (method in listOf("PUT", "MKCOL", "LOCK", "POST")) body.toRequestBody(headers.optString("Content-Type", "application/json; charset=utf-8").toMediaType()) else null)
    client.newCall(request.build()).execute().use { response ->
      val content = response.body?.let { body ->
        val limit = (if (selfhost) 44 else 32) * 1024 * 1024
        val contentLength = body.contentLength()
        val initialSize = if (contentLength in 8192L..limit.toLong()) contentLength.toInt() else 8192
        body.byteStream().use { stream ->
          val bytes = java.io.ByteArrayOutputStream(initialSize)
          val chunk = ByteArray(8192)
          var count = stream.read(chunk)
          while (count >= 0) { require(bytes.size() + count <= limit); bytes.write(chunk, 0, count); count = stream.read(chunk) }
          bytes.toString("UTF-8")
        }
      } ?: ""
      val responseHeaders = JSONObject()
      response.headers.names().forEach { name -> responseHeaders.put(name.lowercase(), response.headers.values(name).joinToString(",")) }
      return JSONObject().put("status", response.code).put("headers", responseHeaders).put("body", content)
    }
  }
}
