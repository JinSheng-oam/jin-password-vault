import { savedLocally } from '../public/save-status'
import React, { lazy, Suspense } from 'react'
import { isLoginEntry } from '../public/entry-policy'
import { entryTags } from '../public/entry-tags'
import './home.less'
import { HTML5Backend } from 'react-dnd-html5-backend'
import { DndProvider } from 'react-dnd'
import Tree from './Tree'
import AccountArea from './AccountArea'
import Search from './Search'
import SnackbarMessage from './SnackbarMessage'
const ExportDialog = lazy(() => import('./ExportDialog'))
const AIVaultDialog = lazy(() => import('./AIVaultDialog'))
const Reset = lazy(() => import('./Reset'))
const HealthCheckDialog = lazy(() => import('./HealthCheckDialog'))


import { readThemeStyle } from './themeStyle'

const getSavedWebdavSyncStatus = () => {
  const status = window.localStorage.getItem('webdavBackup.lastStatus') || 'idle'
  const lastSyncAt = window.localStorage.getItem('webdavBackup.lastSyncAt') || ''
  const lastError = window.localStorage.getItem('webdavBackup.lastError') || ''
  if (status === 'success' && lastSyncAt) return { status, text: '已同步 ' + lastSyncAt }
  if (status === 'error' && lastError) return { status, text: '同步失败' }
  return { status: 'idle', text: '' }
}

const getSecureSetting = (key) => {
  try {
    return window.services.getSecureSetting(key) || ''
  } catch (error) {
    return ''
  }
}

class Home extends React.Component {
  state = {
    selectedGroupId: '',
    sortedGroup: [],
    searchKey: '',
    snackbarMessage: { key: 0, type: 'info', body: '' },
    exportData: null,
    aiImportOpen: false,
    aiImportLoaded: false,
    aiVaultAccountIds: [],
    vaultRevision: 0,
    settingOpen: false,
    settingTab: 'security',
    healthCheckOpen: false,
    focusAccountId: '',
    webdavSyncStatus: getSavedWebdavSyncStatus(),
    themeStyle: readThemeStyle()
  }

  handleDetectLive = () => {
    // 窗口无焦点 5 分钟，自动退出
    const detect = () => {
      this.detectLiveTimeout = null
      const session = window.services.getVaultSessionStatus()
      const remaining = session && session.unlocked ? session.expiresAt - Date.now() : 0
      if (remaining > 0) {
        this.detectLiveTimeout = setTimeout(detect, Math.min(remaining, 5 * 60 * 1000))
        return
      }
      this.props.onOut()
    }
    this.detectLiveTimeout = setTimeout(detect, 5 * 60 * 1000)
  }

  handleClearDetectLiveTimeout = () => {
    if (!this.detectLiveTimeout) return
    clearTimeout(this.detectLiveTimeout)
    this.detectLiveTimeout = null
  }

