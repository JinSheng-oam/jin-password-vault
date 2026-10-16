// Public deterministic-format fixtures use invented credentials only.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const bcrypt = require('../public/bcrypt/bcrypt')
const core = require('../public/mobile-sync-core')
const { seal } = require('../public/mobile-sync')
const password = '测试主密码!中文🔐'
const salt = '00112233445566778899aabbccddeeff'
const keyHex = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 32).toString('hex')
const field = content => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv)
  const encrypted = Buffer.concat([cipher.update(content), cipher.final()])
  return 'v2:' + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + encrypted.toString('hex')
}
const state = core.createState('fixture-vault-1234', 'fixture-epoch-1234', 'fixture-desktop-1234', [
  { _id: 'group/fixture', name: '中文分组', parentId: '' },
  { _id: 'account/fixture', groupId: 'group/fixture', title: field('中文账号'), username: field('test+中文@example.invalid'), password: field('假密码🔐\n<>'), remark: '', link: field('https://example.invalid/login'), totp: field('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), passwordHistory: [{ value: field('假旧密码'), updateAt: 12345 }] }
])
const envelope = seal(state, { keyV2: keyHex }, { salt }, bcrypt.hashSync(password, 10))
const fixture = { notice: 'TEST ONLY: invented credentials, never a user vault', password, keyHex, aad: core.stable(core.envelopeHeader(envelope)), envelope, state }
const file = path.join(__dirname, '..', 'mobile', 'android', 'app', 'src', 'test', 'resources', 'desktop-vault.json')
fs.mkdirSync(path.dirname(file), { recursive: true })
fs.writeFileSync(file, JSON.stringify(fixture, null, 2) + '\n')
console.log('Generated public desktop/native crypto fixture')
