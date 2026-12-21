'use strict'

const crypto = require('crypto')

const TOTP_DEFAULT_ALGORITHM = 'SHA1'

const TOTP_ALGORITHM_HASHES = {
  SHA1: 'sha1',
  SHA256: 'sha256',
  SHA512: 'sha512'
}

const TOTP_DEFAULT_PERIOD = 30

const TOTP_DEFAULT_DIGITS = 6

const normalizeTotpAlgorithm = (algorithm) => {
  const raw = String(algorithm || TOTP_DEFAULT_ALGORITHM).trim().toUpperCase()
  if (!TOTP_ALGORITHM_HASHES[raw]) throw new Error('不支持的 TOTP 算法（仅支持 SHA1/SHA256/SHA512）')
  return raw
}

const normalizeTotpSecret = (secret) =>
  String(secret || '')
    .replace(/[\s-]/g, '')
    .replace(/=+$/, '')
    .toUpperCase()

const decodeBase32Secret = (secret) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const normalized = normalizeTotpSecret(secret)
  if (!normalized) throw new Error('请输入动态验证码密钥')
  if (!/^[A-Z2-7]+$/.test(normalized)) throw new Error('密钥格式不正确，应为 Base32（A-Z 与 2-7）')
  let bits = 0
  let value = 0
  const bytes = []
  for (const char of normalized) {
    value = (value << 5) | alphabet.indexOf(char)
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  if (bytes.length === 0) throw new Error('密钥长度不足')
  return Buffer.from(bytes)
}

const clampTotpPeriod = (period) => {
  const parsed = parseInt(period, 10)
  if (Number.isNaN(parsed)) return TOTP_DEFAULT_PERIOD
  return Math.max(10, Math.min(300, parsed))
}

const clampTotpDigits = (digits) => {
  const parsed = parseInt(digits, 10)
  if (Number.isNaN(parsed)) return TOTP_DEFAULT_DIGITS
  return Math.max(6, Math.min(8, parsed))
}

const parseTotpInput = (input) => {
  const text = String(input || '').trim()
  if (!text) throw new Error('请输入动态验证码密钥')
  if (!/^otpauth:\/\//i.test(text)) {
    const secret = normalizeTotpSecret(text)
    decodeBase32Secret(secret)
    return {
      secret,
      issuer: '',
      account: '',
      algorithm: TOTP_DEFAULT_ALGORITHM,
      period: TOTP_DEFAULT_PERIOD,
      digits: TOTP_DEFAULT_DIGITS
    }
  }
  const match = text.match(/^otpauth:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#.*)?$/i)
  if (!match) throw new Error('otpauth 链接格式不正确')
  const otpType = String(match[1] || '').toLowerCase()
  if (otpType !== 'totp') throw new Error('目前只支持 totp 类型的动态验证码')
  const params = new URLSearchParams(match[3] || '')
  const algorithm = normalizeTotpAlgorithm(params.get('algorithm'))
  const secret = normalizeTotpSecret(params.get('secret') || '')
  if (!secret) throw new Error('otpauth 链接里没有 secret 参数')
  decodeBase32Secret(secret)
  let account = ''
  try {
    account = decodeURIComponent(match[2] || '')
  } catch (error) {
    account = match[2] || ''
  }
  return {
    secret,
    issuer: params.get('issuer') || '',
    account,
    algorithm,
    period: clampTotpPeriod(params.get('period')),
    digits: clampTotpDigits(params.get('digits'))
  }
}

const generateTotpCode = ({ secret = '', algorithm = TOTP_DEFAULT_ALGORITHM, period, digits, timestamp = Date.now() } = {}) => {
  const key = decodeBase32Secret(secret)
  const normalizedAlgorithm = normalizeTotpAlgorithm(algorithm)
  const normalizedPeriod = clampTotpPeriod(period)
  const normalizedDigits = clampTotpDigits(digits)
  const counter = Math.floor(Number(timestamp) / 1000 / normalizedPeriod)
  const buffer = Buffer.alloc(8)
  buffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0)
  buffer.writeUInt32BE(counter >>> 0, 4)
  const hmac = crypto.createHmac(TOTP_ALGORITHM_HASHES[normalizedAlgorithm], key).update(buffer).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const binary =
    (hmac[offset] & 0x7f) * 0x1000000 +
    ((hmac[offset + 1] & 0xff) << 16) +
    ((hmac[offset + 2] & 0xff) << 8) +
    (hmac[offset + 3] & 0xff)
  const code = String(binary % Math.pow(10, normalizedDigits)).padStart(normalizedDigits, '0')
  const elapsedSeconds = (Number(timestamp) / 1000) % normalizedPeriod
  return {
    code,
    algorithm: normalizedAlgorithm,
    period: normalizedPeriod,
    digits: normalizedDigits,
    remainingSeconds: Math.max(1, Math.ceil(normalizedPeriod - elapsedSeconds))
  }
}

module.exports = {
  TOTP_DEFAULT_ALGORITHM,
  TOTP_DEFAULT_PERIOD,
  TOTP_DEFAULT_DIGITS,
  normalizeTotpAlgorithm,
  normalizeTotpSecret,
  decodeBase32Secret,
  clampTotpPeriod,
  clampTotpDigits,
  parseTotpInput,
  generateTotpCode
}
