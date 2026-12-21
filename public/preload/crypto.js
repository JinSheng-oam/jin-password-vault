'use strict'

const crypto = require('crypto')
const { CRYPTO_CONFIG_ID } = require('./constants')
const { AES_GCM_PREFIX } = require('./constants')

function createCrypto({ getDb }) {
  const getLegacyKeyIv = (passphrase) => {
    const hash1 = crypto.createHash('md5').update(passphrase).digest('hex')
    const hash2 = crypto
      .createHash('md5')
      .update(hash1 + passphrase)
      .digest('hex')
    const hash3 = crypto
      .createHash('md5')
      .update(hash2 + passphrase)
      .digest('hex')
    return { key: hash2, iv: hash3.substr(16) }
  }

  const assertDbResult = (result, message) => {
    if (!result || result.error || result.ok === false) {
      throw new Error(message + (result && result.message ? '：' + result.message : ''))
    }
    return result
  }

  const assertBulkDocsResult = (result, expectedCount, message) => {
    if (expectedCount === 0) return result
    if (
      !Array.isArray(result) ||
      result.length !== expectedCount ||
      result.some((item) => !item || item.error || item.ok === false)
    ) {
      throw new Error(message)
    }
    return result
  }

  const getOrCreateCryptoConfig = () => {
    let config = window.utools.db.get(CRYPTO_CONFIG_ID)
    if (config && config.version === 2 && typeof config.salt === 'string' && config.salt) return config
    if (config) throw new Error('加密配置格式异常，请先恢复备份')
    const salt = crypto.randomBytes(16).toString('hex')
    const result = assertDbResult(
      getDb().put({
        _id: CRYPTO_CONFIG_ID,
        version: 2,
        salt,
        createdAt: Date.now()
      }),
      '初始化加密配置失败'
    )
    return { _id: result.id, _rev: result.rev, version: 2, salt }
  }

  const getKeyIv = (passphrase) => {
    const legacy = getLegacyKeyIv(passphrase)
    const config = getOrCreateCryptoConfig()
    return {
      ...legacy,
      version: 2,
      keyV2: crypto.scryptSync(passphrase, Buffer.from(config.salt, 'hex'), 32).toString('hex')
    }
  }

  let cachedKeyHex = ''
  let cachedKeyBuf = null
  const getKeyV2Buffer = (keyiv) => {
    if (!keyiv || !keyiv.keyV2) throw new Error('缺少新版加密密钥')
    if (keyiv.keyV2 === cachedKeyHex && cachedKeyBuf) return cachedKeyBuf
    cachedKeyHex = keyiv.keyV2
    cachedKeyBuf = Buffer.from(keyiv.keyV2, 'hex')
    return cachedKeyBuf
  }

  const encryptValue = (keyiv, data) => {
    if (!data) return ''
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', getKeyV2Buffer(keyiv), iv)
    const encrypted = Buffer.concat([cipher.update(String(data), 'utf8'), cipher.final()])
    const authTag = cipher.getAuthTag()
    return AES_GCM_PREFIX + iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted.toString('hex')
  }

  const decryptValue = (keyiv, data) => {
    if (!data) return ''
    const encryptedText = String(data)
    if (encryptedText.startsWith(AES_GCM_PREFIX)) {
      if (!keyiv || !keyiv.keyV2) throw new Error('缺少新版解密密钥')
      const parts = encryptedText.split(':')
      if (parts.length !== 4) throw new Error('新版密文格式错误')
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        getKeyV2Buffer(keyiv),
        Buffer.from(parts[1], 'hex')
      )
      decipher.setAuthTag(Buffer.from(parts[2], 'hex'))
      return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8')
    }
    const decipher = crypto.createDecipheriv('aes-256-cbc', keyiv.key, keyiv.iv)
    return decipher.update(encryptedText, 'hex', 'utf8') + decipher.final('utf8')
  }
  return {
    getLegacyKeyIv,
    assertDbResult,
    assertBulkDocsResult,
    getOrCreateCryptoConfig,
    getKeyIv,
    encryptValue,
    decryptValue
  }
}
module.exports = { createCrypto }
