'use strict'

const { cleanAiImportText } = require('./ai-import')

const parseCsvRows = (content) => {
  const text = String(content || '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const next = text[i + 1]
    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"'
        i++
      } else if (char === '"') {
        inQuotes = false
      } else {
        field += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
      continue
    }
    if (char === ',') {
      row.push(field)
      field = ''
      continue
    }
    if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
      continue
    }
    if (char !== '\r') field += char
  }
  if (inQuotes) throw new Error('CSV 引号未闭合')
  row.push(field)
  rows.push(row)
  return rows.filter((item) => item.some((value) => String(value || '').trim()))
}

const normalizeCsvHeader = (header) => {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
}

const pickCsvValue = (record, keys, preserveExact = false) => {
  for (const key of keys) {
    if (record[key]) return preserveExact ? String(record[key]) : cleanAiImportText(record[key])
  }
  return ''
}

const inferBrowserNameFromUrl = (urlText) => {
  if (!urlText) return ''
  try {
    const url = new URL(urlText)
    return url.hostname.replace(/^www\./i, '')
  } catch (error) {
    return ''
  }
}

const extractHostname = (urlText) => {
  if (!urlText) return ''
  try {
    const url = new URL(urlText)
    return url.hostname.toLowerCase().replace(/^www\./i, '')
  } catch (_) {
    const match = String(urlText).match(/^(?:https?:\/\/)?([^/:]+)/i)
    return match ? match[1].toLowerCase().replace(/^www\./i, '') : ''
  }
}

const extractRootDomain = (hostname) => {
  if (!hostname) return ''
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname === 'localhost') return hostname
  const parts = hostname.split('.')
  if (parts.length <= 2) return hostname
  const secondLast = parts[parts.length - 2]
  if (['com', 'edu', 'gov', 'net', 'org', 'co'].includes(secondLast) && parts.length >= 3) {
    return parts.slice(-3).join('.')
  }
  return parts.slice(-2).join('.')
}

const DOMAIN_CATEGORY_RULES = [
  {
    regex: /(?:^|\.)(?:github|gitlab|gitee|v2ex|stackoverflow|segmentfault|juejin|csdn|npmjs|docker|cloudflare|aliyun|qcloud|huaweicloud|aws\.amazon)\.(?:com|cn|org|net|io|so)$/i,
    group: ['开发与技术', '开发运维'],
    titleMap: { 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'gitee.com': 'Gitee', 'v2ex.com': 'V2EX', 'docker.com': 'Docker', 'npmjs.com': 'npm', 'aliyun.com': '阿里云', 'cloudflare.com': 'Cloudflare', 'juejin.cn': '掘金', 'csdn.net': 'CSDN' }
  },
  {
    regex: /(?:^|\.)(?:google|microsoft|office|live|outlook|notion|feishu|larksuite|dingtalk|yuque|slack|zoom|trello)\.(?:com|cn|so|us|net)$/i,
    group: ['办公协作', '协同工具'],
    titleMap: { 'google.com': 'Google', 'microsoft.com': 'Microsoft', 'notion.so': 'Notion', 'feishu.cn': '飞书', 'dingtalk.com': '钉钉', 'yuque.com': '语雀', 'slack.com': 'Slack', 'zoom.us': 'Zoom' }
  },
  {
    regex: /(?:^|\.)(?:weibo|zhihu|twitter|x|facebook|instagram|reddit|discord|telegram|douban|xiaohongshu)\.(?:com|cn|org)$/i,
    group: ['社交媒体', '社区交流'],
    titleMap: { 'weibo.com': '微博', 'zhihu.com': '知乎', 'x.com': 'X (Twitter)', 'twitter.com': 'Twitter', 'reddit.com': 'Reddit', 'douban.com': '豆瓣', 'xiaohongshu.com': '小红书', 'telegram.org': 'Telegram' }
  },
  {
    regex: /(?:^|\.)(?:bilibili|youtube|netflix|spotify|steampowered|steamcommunity|epicgames|douyin|tiktok|iqiyi|youku)\.(?:com|tv)$/i,
    group: ['影音娱乐', '流媒体与游戏'],
    titleMap: { 'bilibili.com': '哔哩哔哩', 'youtube.com': 'YouTube', 'netflix.com': 'Netflix', 'spotify.com': 'Spotify', 'steampowered.com': 'Steam', 'douyin.com': '抖音', 'iqiyi.com': '爱奇艺' }
  },
  {
    regex: /(?:^|\.)(?:taobao|jd|tmall|pinduoduo|amazon|meituan|dianping|12306|ctrip|trip)\.(?:com|cn)$/i,
    group: ['生活消费', '电商出行'],
    titleMap: { 'taobao.com': '淘宝', 'jd.com': '京东', 'tmall.com': '天猫', 'pinduoduo.com': '拼多多', 'meituan.com': '美团', '12306.cn': '铁路12306', 'ctrip.com': '携程旅行' }
  },
  {
    regex: /(?:^|\.)(?:alipay|paypal|cmbchina|icbc|boc|ccb|abchina)\.(?:com|cn|com\.cn)$/i,
    group: ['金融支付', '银行与支付'],
    titleMap: { 'alipay.com': '支付宝', 'paypal.com': 'PayPal', 'cmbchina.com': '招商银行', 'icbc.com.cn': '工商银行', 'boc.cn': '中国银行', 'ccb.com.cn': '建设银行' }
  }
]

