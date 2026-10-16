// Invented credentials only. No runtime configuration is read.
const fs = require('fs')
const path = require('path')
const {createPairing} = require('../public/mobile-pairing')
const directory = path.join(__dirname, '..', 'mobile/android/app/src/test/resources')
const vault = JSON.parse(fs.readFileSync(path.join(directory, 'desktop-vault.json'), 'utf8'))
const now = 2000000000000
const connection = {url: 'https://example.invalid/dav/中文/', username: '假用户名+中文', password: '虚构WebDAV🔐', allowHttp: false}
const pairing = createPairing({state: vault.state, key: {keyV2: vault.keyHex}, config: {salt: vault.envelope.salt}, passwordHash: vault.envelope.passwordHash, connection, now})
const envelope = JSON.parse(Buffer.from(pairing.code.slice('utpm-pair:'.length), 'base64url').toString())
fs.writeFileSync(path.join(directory, 'desktop-pairing.json'), JSON.stringify({notice: 'TEST ONLY invented credentials', envelope, connection, password: vault.password, now}, null, 2))
console.log('Generated public pairing compatibility fixture')
