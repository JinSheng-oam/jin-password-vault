import { getDomain } from 'tldts'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// Fixed 16-byte AAGUID identifying MoXia synced passkeys ("moxiapasskeyv1\0\0").
const MOXIA_AAGUID = Uint8Array.from([
  0x6d, 0x6f, 0x78, 0x69,
  0x61, 0x70, 0x61, 0x73,
  0x73, 0x6b, 0x65, 0x79,
  0x76, 0x31, 0x00, 0x01
])

export const toBase64Url = (input) => {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const fromBase64Url = (value) => {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

const concatBytes = (...parts) => {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : new Uint8Array(part)))
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const arr of arrays) {
    out.set(arr, offset)
    offset += arr.length
  }
  return out
}

const uint16BE = (num) => new Uint8Array([(num >>> 8) & 0xff, num & 0xff])

const uint32BE = (num) => new Uint8Array([(num >>> 24) & 0xff, (num >>> 16) & 0xff, (num >>> 8) & 0xff, num & 0xff])

const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))

const isLoopbackHostname = (host) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'

export const assertValidRpId = (requestedRpId, pageOrigin) => {
  let url
  try {
    url = new URL(String(pageOrigin || ''))
  } catch (_) {
    throw Object.assign(new Error('无效的网页来源'), { name: 'SecurityError' })
  }
  const hostname = url.hostname.toLowerCase()
  const isLoopback = isLoopbackHostname(hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw Object.assign(new Error('通行密钥仅支持 HTTPS 或本地回环地址'), { name: 'SecurityError' })
  }
  const rpId = (requestedRpId ? String(requestedRpId) : hostname).trim().toLowerCase()
  if (!rpId || rpId.length > 255 || /[:/?#[\]@\s]/.test(rpId)) {
    throw Object.assign(new Error('无效的 RP ID'), { name: 'SecurityError' })
  }
  if (rpId === hostname) return rpId
  if (isLoopback) {
    throw Object.assign(new Error('本地环境 RP ID 必须与当前主机名完全一致'), { name: 'SecurityError' })
  }
  const registrable = getDomain(hostname, { allowPrivateDomains: true })
  if (!registrable) {
    throw Object.assign(new Error('当前主机不支持跨子域 RP ID'), { name: 'SecurityError' })
  }
  const isSuffix = hostname.endsWith('.' + rpId)
  const withinRegistrable = rpId === registrable || rpId.endsWith('.' + registrable)
  if (!isSuffix || !withinRegistrable) {
    throw Object.assign(new Error('RP ID 与当前网页域名不匹配'), { name: 'SecurityError' })
  }
  return rpId
}

export const pickPasskeyAlgorithm = (pubKeyCredParams) => {
  if (!Array.isArray(pubKeyCredParams) || pubKeyCredParams.length === 0) return -7
  const supported = pubKeyCredParams.find((param) => param?.type === 'public-key' && Number(param.alg) === -7)
  if (!supported) {
    throw Object.assign(new Error('当前站点要求的签名算法暂不受支持（需要 ES256）'), { name: 'NotSupportedError' })
  }
  return -7
}

const cborHeader = (majorType, length) => {
  const prefix = majorType << 5
  if (length < 24) return Uint8Array.from([prefix | length])
  if (length < 0x100) return Uint8Array.from([prefix | 24, length])
  if (length < 0x10000) return Uint8Array.from([prefix | 25, (length >>> 8) & 0xff, length & 0xff])
  return Uint8Array.from([prefix | 26, (length >>> 24) & 0xff, (length >>> 16) & 0xff, (length >>> 8) & 0xff, length & 0xff])
}

const compareBytes = (a, b) => {
  if (a.length !== b.length) return a.length - b.length
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

export const encodeCbor = (value) => {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('CBOR only supports safe integers')
    if (value >= 0) return cborHeader(0, value)
    return cborHeader(1, -1 - value)
  }
  if (value instanceof Uint8Array) {
    return concatBytes(cborHeader(2, value.length), value)
  }
  if (typeof value === 'string') {
    const utf8 = encoder.encode(value)
    return concatBytes(cborHeader(3, utf8.length), utf8)
  }
  if (Array.isArray(value)) {
    return concatBytes(cborHeader(4, value.length), ...value.map((item) => encodeCbor(item)))
  }
  if (value instanceof Map || (value && typeof value === 'object')) {
    const entries = value instanceof Map ? [...value.entries()] : Object.entries(value)
    const encodedEntries = entries
      .map(([k, v]) => [encodeCbor(k), encodeCbor(v)])
      .sort(([ak], [bk]) => compareBytes(ak, bk))
    return concatBytes(cborHeader(5, encodedEntries.length), ...encodedEntries.flat())
  }
  throw new Error('Unsupported CBOR value')
}

const trimLeadingZeros = (bytes) => {
  let offset = 0
  while (offset < bytes.length - 1 && bytes[offset] === 0) offset++
  const slice = bytes.subarray(offset)
  return slice[0] & 0x80 ? concatBytes(Uint8Array.from([0]), slice) : slice
}

export const p1363ToDer = (signatureBytes) => {
  const bytes = signatureBytes instanceof Uint8Array ? signatureBytes : new Uint8Array(signatureBytes)
  if (bytes.length !== 64) throw new Error('无效的 P-256 签名长度')
  const r = trimLeadingZeros(bytes.subarray(0, 32))
  const s = trimLeadingZeros(bytes.subarray(32, 64))
  const body = concatBytes(Uint8Array.from([0x02, r.length]), r, Uint8Array.from([0x02, s.length]), s)
  if (body.length >= 128) {
    return concatBytes(Uint8Array.from([0x30, 0x81, body.length]), body)
  }
  return concatBytes(Uint8Array.from([0x30, body.length]), body)
}

export const generatePasskeyMaterial = async ({
  rpId,
  rpName = '',
  userHandle = '',
  userName = '',
  userDisplayName = '',
  algorithm = -7
}) => {
  if (algorithm !== -7) {
    throw Object.assign(new Error('暂仅支持 ES256 (P-256) 通行密钥'), { name: 'NotSupportedError' })
  }
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )
  const [pkcs8, spki, jwk] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
    crypto.subtle.exportKey('spki', keyPair.publicKey),
    crypto.subtle.exportKey('jwk', keyPair.publicKey)
  ])
  const credentialIdBytes = crypto.getRandomValues(new Uint8Array(32))
  const xBytes = fromBase64Url(jwk.x)
  const yBytes = fromBase64Url(jwk.y)
  const coseKeyMap = new Map([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, xBytes],
    [-3, yBytes]
  ])
  const cosePublicKey = encodeCbor(coseKeyMap)
  const spkiBytes = new Uint8Array(spki)
  const credentialId = toBase64Url(credentialIdBytes)
  const transports = ['internal']
  return {
    credentialIdBytes,
    cosePublicKey,
    spkiBytes,
    passkeyRecord: {
      credentialId,
      rpId,
      rpName,
      userHandle,
      userName,
      userDisplayName,
      algorithm: -7,
      privateKey: toBase64Url(pkcs8),
      publicKey: toBase64Url(spkiBytes),
      signCount: 0,
      transports,
      discoverable: true,
      createdAt: Date.now(),
      lastUsedAt: 0
    }
  }
}

