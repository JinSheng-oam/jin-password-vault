'use strict'

const { createServer } = require('node:http')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { openStore, normalizeUsername, usernamePattern, validPassword, verifyPassword, randomToken, digest } = require('./store.cjs')

const { checkRelease } = require('../public/release-update.js')
const { version } = require('../package.json')

const FORMAT = 'moxia-selfhost-1'
const WIRE_LIMIT = 44 * 1024 * 1024
const ID = '[a-f0-9]{32}'
const STRONG_ETAG = /^"[a-f0-9]{64}"$/
const cookie = '__Host-moxia-admin'
const assets = {
  '/admin': ['text/html; charset=utf-8', readFileSync(join(__dirname, 'admin.html'))],
  '/admin.js': ['text/javascript; charset=utf-8', readFileSync(join(__dirname, 'admin.js'))],
  '/admin.css': ['text/css; charset=utf-8', readFileSync(join(__dirname, 'admin.css'))]
}

class HttpError extends Error {
  constructor (status, code, headers) { super(code); Object.assign(this, { status, code, headers }) }
}

function send (res, status, body, headers = {}) {
  const json = body !== undefined && !Buffer.isBuffer(body) && !(body instanceof Uint8Array)
  res.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...(json ? { 'Content-Type': 'application/json; charset=utf-8' } : {}), ...headers })
  res.end(json ? JSON.stringify(body) : body)
}

function readBody (req, limit) {
  if (Number(req.headers['content-length'] || 0) > limit) throw new HttpError(413, 'BODY_TOO_LARGE', { Connection: 'close' })
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    const onData = chunk => {
      bytes += chunk.length
      if (bytes <= limit) { chunks.push(chunk); return }
      req.removeListener('data', onData)
      req.pause()
      reject(new HttpError(413, 'BODY_TOO_LARGE', { Connection: 'close' }))
    }
    req.on('data', onData)
    req.once('end', () => resolve(Buffer.concat(chunks, bytes <= limit ? bytes : 0)))
    req.once('error', reject)
  })
}