  componentDidMount () {
    const themeStyle = readThemeStyle()
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
    try { window.services.aiVault.recover() } catch (error) {
      this.showMessage(error.message, 'error')
      this.props.onOut()
      return
    }
    const groups = window.utools.db.allDocs('group/')
    const groupDic = {}
    const groupIds = []
    const groupTree = []
    const group2Accounts = {}
    const decryptAccountDic = {}
    if (groups.length > 0) {
      groups.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { sensitivity: 'accent' })).forEach(g => { groupDic[g._id] = g })
      groups.forEach(g => {
        if (g.parentId && (g.parentId in groupDic)) {
          if (groupDic[g.parentId].childs) {
            groupDic[g.parentId].childs.push(g)
          } else {
            groupDic[g.parentId].childs = [g]
          }
        } else {
          groupTree.push(g)
        }
        groupIds.push(g._id)
      })
      // 获取解密 KEYIV
      const keyiv = this.props.keyIV
      // 获取所有帐号
      const accounts = window.utools.db.allDocs('account/')
      if (accounts.length > 0) {
        for (const account of accounts) {
          if (account.groupId in group2Accounts) {
            group2Accounts[account.groupId].push(account)
          } else {
            group2Accounts[account.groupId] = [account]
          }
          decryptAccountDic[account._id] = { account }
          if (account.title) {
            try {
              decryptAccountDic[account._id].title = window.services.decryptValue(keyiv, account.title)
            } catch (e) {
              decryptAccountDic[account._id].title = '数据无法解密'
              decryptAccountDic[account._id].decryptError = true
            }
          }
          if (account.username) {
            try {
              decryptAccountDic[account._id].username = window.services.decryptValue(keyiv, account.username)
            } catch (e) {
              decryptAccountDic[account._id].username = ''
              decryptAccountDic[account._id].decryptError = true
            }
          }
          if (account.link) {
            try {
              decryptAccountDic[account._id].link = window.services.decryptValue(keyiv, account.link)
            } catch (e) {
              decryptAccountDic[account._id].link = ''
              decryptAccountDic[account._id].decryptError = true
            }
          }
        }
        for (const groupId in group2Accounts) {
          if (group2Accounts[groupId].length > 1) {
            group2Accounts[groupId] = group2Accounts[groupId].sort((a, b) => a.sort - b.sort)
          }
        }
      }
    }
    this.setState({ groupTree, groupIds, group2Accounts, decryptAccountDic })
    window.addEventListener('blur', this.handleDetectLive)
    window.addEventListener('vault-locked', this.props.onOut)
    window.addEventListener('focus', this.handleClearDetectLiveTimeout)
    window.utools.setSubInput(({ text }) => {
      this.setState({ searchKey: text || '' })
    }, '搜索账号或分组')
    window.addEventListener('keydown', this.handleSearchShortcut)
    this.startWebdavAutoSync()
    window.addEventListener('mobile-sync-changed', this.reloadAfterMobileSync)
    window.addEventListener('mobile-sync-before', this.flushBeforeMobileSync)
    window.addEventListener('focus', this.runMobileSync)
    window.addEventListener('online', this.runMobileSync)
    this.runMobileSync()
  }

  componentWillUnmount () {
    window.removeEventListener('mobile-sync-changed', this.reloadAfterMobileSync)
    window.removeEventListener('mobile-sync-before', this.flushBeforeMobileSync)
    window.removeEventListener('focus', this.runMobileSync)
    window.removeEventListener('online', this.runMobileSync)
    window.removeEventListener('keydown', this.handleSearchShortcut)
    const { group2Accounts, sortedGroup } = this.state
    if (sortedGroup.length > 0) {
      for (const groupId of sortedGroup) {
        if (groupId in group2Accounts) {
          const length = group2Accounts[groupId].length
          for (let i = 0; i < length; i++) {
            const account = group2Accounts[groupId][i]
            if (account.sort !== i) {
              account.sort = i
              window.services.vaultDb.put(account)
            }
          }
        }
      }
    }
    this.handleClearDetectLiveTimeout()
    this.stopWebdavAutoSync()
    window.removeEventListener('blur', this.handleDetectLive)
    window.removeEventListener('vault-locked', this.props.onOut)
    window.removeEventListener('focus', this.handleClearDetectLiveTimeout)
  }

  showMessage = (body, type = 'info') => {
    this.setState({ snackbarMessage: { key: Date.now(), body, type } })
  }

  runMobileSync = () => window.services?.mobileSync?.wake?.().catch?.(() => {})

  flushBeforeMobileSync = () => {
    const area = this.accountAreaRef || this.searchAreaRef
    return !area?.accountFormRef || area.accountFormRef.flushPendingChanges() !== false
  }

  reloadAfterMobileSync = () => this.reloadAfterAi()

  alertDbError = (message = '数据写入错误，保存失败') => {
    this.showMessage(message, 'error')
  }

  getWebdavAutoSyncConfig = () => {
    const enabled = window.localStorage.getItem('webdavBackup.autoSync') === '1'
    const url = window.localStorage.getItem('webdavBackup.url') || ''
    const username = getSecureSetting('webdavUsername')
    const password = getSecureSetting('webdavPassword')
    const rawInterval = parseInt(window.localStorage.getItem('webdavBackup.intervalMinutes') || '30', 10)
    const rawRetentionCount = parseInt(window.localStorage.getItem('webdavBackup.retentionCount') || '10', 10)
    const intervalMinutes = Number.isNaN(rawInterval) ? 30 : Math.max(5, rawInterval)
    const retentionCount = Number.isNaN(rawRetentionCount) ? 10 : Math.max(1, Math.min(100, rawRetentionCount))
    return { enabled, url, username, password, intervalMinutes, retentionCount }
  }

  startWebdavAutoSync = () => {
    const config = this.getWebdavAutoSyncConfig()
    if (!config.enabled || !config.url) return
    this.webdavAutoSyncDelayTimer = setTimeout(this.runWebdavAutoSync, 5000)
    this.webdavAutoSyncTimer = setInterval(this.runWebdavAutoSync, config.intervalMinutes * 60 * 1000)
  }

  stopWebdavAutoSync = () => {
    if (this.webdavAutoSyncDelayTimer) {
      clearTimeout(this.webdavAutoSyncDelayTimer)
      this.webdavAutoSyncDelayTimer = null
    }
    if (this.webdavAutoSyncTimer) {
      clearInterval(this.webdavAutoSyncTimer)
      this.webdavAutoSyncTimer = null
    }
  }

  runWebdavAutoSync = async () => {
    const config = this.getWebdavAutoSyncConfig()
    if (!config.enabled || !config.url || this.webdavAutoSyncing) return
    this.webdavAutoSyncing = true
    try {
      await window.services.backupToWebdav({
        url: config.url,
        username: config.username,
        password: config.password,
        retentionCount: config.retentionCount
      })
      this.markWebdavSyncSuccess()
      this.webdavAutoSyncErrorShown = false
    } catch (error) {
      this.markWebdavSyncError(error)
      if (!this.webdavAutoSyncErrorShown) {
        this.webdavAutoSyncErrorShown = true
        this.showMessage('云备份自动同步失败：' + (error.message || '未知错误'), 'error')
      }
    } finally {
      this.webdavAutoSyncing = false
    }
  }

  markWebdavSyncSuccess = () => {
    const lastSyncAt = new Date().toLocaleString('zh-CN')
    window.localStorage.setItem('webdavBackup.lastStatus', 'success')
    window.localStorage.setItem('webdavBackup.lastSyncAt', lastSyncAt)
    window.localStorage.removeItem('webdavBackup.lastError')
    this.setState({ webdavSyncStatus: { status: 'success', text: '已同步 ' + lastSyncAt } })
  }

  markWebdavSyncError = (error) => {
    window.localStorage.setItem('webdavBackup.lastStatus', 'error')
    window.localStorage.setItem('webdavBackup.lastError', error.message || '未知错误')
    this.setState({ webdavSyncStatus: { status: 'error', text: '同步失败' } })
  }

  handleGroupUpdate = (node) => {
    const group = { ...node }
    delete group.childs
    const result = window.services.vaultDb.put(group)
    if (result.ok) {
      node._rev = result.rev
      return true
    } else {
      this.alertDbError()
      return false
    }
  }

  handleGroupCreate = (node, parentNode) => {
    const result = window.services.vaultDb.put({
      _id: this.buildDocId('group'),
      name: node.name,
      parentId: parentNode ? parentNode._id : ''
    })
    if (result.ok) {
      node._id = result.id
      node._rev = result.rev
      return true
    } else {
      this.alertDbError()
      return false
    }
  }

  handleGroupDelete = (node) => {
    const result = window.services.vaultDb.remove(node)
    if (result.error) {
      this.alertDbError()
      return false
    }
    return true
  }

  handleGroupMove = (sourceNode, targeNode) => {
    const previousParentId = sourceNode.parentId
    if (targeNode) {
      sourceNode.parentId = targeNode._id
    } else {
      sourceNode.parentId = ''
    }
    if (!this.handleGroupUpdate(sourceNode)) {
      sourceNode.parentId = previousParentId
      return false
    }
    return true
  }

  handleGroupSelect = (node) => {
    const selectedGroupId = node ? node._id : ''
    if (selectedGroupId !== this.state.selectedGroupId && !this.flushBeforeMobileSync()) return
    this.setState({ selectedGroupId })
  }

  handleOpenAiImport = () => {
    if (!this.flushBeforeMobileSync()) return
    let ids = []
    if (this.state.searchKey.trim()) {
      ids = [this.searchAreaRef?.renderedSelectedAccountId].filter(Boolean)
    } else {
      const selectedIds = this.accountAreaRef?.renderedSelectedAccountIds
      if (Array.isArray(selectedIds) && selectedIds.length > 0) {
        ids = selectedIds
      } else if (this.accountAreaRef?.renderedSelectedAccountId) {
        ids = [this.accountAreaRef.renderedSelectedAccountId]
      }
    }
    let effectiveGroupId = this.state.selectedGroupId
    if (!effectiveGroupId && ids.length > 0) {
      const accountDoc = this.state.decryptAccountDic?.[ids[0]]?.account || window.utools?.db?.get?.(ids[0])
      if (accountDoc?.groupId) effectiveGroupId = accountDoc.groupId
    }
    if (!effectiveGroupId && this.state.groupTree?.length > 0) {
      effectiveGroupId = this.state.groupTree[0]._id
    }
    this.setState({
      aiImportOpen: true,
      aiImportLoaded: true,
      aiVaultAccountIds: ids,
      selectedGroupId: effectiveGroupId || this.state.selectedGroupId
    })
  }

  reloadAfterAi = () => {
    const selectedAccountId = this.state.searchKey.trim() ? this.searchAreaRef?.renderedSelectedAccountId : this.accountAreaRef?.renderedSelectedAccountId
    const groups = window.utools.db.allDocs('group/')
    const groupDic = Object.fromEntries(groups.map(g => [g._id, g]))
    const groupTree = []
    groups.forEach(g => {
      if (g.parentId && groupDic[g.parentId]) {
        const parent = groupDic[g.parentId]
        parent.childs = [...(parent.childs || []), g]
      } else groupTree.push(g)
    })
    const group2Accounts = {}
    const decryptAccountDic = {}
    window.utools.db.allDocs('account/').forEach(account => {
      group2Accounts[account.groupId] = [...(group2Accounts[account.groupId] || []), account]
      decryptAccountDic[account._id] = { account }
      ;['title', 'username', 'link'].forEach(field => {
        try { decryptAccountDic[account._id][field] = account[field] ? window.services.decryptValue(this.props.keyIV, account[field]) : '' } catch (error) { decryptAccountDic[account._id][field] = ''; decryptAccountDic[account._id].decryptError = true }
      })
    })
    Object.values(group2Accounts).forEach(accounts => accounts.sort((a, b) => (a.sort || 0) - (b.sort || 0)))
    const focusedAccount = decryptAccountDic[selectedAccountId]?.account
    const selectedGroupId = focusedAccount?.groupId || (groupDic[this.state.selectedGroupId] ? this.state.selectedGroupId : groupTree[0]?._id || '')
    this.setState({ groupTree, groupIds: groups.map(g => g._id), group2Accounts, decryptAccountDic, selectedGroupId, focusAccountId: focusedAccount?._id || '', sortedGroup: [], vaultRevision: this.state.vaultRevision + 1 })
    this.runWebdavAutoSync()
  }

  handleAccountCreate = () => {
    const { selectedGroupId, group2Accounts, decryptAccountDic } = this.state
    if (!selectedGroupId) return
    const dateNow = Date.now()
    const newAccount = {
      _id: this.buildDocId('account'),
      groupId: selectedGroupId,
      createAt: dateNow
    }
    if (selectedGroupId in group2Accounts) {
      newAccount.sort = group2Accounts[selectedGroupId][group2Accounts[selectedGroupId].length - 1].sort + 1
    } else {
      newAccount.sort = 0
    }
    const result = window.services.vaultDb.put(newAccount)
    if (result.error) {
      return this.alertDbError()
    }
    newAccount._id = result.id
    newAccount._rev = result.rev

    if (selectedGroupId in group2Accounts) {
      group2Accounts[selectedGroupId].push(newAccount)
    } else {
      group2Accounts[selectedGroupId] = [newAccount]
    }
    decryptAccountDic[newAccount._id] = { account: newAccount }
    this.setState({ selectedGroupId })
  }

  handleAccountUpdate = (account, baseDoc) => {
    const updated = this.writeAccountDoc(account, baseDoc)
    if (updated) {
      this.refreshDecryptedCache(account)
      this.showMessage(savedLocally(window.services.mobileSync.getStatus()), 'success')
    }
    return updated
  }

  writeAccountDoc = (account, baseDoc) => {
    const result = window.services.vaultDb.put(account)
    if (result.ok) {
      account._rev = result.rev
      return true
    } else {
      if (result.error && result.name === 'conflict') { // 修改冲突
        const newdoc = window.utools.db.get(account._id)
        if (!newdoc || !newdoc._rev) {
          this.alertDbError()
          return false
        }
        if (!baseDoc) {
          this.alertDbError('账号已被其他操作修改，请刷新后重试')
          return false
        }
        const fields = new Set([...Object.keys(baseDoc), ...Object.keys(account)])
        fields.delete('_rev')
        const changed = [...fields].filter(field => JSON.stringify(baseDoc[field]) !== JSON.stringify(account[field]))
        if (changed.some(field => field !== 'updateAt' && JSON.stringify(baseDoc[field]) !== JSON.stringify(newdoc[field]) && JSON.stringify(account[field]) !== JSON.stringify(newdoc[field]))) {
          this.alertDbError('账号内容已被其他操作修改，请核对后重试')
          return false
        }
        const merged = { ...newdoc }
        changed.forEach(field => {
          if (Object.prototype.hasOwnProperty.call(account, field)) merged[field] = account[field]
          else delete merged[field]
        })
        if (changed.includes('updateAt')) merged.updateAt = Math.max(account.updateAt || 0, newdoc.updateAt || 0)
        const retry = window.services.vaultDb.put(merged)
        if (retry.ok) {
          Object.keys(account).forEach(field => delete account[field])
          Object.assign(account, merged, { _rev: retry.rev })
          return true
        } else {
          this.alertDbError()
          return false
        }
      } else {
        const messages = {
          '此记录存在同步冲突，请先处理': '该账号存在同步冲突，请在双端同步中处理后重试',
          '本地同步快照已锁定，请重新解锁密码库后保存': '本地同步快照已锁定，请重新解锁密码库后保存'
        }
        this.alertDbError(messages[result.message])
        return false
      }
    }
  }

  // 详情面板保存后同步列表里缓存的标题和用户名，避免列表显示旧内容
  refreshDecryptedCache = (account) => {
    const { decryptAccountDic } = this.state
    const cached = decryptAccountDic[account._id]
    if (!cached) return
    const read = (field) => {
      if (!account[field]) return ''
      try {
        return window.services.decryptValue(this.props.keyIV, account[field])
      } catch (error) {
        return ''
      }
    }
    this.setState({
      decryptAccountDic: {
        ...decryptAccountDic,
        [account._id]: { ...cached, account, title: read('title'), username: read('username'), link: read('link') }
      }
    })
  }

  handleAccountDelete = (account) => {
    const { group2Accounts, decryptAccountDic } = this.state
    const groupAccounts = group2Accounts[account.groupId]
    const accountIndex = groupAccounts ? groupAccounts.indexOf(account) : -1
    if (accountIndex === -1) return this.alertDbError()
    const result = window.services.vaultDb.remove(account)
    if (result.error) {
      return this.alertDbError()
    }
    groupAccounts.splice(accountIndex, 1)
    if (group2Accounts[account.groupId].length === 0) {
      delete group2Accounts[account.groupId]
    }
    delete decryptAccountDic[account._id]
    this.setState({ selectedGroupId: account.groupId })
  }

  handleAccountGroupChange = (account, targetGroupId) => {
    const group2Accounts = this.state.group2Accounts
    const sourceGroupId = account.groupId
    if (sourceGroupId === targetGroupId) return true
    const sourceAccounts = group2Accounts[sourceGroupId]
    const sourceIndex = sourceAccounts ? sourceAccounts.indexOf(account) : -1
    if (sourceIndex === -1) {
      this.alertDbError()
      return false
    }
    const previousSort = account.sort
    const targetSort = targetGroupId in group2Accounts
      ? group2Accounts[targetGroupId][group2Accounts[targetGroupId].length - 1].sort + 1
      : 0
    account.groupId = targetGroupId
    account.sort = targetSort
    if (!this.handleAccountUpdate(account)) {
      account.groupId = sourceGroupId
      account.sort = previousSort
      return false
    }
    sourceAccounts.splice(sourceIndex, 1)
    if (group2Accounts[sourceGroupId].length === 0) delete group2Accounts[sourceGroupId]
    if (targetGroupId in group2Accounts) {
      group2Accounts[targetGroupId].push(account)
    } else {
      group2Accounts[targetGroupId] = [account]
    }
    this.setState({ group2Accounts: { ...group2Accounts }, selectedGroupId: targetGroupId })
    return true
  }

  findGroupById = (id, childs) => {
    for (const c of childs) {
      if (c._id === id) return c
      if (c.childs) {
        return this.findGroupById(id, c.childs)
      }
    }
    return null
  }

  handleExport = (node) => {
    this.setState({ exportData: { group: node } })
  }

  handleCloseAiImport = () => {
    this.setState({ aiImportOpen: false })
  }

  handleOpenSettings = (initialTab = 'security') => {
    window.utools.subInputBlur()
    this.setState({ settingOpen: true, settingTab: typeof initialTab === 'string' ? initialTab : 'security' })
  }

  handleCloseSettings = () => {
    this.stopWebdavAutoSync()
    this.setState({ settingOpen: false }, this.startWebdavAutoSync)
  }

  handleOpenHealthCheck = () => {
    this.setState({ healthCheckOpen: true })
  }

  handleCloseHealthCheck = () => {
    this.setState({ healthCheckOpen: false })
  }

  handleLocateAccount = (groupId, accountId) => {
    if (!groupId) return
    this.stopWebdavAutoSync()
    this.setState({
      healthCheckOpen: false,
      settingOpen: false,
      selectedGroupId: groupId,
      focusAccountId: accountId || ''
    }, this.startWebdavAutoSync)
  }

  handleSearchShortcut = (event) => {
    if (this.state.settingOpen || !(event.ctrlKey || event.metaKey) || event.code !== 'KeyF') return
    event.preventDefault()
    if (window.utools && typeof window.utools.subInputFocus === 'function') {
      window.utools.subInputFocus()
    }
  }

  handleSearchChange = (event) => {
    this.setState({ searchKey: event.target.value })
  }

  handleSearchKeyDown = (event) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    this.setState({ searchKey: '' })
    event.currentTarget.blur()
  }

  handleSearchOpenGroup = ({ node, key, ancestorIds }) => {
    if (!this.flushBeforeMobileSync()) return
    window.localStorage.setItem('grouptree.selectedKey', key)
    let expanded = []
    try {
      expanded = JSON.parse(window.localStorage.getItem('grouptree.expandIds') || '[]')
      if (!Array.isArray(expanded)) expanded = []
    } catch (error) {
      expanded = []
    }
    window.localStorage.setItem('grouptree.expandIds', JSON.stringify([...new Set([...expanded, ...ancestorIds])]))
    this.setState({ searchKey: '', selectedGroupId: node._id, focusAccountId: '' })
  }

  handleFocusAccountConsumed = () => {
    if (this.state.focusAccountId) this.setState({ focusAccountId: '' })
  }

  sortGroups = (groups) => {
    return groups.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { sensitivity: 'accent' }))
  }

  buildDocId = (prefix) => {
    return window.services.createDocumentId(prefix)
  }

  cloneGroupTree = (groups) => {
    return groups.map(group => {
      const clone = { ...group }
      if (group.childs) clone.childs = this.cloneGroupTree(group.childs)
      return clone
    })
  }

  ensureAiGroupPath = (path, context) => {
    const normalizedPath = (path && path.length > 0 ? path : ['AI 导入'])
      .map(name => (name || '').trim())
      .filter(Boolean)
    const { groupTree, groupIds, createdDocs } = context
    let nodes = groupTree
    let parentNode = null
    let currentNode = null
    let createdCount = 0

    normalizedPath.forEach((name, index) => {
      currentNode = nodes.find(item => item.name === name)
      if (!currentNode) {
        const result = window.services.vaultDb.put({
          _id: this.buildDocId('group'),
          name,
          parentId: parentNode ? parentNode._id : ''
        })
        if (!result.ok) throw new Error('AI 导入时创建分组失败')
        currentNode = {
          _id: result.id,
          _rev: result.rev,
          name,
          parentId: parentNode ? parentNode._id : ''
        }
        nodes.push(currentNode)
        this.sortGroups(nodes)
        groupIds.push(currentNode._id)
        createdDocs.push(currentNode)
        createdCount++
      }
      if (index < normalizedPath.length - 1) {
        if (!currentNode.childs) currentNode.childs = []
        nodes = currentNode.childs
      }
      parentNode = currentNode
    })

    return { node: currentNode, createdCount }
  }

  importAccountFromAi = (accountDraft, context) => {
    const { group2Accounts, decryptAccountDic, createdDocs } = context
    const ensured = this.ensureAiGroupPath(accountDraft.group_path, context)
    const targetGroupId = ensured.node._id
    const nextSort = Math.max(-1, ...(group2Accounts[targetGroupId] || []).map(account => Number(account.sort) || 0)) + 1
    const title = (accountDraft.title || '').trim()
    const username = accountDraft.username || ''
    const password = accountDraft.password || ''
    const link = (accountDraft.link || '').trim()
    const remark = (accountDraft.remark || '').trim()
    const keyIV = this.props.keyIV
    const newAccount = {
      _id: this.buildDocId('account'),
      groupId: targetGroupId,
      createAt: Date.now(),
      sort: nextSort
    }
    if (title) newAccount.title = window.services.encryptValue(keyIV, title)
    if (username) newAccount.username = window.services.encryptValue(keyIV, username)
    if (password) newAccount.password = window.services.encryptValue(keyIV, password)
    if (link) newAccount.link = window.services.encryptValue(keyIV, link)
    if (remark) newAccount.remark = window.services.encryptValue(keyIV, remark)
    const result = window.services.vaultDb.put(newAccount)
    if (!result.ok) throw new Error('AI 导入时创建帐号失败')
    newAccount._id = result.id
    newAccount._rev = result.rev
    createdDocs.push(newAccount)
    if (targetGroupId in group2Accounts) {
      group2Accounts[targetGroupId].push(newAccount)
    } else {
      group2Accounts[targetGroupId] = [newAccount]
    }
    decryptAccountDic[newAccount._id] = {
      account: newAccount,
      title,
      username
    }
    return { account: newAccount, groupId: targetGroupId, createdGroups: ensured.createdCount }
  }

  updateAccountFromAi = (accountDraft, context) => {
    const { decryptAccountDic, updatedDocs } = context
    const doc = window.utools.db.get(accountDraft.targetId)
    if (!doc) throw new Error('要更新的帐号已不存在，请重新分析后再导入')
    if (!isLoginEntry(doc)) throw new Error('AI 导入只能更新登录账号')
    updatedDocs.push({ id: doc._id, snapshot: { ...doc } })
    const keyIV = this.props.keyIV
    if (!Array.isArray(doc.tags)) { doc.tags = entryTags({ ...doc, remark: doc.remark ? window.services.decryptValue(keyIV, doc.remark) : '' }); doc.tagsVersion = 1 }
    const title = (accountDraft.title || '').trim()
    const username = accountDraft.username || ''
    const password = accountDraft.password || ''
    const link = (accountDraft.link || '').trim()
    const remark = (accountDraft.remark || '').trim()

    // 密码发生变化时保留旧密码，与手动编辑的行为保持一致
    const previousPassword = doc.password ? window.services.decryptValue(keyIV, doc.password) : ''
    if (previousPassword && password && password !== previousPassword) {
      const lastHistory = Array.isArray(doc.passwordHistory) ? doc.passwordHistory[doc.passwordHistory.length - 1] : null
      let alreadyRecorded = false
      if (lastHistory && lastHistory.value) {
        try {
          alreadyRecorded = window.services.decryptValue(keyIV, lastHistory.value) === previousPassword
        } catch (error) {}
      }
      if (!alreadyRecorded) {
        doc.passwordHistory = Array.isArray(doc.passwordHistory) ? [...doc.passwordHistory] : []
        doc.passwordHistory.push({ value: window.services.encryptValue(keyIV, previousPassword), updateAt: Date.now() })
      }
    }

    const nextValues = { title, username, password, link, remark }
    Object.keys(nextValues).forEach(field => {
      if (nextValues[field]) doc[field] = window.services.encryptValue(keyIV, nextValues[field])
      else delete doc[field]
    })
    doc.updateAt = Date.now()
    const result = window.services.vaultDb.put(doc)
    if (!result || result.error) throw new Error('AI 导入时更新帐号失败')
    doc._rev = result.rev

    const cached = decryptAccountDic[doc._id]
    if (cached) {
      cached.title = title
      cached.username = username
      cached.link = link
      cached.account = doc
    }
    return { account: doc }
  }

  collectGroupPaths = () => {
    const paths = []
    const walk = (nodes, prefix) => {
      (nodes || []).forEach(node => {
        const current = prefix.concat(node.name)
        paths.push(current.join(' / '))
        if (node.childs) walk(node.childs, current)
      })
    }
    walk(this.state.groupTree, [])
    return paths
  }

  getExistingAccountsForImport = () => {
    const { decryptAccountDic } = this.state
    return Object.keys(decryptAccountDic || {})
      .filter(id => !decryptAccountDic[id].decryptError && isLoginEntry(decryptAccountDic[id].account))
      .map(id => ({
        id,
        title: decryptAccountDic[id].title || '',
        username: decryptAccountDic[id].username || '',
        link: decryptAccountDic[id].link || '',
        // Duplicate matching runs locally; never include this lazy resolver in AI requests/history.
        getPassword: () => {
          const encryptedPassword = decryptAccountDic[id].account.password
          return encryptedPassword ? window.services.decryptValue(this.props.keyIV, encryptedPassword) : ''
        }
      }))
  }

  handleAiImport = async (aiResult) => {
    const context = {
      groupTree: this.cloneGroupTree(this.state.groupTree),
      groupIds: [...this.state.groupIds],
      group2Accounts: Object.fromEntries(Object.entries(this.state.group2Accounts).map(([id, accounts]) => [id, [...accounts]])),
      decryptAccountDic: { ...this.state.decryptAccountDic },
      createdDocs: [],
      updatedDocs: []
    }
    const { groupTree, groupIds, group2Accounts, decryptAccountDic } = context
    const importedGroupIds = []
    let createdGroups = 0
    let createdAccounts = 0
    let updatedAccounts = 0

    try {
      if (aiResult.groups && aiResult.groups.length > 0) {
        aiResult.groups.forEach(group => {
          const ensured = this.ensureAiGroupPath(group.path, context)
          if (ensured.node && !importedGroupIds.includes(ensured.node._id)) importedGroupIds.push(ensured.node._id)
          createdGroups += ensured.createdCount
        })
      }

      const validAccounts = (aiResult.accounts || []).filter(item => {
        return [item.title, item.username, item.password, item.link, item.remark].some(value => String(value || '').trim())
      })

      validAccounts.forEach(accountDraft => {
        if (accountDraft.action === 'skip') return
        if (accountDraft.action === 'update' && accountDraft.targetId) {
          this.updateAccountFromAi(accountDraft, context)
          updatedAccounts++
          return
        }
        const imported = this.importAccountFromAi(accountDraft, context)
        createdGroups += imported.createdGroups
        createdAccounts++
        if (!importedGroupIds.includes(imported.groupId)) importedGroupIds.push(imported.groupId)
      })
    } catch (error) {
      const rollbackErrors = []
      context.createdDocs.slice().reverse().forEach(doc => {
        const current = window.utools.db.get(doc._id)
        if (!current) return
        const result = window.services.vaultDb.remove(current)
        if (!result || result.error || result.ok === false) rollbackErrors.push(doc._id)
      })
      context.updatedDocs.slice().reverse().forEach(item => {
        const restored = { ...item.snapshot }
        const current = window.utools.db.get(item.id)
        if (current) restored._rev = current._rev
        const result = window.services.vaultDb.put(restored)
        if (!result || result.error || result.ok === false) rollbackErrors.push(item.id)
      })
      if (rollbackErrors.length > 0) throw new Error(error.message + '；导入回滚失败，请检查本地数据')
      throw new Error(error.message + '；已自动回滚本次导入')
    }

    this.setState({
      groupTree,
      groupIds,
      group2Accounts,
      decryptAccountDic,
      selectedGroupId: importedGroupIds[0] || this.state.selectedGroupId,
      vaultRevision: this.state.vaultRevision + 1
    })

    const groupMessage = createdGroups > 0 ? ('，新增分组 ' + createdGroups + ' 个') : ''
    const updateMessage = updatedAccounts > 0 ? ('，更新帐号 ' + updatedAccounts + ' 条') : ''
    this.showMessage('AI 导入完成，新增帐号 ' + createdAccounts + ' 条' + updateMessage + groupMessage, 'success')
  }

  render () {
    const { searchKey, selectedGroupId, groupIds, groupTree, group2Accounts, sortedGroup, decryptAccountDic, snackbarMessage, exportData, aiImportOpen, settingOpen, healthCheckOpen, focusAccountId } = this.state
    if (!group2Accounts) {
      return (
        <div className='home-loading'>
          <div className='home-loading-spinner'>
            <div className='home-loading-bounce1' />
            <div className='home-loading-bounce2' />
            <div className='home-loading-bounce3' />
          </div>
        </div>
      )
    }
    const themeStyle = this.state.themeStyle || 'classic'
    if (settingOpen) {
      return (
        <div className={'home theme-' + themeStyle} data-theme-style={themeStyle}>
          <Suspense fallback={null}>
            <Reset
              keyIV={this.props.keyIV}
              initialTab={this.state.settingTab || 'security'}
              onThemeChange={nextTheme => this.setState({ themeStyle: nextTheme })}
              onCancel={this.handleCloseSettings}
              onOut={this.handleCloseSettings}
              onPasswordChanged={this.props.onOut}
              onClearData={this.props.onClearData}
              onRestoreData={this.props.onRestoreData}
              onWebdavSyncSuccess={this.markWebdavSyncSuccess}
              onWebdavSyncError={this.markWebdavSyncError}
              onOpenHealthCheck={this.handleOpenHealthCheck}
              onOpenAiImport={() => this.setState({ settingOpen: false }, () => this.handleOpenAiImport())}
            />
          </Suspense>
          {healthCheckOpen && (
            <Suspense fallback={null}>
              <HealthCheckDialog
                open
                keyIV={this.props.keyIV}
                onClose={this.handleCloseHealthCheck}
                onLocate={this.handleLocateAccount}
              />
            </Suspense>
          )}
        </div>
      )
    }
    return (
      <div className={'home theme-' + themeStyle} data-theme-style={themeStyle}>
        {
          searchKey.trim()
            ? (
              <Search
                key={this.state.vaultRevision}
                ref={area => { this.searchAreaRef = area }}
                keyIV={this.props.keyIV}
                onAccountUpdate={this.handleAccountUpdate}
                groupTree={groupTree}
                group2Accounts={group2Accounts}
                decryptAccountDic={decryptAccountDic}
                searchKey={searchKey}
                onOpenGroup={this.handleSearchOpenGroup}
              />
              )
            : (
              <DndProvider backend={HTML5Backend}>
                <div className='home-body'>
                  <div>
                    {
                      groupTree && (
                        <Tree
                          key={this.state.vaultRevision}
                          restoreGroupId={selectedGroupId}
                          webdavSyncStatus={this.state.webdavSyncStatus}
                          onUpdate={this.handleGroupUpdate}
                          onDelete={this.handleGroupDelete}
                          onCreate={this.handleGroupCreate}
                          onExport={this.handleExport}
                          onAiImport={this.handleOpenAiImport}
                          onAppend={this.handleAccountGroupChange}
                          onMove={this.handleGroupMove}
                          onSelect={this.handleGroupSelect}
                          groupIds={groupIds}
                          group2Accounts={group2Accounts}
                          groupTree={groupTree}
                        />)
                    }
                  </div>
                  <div>
                    <AccountArea
                      key={this.state.vaultRevision}
                      ref={area => { this.accountAreaRef = area }}
                      keyIV={this.props.keyIV}
                      decryptAccountDic={decryptAccountDic}
                      data={selectedGroupId ? group2Accounts[selectedGroupId] : null}
                      onCreate={this.handleAccountCreate}
                      onUpdate={this.handleAccountUpdate}
                      onDelete={this.handleAccountDelete}
                      onOpenSettings={this.handleOpenSettings}
                      focusAccountId={focusAccountId}
                      onFocusConsumed={this.handleFocusAccountConsumed}
                      sortedGroup={sortedGroup}
                    />
                  </div>
                </div>
              </DndProvider>
              )
        }
        <SnackbarMessage message={snackbarMessage} />
        {exportData && (
          <Suspense fallback={null}>
            <ExportDialog data={exportData} showMessage={this.showMessage} group2Accounts={group2Accounts} />
          </Suspense>
        )}
        {this.state.aiImportLoaded && (
          <Suspense fallback={null}>
            <AIVaultDialog
              open={aiImportOpen}
              groupId={selectedGroupId}
              accountIds={this.state.aiVaultAccountIds}
              groups={aiImportOpen ? window.utools.db.allDocs('group/') : []}
              onApplied={this.reloadAfterAi}
              onRecoveryRequired={this.props.onOut}
              onClose={this.handleCloseAiImport}
              onImport={this.handleAiImport}
              onOpenSettings={this.handleOpenSettings}
              existingAccounts={aiImportOpen ? this.getExistingAccountsForImport() : []}
              groupPaths={aiImportOpen ? this.collectGroupPaths() : []}
            />
          </Suspense>
        )}
      </div>
    )
  }
}

export default Home
