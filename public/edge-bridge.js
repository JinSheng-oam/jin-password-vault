const crypto = require('crypto')
const http = require('http')

const BRIDGE_VERSION = 1
const BRIDGE_SERVICE = 'utools-password-manager-edge-bridge'
const PORT_MIN = 32117
const PORT_MAX = 32127
const MAX_BODY_BYTES = 1024 * 1024
const REQUEST_MAX_AGE_MS = 30 * 1000
const REPLAY_TTL_MS = 60 * 1000
const EXTENSION_ORIGIN_PATTERN = /^chrome-extension:\/\/[a-p]{32}$/

class EdgeBridgeError extends Error {
  constructor (code, message) {
    super(message)
    this.code = code
  }
}

const deriveBridgeKey = (secret) => {
  if (!/^[a-f0-9]{64}$/i.test(String(secret || ''))) {
    throw new EdgeBridgeError('PAIRING_INVALID', 'Edge 配对密钥格式无效')
  }
  return crypto.createHash('sha256').update('utpm-edge-bridge-v1:' + secret).digest()
}

const envelopeAad = (envelope) => [
  String(envelope.v),
  String(envelope.ts),
  String(envelope.requestId),
  String(envelope.nonce)
].join('|')

const sealEnvelope = (secret, payload, options = {}) => {
  const ts = Number(options.now || Date.now())
  const requestId = String(options.requestId || crypto.randomBytes(12).toString('hex'))
  const nonce = String(options.nonce || crypto.randomBytes(16).toString('hex'))
  const iv = crypto.randomBytes(12)
  const envelope = { v: BRIDGE_VERSION, ts, requestId, nonce, iv: iv.toString('base64') }
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveBridgeKey(secret), iv)
  cipher.setAAD(Buffer.from(envelopeAad(envelope), 'utf8'))
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final()
  ])
  envelope.ciphertext = ciphertext.toString('base64')
  envelope.tag = cipher.getAuthTag().toString('base64')
  return envelope
}

const pruneReplayCache = (replayCache, now) => {
  for (const [nonce, seenAt] of replayCache.entries()) {
    if (now - seenAt > REPLAY_TTL_MS) replayCache.delete(nonce)
  }
}

const openEnvelope = (secret, envelope, options = {}) => {
  const now = Number(options.now || Date.now())
  const replayCache = options.replayCache || new Map()
  if (!envelope || envelope.v !== BRIDGE_VERSION || !envelope.ts || !envelope.requestId || !envelope.nonce || !envelope.iv || !envelope.ciphertext || !envelope.tag) {
    throw new EdgeBridgeError('ENVELOPE_INVALID', '桥接请求格式无效')
  }
  if (Math.abs(now - Number(envelope.ts)) > REQUEST_MAX_AGE_MS) {
    throw new EdgeBridgeError('REQUEST_EXPIRED', '桥接请求已过期')
  }
  pruneReplayCache(replayCache, now)
  if (replayCache.has(envelope.nonce)) {
    throw new EdgeBridgeError('REQUEST_REPLAYED', '桥接请求已被使用')
  }
  let plaintext = null
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveBridgeKey(secret), Buffer.from(envelope.iv, 'base64'))
    decipher.setAAD(Buffer.from(envelopeAad(envelope), 'utf8'))
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
    plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final()
    ]).toString('utf8')
  } catch (error) {
    throw new EdgeBridgeError('ENVELOPE_AUTH_FAILED', '桥接请求验证失败')
  }
  let payload = null
  try {
    payload = JSON.parse(plaintext)
  } catch (error) {
    throw new EdgeBridgeError('ENVELOPE_INVALID', '桥接请求内容不是合法 JSON')
  }
  replayCache.set(envelope.nonce, now)
  return payload
}

const normalizeError = (error) => ({
  code: error && error.code ? String(error.code) : 'BRIDGE_ERROR',
  message: error && error.message ? String(error.message) : '本地桥接请求失败'
})

