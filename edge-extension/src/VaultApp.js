import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  ConfigProvider,
  Dropdown,
  Empty,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Spin,
  Tooltip
} from 'antd'
import { theme as antdTheme } from 'antd'
import {
  AppstoreOutlined,
  CopyOutlined,
  ArrowLeftOutlined,
  DownOutlined,
  MoreOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  EditOutlined,
  ExportOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  KeyOutlined,
  LockOutlined,
  LoginOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  StarFilled,
  StarOutlined,
  UploadOutlined
} from '@ant-design/icons'
import { CloudSyncOutlined } from '@ant-design/icons'
import WebdavDialog from './WebdavDialog'
import AutofillSettings from './AutofillSettings'
import { AccountMark } from './service-icons'
import { DEFAULT_PREFERENCES, THEME_STYLES } from './preferences'
import { callVault, copyAccountField, generatePassword, sendUiMessage } from './ui-api'

const emptyAccount = (groupId = '') => ({
  id: '',
  rev: '',
  groupId,
  title: '',
  username: '',
  password: '',
  link: '',
  remark: ''
})

const ACCOUNT_SORT_STORAGE_KEY = 'vault.accountSort'

const EDGE_THEME_TOKENS = {
  extension: {
    light: { colorPrimary: '#2563eb', colorBgBase: '#f8fafc', colorBgContainer: '#ffffff', colorBgElevated: '#ffffff', colorText: '#0f172a', colorTextSecondary: '#475569', colorBorder: '#cbd5e1', borderRadius: 8 },
    dark: { colorPrimary: '#60a5fa', colorBgBase: '#0f172a', colorBgContainer: '#111827', colorBgElevated: '#1e293b', colorText: '#e2e8f0', colorTextSecondary: '#94a3b8', colorBorder: '#334155', borderRadius: 8 }
  },
  windows: {
    light: { colorPrimary: '#9e3a34', colorBgBase: '#f3ede1', colorBgContainer: '#faf7ef', colorBgElevated: '#faf7ef', colorText: '#23201a', colorTextSecondary: '#625b50', colorBorder: '#dfd6c4', borderRadius: 3 }
  },
  classic: {
    light: { colorPrimary: '#1890ff', colorBgBase: '#f6f7f9', colorBgContainer: '#ffffff', colorBgElevated: '#ffffff', colorText: '#262626', colorTextSecondary: '#595959', colorBorder: '#d9d9d9', borderRadius: 6 }
  }
}

const ACCOUNT_SORT_OPTIONS = [
  { value: 'default', label: '默认顺序' },
  { value: 'title', label: '按标题' },
  { value: 'recent', label: '按最近使用' },
  { value: 'favorite', label: '收藏优先' },
  { value: 'group', label: '按分组' }
]

const compareText = (left, right) => String(left || '').localeCompare(String(right || ''), 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })

const sortAccountList = (accounts, mode) => {
  const list = Array.isArray(accounts) ? accounts.slice() : []
  if (mode === 'title') return list.sort((left, right) => compareText(left.title, right.title))
  if (mode === 'recent') {
    return list.sort((left, right) => {
      const leftTime = Number(left.lastUsedAt || left.updateAt || left.createAt || 0)
      const rightTime = Number(right.lastUsedAt || right.updateAt || right.createAt || 0)
      if (leftTime === rightTime) return compareText(left.title, right.title)
      return rightTime - leftTime
    })
  }
  if (mode === 'favorite') {
    return list.sort((left, right) => {
      if (Boolean(left.favorite) !== Boolean(right.favorite)) return left.favorite ? -1 : 1
      return compareText(left.title, right.title)
    })
  }
  if (mode === 'group') {
    return list.sort((left, right) => {
      const groupCompare = compareText((left.groupPath || []).join(' / '), (right.groupPath || []).join(' / '))
      if (groupCompare !== 0) return groupCompare
      return compareText(left.title, right.title)
    })
  }
  return list
}

const StatusBadge = ({ connection, independent }) => {
  const text = {
    unpaired: '未配对',
    offline: 'uTools 离线',
    locked: '已锁定',
    unlocked: independent ? '已解锁' : '已连接'
  }[connection] || '连接中'
  return (
    <span className={'vault-status vault-status-' + connection}>
      <span className='vault-status-dot' />
      <span className='vault-status-text'>{text}</span>
    </span>
  )
}

const ShellHeader = ({ snapshot, onRefresh, onLock, onUnpair, onWebdav, onSettings, compact }) => (
  <header className='vault-header'>
    <div className='vault-brand'>
      <div className='brand-seal' title='墨匣 密码管理器'>
        <span>墨</span>
      </div>
      <div className='vault-brand-text'>
        <div className='vault-brand-title'>
          <strong className='brand-name'>墨匣</strong>
          <span className='brand-sub-title'>密码管理器</span>
        </div>
        {!compact && (
          <span className='vault-mode-caption'>
            {snapshot.vaultMode === 'standalone' ? 'WebDAV 独立密码库' : 'uTools 本地密码库'}
          </span>
        )}
      </div>
    </div>
    <div className='vault-header-actions'>
      <StatusBadge connection={snapshot.connection} independent={snapshot.vaultMode === 'standalone'} />
      <Tooltip title='自动填充设置'><Button aria-label='自动填充设置' icon={<SettingOutlined />} onClick={onSettings} /></Tooltip>
      <Tooltip title='WebDAV 同步'><Button aria-label='WebDAV 同步' icon={<CloudSyncOutlined />} onClick={onWebdav} /></Tooltip>
      <Tooltip title='刷新'>
        <Button aria-label='刷新' icon={<ReloadOutlined />} onClick={onRefresh} />
      </Tooltip>
      {snapshot.connection === 'unlocked' && (
        <Tooltip title='锁定密码库'>
          <Button aria-label='锁定密码库' icon={<LockOutlined />} onClick={onLock} />
        </Tooltip>
      )}
      {!compact && snapshot.vaultMode !== 'standalone' && snapshot.connection !== 'unpaired' && (
        <Tooltip title='断开当前扩展'>
          <Button aria-label='断开当前扩展' danger icon={<DisconnectOutlined />} onClick={onUnpair} />
        </Tooltip>
      )}
    </div>
  </header>
)