const parseFolderPath = (value) => {
  return String(value || '')
    .split(/[\\/>]+/)
    .map((item) => cleanAiImportText(item))
    .filter(Boolean)
    .slice(0, 3)
}

const PASSWORD_HEADERS = ['password', '密码', 'pass', 'login_password', 'pwd']
const TITLE_HEADERS = ['name', '名称', '标题', 'title', 'account', 'service', 'servicename']
const LINK_HEADERS = ['url', '网址', '链接', 'originurl', 'actionurl', 'login_uri', 'uri', 'website', 'host', 'webpage']
const USERNAME_HEADERS = ['username', '用户名', '账号', '帐号', 'user', 'login', 'login_username', 'loginname', 'email']
const NOTE_HEADERS = ['note', 'notes', '备注', '说明', 'comments', 'comment', 'description', 'extra']
const FOLDER_HEADERS = ['folder', 'group', 'groupname', 'category', '目录', '分组']

const inferCategoryAndTitle = (link, currentTitle = '') => {
  const hostname = extractHostname(link)
  if (!hostname) return { groupPath: ['浏览器导入'], title: currentTitle || '未命名网站' }
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostname) || hostname === 'localhost') {
    return { groupPath: ['局域网与本地服务'], title: currentTitle || `本地服务 (${hostname})` }
  }
  const root = extractRootDomain(hostname)
  for (const rule of DOMAIN_CATEGORY_RULES) {
    if (rule.regex.test(hostname)) {
      const canonicalTitle = currentTitle || rule.titleMap[root] || rule.titleMap[hostname] || root
      return { groupPath: rule.group, title: canonicalTitle }
    }
  }
  return {
    groupPath: ['浏览器导入', root || hostname],
    title: currentTitle || root || hostname
  }
}

const parseNormalizedBrowserText = (content) => {
  const text = String(content || '').trim()
  if (!text) return []
  const blocks = /^记录\s+\d+\s*$/m.test(text)
    ? text.split(/\n(?=\s*记录\s+\d+\s*(?:\n|$))/)
    : text.split(/\n(?=\s*记录ID:\s*)/)
  const accounts = []
  let index = 1
  for (const block of blocks) {
    if (!block.trim()) continue
    let sourceId = ''
    let title = ''
    let link = ''
    let username = ''
    let note = ''
    let folder = ''
    block.split('\n').forEach(line => {
      const idMatch = line.match(/^记录ID:\s*(.+)$/i)
      if (idMatch) sourceId = idMatch[1].trim()
      const titleMatch = line.match(/^标题:\s*(.*)$/i)
      if (titleMatch) title = titleMatch[1].trim()
      const urlMatch = line.match(/^网址:\s*(.*)$/i)
      if (urlMatch) link = urlMatch[1].trim()
      const userMatch = line.match(/^用户名:\s*(.*)$/i)
      if (userMatch) username = userMatch[1].trim()
      const folderMatch = line.match(/^原分组:\s*(.*)$/i)
      if (folderMatch) folder = folderMatch[1].trim()
      const noteMatch = line.match(/^备注:\s*(.*)$/i)
      if (noteMatch) note = noteMatch[1].trim()
    })
    if (!sourceId && !link && !username && !title) continue
    accounts.push({
      source_id: sourceId || `browser-${index}`,
      title,
      link,
      username,
      password: '',
      folder,
      group_path: parseFolderPath(folder),
      note
    })
    index++
  }
  return accounts
}

