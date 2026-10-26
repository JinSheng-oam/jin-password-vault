'use strict'

const crypto = require('crypto')

const createDocumentId = (prefix) => {
  const normalizedPrefix = String(prefix || '').trim()
  if (!/^[a-z][a-z0-9-]*$/i.test(normalizedPrefix)) throw new Error('文档类型格式错误')
  return normalizedPrefix + '/' + Date.now() + '-' + crypto.randomBytes(8).toString('hex')
}

module.exports = { createDocumentId }