const PairPanel = ({ onPaired, busy, error }) => {
  const [code, setCode] = useState('')
  const submit = async event => {
    event.preventDefault()
    if (code.trim()) await onPaired(code.trim())
  }
  return (
    <form className='vault-gate' onSubmit={submit}>
      <div className='vault-gate-icon'><SettingOutlined /></div>
      <h1>连接 uTools 密码库</h1>
      <p>在 uTools 密码管理器的设置页生成配对信息，然后粘贴到这里。</p>
      <label htmlFor='pair-code'>配对信息</label>
      <Input.Password
        id='pair-code'
        value={code}
        onChange={event => setCode(event.target.value)}
        placeholder='utpm1:端口:密钥'
        autoComplete='off'
        visibilityToggle
      />
      {error && <Alert type='error' showIcon message={error} />}
      <Button htmlType='submit' type='primary' loading={busy} disabled={!code.trim()} block>完成配对</Button>
      <div className='vault-gate-note'>配对密钥只保存在当前 Edge 配置和 uTools 加密存储中。</div>
    </form>
  )
}

const UnlockPanel = ({ onUnlock, onRetry, busy, error, offline, independent }) => {
  const [password, setPassword] = useState('')
  useEffect(() => {
    if (offline) setPassword('')
  }, [offline])
  const submit = async event => {
    event.preventDefault()
    if (!offline && password) {
      const submitted = password
      setPassword('')
      await onUnlock(submitted)
    }
  }
  return (
    <form className='vault-gate' onSubmit={submit}>
      <div className='vault-gate-icon'><KeyOutlined /></div>
      <h1>{offline ? '无法连接 uTools' : '解锁密码库'}</h1>
      <p>{offline ? '请先在 uTools 中打开一次密码管理插件，并保持它在后台运行。' : independent ? '解锁本地加密密码库即可使用，无需 uTools。5 分钟无操作或浏览器重启时自动锁定。' : '解锁状态仅保存在 uTools 进程内存中，5 分钟无操作后自动锁定。'}</p>
      {!offline && (
        <>
          <label htmlFor='vault-password'>开门密码</label>
          <Input.Password
            id='vault-password'
            value={password}
            onChange={event => setPassword(event.target.value)}
            placeholder={independent ? '输入独立密码库主密码' : '输入 uTools 开门密码'}
            autoComplete='current-password'
            autoFocus
            visibilityToggle
          />
        </>
      )}
      {error && <Alert type='error' showIcon message={error} />}
      {!offline && <Button htmlType='submit' type='primary' loading={busy} disabled={!password} block>解锁</Button>}
      {offline && <Button type='primary' icon={<ReloadOutlined />} onClick={onRetry} block>重新连接</Button>}
    </form>
  )
}

const PendingCapture = ({ snapshot, onSave, onDismiss, busy }) => {
  const pending = snapshot.pending
  const [groupId, setGroupId] = useState('')
  useEffect(() => {
    if (pending && pending.mode === 'create') {
      setGroupId(current => snapshot.groups.some(group => group.id === current) ? current : snapshot.groups[0]?.id || '')
    }
  }, [pending?.captureId, pending?.mode, snapshot.groups])
  if (!pending) return null
  return (
    <section className='capture-card' aria-label='待保存登录信息'>
      <div className='capture-card-head'>
        <SafetyCertificateOutlined />
        <div>
          <strong>{pending.mode === 'update' ? '更新已保存的密码？' : '保存新的登录信息？'}</strong>
          <span>{pending.title || pending.url}</span>
        </div>
      </div>
      <div className='capture-card-user'>{pending.username || '未识别用户名'}</div>
      {pending.mode === 'create' && (
        <Select
          aria-label='保存到分组'
          value={groupId || undefined}
          onChange={setGroupId}
          placeholder='选择保存分组'
          options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))}
        />
      )}
      {pending.mode === 'create' && snapshot.groups.length === 0 && <div className='capture-card-guidance'>请先在密码库侧边栏新建分组，再确认保存。</div>}
      <div className='capture-card-actions'>
        <Button disabled={busy} onClick={onDismiss}>忽略</Button>
        <Button type='primary' loading={busy} disabled={busy || (pending.mode === 'create' && !groupId)} onClick={() => onSave(groupId)}>
          {pending.mode === 'update' ? '确认更新' : '确认保存'}
        </Button>
      </div>
    </section>
  )
}

