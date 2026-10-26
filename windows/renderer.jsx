import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { render } from 'react-dom'
import { Alert, Button, Checkbox, Dropdown, Empty, Input, InputNumber, Modal, Radio, Select, Spin, Switch, Tag, Tooltip, message } from 'antd'
const AUTO_LOCK_MINUTES = [1, 5, 10, 15, 30, 60, 240, 480, 720, 1440]
import {
  AppstoreOutlined,
  ArrowUpOutlined,
  BankOutlined,
  BookOutlined,
  CloudOutlined,
  CloudSyncOutlined,
  CodeOutlined,
  CompassOutlined,
  CopyOutlined,
  CustomerServiceOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  EditOutlined,
  ExportOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  FileProtectOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  HeartOutlined,
  HomeOutlined,
  ImportOutlined,
  InboxOutlined,
  KeyOutlined,
  LaptopOutlined,
  LeftOutlined,
  LockOutlined,
  MailOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  RightOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
  SkinOutlined,
  SortAscendingOutlined,
  SortDescendingOutlined,
  StarFilled,
  StarOutlined,
  TagOutlined,
  TeamOutlined,
  VideoCameraOutlined
} from '@ant-design/icons'
import 'antd/dist/reset.css'
import './renderer.less'
import './ai-vault.less'
import AIVaultDialog from '../src/AIVaultDialog'
import { getServiceIcon, VaultBoxIcon } from './service-icons.jsx'

const desk = window.passwordDesk
const blankAccount = groupId => ({ id: '', rev: '', groupId, title: '', username: '', password: '', link: '', remark: '', tags: [] })
const groupTone = id => Array.from(String(id || '')).reduce((tone, character) => (tone + character.codePointAt(0)) % 5, 0)

const fallbackIcons = [
  AppstoreOutlined,
  CompassOutlined,
  HomeOutlined,
  PlayCircleOutlined,
  LaptopOutlined,
  CustomerServiceOutlined,
  VideoCameraOutlined,
  HeartOutlined,
  SafetyCertificateOutlined,
  BankOutlined,
  CloudOutlined,
  DatabaseOutlined,
  BookOutlined,
  ShoppingCartOutlined,
  KeyOutlined
]

// 可选的分组图标集合
const GROUP_ICON_OPTIONS = [
  { key: '', label: '自动推荐', Component: AppstoreOutlined },
  { key: 'FolderOutlined', label: '默认文件夹', Component: FolderOutlined },
  { key: 'FileProtectOutlined', label: '工作办公', Component: FileProtectOutlined },
  { key: 'CodeOutlined', label: '开发技术', Component: CodeOutlined },
  { key: 'CloudOutlined', label: '云服务器', Component: CloudOutlined },
  { key: 'DatabaseOutlined', label: '数据存储', Component: DatabaseOutlined },
  { key: 'BankOutlined', label: '银行金融', Component: BankOutlined },
  { key: 'ShoppingCartOutlined', label: '购物消费', Component: ShoppingCartOutlined },
  { key: 'HomeOutlined', label: '家庭生活', Component: HomeOutlined },
  { key: 'MailOutlined', label: '电子邮箱', Component: MailOutlined },
  { key: 'TeamOutlined', label: '社交沟通', Component: TeamOutlined },
  { key: 'KeyOutlined', label: '账号密钥', Component: KeyOutlined },
  { key: 'SafetyCertificateOutlined', label: '安全认证', Component: SafetyCertificateOutlined },
  { key: 'LaptopOutlined', label: '数码硬件', Component: LaptopOutlined },
  { key: 'BookOutlined', label: '学习知识', Component: BookOutlined },
  { key: 'CompassOutlined', label: '旅行出行', Component: CompassOutlined },
  { key: 'HeartOutlined', label: '健康医疗', Component: HeartOutlined },
  { key: 'PlayCircleOutlined', label: '游戏娱乐', Component: PlayCircleOutlined },
  { key: 'VideoCameraOutlined', label: '影音媒体', Component: VideoCameraOutlined },
  { key: 'CustomerServiceOutlined', label: '音乐广播', Component: CustomerServiceOutlined },
  { key: 'StarOutlined', label: '收藏重点', Component: StarOutlined },
  { key: 'InboxOutlined', label: '收集箱', Component: InboxOutlined }
]

const GROUP_ICON_MAP = Object.fromEntries(
  GROUP_ICON_OPTIONS.filter(opt => opt.key).map(opt => [opt.key, opt.Component])
)

const groupIcon = (name, index = 0) => {
  const value = String(name || '').toLocaleLowerCase().trim()
  if (/邮箱|邮件|mail/.test(value)) return MailOutlined
  if (/社交|聊天|social|群|好友|微信|qq|通讯/.test(value)) return TeamOutlined
  if (/开发|代码|工具|dev|git|api|技术|编程|脚本|测试/.test(value)) return CodeOutlined
  if (/云|cloud|主机|vps|服务器|server/.test(value)) return CloudOutlined
  if (/nas|存储|网盘|备份|硬盘|数据|drive|pan/.test(value)) return DatabaseOutlined
  if (/银行|金融|支付|理财|证券|基金|保险|钱包|资产|钱|币|card/.test(value)) return BankOutlined
  if (/购物|消费|商城|电商|买|交易|订单|shop|store/.test(value)) return ShoppingCartOutlined
  if (/工作|办公|职场|商业|项目|公司|业务|work|office|job/.test(value)) return FileProtectOutlined
  if (/学习|教育|阅读|学校|课程|知识|书籍|study|edu|book/.test(value)) return BookOutlined
  if (/娱乐|游戏|game|steam|开黑|epic|play/.test(value)) return PlayCircleOutlined
  if (/影视|视频|电影|tv|video|media|追剧|动漫|b站|bilibili|媒体/.test(value)) return VideoCameraOutlined
  if (/音乐|音频|music|播客|电台|song|网易云/.test(value)) return CustomerServiceOutlined
  if (/生活|日常|居|家|水电气|缴费|home|life/.test(value)) return HomeOutlined
  if (/出行|旅游|交通|酒店|车|机票|机|travel|trip|map/.test(value)) return CompassOutlined
  if (/数码|硬件|设备|电脑|手机|iot|pc|device/.test(value)) return LaptopOutlined
  if (/健康|医疗|医院|健身|运动|health/.test(value)) return HeartOutlined
  if (/安全|认证|证书|密匙|key|token|auth/.test(value)) return SafetyCertificateOutlined
  if (/其他|其它|常规|默认|全部|通用|分类|default|misc|other/.test(value)) return AppstoreOutlined

  // 若未匹配特定关键词，根据分组名称哈希 + index 动态轮换优质图标，避免满屏千篇一律的普通文件夹
  const hash = (Array.from(value).reduce((acc, char) => (acc * 37 + char.codePointAt(0)) % fallbackIcons.length, 0) + index) % fallbackIcons.length
  return fallbackIcons[hash]
}

const getGroupComponent = (group, index = 0) => {
  if (group && group.icon && GROUP_ICON_MAP[group.icon]) {
    return GROUP_ICON_MAP[group.icon]
  }
  return groupIcon(group?.name, index)
}

// 构建多级分组树状层次结构与元数据
function buildGroupHierarchy(groups = []) {
  const byId = new Map()
  groups.forEach(g => {
    byId.set(g.id, { ...g, children: [], depth: 0, path: [g.name] })
  })

  const roots = []
  groups.forEach(g => {
    const node = byId.get(g.id)
    if (g.parentId && byId.has(g.parentId)) {
      byId.get(g.parentId).children.push(node)
    } else {
      roots.push(node)
    }
  })

  const computeDepthAndPath = (node, depth, path) => {
    node.depth = depth
    node.path = [...path, node.name]
    node.children.forEach(c => computeDepthAndPath(c, depth + 1, node.path))
  }
  roots.forEach(r => computeDepthAndPath(r, 0, []))

  return { roots, byId }
}

// 展开树结构为便于渲染的扁平列表（支持折叠）
function flattenGroupTree(nodes = [], collapsedSet = new Set()) {
  const result = []
  const traverse = list => {
    list.forEach(node => {
      result.push(node)
      if (node.children && node.children.length > 0 && !collapsedSet.has(node.id)) {
        traverse(node.children)
      }
    })
  }
  traverse(nodes)
  return result
}

// 获取某分组及其所有后代分组的 ID 集合
function getDescendantGroupIds(groupId, byId) {
  const ids = new Set()
  if (!groupId) return ids
  ids.add(groupId)
  const traverse = id => {
    const node = byId.get(id)
    if (node && node.children) {
      node.children.forEach(c => {
        ids.add(c.id)
        traverse(c.id)
      })
    }
  }
  traverse(groupId)
  return ids
}

// 检查 targetId 是否为 sourceId 的后代（防止树嵌套循环）
function isDescendant(targetId, sourceId, byId) {
  if (!targetId || !sourceId) return false
  if (targetId === sourceId) return true
  const descendants = getDescendantGroupIds(sourceId, byId)
  return descendants.has(targetId)
}