export const buildRegistrationResponse = async ({
  challenge,
  origin,
  crossOrigin = false,
  rpId,
  material,
  credProps = false
}) => {
  const clientDataJSON = encoder.encode(
    JSON.stringify({
      type: 'webauthn.create',
      challenge,
      origin,
      crossOrigin: Boolean(crossOrigin)
    })
  )
  const rpIdHash = await sha256(encoder.encode(rpId))
  // UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10) | AT (0x40)
  const flags = 0x5d
  const attestedCredentialData = concatBytes(
    MOXIA_AAGUID,
    uint16BE(material.credentialIdBytes.length),
    material.credentialIdBytes,
    material.cosePublicKey
  )
  const authData = concatBytes(rpIdHash, Uint8Array.from([flags]), uint32BE(0), attestedCredentialData)
  const attestationObject = encodeCbor(
    new Map([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authData]
    ])
  )
  return {
    id: material.passkeyRecord.credentialId,
    rawId: material.passkeyRecord.credentialId,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: credProps ? { credProps: { rk: true } } : {},
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      attestationObject: toBase64Url(attestationObject),
      authenticatorData: toBase64Url(authData),
      publicKey: toBase64Url(material.spkiBytes),
      publicKeyAlgorithm: -7,
      transports: material.passkeyRecord.transports.slice()
    }
  }
}

export const buildAssertionResponse = async ({
  challenge,
  origin,
  crossOrigin = false,
  passkey
}) => {
  if (passkey.algorithm !== -7) {
    throw Object.assign(new Error('不支持的通行密钥签名算法'), { name: 'NotSupportedError' })
  }
  const clientDataJSON = encoder.encode(
    JSON.stringify({
      type: 'webauthn.get',
      challenge,
      origin,
      crossOrigin: Boolean(crossOrigin)
    })
  )
  const [rpIdHash, clientDataHash, privateKey] = await Promise.all([
    sha256(encoder.encode(passkey.rpId)),
    sha256(clientDataJSON),
    crypto.subtle.importKey(
      'pkcs8',
      fromBase64Url(passkey.privateKey),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    )
  ])
  // UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10)
  const flags = 0x1d
  const authData = concatBytes(rpIdHash, Uint8Array.from([flags]), uint32BE(Number(passkey.signCount || 0)))
  const rawSignature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      concatBytes(authData, clientDataHash)
    )
  )
  const derSignature = p1363ToDer(rawSignature)
  return {
    id: passkey.credentialId,
    rawId: passkey.credentialId,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      clientDataJSON: toBase64Url(clientDataJSON),
      authenticatorData: toBase64Url(authData),
      signature: toBase64Url(derSignature),
      userHandle: passkey.userHandle || null
    }
  }
}

export const decodeClientDataJson = (base64Url) => JSON.parse(decoder.decode(fromBase64Url(base64Url)))
