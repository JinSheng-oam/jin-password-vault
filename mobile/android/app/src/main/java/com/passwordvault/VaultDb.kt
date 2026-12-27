package com.passwordvault

import android.database.sqlite.SQLiteBlobTooBigException
import android.database.sqlite.SQLiteDatabase

/**
 * Reads vault envelopes from SQLite without tripping Android's 2 MB CursorWindow limit.
 */
object VaultDb {
  // 256K codepoints stays <= 1 MB even for worst-case 4-byte UTF-8 text.
  const val CHUNK_CHARS = 262_144
  private const val MAX_READ_ATTEMPTS = 3

  internal data class RowStamp(val length: Long, val head: String, val tail: String)

  fun readEnvelope(db: SQLiteDatabase, id: String): String? {
    return readChunkedEnvelope(
      readStamp = { readRowStamp(db, id) },
      readFull = {
        db.rawQuery("SELECT envelope FROM vault WHERE id=?", arrayOf(id)).use { cursor ->
          if (cursor.moveToFirst()) cursor.getString(0) else null
        }
      },
      readChunk = { offset, count ->
        db.rawQuery(
          "SELECT substr(envelope, CAST(? AS INTEGER), CAST(? AS INTEGER)) FROM vault WHERE id=?",
          arrayOf(offset.toString(), count.toString(), id)
        ).use { cursor ->
          if (cursor.moveToFirst()) cursor.getString(0) else null
        }
      },
      isBlobTooBig = { it is SQLiteBlobTooBigException }
    )
  }

  private fun readRowStamp(db: SQLiteDatabase, id: String): RowStamp? {
    return db.rawQuery(
      "SELECT length(envelope), substr(envelope, 1, 128), substr(envelope, -64, 64) FROM vault WHERE id=?",
      arrayOf(id)
    ).use { cursor ->
      if (!cursor.moveToFirst() || cursor.isNull(0)) return null
      RowStamp(
        length = cursor.getLong(0),
        head = if (cursor.isNull(1)) "" else cursor.getString(1),
        tail = if (cursor.isNull(2)) "" else cursor.getString(2)
      )
    }
  }

  internal fun readChunkedEnvelope(
    readStamp: () -> RowStamp?,
    readFull: () -> String?,
    readChunk: (offset: Long, count: Int) -> String?,
    isBlobTooBig: (Throwable) -> Boolean = { false },
    chunkChars: Int = CHUNK_CHARS
  ): String? {
    require(chunkChars > 0) { "chunkChars must be positive" }
    repeat(MAX_READ_ATTEMPTS) {
      val before = readStamp() ?: return null
      if (before.length == 0L) return ""
      if (before.length <= chunkChars.toLong()) {
        try {
          return readFull()
        } catch (error: Throwable) {
          if (isBlobTooBig(error)) return@repeat
          throw error
        }
      }
      val builder = StringBuilder(before.length.coerceAtMost(Int.MAX_VALUE.toLong()).toInt())
      var offset = 1L
      var consistent = true
      while (offset <= before.length) {
        val count = minOf(chunkChars.toLong(), before.length - offset + 1L).toInt()
        val chunk = readChunk(offset, count)
        if (chunk.isNullOrEmpty()) {
          consistent = false
          break
        }
        builder.append(chunk)
        offset += count.toLong()
      }
      if (consistent) {
        val after = readStamp()
        if (after == before) return builder.toString()
      }
    }
    throw IllegalStateException("本地密码库记录读取时持续发生变化，请重试")
  }
}
