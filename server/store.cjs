'use strict'

const { DatabaseSync } = require('node:sqlite')
const { createHash, randomBytes, scrypt: scryptCallback, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')

const scrypt = promisify(scryptCallback)
const DAYS = 86400000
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
  const version = db.prepare('PRAGMA user_version').get().user_version
  const applicationId = db.prepare('PRAGMA application_id').get().application_id
  if (version > 1 || applicationId !== 0 && applicationId !== APPLICATION_ID) { db.close(); throw new Error('数据库格式与当前服务不兼容') }
  db.exec(`
    BEGIN IMMEDIATE;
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
    PRAGMA application_id = ${APPLICATION_ID};
    PRAGMA user_version = 1;
    COMMIT;
  `)
  const byName = db.prepare('SELECT * FROM accounts WHERE username = ? AND role = ?')
  const byId = db.prepare('SELECT * FROM accounts WHERE id = ?')
  const sessionByHash = db.prepare(`SELECT s.id AS session_id, s.expires_at, a.id, a.username, a.role, a.enabled
    FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND a.role = ? AND s.expires_at > ?`)
  const deleteSessions = db.prepare('DELETE FROM sessions WHERE account_id = ?')
  const objectMeta = db.prepare('SELECT etag, length(body) AS bytes FROM objects WHERE account_id = ? AND name = ?')
  const objectRow = db.prepare('SELECT body FROM objects WHERE account_id = ? AND name = ?')
  const register = db.prepare('INSERT INTO accounts (id, username, role, salt, hash, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  const sessionInsert = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)')
  const quotaUsed = db.prepare('SELECT coalesce(sum(length(body)), 0) AS bytes FROM objects WHERE account_id = ?')
  const upsert = db.prepare('INSERT INTO objects VALUES (?, ?, ?, ?) ON CONFLICT(account_id,name) DO UPDATE SET etag = excluded.etag, body = excluded.body')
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
    hasManifest (id) { return Boolean(objectMeta.get(id, 'manifest')) },
    readObject (id, name, ifNoneMatch) {
      const current = objectMeta.get(id, name)
      if (!current) return { status: 404 }
      if (ifNoneMatch === current.etag) return { status: 304, etag: current.etag }
      return { status: 200, etag: current.etag, body: objectRow.get(id, name).body }
    },
    writeObject ({ token, name, body, ifMatch, ifNoneMatch, quota, now }) {
      return transaction(() => {
        const account = identify(token, 'user', now)
        if (!account?.enabled) return 401
        const current = objectMeta.get(account.id, name)
        if (current ? (!ifMatch || ifMatch !== current.etag) : ifNoneMatch !== '*') return 412
        if (quotaUsed.get(account.id).bytes - (current?.bytes || 0) + body.length > quota) return 507
        upsert.run(account.id, name, '"' + digest(body) + '"', body)
        return current ? 204 : 201
      })
    }
  }
}

module.exports = { APPLICATION_ID, openStore, normalizeUsername, usernamePattern, validPassword, verifyPassword, randomToken, digest }
