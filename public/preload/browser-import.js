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

const prepareBrowserPasswordImport = ({ fileName = '', content = '' }) => {
  const rows = parseCsvRows(content)
  if (rows.length < 2) throw new Error('浏览器密码 CSV 至少需要包含表头和一条记录')
  const headers = rows[0].map(normalizeCsvHeader)
  const records = rows.slice(1).map((row) => {
    const record = {}
    headers.forEach((header, index) => {
      record[header] = row[index] || ''
    })
    return record
  })
  const accounts = records
    .map((record, recordIndex) => {
      const title = pickCsvValue(record, ['name', '名称', '标题', 'title'])
      const link = pickCsvValue(record, ['url', '网址', '链接', 'originurl', 'actionurl'])
      const username = pickCsvValue(record, ['username', '用户名', '账号', '帐号', 'user', 'login'], true)
      const password = pickCsvValue(record, ['password', '密码', 'pass'], true)
      const note = pickCsvValue(record, ['note', 'notes', '备注', '说明'])
      const finalTitle = title || inferBrowserNameFromUrl(link) || username
      return {
        source_id: 'browser-' + (recordIndex + 1),
        title: finalTitle,
        link,
        username,
        password,
        note
      }
    })
    .filter((item) => item.title || item.link || item.username || item.password || item.note)
  if (accounts.length === 0)
    throw new Error('未在 CSV 中识别到浏览器密码记录，请确认表头包含 name/url/username/password')
  const normalizedText = [
    '以下是 Edge/Chrome 浏览器导出的密码记录，请根据网址域名、系统名称和用途智能分组。',
    '如果无法判断分组，请使用 ["浏览器导入"]。',
    '',
    ...accounts.map((account, index) =>
      [
        '记录 ' + (index + 1),
        '记录ID: ' + account.source_id,
        '标题: ' + (account.title || ''),
        '网址: ' + (account.link || ''),
        '用户名: ' + (account.username || ''),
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
  prepareBrowserPasswordImport
}
