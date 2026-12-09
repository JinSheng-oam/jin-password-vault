'use strict'

const { DatabaseSync } = require('node:sqlite')
const { createHash, randomBytes, scrypt: scryptCallback, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')

const scrypt = promisify(scryptCallback)
const DAYS = 86400000
const OBJECT_GRACE_MS = DAYS
const APPLICATION_ID = 0x4d4f5849
const randomToken = () => randomBytes(32).toString('base64url')
const digest = value => createHash('sha256').update(value).digest('hex')
const newId = () => randomBytes(16).toString('hex')
const usernamePattern = /^[a-z0-9][a-z0-9._-]{1,63}$/
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const normalizeUsername = value => typeof value === 'string' ? value.trim().toLowerCase() : ''
const validPassword = value => typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value) <= 1024

function derivePassword (password, salt) {
  return scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 })
}

async function passwordRecord (password) {
  const salt = randomBytes(16)
  return { salt, hash: await derivePassword(password, salt) }
}

async function verifyPassword (account, password) {
  const actual = await derivePassword(password, account?.salt || Buffer.alloc(16))
  return Boolean(account) && timingSafeEqual(actual, account.hash)
}

function openStore (filename) {
  const db = new DatabaseSync(filename)
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
  db.exec('BEGIN IMMEDIATE')
  const version = db.prepare('PRAGMA user_version').get().user_version
  const applicationId = db.prepare('PRAGMA application_id').get().application_id
  if (version > 2 || applicationId !== 0 && applicationId !== APPLICATION_ID) { db.close(); throw new Error('数据库格式与当前服务不兼容') }
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, role TEXT NOT NULL CHECK (role IN ('admin','user')),
      salt BLOB NOT NULL, hash BLOB NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
      must_change INTEGER NOT NULL DEFAULT 0, auth_version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), token_hash TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account_id);
    CREATE TABLE IF NOT EXISTS objects (
      account_id TEXT NOT NULL REFERENCES accounts(id), name TEXT NOT NULL, etag TEXT NOT NULL,
      body BLOB NOT NULL, PRIMARY KEY (account_id, name)
    ) STRICT;
    ${version < 2 ? `
      ALTER TABLE objects ADD COLUMN touched_at INTEGER;
      ALTER TABLE objects ADD COLUMN refs TEXT;
      UPDATE objects SET touched_at = -1 WHERE name LIKE 'snapshot-%' OR name LIKE 'segment-%';
      CREATE INDEX objects_gc ON objects(account_id, touched_at) WHERE touched_at IS NOT NULL;
    ` : ''}
    PRAGMA application_id = ${APPLICATION_ID};
    PRAGMA user_version = 2;
    COMMIT;
  `)
  const byName = db.prepare('SELECT * FROM accounts WHERE username = ? AND role = ?')
  const byId = db.prepare('SELECT * FROM accounts WHERE id = ?')
  const sessionByHash = db.prepare(`SELECT s.id AS session_id, s.expires_at, a.id, a.username, a.role, a.enabled
    FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND a.role = ? AND s.expires_at > ?`)
  const deleteSessions = db.prepare('DELETE FROM sessions WHERE account_id = ?')
  const objectMeta = db.prepare('SELECT etag, refs, length(body) AS bytes FROM objects WHERE account_id = ? AND name = ?')
  const manifestExists = db.prepare("SELECT 1 FROM objects WHERE account_id = ? AND name = 'manifest'")
  const objectRow = db.prepare(`SELECT etag, refs IS NULL AS missing_refs,
    CASE WHEN etag = ? THEN NULL ELSE body END AS body FROM objects WHERE account_id = ? AND name = ?`)
  const register = db.prepare('INSERT INTO accounts (id, username, role, salt, hash, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const sessionInsert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)')
  const quotaUsed = db.prepare('SELECT coalesce(sum(length(body)), 0) AS bytes FROM objects WHERE account_id = ?')
  const upsert = db.prepare(`INSERT INTO objects (account_id, name, etag, body, touched_at, refs) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id,name) DO UPDATE SET etag = excluded.etag, body = excluded.body, touched_at = excluded.touched_at, refs = excluded.refs`)
  const touchRefs = db.prepare('UPDATE objects SET touched_at = ? WHERE account_id = ? AND touched_at >= 0 AND name IN (SELECT value FROM json_each(?))')
  const preserveLegacy = db.prepare('UPDATE objects SET touched_at = NULL WHERE account_id = ? AND touched_at IS NOT NULL')
  const hasOpaqueArchive = db.prepare("SELECT 1 FROM objects WHERE account_id = ? AND name LIKE 'archive-%' AND refs IS NULL LIMIT 1")
  const adoptLegacy = db.prepare('UPDATE objects SET touched_at = ? WHERE account_id = ? AND touched_at = -1')
  const registerRefs = db.prepare("UPDATE objects SET refs = ?, etag = ? WHERE account_id = ? AND name = 'manifest'")
  const missingRef = db.prepare(`SELECT 1 FROM json_each(?) AS ref WHERE NOT EXISTS (
    SELECT 1 FROM objects WHERE account_id = ? AND name = ref.value
  ) LIMIT 1`)
  const collect = db.prepare(`WITH protected(name) AS MATERIALIZED (
    SELECT ref.value FROM objects AS head, json_each(head.refs) AS ref
    WHERE head.account_id = $account AND head.refs IS NOT NULL
  )
  DELETE FROM objects WHERE account_id = $account AND name <> $writing AND touched_at BETWEEN 0 AND $cutoff
    AND NOT EXISTS (SELECT 1 FROM objects WHERE account_id = $account AND name = 'manifest' AND refs IS NULL)
    AND name NOT IN (SELECT name FROM protected)`)
  const updatePassword = db.prepare('UPDATE accounts SET salt = ?, hash = ?, must_change = ?, auth_version = auth_version + 1 WHERE id = ?')
  const transaction = fn => {
    db.exec('BEGIN IMMEDIATE')
    try { const result = fn(); db.exec('COMMIT'); return result } catch (error) { db.exec('ROLLBACK'); throw error }
  }

  const identify = (token, role, now) => tokenPattern.test(token || '') ? sessionByHash.get(digest(token), role, now) : undefined
  return {
    db,
    findAccount: (username, role) => byName.get(username, role),
    async createAccount (username, role, password, { temporary = false, now = Date.now(), onlyFirst = false } = {}) {
      const { salt, hash } = await passwordRecord(password)
      return transaction(() => {
        if (onlyFirst && db.prepare("SELECT 1 FROM accounts WHERE role = 'admin'").get()) return null
        if (db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) return null
        const id = newId()
        register.run(id, username, role, salt, hash, Number(temporary), now)
        return id
      })
    },
    issueSession (account, name, now) {
      return transaction(() => {
        const current = byId.get(account.id)
        if (!current?.enabled || current.must_change || current.auth_version !== account.auth_version) return null
        db.prepare('DELETE FROM sessions WHERE account_id = ? AND expires_at <= ?').run(account.id, now)
        const token = randomToken()
        sessionInsert.run(newId(), account.id, digest(token), name, now, now + (account.role === 'admin' ? 8 * 3600000 : 90 * DAYS))
        return token
      })
    },
    identify,
    async changePassword (id, password, temporary, expectedVersion, adminOnly = false) {
      const { salt, hash } = await passwordRecord(password)
      return transaction(() => {
        const account = byId.get(id)
        if (!account || account.role !== (adminOnly ? 'admin' : 'user')) return false
        if (expectedVersion !== undefined && (!account.enabled || account.auth_version !== expectedVersion)) return false
        updatePassword.run(salt, hash, Number(temporary), id)
        deleteSessions.run(id)
        return true
      })
    },
    listUsers () {
      return db.prepare("SELECT id, username, enabled, must_change, created_at FROM accounts WHERE role = 'user' ORDER BY username").all()
    },
    setEnabled (id, enabled) {
      return transaction(() => {
        const result = db.prepare("UPDATE accounts SET enabled = ?, auth_version = auth_version + 1 WHERE id = ? AND role = 'user'").run(Number(enabled), id)
        if (!enabled) deleteSessions.run(id)
        return result.changes === 1
      })
    },
    devices (id, now) {
      return db.prepare("SELECT s.id, s.name, s.created_at, s.expires_at FROM sessions s JOIN accounts a ON s.account_id = a.id WHERE a.role = 'user' AND a.id = ? AND s.expires_at > ? ORDER BY s.created_at DESC").all(id, now)
    },
    revoke (accountId, sessionId) {
      return db.prepare('DELETE FROM sessions WHERE account_id = ? AND id = ?').run(accountId, sessionId).changes === 1
    },
    revokeUser (accountId, sessionId) {
      return db.prepare("DELETE FROM sessions WHERE account_id = ? AND id = ? AND account_id IN (SELECT id FROM accounts WHERE role = 'user')").run(accountId, sessionId).changes === 1
    },
    logoutAll () { db.exec('DELETE FROM sessions') },
    hasManifest (id) { return Boolean(manifestExists.get(id)) },
    readObject (id, name, ifNoneMatch) {
      const current = objectRow.get(ifNoneMatch ?? null, id, name)
      if (!current) return { status: 404 }
      const meta = { etag: current.etag, needsRefs: name === 'manifest' && Boolean(current.missing_refs) }
      if (ifNoneMatch === current.etag) return { status: 304, ...meta }
      return { status: 200, ...meta, body: current.body }
    },
    registerManifestRefs ({ token, etag, refs, now }) {
      return transaction(() => {
        const account = identify(token, 'user', now)
        if (!account?.enabled) return { status: 401 }
        const current = objectMeta.get(account.id, 'manifest')
        if (!current || current.etag !== etag) return { status: 412 }
        if (current.refs) return { status: 204, etag }
        const encoded = JSON.stringify(refs)
        if (missingRef.get(encoded, account.id)) return { status: 409 }
        if (!hasOpaqueArchive.get(account.id)) adoptLegacy.run(now, account.id)
        touchRefs.run(now, account.id, encoded)
        // Invalidate older conditional writers before pre-upgrade objects can age out.
        const nextEtag = '"' + digest(etag + encoded) + '"'
        registerRefs.run(encoded, nextEtag, account.id)
        return { status: 204, etag: nextEtag }
      })
    },
    writeObject ({ token, name, body, ifMatch, ifNoneMatch, quota, now, refs = null, managed = false }) {
      return transaction(() => {
        const account = identify(token, 'user', now)
        if (!account?.enabled) return 401
        const current = objectMeta.get(account.id, name)
        if (current ? (!ifMatch || ifMatch !== current.etag) : ifNoneMatch !== '*') return 412
        const head = name === 'manifest' || name.startsWith('archive-')
        const encodedRefs = refs && JSON.stringify(refs)
        if (encodedRefs && missingRef.get(encodedRefs, account.id)) return 409
        if (head) {
          if (encodedRefs) touchRefs.run(now, account.id, encodedRefs)
          if (current?.refs) touchRefs.run(now, account.id, current.refs)
        }
        const opaqueHead = head && !encodedRefs
        const opaqueArchive = opaqueHead && name !== 'manifest'
        const overQuota = () => quotaUsed.get(account.id).bytes - (current?.bytes || 0) + body.length > quota
        const reclaim = () => collect.run({ account: account.id, writing: name, cutoff: now - OBJECT_GRACE_MS }).changes
        if (head && !opaqueHead) reclaim()
        if (overQuota()) {
          if (head) return 507
          if (!reclaim() || overQuota()) return 507
        }
        if (opaqueArchive) preserveLegacy.run(account.id)
        // Existing objects may belong to an opaque head. Start their grace period
        // only after the first tracked manifest, and keep opaque archives intact.
        if (name === 'manifest' && encodedRefs && !current?.refs && !hasOpaqueArchive.get(account.id)) adoptLegacy.run(now, account.id)
        upsert.run(account.id, name, '"' + digest(body) + '"', body, !head && managed ? now : null, encodedRefs)
        return current ? 204 : 201
      })
    }
  }
}

module.exports = { APPLICATION_ID, openStore, normalizeUsername, usernamePattern, validPassword, verifyPassword, randomToken, digest }