function parse (buffer) {
  try {
    const value = JSON.parse(buffer.toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch (_) {}
  throw new HttpError(400, 'INVALID_JSON')
}

function requireJson (req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'JSON_REQUIRED')
}

async function json (req) { requireJson(req); return parse(await readBody(req, 8192)) }

function validateWire (body) {
  const value = parse(body)
  if (Object.keys(value).length !== 6 || value.format !== FORMAT || typeof value.salt !== 'string' || !/^[a-f0-9]{32}$/i.test(value.salt) ||
    typeof value.vaultId !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(value.vaultId) ||
    typeof value.epoch !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(value.epoch) ||
    typeof value.iv !== 'string' || !/^[A-Za-z0-9+/]{16}$/.test(value.iv) ||
    typeof value.ciphertext !== 'string' || value.ciphertext.length < 24 || value.ciphertext.length % 4 || /[^A-Za-z0-9+/]/.test(value.ciphertext.replace(/={1,2}$/, ''))) {
    throw new HttpError(400, 'INVALID_ENVELOPE')
  }
}

function readObjectRefs (header, head) {
  if (header === undefined) return null
  const refs = typeof header === 'string' && header.split(',')
  if (!head || !refs || refs.length > 129 || new Set(refs).size !== refs.length ||
      !/^snapshot-[a-f0-9-]{8,100}\.json$/i.test(refs[0]) ||
      refs.slice(1).some(name => !/^segment-[a-f0-9-]{8,100}\.json$/i.test(name))) {
    throw new HttpError(400, 'INVALID_OBJECT_REFS')
  }
  return refs
}

function createVaultServer ({ filename, origin, quota = 1024 ** 3, now = Date.now, log = () => {} }) {
  const configured = new URL(origin)
  if (configured.protocol !== 'https:' || configured.username || configured.password || configured.pathname !== '/' || configured.search || configured.hash) throw new Error('MOXIA_ORIGIN 必须是 HTTPS 源地址')
  if (!Number.isSafeInteger(quota) || quota < WIRE_LIMIT) throw new Error('MOXIA_QUOTA_BYTES 至少为 44 MiB')
  origin = configured.origin
  const store = openStore(filename)
  const attempts = new Map()
  const windowMs = 5 * 60 * 1000
  let lastSweep = 0
  let activeKdfs = 0
  let activeUploads = 0
  const rateError = () => new HttpError(429, 'RATE_LIMIT', { 'Retry-After': '30' })
  const limit = (name, maximum) => {
    const t = now()
    if (t - lastSweep >= windowMs) {
      for (const [key, entry] of attempts) if (entry.until <= t) attempts.delete(key)
      lastSweep = t
    }
    let entry = attempts.get(name)
    if (!entry || entry.until <= t) {
      if (!entry && attempts.size >= 4096) throw rateError()
      entry = { count: 0, until: t + windowMs }; attempts.set(name, entry)
    }
    if (++entry.count > maximum) throw new HttpError(429, 'RATE_LIMIT', { 'Retry-After': String(Math.ceil((entry.until - t) / 1000)) })
  }
  const withKdf = async action => {
    if (activeKdfs >= 2) throw rateError()
    activeKdfs++
    try { return await action() } finally { activeKdfs-- }
  }
  const authInput = async (req, role) => {
    limit(`${role}:peer:${req.socket.remoteAddress}`, 100)
    const input = await json(req)
    const username = normalizeUsername(input.username)
    limit(`${role}:name:${username.slice(0, 64)}`, 12)
    if (!usernamePattern.test(username) || typeof input.password !== 'string' || !input.password || Buffer.byteLength(input.password) > 1024) throw new HttpError(401, 'INVALID_CREDENTIALS')
    const account = store.findAccount(username, role)
    if (!await withKdf(() => verifyPassword(account, input.password))) throw new HttpError(401, 'INVALID_CREDENTIALS')
    if (!account.enabled) throw new HttpError(403, 'ACCOUNT_DISABLED')
    return { input, account }
  }
  const requireAccount = (token, role) => {
    const account = store.identify(token, role, now())
    if (!account) throw new HttpError(401, 'LOGIN_REQUIRED')
    if (!account.enabled) throw new HttpError(403, 'ACCOUNT_DISABLED')
    return account
  }
  const bearer = req => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1]
  const adminToken = req => new RegExp(`(?:^|;\\s*)${cookie}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(req.headers.cookie || '')?.[1]
  const requireOrigin = req => { if (req.headers.origin !== origin) throw new HttpError(403, 'INVALID_ORIGIN') }
  const setAdminCookie = (token, age) => `${cookie}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`

  async function route (req, res) {
    const { method, url, headers } = req
    if (method === 'GET' && url === '/healthz') return send(res, 204)
    if (method === 'GET' && Object.hasOwn(assets, url)) return send(res, 200, assets[url][1], { 'Content-Type': assets[url][0] })
    if (method === 'POST' && url === '/api/v1/auth/login') {
      const { account, input } = await authInput(req, 'user')
      if (account.must_change) throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED')
      const name = typeof input.deviceName === 'string' ? input.deviceName.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 80) : ''
      const token = store.issueSession(account, name || '墨匣设备', now())
      if (!token) throw new HttpError(401, 'TRY_AGAIN')
      return send(res, 200, { accountId: account.id, token })
    }
    if (method === 'POST' && url === '/api/v1/auth/password') {
      const { account, input } = await authInput(req, 'user')
      if (!validPassword(input.newPassword) || input.newPassword === input.password) throw new HttpError(400, 'INVALID_NEW_PASSWORD')
      if (!await withKdf(() => store.changePassword(account.id, input.newPassword, false, account.auth_version))) throw new HttpError(401, 'TRY_AGAIN')
      return send(res, 204)
    }
    if (method === 'POST' && url === '/api/v1/auth/logout') {
      const account = requireAccount(bearer(req), 'user')
      store.revoke(account.id, account.session_id)
      return send(res, 204)
    }
    if (url?.startsWith('/api/v1/sync/')) {
      const token = bearer(req)
      const account = requireAccount(token, 'user')
      const resource = url.slice('/api/v1/sync/'.length)
      if (method === 'GET' && resource === 'status') return send(res, 200, { format: FORMAT, hasVault: store.hasManifest(account.id) })
      if (method === 'POST' && resource === 'manifest/refs') {
        if (!STRONG_ETAG.test(headers['if-match'] || '')) throw new HttpError(428, 'PRECONDITION_REQUIRED')
        const refs = readObjectRefs(headers['x-moxia-object-refs'], true)
        if (!refs) throw new HttpError(400, 'INVALID_OBJECT_REFS')
        const result = store.registerManifestRefs({ token, etag: headers['if-match'], refs, now: now() })
        return send(res, result.status, undefined, result.etag ? { ETag: result.etag } : {})
      }
      const manifest = resource === 'manifest'
      const object = /^objects\/((?:snapshot|segment)-[a-f0-9-]{8,100}\.json)$/i.exec(resource)
      const archive = /^archives\/(archive-[a-zA-Z0-9-]{8,100}-\d{13}\.json)$/.exec(resource)
      if (!manifest && !object && !archive) throw new HttpError(404, 'NOT_FOUND')
      const name = manifest ? 'manifest' : (object || archive)[1]
      if (method === 'GET') {
        const result = store.readObject(account.id, name, headers['if-none-match'])
        return send(res, result.status, result.body, result.etag ? {
          ETag: result.etag, 'Content-Type': 'application/json; charset=utf-8',
          ...(result.needsRefs ? { 'X-Moxia-Needs-Refs': '1' } : {})
        } : {})
      }
      if (method !== 'PUT') throw new HttpError(405, 'METHOD_NOT_ALLOWED')
      const ifMatch = headers['if-match']; const ifNoneMatch = headers['if-none-match']
      if (!(ifNoneMatch === '*' && !ifMatch || manifest && !ifNoneMatch && STRONG_ETAG.test(ifMatch || ''))) throw new HttpError(428, 'PRECONDITION_REQUIRED')
      const refs = readObjectRefs(headers['x-moxia-object-refs'], manifest || archive)
      const managed = Boolean(object && headers['x-moxia-managed-object'] === '1')
      requireJson(req)
      if (activeUploads >= 4) throw rateError()
      activeUploads++
      try {
        const body = await readBody(req, WIRE_LIMIT)
        validateWire(body)
        return send(res, store.writeObject({ token, name, body, ifMatch, ifNoneMatch, quota, now: now(), refs, managed }))
      } finally { activeUploads-- }
    }
    if (url?.startsWith('/api/v1/admin/')) {
      const path = url.slice('/api/v1/admin'.length)
      if (method !== 'GET') requireOrigin(req)
      if (method === 'POST' && path === '/login') {
        const { account } = await authInput(req, 'admin')
        const token = store.issueSession(account, '管理后台', now())
        if (!token) throw new HttpError(401, 'TRY_AGAIN')
        return send(res, 204, undefined, { 'Set-Cookie': setAdminCookie(token, 28800) })
      }
      const token = adminToken(req)
      const admin = requireAccount(token, 'admin')
      const csrf = digest('moxia-admin-csrf:' + token)
      if (method !== 'GET' && headers['x-csrf-token'] !== csrf) throw new HttpError(403, 'INVALID_CSRF')
      if (method === 'GET' && path === '/session') return send(res, 200, { csrf, username: admin.username, version })
      if (method === 'GET' && path === '/update') {
        try { return send(res, 200, await checkRelease(version, 'server')) }
        catch (_) { throw new HttpError(502, 'UPDATE_UNAVAILABLE') }
      }
      if (method === 'POST' && path === '/logout') {
        store.revoke(admin.id, admin.session_id)
        return send(res, 204, undefined, { 'Set-Cookie': setAdminCookie('', 0) })
      }
      if (method === 'GET' && path === '/users') return send(res, 200, store.listUsers())
      if (method === 'POST' && path === '/users') {
        const username = normalizeUsername((await json(req)).username)
        if (!usernamePattern.test(username)) throw new HttpError(400, 'INVALID_USERNAME')
        const temporaryPassword = randomToken()
        const id = await withKdf(() => store.createAccount(username, 'user', temporaryPassword, { temporary: true, now: now() }))
        if (!id) throw new HttpError(409, 'USERNAME_TAKEN')
        return send(res, 201, { id, username, temporaryPassword })
      }
      const user = new RegExp(`^/users/(${ID})/(devices|disable|enable|reset-password)(?:/(${ID}))?$`).exec(path)
      if (user) {
        const [, id, action, deviceId] = user
        if (method === 'GET' && action === 'devices' && !deviceId) return send(res, 200, store.devices(id, now()))
        if (method === 'DELETE' && action === 'devices' && deviceId) return send(res, store.revokeUser(id, deviceId) ? 204 : 404)
        if (method === 'POST' && !deviceId) {
          if (action === 'reset-password') {
            const temporaryPassword = randomToken()
            if (!await withKdf(() => store.changePassword(id, temporaryPassword, true))) throw new HttpError(404, 'NOT_FOUND')
            return send(res, 200, { temporaryPassword })
          }
          if (action === 'enable' || action === 'disable') return send(res, store.setEnabled(id, action === 'enable') ? 204 : 404)
        }
      }
    }
    throw new HttpError(404, 'NOT_FOUND')
  }

  const server = createServer({ requestTimeout: 60000, headersTimeout: 15000, maxHeaderSize: 8192 }, (req, res) => {
    route(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return
      if (!(error instanceof HttpError)) log('请求处理失败', error.code || error.name)
      send(res, error instanceof HttpError ? error.status : 500, { code: error instanceof HttpError ? error.code : 'INTERNAL' }, error.headers)
    })
  })
  server.on('close', () => store.db.close())
  return { server, store }
}

module.exports = { createVaultServer }
