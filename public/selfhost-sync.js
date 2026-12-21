'use strict'

const { byteLength, envelopeHeader, stable, syncUrl } = require('./mobile-sync-core')
const { syncError } = require('./mobile-sync-runtime')

const FORMAT = 'moxia-selfhost-1'
const MAX_ENVELOPE_BYTES = 32 * 1024 * 1024
const MAX_WIRE_BYTES = 44 * 1024 * 1024
const ACCOUNT_ID = /^[0-9a-f]{32}$/
const TOKEN = /^[A-Za-z0-9_-]{43}$/
const OBJECT = /^(snapshot|segment)-[a-f0-9-]{8,100}\.json$/i
const objectRefs = manifest => [manifest.snapshot.file, ...manifest.segments.map(segment => segment.file)].join(',')

function selfhostOrigin (value) {
  let url
  try { url = new URL(String(value || '').trim()) } catch (_) { throw new Error('请输入自建服务器的 HTTPS 地址') }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('请输入不含路径或凭据的自建服务器 HTTPS 地址')
  }
  return url.origin
}

const connectionIdentity = connection => connection?.provider === 'selfhost'
  ? `${selfhostOrigin(connection.url)}/#${connection.accountId}`
  : connection?.url ? syncUrl(connection.url, connection.allowHttp) : ''

function parseJson (body) {
  try { return JSON.parse(body) } catch (_) { throw syncError('SYNC_FORMAT', '自建服务器返回了无效数据') }
}

function checkResponse (response, login = false) {
  const status = response.status
  if (status === 401) throw syncError('SYNC_AUTH', login ? '服务器账号或登录密码错误' : '服务器登录已过期，请重新登录')
  if (status === 403) {
    if (login && parseJson(response.body)?.code === 'PASSWORD_CHANGE_REQUIRED') throw syncError('SELFHOST_PASSWORD_CHANGE', '请设置新的服务器登录密码')
    throw syncError('SYNC_FORBIDDEN', '账号已停用或无法访问此密码库')
  }
  if (status === 413) throw syncError('SYNC_SIZE', '同步文件超过大小限制')
  if (status === 429) throw syncError('SYNC_RATE', '请求过于频繁，请稍后重试', { retryAfterMs: Math.min(3600000, Number(response.headers['retry-after']) * 1000 || 30000) })
  if (status === 507) throw syncError('SYNC_QUOTA', '服务器密码库空间已满，请联系管理员')
  if (status >= 500) throw syncError('SYNC_SERVER', '自建服务器暂不可用')
  return response
}

async function loginSelfhost (request, params, current, deviceName) {
  const url = selfhostOrigin(params.url)
  const username = String(params.username || '').trim().toLowerCase()
  const password = String(params.password || '')
  const newPassword = String(params.newPassword || '')
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(username) || !password || byteLength(password) > 1024 || byteLength(newPassword) > 1024) throw new Error('请输入有效的服务器账号和登录密码')
  if (params.masterPassword && (password === params.masterPassword || newPassword === params.masterPassword)) throw new Error('服务器登录密码必须与密码库主密码不同')
  if (current?.provider === 'selfhost' && (url !== selfhostOrigin(current.url) || username !== current.username)) throw new Error('请使用当前绑定的服务器和账号重新登录')
  const headers = { 'Content-Type': 'application/json' }
  if (newPassword) {
    const response = checkResponse(await request('POST', url + '/api/v1/auth/password', headers, JSON.stringify({ username, password, newPassword })), true)
    if (response.status !== 204) throw new Error('更新服务器登录密码失败，请检查新密码（至少 12 个字符）')
  }
  const response = checkResponse(await request('POST', url + '/api/v1/auth/login', headers, JSON.stringify({ username, password: newPassword || password, deviceName })), true)
  if (response.status !== 200) throw new Error('自建服务器登录失败，请检查服务器地址')
  const result = parseJson(response.body)
  if (!ACCOUNT_ID.test(result?.accountId || '') || !TOKEN.test(result?.token || '')) throw syncError('SYNC_FORMAT', '自建服务器返回的登录信息无效')
  const connection = { provider: 'selfhost', url, username, accountId: result.accountId, token: result.token }
  if (current?.provider === 'selfhost' && current.accountId !== connection.accountId) {
    await revokeSelfhost(request, connection).catch(() => {})
    throw new Error('服务器账号标识已变化，原密码库和连接仍保留')
  }
  return connection
}

