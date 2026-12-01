const fs = require('fs')
const path = require('path')
const { safeStorage } = require('electron')

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (_) {
    return fallback
  }
}

const writeJsonAtomic = (file, value, flush = false) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flush })
  fs.renameSync(temporary, file)
}

const secureAvailable = () => process.platform === 'win32' && safeStorage.isEncryptionAvailable()
module.exports = { readJson, writeJsonAtomic, secureAvailable }
