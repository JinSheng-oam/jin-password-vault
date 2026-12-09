'use strict'

const { cleanAiImportText } = require('./ai-import')

const parseValueFromLine = (line) => {
  const match = String(line || '').match(/^\s*[^:=：]+?\s*[:=：]\s*(.+?)\s*$/)
  return match ? match[1].trim() : ''
}

const inferTitleFromLink = (link) => {
  if (!link) return ''
  try {
    const url = new URL(link)
    return url.hostname.replace(/^www\./i, '')
  } catch (error) {
    return ''
  }
}

const parseHeuristicAccounts = (content, meta) => {
  const raw = String(content || '')
    .replace(/\r/g, '')
    .trim()
  if (!raw) return null
  const blocks = raw
    .split(/\n\s*\n+/)
    .map((item) => item.trim())
    .filter(Boolean)

  const accounts = []
  const groups = []
  const groupKeys = ['分组', '目录', '组', 'group', 'folder', 'category']
  const titleKeys = ['标题', '名称', '站点', '系统', '平台', 'title', 'name', 'site', 'service']
  const userKeys = ['用户名', '账号', '帐号', '用户', '邮箱', 'email', 'user', 'username', 'account', 'login']
  const passwordKeys = ['密码', '口令', 'pass', 'password', 'pwd']
  const linkKeys = ['网址', '链接', '域名', 'url', 'uri', 'link', 'website', 'host']
  const remarkKeys = ['备注', '说明', 'remark', 'note', 'notes', 'comment', 'desc', 'description']

  const pickField = (key, list) =>
    list.includes(
      String(key || '')
        .trim()
        .toLowerCase()
    )

  blocks.forEach((block) => {
    const account = {
      source_id: '',
      group_path: [],
      title: '',
      username: '',
      password: '',
      link: '',
      remark: ''
    }
    const freeLines = []
    block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => {
        const keyMatch = line.match(/^\s*([^:=：]+?)\s*[:=：]\s*(.+?)\s*$/)
        if (!keyMatch) {
          freeLines.push(line)
          return
        }
        const rawKey = keyMatch[1].trim()
        const key = rawKey.toLowerCase()
        const value = cleanAiImportText(parseValueFromLine(line))
        if (!value) return
        if (pickField(key, groupKeys)) {
          account.group_path = value
            .split(/[\\/>\-|]/)
            .map((item) => item.trim())
            .filter(Boolean)
          return
        }
        if (pickField(key, titleKeys)) {
          account.title = value
          return
        }
        if (pickField(key, userKeys)) {
          account.username = value
          return
        }
        if (pickField(key, passwordKeys)) {
          account.password = keyMatch[2]
          return
        }
        if (pickField(key, linkKeys)) {
          account.link = value
          return
        }
        if (pickField(key, remarkKeys)) {
          account.remark = value
          return
        }
        freeLines.push(line)
      })

    if (!account.link) {
      account.link = freeLines.join(' ').match(/https?:\/\/[^\s<>"']+/i)?.[0] || ''
    }
    if (!account.title && freeLines.length > 0) {
      account.title = freeLines[0]
    }
    if (!account.title) {
      account.title = inferTitleFromLink(account.link)
    }
    if (!account.group_path.length) {
      account.group_path = ['AI 导入']
    }
    if (freeLines.length > 1 && !account.remark) {
      account.remark = freeLines.slice(1).join(' | ')
    }
    const hasCoreField = account.title || account.username || account.password || account.link || account.remark
    const hasCredentialSignal = account.username || account.password || account.link
    if (hasCoreField && hasCredentialSignal) {
      accounts.push(account)
      const groupKey = account.group_path.join(' / ')
      if (groupKey && !groups.find((item) => item.path.join(' / ') === groupKey)) {
        groups.push({
          path: account.group_path,
          reason: '根据导入文本中的字段结构自动推断'
        })
      }
    }
  })

  if (accounts.length === 0) return null
  return {
    summary: 'AI 未提取到结构化结果，已使用本地规则从文本中识别出 ' + accounts.length + ' 条记录',
    confidence: 'medium',
    groups,
    accounts,
    warnings: ['当前结果来自本地规则兜底，建议导入前人工检查字段是否准确'],
    meta: { ...meta, fallback: 'heuristic' }
  }
}

module.exports = { parseValueFromLine, inferTitleFromLink, parseHeuristicAccounts }