const authorize = connection => ({ Authorization: 'Bearer ' + connection.token })

async function revokeSelfhost (request, connection) {
  if (connection?.provider !== 'selfhost' || !TOKEN.test(connection.token || '')) return
  await request('POST', selfhostOrigin(connection.url) + '/api/v1/auth/logout', authorize(connection), '')
}

function wireHeader (value) {
  const { format, salt, vaultId, epoch } = value || {}
  if (format !== FORMAT || !/^[a-f0-9]{32}$/i.test(salt || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(vaultId || '') || !/^[a-zA-Z0-9-]{8,100}$/.test(epoch || '')) throw syncError('SYNC_FORMAT', '自建同步文件格式异常')
  return { format, salt, vaultId, epoch }
}

function createSelfhostTransport (request, connection, codec, cache = {}, nativeAuth = false) {
  const base = selfhostOrigin(connection.url) + '/api/v1/sync'
  if (!ACCOUNT_ID.test(connection.accountId || '') || (!nativeAuth && !TOKEN.test(connection.token || ''))) throw syncError('SYNC_AUTH', '请重新登录自建服务器')
  const identity = connectionIdentity(connection)
  const send = async (method, path, headers = {}, body = '') => checkResponse(await request(method, base + path, nativeAuth ? headers : { ...headers, ...authorize(connection) }, body))
  const invalidateCache = () => { delete cache.identity; delete cache.value }
  const readAt = async (path, name, useCache = false) => {
    const cached = useCache && cache.identity === identity ? cache.value : null
    const response = await send('GET', path, cached ? { 'If-None-Match': cached.etag } : {})
    if (response.status === 304 && cached) {
      cached.needsRefs = response.headers['x-moxia-needs-refs'] === '1'
      return cached
    }
    if (response.status === 404) { if (useCache) invalidateCache(); return null }
    if (response.status !== 200 || !/^"[a-f0-9]{64}"$/.test(response.headers.etag || '')) throw syncError('SYNC_FORMAT', '自建服务器返回了无效的同步版本')
    const wire = parseJson(response.body)
    const meta = wireHeader(wire)
    const envelope = await codec.open(wire, meta, connection.accountId, name)
    const inner = envelopeHeader(envelope)
    if (inner.vaultId !== meta.vaultId || inner.epoch !== meta.epoch || inner.salt !== meta.salt) throw syncError('SYNC_FORMAT', '自建同步文件标识不一致')
    const value = { envelope, etag: response.headers.etag, bytes: byteLength(response.body), needsRefs: response.headers['x-moxia-needs-refs'] === '1' }
    if (useCache) Object.assign(cache, { identity, value })
    return value
  }
  const writeAt = async (path, name, envelope, etag, manifest) => {
    const inner = envelopeHeader(envelope)
    const plain = JSON.stringify(envelope)
    if (byteLength(plain) > MAX_ENVELOPE_BYTES) throw syncError('SYNC_SIZE', '同步文件超过 32 MiB，请先备份并维护同步代次')
    const wire = await codec.seal(plain, { format: FORMAT, salt: inner.salt, vaultId: inner.vaultId, epoch: inner.epoch }, connection.accountId, name)
    const body = JSON.stringify(wire)
    if (byteLength(body) > MAX_WIRE_BYTES) throw syncError('SYNC_SIZE', '同步文件超过大小限制')
    if (name === 'manifest') invalidateCache()
    const conditional = etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }
    const refs = manifest && objectRefs(manifest)
    const headers = { 'Content-Type': 'application/json', ...conditional }
    // Optional routing metadata keeps older servers and oversized legacy heads compatible.
    if (refs && refs.length <= 7000) headers['X-Moxia-Object-Refs'] = refs
    if (path.startsWith('/objects/')) headers['X-Moxia-Managed-Object'] = '1'
    const response = await send('PUT', path, headers, body)
    if (response.status === 409 || response.status === 412) return false
    if (![201, 204].includes(response.status)) throw new Error('自建服务器同步写入失败（HTTP ' + response.status + '）')
    return true
  }
  const objectPath = name => {
    if (!OBJECT.test(name)) throw new Error('同步对象名称无效')
    return '/objects/' + name
  }
  const capabilities = { writeMode: 'conditional', warning: '' }
  return {
    read: () => readAt('/manifest', 'manifest', true),
    rememberManifest: async (remote, manifest) => {
      if (!remote.needsRefs) return
      const refs = objectRefs(manifest)
      if (refs.length > 7000) return
      const response = await send('POST', '/manifest/refs', { 'If-Match': remote.etag, 'X-Moxia-Object-Refs': refs }).catch(() => null)
      if (response?.status === 204 && /^"[a-f0-9]{64}"$/.test(response.headers.etag || '')) {
        remote.etag = response.headers.etag
        remote.needsRefs = false
      }
    },
    put: (envelope, etag, manifest) => writeAt('/manifest', 'manifest', envelope, etag, manifest),
    readObject: name => readAt(objectPath(name), name),
    putObject: (name, envelope) => writeAt(objectPath(name), name, envelope),
    archiveManifest: (epoch, envelope, manifest) => {
      if (!/^[a-zA-Z0-9-]{8,100}$/.test(epoch)) throw new Error('同步代次无效')
      const name = `archive-${epoch}-${Date.now()}.json`
      return writeAt('/archives/' + name, name, envelope, undefined, manifest)
    },
    probe: async () => {
      const response = await send('GET', '/status')
      if (response.status !== 200 || parseJson(response.body)?.format !== FORMAT) throw new Error('自建服务器同步版本不受支持')
      return capabilities
    },
    invalidateCache,
    getCapabilities: () => capabilities
  }
}

