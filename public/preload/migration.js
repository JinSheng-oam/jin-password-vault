'use strict'

const bcrypt = require('../bcrypt/bcrypt.js')
const { CRYPTO_CONFIG_ID } = require('./constants')
const { MASTER_PASSWORD_MIGRATION_ID } = require('./constants')
const { MASTER_PASSWORD_BACKUP_PREFIX } = require('./constants')
const { WEBDAV_RESTORE_JOURNAL_ID } = require('./constants')
const { WEBDAV_RESTORE_BACKUP_PREFIX } = require('./constants')
const { ENCRYPTED_ACCOUNT_MIGRATION_FIELDS } = require('./constants')
const { AES_GCM_PREFIX } = require('./constants')
const { PASSKEY_ENCRYPTED_FIELDS } = require('../entry-policy')
const { createDocumentId } = require('./document-id')

function createMigration({
  assertDbResult,
  assertBulkDocsResult,
  getKeyIv,
  stripRevision,
  readOperationBackups,
  cleanupOperationBackupsSafely,
  rollbackWebdavRestore,
  encryptValue,
  decryptValue,
  getSync,
  getDb,
  getAiVault
}) {
  const migrateAccountDoc = (doc, oldKeyIV, newKeyIV) => {
    const migrated = { ...doc }
    ENCRYPTED_ACCOUNT_MIGRATION_FIELDS.forEach((field) => {
      if (migrated[field]) migrated[field] = encryptValue(newKeyIV, decryptValue(oldKeyIV, migrated[field]))
    })
    if (Array.isArray(migrated.passwordHistory)) {
      migrated.passwordHistory = migrated.passwordHistory.map((history) => {
        if (!history || !history.value) return history
        return { ...history, value: encryptValue(newKeyIV, decryptValue(oldKeyIV, history.value)) }
      })
    }
    if (Array.isArray(migrated.uris)) {
      migrated.uris = migrated.uris.map((item) => {
        if (!item || !item.uri) return item
        return { ...item, uri: encryptValue(newKeyIV, decryptValue(oldKeyIV, item.uri)) }
      })
    }
    if (Array.isArray(migrated.customFields)) {
      migrated.customFields = migrated.customFields.map((item) => {
        if (!item) return item
        return {
          ...item,
          name: item.name ? encryptValue(newKeyIV, decryptValue(oldKeyIV, item.name)) : '',
          value: item.value ? encryptValue(newKeyIV, decryptValue(oldKeyIV, item.value)) : ''
        }
      })
    }
    if (Array.isArray(migrated.passkeys)) {
      migrated.passkeys = migrated.passkeys.map((item) => {
        if (!item) return item
        const next = { ...item }
        PASSKEY_ENCRYPTED_FIELDS.forEach((field) => {
          if (next[field]) next[field] = encryptValue(newKeyIV, decryptValue(oldKeyIV, next[field]))
        })
        return next
      })
    }
    return migrated
  }

  const putOriginalDoc = (originalDoc, message) => {
    const current = window.utools.db.get(originalDoc._id)
    const restored = stripRevision(originalDoc)
    if (current && current._rev) restored._rev = current._rev
    return assertDbResult(getDb().put(restored), message)
  }

  const rollbackMasterPasswordMigration = () => {
    const journal = window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)
    if (!journal || !journal.originalPassDoc) return false
    readOperationBackups(MASTER_PASSWORD_BACKUP_PREFIX).forEach((doc) => putOriginalDoc(doc, '回滚账号数据失败'))
    putOriginalDoc(journal.originalPassDoc, '回滚开门密码失败')
    getAiVault().restoreRaw(journal.originalAiHistory || null)
    if (Object.prototype.hasOwnProperty.call(journal, 'originalSyncState')) getSync().restoreRaw(journal.originalSyncState)
    const latestJournal = window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)
    if (latestJournal) assertDbResult(getDb().remove(latestJournal), '清理主密码迁移日志失败')
    cleanupOperationBackupsSafely(MASTER_PASSWORD_BACKUP_PREFIX)
    return true
  }

  const recoverInterruptedOperations = () => {
    const recovered = []
    if (window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)) {
      rollbackMasterPasswordMigration()
      recovered.push('master-password')
    }
    if (window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)) {
      rollbackWebdavRestore()
      recovered.push('webdav-restore')
    }
    if (!window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID))
      cleanupOperationBackupsSafely(MASTER_PASSWORD_BACKUP_PREFIX)
    if (!window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)) cleanupOperationBackupsSafely(WEBDAV_RESTORE_BACKUP_PREFIX)
    return recovered
  }

  const initializeVault = (password) => {
    if (!window.utools.db.get('bcryptpass') && getSync().getStatus().enabled) getSync().disable()
    if (!password) throw new Error('请输入开门密码')
    if (window.utools.db.get('bcryptpass')) throw new Error('密码库已经初始化')
    if (window.utools.db.allDocs('group/').length > 0 || window.utools.db.allDocs('account/').length > 0) {
      throw new Error('检测到未完成初始化的残留数据，请先格式化插件数据')
    }

    const hadCryptoConfig = Boolean(window.utools.db.get(CRYPTO_CONFIG_ID))
    const createdIds = []
    try {
      const keyIV = getKeyIv(password)
      const passResult = assertDbResult(
        getDb().put({
          _id: 'bcryptpass',
          value: bcrypt.hashSync(password, 10)
        }),
        '保存开门密码失败'
      )
      createdIds.push(passResult.id)

      const groupResult = assertDbResult(
        getDb().put({
          _id: createDocumentId('group'),
          name: '默认分组',
          parentId: ''
        }),
        '创建默认分组失败'
      )
      createdIds.push(groupResult.id)

      const accountResult = assertDbResult(
        getDb().put({
          _id: createDocumentId('account'),
          title: encryptValue(keyIV, '默认标题'),
          username: encryptValue(keyIV, '默认用户名'),
          groupId: groupResult.id,
          createAt: Date.now(),
          sort: 0
        }),
        '创建默认账号失败'
      )
      createdIds.push(accountResult.id)
      return { groupId: groupResult.id, accountId: accountResult.id }
    } catch (error) {
      const rollbackErrors = []
      createdIds.reverse().forEach((id) => {
        const current = window.utools.db.get(id)
        if (!current) return
        const result = getDb().remove(current)
        if (!result || result.error || result.ok === false) rollbackErrors.push(id)
      })
      if (!hadCryptoConfig) {
        const config = window.utools.db.get(CRYPTO_CONFIG_ID)
        if (config) {
          const result = getDb().remove(config)
          if (!result || result.error || result.ok === false) rollbackErrors.push(CRYPTO_CONFIG_ID)
        }
      }
      if (rollbackErrors.length > 0) {
        throw new Error(error.message + '；初始化回滚失败，请格式化插件数据后重试')
      }
      throw new Error(error.message + '；已自动清理未完成的初始化数据')
    }
  }

  const migrateLegacyEncryption = (keyiv) => {
    if (!keyiv || !keyiv.keyV2) return { migrated: 0 }
    const accounts = window.utools.db.allDocs('account/')
    const changed = []
    accounts.forEach((account) => {
      let hasLegacyValue = false
      ENCRYPTED_ACCOUNT_MIGRATION_FIELDS.forEach((field) => {
        if (account[field] && !String(account[field]).startsWith(AES_GCM_PREFIX)) hasLegacyValue = true
      })
      if (
        Array.isArray(account.passwordHistory) &&
        account.passwordHistory.some((item) => item && item.value && !String(item.value).startsWith(AES_GCM_PREFIX))
      ) {
        hasLegacyValue = true
      }
      if (hasLegacyValue) changed.push(migrateAccountDoc(account, keyiv, keyiv))
    })
    const result = changed.length > 0 ? getDb().bulkDocs(changed) : []
    assertBulkDocsResult(result, changed.length, '旧版密文升级失败')
    return { migrated: changed.length }
  }
  return {
    migrateAccountDoc,
    putOriginalDoc,
    rollbackMasterPasswordMigration,
    recoverInterruptedOperations,
    initializeVault,
    migrateLegacyEncryption
  }
}
module.exports = { createMigration }
