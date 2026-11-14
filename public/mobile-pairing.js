'use strict'

const crypto = require('crypto')
const core = require('./mobile-sync-core')
const PREFIX = 'utpm-pair:'
const LIFETIME = 180000
// This payload has its own authenticated purpose; it is never a vault envelope.
function createPairing ({ state, key, config, passwordHash, connection, now = Date.now() }) {
  core.syncUrl(connection.url, connection.allowHttp)
  const vault = core.envelopeHeader({ app: 'utpm-mobile-sync', protocol: state.protocol || core.JOURNAL_PROTOCOL, vaultId: state.vaultId, epoch: state.epoch, salt: config.salt, passwordHash })
  const header = { ...vault, app: 'utpm-mobile-pairing', nonce: crypto.randomBytes(16).toString('hex'), expiresAt: now + LIFETIME }
  const plain = { url: connection.url, username: connection.username || '', password: connection.password || '', allowHttp: Boolean(connection.allowHttp) }
  if (JSON.stringify(plain).length > 1200) throw new Error('连接配置过长，请在手机手动填写')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(key.keyV2, 'hex'), iv)
  cipher.setAAD(Buffer.from(core.stable(header)))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plain), 'utf8'), cipher.final()])
  const envelope = { ...header, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: ciphertext.toString('hex') }
  const code = PREFIX + Buffer.from(JSON.stringify(envelope)).toString('base64url')
  if (code.length > 2800) throw new Error('连接配置过长，请在手机手动填写')
  return { code, expiresAt: header.expiresAt }
}
module.exports = { createPairing, PREFIX, LIFETIME }