const encodeContext = (meta, accountId, name) => stable({ ...meta, accountId, name })
const fromHex = value => {
  const len = value.length >>> 1
  const out = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(value.slice(i << 1, (i << 1) + 2), 16)
  }
  return out
}

const fromBase64 = value => {
  const binary = atob(value)
  const len = binary.length
  const out = new Uint8Array(len)
  for (let i = 0; i < len; i++) out[i] = binary.charCodeAt(i)
  return out
}

function toBase64 (data) {
  let text = ''
  for (let i = 0; i < data.length; i += 16384) text += String.fromCharCode(...data.subarray(i, i + 16384))
  return btoa(text)
}

function createWebCryptoCodec (crypto, getRawKey) {
  const textEncoder = new TextEncoder()
  const textDecoder = new TextDecoder('utf-8', { fatal: true })
  const keyCache = new Map()
  const derive = async (meta, accountId) => {
    const raw = await getRawKey(meta)
    if (!raw || typeof raw === 'string' && !/^[a-f0-9]{64}$/i.test(raw)) throw syncError('SYNC_EPOCH_TAKEOVER', '请使用当前密码库主密码验证同步代次')
    if (typeof raw === 'string') {
      const cacheKey = `${accountId}:${raw}`
      const cached = keyCache.get(cacheKey)
      if (cached) return cached
      const base = await crypto.subtle.importKey('raw', fromHex(raw), 'HKDF', false, ['deriveKey'])
      const derived = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: fromHex(accountId), info: textEncoder.encode(FORMAT) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
      if (keyCache.size > 16) keyCache.clear()
      keyCache.set(cacheKey, derived)
      return derived
    }
    const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: fromHex(accountId), info: textEncoder.encode(FORMAT) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  }
  const params = (meta, accountId, name, iv) => ({ name: 'AES-GCM', iv, additionalData: textEncoder.encode(encodeContext(meta, accountId, name)) })
  return {
    async seal (plain, meta, accountId, name) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt(params(meta, accountId, name, iv), await derive(meta, accountId), textEncoder.encode(plain))
      return { ...meta, iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
    },
    async open (wire, meta, accountId, name) {
      if (!/^[A-Za-z0-9+/]{16}$/.test(wire.iv || '') || typeof wire.ciphertext !== 'string' || wire.ciphertext.length > MAX_WIRE_BYTES) throw syncError('SYNC_FORMAT', '自建同步密文格式异常')
      const key = await derive(meta, accountId)
      try {
        const iv = fromBase64(wire.iv)
        const data = fromBase64(wire.ciphertext)
        return JSON.parse(textDecoder.decode(await crypto.subtle.decrypt(params(meta, accountId, name, iv), key, data)))
      } catch (_) { throw syncError('SYNC_INTEGRITY_FAILED', '密码库主密码错误或同步数据未通过验证') }
    }
  }
}

module.exports = { MAX_WIRE_BYTES, connectionIdentity, loginSelfhost, revokeSelfhost, createSelfhostTransport, createWebCryptoCodec }
