import { VaultTools } from './ui/VaultTools'
import { prepareBrowserPasswordImport, parseBrowserCsvHeuristically } from '../public/preload/browser-import'
import { buildExternalAiImportPrompt, parseExternalGroupingResult } from '../public/preload/ai-import'
import { parseHeuristicAccounts } from '../public/preload/heuristic-import'
import { GroupTabs } from './ui/GroupTabs'
import { AccountList } from './ui/AccountList'
import { AccountColumnSettings, readAccountColumns, saveAccountColumns, visibleAccountColumns } from './ui/AccountColumns'
import { AccountInspector } from './ui/AccountInspector'
import { GroupSidebar } from './ui/GroupSidebar'
import React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Dropdown, Input, Modal, Select, Spin, Tag, message } from 'antd'
import {
  CloudSyncOutlined,
  DownloadOutlined,
  ExportOutlined,
  ImportOutlined,
  KeyOutlined,
  LockOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MoreOutlined,
  PlusOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  SortAscendingOutlined,
  SortDescendingOutlined,
  TagOutlined
} from '@ant-design/icons'
import AIVaultDialog from '../src/AIVaultDialog'

import { desk, blankAccount } from './ui/desktop'
import { buildGroupHierarchy, flattenGroupTree, getDescendantGroupIds, isDescendant } from './vault/groups'
import { extractTags } from './vault/tags'
import { GateShell } from './ui/GateShell'
import { Gate } from './ui/Gate'
import { Unlock } from './ui/Unlock'
import { WindowControls } from './ui/WindowControls'

import { AccountEditor } from './ui/AccountEditor'
import { ImportCsvModal } from './ui/ImportCsvModal'
import { Settings } from './ui/Settings'
import { QuickPicker } from './ui/QuickPicker'
import { TagManagerModal } from './ui/TagManagerModal'
import { BatchTagModal } from './ui/BatchTagModal'
import { GroupModal } from './ui/GroupModal'
import { GroupDeleteModal } from './ui/GroupDeleteModal'

const ACCOUNT_TEXT_COLLATOR = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

const desktopImportServices = {
  getSecureSetting: () => '',
  prepareBrowserPasswordImport,
  parseBrowserCsvHeuristically,
  parseHeuristicAccounts: ({ sourceType = 'text', fileName = '', content = '' }) =>
    parseHeuristicAccounts(content, { sourceType, fileName, localRule: true }),
  buildAiImportPrompt: buildExternalAiImportPrompt,
  parseExternalAiImportResult: parseExternalGroupingResult,
  analyzeImportWithAI: (input, onProgress) => desk.ai.analyzeImport(input, onProgress),
  checkLocalCli: ({ cliType }) => desk.ai.listModels({ apiMode: cliType === 'agy' ? 'cli_agy' : 'cli_codex', refresh: true }),
  listOpenAIModels: async () => (await desk.ai.listModels()).models,
  copyText: desk.copyText
}