const createEdgeBridge = (options) => {
  const replayCache = new Map()
  let server = null
  let port = 0
  let startingPromise = null

  const getSecret = () => String(options.getSecret() || '')
  const getPairedOrigin = () => String(options.getPairedOrigin() || '')

  const setCorsHeaders = (response, origin) => {
    if (EXTENSION_ORIGIN_PATTERN.test(String(origin || ''))) {
      response.setHeader('Access-Control-Allow-Origin', origin)
      response.setHeader('Vary', 'Origin')
    }
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    response.setHeader('Cache-Control', 'no-store')
  }

  const sendJson = (response, statusCode, body, origin = '') => {
    setCorsHeaders(response, origin)
    response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(JSON.stringify(body))
  }

  const readBody = (request) => new Promise((resolve, reject) => {
    const chunks = []
    let received = 0
    request.on('data', chunk => {
      received += chunk.length
      if (received > MAX_BODY_BYTES) {
        reject(new EdgeBridgeError('REQUEST_TOO_LARGE', '桥接请求内容过大'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })

  const handleRequest = async (request, response) => {
    const origin = String(request.headers.origin || '')
    if (request.method === 'OPTIONS') {
      if (!EXTENSION_ORIGIN_PATTERN.test(origin)) return sendJson(response, 403, { error: 'FORBIDDEN' })
      return sendJson(response, 204, {}, origin)
    }
    if (request.method === 'GET' && request.url === '/health') {
      return sendJson(response, 200, {
        ok: true,
        service: BRIDGE_SERVICE,
        version: BRIDGE_VERSION,
        paired: Boolean(getSecret() && getPairedOrigin()),
        port
      }, EXTENSION_ORIGIN_PATTERN.test(origin) ? origin : '')
    }
    if (request.method !== 'POST' || request.url !== '/v1/rpc') {
      return sendJson(response, 404, { error: 'NOT_FOUND' }, origin)
    }
    if (!EXTENSION_ORIGIN_PATTERN.test(origin)) {
      return sendJson(response, 403, { error: 'FORBIDDEN' })
    }
    const secret = getSecret()
    if (!secret) return sendJson(response, 409, { error: 'PAIRING_REQUIRED' }, origin)
    const pairedOrigin = getPairedOrigin()
    if (pairedOrigin && pairedOrigin !== origin) {
      return sendJson(response, 403, { error: 'PAIRING_ORIGIN_MISMATCH' })
    }

    let requestEnvelope = null
    let requestPayload = null
    try {
      requestEnvelope = JSON.parse(await readBody(request))
      requestPayload = openEnvelope(secret, requestEnvelope, { replayCache })
      if (!requestPayload || typeof requestPayload.method !== 'string') {
        throw new EdgeBridgeError('RPC_INVALID', 'RPC 方法无效')
      }
      let result = null
      if (requestPayload.method === 'pair.register') {
        const extensionId = String(requestPayload.params && requestPayload.params.extensionId || '')
        if (origin !== 'chrome-extension://' + extensionId) {
          throw new EdgeBridgeError('PAIRING_ORIGIN_MISMATCH', '扩展来源与配对信息不一致')
        }
        options.setPairedOrigin(origin)
        result = { paired: true, origin }
      } else if (requestPayload.method === 'pair.revoke') {
        if (!pairedOrigin) throw new EdgeBridgeError('PAIRING_REQUIRED', '当前没有可撤销的 Edge 配对')
        options.removeSecret()
        options.setPairedOrigin('')
        replayCache.clear()
        if (options.onLock) options.onLock()
        result = { paired: false, revoked: true }
      } else {
        if (!pairedOrigin) throw new EdgeBridgeError('PAIRING_REQUIRED', '请先完成 Edge 扩展配对')
        result = await options.dispatch(requestPayload.method, requestPayload.params || {})
      }
      return sendJson(response, 200, sealEnvelope(secret, { ok: true, result }, {
        requestId: requestEnvelope.requestId
      }), origin)
    } catch (error) {
      const normalized = normalizeError(error)
      if (requestEnvelope && requestPayload) {
        return sendJson(response, 200, sealEnvelope(secret, { ok: false, error: normalized }, {
          requestId: requestEnvelope.requestId
        }), origin)
      }
      return sendJson(response, 401, { error: normalized.code }, origin)
    }
  }

  const listenOnPort = (candidate) => new Promise((resolve, reject) => {
    const candidateServer = http.createServer((request, response) => {
      handleRequest(request, response).catch(error => {
        sendJson(response, 500, { error: normalizeError(error).code }, String(request.headers.origin || ''))
      })
    })
    const onError = (error) => {
      candidateServer.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      candidateServer.removeListener('error', onError)
      candidateServer.on('error', error => console.warn('[密码管理][Edge 桥接服务异常]', error.message))
      server = candidateServer
      port = candidate
      options.setPreferredPort(candidate)
      resolve(candidate)
    }
    candidateServer.once('error', onError)
    candidateServer.once('listening', onListening)
    candidateServer.listen(candidate, '127.0.0.1')
  })

  const start = () => {
    if (server && port) return Promise.resolve(port)
    if (startingPromise) return startingPromise
    const preferred = Number(options.getPreferredPort() || PORT_MIN)
    const candidates = []
    if (preferred >= PORT_MIN && preferred <= PORT_MAX) candidates.push(preferred)
    for (let candidate = PORT_MIN; candidate <= PORT_MAX; candidate++) {
      if (!candidates.includes(candidate)) candidates.push(candidate)
    }
    startingPromise = (async () => {
      let lastError = null
      for (const candidate of candidates) {
        try {
          return await listenOnPort(candidate)
        } catch (error) {
          lastError = error
          if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error
        }
      }
      throw lastError || new Error('没有可用的 Edge 桥接端口')
    })().finally(() => {
      startingPromise = null
    })
    return startingPromise
  }

  const stop = () => new Promise(resolve => {
    if (!server) return resolve()
    const current = server
    server = null
    port = 0
    current.close(() => resolve())
  })

  const generatePairing = async () => {
    await start()
    const secret = crypto.randomBytes(32).toString('hex')
    options.setSecret(secret)
    options.setPairedOrigin('')
    if (options.onLock) options.onLock()
    return {
      code: ['utpm1', String(port), secret].join(':'),
      port,
      paired: false
    }
  }

  const revokePairing = () => {
    options.removeSecret()
    options.setPairedOrigin('')
    replayCache.clear()
    if (options.onLock) options.onLock()
    return true
  }

  const getStatus = () => ({
    running: Boolean(server && port),
    port,
    configured: Boolean(getSecret()),
    paired: Boolean(getSecret() && getPairedOrigin())
  })

  return { start, stop, generatePairing, revokePairing, getStatus }
}

module.exports = {
  BRIDGE_VERSION,
  BRIDGE_SERVICE,
  PORT_MIN,
  PORT_MAX,
  EdgeBridgeError,
  deriveBridgeKey,
  sealEnvelope,
  openEnvelope,
  createEdgeBridge
}
