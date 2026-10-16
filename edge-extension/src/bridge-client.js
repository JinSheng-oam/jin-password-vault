const PORT_MIN = 32117
const PORT_MAX = 32127
const BRIDGE_VERSION = 1

export class BridgeClientError extends Error {
  constructor (code, message, remote = false) {
    super(message)
    this.code = code
    this.remote = remote
  }
}

const bytesToBase64 = (bytes) => {
  let binary = ''
  bytes.forEach(value => { binary += String.fromCharCode(value) })
  return btoa(binary)
}

const base64ToBytes = (text) => {
  const binary = atob(text)
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

const hexToBytes = (text) => {
  if (!/^[a-f0-9]{64}$/i.test(String(text || ''))) throw new BridgeClientError('PAIRING_INVALID', '配对密钥格式无效')
  return Uint8Array.from(text.match(/.{2}/g), value => parseInt(value, 16))
}

const randomHex = (byteLength) => {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

const deriveKey = async (secret) => {
  const prefix = new TextEncoder().encode('utpm-edge-bridge-v1:')
  const secretBytes = new TextEncoder().encode([...hexToBytes(secret)].map(value => value.toString(16).padStart(2, '0')).join(''))
  const material = new Uint8Array(prefix.length + secretBytes.length)
  material.set(prefix)
  material.set(secretBytes, prefix.length)
  const digest = await crypto.subtle.digest('SHA-256', material)
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

const aadFor = (envelope) => new TextEncoder().encode([
  String(envelope.v),
  String(envelope.ts),
  String(envelope.requestId),
  String(envelope.nonce)
].join('|'))

export const sealEnvelope = async (secret, payload, requestId = randomHex(12)) => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const envelope = {
    v: BRIDGE_VERSION,
    ts: Date.now(),
    requestId,
    nonce: randomHex(16),
    iv: bytesToBase64(iv)
  }
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({
    name: 'AES-GCM',
    iv,
    additionalData: aadFor(envelope),
    tagLength: 128
  }, await deriveKey(secret), new TextEncoder().encode(JSON.stringify(payload))))
  envelope.ciphertext = bytesToBase64(encrypted.slice(0, -16))
  envelope.tag = bytesToBase64(encrypted.slice(-16))
  return envelope
}

export const openEnvelope = async (secret, envelope) => {
  if (!envelope || envelope.v !== BRIDGE_VERSION || !envelope.iv || !envelope.ciphertext || !envelope.tag) {
    throw new BridgeClientError('ENVELOPE_INVALID', '本地桥接响应格式无效')
  }
  const ciphertext = base64ToBytes(envelope.ciphertext)
  const tag = base64ToBytes(envelope.tag)
  const encrypted = new Uint8Array(ciphertext.length + tag.length)
  encrypted.set(ciphertext)
  encrypted.set(tag, ciphertext.length)
  try {
    const plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM',
      iv: base64ToBytes(envelope.iv),
      additionalData: aadFor(envelope),
      tagLength: 128
    }, await deriveKey(secret), encrypted)
    return JSON.parse(new TextDecoder().decode(plaintext))
  } catch (error) {
    throw new BridgeClientError('ENVELOPE_AUTH_FAILED', '无法验证本地桥接响应')
  }
}

export const parsePairingCode = (input) => {
  const parts = String(input || '').trim().split(':')
  const port = Number(parts[1])
  if (parts.length !== 3 || parts[0] !== 'utpm1' || port < PORT_MIN || port > PORT_MAX || !/^[a-f0-9]{64}$/i.test(parts[2])) {
    throw new BridgeClientError('PAIRING_INVALID', '配对信息格式错误，请从 uTools 设置页重新复制')
  }
  return { port, secret: parts[2].toLowerCase() }
}

const getStoredPairing = async () => {
  const result = await chrome.storage.local.get('pairing')
  return result.pairing || null
}

const setStoredPairing = async (pairing) => {
  await chrome.storage.local.set({ pairing })
  return pairing
}

export const clearStoredPairing = async () => chrome.storage.local.remove('pairing')

const portCandidates = (preferred) => {
  const candidates = []
  if (preferred >= PORT_MIN && preferred <= PORT_MAX) candidates.push(preferred)
  for (let port = PORT_MIN; port <= PORT_MAX; port++) {
    if (!candidates.includes(port)) candidates.push(port)
  }
  return candidates
}

const callPort = async (port, secret, method, params) => {
  const requestId = randomHex(12)
  const envelope = await sealEnvelope(secret, { method, params }, requestId)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 500)
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v1/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      cache: 'no-store',
      signal: controller.signal
    })
    if (!response.ok) {
      let code = 'BRIDGE_UNAVAILABLE'
      try {
        const body = await response.json()
        if (body && body.error) code = body.error
      } catch (error) {}
      throw new BridgeClientError(code, code === 'PAIRING_ORIGIN_MISMATCH' ? '此 uTools 密码库已与另一个扩展配对' : '本地桥接拒绝了连接')
    }
    const responseEnvelope = await response.json()
    if (responseEnvelope.requestId !== requestId) throw new BridgeClientError('RESPONSE_MISMATCH', '本地桥接响应与请求不匹配')
    const payload = await openEnvelope(secret, responseEnvelope)
    if (!payload.ok) {
      throw new BridgeClientError(payload.error.code, payload.error.message, true)
    }
    return payload.result
  } finally {
    clearTimeout(timeout)
  }
}

export const callBridge = async (method, params = {}, pairingOverride = null) => {
  const pairing = pairingOverride || await getStoredPairing()
  if (!pairing) throw new BridgeClientError('PAIRING_REQUIRED', '请先粘贴 uTools 生成的配对信息')
  let lastError = null
  for (const port of portCandidates(Number(pairing.port))) {
    try {
      const result = await callPort(port, pairing.secret, method, params)
      if (port !== pairing.port) await setStoredPairing({ ...pairing, port })
      return result
    } catch (error) {
      lastError = error
      if (error.remote) throw error
    }
  }
  throw new BridgeClientError(lastError && lastError.code || 'BRIDGE_OFFLINE', '无法连接 uTools 密码管理器，请先在 uTools 中打开一次插件')
}

export const registerPairing = async (input) => {
  const pairing = parsePairingCode(input)
  await callBridge('pair.register', { extensionId: chrome.runtime.id }, pairing)
  await setStoredPairing(pairing)
  return pairing
}

export const hasStoredPairing = async () => Boolean(await getStoredPairing())
