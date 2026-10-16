package com.passwordvault

import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.MockResponse
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class VaultHttpTest {
  @Test fun webdavCustomMethodAndConditionalHeadersReachTheServer() {
    val server = MockWebServer()
    server.enqueue(MockResponse().setResponseCode(201))
    server.enqueue(MockResponse().setHeader("ETag", "\"42\"").setBody("中文密文载荷"))
    server.start()
    try {
      val url = server.url("/dav/").toString()
      assertEquals(201, VaultHttp.request("MKCOL", url, JSONObject(), "", "test", "fake").getInt("status"))
      val result = VaultHttp.request("PUT", url, JSONObject().put("If-Match", "\"41\""), "中文密文载荷", "test", "fake")
      assertEquals("中文密文载荷", result.getString("body"))
      assertEquals("\"42\"", result.getJSONObject("headers").getString("etag"))
      assertEquals("MKCOL", server.takeRequest().method)
      val put = server.takeRequest()
      assertEquals("PUT", put.method)
      assertEquals("\"41\"", put.getHeader("If-Match"))
      assertEquals("Basic dGVzdDpmYWtl", put.getHeader("Authorization"))
      assertEquals("中文密文载荷", put.body.readUtf8())
    } finally { server.shutdown() }
  }
  @Test fun redirectsDoNotForwardAuthorizationOrFollowAnotherServer() {
    val server = MockWebServer()
    server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "/target"))
    server.start()
    try {
      assertEquals(302, VaultHttp.request("GET", server.url("/redirect").toString(), JSONObject(), "", "test", "fake").getInt("status"))
      assertEquals(1, server.requestCount)
    } finally { server.shutdown() }
  }
  @Test fun lockXmlAndTokenHeadersReachTheServer() {
    val server = MockWebServer()
    val token = "<urn:uuid:fixture-lock>"
    server.enqueue(MockResponse().setResponseCode(200).setHeader("Lock-Token", token))
    server.enqueue(MockResponse().setResponseCode(201))
    server.enqueue(MockResponse().setResponseCode(204))
    server.start()
    try {
      val url = server.url("/dav/vault.json").toString()
      val xml = "<d:lockinfo xmlns:d=\"DAV:\"><d:lockscope><d:exclusive/></d:lockscope></d:lockinfo>"
      val lock = VaultHttp.request("LOCK", url, JSONObject().put("Content-Type", "application/xml").put("Depth", "0").put("Timeout", "Second-60"), xml, "test", "fake")
      assertEquals(token, lock.getJSONObject("headers").getString("lock-token"))
      val captured = server.takeRequest()
      assertEquals("LOCK", captured.method)
      assertEquals("application/xml; charset=utf-8", captured.getHeader("Content-Type"))
      assertEquals("Second-60", captured.getHeader("Timeout"))
      assertEquals(xml, captured.body.readUtf8())
      VaultHttp.request("PUT", url, JSONObject().put("If", "($token)"), "密文", "test", "fake")
      assertEquals("($token)", server.takeRequest().getHeader("If"))
      VaultHttp.request("UNLOCK", url, JSONObject().put("Lock-Token", token), "", "test", "fake")
      val unlock = server.takeRequest()
      assertEquals("UNLOCK", unlock.method)
      assertEquals(token, unlock.getHeader("Lock-Token"))
    } finally { server.shutdown() }
  }
}
