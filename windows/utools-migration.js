const crypto = require('crypto')
const bcrypt = require('bcryptjs')

const deriveKey = (password, salt) => {
  const first = crypto.createHash('md5').update(password).digest('hex')
  const second = crypto.createHash('md5').update(first + password).digest('hex')
  const third = crypto.createHash('md5').update(second + password).digest('hex')
  const key = { legacyKey: second, legacyIv: third.slice(16) }
  if (salt) key.keyV2 = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32, { N: 16384, r: 8, p: 1 }).toString('hex')
  return key
}

const decryptValue = (key, value) => {
  if (!value) return ''
  if (String(value).startsWith('v2:')) {
    if (!key.keyV2) throw new Error('此备份缺少新版加密盐值')
    const parts = String(value).split(':')
    if (parts.length !== 4 || !/^[0-9a-f]{24}$/i.test(parts[1]) || !/^[0-9a-f]{32}$/i.test(parts[2]) || !/^(?:[0-9a-f]{2})*$/i.test(parts[3])) throw new Error('备份中的密文格式异常')
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key.keyV2, 'hex'), Buffer.from(parts[1], 'hex'))
    decipher.setAuthTag(Buffer.from(parts[2], 'hex'))
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('utf8')
  }
  const decipher = crypto.createDecipheriv('aes-256-cbc', key.legacyKey, key.legacyIv)
  return decipher.update(String(value), 'hex', 'utf8') + decipher.final('utf8')
}

async function decodeUtoolsBackup (backup, password) {
  if (!backup || backup.app !== 'utools-password-manager' || !Array.isArray(backup.docs) || backup.docs.length > 100000) throw new Error('这不是有效的 uTools 密码库备份')
  const passDoc = backup.docs.find(doc => doc && doc._id === 'bcryptpass')
  if (!passDoc || typeof passDoc.value !== 'string' || !(await bcrypt.compare(String(password || ''), passDoc.value))) throw new Error('uTools 开门密码错误')
  const config = backup.docs.find(doc => doc && doc._id === 'system/crypto-config')
  if (config && config.version === 2 && !/^[0-9a-f]{32}$/i.test(config.salt || '')) throw new Error('uTools 备份加密盐值格式异常')
  const key = deriveKey(String(password || ''), config && config.salt)
  const ids = new Set()
  const docs = backup.docs.filter(doc => doc && (String(doc._id).startsWith('group/') || String(doc._id).startsWith('account/'))).map(doc => {
    const id = String(doc._id)
    if (ids.has(id)) throw new Error('uTools 备份包含重复的记录标识')
    ids.add(id)
    const next = { ...doc }
    delete next._rev
    for (const field of ['title', 'username', 'password', 'remark', 'link', 'totp']) {
      if (next[field]) next[field] = decryptValue(key, next[field])
    }
    if (Array.isArray(next.passwordHistory)) {
      next.passwordHistory = next.passwordHistory.map(item => ({ ...item, value: decryptValue(key, item.value) }))
    }
    return next
  })
  return docs
}

module.exports = { decodeUtoolsBackup }