const AccountMatchList = ({ accounts, onFill, onCopy, busyId, copying, canFill, searching, allAccounts = false }) => (
  <div className='match-list'>
    {accounts.length === 0
      ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={searching ? '没有找到账号，试试其他关键词' : allAccounts ? '密码库暂无账号，可在侧边栏新增或导入' : '当前网站没有匹配账号，可搜索密码库'} />
      : accounts.map(account => (
        <div className='match-item' key={account.id}>
          <div className='match-item-head'>
            <AccountMark account={account} />
            <div className='match-item-content'>
              <strong title={account.title}>
                {account.favorite && <StarFilled className='match-item-favorite' aria-label='已收藏' />}
                {account.title || '未命名账号'}
              </strong>
              <span title={account.username}>{account.username || '未填写用户名'}</span>
              <span className='match-item-meta' title={account.link}>{account.link || (account.groupPath || []).join(' / ') || '未设置登录地址'}</span>
            </div>
          </div>
          <div className='match-item-actions'>
            <Button
              type='primary'
              icon={<LoginOutlined />}
              loading={busyId === account.id}
              disabled={!canFill || Boolean(copying) || Boolean(busyId && busyId !== account.id)}
              onClick={() => onFill(account)}
            >填充</Button>
            <Button icon={<CopyOutlined />} aria-label={`复制用户名：${account.title || '未命名账号'}`} disabled={!account.username || Boolean(busyId) || Boolean(copying)} onClick={() => onCopy(account, 'username')}>用户名</Button>
            <Button icon={<KeyOutlined />} aria-label={`复制密码：${account.title || '未命名账号'}`} loading={copying === account.id + ':password'} disabled={Boolean(busyId) || Boolean(copying && copying !== account.id + ':password')} onClick={() => onCopy(account, 'password')}>密码</Button>
          </div>
        </div>
      ))}
  </div>
)

