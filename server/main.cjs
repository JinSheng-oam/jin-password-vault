'use strict'

const { backup, DatabaseSync } = require('node:sqlite')
const { constants, copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, rmSync } = require('node:fs')
const { dirname, join, resolve } = require('node:path')
const { createVaultServer } = require('./http.cjs')
const { APPLICATION_ID, openStore, normalizeUsername, usernamePattern, randomToken } = require('./store.cjs')

const filename = resolve(process.env.MOXIA_DB || join(__dirname, 'data/moxia.sqlite'))
const command = process.argv[2] || 'serve'
const argument = process.argv[3]

async function main () {
  process.umask(0o077)
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 })
  if (command === 'serve') {
    const { server } = createVaultServer({ filename, origin: process.env.MOXIA_ORIGIN, quota: Number(process.env.MOXIA_QUOTA_BYTES || 1024 ** 3), log: console.error })
    server.listen(Number(process.env.MOXIA_PORT || 8080), process.env.MOXIA_BIND || '127.0.0.1', () => console.log('墨匣后端已启动'))
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
    return
  }
  if (command === 'init-admin' || command === 'reset-admin') {
    const username = normalizeUsername(argument)
    if (!usernamePattern.test(username)) throw new Error('请输入 2–64 位管理员账号')
    const store = openStore(filename)
    try {
      const password = randomToken()
      const account = store.findAccount(username, 'admin')
      const done = command === 'init-admin'
        ? await store.createAccount(username, 'admin', password, { onlyFirst: true })
        : account && await store.changePassword(account.id, password, false, undefined, true)
      if (!done) throw new Error('无法初始化或重置指定管理员，请检查账号')
      console.log(`管理员 ${username} 的登录密码：${password}`)
    } finally { store.db.close() }
    return
  }
  if (!argument || !['backup', 'restore'].includes(command)) throw new Error('命令：serve | init-admin <账号> | reset-admin <账号> | backup <文件> | restore <文件>')
  const file = resolve(argument)
  const target = command === 'backup' ? file : filename
  const source = command === 'backup' ? filename : file
  if (!existsSync(source) || [target, target + '-wal', target + '-shm'].some(existsSync)) throw new Error('源文件不存在或目标已存在，请使用空目标')
  const scratch = mkdtempSync(join(dirname(target), '.moxia-backup-'))
  const temporary = join(scratch, 'vault.sqlite')
  try {
    if (command === 'backup') {
      const store = openStore(source)
      try { await backup(store.db, temporary) } finally { store.db.close() }
    } else {
      copyFileSync(source, temporary, constants.COPYFILE_EXCL)
      const candidate = new DatabaseSync(temporary, { readOnly: true })
      try {
        if (candidate.prepare('PRAGMA application_id').get().application_id !== APPLICATION_ID || candidate.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('备份完整性校验失败')
      } finally { candidate.close() }
      const store = openStore(temporary)
      try {
        store.logoutAll()
        store.db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;')
      } finally { store.db.close() }
    }
    // Publish only a complete file. A second command cannot overwrite the destination.
    linkSync(temporary, target)
    console.log(command === 'backup' ? '备份已写入' : '备份已还原，客户端须重新登录')
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
