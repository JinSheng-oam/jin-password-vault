import { PopupVault } from './ui/PopupVault'
import { savedLocally } from '../../public/save-status'
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, ConfigProvider, Modal, Spin, theme as antdTheme } from 'antd'
import { ExportOutlined, KeyOutlined, LayoutOutlined } from '@ant-design/icons'
import { DEFAULT_PREFERENCES, THEME_STYLES } from './preferences'

const FullVault = React.lazy(() =>
  import(/* webpackChunkName: "full-vault" */ './ui/FullVault').then((mod) => ({ default: mod.FullVault }))
)
const GeneratorDialog = React.lazy(() =>
  import(/* webpackChunkName: "generator-dialog" */ './ui/GeneratorDialog').then((mod) => ({ default: mod.GeneratorDialog }))
)
const WebdavDialog = React.lazy(() => import(/* webpackChunkName: "webdav-dialog" */ './WebdavDialog'))
const AutofillSettings = React.lazy(() => import(/* webpackChunkName: "autofill-settings" */ './AutofillSettings'))
import {
  callVault,
  clearClipboardIfMatchesDigest,
  copyAccountField,
  copySensitiveText,
  generatePassword,
  sendUiMessage
} from './ui-api'
import {
  ACCOUNT_SORT_STORAGE_KEY,
  emptyAccount,
  EDGE_THEME_TOKENS,
  sortAccountList
} from './ui/vaultPresentation'
import { PairPanel } from './ui/PairPanel'
import { UnlockPanel } from './ui/UnlockPanel'
import { ShellHeader } from './ui/ShellHeader'

const areGroupListsEqual = (prev, next) => {
  if (prev === next) return true
  if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]
    const b = next[i]
    if (a.id !== b.id || a.rev !== b.rev || a.name !== b.name || a.parentId !== b.parentId || a.icon !== b.icon) {
      return false
    }
  }
  return true
}

const areAccountListsEqual = (prev, next) => {
  if (prev === next) return true
  if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return false
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i]
    const b = next[i]
    if (
      a.id !== b.id ||
      a.rev !== b.rev ||
      a.groupId !== b.groupId ||
      Boolean(a.favorite) !== Boolean(b.favorite) ||
      (a.lastUsedAt || 0) !== (b.lastUsedAt || 0) ||
      (a.updateAt || 0) !== (b.updateAt || 0) ||
      a.title !== b.title ||
      a.username !== b.username ||
      a.link !== b.link ||
      (a.groupPath?.length || 0) !== (b.groupPath?.length || 0)
    ) {
      return false
    }
    if (a.groupPath && b.groupPath) {
      for (let j = 0; j < a.groupPath.length; j += 1) {
        if (a.groupPath[j] !== b.groupPath[j]) return false
      }
    }
  }
  return true
}

const mergeUnchangedSnapshot = (current, next) => {
  if (!current || !next || current === next) return next
  const groups = areGroupListsEqual(current.groups, next.groups) ? current.groups : next.groups
  const accounts = areAccountListsEqual(current.accounts, next.accounts) ? current.accounts : next.accounts
  const matchedAccounts = areAccountListsEqual(current.matchedAccounts, next.matchedAccounts)
    ? current.matchedAccounts
    : next.matchedAccounts
  if (
    groups === current.groups &&
    accounts === current.accounts &&
    matchedAccounts === current.matchedAccounts &&
    JSON.stringify({ ...current, groups: null, accounts: null, matchedAccounts: null }) ===
      JSON.stringify({ ...next, groups: null, accounts: null, matchedAccounts: null })
  ) {
    return current
  }
  return { ...next, groups, accounts, matchedAccounts }
}

