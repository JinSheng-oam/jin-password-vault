'use strict'

function normalizeTotp (value) {
  let secret = String(value || '').trim()
  if (/^otpauth:\/\//i.test(secret)) {
    const uri = new URL(secret)
    if (uri.hostname.toLowerCase() !== 'totp' || (uri.searchParams.get('algorithm') || 'SHA1').toUpperCase() !== 'SHA1' || Number(uri.searchParams.get('digits') || 6) !== 6 || Number(uri.searchParams.get('period') || 30) !== 30) throw new Error('支持 SHA1、6 位、30 秒 TOTP')
    secret = uri.searchParams.get('secret') || ''
  }
  secret = secret.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!/^[A-Z2-7]{2,1024}$/.test(secret)) throw new Error('TOTP 密钥格式无效')
  return secret
}

async function totpCode (input, now = Date.now()) {
  const secret = normalizeTotp(input)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0; let value = 0; const bytes = []
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255) }
  }
  const raw = new Uint8Array(bytes)
  const counter = new Uint8Array(8)
  new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(now / 30000)))
  try {
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
    const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter))
    const offset = hmac[hmac.length - 1] & 15
    const number = ((hmac[offset] & 127) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
    return { code: String(number % 1000000).padStart(6, '0'), remaining: 30 - Math.floor(now / 1000) % 30 }
  } finally { raw.fill(0); bytes.fill(0) }
}

module.exports = { normalizeTotp, totpCode }
