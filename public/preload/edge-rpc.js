'use strict'

const crypto = require('crypto')
const { entryTags } = require('../entry-tags')
const { entryType, isLoginEntry, normalizePasskeysInput, PASSKEY_ENCRYPTED_FIELDS } = require('../entry-policy')
const { generateTotpCode } = require('./totp')
const { EdgeBridgeError } = require('../edge-bridge.js')
const { ENCRYPTED_ACCOUNT_FIELDS } = require('./constants')
const { createDocumentId } = require('./document-id')
const { readBrowserPasswordCsv } = require('./browser-import')
const { browserLoginKey, planBrowserImport, selectBrowserImports } = require('../browser-import-plan')

function createEdgeRpc({
  assertDbResult,
  exportBackupDocs,
  encryptValue,
  decryptValue,
  edgeVaultSession,
  lockEdgeVaultSession,
  getEdgeVaultSessionKeyIV,
  unlockEdgeVaultSession,
  requireEdgeVaultSession,
  getDb
}) {
  const edgeString = (value, field, maxLength = 4096) => {
    const text = String(value || '').trim()
    if (text.length > maxLength) throw new EdgeBridgeError('INPUT_INVALID', field + '内容过长')
    return text
  }

  const edgeAccountValue = (value, field, maxLength = 4096) => {
    const text = String(value === null || value === undefined ? '' : value)
    if (text.length > maxLength) throw new EdgeBridgeError('INPUT_INVALID', field + '内容过长')
    return ['username', 'password', 'remark'].includes(field) ? text : text.trim()
  }

  const getEdgeGroup = (id) => {
    const groupId = edgeString(id, '分组标识', 160)
    const group = window.utools.db.get(groupId)
    if (!group || !group._id.startsWith('group/')) throw new EdgeBridgeError('GROUP_NOT_FOUND', '分组不存在或已被删除')
    return group
  }

  const getEdgeAccount = (id) => {
    const accountId = edgeString(id, '账号标识', 160)
    const account = window.utools.db.get(accountId)
    if (!account || !account._id.startsWith('account/'))
      throw new EdgeBridgeError('ACCOUNT_NOT_FOUND', '账号不存在或已被删除')
    return account
  }

  const edgeGroupPath = (groupId, groupMap) => {
    const names = []
    const visited = new Set()
    let current = groupMap.get(groupId)
    while (current && !visited.has(current._id) && names.length < 16) {
      visited.add(current._id)
      names.unshift(current.name)
      current = current.parentId ? groupMap.get(current.parentId) : null
    }
    return names
  }

  const serializeEdgeAccount = (account, keyIV, includePassword = false, groupMap = null) => {
    const read = (field) => (account[field] ? decryptValue(keyIV, account[field]) : '')
    const result = {
      id: account._id,
      templateType: entryType(account),
      rev: account._rev,
      groupId: account.groupId,
      sort: Number(account.sort || 0),
      createAt: Number(account.createAt || 0),
      title: read('title'),
      username: read('username'),
      link: read('link'),
      remark: read('remark'),
      tags: entryTags(account)
    }
    if (account.favorite) result.favorite = true
    const lastUsedAt = Number(account.lastUsedAt || 0)
    if (lastUsedAt) result.lastUsedAt = lastUsedAt
    const updateAt = Number(account.updateAt || 0)
    if (updateAt) result.updateAt = updateAt
    if (groupMap) result.groupPath = edgeGroupPath(account.groupId, groupMap)
    if (includePassword) result.password = read('password')
    if (Array.isArray(account.passkeys) && account.passkeys.length) {
      result.hasPasskey = true
      result.passkeysCount = account.passkeys.length
      result.passkeys = account.passkeys.map((item) => ({
        id: item.id,
        credentialId: item.credentialId ? decryptValue(keyIV, item.credentialId) : '',
        rpId: item.rpId ? decryptValue(keyIV, item.rpId) : '',
        rpName: item.rpName ? decryptValue(keyIV, item.rpName) : '',
        userHandle: item.userHandle ? decryptValue(keyIV, item.userHandle) : '',
        userName: item.userName ? decryptValue(keyIV, item.userName) : '',
        userDisplayName: item.userDisplayName ? decryptValue(keyIV, item.userDisplayName) : '',
        algorithm: item.algorithm,
        signCount: Number(item.signCount || 0),
        transports: Array.isArray(item.transports) ? item.transports.slice() : ['internal'],
        discoverable: item.discoverable !== false,
        createdAt: Number(item.createdAt || 0),
        lastUsedAt: Number(item.lastUsedAt || 0)
      }))
    } else {
      result.hasPasskey = false
      result.passkeysCount = 0
      result.passkeys = []
    }
    return result
  }

  const assertExpectedRevision = (doc, expectedRev) => {
    if (!expectedRev || doc._rev !== expectedRev) {
      throw new EdgeBridgeError('REV_CONFLICT', '数据已在其他窗口更新，请刷新后重试')
    }
  }

  const encryptEdgeAccountFields = (target, values, keyIV) => {
    target.tags = Array.isArray(target.tags) ? entryTags(target) : []
    ENCRYPTED_ACCOUNT_FIELDS.forEach((field) => {
      if (!Object.prototype.hasOwnProperty.call(values, field)) return
      const maxLength = field === 'remark' ? 20000 : 4096
      const value = edgeAccountValue(values[field], field, maxLength)
      if (value) target[field] = encryptValue(keyIV, value)
      else delete target[field]
    })
    if (Object.prototype.hasOwnProperty.call(values, 'passkeys')) {
      const existingById = new Map((Array.isArray(target.passkeys) ? target.passkeys : []).map((item) => [item.id, item]))
      const prepared = (Array.isArray(values.passkeys) ? values.passkeys : []).map((item) => {
        const existing = item && item.id ? existingById.get(item.id) : null
        if (existing && !item.privateKey) {
          return {
            ...item,
            privateKey: existing.privateKey ? decryptValue(keyIV, existing.privateKey) : '',
            publicKey: item.publicKey !== undefined ? item.publicKey : (existing.publicKey ? decryptValue(keyIV, existing.publicKey) : '')
          }
        }
        return item
      })
      const normalized = normalizePasskeysInput(prepared)
      if (normalized.length) {
        if (!isLoginEntry(target)) throw new EdgeBridgeError('TYPE_INVALID', '仅登录账号支持通行密钥')
        target.passkeys = normalized.map((item) => {
          const encrypted = { ...item }
          PASSKEY_ENCRYPTED_FIELDS.forEach((field) => {
            encrypted[field] = item[field] ? encryptValue(keyIV, item[field]) : ''
          })
          return encrypted
        })
      } else {
        delete target.passkeys
      }
    }
    return target
  }

  const existingImportCredentials = (keyIV, accounts) => {
    const keys = new Set(accounts.filter(account => account.password).map(browserLoginKey))
    return window.utools.db.allDocs('account/').filter(doc => doc.password && isLoginEntry(doc)).flatMap(doc => {
      const summary = { link: doc.link ? decryptValue(keyIV, doc.link) : '', username: doc.username ? decryptValue(keyIV, doc.username) : '' }
      return keys.has(browserLoginKey(summary)) ? [{ ...summary, password: decryptValue(keyIV, doc.password) }] : []
    })
  }
  const pendingEdgeImports = new Map()

  const prunePendingEdgeImports = () => {
    const now = Date.now()
    for (const [token, pending] of pendingEdgeImports.entries()) {
      if (pending.expiresAt <= now) pendingEdgeImports.delete(token)
    }
  }

  const dispatchEdgeRpc = async (method, params) => {
    if (method === 'session.status') {
      const keyIV = getEdgeVaultSessionKeyIV(false)
      return {
        initialized: Boolean(window.utools.db.get('bcryptpass')),
        unlocked: Boolean(keyIV),
        expiresAt: keyIV ? edgeVaultSession.expiresAt : 0
      }
    }
    if (method === 'session.unlock') {
      unlockEdgeVaultSession(params.password)
      return { unlocked: true, expiresAt: edgeVaultSession.expiresAt }
    }
    if (method === 'session.lock') {
      lockEdgeVaultSession()
      return { unlocked: false }
    }

    const keyIV = requireEdgeVaultSession()
    if (method === 'groups.list') {
      return window.utools.db
        .allDocs('group/')
        .map((group) => ({
          id: group._id,
          rev: group._rev,
          name: group.name,
          parentId: group.parentId || ''
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    }
    if (method === 'groups.create') {
      const name = edgeString(params.name, '分组名称', 100)
      if (!name) throw new EdgeBridgeError('INPUT_INVALID', '请输入分组名称')
      const parentId = edgeString(params.parentId, '父分组标识', 160)
      if (parentId) getEdgeGroup(parentId)
      const result = assertDbResult(
        getDb().put({
          _id: createDocumentId('group'),
          name,
          parentId
        }),
        '创建分组失败'
      )
      return { id: result.id, rev: result.rev, name, parentId }
    }
    if (method === 'groups.update') {
      const group = getEdgeGroup(params.id)
      assertExpectedRevision(group, params.expectedRev)
      const name = edgeString(params.name, '分组名称', 100)
      if (!name) throw new EdgeBridgeError('INPUT_INVALID', '请输入分组名称')
      const parentId = edgeString(params.parentId, '父分组标识', 160)
      if (parentId === group._id) throw new EdgeBridgeError('INPUT_INVALID', '分组不能移动到自身')
      if (parentId) {
        let parent = getEdgeGroup(parentId)
        const visited = new Set([group._id])
        while (parent) {
          if (visited.has(parent._id)) throw new EdgeBridgeError('INPUT_INVALID', '分组移动后会形成循环层级')
          visited.add(parent._id)
          parent = parent.parentId ? window.utools.db.get(parent.parentId) : null
        }
      }
      group.name = name
      group.parentId = parentId
      const result = getDb().put(group)
      if (!result || result.error)
        throw new EdgeBridgeError(
          result && result.name === 'conflict' ? 'REV_CONFLICT' : 'DB_WRITE_FAILED',
          '更新分组失败'
        )
      return { id: result.id, rev: result.rev, name, parentId }
    }
    if (method === 'groups.delete') {
      const group = getEdgeGroup(params.id)
      assertExpectedRevision(group, params.expectedRev)
      if (window.utools.db.allDocs('account/').some((account) => account.groupId === group._id)) {
        throw new EdgeBridgeError('GROUP_NOT_EMPTY', '分组中仍有账号，请先移动或删除账号')
      }
      if (window.utools.db.allDocs('group/').some((item) => item.parentId === group._id)) {
        throw new EdgeBridgeError('GROUP_NOT_EMPTY', '分组中仍有子分组，请先移动或删除子分组')
      }
      const result = getDb().remove(group)
      if (!result || result.error)
        throw new EdgeBridgeError(
          result && result.name === 'conflict' ? 'REV_CONFLICT' : 'DB_WRITE_FAILED',
          '删除分组失败'
        )
      return { deleted: true, id: group._id }
    }
    if (method === 'accounts.search') {
      const query = edgeString(params.query, '搜索条件', 200).toLocaleLowerCase()
      const groupId = edgeString(params.groupId, '分组标识', 160)
      const groups = window.utools.db.allDocs('group/')
      const groupMap = new Map(groups.map((group) => [group._id, group]))
      const results = []
      for (const account of window.utools.db.allDocs('account/')) {
        if (groupId && account.groupId !== groupId) continue
        let serialized = null
        try {
          serialized = serializeEdgeAccount(account, keyIV, false, groupMap)
        } catch (error) {
          continue
        }
        const haystack = [serialized.title, serialized.username, serialized.link, serialized.groupPath.join(' ')]
          .join('\n')
          .toLocaleLowerCase()
        if (!query || haystack.includes(query)) results.push(serialized)
      }
      return results.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
    }
    if (method === 'accounts.get') {
      return serializeEdgeAccount(getEdgeAccount(params.id), keyIV, params.includePassword !== false)
    }
    if (method === 'accounts.totp') {
      const account = getEdgeAccount(params.id)
      if (!isLoginEntry(account)) throw new EdgeBridgeError('TYPE_INVALID', '仅登录账号支持 TOTP')
      if (!account.totp) return { configured: false }
      const result = generateTotpCode({ secret: decryptValue(keyIV, account.totp) })
      return { configured: true, code: result.code, remaining: result.remainingSeconds }
    }
    if (method === 'accounts.create') {
      const group = getEdgeGroup(params.groupId)
      const title = edgeString(params.title, '标题', 4096)
      if (!title) throw new EdgeBridgeError('INPUT_INVALID', '请输入账号标题')
      const account = {
        _id: createDocumentId('account'),
        templateType: 'login',
        groupId: group._id,
        createAt: Date.now(),
        sort: window.utools.db.allDocs('account/').filter((item) => item.groupId === group._id).length
      }
      encryptEdgeAccountFields(account, params, keyIV)
      const result = assertDbResult(getDb().put(account), '创建账号失败')
      account._rev = result.rev
      return serializeEdgeAccount(account, keyIV, true)
    }
    if (method === 'accounts.update') {
      const account = getEdgeAccount(params.id)
      assertExpectedRevision(account, params.expectedRev)
      const group = getEdgeGroup(params.groupId || account.groupId)
      const previousPassword = account.password ? decryptValue(keyIV, account.password) : ''
      const nextPassword = Object.prototype.hasOwnProperty.call(params, 'password')
        ? edgeAccountValue(params.password, 'password', 4096)
        : previousPassword
      if (previousPassword && nextPassword !== previousPassword) {
        const lastHistory = Array.isArray(account.passwordHistory)
          ? account.passwordHistory[account.passwordHistory.length - 1]
          : null
        let alreadyRecorded = false
        if (lastHistory && lastHistory.value) {
          try {
            alreadyRecorded = decryptValue(keyIV, lastHistory.value) === previousPassword
          } catch (error) {}
        }
        if (!alreadyRecorded) {
          account.passwordHistory = Array.isArray(account.passwordHistory) ? [...account.passwordHistory] : []
          account.passwordHistory.push({ value: encryptValue(keyIV, previousPassword), updateAt: Date.now() })
        }
      }
      account.groupId = group._id
      encryptEdgeAccountFields(account, params, keyIV)
      if (Object.prototype.hasOwnProperty.call(params, 'favorite')) {
        if (params.favorite) account.favorite = true
        else delete account.favorite
      }
      const result = getDb().put(account)
      if (!result || result.error)
        throw new EdgeBridgeError(
          result && result.name === 'conflict' ? 'REV_CONFLICT' : 'DB_WRITE_FAILED',
          '更新账号失败'
        )
      account._rev = result.rev
      return serializeEdgeAccount(account, keyIV, true)
    }
    if (method === 'accounts.markUsed') {
      const account = getEdgeAccount(params.id)
      assertExpectedRevision(account, params.expectedRev)
      account.lastUsedAt = Date.now()
      const result = getDb().put(account)
      if (!result || result.error)
        throw new EdgeBridgeError(
          result && result.name === 'conflict' ? 'REV_CONFLICT' : 'DB_WRITE_FAILED',
          '更新最近使用时间失败'
        )
      account._rev = result.rev
      return serializeEdgeAccount(account, keyIV, false)
    }
    if (method === 'accounts.delete') {
      const account = getEdgeAccount(params.id)
      assertExpectedRevision(account, params.expectedRev)
      const result = getDb().remove(account)
      if (!result || result.error)
        throw new EdgeBridgeError(
          result && result.name === 'conflict' ? 'REV_CONFLICT' : 'DB_WRITE_FAILED',
          '删除账号失败'
        )
      return { deleted: true, id: account._id }
    }
    if (method === 'imports.previewBrowserCsv') {
      const content = String(params.content || '')
      if (!content || content.length > 1024 * 1024) throw new EdgeBridgeError('INPUT_INVALID', 'CSV 文件为空或超过 1MB')
      const accounts = readBrowserPasswordCsv(content)
      if (accounts.length > 5000) throw new EdgeBridgeError('INPUT_INVALID', 'CSV 记录超过 5000 条')
      prunePendingEdgeImports()
      const token = crypto.randomBytes(24).toString('hex')
      const plan = planBrowserImport(accounts, existingImportCredentials(keyIV, accounts))
      const expiresAt = Date.now() + 10 * 60 * 1000
      pendingEdgeImports.set(token, { accounts, expiresAt, plan })
      return { token, expiresAt, count: accounts.length, accounts: plan.rows, counts: plan.counts }
    }
    if (method === 'imports.commit') {
      prunePendingEdgeImports()
      const pending = pendingEdgeImports.get(edgeString(params.token, '导入令牌', 100))
      if (!pending) throw new EdgeBridgeError('IMPORT_EXPIRED', '导入预览已过期，请重新选择 CSV')
      const group = getEdgeGroup(params.groupId)
      const current = planBrowserImport(pending.accounts, existingImportCredentials(keyIV, pending.accounts))
      const selected = selectBrowserImports(pending.accounts, pending.plan, current, params.approved)
      const created = []
      const baseSort = window.utools.db.allDocs('account/').filter((item) => item.groupId === group._id).length
      try {
        for (const [index, item] of selected.entries()) {
          const account = {
            _id: createDocumentId('account'),
            groupId: group._id,
            createAt: Date.now(),
            sort: baseSort + index
          }
          encryptEdgeAccountFields(
            account,
            {
              title: item.title || item.link || item.username || '浏览器账号 ' + (index + 1),
              username: item.username,
              password: item.password,
              link: item.link,
              remark: item.note
            },
            keyIV
          )
          const result = assertDbResult(getDb().put(account), '浏览器密码导入失败')
          account._rev = result.rev
          created.push(account)
        }
      } catch (error) {
        const rollbackErrors = []
        created.reverse().forEach((account) => {
          const current = window.utools.db.get(account._id)
          if (!current) return
          const result = getDb().remove(current)
          if (!result || result.error) rollbackErrors.push(account._id)
        })
        if (rollbackErrors.length) throw new EdgeBridgeError('IMPORT_ROLLBACK_FAILED', error.message + '；导入回滚失败')
        throw new EdgeBridgeError('IMPORT_FAILED', error.message + '；已自动回滚本次导入')
      }
      pendingEdgeImports.delete(params.token)
      return { imported: created.length, groupId: group._id }
    }
    if (method === 'backup.exportEncrypted') {
      return {
        fileName: 'utools-password-manager-edge-backup-' + Date.now() + '.json',
        content: JSON.stringify(exportBackupDocs(), null, 2)
      }
    }
    if (method === 'passkeys.findForRp') {
      const rpId = edgeString(params.rpId, '通行密钥域名', 255).toLowerCase()
      if (!rpId) throw new EdgeBridgeError('INPUT_INVALID', '通行密钥域名无效')
      const allowIds = Array.isArray(params.credentialIds) ? new Set(params.credentialIds.map((id) => String(id || ''))) : null
      const matches = []
      for (const account of window.utools.db.allDocs('account/')) {
        if (!isLoginEntry(account) || !Array.isArray(account.passkeys) || !account.passkeys.length) continue
        const serialized = serializeEdgeAccount(account, keyIV, false)
        for (const passkey of serialized.passkeys) {
          if (passkey.rpId !== rpId) continue
          if (allowIds && allowIds.size > 0 && !allowIds.has(passkey.credentialId)) continue
          matches.push({
            accountId: serialized.id,
            rev: serialized.rev,
            title: serialized.title,
            username: serialized.username,
            passkey
          })
        }
      }
      return matches
    }
    if (method === 'passkeys.register') {
      const incoming = { ...(params.passkey || {}), id: params.passkey?.id || crypto.randomUUID(), createdAt: params.passkey?.createdAt || Date.now(), lastUsedAt: 0 }
      const [normalized] = normalizePasskeysInput([incoming])
      const encryptedPasskey = { ...normalized }
      PASSKEY_ENCRYPTED_FIELDS.forEach((field) => {
        encryptedPasskey[field] = normalized[field] ? encryptValue(keyIV, normalized[field]) : ''
      })
      let account
      if (params.accountId) {
        account = getEdgeAccount(params.accountId)
        if (!isLoginEntry(account)) throw new EdgeBridgeError('TYPE_INVALID', '仅登录账号支持通行密钥')
        const existing = serializeEdgeAccount(account, keyIV, false).passkeys || []
        const filtered = (account.passkeys || []).filter((row, index) => {
          const plain = existing[index]
          if (!plain) return true
          if (plain.credentialId === normalized.credentialId) return false
          if (normalized.userHandle && plain.rpId === normalized.rpId && plain.userHandle === normalized.userHandle) return false
          return true
        })
        account.passkeys = [...filtered, encryptedPasskey].slice(-50)
        account.updateAt = Date.now()
      } else {
        const group = getEdgeGroup(params.groupId || 'group/default')
        const title = edgeString(params.title || normalized.rpName || normalized.rpId, '标题', 4096)
        if (!title) throw new EdgeBridgeError('INPUT_INVALID', '请输入账号标题')
        const link = edgeString(params.link || `https://${normalized.rpId}`, '网址', 4096)
        account = {
          _id: createDocumentId('account'),
          templateType: 'login',
          groupId: group._id,
          createAt: Date.now(),
          updateAt: Date.now(),
          sort: window.utools.db.allDocs('account/').filter((item) => item.groupId === group._id).length,
          passkeys: [encryptedPasskey]
        }
        encryptEdgeAccountFields(account, {
          title,
          username: params.username !== undefined ? params.username : normalized.userName,
          link
        }, keyIV)
      }
      const result = assertDbResult(getDb().put(account), '保存通行密钥失败')
      account._rev = result.rev
      return serializeEdgeAccount(account, keyIV, false)
    }
    if (method === 'passkeys.consume') {
      const account = getEdgeAccount(params.accountId)
      if (!isLoginEntry(account)) throw new EdgeBridgeError('TYPE_INVALID', '仅登录账号支持通行密钥')
      const passkeyId = edgeString(params.passkeyId, '通行密钥标识', 128)
      const index = Array.isArray(account.passkeys) ? account.passkeys.findIndex((item) => item && item.id === passkeyId) : -1
      if (index < 0) throw new EdgeBridgeError('PASSKEY_NOT_FOUND', '通行密钥不存在或已被删除')
      const raw = account.passkeys[index]
      const nextCount = Number(raw.signCount || 0) + 1
      const now = Date.now()
      account.passkeys[index] = { ...raw, signCount: nextCount, lastUsedAt: now }
      account.lastUsedAt = now
      account.updateAt = now
      const result = assertDbResult(getDb().put(account), '更新通行密钥状态失败')
      account._rev = result.rev
      return {
        id: raw.id,
        credentialId: raw.credentialId ? decryptValue(keyIV, raw.credentialId) : '',
        rpId: raw.rpId ? decryptValue(keyIV, raw.rpId) : '',
        rpName: raw.rpName ? decryptValue(keyIV, raw.rpName) : '',
        userHandle: raw.userHandle ? decryptValue(keyIV, raw.userHandle) : '',
        userName: raw.userName ? decryptValue(keyIV, raw.userName) : '',
        userDisplayName: raw.userDisplayName ? decryptValue(keyIV, raw.userDisplayName) : '',
        algorithm: raw.algorithm,
        privateKey: raw.privateKey ? decryptValue(keyIV, raw.privateKey) : '',
        publicKey: raw.publicKey ? decryptValue(keyIV, raw.publicKey) : '',
        signCount: nextCount,
        lastUsedAt: now
      }
    }
    if (method === 'passkeys.delete') {
      const account = getEdgeAccount(params.accountId)
      assertExpectedRevision(account, params.expectedRev)
      const passkeyId = edgeString(params.passkeyId, '通行密钥标识', 128)
      const next = Array.isArray(account.passkeys) ? account.passkeys.filter((item) => item && item.id !== passkeyId) : []
      if (next.length === (account.passkeys || []).length) throw new EdgeBridgeError('PASSKEY_NOT_FOUND', '通行密钥不存在或已被删除')
      if (next.length) account.passkeys = next
      else delete account.passkeys
      account.updateAt = Date.now()
      const result = assertDbResult(getDb().put(account), '删除通行密钥失败')
      account._rev = result.rev
      return serializeEdgeAccount(account, keyIV, false)
    }
    throw new EdgeBridgeError('METHOD_NOT_ALLOWED', '不允许调用该密码库方法')
  }
  return {
    edgeString,
    edgeAccountValue,
    getEdgeGroup,
    getEdgeAccount,
    edgeGroupPath,
    serializeEdgeAccount,
    assertExpectedRevision,
    encryptEdgeAccountFields,
    pendingEdgeImports,
    prunePendingEdgeImports,
    dispatchEdgeRpc
  }
}
module.exports = { createEdgeRpc }