export default function VaultApp({ mode, initialThemeStyle = 'extension' }) {
  const compact = mode === 'popup'
  const startupThemeStyle = THEME_STYLES.includes(initialThemeStyle) ? initialThemeStyle : 'extension'
  const [snapshot, setSnapshot] = useState({
    connection: 'loading',
    groups: [],
    accounts: [],
    matchedAccounts: [],
    tab: null,
    pending: null,
    preferences: { themeStyle: startupThemeStyle }
  })
  const [busy, setBusy] = useState(false)
  const [busyFillId, setBusyFillId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [query, setQuery] = useState('')
  const [deferredQuery, setDeferredQuery] = useState('')
  const [favoriteOnly, setFavoriteOnly] = useState(false)
  const [copying, setCopying] = useState('')
  const [copiedKey, setCopiedKey] = useState('')
  const copiedTimerRef = useRef(null)
  const lastWakeRef = useRef(0)
  const [groupFilter, setGroupFilter] = useState('')
  const [accountSort, setAccountSort] = useState(
    () => window.localStorage.getItem(ACCOUNT_SORT_STORAGE_KEY) || 'default'
  )
  const [selectedAccount, setSelectedAccount] = useState(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [accountDraft, setAccountDraft] = useState(emptyAccount())
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false)
  const [mismatch, setMismatch] = useState(null)
  const [generatorOpen, setGeneratorOpen] = useState(false)
  const [webdavOpen, setWebdavOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [generatorLength, setGeneratorLength] = useState(20)
  const [generatorOptions, setGeneratorOptions] = useState(DEFAULT_PREFERENCES.generator)
  const [generatedPassword, setGeneratedPassword] = useState(() => generatePassword(20))
  const [importPreview, setImportPreview] = useState(null)
  const [importGroupId, setImportGroupId] = useState('')
  const [groupDialog, setGroupDialog] = useState(null)
  const [groupName, setGroupName] = useState('')
  const [groupDelete, setGroupDelete] = useState(null)
  const [revealedPassword, setRevealedPassword] = useState('')
  const [revealing, setRevealing] = useState(false)
  const importInputRef = useRef(null)
  const searchInputRef = useRef(null)
  const titleInputRef = useRef(null)
  const snapshotRequestRef = useRef(0)
  const generatorDefaults = JSON.stringify(snapshot.preferences?.generator)
  const themeStyle = snapshot.preferences?.themeStyle || startupThemeStyle
  const [prefersDark, setPrefersDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches || false
  )
  const antThemeConfig = useMemo(() => {
    const activeStyle = Object.hasOwn(EDGE_THEME_TOKENS, themeStyle) ? themeStyle : 'extension'
    const dark = activeStyle === 'extension' && prefersDark
    const palette = EDGE_THEME_TOKENS[activeStyle][dark ? 'dark' : 'light']
    return { algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: palette }
  }, [themeStyle, prefersDark])
  const withTheme = (content) => (
    <ConfigProvider theme={antThemeConfig} button={{ autoInsertSpace: false }}>
      {content}
    </ConfigProvider>
  )

  useEffect(() => {
    if (!query || snapshot.accounts.length < 150) {
      setDeferredQuery(query)
      return undefined
    }
    const timer = setTimeout(() => setDeferredQuery(query), 90)
    return () => clearTimeout(timer)
  }, [query, snapshot.accounts.length])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const update = (event) => setPrefersDark(event.matches)
    media.addEventListener?.('change', update)
    if (!media.addEventListener) media.addListener(update)
    return () => {
      media.removeEventListener?.('change', update)
      if (!media.removeEventListener) media.removeListener(update)
    }
  }, [])
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
    try {
      window.localStorage.setItem('vault.themeStyle', themeStyle)
    } catch (_) {}
  }, [themeStyle])
  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
  }, [])
  useEffect(() => {
    const lockWhenClosed = () => {
      chrome.runtime.sendMessage({ source: 'utpm-ui', type: 'EXTENSION_UI_CLOSED' }).catch(() => {})
    }
    window.addEventListener('pagehide', lockWhenClosed)
    return () => window.removeEventListener('pagehide', lockWhenClosed)
  }, [])
  useEffect(() => {
    if (!generatorDefaults) return
    const options = JSON.parse(generatorDefaults)
    setGeneratorLength(options.length)
    setGeneratorOptions(options)
    setGeneratedPassword(generatePassword(options))
  }, [generatorDefaults])

  const commitSnapshot = (next) => {
    snapshotRequestRef.current += 1
    setSnapshot((current) => mergeUnchangedSnapshot(current, next))
    setRefreshError('')
  }

  const refresh = useCallback(async () => {
    const requestId = ++snapshotRequestRef.current
    try {
      const next = await sendUiMessage('GET_STATE')
      if (requestId !== snapshotRequestRef.current) return
      setSnapshot((current) => mergeUnchangedSnapshot(current, next))
      setRefreshError('')
      if (next.groups && next.groups.length) setImportGroupId(current => current || next.groups[0].id)
    } catch (refreshError) {
      if (requestId === snapshotRequestRef.current) setRefreshError(refreshError.message || '连接失败，请重试')
    }
  }, [])

  useEffect(() => {
    let disposed = false
    let timer = null
    let polling = false
    const schedule = () => {
      if (disposed || document.visibilityState === 'hidden') return
      timer = setTimeout(poll, 15000)
    }
    const poll = async () => {
      if (disposed || document.visibilityState === 'hidden' || polling) return
      polling = true
      try {
        await refresh()
      } finally {
        polling = false
        schedule()
      }
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearTimeout(timer)
        timer = null
        return
      }
      clearTimeout(timer)
      void poll()
    }
    void poll()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      disposed = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [refresh])

  useEffect(() => {
    let wakeTimer = null
    const wakeSync = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastWakeRef.current < 20000) return
      lastWakeRef.current = now
      const runWake = () => {
        sendUiMessage('SYNC_WAKE').catch(() => {})
        sendUiMessage('CONSUME_CLIPBOARD_CLEAR')
          .then((pending) => (pending?.digest ? clearClipboardIfMatchesDigest(pending.digest) : false))
          .catch(() => {})
      }
      if (compact) {
        if (wakeTimer) clearTimeout(wakeTimer)
        wakeTimer = setTimeout(runWake, 260)
      } else {
        runWake()
      }
    }
    const onRuntimeMessage = (message, _sender, sendResponse) => {
      if (message?.source === 'utpm-service' && message.type === 'CLEAR_CLIPBOARD_IF_MATCH') {
        clearClipboardIfMatchesDigest(message.payload?.digest)
          .then((cleared) => sendResponse?.({ ok: true, cleared }))
          .catch(() => sendResponse?.({ ok: false }))
        return true
      }
      return false
    }
    chrome?.runtime?.onMessage?.addListener?.(onRuntimeMessage)
    wakeSync()
    document.addEventListener('visibilitychange', wakeSync)
    window.addEventListener('focus', wakeSync)
    return () => {
      if (wakeTimer) clearTimeout(wakeTimer)
      chrome?.runtime?.onMessage?.removeListener?.(onRuntimeMessage)
      document.removeEventListener('visibilitychange', wakeSync)
      window.removeEventListener('focus', wakeSync)
    }
  }, [compact])

  useEffect(() => {
    if (compact && snapshot.connection === 'unlocked') searchInputRef.current?.focus()
  }, [compact, snapshot.connection])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (snapshot.connection === 'unlocked') return
    setSelectedAccount(null)
    setAccountDraft(emptyAccount())
    setEditorOpen(false)
    setMismatch(null)
    setGeneratorOpen(false)
    setImportPreview(null)
  }, [snapshot.connection])

  const flashCopied = useCallback((key) => {
    setCopiedKey(key)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => {
      copiedTimerRef.current = null
      setCopiedKey('')
    }, 1600)
  }, [])

  const run = useCallback(async (task, successMessage = '') => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await task()
      if (successMessage) setNotice(successMessage)
      return result
    } catch (taskError) {
      setError(taskError.message || '操作失败')
      return null
    } finally {
      setBusy(false)
    }
  }, [])

  const pair = (code) =>
    run(async () => {
      const next = await sendUiMessage('PAIR', { code })
      commitSnapshot(next)
    }, 'Edge 扩展已与 uTools 密码库配对')

  const unlock = (password) =>
    run(async () => {
      const next = await sendUiMessage('UNLOCK', { password })
      commitSnapshot(next)
    })

  const lock = () =>
    run(async () => {
      setSelectedAccount(null)
      setAccountDraft(emptyAccount())
      setRevealedPassword('')
      commitSnapshot(await sendUiMessage('LOCK'))
    })

  const unpair = () =>
    run(async () => {
      setSelectedAccount(null)
      commitSnapshot(await sendUiMessage('UNPAIR'))
    }, '已断开当前扩展')

  const fill = useCallback(async (account, allowMismatch = false) => {
    if (!snapshot.tab) return
    setBusyFillId(account.id)
    setError('')
    setNotice('')
    try {
      const result = await sendUiMessage('FILL_ACCOUNT', {
        accountId: account.id,
        tabId: snapshot.tab.id,
        pageUrl: snapshot.tab.url,
        allowMismatch,
        confirmedUrl: allowMismatch ? mismatch && mismatch.details.pageUrl : undefined,
        confirmedLink: allowMismatch ? mismatch && mismatch.details.account.link : undefined,
        confirmedFrameUrl: allowMismatch ? mismatch && mismatch.details.frameUrl : undefined
      })
      if (result.requiresConfirmation) setMismatch({ account, details: result })
      else {
        setMismatch(null)
        setNotice('账号已填入当前登录表单')
      }
    } catch (fillError) {
      setMismatch(null)
      setError(`${fillError.message || '无法填充此页面'}。如确认网站可信，可手动复制用户名和密码。`)
      await refresh()
    } finally {
      setBusyFillId('')
    }
  }, [snapshot.tab, mismatch, refresh])

  const copyCredential = useCallback(async (account, field) => {
    setCopying(account.id + ':' + field)
    try {
      await run(async () => {
        const result = await copyAccountField(account.id, field)
        flashCopied(account.id + ':' + field)
        if (field === 'totp') {
          setNotice(`动态验证码已复制（剩余 ${result?.remaining || 30} 秒），30 秒后自动清理`)
        } else if (field === 'password') {
          setNotice('密码已复制，30 秒后自动清理剪贴板')
        } else if (field === 'username') {
          setNotice('用户名已复制')
        } else if (field === 'number') {
          setNotice('卡号已复制，30 秒后自动清理剪贴板')
        } else if (field === 'cvv') {
          setNotice('安全码已复制，30 秒后自动清理剪贴板')
        } else if (field === 'content') {
          setNotice('便签内容已复制，30 秒后自动清理剪贴板')
        } else if (field === 'idNumber') {
          setNotice('证件号已复制，30 秒后自动清理剪贴板')
        } else {
          setNotice('内容已复制')
        }
      })
    } finally {
      setCopying('')
    }
  }, [run, flashCopied])

  const openGenerator = () => {
    setGeneratedPassword(generatePassword({ ...generatorOptions, length: generatorLength }))
    setError('')
    setNotice('')
    setGeneratorOpen(true)
  }

  const saveCapture = ({ groupId, newGroupName, title, username, remark }) =>
    run(
      async () => {
        const pending = snapshot.pending
        try {
          await sendUiMessage('SAVE_CAPTURE', {
            tabId: snapshot.tab.id,
            captureId: pending.captureId,
            mode: pending.mode,
            accountId: pending.existingAccountId,
            groupId: groupId || undefined,
            newGroupName: newGroupName || undefined,
            title,
            username,
            remark
          })
        } finally {
          await refresh()
        }
      },
      snapshot.pending && snapshot.pending.mode === 'update' ? '密码已更新' : '登录信息已保存'
    )

  const dismissCapture = () =>
    run(async () => {
      try {
        await sendUiMessage('DISMISS_CAPTURE', { tabId: snapshot.tab.id, captureId: snapshot.pending.captureId })
      } finally {
        await refresh()
      }
    })

  const descendantGroupIds = useMemo(() => {
    if (!groupFilter) return null
    const childrenByParent = new Map()
    for (const g of snapshot.groups) {
      if (!g.parentId) continue
      let list = childrenByParent.get(g.parentId)
      if (!list) {
        list = []
        childrenByParent.set(g.parentId, list)
      }
      list.push(g.id)
    }
    const ids = new Set([groupFilter])
    const queue = [groupFilter]
    while (queue.length) {
      const current = queue.pop()
      const children = childrenByParent.get(current)
      if (!children) continue
      for (const childId of children) {
        if (!ids.has(childId)) {
          ids.add(childId)
          queue.push(childId)
        }
      }
    }
    return ids
  }, [groupFilter, snapshot.groups])

  const accountSearchIndex = useMemo(() => {
    const index = new Map()
    for (const account of snapshot.accounts) {
      index.set(account.id, [account.title, account.username, account.link, ...(account.groupPath || [])]
        .join('\n')
        .toLocaleLowerCase())
    }
    return index
  }, [snapshot.accounts])

  const favoriteCount = useMemo(() => {
    let count = 0
    for (const account of snapshot.accounts) {
      if (account.favorite) count += 1
    }
    return count
  }, [snapshot.accounts])

  const filteredAccounts = useMemo(() => {
    const normalized = deferredQuery.trim().toLocaleLowerCase()
    const matched = snapshot.accounts.filter((account) => {
      if (favoriteOnly && !account.favorite) return false
      if (descendantGroupIds && !descendantGroupIds.has(account.groupId)) return false
      if (!normalized) return true
      return accountSearchIndex.get(account.id)?.includes(normalized) || false
    })
    return sortAccountList(matched, accountSort)
  }, [snapshot.accounts, accountSearchIndex, deferredQuery, favoriteOnly, descendantGroupIds, accountSort])

  const sortedMatchedAccounts = useMemo(
    () =>
      accountSort === 'default' ? snapshot.matchedAccounts : sortAccountList(snapshot.matchedAccounts, accountSort),
    [snapshot.matchedAccounts, accountSort]
  )

  const updateAccountSort = (value) => {
    window.localStorage.setItem(ACCOUNT_SORT_STORAGE_KEY, value)
    setAccountSort(value)
  }

  const emptyAccountHint = () => {
    if (snapshot.accounts.length === 0) return '密码库还没有账号，可以在侧边栏新建一个'
    if (query.trim()) return '没有找到匹配「' + query.trim() + '」的账号'
    if (favoriteOnly) return '当前筛选下还没有收藏的账号'
    if (groupFilter) return '这个分组还没有账号'
    return '没有符合条件的账号'
  }

  const selectAccount = async (account) => {
    if (!editorOpen && selectedAccount && selectedAccount.id === account.id) {
      closeInspector()
      return
    }
    const result = await run(() => callVault('accounts.get', { id: account.id }))
    if (result) {
      setEditorOpen(false)
      setSelectedAccount(result)
      setAccountDraft({ ...result })
      setRevealedPassword('')
    }
  }

  const toggleRevealPassword = async () => {
    if (revealedPassword) {
      setRevealedPassword('')
      return
    }
    if (!selectedAccount) return
    if (selectedAccount.password) {
      setRevealedPassword(selectedAccount.password)
    } else {
      setRevealing(true)
      try {
        const full = await callVault('accounts.get', { id: selectedAccount.id })
        setRevealedPassword(full.password || '(空密码)')
      } catch (failure) {
        setError(failure.message || '解密密码失败')
      } finally {
        setRevealing(false)
      }
    }
  }

  const createAccount = () => {
    setEditorOpen(true)
    const draft = emptyAccount(groupFilter || (snapshot.groups[0] && snapshot.groups[0].id) || '')
    setSelectedAccount(null)
    setAccountDraft(draft)
    setRevealedPassword('')
    window.requestAnimationFrame(() => titleInputRef.current?.focus())
  }

  const createAccountForSite = useCallback((templateType = 'login') => {
    const defaultGroupId = groupFilter || (snapshot.groups[0] && snapshot.groups[0].id) || ''
    const draft = emptyAccount(defaultGroupId, templateType)
    if (templateType === 'login' && snapshot.tab && /^https?:\/\//i.test(snapshot.tab.url || '')) {
      try {
        const parsed = new URL(snapshot.tab.url)
        const hostTitle = parsed.hostname.replace(/^www\./i, '')
        draft.title = hostTitle
        draft.link = parsed.origin + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '')
      } catch (_) {}
    }
    setSelectedAccount(null)
    setAccountDraft(draft)
    setRevealedPassword('')
    setEditorOpen(true)
    window.requestAnimationFrame(() => titleInputRef.current?.focus())
  }, [groupFilter, snapshot.groups, snapshot.tab])

  const updateThemeStyle = useCallback(async (nextTheme) => {
    if (!THEME_STYLES.includes(nextTheme)) return
    setSnapshot((current) => ({
      ...current,
      preferences: { ...(current.preferences || {}), themeStyle: nextTheme }
    }))
    try {
      const preferences = await sendUiMessage('SAVE_PREFERENCES', { themeStyle: nextTheme })
      setSnapshot((current) => ({ ...current, preferences }))
    } catch (failure) {
      setError(failure.message || '切换外观失败')
    }
  }, [])

  const editSelectedAccount = (overrides = null) => {
    if (!selectedAccount) return
    setAccountDraft(overrides && typeof overrides === 'object' ? { ...selectedAccount, ...overrides } : { ...selectedAccount })
    setEditorOpen(true)
    window.requestAnimationFrame(() => titleInputRef.current?.focus())
  }

  const closeInspector = () => {
    setRevealedPassword('')
    if (editorOpen && selectedAccount) {
      setEditorOpen(false)
      setAccountDraft({ ...selectedAccount })
      return
    }
    setEditorOpen(false)
    setSelectedAccount(null)
    setAccountDraft(emptyAccount())
    window.requestAnimationFrame(() => searchInputRef.current?.focus())
  }

  const updateDraft = (field) => (eventOrValue) => {
    const value = eventOrValue && eventOrValue.target ? eventOrValue.target.value : eventOrValue
    setAccountDraft((current) => ({ ...current, [field]: value }))
  }

  const saveAccount = () =>
    run(
      async () => {
        if (!accountDraft.title.trim()) throw new Error('请输入账号标题')
        if (!accountDraft.groupId) throw new Error('请选择分组')
        const result = accountDraft.id
          ? await callVault('accounts.update', { ...accountDraft, expectedRev: accountDraft.rev })
          : await callVault('accounts.create', accountDraft)
        setSelectedAccount(result)
        setAccountDraft({ ...result })
        if (compact) setEditorOpen(false)
        const sync = snapshot.vaultMode === 'standalone' ? await callVault('sync.status').catch(() => null) : null
        await refresh()
        setNotice(savedLocally(sync))
      }
    )

  const toggleFavorite = () =>
    run(
      async () => {
        if (!accountDraft.id) return null
        const nextFavorite = !accountDraft.favorite
        const result = await callVault('accounts.update', {
          id: accountDraft.id,
          groupId: accountDraft.groupId,
          expectedRev: accountDraft.rev,
          favorite: nextFavorite
        })
        setSelectedAccount(result)
        setAccountDraft({ ...result })
        await refresh()
        return result
      },
      accountDraft.favorite ? '已取消收藏' : '已收藏'
    )

  const deleteSelectedAccount = () =>
    run(async () => {
      await callVault('accounts.delete', { id: accountDraft.id, expectedRev: accountDraft.rev })
      setDeleteAccountOpen(false)
      setEditorOpen(false)
      setSelectedAccount(null)
      setAccountDraft(emptyAccount(groupFilter || (snapshot.groups[0] && snapshot.groups[0].id) || ''))
      await refresh()
    }, '账号已删除')

  const createGroup = (name) =>
    run(
      async () => {
        const trimmed = String(name || '').trim()
        if (!trimmed) throw new Error('请输入分组名称')
        const created = await callVault('groups.create', { name: trimmed, parentId: '' })
        await refresh()
        return created
      },
      '分组已创建'
    )

  const saveGroup = () =>
    run(
      async () => {
        if (!groupName.trim()) throw new Error('请输入分组名称')
        if (groupDialog && groupDialog.id) {
          await callVault('groups.update', {
            id: groupDialog.id,
            expectedRev: groupDialog.rev,
            name: groupName,
            parentId: groupDialog.parentId || ''
          })
        } else {
          await callVault('groups.create', { name: groupName, parentId: '' })
        }
        setGroupDialog(null)
        setGroupName('')
        await refresh()
      },
      groupDialog && groupDialog.id ? '分组已更新' : '分组已创建'
    )

  const deleteGroup = () =>
    run(async () => {
      await callVault('groups.delete', { id: groupDelete.id, expectedRev: groupDelete.rev })
      if (groupFilter === groupDelete.id) setGroupFilter('')
      setGroupDelete(null)
      await refresh()
    }, '分组已删除')

  const chooseImportFile = async (event) => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const text = await file.text()
    const preview = await run(() => callVault('imports.previewBrowserCsv', { fileName: file.name, content: text }))
    if (preview) setImportPreview(preview)
  }

  const commitImport = (approved) =>
    run(async () => {
      if (!importGroupId) throw new Error('请选择导入分组')
      const result = await callVault('imports.commit', { token: importPreview.token, groupId: importGroupId, approved })
      setImportPreview(null)
      await refresh()
      setNotice(`已导入 ${result.imported} 条到本机密码库`)
      return result
    })

  const exportBackup = () =>
    run(async () => {
      const result = await callVault('backup.exportEncrypted')
      const url = URL.createObjectURL(new Blob([result.content], { type: 'application/json' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.fileName
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, '加密备份已下载')

  const copyGeneratedPassword = useCallback(() =>
    run(async () => {
      await copySensitiveText(generatedPassword)
      flashCopied('generator:password')
    }, '随机密码已复制，30 秒后自动清理剪贴板'), [run, generatedPassword, flashCopied])

  const changeGenerator = (patch) => {
    try {
      const options = { ...generatorOptions, length: generatorLength, ...patch }
      const password = generatePassword(options)
      setGeneratorOptions(options)
      setGeneratorLength(options.length)
      setGeneratedPassword(password)
      setError('')
      setNotice('')
    } catch (failure) {
      setError(failure.message)
    }
  }

  const useGeneratedPassword = () => {
    setEditorOpen(true)
    setAccountDraft((current) => ({ ...current, password: generatedPassword }))
    setGeneratorOpen(false)
  }

  const openSidePanel = async () => {
    let handoffPrepared = false
    try {
      if (!snapshot.tab) throw new Error('未找到浏览器窗口，请切换到网页后重试')
      await sendUiMessage('PREPARE_SURFACE_HANDOFF')
      handoffPrepared = true
      await chrome.sidePanel.open({ windowId: snapshot.tab.windowId })
      window.close()
    } catch (panelError) {
      if (handoffPrepared) await sendUiMessage('CANCEL_SURFACE_HANDOFF').catch(() => {})
      setError(panelError.message || '侧边栏打开失败，请重试')
    }
  }

  const openVaultWindow = async () => {
    try {
      const screenWidth = (window.screen && window.screen.availWidth) || 1200
      const screenHeight = (window.screen && window.screen.availHeight) || 900
      await sendUiMessage('OPEN_VAULT_WINDOW', {
        width: Math.min(1320, Math.max(760, Math.round(screenWidth * 0.94))),
        height: Math.min(1000, Math.max(620, Math.round(screenHeight * 0.9)))
      })
      window.close()
    } catch (windowError) {
      setError(windowError.message || '独立窗口打开失败，请重试')
    }
  }

  const sharedDialogs = (
    <Suspense fallback={null}>
      {settingsOpen && (
        <AutofillSettings
          snapshot={snapshot}
          onSaved={(preferences) => setSnapshot((current) => ({ ...current, preferences }))}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {webdavOpen && (
        <WebdavDialog
          snapshot={snapshot}
          onSnapshot={(next) => {
            setSelectedAccount(null)
            setAccountDraft(emptyAccount())
            setEditorOpen(false)
            commitSnapshot(next)
          }}
          onClose={() => setWebdavOpen(false)}
        />
      )}
      <Modal
        className="mismatch-modal"
        open={Boolean(mismatch)}
        title="账号与当前网站不匹配"
        okText="仍然填充"
        cancelText="取消"
        onCancel={() => setMismatch(null)}
        onOk={() => mismatch && fill(mismatch.account, true)}
      >
        <p>保存地址：{mismatch && mismatch.details.account.link}</p>
        <p>当前页面：{mismatch && mismatch.details.pageUrl}</p>
        {mismatch?.details.frameUrl !== mismatch?.details.pageUrl && <p>实际填充框架：{mismatch?.details.frameUrl}</p>}
        <Alert type="warning" showIcon message="仅在确认当前页面可信时继续，避免将密码填入仿冒网站。" />
      </Modal>
      {!compact && generatorOpen && (
        <GeneratorDialog
          model={{
            generatorOpen,
            compact,
            busy,
            error,
            notice,
            generatorLength,
            generatorOptions,
            generatedPassword,
            snapshot
          }}
          actions={{ setGeneratorOpen, copyGeneratedPassword, useGeneratedPassword, changeGenerator, run, setSnapshot }}
        />
      )}
    </Suspense>
  )

  if (snapshot.connection === 'loading') {
    return withTheme(
      <div className={'vault-shell vault-shell-' + mode + ' theme-' + themeStyle} data-theme-style={themeStyle}>
        <div className="vault-loading">
          {refreshError ? (
            <>
              <Alert type="error" showIcon message={refreshError} />
              <Button onClick={refresh}>重试连接</Button>
            </>
          ) : (
            <>
              <Spin size="large" />
              <span>正在连接本机密码库</span>
            </>
          )}
        </div>
      </div>
    )
  }

  const gate =
    snapshot.connection === 'unpaired' ? (
      snapshot.vaultMode === 'standalone' ? (
        <div className="vault-gate">
          <div className="vault-gate-icon">
            <KeyOutlined />
          </div>
          <h1>欢迎使用墨匣</h1>
          <Button type="primary" block onClick={() => setWebdavOpen(true)}>
            创建本地库 / 配置 WebDAV 同步
          </Button>
          <Button
            type="link"
            block
            onClick={() => run(async () => commitSnapshot(await sendUiMessage('USE_VAULT_MODE', { mode: 'utools' })))}
          >
            其他连接方式：连接本机 uTools 插件
          </Button>
        </div>
      ) : (
        <PairPanel onPaired={pair} onConnectionSettings={() => setWebdavOpen(true)} busy={busy} error={error} />
      )
    ) : snapshot.connection === 'offline' || snapshot.connection === 'locked' ? (
      <UnlockPanel
        independent={snapshot.vaultMode === 'standalone'}
        onUnlock={unlock}
        onRetry={refresh}
        onConnectionSettings={() => setWebdavOpen(true)}
        busy={busy}
        error={error || refreshError || snapshot.error}
        offline={snapshot.connection === 'offline'}
      />
    ) : null

  if (gate) {
    return withTheme(
      <div className={'vault-shell vault-shell-' + mode + (compact ? ' is-gate' : '') + ' theme-' + themeStyle} data-theme-style={themeStyle}>
        <ShellHeader
          snapshot={snapshot}
          onRefresh={refresh}
          onLock={lock}
          onUnpair={unpair}
          onWebdav={() => setWebdavOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          compact={compact}
        />
        {gate}
        {compact && (
          <footer className="popup-gate-footer">
            <span className="popup-gate-hint">
              {snapshot.connection === 'locked' ? (
                <>
                  <kbd>Enter</kbd> 解锁
                </>
              ) : (
                snapshot.vaultMode === 'standalone' ? '独立密码库' : 'uTools 本地连接'
              )}
            </span>
            <div className="popup-gate-links">
              <button type="button" className="popup-gate-link" onClick={openSidePanel}>
                <LayoutOutlined aria-hidden="true" />
                <span>侧边栏</span>
              </button>
              <button type="button" className="popup-gate-link" onClick={openVaultWindow}>
                <ExportOutlined aria-hidden="true" />
                <span>独立窗口</span>
              </button>
            </div>
          </footer>
        )}
        {sharedDialogs}
      </div>
    )
  }

  const canFill = Boolean(snapshot.tab && /^https?:\/\//i.test(snapshot.tab.url || ''))
  const site = canFill ? new URL(snapshot.tab.url).host : '请切换到需要登录的网页'
  if (compact) {
    return withTheme(
      <PopupVault
        model={{
          themeStyle,
          snapshot,
          refreshError,
          error,
          notice,
          busy,
          site,
          searchInputRef,
          query,
          favoriteOnly,
          favoriteCount,
          accountSort,
          filteredAccounts,
          sortedMatchedAccounts,
          copying,
          copiedKey,
          busyFillId,
          canFill,
          selectedAccount,
          editorOpen,
          accountDraft,
          revealedPassword,
          revealing,
          titleInputRef,
          deleteAccountOpen,
          generatorLength,
          generatorOptions,
          generatedPassword,
          sharedDialogs
        }}
        actions={{
          refresh,
          lock,
          unpair,
          setWebdavOpen,
          setSettingsOpen,
          setError,
          setNotice,
          saveCapture,
          dismissCapture,
          setQuery,
          setFavoriteOnly,
          updateAccountSort,
          fill,
          copyCredential,
          openSidePanel,
          openVaultWindow,
          selectAccount,
          closeInspector,
          editSelectedAccount,
          createAccountForSite,
          toggleFavorite,
          toggleRevealPassword,
          setDeleteAccountOpen,
          updateDraft,
          saveAccount,
          deleteSelectedAccount,
          createGroup,
          changeGenerator,
          copyGeneratedPassword,
          updateThemeStyle,
          run,
          setSnapshot
        }}
      />
    )
  }

  const currentGroup = snapshot.groups.find((group) => group.id === groupFilter)
  return withTheme(
    <Suspense
      fallback={
        <div className={'vault-shell vault-shell-' + mode + ' theme-' + themeStyle} data-theme-style={themeStyle}>
          <div className="vault-loading">
            <Spin size="large" />
            <span>正在加载密码库界面</span>
          </div>
        </div>
      }
    >
      <FullVault
      model={{
        themeStyle,
        snapshot,
        editorOpen,
        selectedAccount,
        refreshError,
        error,
        notice,
        busy,
        canFill,
        site,
        sortedMatchedAccounts,
        copying,
        busyFillId,
        searchInputRef,
        query,
        favoriteOnly,
        favoriteCount,
        importInputRef,
        groupFilter,
        currentGroup,
        filteredAccounts,
        accountSort,
        accountDraft,
        revealedPassword,
        revealing,
        titleInputRef,
        deleteAccountOpen,
        groupDialog,
        groupName,
        groupDelete,
        importPreview,
        importGroupId,
        sharedDialogs
      }}
      actions={{
        refresh,
        lock,
        unpair,
        setWebdavOpen,
        setSettingsOpen,
        setError,
        setNotice,
        saveCapture,
        dismissCapture,
        fill,
        copyCredential,
        setQuery,
        setFavoriteOnly,
        createAccount,
        openGenerator,
        exportBackup,
        chooseImportFile,
        setGroupFilter,
        setGroupDialog,
        setGroupName,
        setGroupDelete,
        updateAccountSort,
        emptyAccountHint,
        selectAccount,
        closeInspector,
        editSelectedAccount,
        toggleFavorite,
        toggleRevealPassword,
        setDeleteAccountOpen,
        updateDraft,
        saveAccount,
        deleteSelectedAccount,
        createGroup,
        saveGroup,
        deleteGroup,
        setImportPreview,
        commitImport,
        setImportGroupId
      }}
    />
    </Suspense>
  )
}
