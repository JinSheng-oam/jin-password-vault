'use strict'

const crypto = require('crypto')
const { CRYPTO_CONFIG_ID } = require('./constants')
const { MASTER_PASSWORD_MIGRATION_ID } = require('./constants')
const { MASTER_PASSWORD_BACKUP_PREFIX } = require('./constants')
const { WEBDAV_RESTORE_JOURNAL_ID } = require('./constants')
const { WEBDAV_RESTORE_BACKUP_PREFIX } = require('./constants')

function createBackup({ assertDbResult, assertBulkDocsResult, getDb, getAiVault }) {
  const isOperationJournal = (doc) => {
    const id = doc && String(doc._id || '')
    return (
      id === MASTER_PASSWORD_MIGRATION_ID ||
      id === WEBDAV_RESTORE_JOURNAL_ID ||
      id.startsWith(MASTER_PASSWORD_BACKUP_PREFIX) ||
      id.startsWith(WEBDAV_RESTORE_BACKUP_PREFIX)
    )
  }

  const getVaultDocs = () =>
    window.utools.db
      .allDocs()
      .filter(
        (doc) =>
          !isOperationJournal(doc) &&
          (doc._id === 'bcryptpass' ||
            doc._id === CRYPTO_CONFIG_ID ||
            doc._id.startsWith('group/') ||
            doc._id.startsWith('account/'))
      )

  const exportBackupDocs = () => {
    return {
      app: 'utools-password-manager',
      version: 2,
      backupAt: Date.now(),
      docs: getVaultDocs()
    }
  }

  const stripRevision = (doc) => {
    const cloned = { ...doc }
    delete cloned._rev
    return cloned
  }

  const removeDocsStrictly = (docs, message) => {
    docs.forEach((doc) => assertDbResult(getDb().remove(doc), message))
  }

  const insertDocsStrictly = (docs, message) => {
    if (docs.length === 0) return []
    const result = getDb().bulkDocs(docs.map(stripRevision))
    return assertBulkDocsResult(result, docs.length, message)
  }

  const createOperationBackups = (prefix, docs, message) => {
    docs.forEach((doc) => {
      const backupId = prefix + crypto.createHash('sha256').update(doc._id).digest('hex')
      assertDbResult(getDb().put({ _id: backupId, originalDoc: doc }), message)
    })
  }

  const readOperationBackups = (prefix) => {
    return window.utools.db
      .allDocs(prefix)
      .map((item) => item.originalDoc)
      .filter(Boolean)
  }

  const cleanupOperationBackups = (prefix) => {
    const backups = window.utools.db.allDocs(prefix)
    removeDocsStrictly(backups, '清理操作快照失败')
  }

  const cleanupOperationBackupsSafely = (prefix) => {
    try {
      cleanupOperationBackups(prefix)
    } catch (error) {
      console.warn('[密码管理][清理操作快照失败]', error)
    }
  }

  const rollbackWebdavRestore = () => {
    const journal = window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)
    if (!journal) return false
    const originalDocs = readOperationBackups(WEBDAV_RESTORE_BACKUP_PREFIX)
    const currentDocs = getVaultDocs()
    removeDocsStrictly(currentDocs, '恢复回滚时清理临时数据失败')
    insertDocsStrictly(originalDocs, '恢复回滚时写回原数据失败')
    getAiVault().restoreRaw(journal.originalAiHistory || null)
    const latestJournal = window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)
    if (latestJournal) assertDbResult(getDb().remove(latestJournal), '清理恢复日志失败')
    cleanupOperationBackupsSafely(WEBDAV_RESTORE_BACKUP_PREFIX)
    return true
  }

  const importBackupDocs = (backup) => {
    validateBackupData(backup)
    if (window.utools.db.get(MASTER_PASSWORD_MIGRATION_ID)) {
      throw new Error('检测到未完成的主密码修改，请重新进入插件完成自动恢复后再试')
    }
    if (window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)) rollbackWebdavRestore()
    const originalDocs = getVaultDocs()
    assertDbResult(
      getDb().put({ _id: WEBDAV_RESTORE_JOURNAL_ID, createdAt: Date.now(), originalAiHistory: getAiVault().readRaw() }),
      '创建云恢复安全日志失败'
    )
    try {
      createOperationBackups(WEBDAV_RESTORE_BACKUP_PREFIX, originalDocs, '创建云恢复安全快照失败')
    } catch (error) {
      const journal = window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)
      if (journal) getDb().remove(journal)
      cleanupOperationBackupsSafely(WEBDAV_RESTORE_BACKUP_PREFIX)
      throw error
    }
    try {
      removeDocsStrictly(originalDocs, '清理本地旧数据失败，已停止恢复')
      insertDocsStrictly(backup.docs, '云端数据写入失败')
      getAiVault().clear()
      const journal = window.utools.db.get(WEBDAV_RESTORE_JOURNAL_ID)
      if (journal) assertDbResult(getDb().remove(journal), '清理云恢复日志失败')
      cleanupOperationBackups(WEBDAV_RESTORE_BACKUP_PREFIX)
      return backup.docs.length
    } catch (error) {
      try {
        rollbackWebdavRestore()
      } catch (rollbackError) {
        throw new Error(error.message + '；自动回滚失败：' + rollbackError.message)
      }
      throw new Error(error.message + '；已自动恢复操作前的本地数据')
    }
  }

  const getBackupSummary = (backup) => {
    validateBackupData(backup)
    const docs = backup.docs
    return {
      backupAt: backup.backupAt || 0,
      docCount: docs.length,
      groupCount: docs.filter((doc) => doc && String(doc._id || '').startsWith('group/')).length,
      accountCount: docs.filter((doc) => doc && String(doc._id || '').startsWith('account/')).length
    }
  }

  const validateBackupData = (backup) => {
    if (!backup || backup.app !== 'utools-password-manager' || !Array.isArray(backup.docs)) {
      throw new Error('备份文件不是当前插件的有效备份')
    }
    if (backup.docs.length > 100000) throw new Error('备份文档数量异常，已拒绝恢复')
    const ids = new Set()
    backup.docs.forEach((doc) => {
      const id = doc && typeof doc._id === 'string' ? doc._id : ''
      const allowed =
        id === 'bcryptpass' || id === CRYPTO_CONFIG_ID || id.startsWith('group/') || id.startsWith('account/')
      if (!allowed || ids.has(id)) throw new Error('备份包含无效或重复的文档标识：' + (id || '空标识'))
      ids.add(id)
    })
    const passDoc = backup.docs.find((doc) => doc._id === 'bcryptpass')
    if (!passDoc || typeof passDoc.value !== 'string' || !passDoc.value) {
      throw new Error('备份中缺少有效的开门密码数据')
    }
    const groupIds = new Set(backup.docs.filter((doc) => doc._id.startsWith('group/')).map((doc) => doc._id))
    backup.docs
      .filter((doc) => doc._id.startsWith('account/'))
      .forEach((doc) => {
        if (!doc.groupId || !groupIds.has(doc.groupId)) throw new Error('备份中存在未关联分组的账号记录')
      })
    return true
  }
  return {
    isOperationJournal,
    getVaultDocs,
    exportBackupDocs,
    stripRevision,
    removeDocsStrictly,
    insertDocsStrictly,
    createOperationBackups,
    readOperationBackups,
    cleanupOperationBackups,
    cleanupOperationBackupsSafely,
    rollbackWebdavRestore,
    importBackupDocs,
    getBackupSummary,
    validateBackupData
  }
}
module.exports = { createBackup }