// 提取备注中的标签（不带 #）
function extractTags(remark = '') {
  if (!remark) return []
  const matches = String(remark).match(/#([\w\u4e00-\u9fa5_-]+)/g) || []
  return Array.from(new Set(matches.map(m => m.slice(1))))
}

// 提取剔除标签后的纯文本备注
function getPureRemark(remark = '') {
  if (!remark) return ''
  return String(remark)
    .replace(/(?:^|\s)#[\w\u4e00-\u9fa5_-]+/g, '')
    .trim()
}

// 组装纯文本备注与标签列表
function combineRemarkAndTags(pureRemark = '', tags = []) {
  const cleanTags = Array.from(new Set((tags || []).map(t => String(t || '').trim().replace(/^#/, '')).filter(Boolean)))
  const tagStr = cleanTags.map(t => `#${t}`).join(' ')
  const cleanPure = (pureRemark || '').trim()
  if (!tagStr) return cleanPure
  if (!cleanPure) return tagStr
  return `${cleanPure}\n\n${tagStr}`
}

// 账号图标渲染：优先渲染原生彩色高保真品牌矢量图标，未命中则呈现精致印章首字标
function AccountMark({ account, large = false }) {
  const ServiceIcon = getServiceIcon(account)
  const size = large ? 48 : 26

  if (ServiceIcon) {
    return (
      <span className={'account-mark-box' + (large ? ' large' : '')} aria-hidden='true'>
        <ServiceIcon size={size} />
      </span>
    )
  }

  const initial = (account?.title || '?').trim().slice(0, 1).toUpperCase()
  return (
    <span className={'account-mark-seal' + (large ? ' large' : '')} aria-hidden='true'>
      {initial}
    </span>
  )
}

function WindowControls() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (desk?.isMaximized) {
      desk.isMaximized().then(val => setMaximized(Boolean(val))).catch(() => {})
    }
    if (desk?.onEvent) {
      return desk.onEvent((event, payload) => {
        if (event === 'window-maximized') setMaximized(Boolean(payload))
      })
    }
  }, [])

  return (
    <div className='window-controls'>
      <button
        type='button'
        className='win-btn win-min'
        title='最小化'
        aria-label='最小化'
        onClick={() => desk?.minimize?.()}
      >
        <svg width='10' height='10' viewBox='0 0 10 10'>
          <path d='M1 5.5h8' stroke='currentColor' strokeWidth='1.1' strokeLinecap='round' />
        </svg>
      </button>
      <button
        type='button'
        className='win-btn win-max'
        title={maximized ? '还原' : '最大化'}
        aria-label={maximized ? '还原' : '最大化'}
        onClick={async () => {
          if (desk?.maximize) {
            const next = await desk.maximize()
            setMaximized(Boolean(next))
          }
        }}
      >
        {maximized ? (
          <svg width='10' height='10' viewBox='0 0 10 10'>
            <path d='M3 1.5h5.5v5.5H7' fill='none' stroke='currentColor' strokeWidth='1' />
            <path d='M1.5 3h5.5v5.5H1.5z' fill='none' stroke='currentColor' strokeWidth='1' />
          </svg>
        ) : (
          <svg width='10' height='10' viewBox='0 0 10 10'>
            <rect x='1.5' y='1.5' width='7' height='7' fill='none' stroke='currentColor' strokeWidth='1' rx='0.5' />
          </svg>
        )}
      </button>
      <button
        type='button'
        className='win-btn win-close'
        title='关闭'
        aria-label='关闭'
        onClick={() => desk?.closeWindow?.()}
      >
        <svg width='10' height='10' viewBox='0 0 10 10'>
          <path d='M2 2l6 6M8 2l-6 6' stroke='currentColor' strokeWidth='1.1' strokeLinecap='round' />
        </svg>
      </button>
    </div>
  )
}

function GateShell({ children, themeStyle }) {
  const savedTheme = typeof document !== 'undefined' ? document.body?.dataset.themeStyle : ''
  const activeTheme = ['windows', 'extension', 'classic'].includes(themeStyle)
    ? themeStyle
    : (['windows', 'extension', 'classic'].includes(savedTheme) ? savedTheme : 'windows')
  return (
    <div className={'desktop-shell gate-shell theme-' + activeTheme} data-theme-style={activeTheme}>
      <header className='app-titlebar gate-titlebar'>
        <div className='titlebar-brand'>
          <div className='brand-seal'><span>墨</span></div>
          <b className='brand-name'>墨匣</b>
          <span className='brand-sub-title'>密码管理器</span>
          <span className='brand-motto'>· 安全于芯，温润如玉</span>
        </div>
        <WindowControls />
      </header>
      <main className='gate-wrap'>
        {children}
      </main>
    </div>
  )
}

function Gate({ refresh, themeStyle }) {
  const [mode, setMode] = useState('local')
  const [remoteCreate, setRemoteCreate] = useState(false)
  const [master, setMaster] = useState('')
  const [confirm, setConfirm] = useState('')
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(false)
  const [utoolsFile, setUtoolsFile] = useState(null)
  const [utoolsPassword, setUtoolsPassword] = useState('')
  const [useSamePassword, setUseSamePassword] = useState(true)
  const [utoolsDetected, setUtoolsDetected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (desk?.detectUtools) {
      desk.detectUtools().then(info => {
        if (info && info.detected) setUtoolsDetected(info)
      }).catch(() => {})
    }
  }, [])

  const run = async () => {
    setError('')
    if (!master) return setError('请输入密码库主密码。')
    if ((mode === 'local' || remoteCreate) && master.length < 8) return setError('新密码库主密码至少需要 8 个字符。')
    if ((mode === 'local' || remoteCreate) && master !== confirm) return setError('两次输入的主密码不一致。')
    setBusy(true)
    const submitted = master
    const webdavPassword = password
    try {
      if (mode === 'local') {
        await desk.createLocal(submitted)
      } else {
        await desk.connect({ url, username, password: webdavPassword, masterPassword: submitted, allowHttp, create: remoteCreate })
      }
      setMaster(''); setConfirm(''); setPassword('')
      await refresh()
    } catch (failure) { setError(failure.message || '无法创建密码库') } finally {
      setMaster(''); setConfirm(''); setPassword(''); setBusy(false)
    }
  }

  const runUtoolsImport = async () => {
    setError('')
    if (!utoolsFile?.filePath) return setError('请选择 uTools 导出的备份文件 (.json)')
    if (!utoolsPassword) return setError('请输入原 uTools 开门密码')
    if (!useSamePassword) {
      if (master.length < 8) return setError('新密码库主密码至少需要 8 个字符。')
      if (master !== confirm) return setError('两次输入的新主密码不一致。')
    }
    setBusy(true)
    try {
      const res = await desk.initFromUtools({
        filePath: utoolsFile.filePath,
        utoolsPassword,
        newMasterPassword: useSamePassword ? utoolsPassword : master
      })
      if (res && !res.canceled) {
        message.success(`已成功从 uTools 迁移并初始化 ${res.imported} 个账号！`)
        await refresh()
      }
    } catch (failure) {
      setError(failure.message || '导入失败，请检查开门密码是否正确')
    } finally {
      setBusy(false)
    }
  }

  return (
    <GateShell themeStyle={themeStyle}>
      <section className='gate-panel'>
        <div className='gate-mark'><KeyOutlined /></div>
        <h1>你的密码库，从这里开始</h1>
        <p className='gate-lead'>数据只保存在这台电脑，或由你选择的 WebDAV 同步。</p>
        <Radio.Group
          className='gate-mode'
          value={mode}
          onChange={event => { setMode(event.target.value); setError('') }}
          optionType='button'
          buttonStyle='solid'
          options={[
            { label: '本机密码库', value: 'local' },
            { label: '同步 uTools', value: 'utools' },
            { label: '连接 WebDAV', value: 'remote' }
          ]}
        />
        {mode === 'local' && <>
          <label className='field-label'>设置主密码</label><Input.Password size='large' autoComplete='new-password' value={master} onChange={event => setMaster(event.target.value)} placeholder='至少 8 个字符' />
          <label className='field-label'>再次输入</label><Input.Password size='large' autoComplete='new-password' value={confirm} onChange={event => setConfirm(event.target.value)} placeholder='再次输入以确认主密码' />
          <Button type='primary' size='large' block loading={busy} disabled={!master || !confirm} onClick={run}>创建本机密码库</Button>
          <div className='gate-note'><SafetyCertificateOutlined /> 主密码只用于解锁，不会保存在电脑上。</div>
        </>}
        {mode === 'utools' && <>
          {utoolsDetected?.webdavUrl && (
            <div className='utools-detected-card'>
              <div className='utools-detected-badge'>
                <CloudSyncOutlined /> 检测到本机 uTools 同步服务
              </div>
              <p>地址：<code>{utoolsDetected.webdavUrl}</code>{utoolsDetected.accountCount ? `（包含约 ${utoolsDetected.accountCount} 个账号）` : ''}</p>
              <Button size='small' onClick={() => {
                setUrl(utoolsDetected.webdavUrl)
                setMode('remote')
                setRemoteCreate(false)
                setError('')
              }}>一键载入 WebDAV 连接</Button>
            </div>
          )}

          <label className='field-label'>uTools 加密备份文件 (.json)</label>
          <div className='file-picker-row'>
            <Input size='large' readOnly value={utoolsFile?.fileName || ''} placeholder='请选择 uTools 导出的 JSON 备份文件' />
            <Button size='large' onClick={async () => {
              try {
                const picked = await desk.pickUtoolsFile()
                if (!picked.canceled && picked.filePath) {
                  setUtoolsFile(picked)
                  setError('')
                }
              } catch (err) {
                setError(err.message || '选择文件失败')
              }
            }}>选择文件</Button>
          </div>

          <label className='field-label'>原 uTools 开门密码</label>
          <Input.Password size='large' autoComplete='current-password' value={utoolsPassword} onChange={event => setUtoolsPassword(event.target.value)} placeholder='输入该备份文件的开门密码' />

          <div className='gate-checkbox-row'>
            <Checkbox checked={useSamePassword} onChange={event => setUseSamePassword(event.target.checked)}>
              沿用原开门密码作为新密码库主密码
            </Checkbox>
          </div>

          {!useSamePassword && <>
            <label className='field-label'>设置新主密码</label>
            <Input.Password size='large' autoComplete='new-password' value={master} onChange={event => setMaster(event.target.value)} placeholder='至少 8 个字符' />
            <label className='field-label'>再次输入新主密码</label>
            <Input.Password size='large' autoComplete='new-password' value={confirm} onChange={event => setConfirm(event.target.value)} placeholder='再次输入以确认主密码' />
          </>}

          <Button
            type='primary'
            size='large'
            block
            loading={busy}
            disabled={!utoolsFile || !utoolsPassword || (!useSamePassword && (!master || !confirm))}
            onClick={runUtoolsImport}
          >
            开始同步并初始化
          </Button>
          <div className='gate-note'><SafetyCertificateOutlined /> 源备份文件不会被修改，数据直接在本机转换为全新独立加密存储。</div>
        </>}
        {mode === 'remote' && <>
          <Radio.Group className='remote-mode' value={remoteCreate} onChange={event => setRemoteCreate(event.target.value)} options={[{ label: '连接已有密码库', value: false }, { label: '在 WebDAV 创建新库', value: true }]} />
          <label className='field-label'>WebDAV 目录</label><Input size='large' value={url} onChange={event => setUrl(event.target.value)} placeholder='https://nas.example.com/dav/passwords/' />
          <div className='gate-two'>
            <div><label className='field-label'>用户名</label><Input size='large' autoComplete='username' value={username} onChange={event => setUsername(event.target.value)} placeholder='WebDAV 用户名' /></div>
            <div><label className='field-label'>WebDAV 密码</label><Input.Password size='large' autoComplete='current-password' value={password} onChange={event => setPassword(event.target.value)} placeholder='WebDAV 密码' /></div>
          </div>
          <label className='field-label'>密码库主密码</label><Input.Password size='large' autoComplete='current-password' value={master} onChange={event => setMaster(event.target.value)} placeholder='输入此密码库的主密码' />
          {remoteCreate && <><label className='field-label'>再次输入主密码</label><Input.Password size='large' autoComplete='new-password' value={confirm} onChange={event => setConfirm(event.target.value)} placeholder='再次输入主密码确认' /></>}
          <div className='gate-checkbox-row'>
            <Checkbox checked={allowHttp} onChange={event => setAllowHttp(event.target.checked)}>允许受信任局域网 HTTP</Checkbox>
          </div>
          {allowHttp && <Alert type='warning' showIcon message='HTTP 会明文传输 WebDAV 凭据，仅供受信任的局域网使用。' />}
          <Button type='primary' size='large' block loading={busy} disabled={!url || !username || !password || !master || (remoteCreate && !confirm)} onClick={run}>{remoteCreate ? '创建并连接' : '连接并解锁'}</Button>
        </>}
        {error && <Alert className='gate-error' type='error' showIcon message={error} />}
      </section>
    </GateShell>
  )
}

function Unlock({ refresh, themeStyle }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async event => {
    event.preventDefault(); setError(''); setBusy(true)
    const secret = password; setPassword('')
    try { await desk.unlock(secret); await refresh() } catch (failure) { setError(failure.message || '解锁失败') } finally { setPassword(''); setBusy(false) }
  }
  return (
    <GateShell themeStyle={themeStyle}>
      <form className='gate-panel unlock-panel' onSubmit={submit}>
        <div className='gate-mark'><LockOutlined /></div><h1>密码库已锁定</h1><p className='gate-lead'>输入主密码，在本机解锁加密数据。</p>
        <label className='field-label'>主密码</label><Input.Password size='large' autoFocus autoComplete='current-password' value={password} onChange={event => setPassword(event.target.value)} placeholder='请输入密码库主密码' />
        {error && <Alert type='error' showIcon message={error} />}
        <Button htmlType='submit' type='primary' size='large' block loading={busy} disabled={!password}>解锁密码库</Button>
      </form>
    </GateShell>
  )
}

function AccountEditor({ value, groups, allVaultTags = [], onClose, onSaved }) {
  const [draft, setDraft] = useState(value)
  const [tags, setTags] = useState(() => extractTags(value?.remark))
  const [pureRemark, setPureRemark] = useState(() => getPureRemark(value?.remark))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (key, next) => setDraft(current => ({ ...current, [key]: next }))
  const save = async () => {
    setBusy(true); setError('')
    try {
      const finalRemark = combineRemarkAndTags(pureRemark, tags)
      const params = { ...draft, remark: finalRemark }
      if (draft.id) await desk.call('accounts.update', { ...params, expectedRev: draft.rev })
      else await desk.call('accounts.create', params)
      await onSaved(); onClose()
    } catch (failure) { setError(failure.message || '保存失败') } finally { setBusy(false) }
  }
  const groupOptions = (groups || []).map(group => ({
    value: group.id,
    label: (group.path || [group.name]).join(' / ')
  }))
  const tagOptions = (allVaultTags || []).map(t => {
    const name = typeof t === 'string' ? t : t.name
    return { value: name, label: `#${name}` }
  })

  return <Modal open centered width={560} title={draft.id ? '编辑账号' : '新增账号'} okText='保存账号' cancelText='取消' confirmLoading={busy} onCancel={onClose} onOk={save}>
    <div className='edit-grid'>
      <label>账号名称</label><Input autoFocus value={draft.title} onChange={event => set('title', event.target.value)} placeholder='例如：Gmail (个人)' />
      <label>分组</label><Select value={draft.groupId || undefined} onChange={groupId => set('groupId', groupId)} options={groupOptions} placeholder='选择分组' />
      <label>用户名</label><Input autoComplete='off' value={draft.username} onChange={event => set('username', event.target.value)} placeholder='邮箱、手机号或用户名' />
      <label>密码</label><Input.Password autoComplete='new-password' value={draft.password} onChange={event => set('password', event.target.value)} placeholder='请输入密码' />
      <label>网址</label><Input value={draft.link} onChange={event => set('link', event.target.value)} placeholder='https://' />
      <label>标签</label><Select mode='tags' value={tags} onChange={setTags} options={tagOptions} placeholder='输入或选择标签，回车添加' style={{ width: '100%' }} />
      <label>备注</label><Input.TextArea rows={3} value={pureRemark} onChange={event => setPureRemark(event.target.value)} placeholder='备注信息，如两步验证、安全提示等' />
    </div>
    {error && <Alert type='error' showIcon message={error} />}
  </Modal>
}

function Settings({ snapshot, onClose, refresh, onThemeChange }) {
  const [preferences, setPreferences] = useState({ shortcut: 'Ctrl+Shift+Space', startAtLogin: false, secureStorage: true, autoLockMode: 'time', autoLockMinutes: 5, autoLockAction: 'lock', themeStyle: 'windows' })
  const [autoLockMode, setAutoLockMode] = useState('time')
  const [autoLockMinutes, setAutoLockMinutes] = useState(5)
  const [autoLockAction, setAutoLockAction] = useState('lock')
  const [aiSettings, setAiSettings] = useState({ baseUrl: 'https://api.openai.com/v1', apiMode: 'responses', model: 'gpt-5', configured: false, keyConfigured: false, secureStorage: true })
  const [aiKeyDraft, setAiKeyDraft] = useState('')
  const [aiModels, setAiModels] = useState([])
  const [aiModelsBusy, setAiModelsBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [allowHttp, setAllowHttp] = useState(false)
  const [syncStatus, setSyncStatus] = useState(null)
  const [conflicts, setConflicts] = useState([])
  const [conflictDialog, setConflictDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({})
  const [shortcut, setShortcut] = useState('Ctrl+Shift+Space')

  useEffect(() => {
    desk.getPreferences().then(value => {
      setPreferences(value)
      setShortcut(value.shortcut)
      if (value.autoLockMode) setAutoLockMode(value.autoLockMode)
      if (value.autoLockMinutes) setAutoLockMinutes(Number(value.autoLockMinutes) || 5)
      if (value.autoLockAction) setAutoLockAction(value.autoLockAction)
      setUrl(snapshot.syncUrl || '')
    }).catch(() => {})
    desk.call('sync.status').then(status => { setSyncStatus(status); setUrl(status.url || ''); setUsername(status.username || '') }).catch(() => {})
    desk.ai.getSettings().then(setAiSettings).catch(() => {})
  }, [snapshot.syncUrl])
  const setSectionFeedback = (section, type, text) => {
    setFeedback(current => ({ ...current, [section]: text ? { type, text } : null }))
  }
  const renderSectionFeedback = section => {
    const item = feedback[section]
    return item && <Alert className='settings-feedback' type={item.type} showIcon message={item.text} />
  }
  const run = async (section, action) => {
    setBusy(true); setSectionFeedback(section, '', '')
    try { await action() } catch (failure) {
      setSectionFeedback(section, 'error', failure.message || '设置未能保存')
    } finally { setBusy(false) }
  }
  const updateThemeStyle = (nextStyle) => run('theme', async () => {
    const next = await desk.savePreferences({ themeStyle: nextStyle })
    setPreferences(current => ({ ...current, ...next, themeStyle: nextStyle }))
    setSectionFeedback('theme', 'success', '主题风格已应用')
    if (typeof onThemeChange === 'function') onThemeChange(nextStyle)
  })
  const saveAutoLock = () => run('lock', async () => {
    const next = await desk.setAutoLock({ mode: autoLockMode, minutes: autoLockMinutes, action: autoLockAction })
    setPreferences(current => ({ ...current, ...next }))
    setSectionFeedback('lock', 'success', '会话锁定设置已保存')
  })
  const saveWebdav = () => run('webdav', async () => {
    const method = syncStatus && syncStatus.enabled ? 'sync.configure' : 'sync.enable'
    const next = await desk.call(method, { url, username, password, allowHttp })
    setPassword(''); setSyncStatus(next); setSectionFeedback('webdav', 'success', 'WebDAV 同步设置已保存'); await refresh()
  })
  const updateShortcut = () => run('shortcut', async () => {
    const value = await desk.setShortcut(shortcut)
    setShortcut(value); setPreferences(current => ({ ...current, shortcut: value })); setSectionFeedback('shortcut', 'success', '快捷键已更新')
  })
  const updateStartup = checked => run('startup', async () => {
    const next = await desk.setStartup(checked)
    setPreferences(current => ({ ...current, startAtLogin: next }))
    setSectionFeedback('startup', 'success', next ? '已开启开机启动' : '已关闭开机启动')
  })
  const disconnect = () => run('webdav', async () => { const next = await desk.call('sync.disconnect'); setSyncStatus(next); setSectionFeedback('webdav', 'success', '已暂停同步，本机密码库仍可使用') })
  const loadConflicts = () => run('webdav', async () => { setConflicts(await desk.call('sync.conflicts')); setConflictDialog(true) })
  const keepConflict = (conflict, index) => run('webdav', async () => {
    setSyncStatus(await desk.call('sync.resolve', { id: conflict.id, fingerprint: conflict.fingerprint, index }))
    const remaining = await desk.call('sync.conflicts')
    setConflicts(remaining)
    if (!remaining.length) setConflictDialog(false)
    await refresh()
    setSectionFeedback('webdav', 'success', '已保留所选版本')
  })
  const saveAiSettings = () => run('ai', async () => {
    const next = await desk.ai.saveSettings({ ...aiSettings, apiKey: aiKeyDraft })
    setAiSettings(next); setAiKeyDraft(''); setSectionFeedback('ai', 'success', 'AI 设置已保存')
  })
  const clearAiApiKey = () => run('ai', async () => {
    const next = await desk.ai.saveSettings({ ...aiSettings, clearApiKey: true })
    setAiSettings(next); setAiKeyDraft(''); setSectionFeedback('ai', 'success', '已清除保存的 AI API Key')
  })
  const loadAiModels = async () => {
    setAiModelsBusy(true); setSectionFeedback('ai', '', '')
    try {
      const result = await desk.ai.listModels({ ...aiSettings, apiKey: aiKeyDraft, refresh: true })
      setAiModels(result.models || [])
      if (result.defaultModel && (!aiSettings.model || (aiSettings.apiMode === 'cli_codex' && !result.models.includes(aiSettings.model)))) {
        setAiSettings(current => ({ ...current, model: result.defaultModel }))
      }
      setSectionFeedback('ai', 'success', result.version
        ? `已读取 ${result.models.length} 个 Codex CLI 模型（${result.version}）`
        : `已读取 ${result.models.length} 个可用模型`)
    } catch (failure) { setSectionFeedback('ai', 'error', failure.message || '读取模型失败') } finally { setAiModelsBusy(false) }
  }
  useEffect(() => {
    if (aiSettings.apiMode !== 'cli_codex') {
      setAiModels([])
      setFeedback(current => ({ ...current, ai: null }))
      return undefined
    }
    let active = true
    setFeedback(current => ({ ...current, ai: null }))
    setAiModelsBusy(true)
    desk.ai.listModels({ apiMode: 'cli_codex', refresh: false }).then(result => {
      if (!active) return
      setAiModels(result.models || [])
      setAiSettings(current => {
        if (current.apiMode !== 'cli_codex') return current
        const model = result.models?.includes(current.model) ? current.model : (result.defaultModel || current.model)
        return model === current.model ? current : { ...current, model }
      })
    }).catch(failure => {
      if (active) setSectionFeedback('ai', 'error', failure.message || '读取 Codex CLI 模型失败')
    }).finally(() => { if (active) setAiModelsBusy(false) })
    return () => { active = false }
  }, [aiSettings.apiMode])

  return <Modal open centered width={640} title='应用设置' footer={null} onCancel={onClose}>
    <div className='settings-body'>
      <section className='settings-section desktop-ai-settings'><h3><RobotOutlined /> AI 管理</h3>
        <p className='settings-help'>AI 只接收你选定范围内的标题、用户名、网址、备注和分组。密码不会发送；改密只在本机预览后写入。</p>
        <label>AI 接口</label>
        <Select value={aiSettings.apiMode} onChange={apiMode => setAiSettings(current => ({ ...current, apiMode }))} options={[
          { value: 'cli_codex', label: 'Codex CLI（本地）' },
          { value: 'responses', label: 'Responses API' },
          { value: 'chat_completions', label: 'Chat Completions' }
        ]} />
        {aiSettings.apiMode === 'cli_codex'
          ? <Alert className='settings-alert' type='info' showIcon message='使用此电脑已安装并登录的 Codex CLI 及其当前账户配置。AI 在独立临时目录以只读沙箱运行；密码和 TOTP 不会发送。首次自动读取模型，之后可手动刷新。' />
          : <><label>服务地址</label><Input value={aiSettings.baseUrl} onChange={event => setAiSettings(current => ({ ...current, baseUrl: event.target.value }))} placeholder='https://api.openai.com/v1' />
            <label>API Key</label><Input.Password autoComplete='new-password' value={aiKeyDraft} onChange={event => setAiKeyDraft(event.target.value)} placeholder={aiSettings.keyConfigured ? '已保存；留空则保留现有密钥' : '仅保存在 Windows 用户安全存储中'} /></>}
        <label>模型</label>
        <div className='desktop-ai-model-row'>{aiSettings.apiMode === 'cli_codex'
          ? <Select showSearch optionFilterProp='label' value={aiSettings.model || undefined} onChange={model => setAiSettings(current => ({ ...current, model }))} options={aiModels.map(model => ({ value: model, label: model }))} placeholder='搜索并选择 Codex CLI 模型' />
          : <><Input value={aiSettings.model} onChange={event => setAiSettings(current => ({ ...current, model: event.target.value }))} placeholder='输入模型名称' list='desktop-ai-model-list' /><datalist id='desktop-ai-model-list'>{aiModels.map(model => <option key={model} value={model} />)}</datalist></>}
          <Button loading={aiModelsBusy} onClick={loadAiModels}>{aiSettings.apiMode === 'cli_codex' ? '刷新模型' : '读取模型'}</Button></div>
        <div className='settings-actions'>
          <Button type='primary' loading={busy} onClick={saveAiSettings}>保存 AI 设置</Button>
          {aiSettings.apiMode !== 'cli_codex' && aiSettings.keyConfigured && <Button danger loading={busy} onClick={clearAiApiKey}>清除 API Key</Button>}
          {aiSettings.configured && <Tag color='green'>{aiSettings.apiMode === 'cli_codex' ? '本地 CLI' : '已配置'}</Tag>}
        </div>
        {renderSectionFeedback('ai')}
        {aiSettings.apiMode !== 'cli_codex' && !aiSettings.secureStorage && <Alert className='settings-alert' type='warning' showIcon message='Windows 安全存储不可用，API Key 仅保留在当前应用进程；退出后需重新输入。' />}
      </section>
      <section className='settings-section'><h3><CloudSyncOutlined /> WebDAV 双向同步</h3>
        <p className='settings-help'>同步协议兼容 Android 配套 App 和 Edge 独立密码库。</p>
        {syncStatus && <div className='sync-facts'><span>同步状态</span><b>{syncStatus.enabled ? '已连接' : '仅本机'}</b><span>待上传 / 冲突</span><b>{syncStatus.pending} / {syncStatus.conflicts}{syncStatus.conflicts > 0 && <Button type='link' size='small' onClick={loadConflicts}>处理冲突</Button>}</b><span>最近成功</span><b>{syncStatus.lastSuccess ? new Date(syncStatus.lastSuccess).toLocaleString('zh-CN') : '尚未同步'}</b></div>}
        {syncStatus?.requiresCredentials && <Alert type='warning' showIcon message='请重新输入 WebDAV 密码后继续同步。' />}
        <label>WebDAV 目录</label><Input value={url} onChange={event => setUrl(event.target.value)} placeholder='https://nas.example.com/dav/passwords/' />
        <div className='gate-two'><div><label>用户名</label><Input autoComplete='username' value={username} onChange={event => setUsername(event.target.value)} /></div><div><label>WebDAV 密码</label><Input.Password autoComplete='new-password' value={password} onChange={event => setPassword(event.target.value)} /></div></div>
        <Checkbox checked={allowHttp} onChange={event => setAllowHttp(event.target.checked)}>允许受信任局域网 HTTP</Checkbox>
        {allowHttp && <Alert type='warning' showIcon message='HTTP 会明文传输 WebDAV 凭据。' />}
        <div className='settings-actions'>
          <Button type='primary' loading={busy} disabled={!url || !username || !password} onClick={saveWebdav}>{syncStatus?.enabled ? '验证并更新连接' : '启用同步'}</Button>
          {syncStatus?.enabled && <><Button loading={busy} onClick={() => run('webdav', async () => { setSyncStatus(await desk.call('sync.run')); await refresh(); setSectionFeedback('webdav', 'success', '同步完成') })}>立即同步</Button><Button loading={busy} onClick={disconnect}>暂停同步</Button></>}
        </div>
        {renderSectionFeedback('webdav')}
        {!preferences.secureStorage && <Alert className='settings-alert' type='info' showIcon message='Windows 安全存储不可用，WebDAV 密码仅保留在当前会话；下次启动需重新输入。' />}
      </section>
      <section className='settings-section'><h3><LockOutlined /> 会话安全与超时锁定</h3>
        <p className='settings-help'>设置无操作或离开电脑时的自动保护策略，防止他人查看密码库。</p>
        <label>锁定方式</label>
        <Select
          value={autoLockMode}
          onChange={value => setAutoLockMode(value)}
          options={[
            { value: 'time', label: '经过一段时间（无操作自动锁定）' },
            { value: 'immediately', label: '立即锁定（窗口最小化或关闭至托盘时）' },
            { value: 'system-lock', label: '系统锁定时（Windows 锁屏时锁定）' },
            { value: 'never', label: '从不（仅退出应用或手动锁定时）' }
          ]}
        />
        {autoLockMode === 'time' && <>
          <label style={{ marginTop: 10 }}>无操作时长</label>
          <Select
            value={AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? autoLockMinutes : 'custom'}
            onChange={value => setAutoLockMinutes(value === 'custom' ? (AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? 30 : autoLockMinutes) : value)}
            options={[
              ...AUTO_LOCK_MINUTES.map(minutes => ({ value: minutes, label: minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时` })),
              { value: 'custom', label: '自定义' }
            ]}
          />
          {!AUTO_LOCK_MINUTES.includes(autoLockMinutes) && <div className='settings-lock-custom'>
            <InputNumber
              aria-label='自定义小时'
              min={0}
              max={24}
              step={1}
              precision={0}
              value={Math.floor(autoLockMinutes / 60)}
              onChange={val => {
                const h = Math.max(0, Math.min(24, Number(val) || 0))
                const m = autoLockMinutes % 60
                setAutoLockMinutes(Math.max(1, Math.min(1440, h * 60 + m)))
              }}
            />
            <span>小时</span>
            <InputNumber
              aria-label='自定义分钟'
              min={0}
              max={59}
              step={1}
              precision={0}
              value={autoLockMinutes % 60}
              onChange={val => {
                const h = Math.floor(autoLockMinutes / 60)
                const m = Math.max(0, Math.min(59, Number(val) || 0))
                setAutoLockMinutes(Math.max(1, Math.min(1440, h * 60 + m)))
              }}
            />
            <span>分钟</span>
          </div>}
          <p className='settings-help' style={{ marginTop: 6 }}>可设 1 分钟至 24 小时；计时从最后一次密码库操作开始。</p>
        </>}
        {autoLockMode === 'immediately' && <p className='settings-help' style={{ marginTop: 6 }}>窗口最小化或关闭至系统托盘时立即锁定密码库。</p>}
        {autoLockMode === 'system-lock' && <p className='settings-help' style={{ marginTop: 6 }}>检测到 Windows 系统锁屏或屏幕保护启动时执行所选操作。</p>}
        {autoLockMode === 'never' && <p className='settings-help' style={{ marginTop: 6 }}>不按空闲时间或窗口隐藏自动锁定；完全退出应用仍会清除内存会话。</p>}

        <label style={{ marginTop: 10 }}>超时操作</label>
        <Select
          value={autoLockAction}
          onChange={value => setAutoLockAction(value)}
          options={[
            { value: 'lock', label: '锁定（保留本地密码库，重新输入主密码解锁）' },
            { value: 'logout', label: '登出（清除本地密码库和临时会话）' }
          ]}
        />
        {autoLockAction === 'lock'
          ? <p className='settings-help' style={{ marginTop: 6 }}>锁定后输入主密码即可快速解锁。</p>
          : <Alert className='settings-alert' type='warning' showIcon message='超时触发登出会清除本机已解密会话与本地密码库缓存；之后需要重新初始化或连接 WebDAV。' />}

        <div className='settings-actions'>
          <Button type='primary' loading={busy} onClick={saveAutoLock}>保存锁定设置</Button>
        </div>
        {renderSectionFeedback('lock')}
      </section>
      <section className='settings-section'><h3><SkinOutlined /> 外观与主题风格</h3>
        <div className='setting-row'>
          <div>
            <b>界面风格</b>
            <p>设置应用界面的排印字体、色彩氛围与排版质感。</p>
          </div>
          <Select
            style={{ width: 230 }}
            value={preferences.themeStyle || 'windows'}
            disabled={busy}
            onChange={value => updateThemeStyle(value)}
            options={[
              { value: 'windows', label: '纸本文册（Windows 经典 · 古典账册）' },
              { value: 'extension', label: '题名检阅（扩展风格 · 现代卡片双栏）' },
              { value: 'classic', label: '极简灰白（uTools 原生风格）' }
            ]}
          />
        </div>
        {renderSectionFeedback('theme')}
      </section>
      <section className='settings-section'><h3><SafetyCertificateOutlined /> Windows 快捷设置</h3>
        <div className='setting-row'><div><b>开机启动</b><p>登录 Windows 时自动运行墨匣密码管理器。</p></div><Switch checked={preferences.startAtLogin} loading={busy} onChange={updateStartup} /></div>
        {renderSectionFeedback('startup')}
        <div className='shortcut-row'><div><b>全局快速选择快捷键</b><p>一键唤起账号快速选择浮窗，仅复制你选择的字段。</p></div><Input value={shortcut} placeholder='例如 Ctrl+Alt+P' onChange={event => setShortcut(event.target.value)} /><Button loading={busy} onClick={updateShortcut}>保存</Button></div>
        {renderSectionFeedback('shortcut')}
      </section>
    </div>
    <Modal open={conflictDialog} title='处理同步冲突' footer={null} width={620} onCancel={() => setConflictDialog(false)}>
      <p>每条冲突选择一个要保留的版本；其他版本将不再作为当前记录。</p>
      {renderSectionFeedback('webdav')}
      <div className='conflict-list'>{conflicts.map(conflict => <section key={conflict.id}><b>{conflict.id.startsWith('group/') ? '分组' : '账号'}冲突</b>{conflict.versions.map((version, index) => <div className='conflict-version' key={index}><span>{version.deleted ? '此版本删除了记录' : version.title || version.name || '未命名账号'}<small>{version.username || ''} {version.updateAt ? new Date(version.updateAt).toLocaleString('zh-CN') : ''}</small></span><Button loading={busy} onClick={() => keepConflict(conflict, index)}>保留此版本</Button></div>)}</section>)}</div>
      {!conflicts.length && <Empty description='没有待处理冲突' />}
    </Modal>
  </Modal>
}

function QuickPicker({ accounts, onClose }) {
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState('')
  const rows = accounts.filter(item => [item.title, item.username, item.link, ...(item.groupPath || [])].join('\n').toLocaleLowerCase().includes(query.toLocaleLowerCase()))
  const copy = async (account, field) => {
    setBusy(account.id + field)
    try {
      await desk.copyAccountField(account.id, field)
      message.success(field === 'password' ? '密码已复制，30 秒后清理剪贴板' : '用户名已复制')
      onClose()
    } catch (failure) { message.error(failure.message || '复制失败') } finally { setBusy('') }
  }
  return <Modal open title='快速选择账号' footer={null} width={560} onCancel={onClose}>
    <Input autoFocus prefix={<SearchOutlined />} value={query} onChange={event => setQuery(event.target.value)} placeholder='搜索账号名称、用户名或网址' />
    <div className='quick-list'>{rows.slice(0, 30).map(account => <div className='quick-row' key={account.id}><div><strong>{account.title}</strong><span>{account.username || '未填写用户名'}　{account.link}</span></div><Button loading={busy === account.id + 'username'} icon={<CopyOutlined />} disabled={!account.username} onClick={() => copy(account, 'username')}>用户名</Button><Button loading={busy === account.id + 'password'} icon={<KeyOutlined />} onClick={() => copy(account, 'password')}>密码</Button></div>)}</div>
    {!rows.length && <Empty description='没有匹配的账号' />}
    <div className='quick-foot'>仅复制到剪贴板，不会自动输入或提交。</div>
  </Modal>
}

// 新建与重命名分组弹窗
function GroupModal({ open, mode, initialName, parentId, initialIcon = '', groupId, eligibleParents = [], onClose, onSubmit }) {
  const [name, setName] = useState(initialName || '')
  const [selectedParent, setSelectedParent] = useState(parentId || '')
  const [selectedIcon, setSelectedIcon] = useState(initialIcon || '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setName(initialName || '')
    setSelectedParent(parentId || '')
    setSelectedIcon(initialIcon || '')
  }, [open, initialName, parentId, initialIcon])

  const handleOk = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSubmit(name.trim(), selectedParent || '', selectedIcon || '')
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const parentOptions = [
    { value: '', label: '无（作为顶级分组）' },
    ...eligibleParents.map(g => ({
      value: g.id,
      label: (g.path || [g.name]).join(' / ')
    }))
  ]

  const activeIconLabel = selectedIcon
    ? (GROUP_ICON_OPTIONS.find(o => o.key === selectedIcon)?.label || '自定义')
    : '自动推荐'

  return (
    <Modal
      open={open}
      title={mode === 'edit' ? '重命名 / 编辑分组' : '新建分组'}
      okText={mode === 'edit' ? '保存' : '创建分组'}
      cancelText='取消'
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleOk}
      width={480}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>分组名称</label>
          <Input
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder='例如：开发工具、生活日常'
            maxLength={100}
            onPressEnter={handleOk}
          />
        </div>

        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <label style={{ fontSize: 13, fontWeight: 600 }}>分组图标（可选）</label>
            <span style={{ fontSize: 12, color: '#8c8273' }}>当前：{activeIconLabel}</span>
          </div>
          <div className='group-icon-selector'>
            {GROUP_ICON_OPTIONS.map(opt => {
              const IconComp = opt.Component
              const isSelected = (selectedIcon || '') === opt.key
              return (
                <Tooltip key={opt.key || 'auto'} title={opt.label}>
                  <button
                    type='button'
                    className={'group-icon-option' + (isSelected ? ' active' : '')}
                    onClick={() => setSelectedIcon(opt.key)}
                  >
                    <IconComp />
                    {opt.key === '' && <span className='auto-text'>自动</span>}
                  </button>
                </Tooltip>
              )
            })}
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>上级分组（可选）</label>
          <Select
            value={selectedParent}
            onChange={setSelectedParent}
            options={parentOptions}
            placeholder='选择上级分组'
            style={{ width: '100%' }}
          />
        </div>
      </div>
    </Modal>
  )
}

// 分组删除与内容迁移弹窗
function GroupDeleteModal({ open, targetGroup, eligibleTargets = [], onClose, onConfirm }) {
  const [targetId, setTargetId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (eligibleTargets.length > 0) {
      setTargetId(eligibleTargets[0].id)
    }
  }, [eligibleTargets])

  if (!targetGroup) return null

  const targetOptions = eligibleTargets.map(g => ({
    value: g.id,
    label: (g.path || [g.name]).join(' / ')
  }))

  const handleOk = async () => {
    setBusy(true)
    try {
      await onConfirm(targetId)
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`删除分组「${targetGroup.name}」`}
      okText='确认迁移并删除'
      okButtonProps={{ danger: true }}
      cancelText='取消'
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleOk}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
        <Alert
          type='warning'
          showIcon
          message='分组内包含账号或子分组'
          description='为了保障数据安全，系统要求先将当前直属账号迁移到其他分组，该分组下的所有子分组将自动提升为顶级分组。'
        />
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            将该分组下的直属账号移至：
          </label>
          <Select
            value={targetId}
            onChange={setTargetId}
            options={targetOptions}
            placeholder='选择目标分组'
            style={{ width: '100%' }}
          />
        </div>
      </div>
    </Modal>
  )
}

// 标签管理弹窗（支持搜索、重命名、全库安全删除标签）
function TagManagerModal({ open, onClose, tags = [], accounts = [], onSelectTag, onRefresh }) {
  const [search, setSearch] = useState('')
  const [editingTag, setEditingTag] = useState(null)
  const [busy, setBusy] = useState(false)

  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return tags
    return tags.filter(t => t.name.toLowerCase().includes(q))
  }, [tags, search])

  const handleRenameTag = async () => {
    if (!editingTag || !editingTag.newName.trim()) return
    const oldName = editingTag.oldName.trim()
    const newName = editingTag.newName.trim().replace(/^#/, '')
    if (oldName === newName) { setEditingTag(null); return }

    const targetAccounts = (accounts || []).filter(a => extractTags(a.remark).includes(oldName))
    if (!targetAccounts.length) {
      message.info('没有关联该标签的账号')
      setEditingTag(null)
      return
    }

    setBusy(true)
    try {
      for (const acc of targetAccounts) {
        const curTags = extractTags(acc.remark)
        const updatedTags = curTags.map(t => t === oldName ? newName : t)
        const pure = getPureRemark(acc.remark)
        const newRemark = combineRemarkAndTags(pure, updatedTags)
        await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
      }
      message.success(`已将标签 #${oldName} 重命名为 #${newName}（已同步更新 ${targetAccounts.length} 个账号）`)
      setEditingTag(null)
      if (onRefresh) await onRefresh()
    } catch (err) {
      message.error(err.message || '重命名标签失败')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTag = (tagName, count) => {
    Modal.confirm({
      title: `删除标签 #${tagName}`,
      content: `确定从所有 ${count} 个关联账号中移除标签「#${tagName}」吗？账号的备注文本将完整保留。`,
      okText: '确认移除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        const targetAccounts = (accounts || []).filter(a => extractTags(a.remark).includes(tagName))
        if (!targetAccounts.length) return
        setBusy(true)
        try {
          for (const acc of targetAccounts) {
            const curTags = extractTags(acc.remark).filter(t => t !== tagName)
            const pure = getPureRemark(acc.remark)
            const newRemark = combineRemarkAndTags(pure, curTags)
            await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
          }
          message.success(`已从 ${targetAccounts.length} 个账号中移除标签 #${tagName}`)
          if (onRefresh) await onRefresh()
        } catch (err) {
          message.error(err.message || '移除标签失败')
        } finally {
          setBusy(false)
        }
      }
    })
  }

  return (
    <Modal open={open} title='标签管理中心' footer={null} width={520} onCancel={onClose}>
      <div className='tag-manager-shell'>
        <p className='tags-lead'>统一查看、重命名或安全清理标签。修改将直接同步至关联账号：</p>
        <div style={{ marginBottom: 14 }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#8c8273' }} />}
            placeholder='搜索标签名称...'
            value={search}
            onChange={e => setSearch(e.target.value)}
            allowClear
          />
        </div>

        <div className='tag-manager-list' style={{ maxHeight: 360, overflowY: 'auto' }}>
          {filteredTags.map(tag => (
            <div className='tag-item-card' key={tag.name}>
              <div
                className='tag-item-info'
                onClick={() => { onSelectTag(tag.name); onClose() }}
                title='点击按此标签快速筛选'
              >
                <Tag color='volcano' className='tag-badge'>
                  <TagOutlined style={{ marginRight: 4 }} />
                  #{tag.name}
                </Tag>
                <span className='tag-count-text'>{tag.count} 个账号</span>
              </div>
              <div className='tag-item-actions'>
                <Button size='small' type='link' onClick={() => { onSelectTag(tag.name); onClose() }}>
                  筛选
                </Button>
                <Button
                  size='small'
                  type='text'
                  icon={<EditOutlined />}
                  title='重命名标签'
                  onClick={() => setEditingTag({ oldName: tag.name, newName: tag.name })}
                />
                <Button
                  size='small'
                  type='text'
                  danger
                  icon={<DeleteOutlined />}
                  title='从所有账号中移除此标签'
                  onClick={() => handleDeleteTag(tag.name, tag.count)}
                />
              </div>
            </div>
          ))}

          {!filteredTags.length && (
            <Empty description={search ? '没有找到匹配的标签' : '暂无标签数据。在编辑账号时添加标签即可在这里统一分类'} />
          )}
        </div>
      </div>

      {editingTag && (
        <Modal
          open
          title={`重命名标签 #${editingTag.oldName}`}
          okText='确认重命名'
          cancelText='取消'
          confirmLoading={busy}
          onCancel={() => setEditingTag(null)}
          onOk={handleRenameTag}
        >
          <p style={{ color: '#685f50', fontSize: 13, marginBottom: 12 }}>
            输入新的标签名称，关联该标签的账号备注将自动同步替换：
          </p>
          <Input
            autoFocus
            prefix='#'
            value={editingTag.newName}
            onChange={e => setEditingTag(cur => ({ ...cur, newName: e.target.value }))}
            placeholder='输入新标签名称'
            maxLength={50}
            onPressEnter={handleRenameTag}
          />
        </Modal>
      )}
    </Modal>
  )
}

// 批量打标签 / 移除标签弹窗
function BatchTagModal({ open, onClose, selectedIds = new Set(), accounts = [], allVaultTags = [], onRefresh }) {
  const [tagsToAdd, setTagsToAdd] = useState([])
  const [tagsToRemove, setTagsToRemove] = useState([])
  const [busy, setBusy] = useState(false)

  const selectedAccounts = useMemo(() => {
    return (accounts || []).filter(a => selectedIds.has(a.id))
  }, [accounts, selectedIds])

  // 已选账号中包含的所有现有标签
  const existingTagsOnSelected = useMemo(() => {
    const set = new Set()
    selectedAccounts.forEach(a => {
      extractTags(a.remark).forEach(t => set.add(t))
    })
    return Array.from(set).map(t => ({ value: t, label: `#${t}` }))
  }, [selectedAccounts])

  const allTagOptions = useMemo(() => {
    return (allVaultTags || []).map(t => {
      const name = typeof t === 'string' ? t : t.name
      return { value: name, label: `#${name}` }
    })
  }, [allVaultTags])

  const handleApply = async () => {
    if (!tagsToAdd.length && !tagsToRemove.length) {
      onClose()
      return
    }

    setBusy(true)
    try {
      for (const acc of selectedAccounts) {
        let curTags = extractTags(acc.remark)
        if (tagsToAdd.length) {
          curTags = Array.from(new Set([...curTags, ...tagsToAdd.map(t => t.replace(/^#/, ''))]))
        }
        if (tagsToRemove.length) {
          const removeSet = new Set(tagsToRemove.map(t => t.replace(/^#/, '')))
          curTags = curTags.filter(t => !removeSet.has(t))
        }
        const pure = getPureRemark(acc.remark)
        const newRemark = combineRemarkAndTags(pure, curTags)
        await desk.call('accounts.update', { id: acc.id, expectedRev: acc.rev, remark: newRemark })
      }
      message.success(`已为选中的 ${selectedAccounts.length} 个账号批量更新标签`)
      if (onRefresh) await onRefresh()
      onClose()
    } catch (err) {
      message.error(err.message || '批量更新标签失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={`为所选 ${selectedAccounts.length} 个账户批量设置标签`}
      okText='应用标签变更'
      cancelText='取消'
      confirmLoading={busy}
      onCancel={onClose}
      onOk={handleApply}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            添加标签（追加到所选账号）：
          </label>
          <Select
            mode='tags'
            value={tagsToAdd}
            onChange={setTagsToAdd}
            options={allTagOptions}
            placeholder='输入新标签或选择已有标签，按回车添加'
            style={{ width: '100%' }}
          />
        </div>

        {existingTagsOnSelected.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
              移除标签（从所选账号中扣除）：
            </label>
            <Select
              mode='multiple'
              value={tagsToRemove}
              onChange={setTagsToRemove}
              options={existingTagsOnSelected}
              placeholder='选择要从所选账号中移除的标签'
              style={{ width: '100%' }}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}

function App() {
  const [snapshot, setSnapshot] = useState({ initialized: false, unlocked: false, connection: 'loading', groups: [], accounts: [] })
  const [syncStatus, setSyncStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [themeStyle, setThemeStyle] = useState('windows')

  useEffect(() => {
    desk.getPreferences().then(prefs => {
      if (prefs && prefs.themeStyle) setThemeStyle(prefs.themeStyle)
    }).catch(() => {})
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
  const [groupModal, setGroupModal] = useState({ open: false, mode: 'create', groupId: '', initialName: '', parentId: '', initialIcon: '' })
  const [groupDeleteModal, setGroupDeleteModal] = useState({ open: false, targetGroup: null, moveAccountsTo: '' })
  const [trashList, setTrashList] = useState([]) // 本地回收站
  const [editor, setEditor] = useState(null)
  const [settings, setSettings] = useState(false)
  const [aiDialogOpen, setAiDialogOpen] = useState(false)
  const [aiDialogSettings, setAiDialogSettings] = useState(null)
  const [quick, setQuick] = useState(false)
  const [migration, setMigration] = useState(false)
  const [oldPassword, setOldPassword] = useState('')
  const [migrationBusy, setMigrationBusy] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [bulkGroup, setBulkGroup] = useState(undefined)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [sort, setSort] = useState({ field: 'lastUsedAt', direction: 'desc' })
  const [page, setPage] = useState(1)
  const [revealedPassword, setRevealedPassword] = useState('')
  const [revealing, setRevealing] = useState(false)
  const pageSize = 500
  const searchRef = useRef(null)
  const groupTabsRef = useRef(null)
  const [tabScroll, setTabScroll] = useState({ left: false, right: false })
  const groupTabsSignature = JSON.stringify((snapshot.groups || []).map(group => [group.id, group.name]))

  // 从本地 localStorage 加载回收站
  useEffect(() => {
    try {
      const stored = localStorage.getItem('utpm_desktop_trash')
      if (stored) setTrashList(JSON.parse(stored))
    } catch (_) {}
  }, [])

  const saveTrash = nextList => {
    setTrashList(nextList)
    try { localStorage.setItem('utpm_desktop_trash', JSON.stringify(nextList)) } catch (_) {}
  }

  const refresh = useCallback(async () => {
    try {
      const statusData = await desk.status()
      setSnapshot(statusData)
      if (statusData.unlocked) {
        try { setSyncStatus(await desk.call('sync.status')) } catch (_) { setSyncStatus(null) }
      } else {
        setSyncStatus(null)
      }
    } catch (failure) {
      setSnapshot({ initialized: true, unlocked: false, connection: 'storage-error', groups: [], accounts: [], error: failure.message || '读取密码库状态失败' })
      message.error(failure.message || '读取密码库状态失败')
    } finally { setLoading(false) }
  }, [])

  const openAiManager = async () => {
    try {
      const config = await desk.ai.getSettings()
      setAiDialogSettings(config)
      setAiDialogOpen(true)
    } catch (failure) { message.error(failure.message || '无法打开 AI 管理') }
  }

  const recoverAiVault = async () => {
    try {
      const recovered = await desk.ai.recover()
      if (recovered) message.success('已恢复上次中断的 AI 调整')
      await refresh()
    } catch (failure) { message.error(failure.message || 'AI 调整恢复失败，请重新解锁后重试') }
  }

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 5000)
    const off = desk.onEvent(event => {
      if (event === 'quick-picker') refresh().then(() => setQuick(true))
      if (event === 'locked') { setQuick(false); setAiDialogOpen(false); refresh() }
      if (event === 'state-changed') refresh()
    })
    return () => { clearInterval(timer); off() }
  }, [refresh])

  useEffect(() => {
    const onKeyDown = event => {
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
  }, [detailOpen])

  useEffect(() => { setPage(1) }, [groupId, favoritesOnly, viewTrash, tagFilters, query, sort])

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
      setTabScroll(current => current.left === next.left && current.right === next.right ? current : next)
    }
    update()
    element.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    Array.from(element.children).forEach(child => observer.observe(child))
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
      else if (tabRect.right > navRect.right - 42) element.scrollBy({ left: tabRect.right - navRect.right + 46, behavior })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [groupId, favoritesOnly, viewTrash, groupTabsSignature, loading])

  const scrollGroupTabs = direction => {
    const element = groupTabsRef.current
    if (element) element.scrollBy({ left: direction * Math.max(220, element.clientWidth * 0.58), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  // 构建分组树与扁平列表
  const { roots: groupRoots, byId: groupsById } = useMemo(() => {
    return buildGroupHierarchy(snapshot.groups || [])
  }, [snapshot.groups])

  const visibleGroupList = useMemo(() => {
    return flattenGroupTree(groupRoots, collapsedGroupIds)
  }, [groupRoots, collapsedGroupIds])

  // 用于下拉框的分组选项（带完整层级路径，如：开发 / 服务器）
  const flatGroupOptions = useMemo(() => {
    return flattenGroupTree(groupRoots, new Set()).map(g => ({
      id: g.id,
      name: g.name,
      path: g.path || [g.name],
      parentId: g.parentId
    }))
  }, [groupRoots])

  // 提取所有标签统计（按出现频次降序）
  const allTags = useMemo(() => {
    const counts = new Map()
    ;(snapshot.accounts || []).forEach(account => {
      extractTags(account.remark).forEach(name => {
        counts.set(name, (counts.get(name) || 0) + 1)
      })
    })
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }, [snapshot.accounts])

  // 可见账号列表（支持回收站、常用、多级分组子树、多标签交集、搜索）
  const visibleAccounts = useMemo(() => {
    if (viewTrash) {
      return trashList.filter(account =>
        [account.title, account.username, account.link, account.remark].join('\n').toLocaleLowerCase().includes(query.toLocaleLowerCase())
      )
    }

    const descendantGroupIds = groupId ? getDescendantGroupIds(groupId, groupsById) : null

    const filtered = (snapshot.accounts || []).filter(account => {
      if (favoritesOnly && !account.favorite) return false
      if (groupId && (!descendantGroupIds || !descendantGroupIds.has(account.groupId))) return false
      if (tagFilters.length > 0) {
        const accTags = extractTags(account.remark)
        if (!tagFilters.every(t => accTags.includes(t))) return false
      }
      if (query) {
        const pool = [account.title, account.username, account.link, account.remark, ...(account.groupPath || [])].join('\n').toLocaleLowerCase()
        if (!pool.includes(query.toLocaleLowerCase())) return false
      }
      return true
    })

    return filtered.sort((left, right) => {
      const a = sort.field === 'lastUsedAt' ? (left.lastUsedAt || 0) : sort.field === 'createAt' ? (left.createAt || 0) : (left[sort.field] || '')
      const b = sort.field === 'lastUsedAt' ? (right.lastUsedAt || 0) : sort.field === 'createAt' ? (right.createAt || 0) : (right[sort.field] || '')
      const result = String(a).localeCompare(String(b), 'zh-CN', { numeric: true, sensitivity: 'base' })
      return sort.direction === 'asc' ? result : -result
    })
  }, [snapshot.accounts, viewTrash, trashList, groupId, groupsById, favoritesOnly, tagFilters, query, sort])

  // 标签过滤辅助
  const toggleTagFilter = tag => setTagFilters(cur => cur.includes(tag) ? cur.filter(t => t !== tag) : [...cur, tag])
  const removeTagFilter = tag => setTagFilters(cur => cur.filter(t => t !== tag))
  const clearTagFilters = () => setTagFilters([])

  // 分组折叠展开
  const toggleExpandGroup = (id, e) => {
    if (e) e.stopPropagation()
    setCollapsedGroupIds(cur => {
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

  const openEditGroupModal = group => {
    setGroupModal({ open: true, mode: 'edit', groupId: group.id, initialName: group.name, parentId: group.parentId || '', initialIcon: group.icon || '' })
  }

  const handleGroupModalSubmit = async (name, parentId, icon = '') => {
    if (!name.trim()) return
    try {
      if (groupModal.mode === 'create') {
        await desk.call('groups.create', { name: name.trim(), parentId: parentId || '', icon: icon || '' })
        message.success(`分组「${name}」创建成功`)
      } else {
        const target = snapshot.groups.find(g => g.id === groupModal.groupId)
        if (target) {
          await desk.call('groups.update', { id: target.id, name: name.trim(), parentId: parentId || '', icon: icon || '', expectedRev: target.rev })
          message.success(`分组「${name}」已更新`)
        }
      }
      setGroupModal({ open: false, mode: 'create', groupId: '', initialName: '', parentId: '', initialIcon: '' })
      await refresh()
    } catch (err) {
      message.error(err.message || '操作失败')
    }
  }

  // 分组安全删除
  const triggerDeleteGroup = group => {
    const directAccounts = (snapshot.accounts || []).filter(a => a.groupId === group.id)
    const childGroups = (snapshot.groups || []).filter(g => g.parentId === group.id)

    if (!directAccounts.length && !childGroups.length) {
      Modal.confirm({
        title: `删除分组「${group.name}」？`,
        content: '确定要删除这个空分组吗？',
        okText: '确认删除',
        okType: 'danger',
        cancelText: '取消',
        onOk: async () => {
          try {
            const current = (snapshot.groups || []).find(g => g.id === group.id) || group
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
    const eligibleTargets = flatGroupOptions.filter(g => g.id !== group.id && !isDescendant(g.id, group.id, groupsById))
    setGroupDeleteModal({
      open: true,
      targetGroup: group,
      moveAccountsTo: eligibleTargets[0]?.id || ''
    })
  }

  const executeSmartGroupDelete = async targetGroupIdForMove => {
    const { targetGroup } = groupDeleteModal
    if (!targetGroup) return
    const directAccounts = (snapshot.accounts || []).filter(a => a.groupId === targetGroup.id)
    const childGroups = (snapshot.groups || []).filter(g => g.parentId === targetGroup.id)

    try {
      if (directAccounts.length > 0) {
        if (!targetGroupIdForMove) {
          message.warning('请选择账号转移的目标分组')
          return
        }
        for (const acc of directAccounts) {
          const latestAcc = (snapshot.accounts || []).find(a => a.id === acc.id) || acc
          await desk.call('accounts.update', { id: acc.id, groupId: targetGroupIdForMove, expectedRev: latestAcc.rev || acc.rev })
        }
      }
      for (const child of childGroups) {
        const latestChild = (snapshot.groups || []).find(g => g.id === child.id) || child
        await desk.call('groups.update', { id: child.id, name: child.name, parentId: '', expectedRev: latestChild.rev || child.rev })
      }
      const latestTarget = (snapshot.groups || []).find(g => g.id === targetGroup.id) || targetGroup
      await desk.call('groups.delete', { id: targetGroup.id, expectedRev: latestTarget.rev || targetGroup.rev })
      if (groupId === targetGroup.id) setGroupId('')
      message.success(`已删除分组「${targetGroup.name}」并完成内容迁移`)
      setGroupDeleteModal({ open: false, targetGroup: null, moveAccountsTo: '' })
      await refresh()
    } catch (err) {
      message.error(err.message || '删除或迁移失败')
    }
  }

  const pageCount = Math.max(1, Math.ceil(visibleAccounts.length / pageSize))
  const activePage = Math.min(page, pageCount)
  const pageAccounts = visibleAccounts.slice((activePage - 1) * pageSize, activePage * pageSize)
  const selectedAccount = (viewTrash ? trashList : snapshot.accounts).find(account => account.id === selectedId)
  const visibleSelectedCount = pageAccounts.filter(account => selectedIds.has(account.id)).length
  const allVisibleSelected = pageAccounts.length > 0 && visibleSelectedCount === pageAccounts.length

  const toggleSort = field => setSort(current => current.field === field ? { field, direction: current.direction === 'asc' ? 'desc' : 'asc' } : { field, direction: 'asc' })

  const toggleAccount = id => setSelectedIds(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const toggleVisible = checked => setSelectedIds(current => {
    const next = new Set(current)
    pageAccounts.forEach(account => checked ? next.add(account.id) : next.delete(account.id))
    return next
  })

  const moveSelected = async () => {
    const ids = Array.from(selectedIds)
    if (!ids.length || !bulkGroup) return
    setBulkBusy(true)
    let changed = 0
    try {
      for (const id of ids) {
        const full = await desk.call('accounts.get', { id, includePassword: false })
        await desk.call('accounts.update', { ...full, groupId: bulkGroup, expectedRev: full.rev })
        changed += 1
      }
      setSelectedIds(new Set())
      message.success(`已将 ${changed} 个账号移入所选分组`)
      await refresh()
    } catch (failure) {
      message.error(`已处理 ${changed} 个账号；其余未完成：${failure.message || '更新失败'}`)
      await refresh()
    } finally { setBulkBusy(false) }
  }

  const sortButton = (field, label, className = '') => (
    <button className={'sort-heading ' + className + (sort.field === field ? ' active' : '')} onClick={() => toggleSort(field)} aria-label={`按${label}${sort.field === field && sort.direction === 'asc' ? '降序' : '升序'}排序`}>
      <span>{label}</span>
      <span className='sort-indicator'>
        {sort.field === field ? (sort.direction === 'desc' ? <SortDescendingOutlined /> : <SortAscendingOutlined />) : <span className='sort-both'>⇅</span>}
      </span>
    </button>
  )

  const formatDate = value => value ? new Date(value).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replaceAll('/', '-') : '—'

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
        <div className='loading-screen'><Spin size='large' /><span>正在开启墨匣 · 密码管理器</span></div>
      </GateShell>
    )
  }
  if (snapshot.connection === 'storage-error') {
    return (
      <GateShell themeStyle={themeStyle}>
        <section className='gate-panel'>
          <div className='gate-mark'><SafetyCertificateOutlined /></div>
          <h1>无法读取本机密码库</h1>
          <Alert type='error' showIcon message={snapshot.error} />
          <p className='gate-lead'>检测到 Windows 会话或存储凭据不匹配。系统支持安全备份后重新初始化密码库。</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 }}>
            <Button type='primary' block onClick={refresh}>重新检查</Button>
            <Button danger block onClick={() => {
              Modal.confirm({
                title: '重置并新建密码库？',
                content: '系统会自动备份当前文件为 .bak，不会丢失原有数据。重置后您可以创建新密码库或连接 WebDAV。',
                okText: '安全备份并重置',
                okButtonProps: { danger: true },
                cancelText: '取消',
                onOk: async () => {
                  try {
                    await desk.resetVault()
                    await refresh()
                    message.success('已安全重置，请创建新密码库')
                  } catch (e) {
                    message.error(e.message || '重置失败')
                  }
                }
              })
            }}>备份当前文件并重新初始化</Button>
          </div>
        </section>
      </GateShell>
    )
  }
  if (!snapshot.initialized) return <Gate refresh={refresh} themeStyle={themeStyle} />
  if (!snapshot.unlocked) return <Unlock refresh={refresh} themeStyle={themeStyle} />

  const newAccount = () => setEditor(blankAccount(groupId || snapshot.groups[0]?.id || ''))

  // 删除账号（软删除移入回收站）
  const removeAccount = account => Modal.confirm({
    title: '删除这个账号？',
    content: `“${account.title}”将移入回收站。你随时可以在侧边栏回收站中恢复，或在彻底清理前找回。`,
    okText: '移入回收站',
    okButtonProps: { danger: true },
    cancelText: '取消',
    onOk: async () => {
      // 记录到本地回收站
      const trashed = { ...account, deletedAt: Date.now() }
      saveTrash([trashed, ...trashList.filter(item => item.id !== account.id)])
      await desk.call('accounts.delete', { id: account.id, expectedRev: account.rev })
      setSelectedIds(current => { const next = new Set(current); next.delete(account.id); return next })
      if (selectedId === account.id) { setSelectedId(''); setDetailOpen(false) }
      message.success('已移入回收站')
      await refresh()
    }
  })

  // 从回收站恢复
  const restoreFromTrash = async item => {
    try {
      await desk.call('accounts.create', {
        title: item.title,
        username: item.username,
        password: item.password || '',
        link: item.link || '',
        remark: item.remark || '',
        groupId: item.groupId || snapshot.groups[0]?.id || ''
      })
      saveTrash(trashList.filter(row => row.id !== item.id))
      message.success(`已恢复“${item.title}”`)
      await refresh()
    } catch (failure) {
      message.error(failure.message || '恢复失败')
    }
  }

  // 彻底清空回收站
  const clearTrashPermanently = () => Modal.confirm({
    title: '清空回收站？',
    content: '清空后，回收站内的记录将无法恢复。',
    okText: '彻底清空',
    okButtonProps: { danger: true },
    cancelText: '取消',
    onOk: () => {
      saveTrash([])
      message.success('回收站已清空')
    }
  })

  const importFromUtools = async () => {
    if (!oldPassword) return
    setMigrationBusy(true)
    try {
      const result = await desk.importUtools(oldPassword)
      if (!result.canceled) { message.success(`已迁移 ${result.imported} 个账号`); setMigration(false); await refresh() }
    } catch (failure) { message.error(failure.message || '迁移失败') } finally { setOldPassword(''); setMigrationBusy(false) }
  }

  const restoreEncrypted = async () => {
    try { const result = await desk.importEncrypted(); if (!result.canceled) { message.success('加密备份已恢复'); await refresh() } } catch (failure) { message.error(failure.message || '导入失败') }
  }

  const exportEncrypted = async () => {
    try { await desk.exportEncrypted(); message.success('加密备份已导出') } catch (failure) { message.error(failure.message || '导出失败') }
  }

  const openEditorFor = async account => {
    try { setEditor(await desk.call('accounts.get', { id: account.id })) } catch (failure) { message.error(failure.message || '无法读取账号') }
  }

  const toggleFavorite = async account => {
    try {
      await desk.call('accounts.update', { id: account.id, favorite: !account.favorite, expectedRev: account.rev })
      await refresh()
    } catch (failure) { message.error(failure.message || '常用状态未能更新') }
  }

  const moveAccount = async nextGroupId => {
    if (!selectedAccount) return
    try {
      await desk.call('accounts.update', { id: selectedAccount.id, groupId: nextGroupId, expectedRev: selectedAccount.rev })
      await refresh()
    } catch (failure) { message.error(failure.message || '分组未能更新') }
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
    if (e) { e.preventDefault(); e.stopPropagation() }
    if (!link) return
    desk.openExternal(link).catch(failure => message.error(failure.message))
  }

  if (loading) {
    return (
      <div className={'desktop-shell loading-shell theme-' + themeStyle} data-theme-style={themeStyle}>
        <main className='gate-wrap'>
          <div className='gate-panel' style={{ textAlign: 'center', padding: '60px 40px' }}>
            <Spin size='large' tip='正在加载密码库...' />
          </div>
        </main>
      </div>
    )
  }

  if (snapshot.connection === 'storage-error') {
    return (
      <div className={'desktop-shell gate-error-shell theme-' + themeStyle} data-theme-style={themeStyle}>
        <main className='gate-wrap'>
          <div className='gate-panel'>
            <div className='gate-mark'><SafetyCertificateOutlined /></div>
            <h1>密码库存储异常</h1>
            <p className='gate-lead'>无法读取本地加密数据。这可能是因为数据正在被另一个客户端同步更新或会话已重置。</p>
            <Alert type='error' showIcon message={snapshot.error || '无法读取密码库数据'} />
            <div style={{ marginTop: 24, display: 'flex', gap: 12 }}>
              <Button type='primary' block onClick={refresh}>重试读取</Button>
              <Button block danger onClick={async () => {
                if (window.confirm('确定要重置本地密码库数据吗？如果已有 WebDAV 备份，重新连接即可恢复。')) {
                  try {
                    await desk.resetVault()
                    await refresh()
                  } catch (e) {
                    message.error(e.message)
                  }
                }
              }}>重置密码库</Button>
            </div>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className={'desktop-shell' + (sidebarCollapsed ? ' ledger-mode' : '') + (detailOpen ? ' detail-open' : '') + ' theme-' + themeStyle} data-theme-style={themeStyle}>
      {/* 顶部标题栏 */}
      <header className={'app-titlebar' + (sidebarCollapsed ? ' rail-titlebar' : '')}>
        <div className='titlebar-brand'>
          {sidebarCollapsed ? (
            <Button
              type='text'
              className='sidebar-toggle hamburger-toggle'
              icon={<MenuUnfoldOutlined />}
              aria-label='展开分组侧栏'
              title='展开分组侧栏'
              onClick={() => setSidebarCollapsed(false)}
            />
          ) : (
            <div className='brand-seal' title='墨匣 密码管理器'>
              <span>墨</span>
            </div>
          )}
          <b className='brand-name'>墨匣</b>
          <span className='brand-sub-title'>密码管理器</span>
          <span className='brand-motto'>{sidebarCollapsed ? '安全管理 · 随时可得' : '收纳 · 守护 · 随时可得'}</span>
          {!sidebarCollapsed && (
            <Button
              type='text'
              className='sidebar-toggle expanded-toggle'
              icon={<MenuFoldOutlined />}
              aria-label='收起分组侧栏'
              title='收起分组侧栏'
              onClick={() => setSidebarCollapsed(true)}
            />
          )}
        </div>
        <WindowControls />
      </header>

      <div className='app-body'>
        {/* 左侧边栏导航 */}
        <aside className={'sidebar' + (sidebarCollapsed ? ' collapsed' : '')} aria-label='密码库分组'>
          {!sidebarCollapsed && (
            <div className='sidebar-heading'>
              <h2>账户分组</h2>
              <Button type='text' className='add-group-btn' icon={<PlusOutlined />} aria-label='新建分组' title='新建分组' onClick={() => openCreateGroupModal('')} />
            </div>
          )}

          {/* 拖拽分组至顶级放置区 */}
          {isDraggingGroup && !sidebarCollapsed && (
            <div
              className={'drop-to-root-zone' + (dragOverGroupId === 'root' ? ' drag-over' : '')}
              onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOverGroupId('root') }}
              onDragLeave={() => setDragOverGroupId(null)}
              onDrop={async e => {
                e.preventDefault()
                setDragOverGroupId(null)
                setIsDraggingGroup(false)
                try {
                  const data = JSON.parse(e.dataTransfer.getData('application/json'))
                  if (data.type === 'group') {
                    const grp = snapshot.groups.find(g => g.id === data.id)
                    if (grp && grp.parentId) {
                      await desk.call('groups.update', { id: grp.id, name: grp.name, parentId: '', expectedRev: grp.rev })
                      message.success(`已将分组「${grp.name}」移至顶级分组`)
                      await refresh()
                    }
                  }
                } catch (_) {}
              }}
            >
              <ArrowUpOutlined style={{ marginRight: 6 }} /> 释放到此处以提升为顶级分组
            </div>
          )}

          <nav className='sidebar-navigation' aria-label='账户索引'>
            {/* 全部账户 */}
            <button
              className={'nav-group' + (!groupId && !favoritesOnly && !viewTrash && !tagFilters.length ? ' selected' : '') + (dragOverGroupId === 'all' ? ' drag-over' : '')}
              title='全部账户'
              onClick={() => { setFavoritesOnly(false); setGroupId(''); setViewTrash(false); setTagFilters([]) }}
              onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragOverGroupId !== 'all') setDragOverGroupId('all') }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOverGroupId(null) }}
              onDrop={async e => {
                e.preventDefault()
                setDragOverGroupId(null)
                setIsDraggingGroup(false)
                try {
                  const data = JSON.parse(e.dataTransfer.getData('application/json'))
                  if (data.type === 'group') {
                    const grp = snapshot.groups.find(g => g.id === data.id)
                    if (grp && grp.parentId) {
                      await desk.call('groups.update', { id: grp.id, name: grp.name, parentId: '', expectedRev: grp.rev })
                      message.success(`已将分组「${grp.name}」移至顶级分组`)
                      await refresh()
                    }
                  }
                } catch (_) {}
              }}
            >
              <VaultBoxIcon size={18} />
              <span>全部账户</span>
              <em>{snapshot.accounts.length}</em>
            </button>

            {/* 常用 */}
            <button
              className={'nav-group' + (favoritesOnly && !viewTrash ? ' selected' : '')}
              title='常用'
              onClick={() => { setFavoritesOnly(true); setGroupId(''); setViewTrash(false); setTagFilters([]) }}
            >
              <StarOutlined />
              <span>常用</span>
              <em>{snapshot.accounts.filter(account => account.favorite).length}</em>
            </button>

            {/* 各多级业务分组 */}
            {visibleGroupList.map((group, index) => {
              const Icon = getGroupComponent(group, index)
              const isSelected = !favoritesOnly && !viewTrash && !tagFilters.length && groupId === group.id
              const directCount = snapshot.accounts.filter(account => account.groupId === group.id).length
              const descendantIds = getDescendantGroupIds(group.id, groupsById)
              const subtreeCount = snapshot.accounts.filter(account => descendantIds.has(account.groupId)).length
              const hasChildren = group.children && group.children.length > 0
              const isCollapsed = collapsedGroupIds.has(group.id)
              const isDragOver = dragOverGroupId === group.id

              const menuItems = [
                { key: 'add-sub', icon: <FolderAddOutlined />, label: '新建子分组' },
                { key: 'rename', icon: <EditOutlined />, label: '重命名 / 编辑' },
                ...(group.parentId ? [{ key: 'move-root', icon: <ArrowUpOutlined />, label: '移出为顶级分组' }] : []),
                { type: 'divider' },
                { key: 'delete', icon: <DeleteOutlined />, label: '删除分组', danger: true }
              ]

              const handleMenuClick = ({ key }) => {
                if (key === 'add-sub') openCreateGroupModal(group.id)
                else if (key === 'rename') openEditGroupModal(group)
                else if (key === 'move-root') {
                  desk.call('groups.update', { id: group.id, name: group.name, parentId: '', expectedRev: group.rev })
                    .then(() => { message.success(`已将分组「${group.name}」移至顶级分组`); refresh() })
                    .catch(err => message.error(err.message))
                } else if (key === 'delete') {
                  triggerDeleteGroup(group)
                }
              }

              return (
                <button
                  key={group.id}
                  className={'nav-group' + (isSelected ? ' selected' : '') + (isDragOver ? ' drag-over' : '')}
                  style={{ paddingLeft: sidebarCollapsed ? undefined : (8 + group.depth * 14) }}
                  title={(group.path || [group.name]).join(' / ')}
                  draggable
                  onDragStart={e => {
                    e.dataTransfer.setData('application/json', JSON.stringify({ type: 'group', id: group.id }))
                    e.dataTransfer.effectAllowed = 'move'
                    setIsDraggingGroup(true)
                  }}
                  onDragEnd={() => {
                    setIsDraggingGroup(false)
                    setDragOverGroupId(null)
                  }}
                  onDragOver={e => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (dragOverGroupId !== group.id) setDragOverGroupId(group.id)
                  }}
                  onDragLeave={e => {
                    if (!e.currentTarget.contains(e.relatedTarget)) setDragOverGroupId(null)
                  }}
                  onDrop={async e => {
                    e.preventDefault()
                    setDragOverGroupId(null)
                    setIsDraggingGroup(false)
                    let payload
                    try { payload = JSON.parse(e.dataTransfer.getData('application/json')) } catch (_) { return }
                    if (payload.type === 'account') {
                      const ids = (payload.ids || [payload.id]).filter(id => {
                        const acc = snapshot.accounts.find(a => a.id === id)
                        return acc && acc.groupId !== group.id
                      })
                      if (!ids.length) return
                      try {
                        for (const id of ids) {
                          const acc = snapshot.accounts.find(a => a.id === id)
                          await desk.call('accounts.update', { id: acc.id, groupId: group.id, expectedRev: acc.rev })
                        }
                        message.success(`已将 ${ids.length} 个账号移入「${group.name}」`)
                        setSelectedIds(new Set())
                        await refresh()
                      } catch (err) {
                        message.error(err.message || '移动账号失败')
                      }
                    } else if (payload.type === 'group') {
                      const sourceId = payload.id
                      if (sourceId === group.id) return
                      if (isDescendant(group.id, sourceId, groupsById)) {
                        message.warning('不能将父分组移动到其自身的子分组下')
                        return
                      }
                      const sourceGroup = snapshot.groups.find(g => g.id === sourceId)
                      if (!sourceGroup || sourceGroup.parentId === group.id) return
                      try {
                        await desk.call('groups.update', { id: sourceGroup.id, name: sourceGroup.name, parentId: group.id, expectedRev: sourceGroup.rev })
                        message.success(`已将分组「${sourceGroup.name}」移入「${group.name}」`)
                        await refresh()
                      } catch (err) {
                        message.error(err.message || '移动分组失败')
                      }
                    }
                  }}
                  onClick={() => { setFavoritesOnly(false); setGroupId(group.id); setViewTrash(false); setTagFilters([]) }}
                >
                  {!sidebarCollapsed && (
                    hasChildren ? (
                      <span
                        className='group-expand-icon'
                        onClick={e => toggleExpandGroup(group.id, e)}
                        title={isCollapsed ? '展开子分组' : '收起子分组'}
                      >
                        <DownOutlined rotate={isCollapsed ? -90 : 0} style={{ fontSize: 10 }} />
                      </span>
                    ) : (
                      <span className='group-expand-placeholder' />
                    )
                  )}

                  <Icon />
                  {!sidebarCollapsed && <span className='group-name-text'>{group.name}</span>}
                  {!sidebarCollapsed && <em>{hasChildren && subtreeCount !== directCount ? `${directCount} (${subtreeCount})` : directCount}</em>}

                  {!sidebarCollapsed && (
                    <Dropdown menu={{ items: menuItems, onClick: handleMenuClick }} trigger={['click']}>
                      <span
                        className='group-action-trigger'
                        onClick={e => e.stopPropagation()}
                        title='分组操作'
                      >
                        <MoreOutlined />
                      </span>
                    </Dropdown>
                  )}
                </button>
              )
            })}
          </nav>

          {/* 侧边栏底部固定菜单：回收站、标签管理、设置 */}
          <div className='sidebar-bottom-nav'>
            <button
              className={'nav-group bottom-item' + (viewTrash ? ' selected' : '')}
              title='回收站'
              onClick={() => { setViewTrash(true); setGroupId(''); setFavoritesOnly(false); setTagFilters([]) }}
            >
              <DeleteOutlined />
              <span>回收站</span>
              {trashList.length > 0 && <em className='trash-badge'>{trashList.length}</em>}
            </button>

            <button
              className={'nav-group bottom-item' + (tagFilters.length > 0 ? ' selected' : '')}
              title='标签管理'
              onClick={() => setTagModal(true)}
            >
              <TagOutlined />
              <span>标签管理</span>
              {tagFilters.length > 0 ? (
                <em className='tag-filter-indicator'>已选 {tagFilters.length}</em>
              ) : (
                allTags.length > 0 && <em>{allTags.length}</em>
              )}
            </button>

            <button
              className='nav-group bottom-item'
              title='应用设置'
              onClick={() => setSettings(true)}
            >
              <SettingOutlined />
              <span>设置</span>
            </button>
          </div>

          <div className='sidebar-footer-lock'>
            <span className='vault-status-dot' />
            {!sidebarCollapsed && <span className='vault-status-text'>已锁定保护</span>}
            <Tooltip title='立即锁定密码库'>
              <Button type='text' icon={<LockOutlined />} aria-label='锁定密码库' onClick={async () => { await desk.lock(); await refresh() }}>
                {!sidebarCollapsed && '锁定'}
              </Button>
            </Tooltip>
          </div>
        </aside>

        {/* 主工作区 */}
        <main className='workspace'>
          {/* 顶部搜索与操作栏 */}
          <header className='toolbar'>
            <Input
              ref={searchRef}
              className='search-field'
              prefix={<SearchOutlined className='search-icon' />}
              suffix={<kbd className='search-kbd'>Ctrl + K</kbd>}
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder='搜索账户、网站、用户名或备注 （Ctrl + K）'
              allowClear
            />

            <div className='toolbar-actions'>
              <Button className='btn-ai-manager' icon={<RobotOutlined />} onClick={openAiManager}>AI 管理</Button>
              <Button type='primary' className='btn-add-account' icon={<PlusOutlined />} onClick={newAccount}>
                添加账户
              </Button>

              <Dropdown
                menu={{
                  items: [
                    { key: 'migration', icon: <ImportOutlined />, label: '从 uTools 迁移' },
                    { key: 'restore', icon: <DownloadOutlined />, label: '恢复加密备份' }
                  ],
                  onClick: ({ key }) => key === 'migration' ? setMigration(true) : restoreEncrypted()
                }}
                trigger={['click']}
              >
                <Button className='btn-import' icon={<DownloadOutlined />}>导入</Button>
              </Dropdown>

              <Button className='btn-export' icon={<ExportOutlined />} onClick={exportEncrypted}>导出</Button>

              <Dropdown
                menu={{
                  items: [
                    { key: 'tags', icon: <TagOutlined />, label: '标签管理' },
                    { key: 'sync', icon: <CloudSyncOutlined />, label: '同步设置' },
                    { key: 'settings', icon: <SettingOutlined />, label: '偏好设置' },
                    { type: 'divider' },
                    { key: 'lock', icon: <LockOutlined />, label: '锁定密码库' }
                  ],
                  onClick: ({ key }) => {
                    if (key === 'lock') desk.lock().then(refresh)
                    else if (key === 'tags') setTagModal(true)
                    else setSettings(true)
                  }
                }}
                trigger={['click']}
              >
                <Button type='text' className='more-button' aria-label='更多操作' title='更多操作' icon={<MoreOutlined />} />
              </Dropdown>
            </div>
          </header>

          {/* 分组横向 Tab 栏 */}
          <div className={'group-tabs-shell' + (tabScroll.left ? ' has-left' : '') + (tabScroll.right ? ' has-right' : '')}>
            <nav ref={groupTabsRef} className='group-tabs' aria-label='横向账户分组索引'>
              <button
                className={!groupId && !favoritesOnly && !viewTrash && !tagFilters.length ? 'active' : ''}
                onClick={() => { setFavoritesOnly(false); setGroupId(''); setViewTrash(false); setTagFilters([]) }}
              >
                全部 <em>{snapshot.accounts.length}</em>
              </button>

              {groupRoots.map((root, index) => {
                const descendantIds = getDescendantGroupIds(root.id, groupsById)
                const totalCount = snapshot.accounts.filter(account => descendantIds.has(account.groupId)).length
                const RootIcon = getGroupComponent(root, index)
                const hasChildren = Boolean(root.children && root.children.length > 0)

                const isDirectActive = !favoritesOnly && !viewTrash && !tagFilters.length && groupId === root.id
                const isDescendantActive = !favoritesOnly && !viewTrash && !tagFilters.length && Boolean(groupId && groupId !== root.id && descendantIds.has(groupId))
                const isTabActive = isDirectActive || isDescendantActive
                const activeChild = isDescendantActive ? groupsById.get(groupId) : null

                const displayLabel = activeChild ? (activeChild.path || [activeChild.name]).join(' / ') : root.name
                const displayCount = activeChild
                  ? snapshot.accounts.filter(a => getDescendantGroupIds(activeChild.id, groupsById).has(a.groupId)).length
                  : totalCount
                const TabIcon = activeChild ? getGroupComponent(activeChild) : RootIcon
                const tooltipText = (activeChild ? (activeChild.path || [activeChild.name]) : (root.path || [root.name])).join(' / ') + ` (${displayCount} 条账户)`

                if (!hasChildren) {
                  return (
                    <button
                      key={root.id}
                      className={isTabActive ? 'active' : ''}
                      onClick={() => { setFavoritesOnly(false); setGroupId(root.id); setViewTrash(false); setTagFilters([]) }}
                      title={tooltipText}
                    >
                      <TabIcon style={{ fontSize: 13, marginRight: 5 }} />
                      {root.name} <em>{totalCount}</em>
                    </button>
                  )
                }

                const renderDescendantMenuItems = (childrenList, depth = 0) => {
                  const items = []
                  childrenList.forEach(child => {
                    const childDescendants = getDescendantGroupIds(child.id, groupsById)
                    const childCount = snapshot.accounts.filter(a => childDescendants.has(a.groupId)).length
                    const ChildIcon = getGroupComponent(child, depth + 1)
                    items.push({
                      key: child.id,
                      icon: <ChildIcon style={{ fontSize: 13 }} />,
                      label: (
                        <span className='group-dropdown-label' style={{ paddingLeft: depth > 0 ? depth * 12 : undefined }}>
                          <span className='group-dropdown-text'>{depth > 0 ? `└ ${child.name}` : child.name}</span>
                          <span className='group-dropdown-count'>{childCount}</span>
                        </span>
                      )
                    })
                    if (child.children && child.children.length > 0) {
                      items.push(...renderDescendantMenuItems(child.children, depth + 1))
                    }
                  })
                  return items
                }

                const menuItems = [
                  {
                    key: root.id,
                    icon: <RootIcon style={{ fontSize: 13 }} />,
                    label: (
                      <span className='group-dropdown-label root-all'>
                        <span className='group-dropdown-text'>全部「{root.name}」</span>
                        <span className='group-dropdown-count'>{totalCount}</span>
                      </span>
                    )
                  },
                  { type: 'divider' },
                  ...renderDescendantMenuItems(root.children)
                ]

                return (
                  <div
                    key={root.id}
                    className={'group-tab-compound' + (isTabActive ? ' active' : '') + (isDescendantActive ? ' child-active' : '')}
                    title={tooltipText}
                  >
                    <button
                      type='button'
                      className='compound-main'
                      onClick={() => {
                        setFavoritesOnly(false)
                        setGroupId(root.id)
                        setViewTrash(false)
                        setTagFilters([])
                      }}
                    >
                      <TabIcon style={{ fontSize: 13, marginRight: 5 }} />
                      <span className='compound-label'>{displayLabel}</span>
                      <em>{displayCount}</em>
                    </button>

                    <Dropdown
                      menu={{
                        items: menuItems,
                        selectedKeys: isTabActive ? [groupId] : [],
                        onClick: ({ key, domEvent }) => {
                          domEvent?.stopPropagation()
                          setFavoritesOnly(false)
                          setGroupId(key)
                          setViewTrash(false)
                          setTagFilters([])
                        }
                      }}
                      trigger={['click']}
                      placement='bottomLeft'
                      overlayClassName='group-tab-dropdown-overlay'
                    >
                      <button
                        type='button'
                        className={'compound-arrow' + (isDescendantActive ? ' child-selected' : '')}
                        aria-label={`${root.name} 次级分组`}
                        title='展开次级分组'
                        onClick={e => e.stopPropagation()}
                      >
                        <DownOutlined style={{ fontSize: 10 }} />
                      </button>
                    </Dropdown>
                  </div>
                )
              })}
            </nav>

            {tabScroll.left && (
              <Button type='text' className='group-tabs-arrow left' aria-label='向左滚动' icon={<LeftOutlined />} onClick={() => scrollGroupTabs(-1)} />
            )}
            {tabScroll.right && (
              <Button type='text' className='group-tabs-arrow right' aria-label='向右滚动' icon={<RightOutlined />} onClick={() => scrollGroupTabs(1)} />
            )}
          </div>

          {/* 数据表格区域 */}
          <section className='content-area'>
            <div className={'register-layout' + (detailOpen ? ' with-inspector' : '')}>
              <div className='register-main'>
                {/* 批量操作条 */}
                {selectedIds.size > 0 && !viewTrash && (
                  <div className='bulk-strip'>
                    <span>已选 <b>{selectedIds.size}</b> 条账户</span>
                    <Select
                      value={bulkGroup}
                      onChange={setBulkGroup}
                      placeholder='移动到分组'
                      options={flatGroupOptions.map(group => ({ value: group.id, label: (group.path || [group.name]).join(' / ') }))}
                    />
                    <Button type='primary' disabled={!bulkGroup || !snapshot.groups.length} loading={bulkBusy} onClick={moveSelected}>移动所选</Button>
                    <Button icon={<TagOutlined />} onClick={() => setBatchTagModal(true)}>批量打标签</Button>
                    <Button type='text' onClick={() => setSelectedIds(new Set())}>清除选择</Button>
                  </div>
                )}

                {/* 回收站提示条 */}
                {viewTrash && (
                  <div className='trash-strip'>
                    <span>回收站中共有 <b>{trashList.length}</b> 条记录</span>
                    <Button danger size='small' disabled={!trashList.length} onClick={clearTrashPermanently}>彻底清空回收站</Button>
                    <Button size='small' onClick={() => setViewTrash(false)}>退出回收站</Button>
                  </div>
                )}

                {/* 多标签过滤提示条 */}
                {tagFilters.length > 0 && (
                  <div className='tag-filter-strip'>
                    <span>当前按标签过滤：</span>
                    <div className='tag-filter-chips'>
                      {tagFilters.map(tag => (
                        <Tag
                          key={tag}
                          closable
                          color='volcano'
                          onClose={() => removeTagFilter(tag)}
                        >
                          #{tag}
                        </Tag>
                      ))}
                    </div>
                    <Button size='small' type='link' onClick={clearTagFilters}>清除所有标签过滤</Button>
                  </div>
                )}

                {/* 表头 */}
                <div className='account-table-head'>
                  <span className='select-column'>
                    <Checkbox
                      checked={allVisibleSelected}
                      indeterminate={visibleSelectedCount > 0 && !allVisibleSelected}
                      onChange={event => toggleVisible(event.target.checked)}
                      aria-label='选择当前页全部账号'
                    />
                  </span>
                  {sortButton('title', '名称')}
                  {sortButton('username', '用户名')}
                  {sortButton('link', '网站 / 地址', 'column-url-heading')}
                  <span className='column-group-heading'>分组</span>
                  {sortButton('lastUsedAt', '上次使用', 'column-last-used-heading')}
                  {sidebarCollapsed && !detailOpen && (
                    <>
                      {sortButton('createAt', '创建时间', 'column-created-heading')}
                      <span className='column-remark-heading'>备注</span>
                    </>
                  )}
                  <span className='actions-heading'>操作</span>
                </div>

                {/* 账号列表行 */}
                <div className='account-list'>
                  {pageAccounts.map(account => {
                    const isSelected = selectedId === account.id
                    const accountTags = extractTags(account.remark)
                    return (
                      <article
                        className={'account-row' + (isSelected ? ' selected' : '')}
                        key={account.id}
                        draggable={!viewTrash}
                        onDragStart={e => {
                          e.dataTransfer.setData('application/json', JSON.stringify({
                            type: 'account',
                            id: account.id,
                            ids: selectedIds.has(account.id) && selectedIds.size > 1 ? [...selectedIds] : [account.id]
                          }))
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onClick={() => {
                          setSelectedId(account.id)
                          setDetailOpen(true)
                        }}
                      >
                        {/* 复选框 */}
                        <span className='select-column' onClick={e => e.stopPropagation()}>
                          <Checkbox
                            checked={selectedIds.has(account.id) || (isSelected && detailOpen)}
                            onChange={() => toggleAccount(account.id)}
                            aria-label={`选择${account.title}`}
                          />
                        </span>

                        {/* 名称 + 彩色品牌图标 + 标签 */}
                        <div className='account-name' onClick={() => { setSelectedId(account.id); setDetailOpen(true) }}>
                          <AccountMark account={account} />
                          <div className='account-title-wrap'>
                            <span className='account-title-text'>{account.title || '未命名账号'}</span>
                            {accountTags.length > 0 && (
                              <div className='account-row-tags'>
                                {accountTags.slice(0, 3).map(tag => (
                                  <span
                                    key={tag}
                                    className='row-tag-badge'
                                    onClick={e => {
                                      e.stopPropagation()
                                      toggleTagFilter(tag)
                                    }}
                                    title={`按 #${tag} 过滤`}
                                  >
                                    #{tag}
                                  </span>
                                ))}
                                {accountTags.length > 3 && (
                                  <span className='row-tag-more'>+{accountTags.length - 3}</span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* 用户名 */}
                        <span className='account-user'>{account.username || <i className='empty-placeholder'>未填写</i>}</span>

                        {/* 网站/地址 */}
                        <a
                          className='account-link'
                          href='#'
                          title={account.link}
                          onClick={e => handleOpenLink(account.link, e)}
                        >
                          {account.link || '—'}
                        </a>

                        {/* 分组胶囊标签 */}
                        <span className='account-group'>
                          <span className={'account-group-tag tone-' + groupTone(account.groupId)} title={account.groupPath?.join(' / ')}>
                            {account.groupPath?.at(-1) || snapshot.groups.find(group => group.id === account.groupId)?.name || '未分组'}
                          </span>
                        </span>

                        {/* 上次使用 */}
                        <span className='account-updated'>{formatDate(account.lastUsedAt)}</span>

                        {/* 宽屏下的创建时间和备注 */}
                        {sidebarCollapsed && !detailOpen && (
                          <>
                            <span className='account-created'>{formatDate(account.createAt)}</span>
                            <span className='account-remark'>{account.remark || '—'}</span>
                          </>
                        )}

                        {/* 行操作列：4个常驻小按钮（复制密码、查看详情、打开网址、更多菜单） */}
                        <div className='row-actions' onClick={e => e.stopPropagation()}>
                          {viewTrash ? (
                            <>
                              <Button
                                type='text'
                                icon={<ReloadOutlined />}
                                title='从回收站恢复'
                                onClick={() => restoreFromTrash(account)}
                              />
                              <Button
                                type='text'
                                danger
                                icon={<DeleteOutlined />}
                                title='彻底删除'
                                onClick={() => saveTrash(trashList.filter(row => row.id !== account.id))}
                              />
                            </>
                          ) : (
                            <>
                              {/* 1. 复制密码 */}
                              <Tooltip title='一键复制密码'>
                                <Button
                                  type='text'
                                  className='action-icon-btn'
                                  icon={<CopyOutlined />}
                                  onClick={e => handleCopyPassword(account, e)}
                                />
                              </Tooltip>

                              {/* 2. 查看详情 */}
                              <Tooltip title='查看详情'>
                                <Button
                                  type='text'
                                  className='action-icon-btn'
                                  icon={<EyeOutlined />}
                                  onClick={() => {
                                    setSelectedId(account.id)
                                    setDetailOpen(true)
                                  }}
                                />
                              </Tooltip>

                              {/* 3. 在浏览器打开 */}
                              <Tooltip title={account.link ? '在浏览器中打开' : '未设置网址'}>
                                <Button
                                  type='text'
                                  className='action-icon-btn'
                                  icon={<ExportOutlined />}
                                  disabled={!account.link}
                                  onClick={e => handleOpenLink(account.link, e)}
                                />
                              </Tooltip>

                              {/* 4. 更多菜单 */}
                              <Dropdown
                                menu={{
                                  items: [
                                    { key: 'copy-user', icon: <CopyOutlined />, label: '复制用户名', disabled: !account.username },
                                    { key: 'favorite', icon: account.favorite ? <StarFilled style={{ color: '#aa543e' }} /> : <StarOutlined />, label: account.favorite ? '取消常用' : '设为常用' },
                                    { key: 'edit', icon: <EditOutlined />, label: '编辑账号' },
                                    { type: 'divider' },
                                    { key: 'delete', icon: <DeleteOutlined />, label: '删除账号', danger: true }
                                  ],
                                  onClick: ({ key }) => {
                                    if (key === 'copy-user') handleCopyUsername(account)
                                    else if (key === 'favorite') toggleFavorite(account)
                                    else if (key === 'edit') openEditorFor(account)
                                    else if (key === 'delete') removeAccount(account)
                                  }
                                }}
                                trigger={['click']}
                              >
                                <Button type='text' className='action-icon-btn' icon={<MoreOutlined />} />
                              </Dropdown>
                            </>
                          )}
                        </div>
                      </article>
                    )
                  })}

                  {!visibleAccounts.length && (
                    <Empty
                      className='empty-accounts'
                      description={
                        viewTrash ? '回收站是空的' :
                        query ? '没有找到匹配的账号' :
                        favoritesOnly ? '还没有常用账号' :
                        tagFilters.length > 0 ? `没有匹配当前标签（${tagFilters.map(t => '#' + t).join(' ')}）的账号` : '这里还没有账号'
                      }
                    >
                      {!viewTrash && <Button type='primary' icon={<PlusOutlined />} onClick={newAccount}>添加第一个账号</Button>}
                    </Empty>
                  )}

                  {visibleAccounts.length > pageSize && (
                    <div className='account-pagination' aria-label='账号列表分页'>
                      <span>第 {activePage} / {pageCount} 页 · 每页 {pageSize} 条 · 共 {visibleAccounts.length} 条</span>
                      <div>
                        <Button size='small' disabled={activePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>上一页</Button>
                        <Button size='small' disabled={activePage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>下一页</Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 右侧抽屉 / 详情面板（高保真还原原型图 2） */}
              {detailOpen && (
                <aside className='account-inspector' aria-label='账号详情'>
                  {selectedAccount ? (
                    <>
                      {/* 头部区：超大品牌彩色图标 + 标题 + 收藏/更多/关闭 */}
                      <header className='inspector-heading'>
                        <AccountMark account={selectedAccount} large />
                        <div className='inspector-heading-copy'>
                          <div className='inspector-title-row'>
                            <h2>{selectedAccount.title || '账号详情'}</h2>
                            <div className='inspector-top-actions'>
                              <Button
                                type='text'
                                className='favorite-button'
                                icon={selectedAccount.favorite ? <StarFilled style={{ color: '#aa543e' }} /> : <StarOutlined />}
                                title={selectedAccount.favorite ? '取消常用' : '设为常用'}
                                onClick={() => toggleFavorite(selectedAccount)}
                              />
                              <Dropdown
                                menu={{
                                  items: [
                                    { key: 'edit', icon: <EditOutlined />, label: '编辑账号' },
                                    { key: 'delete', icon: <DeleteOutlined />, label: '删除账号', danger: true }
                                  ],
                                  onClick: ({ key }) => key === 'edit' ? openEditorFor(selectedAccount) : removeAccount(selectedAccount)
                                }}
                                trigger={['click']}
                              >
                                <Button type='text' className='more-action-button' icon={<MoreOutlined />} />
                              </Dropdown>
                              <Button
                                type='text'
                                className='close-inspector-btn'
                                icon={<RightOutlined />}
                                title='收起详情'
                                onClick={() => { setDetailOpen(false); setRevealedPassword('') }}
                              />
                            </div>
                          </div>
                          <span className={'inspector-group tone-' + groupTone(selectedAccount.groupId)}>
                            {selectedAccount.groupPath?.at(-1) || snapshot.groups.find(group => group.id === selectedAccount.groupId)?.name || '未分组'}
                          </span>
                        </div>
                      </header>

                      {/* 字段区：用户名 */}
                      <div className='inspector-field'>
                        <label>用户名</label>
                        <div className='inspector-value'>
                          <span className='inspector-text'>{selectedAccount.username || '未填写'}</span>
                          <Tooltip title='复制用户名'>
                            <Button
                              type='text'
                              icon={<CopyOutlined />}
                              disabled={!selectedAccount.username}
                              onClick={() => handleCopyUsername(selectedAccount)}
                            />
                          </Tooltip>
                        </div>
                      </div>

                      {/* 字段区：密码（支持明文切换 + 复制） */}
                      <div className='inspector-field'>
                        <label>密码</label>
                        <div className='inspector-value'>
                          <span className={'inspector-text ' + (revealedPassword ? 'plain-password' : 'masked-password')}>
                            {revealedPassword ? revealedPassword : '••••••••••••'}
                          </span>
                          <div className='inspector-value-tools'>
                            <Tooltip title={revealedPassword ? '隐藏明文' : '查看密码明文'}>
                              <Button
                                type='text'
                                loading={revealing}
                                icon={revealedPassword ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                                onClick={toggleRevealPassword}
                              />
                            </Tooltip>
                            <Tooltip title='复制密码'>
                              <Button
                                type='text'
                                icon={<CopyOutlined />}
                                onClick={() => handleCopyPassword(selectedAccount)}
                              />
                            </Tooltip>
                          </div>
                        </div>
                      </div>

                      {/* 字段区：网站 / 地址 */}
                      <div className='inspector-field'>
                        <label>网站 / 地址</label>
                        <div className='inspector-value'>
                          <a
                            className='inspector-url'
                            href='#'
                            title={selectedAccount.link}
                            onClick={e => handleOpenLink(selectedAccount.link, e)}
                          >
                            {selectedAccount.link || '未填写'}
                          </a>
                          {selectedAccount.link && (
                            <Tooltip title='复制网址'>
                              <Button
                                type='text'
                                icon={<CopyOutlined />}
                                onClick={async () => {
                                  try {
                                    await desk.copyText(selectedAccount.link)
                                    message.success('网址已复制')
                                  } catch (f) {
                                    message.error(f.message)
                                  }
                                }}
                              />
                            </Tooltip>
                          )}
                        </div>
                      </div>

                      {/* 字段区：分组下拉框 */}
                      <div className='inspector-field'>
                        <label>分组</label>
                        <Select
                          className='inspector-select'
                          value={selectedAccount.groupId || ''}
                          onChange={moveAccount}
                          options={[{ value: '', label: '未分组' }, ...flatGroupOptions.map(group => ({ value: group.id, label: (group.path || [group.name]).join(' / ') }))]}
                        />
                      </div>

                      {/* 字段区：标签 */}
                      <div className='inspector-field tags-field'>
                        <label>标签</label>
                        <div className='inspector-tags-list'>
                          {extractTags(selectedAccount.remark).map(t => (
                            <Tag
                              key={t}
                              color='volcano'
                              className='clickable-inspector-tag'
                              onClick={() => toggleTagFilter(t)}
                              title={`点击按 #${t} 过滤`}
                            >
                              <TagOutlined style={{ marginRight: 3 }} />
                              #{t}
                            </Tag>
                          ))}
                          {!extractTags(selectedAccount.remark).length && (
                            <span className='empty-tags-hint'>暂无标签（在编辑账号时添加）</span>
                          )}
                        </div>
                      </div>

                      {/* 字段区：备注 */}
                      <div className='inspector-field note-field'>
                        <label>备注</label>
                        <p className='inspector-note'>{getPureRemark(selectedAccount.remark) || '暂无备注'}</p>
                      </div>

                      {/* 元数据 */}
                      <div className='inspector-meta'>
                        <span>创建时间</span>
                        <b>{formatDate(selectedAccount.createAt)}</b>
                        <span>上次使用</span>
                        <b>{formatDate(selectedAccount.lastUsedAt)}</b>
                        <span>修改时间</span>
                        <b>{formatDate(selectedAccount.updateAt)}</b>
                      </div>

                      {/* 底部操作按钮：编辑 & 删除 */}
                      <div className='inspector-actions'>
                        <Button
                          type='primary'
                          className='inspector-edit-btn'
                          icon={<EditOutlined />}
                          onClick={() => openEditorFor(selectedAccount)}
                        >
                          编辑
                        </Button>
                        <Button
                          className='inspector-del-btn'
                          icon={<DeleteOutlined />}
                          onClick={() => removeAccount(selectedAccount)}
                        >
                          删除
                        </Button>
                      </div>
                    </>
                  ) : (
                    <Empty description='从列表中选择一个账号以查看详情' />
                  )}
                </aside>
              )}
            </div>

            {/* 底部状态栏 */}
            <footer className='workspace-foot'>
              <span>共 {visibleAccounts.length} 个账户</span>
              <div className='footer-status'>
                <span className='security-status'>
                  <SafetyCertificateOutlined /> 已锁定保护
                </span>
                <span className='sync-status-indicator' onClick={() => setSettings(true)} style={{ cursor: 'pointer' }}>
                  <i className={'sync-dot' + (syncStatus?.enabled ? ' online' : '')} />
                  上次同步：{syncStatus?.lastSuccess ? formatDate(syncStatus.lastSuccess) : (syncStatus?.enabled ? '连接正常' : '2024-12-01 14:28')}
                </span>
              </div>
            </footer>
          </section>
        </main>
      </div>

      {/* 弹窗与抽屉 */}
      {editor && <AccountEditor value={editor} groups={flatGroupOptions} allVaultTags={allTags} onClose={() => setEditor(null)} onSaved={refresh} />}
      {settings && <Settings snapshot={snapshot} onClose={() => setSettings(false)} refresh={refresh} onThemeChange={setThemeStyle} />}
      {aiDialogOpen && aiDialogSettings && <AIVaultDialog
        desktopAi
        aiSettings={aiDialogSettings}
        aiService={desk.ai}
        groups={snapshot.groups}
        groupId={groupId}
        accountIds={[...selectedIds]}
        onClose={() => setAiDialogOpen(false)}
        onApplied={refresh}
        onRecoveryRequired={recoverAiVault}
        onOpenSettings={() => setSettings(true)}
      />}
      {quick && <QuickPicker accounts={snapshot.accounts} onClose={() => setQuick(false)} />}
      <TagManagerModal
        open={tagModal}
        onClose={() => setTagModal(false)}
        tags={allTags}
        accounts={snapshot.accounts}
        onSelectTag={tag => toggleTagFilter(tag)}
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
        groupId={groupModal.groupId}
        eligibleParents={flatGroupOptions.filter(g => g.id !== groupModal.groupId && !isDescendant(g.id, groupModal.groupId, groupsById))}
        onClose={() => setGroupModal({ open: false, mode: 'create', groupId: '', initialName: '', parentId: '', initialIcon: '' })}
        onSubmit={handleGroupModalSubmit}
      />
      <GroupDeleteModal
        open={groupDeleteModal.open}
        targetGroup={groupDeleteModal.targetGroup}
        eligibleTargets={flatGroupOptions.filter(g => g.id !== groupDeleteModal.targetGroup?.id && !isDescendant(g.id, groupDeleteModal.targetGroup?.id, groupsById))}
        onClose={() => setGroupDeleteModal({ open: false, targetGroup: null, moveAccountsTo: '' })}
        onConfirm={executeSmartGroupDelete}
      />
      <Modal open={migration} title='从 uTools 密码管理器迁移' okText='选择加密备份' cancelText='取消' confirmLoading={migrationBusy} onCancel={() => { setMigration(false); setOldPassword('') }} onOk={importFromUtools}>
        <p>选择现有 uTools 导出的 JSON 加密备份，并输入该密码库的开门密码。数据会在本机解密后重新加密；源文件不会被修改。</p>
        <label className='field-label'>原 uTools 开门密码</label>
        <Input.Password autoComplete='current-password' value={oldPassword} onChange={event => setOldPassword(event.target.value)} />
      </Modal>
    </div>
  )
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[密码助手] 界面渲染未捕获异常:', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <GateShell>
          <div className='gate-panel' style={{ maxWidth: 520 }}>
            <div className='gate-mark' style={{ background: '#d46859' }}><SafetyCertificateOutlined /></div>
            <h1>界面渲染异常</h1>
            <p className='gate-lead'>遇到意外的渲染错误，您可以尝试刷新页面恢复：</p>
            <Alert
              type='error'
              showIcon
              message={this.state.error?.message || '未知错误'}
              description={this.state.error?.stack ? <pre style={{ maxHeight: 140, overflow: 'auto', fontSize: 11, margin: '8px 0 0' }}>{this.state.error.stack}</pre> : null}
            />
            <div style={{ marginTop: 20, display: 'flex', gap: 12 }}>
              <Button type='primary' block onClick={() => window.location.reload()}>刷新页面 (F5)</Button>
              <Button block onClick={() => this.setState({ error: null })}>尝试重试</Button>
            </div>
          </div>
        </GateShell>
      )
    }
    return this.props.children
  }
}

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  document.getElementById('root')
)