const parseBrowserCsvHeuristically = ({ fileName = '', content = '', accounts = null }) => {
  let targetAccounts = Array.isArray(accounts) && accounts.length > 0 ? accounts : null
  if (!targetAccounts) {
    const rawText = String(content || '').trim()
    if (rawText.includes('记录ID: browser-')) {
      targetAccounts = parseNormalizedBrowserText(rawText)
    } else {
      const prepared = prepareBrowserPasswordImport({ fileName, content })
      targetAccounts = prepared.accounts
    }
  }

  const groupsMap = new Map()
  const resultAccounts = targetAccounts.map((account, idx) => {
    const inferred = inferCategoryAndTitle(account.link, account.title)
    const preservedPath = Array.isArray(account.group_path) && account.group_path.length > 0
      ? account.group_path
      : parseFolderPath(account.folder)
    const groupPath = preservedPath.length > 0 ? preservedPath : inferred.groupPath
    const title = inferred.title
    const groupKey = groupPath.join(' / ')
    if (!groupsMap.has(groupKey)) {
      groupsMap.set(groupKey, {
        path: groupPath,
        reason: preservedPath.length > 0 ? '保留原导出文件分组目录' : '根据网址域名及系统名称本地规则自动归纳'
      })
    }
    return {
      source_id: account.source_id || `browser-${idx + 1}`,
      group_path: groupPath,
      title: title || account.title || account.username || '未命名账号',
      username: account.username || '',
      password: account.password || '',
      link: account.link || '',
      remark: account.note || account.remark || ''
    }
  })

  return {
    summary: `已使用本地智能规则成功解析 CSV 全部 ${resultAccounts.length} 条账号记录，并自动完成分类`,
    confidence: 'high',
    groups: Array.from(groupsMap.values()),
    accounts: resultAccounts,
    warnings: [],
    meta: {
      sourceType: 'browser_password',
      fileName,
      truncated: false,
      fallback: 'heuristic',
      localRule: true
    }
  }
}

const readBrowserPasswordCsv = (content = '') => {
  const rows = parseCsvRows(content)
  if (rows.length < 2) throw new Error('密码 CSV 至少需要包含表头和一条记录')
  const headers = rows[0].map(normalizeCsvHeader)
  if (!headers.some(value => PASSWORD_HEADERS.includes(value))) throw new Error('CSV 缺少密码列')
  const records = rows.slice(1).map((row) => {
    const record = Object.create(null)
    headers.forEach((header, index) => {
      record[header] = row[index] || ''
    })
    return record
  })
  const accounts = records
    .map((record, recordIndex) => {
      const title = pickCsvValue(record, TITLE_HEADERS)
      const link = pickCsvValue(record, LINK_HEADERS)
      const username = pickCsvValue(record, USERNAME_HEADERS, true)
      const password = pickCsvValue(record, PASSWORD_HEADERS, true)
      const note = pickCsvValue(record, NOTE_HEADERS)
      const folder = pickCsvValue(record, FOLDER_HEADERS)
      const finalTitle = title || inferBrowserNameFromUrl(link) || username
      return {
        source_id: 'browser-' + (recordIndex + 1),
        title: finalTitle,
        link,
        username,
        password,
        folder,
        group_path: parseFolderPath(folder),
        note
      }
    })
    .filter((item) => item.title || item.link || item.username || item.password || item.note)
  if (accounts.length === 0)
    throw new Error('未在 CSV 中识别到密码记录，请确认表头包含站点/网址/用户名/密码等列')
  return accounts
}

const prepareBrowserPasswordImport = ({ fileName = '', content = '' }) => {
  const accounts = readBrowserPasswordCsv(content)
  const normalizedText = [
    '以下是浏览器或其他密码管理器导出的密码记录（支持 Edge/Chrome/Firefox/Safari/Bitwarden/1Password/KeePass）。',
    '如果记录包含“原分组”，请优先保留或规范化目录层级；否则请根据网址域名、系统名称和用途智能分组，无法判断时使用 ["浏览器导入"]。',
    '',
    ...accounts.map((account, index) =>
      [
        '记录 ' + (index + 1),
        '记录ID: ' + account.source_id,
        '标题: ' + (account.title || ''),
        '网址: ' + (account.link || ''),
        '用户名: ' + (account.username || ''),
        account.folder ? '原分组: ' + account.folder : '',
        account.note ? '备注: ' + account.note : ''
      ]
        .filter(Boolean)
        .join('\n')
    )
  ].join('\n\n')
  return {
    fileName,
    count: accounts.length,
    content: normalizedText,
    accounts: accounts.map((account) => ({ ...account })),
    credentials: accounts.map((account) => ({
      source_id: account.source_id,
      username: account.username,
      link: account.link,
      password: account.password
    }))
  }
}

module.exports = {
  parseCsvRows,
  normalizeCsvHeader,
  pickCsvValue,
  inferBrowserNameFromUrl,
  inferCategoryAndTitle,
  readBrowserPasswordCsv,
  prepareBrowserPasswordImport,
  parseNormalizedBrowserText,
  parseBrowserCsvHeuristically
}
