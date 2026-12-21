'use strict'

const { normalizeTotpConfig, TOTP_ALGORITHMS } = require('./entry-policy')

const WEB_CRYPTO_HASH = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }

function parseTotpInput (value, overrideConfig = null) {
  const rawInput = String(value || '').trim()
  let secret = rawInput
  let config = normalizeTotpConfig(overrideConfig)
  if (/^otpauth:\/\//i.test(rawInput)) {
    const match = rawInput.match(/^otpauth:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#.*)?$/i)
    if (!match) throw new Error('otpauth 链接格式不正确')
    if (String(match[1] || '').toLowerCase() !== 'totp') throw new Error('仅支持 TOTP 动态验证码链接')
    const params = new URLSearchParams(match[3] || '')
    const rawAlg = (params.get('algorithm') || config.algorithm || 'SHA1').toUpperCase()
    if (!TOTP_ALGORITHMS.includes(rawAlg)) throw new Error('不支持的 TOTP 算法（仅支持 SHA1/SHA256/SHA512）')
    const rawDigits = params.get('digits')
    const digits = rawDigits ? Number(rawDigits) : config.digits
    if (digits !== 6 && digits !== 8) throw new Error('TOTP 位数仅支持 6 位或 8 位')
    const rawPeriod = params.get('period')
    const period = rawPeriod ? Number(rawPeriod) : config.period
    if (!Number.isFinite(period) || period < 10 || period > 300) throw new Error('TOTP 周期需在 10 至 300 秒之间')
    config = normalizeTotpConfig({ algorithm: rawAlg, digits, period })
    secret = params.get('secret') || ''
  }
  secret = secret.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!/^[A-Z2-7]{2,1024}$/.test(secret)) throw new Error('TOTP 密钥格式无效')
  return { secret, config }
}

function normalizeTotp (value) {
  return parseTotpInput(value).secret
}

async function totpCode (input, configOrNow = undefined, maybeNow = undefined) {
  const hasConfig = configOrNow && typeof configOrNow === 'object'
  const overrideConfig = hasConfig ? configOrNow : null
  const now = hasConfig ? (maybeNow ?? Date.now()) : (configOrNow ?? Date.now())
  const { secret, config } = parseTotpInput(input, overrideConfig)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0; let value = 0; const bytes = []
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255) }
  }
  const raw = new Uint8Array(bytes)
  const counter = new Uint8Array(8)
  const periodMs = config.period * 1000
  new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(now / periodMs)))
  try {
    const hash = WEB_CRYPTO_HASH[config.algorithm] || 'SHA-1'
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash }, false, ['sign'])
    const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter))
    const offset = hmac[hmac.length - 1] & 15
    const number = ((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
    const modulo = 10 ** config.digits
    const elapsedSeconds = Math.floor(now / 1000) % config.period
    return {
      code: String(number % modulo).padStart(config.digits, '0'),
      remaining: config.period - elapsedSeconds,
      algorithm: config.algorithm,
      digits: config.digits,
      period: config.period
    }
  } finally { raw.fill(0); bytes.fill(0) }
}

module.exports = { parseTotpInput, normalizeTotp, totpCode }
