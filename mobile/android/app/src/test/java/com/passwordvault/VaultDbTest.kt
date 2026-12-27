package com.passwordvault

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VaultDbTest {
  private fun stampOf(value: String): VaultDb.RowStamp {
    val head = value.take(128)
    val tail = if (value.length <= 64) value else value.takeLast(64)
    return VaultDb.RowStamp(value.length.toLong(), head, tail)
  }

  private fun chunkOf(value: String, offset: Long, count: Int): String {
    val start = (offset - 1L).toInt()
    if (start >= value.length) return ""
    val end = minOf(value.length, start + count)
    return value.substring(start, end)
  }

  @Test
  fun returnsNullWhenRowMissing() {
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = { null },
      readFull = { error("should not call readFull") },
      readChunk = { _, _ -> error("should not call readChunk") }
    )
    assertNull(actual)
  }

  @Test
  fun readsEmptyAndSmallRowWithoutChunking() {
    assertEquals(
      "",
      VaultDb.readChunkedEnvelope(
        readStamp = { stampOf("") },
        readFull = { error("should not call readFull") },
        readChunk = { _, _ -> error("should not call readChunk") }
      )
    )
    val small = "a".repeat(VaultDb.CHUNK_CHARS)
    var fullCalls = 0
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = { stampOf(small) },
      readFull = { fullCalls++; small },
      readChunk = { _, _ -> error("should not call readChunk") }
    )
    assertEquals(small, actual)
    assertEquals(1, fullCalls)
  }

  @Test
  fun readsMultiMegabyteEnvelopeAcrossChunks() {
    val payload = buildString(3_800_000) {
      val seed = "0123456789abcdef"
      while (length < 3_800_000) append(seed)
    }
    var chunkCalls = 0
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = { stampOf(payload) },
      readFull = { error("should not call readFull for large row") },
      readChunk = { offset, count -> chunkCalls++; chunkOf(payload, offset, count) }
    )
    assertEquals(payload, actual)
    assertEquals(15, chunkCalls)
  }

  @Test
  fun readsExactBoundaryPlusOne() {
    val payload = "x".repeat(VaultDb.CHUNK_CHARS) + "z"
    var chunkCalls = 0
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = { stampOf(payload) },
      readFull = { error("should not call readFull") },
      readChunk = { offset, count -> chunkCalls++; chunkOf(payload, offset, count) }
    )
    assertEquals(payload, actual)
    assertEquals(2, chunkCalls)
  }

  @Test
  fun retriesWhenRowChangesSameLengthMidRead() {
    val first = "A".repeat(20)
    val second = "B".repeat(20)
    var current = first
    var chunkIndex = 0
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = { stampOf(current) },
      readFull = { error("should not call readFull") },
      readChunk = { offset, count ->
        chunkIndex++
        val part = chunkOf(current, offset, count)
        if (chunkIndex == 1) current = second
        part
      },
      chunkChars = 8
    )
    assertEquals(second, actual)
  }

  @Test
  fun retriesChunkedWhenFullReadHitsBlobTooBig() {
    val small = "12345678"
    val large = "9876543210".repeat(3)
    var stampCall = 0
    val actual = VaultDb.readChunkedEnvelope(
      readStamp = {
        stampCall++
        if (stampCall == 1) stampOf(small) else stampOf(large)
      },
      readFull = { throw RuntimeException("too big") },
      readChunk = { offset, count -> chunkOf(large, offset, count) },
      isBlobTooBig = { it is RuntimeException },
      chunkChars = 10
    )
    assertEquals(large, actual)
  }

  @Test(expected = IllegalStateException::class)
  fun failsAfterRepeatedConcurrentMutations() {
    var version = 0
    VaultDb.readChunkedEnvelope(
      readStamp = { version++; stampOf("v$version" + "x".repeat(20)) },
      readFull = { error("should not call readFull") },
      readChunk = { _, count -> "x".repeat(count) },
      chunkChars = 8
    )
  }
}