export default function VaultApp ({ mode, initialThemeStyle = 'extension' }) {
  const compact = mode === 'popup'
  const startupThemeStyle = THEME_STYLES.includes(initialThemeStyle) ? initialThemeStyle : 'extension'
  const [snapshot, setSnapshot] = useState({ connection: 'loading', groups: [], accounts: [], matchedAccounts: [], tab: null, pending: null, preferences: { themeStyle: startupThemeStyle } })
  const [busy, setBusy] = useState(false)
  const [busyFillId, setBusyFillId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [query, setQuery] = useState('')
  const [popupScope, setPopupScope] = useState('site')
  const [copying, setCopying] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [accountSort, setAccountSort] = useState(() => window.localStorage.getItem(ACCOUNT_SORT_STORAGE_KEY) || 'default')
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
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches || false)
  const antThemeConfig = useMemo(() => {
    const activeStyle = Object.hasOwn(EDGE_THEME_TOKENS, themeStyle) ? themeStyle : 'extension'
    const dark = activeStyle === 'extension' && prefersDark
    const palette = EDGE_THEME_TOKENS[activeStyle][dark ? 'dark' : 'light']
    return { algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: palette }
  }, [themeStyle, prefersDark])
  const withTheme = content => <ConfigProvider theme={antThemeConfig}>{content}</ConfigProvider>

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return undefined
    const update = event => setPrefersDark(event.matches)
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
  }, [themeStyle])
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

  const commitSnapshot = next => {
    snapshotRequestRef.current += 1
    setSnapshot(next)
    setRefreshError('')
  }

  const refresh = useCallback(async () => {
    const requestId = ++snapshotRequestRef.current
    try {
      const next = await sendUiMessage('GET_STATE')
      if (requestId !== snapshotRequestRef.current) return
      setSnapshot(next)
      setRefreshError('')
      if (next.groups && next.groups.length && !importGroupId) setImportGroupId(next.groups[0].id)
    } catch (refreshError) {
      if (requestId === snapshotRequestRef.current) setRefreshError(refreshError.message || '连接失败，请重试')
    }
  }, [importGroupId])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => clearInterval(timer)
  }, [refresh])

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

  const run = async (task, successMessage = '') => {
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
  }

  const pair = code => run(async () => {
    const next = await sendUiMessage('PAIR', { code })
    commitSnapshot(next)
  }, 'Edge 扩展已与 uTools 密码库配对')

  const unlock = password => run(async () => {
    const next = await sendUiMessage('UNLOCK', { password })
    commitSnapshot(next)
  })

  const lock = () => run(async () => {
    setSelectedAccount(null)
    setAccountDraft(emptyAccount())
    setRevealedPassword('')
    commitSnapshot(await sendUiMessage('LOCK'))
  })

  const unpair = () => run(async () => {
    setSelectedAccount(null)
    commitSnapshot(await sendUiMessage('UNPAIR'))
  }, '已断开当前扩展')

  const fill = async (account, allowMismatch = false) => {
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
      setError(fillError.message)
      await refresh()
    } finally {
      setBusyFillId('')
    }
  }

  const copyCredential = async (account, field) => {
    setCopying(account.id + ':' + field)
    try {
      await run(() => copyAccountField(account.id, field), field === 'password' ? '密码已复制' : '用户名已复制')
    } finally {
      setCopying('')
    }
  }

  const openGenerator = () => {
    setGeneratedPassword(generatePassword({ ...generatorOptions, length: generatorLength }))
    setError('')
    setNotice('')
    setGeneratorOpen(true)
  }

  const saveCapture = groupId => run(async () => {
    const pending = snapshot.pending
    try {
      await sendUiMessage('SAVE_CAPTURE', {
        tabId: snapshot.tab.id,
        captureId: pending.captureId,
        mode: pending.mode,
        accountId: pending.existingAccountId,
        groupId,
        title: pending.title
      })
    } finally {
      await refresh()
    }
  }, snapshot.pending && snapshot.pending.mode === 'update' ? '密码已更新' : '登录信息已保存')

  const dismissCapture = () => run(async () => {
    try {
      await sendUiMessage('DISMISS_CAPTURE', { tabId: snapshot.tab.id, captureId: snapshot.pending.captureId })
    } finally {
      await refresh()
    }
  })

  const filteredAccounts = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    const matched = snapshot.accounts.filter(account => {
      if (groupFilter && account.groupId !== groupFilter) return false
      if (!normalized) return true
      return [account.title, account.username, account.link, ...(account.groupPath || [])].join('\n').toLocaleLowerCase().includes(normalized)
    })
    return sortAccountList(matched, accountSort)
  }, [snapshot.accounts, query, groupFilter, accountSort])

  const sortedMatchedAccounts = useMemo(
    () => (accountSort === 'default' ? snapshot.matchedAccounts : sortAccountList(snapshot.matchedAccounts, accountSort)),
    [snapshot.matchedAccounts, accountSort]
  )

  const updateAccountSort = (value) => {
    window.localStorage.setItem(ACCOUNT_SORT_STORAGE_KEY, value)
    setAccountSort(value)
  }

  const emptyAccountHint = () => {
    if (snapshot.accounts.length === 0) return '密码库还没有账号，可以在侧边栏新建一个'
    if (query.trim()) return '没有找到匹配「' + query.trim() + '」的账号'
    if (groupFilter) return '这个分组还没有账号'
    return '没有符合条件的账号'
  }

  const selectAccount = async account => {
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

  const editSelectedAccount = () => {
    if (!selectedAccount) return
    setAccountDraft({ ...selectedAccount })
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

  const updateDraft = field => eventOrValue => {
    const value = eventOrValue && eventOrValue.target ? eventOrValue.target.value : eventOrValue
    setAccountDraft(current => ({ ...current, [field]: value }))
  }

  const saveAccount = () => run(async () => {
    if (!accountDraft.title.trim()) throw new Error('请输入账号标题')
    if (!accountDraft.groupId) throw new Error('请选择分组')
    const result = accountDraft.id
      ? await callVault('accounts.update', { ...accountDraft, expectedRev: accountDraft.rev })
      : await callVault('accounts.create', accountDraft)
    setSelectedAccount(result)
    setAccountDraft({ ...result })
    await refresh()
  }, accountDraft.id ? '账号已更新' : '账号已创建')

  const toggleFavorite = () => run(async () => {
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
  }, accountDraft.favorite ? '已取消收藏' : '已收藏')

  const deleteSelectedAccount = () => run(async () => {
    await callVault('accounts.delete', { id: accountDraft.id, expectedRev: accountDraft.rev })
    setDeleteAccountOpen(false)
    setEditorOpen(false)
    setSelectedAccount(null)
    setAccountDraft(emptyAccount(groupFilter || (snapshot.groups[0] && snapshot.groups[0].id) || ''))
    await refresh()
  }, '账号已删除')

  const saveGroup = () => run(async () => {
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
  }, groupDialog && groupDialog.id ? '分组已更新' : '分组已创建')

  const deleteGroup = () => run(async () => {
    await callVault('groups.delete', { id: groupDelete.id, expectedRev: groupDelete.rev })
    if (groupFilter === groupDelete.id) setGroupFilter('')
    setGroupDelete(null)
    await refresh()
  }, '分组已删除')

  const chooseImportFile = async event => {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const text = await file.text()
    const preview = await run(() => callVault('imports.previewBrowserCsv', { fileName: file.name, content: text }))
    if (preview) setImportPreview(preview)
  }

  const commitImport = () => run(async () => {
    if (!importGroupId) throw new Error('请选择导入分组')
    const result = await callVault('imports.commit', { token: importPreview.token, groupId: importGroupId })
    setImportPreview(null)
    await refresh()
    return result
  }, '浏览器密码已导入')

  const exportBackup = () => run(async () => {
    const result = await callVault('backup.exportEncrypted')
    const url = URL.createObjectURL(new Blob([result.content], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = result.fileName
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, '加密备份已下载')

  const copyGeneratedPassword = () => run(async () => {
    await navigator.clipboard.writeText(generatedPassword)
  }, '随机密码已复制')

  const changeGenerator = patch => {
    try {
      const options = { ...generatorOptions, length: generatorLength, ...patch }
      const password = generatePassword(options)
      setGeneratorOptions(options)
      setGeneratorLength(options.length)
      setGeneratedPassword(password)
      setError('')
      setNotice('')
    } catch (failure) { setError(failure.message) }
  }

  const useGeneratedPassword = () => {
    setEditorOpen(true)
    setAccountDraft(current => ({ ...current, password: generatedPassword }))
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
      const screenWidth = window.screen && window.screen.availWidth || 1200
      const screenHeight = window.screen && window.screen.availHeight || 900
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
    <>
      {settingsOpen && <AutofillSettings snapshot={snapshot} onSaved={preferences => setSnapshot(current => ({ ...current, preferences }))} onClose={() => setSettingsOpen(false)} />}
      {webdavOpen && <WebdavDialog snapshot={snapshot} onSnapshot={next => { setSelectedAccount(null); setAccountDraft(emptyAccount()); setEditorOpen(false); commitSnapshot(next) }} onClose={() => setWebdavOpen(false)} />}
      <Modal
        className='mismatch-modal'
        open={Boolean(mismatch)}
        title='账号与当前网站不匹配'
        okText='仍然填充'
        cancelText='取消'
        onCancel={() => setMismatch(null)}
        onOk={() => mismatch && fill(mismatch.account, true)}
      >
        <p>保存地址：{mismatch && mismatch.details.account.link}</p>
        <p>当前页面：{mismatch && mismatch.details.pageUrl}</p>
        {mismatch?.details.frameUrl !== mismatch?.details.pageUrl && <p>实际填充框架：{mismatch?.details.frameUrl}</p>}
        <Alert type='warning' showIcon message='仅在确认当前页面可信时继续，避免将密码填入仿冒网站。' />
      </Modal>
      <Modal
        className='generator-modal'
        open={generatorOpen}
        title='安全随机密码'
        okText={compact ? '复制密码' : '填入账号表单'}
        confirmLoading={busy}
        cancelText='关闭'
        onCancel={() => setGeneratorOpen(false)}
        onOk={compact ? copyGeneratedPassword : useGeneratedPassword}
      >
        {error && <Alert type='error' showIcon message={error} />}
        {notice && <Alert type='success' showIcon message={notice} />}
        <label className='modal-field-label' htmlFor='generator-length'>密码长度</label>
        <InputNumber id='generator-length' min={8} max={128} precision={0} value={generatorLength} onChange={value => changeGenerator({ length: Math.max(8, Math.min(128, value || 20)) })} />
        <div className='generator-options'>
          {[['uppercase', '大写字母'], ['lowercase', '小写字母'], ['numbers', '数字'], ['symbols', '符号'], ['excludeAmbiguous', '排除易混淆字符']].map(([field, label]) => <Checkbox key={field} checked={generatorOptions[field]} onChange={event => changeGenerator({ [field]: event.target.checked })}>{label}</Checkbox>)}
        </div>
        <label className='modal-field-label' htmlFor='generated-password'>生成结果</label>
        <Input.Password id='generated-password' readOnly value={generatedPassword} visibilityToggle />
        <div className='modal-inline-actions'>
          <Button icon={<ReloadOutlined />} onClick={() => changeGenerator({})}>重新生成</Button>
          {!compact && <Button icon={<CopyOutlined />} onClick={copyGeneratedPassword}>复制</Button>}
          <Button disabled={busy} onClick={() => run(async () => { const preferences = await sendUiMessage('SAVE_PREFERENCES', { generator: { ...generatorOptions, length: generatorLength } }); setSnapshot(current => ({ ...current, preferences })) }, '已记住生成选项')}>记住选项</Button>
          <Button disabled={busy} onClick={() => run(async () => { await sendUiMessage('GENERATE_ON_PAGE', { password: generatedPassword, tabId: snapshot.tab?.id, pageUrl: snapshot.tab?.url }) }, '已将生成的密码填入网页')}>填入网页</Button>
        </div>
      </Modal>
    </>
  )

  if (snapshot.connection === 'loading') {
    return withTheme(<div className={'vault-shell vault-shell-' + mode + ' theme-' + themeStyle} data-theme-style={themeStyle}><div className='vault-loading'>{refreshError ? <><Alert type='error' showIcon message={refreshError} /><Button onClick={refresh}>重试连接</Button></> : <><Spin size='large' /><span>正在连接本机密码库</span></>}</div></div>)
  }

  const gate = snapshot.connection === 'unpaired'
    ? snapshot.vaultMode === 'standalone' ? <div className='vault-gate'><h1>连接独立密码库</h1><p>通过 WebDAV 连接已有密码库，或创建新密码库。</p><Button type='primary' block onClick={() => setWebdavOpen(true)}>配置 WebDAV 同步</Button></div> : <PairPanel onPaired={pair} busy={busy} error={error} />
    : (snapshot.connection === 'offline' || snapshot.connection === 'locked')
        ? <UnlockPanel independent={snapshot.vaultMode === 'standalone'} onUnlock={unlock} onRetry={refresh} busy={busy} error={error || refreshError || snapshot.error} offline={snapshot.connection === 'offline'} />
        : null

  if (gate) {
    return withTheme(
      <div className={'vault-shell vault-shell-' + mode + ' theme-' + themeStyle} data-theme-style={themeStyle}>
        <ShellHeader snapshot={snapshot} onRefresh={refresh} onLock={lock} onUnpair={unpair} onWebdav={() => setWebdavOpen(true)} onSettings={() => setSettingsOpen(true)} compact={compact} />
        {gate}
        {sharedDialogs}
      </div>
    )
  }

  const canFill = Boolean(snapshot.tab && /^https?:\/\//i.test(snapshot.tab.url || ''))
  const site = canFill ? new URL(snapshot.tab.url).host : '请切换到需要登录的网页'
  if (compact) {
    return withTheme(
      <div className={'vault-shell vault-shell-popup theme-' + themeStyle} data-theme-style={themeStyle}>
        <ShellHeader snapshot={snapshot} onRefresh={refresh} onLock={lock} onUnpair={unpair} onWebdav={() => setWebdavOpen(true)} onSettings={() => setSettingsOpen(true)} compact />
        <main className='popup-content'>
          {refreshError && <Alert type='error' showIcon message={refreshError} />}
          {error && <Alert type='error' showIcon closable onClose={() => setError('')} message={error} />}
          {notice && <Alert type='success' showIcon closable onClose={() => setNotice('')} message={notice} />}
          {snapshot.insecurePage && <Alert type='warning' showIcon message='当前页面使用不安全的 HTTP 连接，请确认网站可信。' />}
          <PendingCapture snapshot={snapshot} onSave={saveCapture} onDismiss={dismissCapture} busy={busy} />
          <div className='popup-section-title'>当前网站</div>
          <div className='popup-site' title={site}>{site}</div>
          <Input ref={searchInputRef} aria-label='搜索密码库' prefix={<SearchOutlined />} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
           if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); setQuery('') }
           if (event.key === 'ArrowDown') { event.preventDefault(); document.querySelector('.match-item button:not(:disabled)')?.focus() }
            if (event.key === 'Enter') {
              const firstFill = document.querySelector('.match-item .ant-btn-primary:not(:disabled)')
              if (firstFill) { event.preventDefault(); firstFill.click() }
            }
         }} placeholder='搜索标题、用户名或网址' allowClear />
          {!query.trim() && <Radio.Group className='popup-scope' aria-label='账号范围' optionType='button' buttonStyle='solid' value={popupScope} onChange={event => setPopupScope(event.target.value)} options={[
            { label: `网站匹配 ${snapshot.matchedAccounts.length}`, value: 'site' },
            { label: `全部账号 ${snapshot.accounts.length}`, value: 'all' }
          ]} />}
          {query.trim() && <div className='popup-search-summary' role='status'>密码库搜索结果 · {filteredAccounts.length} 个账号</div>}
          <AccountMatchList accounts={query.trim() || popupScope === 'all' ? filteredAccounts : sortedMatchedAccounts} onFill={fill} onCopy={copyCredential} copying={copying} busyId={busyFillId} canFill={canFill} searching={Boolean(query.trim())} allAccounts={popupScope === 'all'} />
        </main>
        <footer className='popup-footer'>
          <Button icon={<KeyOutlined />} onClick={openGenerator}>生成密码</Button>
          <Dropdown trigger={['click']} placement='topRight' menu={{ items: [
            { key: 'sidepanel', icon: <AppstoreOutlined />, label: '在侧边栏打开', onClick: openSidePanel },
            { key: 'window', icon: <ExportOutlined />, label: '在独立窗口打开', onClick: openVaultWindow }
          ] }}>
            <Button className='vault-open-menu' type='primary' aria-label='选择密码库打开方式' icon={<KeyOutlined />}>打开密码库 <DownOutlined /></Button>
          </Dropdown>
        </footer>
        {sharedDialogs}
      </div>
    )
  }

  const currentGroup = snapshot.groups.find(group => group.id === groupFilter)
  return withTheme(
    <div className={'vault-shell vault-shell-sidepanel theme-' + themeStyle} data-theme-style={themeStyle}>
      <ShellHeader snapshot={snapshot} onRefresh={refresh} onLock={lock} onUnpair={unpair} onWebdav={() => setWebdavOpen(true)} onSettings={() => setSettingsOpen(true)} />
      <main className={'sidepanel-content' + (editorOpen ? ' is-editing' : '') + (selectedAccount ? ' is-inspecting' : '')}>
        {refreshError && <Alert type='error' showIcon message={refreshError} />}
        {error && <Alert type='error' showIcon closable onClose={() => setError('')} message={error} />}
        {notice && <Alert type='success' showIcon closable onClose={() => setNotice('')} message={notice} />}
        {snapshot.insecurePage && <Alert type='warning' showIcon message='当前标签页使用 HTTP，填充前请核对网站地址。' />}
        <PendingCapture snapshot={snapshot} onSave={saveCapture} onDismiss={dismissCapture} busy={busy} />
        {canFill && <section className='site-quick-access' aria-label='当前网站快捷操作'>
          <div className='site-quick-heading'><strong>当前网站</strong><span title={site}>{site}</span><small>{snapshot.matchedAccounts.length ? `匹配 ${snapshot.matchedAccounts.length} 个账号` : '暂无同源账号'}</small></div>
          {snapshot.matchedAccounts.length
            ? <AccountMatchList accounts={sortedMatchedAccounts} onFill={fill} onCopy={copyCredential} copying={copying} busyId={busyFillId} canFill={canFill} />
            : <p className='site-no-match'>登录时可以先核对网站地址，或从下方搜索全部账号。</p>}
        </section>}
        <div className='vault-toolbar'>
          <Input ref={searchInputRef} aria-label='搜索密码库' prefix={<SearchOutlined />} value={query} onChange={event => setQuery(event.target.value)} placeholder='搜索标题、用户名或网址' allowClear />
          <div className='vault-toolbar-actions'>
            <Button type='primary' icon={<PlusOutlined />} onClick={createAccount}>新增账号</Button>
            <Dropdown trigger={['click']} menu={{ items: [
              { key: 'generate', icon: <KeyOutlined />, label: '生成密码', onClick: openGenerator },
              { key: 'import', icon: <UploadOutlined />, label: '导入 CSV', onClick: () => importInputRef.current?.click() },
              { key: 'export', icon: <ExportOutlined />, label: '导出备份', onClick: exportBackup }
            ] }}><Button icon={<MoreOutlined />} aria-label='更多密码库操作'>更多</Button></Dropdown>
            <input ref={importInputRef} className='visually-hidden-file' type='file' accept='.csv,text/csv' onChange={chooseImportFile} />
          </div>
        </div>
        <div className='group-navigation'>
          <nav className='group-tabs' aria-label='分组筛选'>
            <button className={!groupFilter ? 'is-active' : ''} onClick={() => setGroupFilter('')}>全部账号 <span>{snapshot.accounts.length}</span></button>
            {snapshot.groups.map(group => (
              <button key={group.id} className={groupFilter === group.id ? 'is-active' : ''} onClick={() => setGroupFilter(group.id)}>
                {group.name}<span>{snapshot.accounts.filter(account => account.groupId === group.id).length}</span>
              </button>
            ))}
          </nav>
          <Dropdown trigger={['click']} menu={{ items: [
            { key: 'create', label: '新建分组', icon: <PlusOutlined />, onClick: () => { setGroupDialog({}); setGroupName('') } },
            { key: 'edit', label: '编辑当前分组', icon: <EditOutlined />, disabled: !currentGroup, onClick: () => { setGroupDialog(currentGroup); setGroupName(currentGroup.name) } },
            { key: 'delete', label: '删除当前分组', icon: <DeleteOutlined />, danger: true, disabled: !currentGroup, onClick: () => setGroupDelete(currentGroup) }
          ] }}><Button className='group-manage' aria-label='管理分组' icon={<MoreOutlined />} /></Dropdown>
        </div>
        <div className='vault-workspace'>
          <section className='account-list-panel' aria-label='账号列表'>
            <div className='panel-heading panel-heading-split'>
              <div className='panel-heading-main'><strong>账号</strong><span>{filteredAccounts.length}</span></div>
              <Select
                size='small'
                className='account-sort-select'
                aria-label='账号排序方式'
                value={accountSort}
                onChange={updateAccountSort}
                options={ACCOUNT_SORT_OPTIONS}
              />
            </div>
            <div className='account-list-scroll'>
              {filteredAccounts.length === 0
                ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyAccountHint()} />
                : filteredAccounts.map(account => (
                  <button key={account.id} className={'account-row' + (selectedAccount && selectedAccount.id === account.id ? ' is-active' : '')} onClick={() => selectAccount(account)}>
                    <div className='account-row-head'>
                      <AccountMark account={account} />
                      <div className='account-row-content'>
                        <span className='account-row-title'>
                          <strong>{account.title || '未命名账号'}</strong>
                          {account.favorite && <StarFilled className='account-row-favorite' aria-label='已收藏' />}
                        </span>
                        <span className='account-row-user'>{account.username || '未填写用户名'}</span>
                        <span className='account-row-link'>{account.link || (account.groupPath || []).join(' / ') || '未设置登录地址'}</span>
                      </div>
                      <span className='account-group-tag' title={account.groupPath?.join(' / ')}>
                        {account.groupPath?.at(-1) || snapshot.groups.find(group => group.id === account.groupId)?.name || '未分组'}
                      </span>
                    </div>
                  </button>
                ))}
            </div>
          </section>
          <section className={'account-editor' + (editorOpen ? ' is-editing' : '')} aria-label={editorOpen ? '账号编辑' : '账号详情'}>
            <div className='panel-heading account-editor-heading'>
              <Button className='editor-back' type='text' icon={<ArrowLeftOutlined />} aria-label={editorOpen && selectedAccount ? '返回账号详情' : '返回账号目录'} onClick={closeInspector} />
              <strong>{editorOpen ? accountDraft.id ? '编辑账号' : '新增账号' : '账号详情'}</strong>
              {selectedAccount && !editorOpen && <Button className='detail-edit' aria-label='编辑账号' icon={<EditOutlined />} onClick={editSelectedAccount}>编辑</Button>}
              {selectedAccount && <Tooltip title={accountDraft.favorite ? '取消收藏' : '收藏该账号'}>
                <Button
                  type='text'
                  aria-label={accountDraft.favorite ? '取消收藏' : '收藏该账号'}
                  className={'account-editor-favorite' + (accountDraft.favorite ? ' is-active' : '')}
                  icon={accountDraft.favorite ? <StarFilled /> : <StarOutlined />}
                  onClick={toggleFavorite}
                />
              </Tooltip>}
            </div>
            {!editorOpen && !selectedAccount
              ? <div className='editor-placeholder'><KeyOutlined /><strong>选择一个账号</strong><span>查看详情，或新增账号。</span></div>
              : !editorOpen && selectedAccount
                ? <div className='account-detail-scroll'>
                  <div className='account-detail-head-card'>
                    <AccountMark account={selectedAccount} large />
                    <div className='account-detail-title'>
                      <h1>{selectedAccount.title || '未命名账号'}</h1>
                      <span className='account-detail-group'>{(selectedAccount.groupPath || []).join(' / ') || '未分组'}</span>
                    </div>
                  </div>
                  <div className='account-detail-field'>
                    <label>用户名</label>
                    <div>
                      <span className='account-detail-text'>{selectedAccount.username || '未填写用户名'}</span>
                      <Tooltip title='复制用户名'>
                        <Button aria-label='复制用户名' icon={<CopyOutlined />} disabled={!selectedAccount.username} onClick={() => copyCredential(selectedAccount, 'username')} />
                      </Tooltip>
                    </div>
                  </div>
                  <div className='account-detail-field'>
                    <label>密码</label>
                    <div>
                      <span className={'account-detail-password ' + (revealedPassword ? 'plain-password' : 'masked-password')}>
                        {revealedPassword || (selectedAccount.password ? '••••••••••••' : '未填写密码')}
                      </span>
                      <div className='field-tools'>
                        <Tooltip title={revealedPassword ? '隐藏明文' : '查看密码明文'}>
                          <Button
                            type='text'
                            loading={revealing}
                            icon={revealedPassword ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                            onClick={toggleRevealPassword}
                          />
                        </Tooltip>
                        <Tooltip title='复制密码'>
                          <Button aria-label='复制密码' icon={<KeyOutlined />} loading={copying === selectedAccount.id + ':password'} disabled={!selectedAccount.password || Boolean(copying)} onClick={() => copyCredential(selectedAccount, 'password')} />
                        </Tooltip>
                      </div>
                    </div>
                  </div>
                  <div className='account-detail-field'>
                    <label>登录地址</label>
                    <div>
                      <span className='account-detail-url' title={selectedAccount.link}>{selectedAccount.link || '未设置登录地址'}</span>
                      {selectedAccount.link && (
                        <Tooltip title='在浏览器中打开'>
                          <Button
                            type='text'
                            icon={<ExportOutlined />}
                            onClick={() => window.open(selectedAccount.link, '_blank', 'noopener,noreferrer')}
                          />
                        </Tooltip>
                      )}
                    </div>
                  </div>
                  {selectedAccount.remark && (
                    <div className='account-detail-field account-detail-remark'>
                      <label>说明与备注</label>
                      <div className='remark-box'>
                        <p>{selectedAccount.remark}</p>
                      </div>
                    </div>
                  )}
                  <div className='account-detail-meta'>
                    {selectedAccount.lastUsedAt > 0 && <span>上次使用 <strong>{new Date(selectedAccount.lastUsedAt).toLocaleString('zh-CN')}</strong></span>}
                    {selectedAccount.updateAt > 0 && <span>修改时间 <strong>{new Date(selectedAccount.updateAt).toLocaleString('zh-CN')}</strong></span>}
                  </div>
                  <div className='account-detail-actions'><Button type='primary' icon={<LoginOutlined />} disabled={!canFill || Boolean(busyFillId) || Boolean(copying)} loading={busyFillId === selectedAccount.id} onClick={() => fill(selectedAccount)}>填充到当前网站</Button>{selectedAccount.id && <Button danger icon={<DeleteOutlined />} onClick={() => setDeleteAccountOpen(true)}>删除</Button>}</div>
                </div>
                : <div className='account-editor-scroll'>
              <label htmlFor='account-group'>分组</label>
              <Select id='account-group' value={accountDraft.groupId || undefined} onChange={updateDraft('groupId')} placeholder='选择分组' options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} />
              <label htmlFor='account-title'>标题</label>
              <Input ref={titleInputRef} id='account-title' value={accountDraft.title} onChange={updateDraft('title')} placeholder='例如：公司邮箱' />
              <label htmlFor='account-username'>用户名</label>
              <Input id='account-username' value={accountDraft.username} onChange={updateDraft('username')} autoComplete='off' />
              <label htmlFor='account-password'>密码</label>
              <Input.Password id='account-password' value={accountDraft.password} onChange={updateDraft('password')} autoComplete='new-password' visibilityToggle />
              <label htmlFor='account-link'>登录地址</label>
              <Input id='account-link' value={accountDraft.link} onChange={updateDraft('link')} placeholder='https://example.com/login' />
              <label htmlFor='account-remark'>说明</label>
              <Input.TextArea id='account-remark' rows={4} value={accountDraft.remark} onChange={updateDraft('remark')} />
              <div className='editor-actions'>
                {accountDraft.id && <Button danger icon={<DeleteOutlined />} onClick={() => setDeleteAccountOpen(true)}>删除</Button>}
                <Button disabled={busy} onClick={closeInspector}>取消</Button>
                <Button type='primary' loading={busy} onClick={saveAccount}>{accountDraft.id ? '保存修改' : '创建账号'}</Button>
              </div>
              </div>}
          </section>
        </div>
      </main>
      <Modal open={deleteAccountOpen} title='确认删除账号？' okText='确认删除' cancelText='取消' okButtonProps={{ danger: true }} onCancel={() => setDeleteAccountOpen(false)} onOk={deleteSelectedAccount}>
        此操作会从当前密码库删除“{accountDraft.title || '未命名账号'}”，无法撤销。
      </Modal>
      <Modal open={Boolean(groupDialog)} title={groupDialog && groupDialog.id ? '编辑分组' : '新建分组'} okText='保存' cancelText='取消' onCancel={() => setGroupDialog(null)} onOk={saveGroup}>
        <label className='modal-field-label' htmlFor='group-name'>分组名称</label>
        <Input id='group-name' value={groupName} onChange={event => setGroupName(event.target.value)} autoFocus />
      </Modal>
      <Modal open={Boolean(groupDelete)} title='确认删除分组？' okText='确认删除' cancelText='取消' okButtonProps={{ danger: true }} onCancel={() => setGroupDelete(null)} onOk={deleteGroup}>
        只有空分组可以删除；包含账号或子分组时，密码库会拒绝该操作。
      </Modal>
      <Modal open={Boolean(importPreview)} title='确认导入浏览器密码？' okText='确认导入' cancelText='取消' onCancel={() => setImportPreview(null)} onOk={commitImport}>
        {importPreview && (
          <div className='import-preview'>
            <Alert type='info' showIcon message={`识别到 ${importPreview.count} 条记录，确认后写入当前密码库${snapshot.vaultMode === 'standalone' ? '并按 WebDAV 配置加密同步' : ''}。`} />
            <label className='modal-field-label' htmlFor='import-group'>导入到分组</label>
            <Select id='import-group' value={importGroupId || undefined} onChange={setImportGroupId} options={snapshot.groups.map(group => ({ value: group.id, label: group.name }))} />
            <div className='import-preview-list'>
              {importPreview.accounts.map(account => <div key={account.sourceId}><strong>{account.title || '未命名账号'}</strong><span>{account.username || account.link}</span></div>)}
            </div>
          </div>
        )}
      </Modal>
      {sharedDialogs}
    </div>
  )
}