export function App() {
  const [snapshot, setSnapshot] = useState({
    initialized: false,
    unlocked: false,
    connection: 'loading',
    groups: [],
    accounts: []
  })
  const [syncStatus, setSyncStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [themeStyle, setThemeStyle] = useState(() => {
    if (typeof window === 'undefined') return 'windows'
    const param = new URLSearchParams(window.location.search).get('theme')
    return ['windows', 'classic', 'extension'].includes(param) ? param : 'windows'
  })

  useEffect(() => {
    desk
      .getPreferences()
      .then((prefs) => {
        if (prefs && prefs.themeStyle) setThemeStyle(prefs.themeStyle)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
  }, [themeStyle])
  const [query, setQuery] = useState('')
  const [groupId, setGroupId] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [viewTrash, setViewTrash] = useState(false)
  const [tagFilters, setTagFilters] = useState([]) // 多标签组合过滤
  const [collapsedGroupIds, setCollapsedGroupIds] = useState(() => new Set()) // 侧边栏折叠分组
  const [dragOverGroupId, setDragOverGroupId] = useState(null) // 拖拽悬停目标
  const [isDraggingGroup, setIsDraggingGroup] = useState(false) // 是否正拖拽分组
  const [tagModal, setTagModal] = useState(false)
  const [batchTagModal, setBatchTagModal] = useState(false)
  const [groupModal, setGroupModal] = useState({
    open: false,
    mode: 'create',
    groupId: '',
    initialName: '',
    parentId: '',
    initialIcon: ''
  })
  const [groupDeleteModal, setGroupDeleteModal] = useState({ open: false, targetGroup: null })
  const [trashList, setTrashList] = useState([]) // 本地回收站
  const [editor, setEditor] = useState(null)
  const [settings, setSettings] = useState(false)
  const [tools, setTools] = useState(null)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [exportVerifyOpen, setExportVerifyOpen] = useState(false)
  const [exportVerifyPassword, setExportVerifyPassword] = useState('')
  const [exportBusy, setExportBusy] = useState(false)
  const [aiDialogOpen, setAiDialogOpen] = useState(false)
  const [aiDialogSettings, setAiDialogSettings] = useState(null)
  const [quick, setQuick] = useState(false)
  const [migration, setMigration] = useState(false)
  const [oldPassword, setOldPassword] = useState('')
  const [migrationBusy, setMigrationBusy] = useState(false)
  const [compactWindow, setCompactWindow] = useState(() => window.matchMedia('(max-width: 1000px)').matches)
  const [sidebarOverride, setSidebarCollapsed] = useState(null)
  const sidebarCollapsed = sidebarOverride ?? compactWindow
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1000px)')
    const update = (event) => {
      setCompactWindow(event.matches)
      setSidebarCollapsed(null)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const [detailOpen, setDetailOpen] = useState(false)
  const [columnPreferences, setColumnPreferences] = useState(readAccountColumns)
  const columns = useMemo(
    () => visibleAccountColumns(columnPreferences.shown, sidebarCollapsed && !detailOpen),
    [columnPreferences.shown, sidebarCollapsed, detailOpen]
  )
  useEffect(() => saveAccountColumns(columnPreferences), [columnPreferences])
  const [selectedId, setSelectedId] = useState('')
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [bulkGroup, setBulkGroup] = useState(undefined)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [sort, setSort] = useState({ field: 'lastUsedAt', direction: 'desc' })
  const [page, setPage] = useState(1)
  const [revealedPassword, setRevealedPassword] = useState('')
  const [revealing, setRevealing] = useState(false)
  const pageSize = 100
  const searchRef = useRef(null)
  const groupTabsRef = useRef(null)
  const heartbeatRef = useRef(null)
  const heartbeatBusyRef = useRef(false)
  const [tabScroll, setTabScroll] = useState({ left: false, right: false })
  const groupTabsSignature = JSON.stringify((snapshot.groups || []).map((group) => [group.id, group.name]))

  const saveTrash = async (nextList) => {
    const keep = new Set(nextList.map(item => item.trashId))
    const ids = trashList.filter(item => !keep.has(item.trashId)).map(item => item.trashId)
    if (!ids.length) return
    await desk.call('trash.purge', { ids, confirmed: true })
    setTrashList(await desk.call('trash.list'))
  }

  const refresh = useCallback(async () => {
    try {
      const statusData = await desk.status()
      setSnapshot(statusData)
      if (statusData.unlocked) {
        const [syncResult, trashResult] = await Promise.allSettled([
          desk.call('sync.status'),
          desk.call('trash.list')
        ])
        const nextSync = syncResult.status === 'fulfilled' ? syncResult.value : null
        setSyncStatus(nextSync)
        if (trashResult.status === 'fulfilled') setTrashList(trashResult.value)
        heartbeatRef.current = {
          unlocked: true,
          localRevision: statusData.localRevision ?? null
        }
      } else {
        heartbeatRef.current = { unlocked: false, localRevision: null }
        setSyncStatus(null)
        setTrashList([])
      }
    } catch (failure) {
      heartbeatRef.current = null
      setSnapshot({
        initialized: true,
        unlocked: false,
        connection: 'storage-error',
        groups: [],
        accounts: [],
        error: failure.message || '读取密码库状态失败'
      })
      message.error(failure.message || '读取密码库状态失败')
    } finally {
      setLoading(false)
    }
  }, [])

  const pollHeartbeat = useCallback(async () => {
    if (heartbeatBusyRef.current) return
    heartbeatBusyRef.current = true
    try {
      const heartbeat = await desk.heartbeat()
      const unlocked = Boolean(heartbeat?.session?.unlocked)
      const sync = heartbeat?.sync || null
      const localRevision = sync?.localRevision ?? null
      const previous = heartbeatRef.current
      heartbeatRef.current = { unlocked, localRevision }

      if (!previous || previous.unlocked !== unlocked ||
          (unlocked && previous.localRevision !== null && previous.localRevision !== localRevision)) {
        await refresh()
        return
      }
      if (!unlocked || !sync) return
      setSyncStatus(current => {
        if (!current) return current
        const changed = Object.keys(sync).some(key => !Object.is(current[key], sync[key]))
        return changed ? { ...current, ...sync } : current
      })
    } catch (_) {
      // Keep the last full snapshot visible if the lightweight status request fails.
    } finally {
      heartbeatBusyRef.current = false
    }
  }, [refresh])

  const openAiManager = async () => {
    try {
      const config = await desk.ai.getSettings()
      setAiDialogSettings(config)
      setAiDialogOpen(true)
    } catch (failure) {
      message.error(failure.message || '无法打开 AI 管理')
    }
  }

  const recoverAiVault = async () => {
    try {
      const recovered = await desk.ai.recover()
      if (recovered) message.success('已恢复上次中断的 AI 调整')
      await refresh()
    } catch (failure) {
      message.error(failure.message || 'AI 调整恢复失败，请重新解锁后重试')
    }
  }

  useEffect(() => {
    refresh()
    const timer = setInterval(() => {
      if (!document.hidden) pollHeartbeat()
    }, 5000)
    const onVisibility = () => { if (!document.hidden) pollHeartbeat() }
    const onOnline = () => desk.call('sync.wake').then(refresh).catch(() => {})
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisibility)
    const off = desk.onEvent((event) => {
      if (event === 'quick-picker') refresh().then(() => setQuick(true))
      if (event === 'locked') {
        setQuick(false)
        setAiDialogOpen(false)
        setEditor(null); setTools(null); setSettings(false)
        setTrashList([]); setRevealedPassword(''); setDetailOpen(false)
        refresh()
      }
      if (event === 'state-changed') refresh()
    })
    return () => {
      clearInterval(timer)
      off()
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh, pollHeartbeat])

  const anyModalOpen = Boolean(
    editor ||
    settings ||
    tools ||
    csvImportOpen ||
    exportVerifyOpen ||
    tagModal ||
    batchTagModal ||
    groupModal.open ||
    groupDeleteModal.open ||
    migration ||
    aiDialogOpen
  )

  useEffect(() => {
    const onKeyDown = (event) => {
      if (anyModalOpen) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape' && detailOpen) {
        setDetailOpen(false)
        setRevealedPassword('')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [detailOpen, anyModalOpen])

  useEffect(() => {
    setPage(1)
  }, [groupId, favoritesOnly, viewTrash, tagFilters, query, sort])

  useEffect(() => {
    setSelectedIds(new Set())
    if (viewTrash) setRevealedPassword('')
  }, [groupId, favoritesOnly, viewTrash])

  // 当选择不同账号时重置密码显示状态
  useEffect(() => {
    setRevealedPassword('')
  }, [selectedId])

  useEffect(() => {
    const element = groupTabsRef.current
    if (!element) return undefined
    const update = () => {
      const next = {
        left: element.scrollLeft > 2,
        right: element.scrollLeft + element.clientWidth < element.scrollWidth - 2
      }
      setTabScroll((current) => (current.left === next.left && current.right === next.right ? current : next))
    }
    update()
    element.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    Array.from(element.children).forEach((child) => observer.observe(child))
    return () => {
      element.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [groupTabsSignature, loading])

  useEffect(() => {
    const element = groupTabsRef.current
    if (!element) return undefined
    const frame = window.requestAnimationFrame(() => {
      const active = element.querySelector('.active')
      if (!active) return
      const tabRect = active.getBoundingClientRect()
      const navRect = element.getBoundingClientRect()
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      if (tabRect.left < navRect.left + 38) element.scrollBy({ left: tabRect.left - navRect.left - 42, behavior })
      else if (tabRect.right > navRect.right - 42)
        element.scrollBy({ left: tabRect.right - navRect.right + 46, behavior })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [groupId, favoritesOnly, viewTrash, groupTabsSignature, loading])

  const scrollGroupTabs = (direction) => {
    const element = groupTabsRef.current
    if (element)
      element.scrollBy({
        left: direction * Math.max(220, element.clientWidth * 0.58),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      })
  }

  // 构建分组树与扁平列表
  const { roots: groupRoots, byId: groupsById } = useMemo(() => {
    return buildGroupHierarchy(snapshot.groups || [])
  }, [snapshot.groups])

  const groupStats = useMemo(() => {
    const directCountById = new Map()
    let favoriteCount = 0
    for (const account of snapshot.accounts || []) {
      const groupKey = account.groupId || ''
      directCountById.set(groupKey, (directCountById.get(groupKey) || 0) + 1)
      if (account.favorite) favoriteCount += 1
    }

    const subtreeCountById = new Map()
    const countSubtree = (group) => {
      let count = directCountById.get(group.id) || 0
      for (const child of group.children || []) count += countSubtree(child)
      subtreeCountById.set(group.id, count)
      return count
    }
    for (const root of groupRoots) countSubtree(root)

    return { accountCount: (snapshot.accounts || []).length, favoriteCount, directCountById, subtreeCountById }
  }, [snapshot.accounts, groupRoots])

  const visibleGroupList = useMemo(() => {
    return flattenGroupTree(groupRoots, collapsedGroupIds)
  }, [groupRoots, collapsedGroupIds])

  // 用于下拉框的分组选项（带完整层级路径，如：开发 / 服务器）
  const flatGroupOptions = useMemo(() => {
    return flattenGroupTree(groupRoots, new Set()).map((g) => ({
      id: g.id,
      name: g.name,
      path: g.path || [g.name],
      parentId: g.parentId
    }))
  }, [groupRoots])

  // 提取所有标签统计（按出现频次降序）
  const allTags = useMemo(() => {
    const counts = new Map()
    ;(snapshot.accounts || []).forEach((account) => {
      extractTags(account).forEach((name) => {
        counts.set(name, (counts.get(name) || 0) + 1)
      })
    })
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
  }, [snapshot.accounts])

  // 可见账号列表（支持回收站、常用、多级分组子树、多标签交集、搜索）
  const visibleAccounts = useMemo(() => {
    const normalizedQuery = query.toLocaleLowerCase()
    if (viewTrash) {
      return trashList.filter((account) =>
        [account.title, account.username, account.link, account.remark]
          .join('\n')
          .toLocaleLowerCase()
          .includes(normalizedQuery)
      )
    }

    const descendantGroupIds = groupId ? getDescendantGroupIds(groupId, groupsById) : null

    const filtered = (snapshot.accounts || []).filter((account) => {
      if (favoritesOnly && !account.favorite) return false
      if (groupId && (!descendantGroupIds || !descendantGroupIds.has(account.groupId))) return false
      if (tagFilters.length > 0) {
        const accTags = extractTags(account)
        if (!tagFilters.every((t) => accTags.includes(t))) return false
      }
      if (query) {
        const pool = [
          account.title,
          account.username,
          account.link,
          account.cardholder,
          account.cardLast4,
          account.fullName,
          account.phone,
          account.email,
          account.remark,
          ...(account.uris || []).map((item) => item.uri),
          ...(account.groupPath || [])
        ]
          .join('\n')
          .toLocaleLowerCase()
        if (!pool.includes(normalizedQuery)) return false
      }
      return true
    })

    return filtered.sort((left, right) => {
      const a =
        sort.field === 'lastUsedAt'
          ? left.lastUsedAt || 0
          : sort.field === 'createAt'
          ? left.createAt || 0
          : left[sort.field] || ''
      const b =
        sort.field === 'lastUsedAt'
          ? right.lastUsedAt || 0
          : sort.field === 'createAt'
          ? right.createAt || 0
          : right[sort.field] || ''
      const result = sort.field === 'lastUsedAt' || sort.field === 'createAt'
        ? Number(a) - Number(b)
        : ACCOUNT_TEXT_COLLATOR.compare(String(a), String(b))
      return sort.direction === 'asc' ? result : -result
    })
  }, [snapshot.accounts, viewTrash, trashList, groupId, groupsById, favoritesOnly, tagFilters, query, sort])

  // 标签过滤辅助
  const toggleTagFilter = (tag) =>
    setTagFilters((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]))
  const removeTagFilter = (tag) => setTagFilters((cur) => cur.filter((t) => t !== tag))
  const clearTagFilters = () => setTagFilters([])

  // 分组折叠展开
  const toggleExpandGroup = (id, e) => {
    if (e) e.stopPropagation()
    setCollapsedGroupIds((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // 分组创建与编辑弹窗操作
  const openCreateGroupModal = (parentId = '') => {
    setGroupModal({ open: true, mode: 'create', groupId: '', initialName: '', parentId, initialIcon: '' })
  }

  const openEditGroupModal = (group) => {
    setGroupModal({
      open: true,
      mode: 'edit',
      groupId: group.id,
      initialName: group.name,
      parentId: group.parentId || '',
      initialIcon: group.icon || ''
    })
  }

  const handleGroupModalSubmit = async (name, parentId, icon = '') => {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('请输入分组名称')
    try {
      if (groupModal.mode === 'create') {
        await desk.call('groups.create', { name: trimmed, parentId: parentId || '', icon: icon || '' })
        message.success(`分组「${trimmed}」创建成功`)
      } else {
        const target = snapshot.groups.find((g) => g.id === groupModal.groupId)
        if (target) {
          await desk.call('groups.update', {
            id: target.id,
            name: trimmed,
            parentId: parentId || '',
            icon: icon || '',
            expectedRev: target.rev
          })
          message.success(`分组「${trimmed}」已更新`)
        }
      }
      setGroupModal({ open: false, mode: 'create', groupId: '', initialName: '', parentId: '', initialIcon: '' })
      await refresh()
    } catch (err) {
      message.error(err.message || '操作失败')
      throw err
    }
  }

  // 分组安全删除
  const triggerDeleteGroup = (group) => {
    const directAccounts = (snapshot.accounts || []).filter((a) => a.groupId === group.id)
    const childGroups = (snapshot.groups || []).filter((g) => g.parentId === group.id)

    if (!directAccounts.length && !childGroups.length) {
      Modal.confirm({
        title: `删除分组「${group.name}」？`,
        content: '确定要删除这个空分组吗？',
        okText: '确认删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: async () => {
          try {
            const current = (snapshot.groups || []).find((g) => g.id === group.id) || group
            await desk.call('groups.delete', { id: group.id, expectedRev: current.rev || group.rev })
            if (groupId === group.id) setGroupId('')
            message.success('分组已删除')
            await refresh()
          } catch (err) {
            message.error(err.message || '删除分组失败')
          }
        }
      })
      return
    }

    // 含有账号或子分组，打开智能转移弹窗
    setGroupDeleteModal({
      open: true,
      targetGroup: group
    })
  }

  const executeSmartGroupDelete = async (targetGroupIdForMove) => {
    const { targetGroup } = groupDeleteModal
    if (!targetGroup) return
    const directAccounts = (snapshot.accounts || []).filter((a) => a.groupId === targetGroup.id)
    const childGroups = (snapshot.groups || []).filter((g) => g.parentId === targetGroup.id)

    try {
      if (directAccounts.length > 0) {
        if (!targetGroupIdForMove) {
          const msg = '请选择账号转移的目标分组'
          message.warning(msg)
          throw new Error(msg)
        }
        for (const acc of directAccounts) {
          const latestAcc = (snapshot.accounts || []).find((a) => a.id === acc.id) || acc
          await desk.call('accounts.update', {
            id: acc.id,
            groupId: targetGroupIdForMove,
            expectedRev: latestAcc.rev || acc.rev
          })
        }
      }
      for (const child of childGroups) {
        const latestChild = (snapshot.groups || []).find((g) => g.id === child.id) || child
        await desk.call('groups.update', {
          id: child.id,
          name: child.name,
          parentId: '',
          expectedRev: latestChild.rev || child.rev
        })
      }
      const latestTarget = (snapshot.groups || []).find((g) => g.id === targetGroup.id) || targetGroup
      await desk.call('groups.delete', { id: targetGroup.id, expectedRev: latestTarget.rev || targetGroup.rev })
      if (groupId === targetGroup.id) setGroupId('')
      message.success(`已删除分组「${targetGroup.name}」并完成内容迁移`)
      setGroupDeleteModal({ open: false, targetGroup: null })
      await refresh()
    } catch (err) {
      if (err.message !== '请选择账号转移的目标分组') {
        message.error(err.message || '删除或迁移失败')
      }
      throw err
    }
  }

  const pageCount = Math.max(1, Math.ceil(visibleAccounts.length / pageSize))
  const activePage = Math.min(page, pageCount)
  const pageAccounts = visibleAccounts.slice((activePage - 1) * pageSize, activePage * pageSize)
  const accountsById = useMemo(
    () => new Map((viewTrash ? trashList : snapshot.accounts).map((account) => [account.id, account])),
    [viewTrash, trashList, snapshot.accounts]
  )
  const selectedAccount = accountsById.get(selectedId)
  const visibleSelectedCount = pageAccounts.filter((account) => selectedIds.has(account.id)).length
  const allVisibleSelected = pageAccounts.length > 0 && visibleSelectedCount === pageAccounts.length

  const toggleSort = (field) =>
    setSort((current) =>
      current.field === field
        ? { field, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { field, direction: 'asc' }
    )

  const toggleAccount = (id) => {
    if (selectedId === id && detailOpen && !selectedIds.has(id)) {
      setDetailOpen(false)
      setSelectedId('')
      return
    }
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleVisible = (checked) =>
    setSelectedIds((current) => {
      const next = new Set(current)
      pageAccounts.forEach((account) => (checked ? next.add(account.id) : next.delete(account.id)))
      return next
    })

  const moveSelected = async () => {
    const ids = Array.from(selectedIds)
    if (!ids.length || !bulkGroup) return
    setBulkBusy(true)
    let changed = 0
    try {
      for (const id of ids) {
        const latest = accountsById.get(id)
        const expectedRev = latest?.rev
        if (!expectedRev) {
          const full = await desk.call('accounts.get', { id, includePassword: false })
          await desk.call('accounts.update', { id, groupId: bulkGroup, expectedRev: full.rev })
        } else {
          await desk.call('accounts.update', { id, groupId: bulkGroup, expectedRev })
        }
        changed += 1
      }
      setSelectedIds(new Set())
      message.success(`已将 ${changed} 个账号移入所选分组`)
      await refresh()
    } catch (failure) {
      message.error(`已处理 ${changed} 个账号；其余未完成：${failure.message || '更新失败'}`)
      await refresh()
    } finally {
      setBulkBusy(false)
    }
  }

  const sortButton = (field, label) => (
    <button
      className={'sort-heading' + (sort.field === field ? ' active' : '')}
      onClick={() => toggleSort(field)}
      aria-label={`按${label}${sort.field === field && sort.direction === 'asc' ? '降序' : '升序'}排序`}
    >
      <span>{label}</span>
      <span className="sort-indicator">
        {sort.field === field ? (
          sort.direction === 'desc' ? (
            <SortDescendingOutlined />
          ) : (
            <SortAscendingOutlined />
          )
        ) : (
          <span className="sort-both">⇅</span>
        )}
      </span>
    </button>
  )

  const formatDate = (value) =>
    value
      ? new Date(value)
          .toLocaleString('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
          })
          .replaceAll('/', '-')
      : '—'

  // 解密并显示明文密码
  const toggleRevealPassword = async () => {
    if (revealedPassword) {
      setRevealedPassword('')
      return
    }
    if (!selectedAccount) return
    setRevealing(true)
    try {
      const full = await desk.call('accounts.get', { id: selectedAccount.id, includePassword: true })
      setRevealedPassword(full.password || '(空密码)')
    } catch (failure) {
      message.error(failure.message || '解密密码失败')
    } finally {
      setRevealing(false)
    }
  }

  if (loading) {
    return (
      <GateShell themeStyle={themeStyle}>
        <div className="loading-screen">
          <Spin size="large" />
          <span>正在开启墨匣 · 密码管理器</span>
        </div>
      </GateShell>
    )
  }
  if (snapshot.connection === 'storage-error') {
    return (
      <GateShell themeStyle={themeStyle}>
        <section className="gate-panel">
          <div className="gate-mark">
            <SafetyCertificateOutlined />
          </div>
          <h1>无法读取本机密码库</h1>
          <Alert type="error" showIcon message={snapshot.error} />
          <p className="gate-lead">原密码库文件未修改，请核对当前 Windows 用户和系统安全存储。</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
            <Button type="primary" block onClick={refresh}>
              重新检查
            </Button>
            <Button
              danger
              block
              onClick={() => {
                Modal.confirm({
                  title: '重设本机密码库缓存？',
                  content: '当前本机文件已损坏或无法由 Windows 安全存储解密。重设会将原文件备份，允许您重新连接 WebDAV 同步或从备份恢复。',
                  okText: '备份并重设',
                  okButtonProps: { danger: true },
                  cancelText: '取消',
                  onOk: async () => {
                    try {
                      await desk.resetVault()
                      await refresh()
                    } catch (e) {
                      message.error(e.message || '重设失败')
                    }
                  }
                })
              }}
            >
              备份并重设本机缓存
            </Button>
            <Alert type="info" message="原密码库文件保持不变。若您拥有 WebDAV 云端同步或本地加密备份，可重设后重新连接恢复。" />
          </div>
        </section>
      </GateShell>
    )
  }
  if (!snapshot.initialized) return <Gate refresh={refresh} themeStyle={themeStyle} />
  if (!snapshot.unlocked) return <Unlock refresh={refresh} themeStyle={themeStyle} />

  const newAccount = () => setEditor(blankAccount(groupId || snapshot.groups[0]?.id || ''))

  // 删除账号（软删除移入回收站）
  const removeAccount = (account) =>
    Modal.confirm({
      title: '删除这个账号？',
      content: `“${account.title}”将完整加密存入本机回收站。恢复前若原分组已删除，需要重新选择分组。`,
      okText: '移入回收站',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await desk.call('accounts.delete', { id: account.id, expectedRev: account.rev })
        setSelectedIds((current) => {
          const next = new Set(current)
          next.delete(account.id)
          return next
        })
        if (selectedId === account.id) {
          setSelectedId('')
          setDetailOpen(false)
        }
        message.success('已移入回收站')
        await refresh()
      }
    })

  // 从回收站恢复
  const restoreFromTrash = async (item) => {
    try {
      const groupId = snapshot.groups.some(group => group.id === item.groupId) ? item.groupId : undefined
      const restore = async (targetGroup) => {
        await desk.call('trash.restore', { trashId: item.trashId, groupId: targetGroup })
        message.success(`已恢复“${item.title}”`)
        await refresh()
      }
      if (!groupId) {
        let target = snapshot.groups[0]?.id
        Modal.confirm({
          title: '选择恢复分组',
          content: <Select defaultValue={target} style={{ width: '100%' }} options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} onChange={value => { target = value }} />,
          onOk: () => restore(target)
        })
        return
      }
      await restore(groupId)
    } catch (failure) {
      message.error(failure.message || '恢复失败')
    }
  }

  // 彻底清空回收站
  const clearTrashPermanently = () =>
    Modal.confirm({
      title: '清空回收站？',
      content: '清空后，回收站内的记录将无法恢复。',
      okText: '彻底清空',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await saveTrash([])
        message.success('回收站已清空')
      }
    })

  const importFromUtools = async () => {
    if (!oldPassword) return
    setMigrationBusy(true)
    try {
      const result = await desk.importUtools(oldPassword)
      if (!result.canceled) {
        message.success(`已迁移 ${result.imported} 个账号`)
        setMigration(false)
        await refresh()
      }
    } catch (failure) {
      message.error(failure.message || '迁移失败')
    } finally {
      setOldPassword('')
      setMigrationBusy(false)
    }
  }

  const restoreEncrypted = async () => {
    try {
      const result = await desk.importEncrypted()
      if (!result.canceled) {
        message.success('加密备份已恢复')
        await refresh()
      }
    } catch (failure) {
      message.error(failure.message || '导入失败')
    }
  }

  const exportEncrypted = () => {
    setExportVerifyPassword('')
    setExportVerifyOpen(true)
  }

  const confirmExportEncrypted = async () => {
    const secret = exportVerifyPassword
    if (!secret) {
      message.warning('请输入主密码以验证身份')
      return
    }
    setExportBusy(true)
    setExportVerifyPassword('')
    try {
      const result = await desk.exportEncrypted(secret)
      setExportVerifyOpen(false)
      if (!result?.canceled) message.success('加密备份已导出')
    } catch (failure) {
      message.error(failure.message || '导出失败')
    } finally {
      setExportBusy(false)
    }
  }

  const openEditorFor = async (account) => {
    try {
      setEditor(await desk.call('accounts.get', { id: account.id }))
    } catch (failure) {
      message.error(failure.message || '无法读取账号')
    }
  }

  const toggleFavorite = async (account) => {
    try {
      await desk.call('accounts.update', { id: account.id, favorite: !account.favorite, expectedRev: account.rev })
      await refresh()
    } catch (failure) {
      message.error(failure.message || '常用状态未能更新')
    }
  }

  const moveAccount = async (nextGroupId) => {
    if (!selectedAccount) return
    try {
      await desk.call('accounts.update', {
        id: selectedAccount.id,
        groupId: nextGroupId,
        expectedRev: selectedAccount.rev
      })
      await refresh()
    } catch (failure) {
      message.error(failure.message || '分组未能更新')
    }
  }

  // 复制密码并给出优雅反馈
  const handleCopyPassword = async (account, e) => {
    if (e) e.stopPropagation()
    try {
      await desk.copyAccountField(account.id, 'password')
      message.success('密码已复制，30 秒后清理剪贴板')
    } catch (failure) {
      message.error(failure.message || '复制失败')
    }
  }

  // 复制用户名
  const handleCopyUsername = async (account, e) => {
    if (e) e.stopPropagation()
    try {
      await desk.copyAccountField(account.id, 'username')
      message.success('用户名已复制')
    } catch (failure) {
      message.error(failure.message || '复制失败')
    }
  }

  // 打开外部链接
  const handleOpenLink = (link, e) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    if (!link) return
    desk.openExternal(link).catch((failure) => message.error(failure.message))
  }

  return (
    <div
      className={
        'desktop-shell' +
        (sidebarCollapsed ? ' ledger-mode' : '') +
        (detailOpen ? ' detail-open' : '')
      }
    >
      {/* 顶部标题栏 */}
      <header className={'app-titlebar' + (sidebarCollapsed ? ' rail-titlebar' : '')}>
        <div className="titlebar-brand">
          {sidebarCollapsed ? (
            <Button
              type="text"
              className="sidebar-toggle hamburger-toggle"
              icon={<MenuUnfoldOutlined />}
              aria-label="展开分组侧栏"
              title="展开分组侧栏"
              onClick={() => setSidebarCollapsed(false)}
            />
          ) : (
            <div className="brand-seal" title="墨匣 密码管理器">
              <span>墨</span>
            </div>
          )}
          <b className="brand-name">墨匣</b>
          <span className="brand-sub-title">密码管理器</span>
          {!sidebarCollapsed && (
            <Button
              type="text"
              className="sidebar-toggle expanded-toggle"
              icon={<MenuFoldOutlined />}
              aria-label="收起分组侧栏"
              title="收起分组侧栏"
              onClick={() => setSidebarCollapsed(true)}
            />
          )}
        </div>
        <WindowControls />
      </header>

      <div className="app-body">
        {/* 左侧边栏导航 */}
        <GroupSidebar
          model={{
            sidebarCollapsed,
            isDraggingGroup,
            dragOverGroupId,
            snapshot,
            groupStats,
            groupId,
            favoritesOnly,
            viewTrash,
            tagFilters,
            visibleGroupList,
            groupsById,
            collapsedGroupIds,
            trashList,
            allTags
          }}
          actions={{
            openCreateGroupModal,
            setDragOverGroupId,
            setIsDraggingGroup,
            refresh,
            setFavoritesOnly,
            setGroupId,
            setViewTrash,
            setTagFilters,
            openEditGroupModal,
            triggerDeleteGroup,
            setSelectedIds,
            toggleExpandGroup,
            setTagModal,
            setSettings
          }}
        />

        {/* 主工作区 */}
        <main className="workspace">
          {/* 顶部搜索与操作栏 */}
          <header className="toolbar">
            <Input
              ref={searchRef}
              aria-label="搜索密码库"
              className="search-field"
              prefix={<SearchOutlined className="search-icon" />}
              suffix={<kbd className="search-kbd">Ctrl + K</kbd>}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索账户、网站、用户名或备注 （Ctrl + K）"
              allowClear
            />

            <div className="toolbar-actions">
              <Button className="btn-import-csv" aria-label="导入 CSV" title="导入 CSV" icon={<ImportOutlined />} onClick={() => setCsvImportOpen(true)}>
                导入 CSV
              </Button>
              <Button type="primary" className="btn-add-account" aria-label="添加条目" title="添加条目" icon={<PlusOutlined />} onClick={newAccount}>
                添加条目
              </Button>

              <Button className="btn-export" aria-label="导出" title="导出" icon={<ExportOutlined />} onClick={exportEncrypted}>
                导出
              </Button>

              <AccountColumnSettings
                columns={columns}
                onToggle={(id, shown) => setColumnPreferences(value => ({ ...value, shown: { ...value.shown, [id]: shown } }))}
                onReset={() => setColumnPreferences({ shown: {}, widths: {} })}
              />

              <Dropdown
                menu={{
                  items: [
                    { key: 'generate', icon: <KeyOutlined />, label: '生成密码' },
                    { key: 'health', icon: <SafetyCertificateOutlined />, label: '密码健康检查' },
                    { key: 'tags', icon: <TagOutlined />, label: '标签管理' },
                    { key: 'ai', icon: <RobotOutlined />, label: 'AI 管理' },
                    { key: 'migration', icon: <ImportOutlined />, label: '从 uTools 迁移' },
                    { key: 'restore', icon: <DownloadOutlined />, label: '恢复加密备份' },
                    { key: 'sync', icon: <CloudSyncOutlined />, label: '同步设置' },
                    { key: 'settings', icon: <SettingOutlined />, label: '偏好设置' },
                    { type: 'divider' },
                    { key: 'lock', icon: <LockOutlined />, label: '锁定密码库' }
                  ],
                  onClick: ({ key }) => {
                    if (key === 'lock') desk.lock().then(refresh)
                    else if (key === 'generate' || key === 'health') setTools({ mode: key })
                    else if (key === 'tags') setTagModal(true)
                    else if (key === 'ai') openAiManager()
                    else if (key === 'migration') setMigration(true)
                    else if (key === 'restore') restoreEncrypted()
                    else if (key === 'sync') setSettings({ tab: 'sync' })
                    else setSettings({ tab: 'general' })
                  }
                }}
                trigger={['click']}
              >
                <Button
                  type="text"
                  className="more-button"
                  aria-label="更多操作"
                  title="更多操作"
                  icon={<MoreOutlined />}
                />
              </Dropdown>
            </div>
          </header>

          {/* 分组横向 Tab 栏 */}
          <GroupTabs
            model={{
              tabScroll,
              groupTabsRef,
              groupId,
              favoritesOnly,
              viewTrash,
              tagFilters,
              groupStats,
              groupRoots,
              groupsById
            }}
            actions={{ setFavoritesOnly, setGroupId, setViewTrash, setTagFilters, scrollGroupTabs }}
          />

          {/* 数据表格区域 */}
          <section className="content-area">
            <div className={'register-layout' + (detailOpen ? ' with-inspector' : '')}>
              <div className="register-main">
                {/* 批量操作条 */}
                {selectedIds.size > 0 && !viewTrash && (
                  <div className="bulk-strip">
                    <span>
                      已选 <b>{selectedIds.size}</b> 条账户
                    </span>
                    <Select
                      value={bulkGroup}
                      onChange={setBulkGroup}
                      placeholder="移动到分组"
                      options={flatGroupOptions.map((group) => ({
                        value: group.id,
                        label: (group.path || [group.name]).join(' / ')
                      }))}
                    />
                    <Button
                      type="primary"
                      disabled={!bulkGroup || !snapshot.groups.length}
                      loading={bulkBusy}
                      onClick={moveSelected}
                    >
                      移动所选
                    </Button>
                    <Button icon={<TagOutlined />} onClick={() => setBatchTagModal(true)}>
                      批量打标签
                    </Button>
                    <Button type="text" onClick={() => setSelectedIds(new Set())}>
                      清除选择
                    </Button>
                  </div>
                )}

                {/* 回收站提示条 */}
                {viewTrash && (
                  <div className="trash-strip">
                    <span>
                      回收站中共有 <b>{trashList.length}</b> 条记录
                    </span>
                    <Button danger size="small" disabled={!trashList.length} onClick={clearTrashPermanently}>
                      彻底清空回收站
                    </Button>
                    <Button size="small" onClick={() => setViewTrash(false)}>
                      退出回收站
                    </Button>
                  </div>
                )}

                {/* 多标签过滤提示条 */}
                {tagFilters.length > 0 && (
                  <div className="tag-filter-strip">
                    <span>当前按标签过滤：</span>
                    <div className="tag-filter-chips">
                      {tagFilters.map((tag) => (
                        <Tag key={tag} closable color="volcano" onClose={() => removeTagFilter(tag)}>
                          #{tag}
                        </Tag>
                      ))}
                    </div>
                    <Button size="small" type="link" onClick={clearTagFilters}>
                      清除所有标签过滤
                    </Button>
                  </div>
                )}

                <AccountList
                  columns={columns}
                  widths={columnPreferences.widths}
                  onResize={(id, width) => setColumnPreferences(value => ({ ...value, widths: { ...value.widths, [id]: width } }))}
                  sortButton={sortButton}
                  selection={
                    <Checkbox
                      checked={allVisibleSelected}
                      indeterminate={visibleSelectedCount > 0 && !allVisibleSelected}
                      onChange={(event) => toggleVisible(event.target.checked)}
                      aria-label="选择当前页全部账号"
                    />
                  }
                  model={{
                    pageAccounts,
                    viewTrash,
                    detailOpen,
                    snapshot,
                    trashList,
                    visibleAccounts,
                    query,
                    favoritesOnly,
                    tagFilters,
                    pageSize,
                    activePage,
                    pageCount,
                    selectedId,
                    selectedIds
                  }}
                  actions={{
                    setSelectedId,
                    setDetailOpen,
                    toggleAccount,
                    toggleTagFilter,
                    handleOpenLink,
                    formatDate,
                    restoreFromTrash,
                    saveTrash,
                    handleCopyPassword,
                    handleCopyUsername,
                    openHistory: account => setTools({ mode: 'history', account }),
                    toggleFavorite,
                    openEditorFor,
                    removeAccount,
                    newAccount,
                    setPage
                  }}
                />
              </div>

              {/* 右侧抽屉 / 详情面板（高保真还原原型图 2） */}
              {detailOpen && !viewTrash && (
                <AccountInspector
                  model={{
                    snapshot,
                    revealedPassword,
                    revealing,
                    flatGroupOptions,
                    selectedAccount
                  }}
                  actions={{
                    openHistory: account => setTools({ mode: 'history', account }),
                    toggleFavorite,
                    openEditorFor,
                    removeAccount,
                    setDetailOpen,
                    setRevealedPassword,
                    handleCopyUsername,
                    toggleRevealPassword,
                    handleCopyPassword,
                    handleOpenLink,
                    moveAccount,
                    toggleTagFilter,
                    formatDate
                  }}
                />
              )}
            </div>

            {/* 底部状态栏 */}
            <footer className="workspace-foot">
              <span>共 {visibleAccounts.length} 个账户</span>
              <div className="footer-status">
                <span className="security-status">
                  <SafetyCertificateOutlined /> 已解锁
                </span>
                <span
                  className="sync-status-indicator"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSettings({ tab: 'sync' })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSettings({ tab: 'sync' })
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <i className={'sync-dot' + (syncStatus?.enabled ? ' online' : '')} />
                  待上传 {syncStatus?.pending || 0} · 冲突 {syncStatus?.conflicts || 0} · 上次同步：
                  {syncStatus?.lastSuccess
                    ? formatDate(syncStatus.lastSuccess)
                    : syncStatus?.enabled
                    ? '尚未成功同步'
                    : '未启用'}
                </span>
              </div>
            </footer>
          </section>
        </main>
      </div>

      {/* 弹窗与抽屉 */}
      {tools && (
        <VaultTools
          {...tools}
          onClose={() => setTools(null)}
          onLocateAccount={(accountId) => {
            setSelectedId(accountId)
            setDetailOpen(true)
            setTools(null)
          }}
        />
      )}
      {editor && (
        <AccountEditor
          value={editor}
          groups={flatGroupOptions}
          allVaultTags={allTags}
          onClose={() => setEditor(null)}
          onSaved={async (saved, isCreate) => {
            await refresh()
            if (isCreate && saved?.id) {
              setQuery('')
              setFavoritesOnly(false)
              setTagFilters([])
              setViewTrash(false)
              if (groupId && saved.groupId && saved.groupId !== groupId) setGroupId(saved.groupId)
              setSelectedId(saved.id)
              setDetailOpen(true)
            }
          }}
        />
      )}
      {csvImportOpen && (
        <ImportCsvModal
          groups={flatGroupOptions}
          defaultGroupId={groupId}
          onClose={() => setCsvImportOpen(false)}
          onImported={refresh}
        />
      )}
      {exportVerifyOpen && (
        <Modal
          open
          centered
          width={420}
          title="验证主密码以导出加密备份"
          okText="验证并导出"
          cancelText="取消"
          confirmLoading={exportBusy}
          okButtonProps={{ disabled: !exportVerifyPassword }}
          onCancel={() => {
            if (!exportBusy) {
              setExportVerifyOpen(false)
              setExportVerifyPassword('')
            }
          }}
          onOk={confirmExportEncrypted}
        >
          <p className="migration-copy">导出加密备份属于敏感操作，请重新验证您的密码库主密码：</p>
          <Input.Password
            autoFocus
            autoComplete="current-password"
            value={exportVerifyPassword}
            onChange={(event) => setExportVerifyPassword(event.target.value)}
            onPressEnter={confirmExportEncrypted}
            placeholder="请输入密码库主密码"
          />
        </Modal>
      )}
      {settings && (
        <Settings
          snapshot={snapshot}
          initialTab={typeof settings === 'object' && settings?.tab ? settings.tab : 'general'}
          onClose={() => setSettings(false)}
          refresh={refresh}
          onThemeChange={setThemeStyle}
        />
      )}
      {aiDialogOpen && aiDialogSettings && (
        <AIVaultDialog
          open={aiDialogOpen}
          desktopAi
          aiSettings={aiDialogSettings}
          aiService={desk.ai}
          importServices={desktopImportServices}
          groups={snapshot.groups}
          groupId={groupId}
          accountIds={[...selectedIds]}
          existingAccounts={snapshot.accounts}
          groupPaths={flatGroupOptions.map((g) => (g.path || [g.name]).join(' / '))}
          classifyBrowserImport={async (accounts) => {
            const { token } = await desk.call('imports.begin')
            return desk.call('imports.classifyBrowserDraft', {
              token,
              accounts: accounts.map(({ link, username, password }) => ({ link, username, password }))
            })
          }}
          onImport={async (draft) => {
            const { token } = await desk.call('imports.begin')
            await desk.call('imports.commitDraft', { token, draft })
            await refresh()
          }}
          onClose={() => setAiDialogOpen(false)}
          onApplied={refresh}
          onRecoveryRequired={recoverAiVault}
          onOpenSettings={() => setSettings({ tab: 'ai' })}
        />
      )}
      {quick && <QuickPicker accounts={snapshot.accounts} onClose={() => setQuick(false)} />}
      <TagManagerModal
        open={tagModal}
        onClose={() => setTagModal(false)}
        tags={allTags}
        accounts={snapshot.accounts}
        onSelectTag={(tag) => toggleTagFilter(tag)}
        onRefresh={refresh}
      />
      <BatchTagModal
        open={batchTagModal}
        onClose={() => setBatchTagModal(false)}
        selectedIds={selectedIds}
        accounts={snapshot.accounts}
        allVaultTags={allTags}
        onRefresh={refresh}
      />
      <GroupModal
        open={groupModal.open}
        mode={groupModal.mode}
        initialName={groupModal.initialName}
        parentId={groupModal.parentId}
        initialIcon={groupModal.initialIcon}
        eligibleParents={flatGroupOptions.filter(
          (g) => g.id !== groupModal.groupId && !isDescendant(g.id, groupModal.groupId, groupsById)
        )}
        onClose={() =>
          setGroupModal({ open: false, mode: 'create', groupId: '', initialName: '', parentId: '', initialIcon: '' })
        }
        onSubmit={handleGroupModalSubmit}
      />
      <GroupDeleteModal
        open={groupDeleteModal.open}
        targetGroup={groupDeleteModal.targetGroup}
        directAccountCount={
          groupDeleteModal.targetGroup
            ? (snapshot.accounts || []).filter((a) => a.groupId === groupDeleteModal.targetGroup.id).length
            : 0
        }
        eligibleTargets={flatGroupOptions.filter(
          (g) =>
            g.id !== groupDeleteModal.targetGroup?.id &&
            !isDescendant(g.id, groupDeleteModal.targetGroup?.id, groupsById)
        )}
        onClose={() => setGroupDeleteModal({ open: false, targetGroup: null })}
        onConfirm={executeSmartGroupDelete}
      />
      <Modal
        open={migration}
        title="从 uTools 密码管理器迁移"
        okText="选择加密备份"
        cancelText="取消"
        confirmLoading={migrationBusy}
        onCancel={() => {
          setMigration(false)
          setOldPassword('')
        }}
        onOk={importFromUtools}
      >
        <p>
          选择 uTools 加密备份并输入原开门密码；源文件不会被修改。
        </p>
        <label className="field-label">原 uTools 开门密码</label>
        <Input.Password
          autoComplete="current-password"
          value={oldPassword}
          onChange={(event) => setOldPassword(event.target.value)}
        />
      </Modal>
    </div>
  )
}
